"""把都市排水模型寫成 SWMM 的 .inp 檔。

計算與匯出用同一份內容，使用者在官方 SWMM 打開匯出檔時才會得到相同結果。
內容只用 ASCII，因為官方 Windows 版不一定能正確讀取 UTF-8 的中文。
"""

from __future__ import annotations

import re
from collections.abc import Iterable
from datetime import datetime, timedelta
from typing import NamedTuple

from contracts import (
    Circle,
    Conduit,
    FixedStage,
    Junction,
    Orifice,
    Outfall,
    Pond,
    RainSeries,
    UniformRain,
    UrbanModel,
)

# 模型只關心「開始下雨後多久」，日期本身沒有意義
START = datetime(2000, 1, 1)

ROUTING_STEP_S = 2
RUNOFF_STEP_S = 30


class Soil(NamedTuple):
    """Green-Ampt 入滲參數。"""

    suction_mm: float
    conductivity_mm_per_h: float
    moisture_deficit: float
    """開始下雨前土壤還能吸水的空間，取孔隙率減田間含水量。"""


# SWMM 5.2 使用手冊附錄 A.2，由英寸換算
SOILS = {
    "sand": Soil(49.0, 120.4, 0.375),
    "loam": Soil(88.9, 3.3, 0.231),
    "clay": Soil(320.0, 0.254, 0.097),
}

# 同手冊附錄 A.6：一般混凝土、短草
IMPERVIOUS_N, PERVIOUS_N = 0.013, 0.15
# 同手冊附錄 A.5：不透水面 0.05 到 0.10 英寸、草地 0.10 到 0.20 英寸，各取中間值再取整數
IMPERVIOUS_STORAGE_MM, PERVIOUS_STORAGE_MM = 2, 4
# 不透水面中沒有窪蓄的比例，SWMM 預設值
ZERO_STORAGE_PCT = 25


class Timing(NamedTuple):
    duration_s: int
    report_s: int
    """輸出間隔，不會超過模擬時間。"""

    @property
    def periods(self) -> int:
        return self.duration_s // self.report_s


def timing(model: UrbanModel) -> Timing:
    duration = max(1, round(model.simulation.duration_min * 60))
    return Timing(duration, min(model.simulation.report_step_s, duration))


def nodes_in_order(model: UrbanModel) -> list[Junction | Outfall | Pond]:
    """SWMM 依檔案裡的順序編號，讀結果時依賴這個順序。"""
    return [*model.junctions, *model.outfalls, *model.ponds]


def links_in_order(model: UrbanModel) -> list[Conduit | Orifice]:
    return [*model.conduits, *model.orifices]


