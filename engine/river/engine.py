"""把共同格式接到數值核心，並把計算提醒翻成白話。"""

from __future__ import annotations

import time
from collections.abc import Iterator

from contracts import (
    CriticalDepth,
    EngineInfo,
    FlowProfile,
    Issue,
    KnownStage,
    ProfileResult,
    Progress,
    Project,
    RiverModel,
    RiverSteadyResult,
    RunResult,
    SectionResult,
    Target,
    has_errors,
)
from contracts import CrossSection as SectionInput
from engine.river import steady
from engine.river.discharge import MAX_AREA_HA
from engine.river.section import CrossSection

VERSION = "0.1.0"
ENGINE_ID = "river-steady"


class RiverEngine:
    def info(self) -> EngineInfo:
        return EngineInfo(id=ENGINE_ID, name="河道水位計算", version=VERSION, model_type="river")

    def check(self, project: Project) -> list[Issue]:
        return list(_check(project.model))

    def run(self, project: Project, progress: Progress) -> RunResult:
        start = time.perf_counter()
        issues = self.check(project)
        data = None
        if not has_errors(issues):
            data, found = _run(project.model, progress)
            issues += found
        return RunResult(
            status="ok" if data else "failed",
            engine_id=ENGINE_ID,
            engine_version=VERSION,
            elapsed_s=time.perf_counter() - start,
            issues=issues,
            data=data,
        )


def _issue(severity, code, message, fix=None, kind=None, id=None, field=None) -> Issue:
    target = Target(kind=kind, id=id, field=field) if kind else None
    return Issue(severity=severity, code=f"river.{code}", message=message, fix=fix, target=target)


# ---- 計算前檢查 ----


def _check(model: RiverModel) -> Iterator[Issue]:
    if not isinstance(model, RiverModel):
        yield _issue("error", "wrong_model", "這不是河道模型，河道引擎無法計算。")
        return
    if len(model.reaches) > 1:
        yield _issue(
            "error",
            "multiple_reaches",
            "目前一次只能計算一條河段，還不支援支流。",
            "請只保留一條河段。",
            "reach",
            model.reaches[1].id,
        )
        return
    sections = model.reaches[0].sections
    for section in sections:
        try:
            _to_core(section, 1.0)
        except ValueError as error:
            yield _issue(
                "error",
                "invalid_section",
                f"「{section.name}」的資料無法計算。{str(error).split('：', 1)[-1]}。",
                "請修改這個斷面。",
                "section",
                section.id,
            )
    bed = min(p.z_m for p in sections[-1].points)
    for profile in model.flow.profiles:
        end = profile.downstream
        if isinstance(end, KnownStage) and end.level_m <= bed:
            yield _issue(
                "error",
                "stage_below_bed",
                f"「{profile.name}」的下游水位 {end.level_m:g} 公尺，沒有高過河底 {bed:g} 公尺。",
                "請把下游水位改成高於河底，或改用「下游沒有東西擋水」。",
                "flow_profile",
                profile.id,
                "downstream",
            )
        if profile.estimate and profile.estimate.area_ha > MAX_AREA_HA:
            yield _issue(
                "warning",
                "rational_area",
                f"「{profile.name}」的上游面積超過 {MAX_AREA_HA:,.0f} 公頃，"
                "用雨量和面積估算的流量不可靠。",
                "請改填實測或官方公布的流量。",
                "flow_profile",
                profile.id,
                "estimate",
            )


# ---- 計算 ----


def _to_core(section: SectionInput, length: float) -> CrossSection:
    xs = [p.x_m for p in section.points]
    n = section.roughness
    return CrossSection(
        section.id,
        [(p.x_m, p.z_m) for p in section.points],
        # 岸的位置允許和地形點有極小的誤差，這裡對齊到最近的點
        min(xs, key=lambda x: abs(x - section.left_bank_x_m)),
        min(xs, key=lambda x: abs(x - section.right_bank_x_m)),
        (n.left, n.channel, n.right),
        (section.left_length_m or length, length, section.right_length_m or length),
        section.contraction,
        section.expansion,
    )


def _boundary(profile: FlowProfile):
    end = profile.downstream
    if isinstance(end, KnownStage):
        return steady.Known(end.level_m)
    if isinstance(end, CriticalDepth):
        return steady.Critical()
    return steady.Normal(end.slope)


