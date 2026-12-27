"""與引擎無關的檢查：編號、連接關係、斷面形狀。數值範圍在讀檔時已由格式擋下。"""

from __future__ import annotations

import math
import re
from collections import Counter
from collections.abc import Iterable, Iterator
from typing import Any

import msgspec

from contracts.issues import Issue, Target
from contracts.project import CrossSection, Project, RiverModel, SwmmModel, UrbanModel

_KINDS = {
    "catchments": "catchment",
    "junctions": "junction",
    "outfalls": "outfall",
    "conduits": "conduit",
    "ponds": "pond",
    "orifices": "orifice",
    "reaches": "reach",
    "sections": "section",
    "profiles": "flow_profile",
}


def parse_project(raw: Any) -> Project | Issue:
    """把畫面傳來的資料轉成 Project。數值不合格式時，回傳指向該物件的問題。"""
    try:
        return msgspec.convert(raw, Project)
    except msgspec.ValidationError as error:
        return _invalid_value(raw, str(error))


def _invalid_value(raw: Any, detail: str) -> Issue:
    # msgspec 的訊息結尾是位置，例如：- at `$.model.conduits[0].length_m`
    match = re.search(r"at `\$\.?(.*)`$", detail)
    path = re.findall(r"\w+", match[1]) if match else []
    kind = field = name = id = None
    value = raw
    for position, key in enumerate(path):
        try:
            value = value[int(key)] if isinstance(value, list) else value[key]
        except (KeyError, IndexError, TypeError, ValueError):
            break
        if key.isdigit() and path[position - 1] in _KINDS and isinstance(value, dict):
            kind, id, name = _KINDS[path[position - 1]], value.get("id"), value.get("name")
            field = path[position + 1] if position + 1 < len(path) else None
    where = f"「{name}」" if name else "模型"
    return Issue(
        severity="error",
        code="model.invalid_value",
        message=f"{where}有一個數值空白或不合理。",
        fix="請檢查這個物件的數值，長度、面積等必須大於 0。",
        target=Target(kind=kind, id=id if isinstance(id, str) else None, field=field)
        if kind
        else None,
    )


def check_project(project: Project) -> list[Issue]:
    match project.model:
        case UrbanModel() as model:
            return list(_check_urban(model))
        case RiverModel() as model:
            return list(_check_river(model))
        case SwmmModel():
            # 進階模式的檢查在 M4 做；目前交給 SWMM 自己報錯
            return []


def _error(code: str, message: str, fix: str, target: Target | None = None) -> Issue:
    return Issue(severity="error", code=f"model.{code}", message=message, fix=fix, target=target)


def _duplicates(items: Iterable[tuple[str, str]]) -> Iterator[Issue]:
    """items 是（物件種類, 編號）。"""
    items = list(items)
    counts = Counter(id for _, id in items)
    reported = set()
    for kind, id in items:
        if counts[id] > 1 and id not in reported:
            reported.add(id)
            yield _error(
                "duplicate_id",
                f"有 {counts[id]} 個物件的編號都是「{id}」。",
                "請把編號改成不重複。",
                Target(kind=kind, id=id, field="id"),
            )