def build_inp(model: UrbanModel) -> str:
    nodes, all_links = nodes_in_order(model), links_in_order(model)
    # SWMM 不允許集水區和節點同名，所以一起編號
    places = _swmm_ids(
        [("node", n.id) for n in nodes] + [("catchment", c.id) for c in model.catchments]
    )
    links = _swmm_ids([("link", c.id) for c in all_links])
    rain_interval_s, rain = _rain(model.rain)
    time = timing(model)
    end = START + timedelta(seconds=time.duration_s)

    def node(id: str) -> str:
        return places["node", id]

    sections: dict[str, Iterable[tuple]] = {
        "OPTIONS": [
            ("FLOW_UNITS", "CMS"),
            ("INFILTRATION", "GREEN_AMPT"),
            ("FLOW_ROUTING", "DYNWAVE"),
            # 只有集水區和出口時沒有管網可算
            ("IGNORE_ROUTING", "NO" if all_links else "YES"),
            ("LINK_OFFSETS", "DEPTH"),
            ("MIN_SLOPE", 0),
            ("ALLOW_PONDING", "NO"),
            ("START_DATE", f"{START:%m/%d/%Y}"),
            ("START_TIME", f"{START:%H:%M:%S}"),
            ("REPORT_START_DATE", f"{START:%m/%d/%Y}"),
            ("REPORT_START_TIME", f"{START:%H:%M:%S}"),
            ("END_DATE", f"{end:%m/%d/%Y}"),
            ("END_TIME", f"{end:%H:%M:%S}"),
            ("REPORT_STEP", _clock(time.report_s)),
            ("WET_STEP", _clock(RUNOFF_STEP_S)),
            ("DRY_STEP", _clock(RUNOFF_STEP_S)),
            ("ROUTING_STEP", min(ROUTING_STEP_S, time.report_s)),
            ("VARIABLE_STEP", 0.75),
            # 預設的 EXTRAN 在剛滿管時水位會瞬間亂跳，步長縮小也不收斂，會誤報冒水
            ("SURCHARGE_METHOD", "SLOT"),
            ("INERTIAL_DAMPING", "PARTIAL"),
            ("NORMAL_FLOW_LIMITED", "BOTH"),
            ("FORCE_MAIN_EQUATION", "H-W"),
        ],
        "EVAPORATION": [("CONSTANT", 0)],
        "RAINGAGES": [("RAIN", "VOLUME", _clock(rain_interval_s), 1, "TIMESERIES", "RAIN")],
        "SUBCATCHMENTS": [
            (
                places["catchment", c.id],
                "RAIN",
                node(c.outlet_id),
                c.area_ha,
                c.impervious_pct,
                c.width_m,
                c.slope_pct,
                0,
            )
            for c in model.catchments
        ],
        "SUBAREAS": [
            (
                places["catchment", c.id],
                IMPERVIOUS_N,
                PERVIOUS_N,
                IMPERVIOUS_STORAGE_MM,
                PERVIOUS_STORAGE_MM,
                ZERO_STORAGE_PCT,
                "OUTLET",
            )
            for c in model.catchments
        ],
        "INFILTRATION": [
            (places["catchment", c.id], *SOILS[c.infiltration.soil]) for c in model.catchments
        ],
        "JUNCTIONS": [(node(j.id), j.invert_m, j.depth_m, 0, 0, 0) for j in model.junctions],
        "OUTFALLS": [
            (node(o.id), o.invert_m, "FIXED", o.boundary.level_m, "NO")
            if isinstance(o.boundary, FixedStage)
            else (node(o.id), o.invert_m, "FREE", "NO")
            for o in model.outfalls
        ],
        # 池面積固定，寫成面積 = 0 × 水深^0 + 常數
        "STORAGE": [
            (node(p.id), p.invert_m, p.depth_m, 0, "FUNCTIONAL", 0, 0, p.area_m2, 0, 0)
            for p in model.ponds
        ],
        "CONDUITS": [
            (
                links["link", c.id],
                node(c.from_id),
                node(c.to_id),
                c.length_m,
                c.roughness_n,
                c.from_offset_m,
                c.to_offset_m,
                0,
                0,
            )
            for c in model.conduits
        ],
        "ORIFICES": [
            (
                links["link", o.id],
                node(o.from_id),
                node(o.to_id),
                "SIDE",
                o.offset_m,
                o.discharge_coefficient,
                "NO",
                0,
            )
            for o in model.orifices
        ],
        "XSECTIONS": [
            (links["link", c.id], "CIRCULAR", c.shape.diameter_m, 0, 0, 0, 1)
            if isinstance(c.shape, Circle)
            else (links["link", c.id], "RECT_CLOSED", c.shape.height_m, c.shape.width_m, 0, 0, 1)
            for c in all_links
        ],
        "TIMESERIES": [("RAIN", _clock(at), depth) for at, depth in rain],
        "REPORT": [("SUBCATCHMENTS", "ALL"), ("NODES", "ALL"), ("LINKS", "ALL")],
        # 畫布的 y 往下增加，SWMM 的地圖往上增加
        "COORDINATES": [(node(n.id), n.x, -n.y) for n in nodes],
        "POLYGONS": [
            (places["catchment", c.id], c.x + dx, -c.y + dy)
            for c in model.catchments
            for dx, dy in ((-20, -20), (20, -20), (20, 20), (-20, 20))
        ],
    }
    lines = ["[TITLE]", "Urban drainage model", ""]
    for name, rows in sections.items():
        lines.append(f"[{name}]")
        lines.extend(" ".join(map(str, row)) for row in rows)
        lines.append("")
    return "\n".join(lines)


def rain_duration_s(rain: UniformRain | RainSeries) -> float:
    if isinstance(rain, UniformRain):
        return rain.duration_min * 60
    return rain.interval_min * 60 * len(rain.depths_mm)


def _rain(rain: UniformRain | RainSeries) -> tuple[int, list[tuple[int, float]]]:
    """回傳記錄間隔，以及每段的開始時間與累積雨量。"""
    if isinstance(rain, RainSeries):
        interval = rain.interval_min * 60
        return interval, [(i * interval, depth) for i, depth in enumerate(rain.depths_mm)]
    duration = max(1, round(rain.duration_min * 60))
    return duration, [(0, rain.total_mm)]


def _clock(seconds: int) -> str:
    return f"{seconds // 3600}:{seconds // 60 % 60:02}:{seconds % 60:02}"


def _swmm_ids(keys: list[tuple[str, str]]) -> dict[tuple[str, str], str]:
    """盡量沿用原編號。SWMM 看不懂的、或不分大小寫時重複的，改用流水號。"""
    taken = {id.upper() for _, id in keys}
    used: set[str] = set()
    result = {}
    for key in keys:
        name = key[1]
        if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,29}", name) or name.upper() in used:
            number = 1
            while (name := f"{key[0][0].upper()}_{number}") in taken or name in used:
                number += 1
        used.add(name.upper())
        result[key] = name
    return result