def _run(model: RiverModel, progress: Progress):
    inputs = model.reaches[0].sections
    stations = [s.station_m for s in inputs]
    lengths = [a - b for a, b in zip(stations, stations[1:], strict=False)] + [0.0]
    sections = [_to_core(s, length) for s, length in zip(inputs, lengths, strict=True)]

    profiles, issues = [], []
    total = len(model.flow.profiles)
    for done, profile in enumerate(model.flow.profiles):
        progress(done / total)
        try:
            states = steady.solve(sections, profile.discharge_cms, _boundary(profile))
        except ArithmeticError:
            issues.append(
                _issue(
                    "error",
                    "no_solution",
                    f"「{profile.name}」算不出合理的水位。",
                    "請檢查流量、河底高程和斷面形狀是否合理。",
                    "flow_profile",
                    profile.id,
                )
            )
            continue
        profiles.append(
            ProfileResult(profile_id=profile.id, sections=[_to_result(s) for s in states])
        )
        issues += _explain(inputs, profile, states)
    progress(1.0)
    if has_errors(issues):
        return None, issues
    return RiverSteadyResult(profiles=profiles), issues


def _to_result(s: steady.SectionState) -> SectionResult:
    return SectionResult(
        section_id=s.name,
        discharge_cms=s.discharge,
        water_level_m=s.water_level,
        energy_level_m=s.energy_level,
        critical_level_m=s.critical_level,
        max_depth_m=s.max_depth,
        velocity_ms=s.velocity,
        flow_area_m2=s.flow_area,
        top_width_m=s.top_width,
        froude=s.froude,
        above_left_bank_m=s.above_left_bank,
        above_right_bank_m=s.above_right_bank,
    )


def _explain(inputs, profile: FlowProfile, states) -> Iterator[Issue]:
    """同一種提醒每個流量情境只出現一次，列出相關斷面。"""

    def warn(code, indexes, message, fix=None):
        if indexes:
            names = "、".join(f"「{inputs[i].name}」" for i in indexes[:3])
            if len(indexes) > 3:
                names += f"等 {len(indexes)} 個斷面"
            text = f"「{profile.name}」：" + message.format(names=names)
            yield _issue("warning", code, text, fix, "section", inputs[indexes[0]].id)

    def having(*notes):
        return [i for i, s in enumerate(states) if any(n in s.notes for n in notes)]

    fast = [i for i, s in enumerate(states) if s.regime == "supercritical"]
    yield from warn(
        "extended",
        having("extended_vertically"),
        "{names}的水位高過斷面兩端的地形，計算時假設兩端有牆擋住。實際上水會流得更遠，水位也會不同。",
        "請把斷面往兩側延長到更高的地方。",
    )
    yield from warn(
        "supercritical",
        fast,
        "{names}的水又淺又急（急流），這裡的水位由上游決定，沖刷力也比較強。",
    )
    yield from warn(
        "hydraulic_jump",
        having("hydraulic_jump"),
        "{names}到下一個斷面之間，水流由急變緩，水面會突然升高並劇烈翻騰（水躍）。",
    )

    last = len(states) - 1
    level = profile.downstream
    if isinstance(level, KnownStage) and abs(states[last].water_level - level.level_m) > 1e-6:
        yield _issue(
            "warning",
            "stage_not_used",
            f"「{profile.name}」：這個流量下，最下游的水位不會是你填的 {level.level_m:g} 公尺，"
            f"計算改用 {states[last].water_level:.2f} 公尺。",
            "請確認下游水位和流量是否正確。",
            "flow_profile",
            profile.id,
            "downstream",
        )
    # 由緩轉急的起點本來就是臨界水深，只提醒其他被迫採用臨界水深的地方
    yield from warn(
        "critical_default",
        [i for i in having("critical_default") if i < last and i + 1 not in fast],
        "{names}找不到符合能量方程式的水位，暫時採用臨界水深，結果較不可靠。",
        "請在附近增加斷面。",
    )
    yield from warn(
        "sections_too_far",
        having("velocity_head_change", "energy_loss", "conveyance_ratio"),
        "{names}到下一個斷面之間，水流變化較大，水位可能不夠準。",
        "請在中間增加斷面。",
    )
