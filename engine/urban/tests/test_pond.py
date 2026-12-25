import copy
import math

import pytest

from contracts import (
    Cancelled,
    Catchment,
    Circle,
    Conduit,
    FixedStage,
    Junction,
    Orifice,
    Outfall,
    Pond,
    Project,
    RainSeries,
    Rectangle,
    UniformRain,
    UrbanModel,
    UrbanSimulation,
    check_project,
)
from engine.urban import create_engine
from engine.urban.sizing import size_pond

PLACE = {"x": 0, "y": 0}


@pytest.fixture
def project():
    """一塊開發後的基地流進滯洪池，再由放流孔直接排到出口。"""
    return Project(
        name="滯洪池",
        model=UrbanModel(
            catchments=[
                Catchment(
                    id="C",
                    name="基地",
                    outlet_id="S",
                    area_ha=1,
                    impervious_pct=80,
                    slope_pct=1,
                    width_m=100,
                    **PLACE,
                )
            ],
            junctions=[],
            outfalls=[Outfall(id="O", name="出口", invert_m=0, **PLACE)],
            conduits=[],
            ponds=[Pond(id="S", name="滯洪池", invert_m=0.5, depth_m=1.5, area_m2=500, **PLACE)],
            orifices=[
                Orifice(
                    id="R",
                    name="放流孔",
                    from_id="S",
                    to_id="O",
                    shape=Circle(diameter_m=0.12),
                )
            ],
            rain=RainSeries(label="豪雨", interval_min=60, depths_mm=[25, 50, 25]),
        ),
    )


def run(project):
    engine = create_engine()
    assert check_project(project) == [] and engine.check(project) == []
    result = engine.run(project, lambda fraction: None)
    assert result.status == "ok", result.issues
    return result.data


def codes(project):
    assert check_project(project) == []
    return [issue.code for issue in create_engine().check(project)]


def test_pond_follows_orifice_formula_and_keeps_water(project):
    data = run(project)
    [pond] = [n for n in data.nodes if n.id == "S"]
    [hole] = data.orifices
    assert pond.flood_start_s is None and 1 < pond.max_depth_m < 1.5
    # 孔口公式 Q = C A √(2g(水深 − 直徑/2))
    peak = 0.65 * math.pi * 0.06**2 * math.sqrt(2 * 9.81 * (pond.max_depth_m - 0.06))
    assert hole.max_flow_cms == pytest.approx(peak, rel=0.01)
    assert hole.max_flow_cms < max(data.catchments[0].runoff_cms) / 2
    # 流進的水 = 流出的水 + 留在池裡的水
    stored = pond.depth_m[-1] * 500
    released = sum(hole.flow_cms) * 60
    assert data.catchments[0].runoff_mm * 10 == pytest.approx(stored + released, rel=0.01)


def test_small_pond_overflows(project):
    project.model.ponds[0].area_m2 = 50
    [pond] = [n for n in run(project).nodes if n.id == "S"]
    assert pond.max_depth_m == pytest.approx(1.5)
    assert pond.flood_volume_m3 > 100 and pond.flood_start_s > 0


def test_pond_in_a_pipe_network(project):
    """物件順序混在一起時，結果仍要對到正確的物件。"""
    model = project.model
    model.junctions = [Junction(id="J", name="人孔", invert_m=0.4, depth_m=2, **PLACE)]
    model.conduits = [
        Conduit(
            id="P",
            name="水管",
            from_id="J",
            to_id="O",
            length_m=50,
            roughness_n=0.013,
            shape=Circle(diameter_m=0.6),
        )
    ]
    model.orifices[0].to_id = "J"
    model.orifices[0].shape = Rectangle(width_m=0.2, height_m=0.1)
    data = run(project)
    assert [n.id for n in data.nodes] == ["J", "O", "S"]
    assert data.nodes[2].max_depth_m > 0.5 > data.nodes[0].max_depth_m
    assert data.conduits[0].max_flow_cms == pytest.approx(data.orifices[0].max_flow_cms, rel=0.02)


def test_checks(project):
    def changed(change):
        changed_project = copy.deepcopy(project)
        change(changed_project.model)
        return codes(changed_project)

    assert codes(project) == []
    assert changed(lambda m: setattr(m.orifices[0], "offset_m", 1.45)) == [
        "swmm.orifice_above_pond"
    ]
    assert changed(lambda m: setattr(m.ponds[0], "invert_m", -0.5)) == ["swmm.orifice_below_outlet"]


@pytest.mark.parametrize("target", [0.1, 0.03])
def test_size_pond(project, target):
    before = copy.deepcopy(project)
    fractions = []
    size = size_pond(project, "S", target, fractions.append)
    assert project == before
    assert fractions == sorted(fractions) and fractions[-1] < 1
    [hole] = size.result.data.orifices
    assert 0.95 * target < hole.max_flow_cms <= target
    assert all(n.flood_start_s is None for n in size.result.data.nodes)

    # 再小 3% 就會溢出，表示已經是最小的池子
    size.project.model.ponds[0].area_m2 *= 0.97
    assert any(n.flood_start_s is not None for n in run(size.project).nodes)


def test_size_pond_when_no_pond_is_needed(project):
    size = size_pond(project, "S", 5.0, lambda fraction: None)
    assert size.result.status == "ok"
    assert size.project.model.ponds[0].area_m2 <= 5


def test_size_pond_reports_impossible_case(project):
    project.model.outfalls[0].boundary = FixedStage(level_m=3)
    size = size_pond(project, "S", 0.03, lambda fraction: None)
    assert size.project is None and size.result.status == "failed"
    assert [issue.code for issue in size.result.issues] == ["swmm.no_pond_size"]


def test_size_pond_can_be_cancelled(project):
    def cancel(fraction):
        if fraction > 0.2:
            raise Cancelled

    with pytest.raises(Cancelled):
        size_pond(project, "S", 0.03, cancel)


def test_size_pond_with_almost_no_rain(project):
    project.model.rain = UniformRain(label="x", duration_min=10, total_mm=0)
    project.model.simulation = UrbanSimulation(duration_min=30)
    assert size_pond(project, "S", 0.03, lambda fraction: None).result.status == "ok"
