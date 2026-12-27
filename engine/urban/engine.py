"""執行 SWMM 並整理結果。"""

from __future__ import annotations

import ctypes
import logging
import math
import os
import re
import tempfile
import threading
import time
from collections.abc import Iterable, Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import NamedTuple

from swmm.toolkit import solver

from contracts import (
    CatchmentResult,
    ConduitResult,
    EngineInfo,
    Issue,
    NodeResult,
    OrificeResult,
    Progress,
    Project,
    Rectangle,
    RunResult,
    SwmmModel,
    UrbanModel,
    UrbanResult,
)
from engine.urban import output
from engine.urban.checks import check_urban, shape_height
from engine.urban.inp import START, build_inp, links_in_order, nodes_in_order, timing
from engine.urban.inpfile import write_inp
from engine.urban.output import OutputFile

log = logging.getLogger(__name__)

# 冒出的水少於 1 公升當作沒有
MIN_FLOOD_M3 = 0.001
# SWMM 手冊建議誤差超過 10% 時不要採信
MAX_ERROR_PCT = 10
WARN_ERROR_PCT = 5

_SWMM_EPOCH_DAYS = 693594
"""SWMM 的日期從 1899-12-30 起算，Python 的 toordinal 從西元 1 年起算。"""
_START_DAYS = START.toordinal() - _SWMM_EPOCH_DAYS

# SWMM 的狀態是整個程式共用的，同時只能算一個模型
_lock = threading.Lock()


class _Failed(Exception):
    """SWMM 算不出可用的結果。"""


class _Stats(NamedTuple):
    nodes: list[solver.NodeStats]
    links: list[solver.LinkStats]
    catchments: list[solver.SubcatchStats]
    flood_start_s: dict[int, float]
    full_start_s: dict[int, float]


class SwmmEngine:
    def __init__(self) -> None:
        self._version = solver.swmm_version_info()

    def info(self) -> EngineInfo:
        return EngineInfo(
            id="swmm", name="都市排水計算（SWMM）", version=self._version, model_type="urban"
        )

    def check(self, project: Project) -> list[Issue]:
        return list(check_urban(project.model))

    def run(self, project: Project, progress: Progress) -> RunResult:
        started = time.perf_counter()
        issues: list[Issue] = []
        data = None
        try:
            with _lock, _work_folder() as folder:
                data = _simulate(project.model, Path(folder), progress)
        except _Failed as error:
            log.error("SWMM 計算失敗：%s", error)
            issues.append(
                Issue(
                    severity="error",
                    code="swmm.failed",
                    message="SWMM 算不出這個模型的結果。",
                    fix="請檢查有沒有特別大或特別小的數值，例如很短的水管或很陡的坡度。",
                )
            )
        else:
            issues += _accuracy_issues(project.model, data)
            if any(issue.severity == "error" for issue in issues):
                data = None
        return RunResult(
            status="failed" if data is None else "ok",
            engine_id="swmm",
            engine_version=self._version,
            elapsed_s=time.perf_counter() - started,
            issues=issues,
            data=data,
        )

    def export(self, project: Project, destination: Path) -> list[Path]:
        """寫出可以用官方 SWMM 開啟的 .inp 檔，不覆蓋已有的檔案。"""
        name = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", project.name).strip(" .")
        # Windows 版 SWMM 打不開含中文的檔名
        if not name or not name.isascii():
            name = "model"
        if isinstance(project.model, SwmmModel):
            # 進階模型照原檔的編碼與換行寫回
            content = write_inp(project.model)
        else:
            content = build_inp(project.model).replace("\n", "\r\n").encode("ascii")
        number = 1
        while True:
            path = destination / (f"{name}.inp" if number == 1 else f"{name} ({number}).inp")
            try:
                with path.open("xb") as file:
                    file.write(content)
                return [path]
            except FileExistsError:
                number += 1


def run_inp(model: SwmmModel) -> str:
    """用內建的 SWMM 計算完整的 .inp，回傳報表（.rpt）的文字。"""
    with _lock, _work_folder() as folder:
        inp, report, results = (
            Path(folder) / f"model.{suffix}" for suffix in ("inp", "rpt", "out")
        )
        inp.write_bytes(write_inp(model))
        try:
            solver.swmm_run(str(inp), str(report), str(results))
        except Exception as error:
            if type(error) is not Exception:
                raise
            raise _Failed(f"{error}\n{_report_errors(report)}") from error
        return report.read_text(encoding=model.encoding, errors="replace")


