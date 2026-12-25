"""用真實引擎產生結果頁測試用的資料。引擎或範例改變後重跑：

uv run python ui/results/fixtures/make.py
"""

import copy
import sys
from pathlib import Path

HERE = Path(__file__).parent
ROOT = HERE.parents[2]
sys.path.insert(0, str(ROOT))

import msgspec  # noqa: E402

from contracts import (  # noqa: E402
    Assumption,
    Catchment,
    Circle,
    Orifice,
    Outfall,
    Pond,
    Project,
    RainSeries,
    UrbanModel,
    check_project,
    load_project,
)
from engine.river import create_engine as river_engine  # noqa: E402
from engine.urban import create_engine as urban_engine  # noqa: E402
from engine.urban.sizing import size_pond  # noqa: E402

EXAMPLES = ROOT / "content" / "examples"


def rounded(value):
    if isinstance(value, float):
        return round(value, 5)
    if isinstance(value, list):
        return [rounded(v) for v in value]
    if isinstance(value, dict):
        return {k: rounded(v) for k, v in value.items()}
    return value


def save(name, project, result=None):
    assert check_project(project) == []
    if result is None:
        engine = urban_engine() if isinstance(project.model, UrbanModel) else river_engine()
        result = engine.run(project, lambda fraction: None)
    assert result.status == "ok", result.issues
    result.elapsed_s = 0.0
    raw = {"project": msgspec.to_builtins(project), "result": rounded(msgspec.to_builtins(result))}
    (HERE / f"{name}.json").write_bytes(msgspec.json.encode(raw) + b"\n")
    return result


def drainage():
    project = load_project(EXAMPLES / "urban.project.json")
    project.model.simulation.report_step_s = 120
    save("drainage-flooded", project)
    project.model.conduits[2].shape = Circle(diameter_m=0.5)
    save("drainage-ok", project)


def pond():
    place = {"x": 0, "y": 0}
    site = {"id": "C1", "name": "基地", "area_ha": 1, "slope_pct": 1, "width_m": 100, **place}
    rain = RainSeries(label="豪雨", interval_min=60, depths_mm=[25, 50, 25])
    outfall = Outfall(id="O1", name="出口", invert_m=0, **place)
    before = Project(
        name="開發前",
        model=UrbanModel(
            catchments=[Catchment(outlet_id="O1", impervious_pct=5, **site)],
            junctions=[],
            outfalls=[outfall],
            conduits=[],
            rain=rain,
        ),
    )
    before.model.simulation.report_step_s = 120
    allowed = max(save("pond-before", before).data.catchments[0].runoff_cms)
    after = copy.deepcopy(before)
    after.name = "滯洪池"
    after.model.catchments = [Catchment(outlet_id="S1", impervious_pct=80, **site)]
    after.model.ponds = [
        Pond(id="S1", name="滯洪池", invert_m=0.5, depth_m=1.5, area_m2=100, **place)
    ]
    after.model.orifices = [
        Orifice(id="R1", name="放流孔", from_id="S1", to_id="O1", shape=Circle(diameter_m=0.2))
    ]
    after.assumptions = [
        Assumption(path="/model/ponds/0/depth_m", label="池子深度假設為 1.5 公尺")
    ]
    save("pond-too-small", after)
    sized = size_pond(after, "S1", allowed, lambda fraction: None)
    save("pond-sized", sized.project, sized.result)


def river():
    project = load_project(EXAMPLES / "river.project.json")
    save("river-flooded", project)
    heavy = copy.deepcopy(project)
    heavy.model.flow.profiles[0].name = "大雨"
    heavy.model.flow.profiles[0].discharge_cms = 36.1
    heavy.model.flow.profiles[0].estimate.intensity_mm_per_h = 40
    save("river-ok", heavy)
    # 河底和河面都加寬 5 公尺
    for section in project.model.reaches[0].sections:
        for point in section.points[4:]:
            point.x_m += 5
        section.right_bank_x_m += 5
    save("channel-widened", project)


if __name__ == "__main__":
    drainage()
    pond()
    river()
