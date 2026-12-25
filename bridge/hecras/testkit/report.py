"""檢查帶回來的結果：uv run python -m bridge.hecras.testkit.report <hecras-result-*.zip>"""

from __future__ import annotations

import json
import sys
import tempfile
import zipfile
from pathlib import Path

import msgspec

from bridge.hecras.results import read_results
from bridge.hecras.runner import HecRasError, compute_messages
from bridge.hecras.testkit.cases import cases
from contracts import CrossSection, RiverSteadyResult
from engine.river import create_engine


def normal_depth_level(section: CrossSection, discharge: float, slope: float) -> float:
    """以曼寧公式手算均勻流水位；河道與左右岸外分開計算輸水能力。"""
    lowest = min(p.z_m for p in section.points)
    left, right = section.left_bank_x_m, section.right_bank_x_m
    n = section.roughness

    def conveyance(level: float) -> float:
        total = 0.0
        for inside, rough in (
            (lambda x: x < left, n.left),
            (lambda x: left < x < right, n.channel),
            (lambda x: x > right, n.right),
        ):
            area = perimeter = 0.0
            for a, b in zip(section.points, section.points[1:], strict=False):
                middle = (a.x_m + b.x_m) / 2
                low, high = sorted((a.z_m, b.z_m))
                if not inside(middle) or low >= level:
                    continue
                wet = 1.0 if high <= level else (level - low) / (high - low)
                width = abs(b.x_m - a.x_m) * wet
                top = min(high, level)
                area += width * (level - (low + top) / 2)
                perimeter += (width**2 + (top - low) ** 2) ** 0.5
            if area:
                total += area ** (5 / 3) / perimeter ** (2 / 3) / rough
        return total * slope**0.5

    low, high = lowest, max(p.z_m for p in section.points)
    for _ in range(60):
        middle = (low + high) / 2
        low, high = (middle, high) if conveyance(middle) < discharge else (low, middle)
    return (low + high) / 2


def load_reference(version: str = "7.0.2") -> dict[str, RiverSteadyResult]:
    """HEC-RAS 對各案例的實際計算結果，用來檢查自己的河道引擎。"""
    path = Path(__file__).parent / "reference" / f"{version}.json"
    return msgspec.json.decode(path.read_bytes(), type=dict[str, RiverSteadyResult])


def level_difference(a: RiverSteadyResult, b: RiverSteadyResult) -> float:
    return max(
        abs(x.water_level_m - y.water_level_m)
        for p, q in zip(a.profiles, b.profiles, strict=True)
        for x, y in zip(p.sections, q.sections, strict=True)
    )


def _extract(archive: Path, root: Path) -> None:
    """Windows PowerShell 5.1 壓出的 zip 用反斜線分隔資料夾，要自己換掉。"""
    with zipfile.ZipFile(archive) as content:
        for entry in content.infolist():
            target = (root / entry.filename.replace("\\", "/")).resolve()
            if not target.is_relative_to(root.resolve()):
                raise ValueError(f"壓縮檔內有可疑路徑：{entry.filename}")
            if entry.filename.endswith(("/", "\\")):
                continue
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(content.read(entry))


def report(archive: Path) -> str:
    lines = []
    results: dict[str, RiverSteadyResult] = {}
    with tempfile.TemporaryDirectory() as temporary:
        root = Path(temporary)
        _extract(archive, root)
        summary = json.loads((root / "summary.json").read_text(encoding="utf-8"))
        lines.append(f"HEC-RAS {summary['ras_file_version']}（{summary['ras_folder']}）")
        lines.append(f"Windows {summary['windows']}，COM：{summary['com']}")
        states = {c["id"]: c for c in summary["cases"]}
        for case in cases():
            state = states.get(case.id, {"state": "missing"})
            prj = root / (case.folder or case.id) / "river.prj"
            lines += ["", f"## {case.id}：{case.question}", f"執行：{state}"]
            try:
                hdf = prj.with_suffix(".p01.hdf")
                if not hdf.is_file():
                    raise HecRasError(compute_messages(prj) or "沒有結果檔")
                result = read_results(hdf, case.project.model)
            except HecRasError as error:
                lines.append(f"失敗：{error}")
                continue
            results[case.id] = result
            if ours := create_engine().run(case.project, lambda _: None).data:
                gap = level_difference(result, ours)
                lines.append(f"和內建河道引擎的最大水位差：{gap * 100:.1f} 公分")
            for profile, flow in zip(
                result.profiles, case.project.model.flow.profiles, strict=True
            ):
                levels = " ".join(f"{s.water_level_m:.3f}" for s in profile.sections)
                froude = max(s.froude for s in profile.sections)
                lines.append(f"{flow.discharge_cms:g} cms：水位 {levels}；最大福祿數 {froude:.2f}")
                if case.id == "01-uniform":
                    section = case.project.model.reaches[0].sections[-1]
                    hand = normal_depth_level(section, flow.discharge_cms, flow.downstream.slope)
                    gap = profile.sections[-1].water_level_m - hand
                    lines.append(f"  手算 {hand:.3f}，差 {gap * 100:+.1f} 公分")
        for base, other in (
            ("01-uniform", "04-subcritical"),
            ("01-uniform", "05-no-cutlines"),
            ("01-uniform", "06-chinese-path"),
            ("02-backwater", "09-tight"),
        ):
            if base in results and other in results:
                gap = level_difference(results[base], results[other])
                lines += ["", f"{other} 與 {base} 的最大水位差：{gap * 100:.2f} 公分"]
    return "\n".join(lines)


if __name__ == "__main__":
    print(report(Path(sys.argv[1])))