def _accuracy_issues(model: UrbanModel, data: UrbanResult) -> list[Issue]:
    routing = abs(data.routing_error_pct)
    inflow = sum(
        result.runoff_mm * catchment.area_ha * 10
        for result, catchment in zip(data.catchments, model.catchments, strict=True)
    )
    # 水很少時，差一點點百分比就很大，但對水位沒有影響
    if inflow * routing / 100 < 0.01 * _storage_volume(model):
        routing = 0.0
    worst = max(abs(data.runoff_error_pct), routing)
    if worst <= WARN_ERROR_PCT:
        return []
    failed = worst > MAX_ERROR_PCT
    return [
        Issue(
            severity="error" if failed else "warning",
            code="swmm.water_balance",
            message=f"流進和流出的水量對不起來，差了 {worst:.0f}%，"
            + ("結果不能相信。" if failed else "結果只能大略參考。"),
            fix="請把模擬時間加長，並檢查有沒有特別短或特別陡的水管。",
        )
    ]


def _storage_volume(model: UrbanModel) -> float:
    """水管和滯洪池全滿時裝得下多少水。"""
    volume = sum(pond.area_m2 * pond.depth_m for pond in model.ponds)
    for conduit in model.conduits:
        shape = conduit.shape
        if isinstance(shape, Rectangle):
            area = shape.width_m * shape.height_m
        else:
            area = math.pi / 4 * shape.diameter_m**2
        volume += area * conduit.length_m
    return volume


def _simulate(model: UrbanModel, folder: Path, progress: Progress) -> UrbanResult:
    inp, report, results = (folder / f"model.{suffix}" for suffix in ("inp", "rpt", "out"))
    inp.write_text(build_inp(model), encoding="ascii")
    progress(0.0)
    try:
        stats, errors = _solve(model, inp, report, results, progress)
    except Exception as error:
        # 套件把 SWMM 的錯誤碼包成最基本的 Exception，其他種類（例如取消）不是 SWMM 的錯誤
        if type(error) is not Exception:
            raise
        raise _Failed(f"{error}\n{_report_errors(report)}") from error
    return _collect(model, stats, errors, OutputFile(results))


def _solve(
    model: UrbanModel, inp: Path, report: Path, results: Path, progress: Progress
) -> tuple[_Stats, tuple[float, float, float]]:
    try:
        solver.swmm_open(str(inp), str(report), str(results))
        try:
            solver.swmm_start(1)
            stats = _advance(model, progress)
        finally:
            # 中途取消也要呼叫，swmm_close 不會釋放還沒算完的模擬
            solver.swmm_end()
        # 誤差在 swmm_end 才算出來
        return stats, solver.swmm_get_mass_balance()
    finally:
        # 只能呼叫一次，重複關閉會讓整個程式當掉
        solver.swmm_close()


def _report_errors(report: Path) -> str:
    try:
        lines = report.read_text(encoding="utf-8", errors="replace").splitlines()
    except OSError:
        return ""
    return "\n".join(line.strip() for line in lines if "ERROR" in line)


