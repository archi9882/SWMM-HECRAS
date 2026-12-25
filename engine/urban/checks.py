"""SWMM 特有的限制。編號、連接關係等共用檢查在 contracts/validate.py。"""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Iterator

from contracts import Conduit, Issue, Orifice, Rectangle, Target, UniformRain, UrbanModel
from engine.urban.inp import links_in_order, nodes_in_order, rain_duration_s, timing

MAX_PERIODS = 100_000
MAX_DURATION_S = 366 * 86400
# 高低差比這個小時，SWMM 會自己改用這個值（0.001 英尺）
MIN_DROP_M = 0.0003048


def _issue(severity, code, message, fix, kind, id=None, field=None) -> Issue:
    return Issue(
        severity=severity,
        code=f"swmm.{code}",
        message=message,
        fix=fix,
        target=Target(kind=kind, id=id, field=field),
    )


def check_urban(model: UrbanModel) -> Iterator[Issue]:
    yield from _check_outfalls(model)
    yield from _check_conduits(model)
    yield from _check_orifices(model)
    for catchment in model.catchments:
        if catchment.slope_pct == 0:
            yield _issue(
                "error",
                "flat_catchment",
                f"「{catchment.name}」的地面完全沒有坡度，雨水不會流動。",
                "請把坡度改成大於 0，很平的地可以填 0.1%。",
                "catchment",
                catchment.id,
                "slope_pct",
            )
    yield from _check_time(model)


def _check_outfalls(model: UrbanModel) -> Iterator[Issue]:
    attached: dict[str, list[Conduit | Orifice]] = defaultdict(list)
    links = links_in_order(model)
    for link in links:
        attached[link.from_id].append(link)
        attached[link.to_id].append(link)
    for outfall in model.outfalls:
        if len(attached[outfall.id]) > 1:
            yield _issue(
                "error",
                "outfall_many_conduits",
                f"「{outfall.name}」接了 {len(attached[outfall.id])} 條水管或放流孔，"
                "但出口只能接一條。",
                "請先把水管匯集到一個人孔，再用一條水管接到出口，或新增另一個出口。",
                "outfall",
                outfall.id,
            )
    if not links:
        yield Issue(
            severity="warning",
            code="swmm.no_conduit",
            message="模型裡沒有水管，只會算出地面流出多少水。",
            fix="想知道水管夠不夠用，請新增人孔，並用水管接到出口。",
        )


def _check_conduits(model: UrbanModel) -> Iterator[Issue]:
    inverts = {n.id: n.invert_m for n in nodes_in_order(model)}
    tops = {n.id: (n, "地面") for n in model.junctions}
    tops |= {n.id: (n, "池頂") for n in model.ponds}
    for conduit in model.conduits:
        ends = (
            (conduit.from_id, conduit.from_offset_m, "from_offset_m"),
            (conduit.to_id, conduit.to_offset_m, "to_offset_m"),
        )
        height = shape_height(conduit)
        for node_id, offset, field in ends:
            node, top = tops.get(node_id, (None, ""))
            # SWMM 遇到這種情況會自己把人孔加深，算出來的就不是使用者畫的模型
            if node and offset + height > node.depth_m + 1e-6:
                yield _issue(
                    "error",
                    "conduit_above_ground",
                    f"「{conduit.name}」的頂端比「{node.name}」的{top}還高。",
                    f"請把「{node.name}」加深，或把水管改細、放低。",
                    "conduit",
                    conduit.id,
                    field if offset else "shape",
                )
        start, end = (inverts[id] + offset for id, offset, _ in ends)
        drop = start - end
        if abs(drop) >= conduit.length_m:
            yield _issue(
                "error",
                "conduit_too_steep",
                f"「{conduit.name}」兩端的高低差比水管長度還大。",
                "請檢查水管長度和兩端人孔的底部高程。",
                "conduit",
                conduit.id,
                "length_m",
            )
        elif drop < -MIN_DROP_M:
            yield _issue(
                "warning",
                "conduit_uphill",
                f"「{conduit.name}」往上斜，下游端比上游端高 {-drop:.2f} 公尺，水容易倒流或積住。",
                "如果不是故意的，請把下游端放低，或確認水管方向。",
                "conduit",
                conduit.id,
            )
        elif drop < MIN_DROP_M:
            yield _issue(
                "warning",
                "conduit_flat",
                f"「{conduit.name}」幾乎沒有坡度，水會流得很慢。",
                "可以把下游端放低一點，讓水管往下斜。",
                "conduit",
                conduit.id,
            )


def _check_orifices(model: UrbanModel) -> Iterator[Issue]:
    nodes = {n.id: n for n in nodes_in_order(model)}
    for orifice in model.orifices:
        pond, below = nodes[orifice.from_id], nodes[orifice.to_id]
        if orifice.offset_m + shape_height(orifice) > pond.depth_m + 1e-6:
            yield _issue(
                "error",
                "orifice_above_pond",
                f"「{orifice.name}」的頂端比「{pond.name}」的池頂還高。",
                "請把放流孔改小、放低，或把池子加深。",
                "orifice",
                orifice.id,
                "offset_m" if orifice.offset_m else "shape",
            )
        # SWMM 遇到這種情況會自己把孔抬高
        if pond.invert_m + orifice.offset_m < below.invert_m - 1e-6:
            yield _issue(
                "error",
                "orifice_below_outlet",
                f"「{orifice.name}」比下游的「{below.name}」底部還低，水放不乾淨。",
                f"請把放流孔或「{pond.name}」抬高，或把「{below.name}」放低。",
                "orifice",
                orifice.id,
                "offset_m",
            )


def _check_time(model: UrbanModel) -> Iterator[Issue]:
    time = timing(model)
    if time.duration_s > MAX_DURATION_S or time.periods > MAX_PERIODS:
        yield _issue(
            "error",
            "simulation_too_long",
            "模擬時間太長，結果會多到無法顯示。",
            "請縮短模擬時間，或把結果的時間間隔加大。",
            "simulation",
            field="duration_min",
        )
    rain = model.rain
    total = rain.total_mm if isinstance(rain, UniformRain) else sum(rain.depths_mm)
    if total == 0:
        yield _issue("warning", "no_rain", "雨量是 0，不會有水流進水管。", "請輸入雨量。", "rain")
    elif rain_duration_s(rain) > time.duration_s + 1:
        yield _issue(
            "warning",
            "rain_cut_off",
            "模擬在雨停之前就結束了，後面的雨沒有算進去。",
            "請把模擬時間加長，最好比下雨時間多一到兩個小時。",
            "simulation",
            field="duration_min",
        )


def shape_height(link: Conduit | Orifice) -> float:
    shape = link.shape
    return shape.height_m if isinstance(shape, Rectangle) else shape.diameter_m
