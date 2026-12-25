"""滯洪池要多大：放流不超過指定流量、又不溢出時，最小的池子和放流孔。"""

from __future__ import annotations

import copy
import math

from contracts import Circle, Issue, Pond, Progress, Project, RunResult, UrbanModel
from contracts.project import Base
from engine.urban.engine import SwmmEngine

GRAVITY = 9.81
# 池面積找到差距在 1% 內就停
TOLERANCE = 0.01


class PondSize(Base, kw_only=True):
    project: Project | None
    """換上算出來的池面積和放流孔後的專案。算不出來時是 null。"""
    result: RunResult
    """用上面的專案計算的結果。算不出來時 status 是 failed。"""


def size_pond(project: Project, pond_id: str, target_cms: float, progress: Progress) -> PondSize:
    """只調整池面積和放流孔直徑，池深維持不變。專案要先通過檢查，池子只能有一個放流孔。

    target_cms 通常是開發前的尖峰流量。放流孔取池滿時剛好流出 target_cms 的大小，
    所以只要不溢出就不會超過；接著找不會溢出的最小面積。
    """
    if not target_cms > 0:
        raise ValueError("target_cms 必須大於 0")
    engine = SwmmEngine()
    project = copy.deepcopy(project)
    model = project.model
    assert isinstance(model, UrbanModel)
    [pond] = [p for p in model.ponds if p.id == pond_id]
    [orifice] = [o for o in model.orifices if o.from_id == pond_id]
    head = pond.depth_m - orifice.offset_m
    diameter = _orifice_diameter(target_cms, head, orifice.discharge_coefficient)
    # 孔太大時公式不成立，這代表放得比池子能控制的還快
    orifice.shape = Circle(diameter_m=min(diameter, head))

    steps = 0

    def attempt(area: float) -> tuple[RunResult, bool]:
        nonlocal steps
        pond.area_m2 = area
        # 二分搜尋的次數固定在十幾次內
        result = engine.run(project, lambda f: progress(min(0.99, (steps + f) / 16)))
        steps += 1
        return result, result.data is not None and not _overflows(result, pond)

    # 面積大到裝得下全部的水，一定不會溢出
    result, _ = attempt(max(pond.area_m2, 1.0))
    if result.data is None:
        return PondSize(project=None, result=result)
    volume = sum(
        r.runoff_mm * c.area_ha * 10
        for r, c in zip(result.data.catchments, model.catchments, strict=True)
    )
    low, high = 1.0, max(2.0, math.ceil(volume / head * 1.05))
    best, fits = attempt(high)
    if not fits:
        return PondSize(project=None, result=best if best.data is None else _no_size(best))
    while high - low > max(1.0, high * TOLERANCE):
        # 上下限可能差好幾個數量級，用等比中點比較快
        middle = math.ceil(math.sqrt(low * high)) if high > 4 * low else round((low + high) / 2)
        result, fits = attempt(float(middle))
        if fits:
            high, best = float(middle), result
        else:
            low = float(middle)
    pond.area_m2 = high
    return PondSize(project=project, result=best)


def _orifice_diameter(flow: float, head: float, coefficient: float) -> float:
    """孔口公式 Q = C A √(2g(水深 − 直徑/2))，池滿時的水深為 head。"""
    low, high = 0.0, head
    for _ in range(50):
        d = (low + high) / 2
        q = coefficient * math.pi / 4 * d**2 * math.sqrt(2 * GRAVITY * (head - d / 2))
        low, high = (d, high) if q < flow else (low, d)
    return high


def _overflows(result: RunResult, pond: Pond) -> bool:
    [node] = [n for n in result.data.nodes if n.id == pond.id]
    return node.flood_start_s is not None


def _no_size(result: RunResult) -> RunResult:
    return RunResult(
        status="failed",
        engine_id=result.engine_id,
        engine_version=result.engine_version,
        elapsed_s=result.elapsed_s,
        issues=[
            Issue(
                severity="error",
                code="swmm.no_pond_size",
                message="池子再大也會溢出，找不到合適的大小。",
                fix="請檢查池子的下游有沒有被水擋住，或把放流孔放低。",
            )
        ],
    )