def _advance(model: UrbanModel, progress: Progress) -> _Stats:
    """一路算到結束。統計值要在 swmm_end 之前取出，之後就被釋放了。"""
    time_plan = timing(model)
    all_links = links_in_order(model)
    # 沒有管網時 SWMM 不會準備這些統計值，讀了會讓整個程式當掉
    nodes = range(len(nodes_in_order(model)) if all_links else 0)
    links = range(len(all_links))
    conduits = range(len(model.conduits))
    flood_start: dict[int, float] = {}
    full_start: dict[int, float] = {}

    def note_starts(now: float) -> None:
        # 剛出現時，累計時間就是已經持續多久，往回推就是開始時間
        for index in nodes:
            if index not in flood_start:
                stats = solver.node_get_stats(index)
                if stats.volFlooded >= MIN_FLOOD_M3:
                    flood_start[index] = max(0.0, now - stats.timeFlooded * 3600)
        for index in conduits:
            if index not in full_start:
                # 接到出口的水管下游端可能永遠不滿，所以只看上游端
                duration = solver.link_get_stats(index).timeFullUpstream * 3600
                if duration > 0:
                    full_start[index] = max(0.0, now - duration)

    checkpoint = time_plan.report_s
    while elapsed := solver.swmm_step() * 86400:
        if elapsed >= checkpoint:
            note_starts(elapsed)
            progress(0.95 * elapsed / time_plan.duration_s)
            checkpoint = (elapsed // time_plan.report_s + 1) * time_plan.report_s
    note_starts(time_plan.duration_s)

    return _Stats(
        nodes=[solver.node_get_stats(i) for i in nodes],
        links=[solver.link_get_stats(i) for i in links],
        catchments=[solver.subcatch_get_stats(i) for i in range(len(model.catchments))],
        flood_start_s=flood_start,
        full_start_s=full_start,
    )


def _collect(
    model: UrbanModel, stats: _Stats, errors: tuple[float, float, float], results: OutputFile
) -> UrbanResult:
    time_plan = timing(model)
    end = time_plan.duration_s

    nodes = []
    for index, node in enumerate(nodes_in_order(model)):
        node_stats = stats.nodes[index] if stats.nodes else None
        flooded = index in stats.flood_start_s
        nodes.append(
            NodeResult(
                id=node.id,
                depth_m=_series(results.node(index, output.NODE_DEPTH)),
                flooding_cms=_series(results.node(index, output.NODE_FLOODING)),
                max_depth_m=_number(node_stats.maxDepth) if node_stats else 0.0,
                max_depth_time_s=_seconds(node_stats.maxDepthDate, end) if node_stats else 0.0,
                flood_volume_m3=_number(node_stats.volFlooded) if flooded else 0.0,
                flood_start_s=_number(stats.flood_start_s[index]) if flooded else None,
            )
        )

    conduits = []
    for index, conduit in enumerate(model.conduits):
        link_stats = stats.links[index]
        full = index in stats.full_start_s
        height = shape_height(conduit)
        conduits.append(
            ConduitResult(
                id=conduit.id,
                flow_cms=_series(results.link(index, output.LINK_FLOW)),
                velocity_ms=_series(results.link(index, output.LINK_VELOCITY)),
                fullness=[
                    min(1.0, depth)
                    for depth in _series(results.link(index, output.LINK_DEPTH), 1 / height)
                ],
                max_flow_cms=_number(link_stats.maxFlow),
                max_flow_time_s=_seconds(link_stats.maxFlowDate, end),
                full_start_s=_number(stats.full_start_s[index]) if full else None,
                full_duration_s=_number(link_stats.timeFullUpstream * 3600) if full else 0.0,
            )
        )

    orifices = []
    for index, orifice in enumerate(model.orifices, start=len(model.conduits)):
        link_stats = stats.links[index]
        orifices.append(
            OrificeResult(
                id=orifice.id,
                flow_cms=_series(results.link(index, output.LINK_FLOW)),
                max_flow_cms=_number(link_stats.maxFlow),
                max_flow_time_s=_seconds(link_stats.maxFlowDate, end),
            )
        )

    catchments = []
    for index, catchment in enumerate(model.catchments):
        totals = stats.catchments[index]
        mm_per_m3 = 1 / (catchment.area_ha * 10)
        catchments.append(
            CatchmentResult(
                id=catchment.id,
                runoff_cms=_series(results.catchment(index, output.CATCHMENT_RUNOFF)),
                rainfall_mm=_number(totals.precip),
                infiltration_mm=_number(totals.infil * mm_per_m3),
                runoff_mm=_number(totals.runoff * mm_per_m3),
            )
        )

    return UrbanResult(
        times_s=[float(i * time_plan.report_s) for i in range(1, results.periods + 1)],
        # 全部集水區共用同一場雨
        rainfall_mm_per_h=_series(results.catchment(0, output.CATCHMENT_RAINFALL)),
        catchments=catchments,
        nodes=nodes,
        conduits=conduits,
        orifices=orifices,
        runoff_error_pct=_number(errors[0]),
        routing_error_pct=_number(errors[1]),
    )


def _series(values: Iterable[float], scale: float = 1.0) -> list[float]:
    """結果檔只有單精度，多的位數沒有意義，去掉可讓傳給畫面的資料小很多。"""
    result = [round(value * scale, 5) for value in values]
    if not math.isfinite(sum(result)):
        raise _Failed("結果含有無效數值")
    return result


def _number(value: float) -> float:
    if not math.isfinite(value):
        raise _Failed("結果含有無效數值")
    return round(value, 5)


def _seconds(date: float, end: float) -> float:
    """SWMM 的日期轉成開始後幾秒。從沒發生過的事件沒有日期，當作 0。"""
    return round(min(max((date - _START_DAYS) * 86400, 0.0), end), 1)


@contextmanager
def _work_folder() -> Iterator[str]:
    with tempfile.TemporaryDirectory(
        prefix="swmm-", dir=_ascii_temp(), ignore_cleanup_errors=True
    ) as folder:
        yield folder


def _ascii_temp() -> str:
    """Windows 版 SWMM 打不開含中文的路徑，使用者名稱是中文時暫存資料夾就會含中文。"""
    default = tempfile.gettempdir()
    if os.name != "nt" or default.isascii():
        return default
    short = _short_path(default)
    if short.isascii():
        return short
    # 有些電腦關掉了短檔名。這個資料夾每個使用者都能寫入
    return os.environ.get("ProgramData") or default


def _short_path(path: str) -> str:
    """Windows 的 8.3 短檔名，拿不到就原樣傳回。"""
    buffer = ctypes.create_unicode_buffer(32768)
    found = ctypes.windll.kernel32.GetShortPathNameW(path, buffer, len(buffer))
    return buffer.value if found else path