def _check_urban(model: UrbanModel) -> Iterator[Issue]:
    nodes = [("junction", n.id) for n in model.junctions]
    nodes += [("outfall", n.id) for n in model.outfalls]
    nodes += [("pond", n.id) for n in model.ponds]
    yield from _duplicates(nodes)
    links = [("conduit", c) for c in model.conduits] + [("orifice", o) for o in model.orifices]
    yield from _duplicates((kind, link.id) for kind, link in links)
    yield from _duplicates(("catchment", c.id) for c in model.catchments)

    if not model.catchments:
        yield _error("no_catchment", "模型裡沒有土地，雨水沒有地方落下。", "請新增一塊土地。")
    if not model.outfalls:
        yield _error("no_outfall", "模型裡沒有出口，水排不出去。", "請新增一個出口。")

    node_ids = {id for _, id in nodes}
    for catchment in model.catchments:
        if catchment.outlet_id not in node_ids:
            yield _error(
                "missing_outlet",
                f"「{catchment.name}」的水沒有接到人孔、滯洪池或出口。",
                "請把這塊土地連到一個人孔、滯洪池或出口。",
                Target(kind="catchment", id=catchment.id, field="outlet_id"),
            )

    downstream: dict[str, list[str]] = {}
    pond_ids = {p.id for p in model.ponds}
    for kind, link in links:
        connected = True
        for field, id in (("from_id", link.from_id), ("to_id", link.to_id)):
            if id not in node_ids:
                connected = False
                yield _error(
                    "missing_node",
                    f"「{link.name}」有一端沒有接好。",
                    "請把兩端都接到人孔、滯洪池或出口。",
                    Target(kind=kind, id=link.id, field=field),
                )
        if connected and link.from_id == link.to_id:
            yield _error(
                "self_loop",
                f"「{link.name}」的兩端接在同一個地方。",
                "請把其中一端改接到別的地方。",
                Target(kind=kind, id=link.id, field="to_id"),
            )
        if kind == "orifice" and link.from_id in node_ids - pond_ids:
            yield _error(
                "orifice_not_on_pond",
                f"「{link.name}」不是從滯洪池放水。",
                "請把放流孔的上游端接到滯洪池，其他地方請改用水管。",
                Target(kind="orifice", id=link.id, field="from_id"),
            )
        downstream.setdefault(link.from_id, []).append(link.to_id)

    outfall_ids = {o.id for o in model.outfalls}
    if outfall_ids:
        for kind, node in (
            *(("junction", j) for j in model.junctions),
            *(("pond", p) for p in model.ponds),
        ):
            if not _reaches(node.id, downstream, outfall_ids):
                yield _error(
                    "no_path_to_outfall",
                    f"「{node.name}」的水流不到任何出口。",
                    "請用水管（滯洪池也可以用放流孔）把它往下游接到出口，並確認方向。",
                    Target(kind=kind, id=node.id),
                )


def _reaches(start: str, downstream: dict[str, list[str]], goals: set[str]) -> bool:
    pending, seen = [start], {start}
    while pending:
        node = pending.pop()
        if node in goals:
            return True
        for following in downstream.get(node, ()):
            if following not in seen:
                seen.add(following)
                pending.append(following)
    return False


def _check_river(model: RiverModel) -> Iterator[Issue]:
    yield from _duplicates(("reach", r.id) for r in model.reaches)
    yield from _duplicates(("section", s.id) for r in model.reaches for s in r.sections)
    yield from _duplicates(("flow_profile", p.id) for p in model.flow.profiles)

    for reach in model.reaches:
        for upper, lower in zip(reach.sections, reach.sections[1:], strict=False):
            if upper.station_m <= lower.station_m:
                yield _error(
                    "section_order",
                    f"「{lower.name}」應該在「{upper.name}」的下游，但位置的數字沒有比較小。",
                    "請修改斷面位置，越上游數字要越大。",
                    Target(kind="section", id=lower.id, field="station_m"),
                )
        for section in reach.sections:
            yield from _check_section(section)


def _check_section(section: CrossSection) -> Iterator[Issue]:
    xs = [p.x_m for p in section.points]
    if any(b < a for a, b in zip(xs, xs[1:], strict=False)):
        yield _error(
            "section_points_order",
            f"「{section.name}」的地形點沒有由左到右排列。",
            "請依水平距離由小到大排列。",
            Target(kind="section", id=section.id, field="points"),
        )
    for field, x, side in (
        ("left_bank_x_m", section.left_bank_x_m, "左"),
        ("right_bank_x_m", section.right_bank_x_m, "右"),
    ):
        if not any(math.isclose(x, p, abs_tol=1e-6) for p in xs):
            yield _error(
                "bank_not_on_point",
                f"「{section.name}」的{side}岸沒有落在地形點上。",
                f"請把{side}岸移到其中一個地形點。",
                Target(kind="section", id=section.id, field=field),
            )
    if section.left_bank_x_m >= section.right_bank_x_m:
        yield _error(
            "bank_order",
            f"「{section.name}」的左岸不在右岸的左邊。",
            "請重新指定左右岸的位置。",
            Target(kind="section", id=section.id, field="left_bank_x_m"),
        )
