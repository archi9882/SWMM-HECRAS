import copy
import math
import subprocess
import sys
import tempfile
from pathlib import Path

import msgspec
import pytest

import contracts
from app import registry
from app.api import Api
from contracts import (
    Cancelled,
    Catchment,
    Circle,
    Conduit,
    FixedStage,
    Junction,
    Outfall,
    Project,
    RainSeries,
    Rectangle,
    SoilPreset,
    UniformRain,
    UrbanModel,
    UrbanSimulation,
    check_project,
)
from engine.urban import create_engine
from engine.urban import engine as engine_module
from engine.urban.inp import build_inp

SAMPLE = Path(contracts.__file__).parent / "samples" / "urban.project.json"

OFFICIAL_PEAK_FLOW = {"P1": 0.180, "P2": 0.180, "P3": 0.268}
OFFICIAL_MAX_DEPTH = {"J1": 0.74, "J2": 1.13, "J3": 1.50}
OFFICIAL_J3_FLOOD_M3 = 826


@pytest.fixture
def sample():
    return contracts.load_project(SAMPLE)


def run(project, progress=lambda fraction: None):
    engine = create_engine()
    assert not contracts.has_errors(check_project(project) + engine.check(project))
    return engine.run(project, progress)


def codes(project):
    assert check_project(project) == []
    return [issue.code for issue in create_engine().check(project)]


def by_id(items):
    return {item.id: item for item in items}


def test_sample_matches_official_swmm(sample):
    """對照值來自 EPA 原始碼 v5.2.4 自行編譯的 runswmm，輸入是本模組匯出的 .inp。"""
    before = copy.deepcopy(sample)
    fractions = []
    result = run(sample, fractions.append)
    assert sample == before
    assert (result.status, result.engine_version, result.issues) == ("ok", "5.2.4", [])
    data = result.data
    conduits, nodes = by_id(data.conduits), by_id(data.nodes)
    for id, flow in OFFICIAL_PEAK_FLOW.items():
        assert conduits[id].max_flow_cms == pytest.approx(flow, rel=0.01)
    for id, depth in OFFICIAL_MAX_DEPTH.items():
        assert nodes[id].max_depth_m == pytest.approx(depth, rel=0.01)
    assert nodes["J3"].flood_volume_m3 == pytest.approx(OFFICIAL_J3_FLOOD_M3, rel=0.01)
    assert abs(data.runoff_error_pct) < 0.1 and abs(data.routing_error_pct) < 0.1

    assert data.times_s[0] == 60 and data.times_s[-1] == 300 * 60
    series = [data.rainfall_mm_per_h]
    series += [s for n in data.nodes for s in (n.depth_m, n.flooding_cms)]
    series += [s for c in data.conduits for s in (c.flow_cms, c.velocity_ms, c.fullness)]
    series += [c.runoff_cms for c in data.catchments]
    assert {len(s) for s in series} == {len(data.times_s)}
    assert fractions == sorted(fractions) and 0 <= fractions[0] and fractions[-1] <= 1


def test_events_agree_with_series(sample):
    data = run(sample).data
    nodes, conduits = by_id(data.nodes), by_id(data.conduits)
    assert nodes["J1"].flood_start_s is None and nodes["J1"].flood_volume_m3 == 0
    flooding = nodes["J3"].flooding_cms
    first = next(t for t, q in zip(data.times_s, flooding, strict=True) if q > 0)
    assert first - 60 <= nodes["J3"].flood_start_s <= first
    assert sum(flooding) * 60 == pytest.approx(nodes["J3"].flood_volume_m3, rel=0.01)

    full = [f >= 0.999 for f in conduits["P1"].fullness]
    first = data.times_s[full.index(True)]
    # 圖上是整條水管的平均水深，滿管看的是上游端，所以時間會差一點
    assert first - 60 <= conduits["P1"].full_start_s <= first + 60
    assert sum(full) * 60 == pytest.approx(conduits["P1"].full_duration_s, abs=300)
    # 太細的是 P3。它的出口端永遠不滿，但仍要最先被認出來，不能怪到上游的水管
    assert min(data.conduits, key=lambda c: c.full_start_s).id == "P3"
    rain = data.catchments[0]
    assert rain.rainfall_mm == pytest.approx(200, abs=0.01)
    assert rain.infiltration_mm + rain.runoff_mm == pytest.approx(200, abs=3)


def test_steady_flow_matches_hand_calculation():
    """全鋪水泥、雨下很久時，流量等於雨強乘面積，水深符合曼寧公式。"""
    names = {"x": 0, "y": 0}
    model = UrbanModel(
        catchments=[
            Catchment(
                id="C",
                name="區",
                outlet_id="J1",
                area_ha=1,
                impervious_pct=100,
                slope_pct=1,
                width_m=100,
                **names,
            )
        ],
        junctions=[
            Junction(id="J1", name="1", invert_m=12, depth_m=2, **names),
            Junction(id="J2", name="2", invert_m=11, depth_m=2, **names),
        ],
        outfalls=[Outfall(id="O", name="出口", invert_m=10, **names)],
        conduits=[
            Conduit(
                id=id,
                name=id,
                from_id=start,
                to_id=end,
                length_m=200,
                roughness_n=0.013,
                shape=Rectangle(width_m=0.5, height_m=0.8),
            )
            for id, start, end in (("P1", "J1", "J2"), ("P2", "J2", "O"))
        ],
        rain=UniformRain(label="雨", duration_min=240, total_mm=4 * 72),
        simulation=UrbanSimulation(duration_min=240),
    )
    data = run(Project(name="x", model=model)).data
    flow = 72 * 1 / 360
    pipe = data.conduits[0]
    assert pipe.flow_cms[-1] == pytest.approx(flow, rel=0.01)
    depth = pipe.fullness[-1] * 0.8
    area, perimeter = 0.5 * depth, 0.5 + 2 * depth
    slope = 1 / math.sqrt(200**2 - 1)
    manning = area * (area / perimeter) ** (2 / 3) * math.sqrt(slope) / 0.013
    assert manning == pytest.approx(flow, rel=0.02)


def test_soils_order_and_series_rain(sample):
    sample.model.rain = RainSeries(label="自訂", interval_min=30, depths_mm=[10, 0, 30, 5])
    infiltration = {}
    for soil in ("sand", "loam", "clay"):
        for catchment in sample.model.catchments:
            catchment.infiltration = SoilPreset(soil=soil)
        data = run(sample).data
        infiltration[soil] = data.catchments[0].infiltration_mm
    assert infiltration["sand"] > infiltration["loam"] > infiltration["clay"] > 0
    assert data.catchments[0].rainfall_mm == pytest.approx(45, abs=0.01)
    # 第 10、45、75、105 分鐘
    rates = [data.rainfall_mm_per_h[minute - 1] for minute in (10, 45, 75, 105, 130)]
    assert rates == pytest.approx([20, 0, 60, 10, 0], abs=0.01)


def test_fixed_stage_backs_water_up(sample):
    sample.model.rain.total_mm = 10
    free = by_id(run(sample).data.nodes)["J3"].max_depth_m
    sample.model.outfalls[0].boundary = FixedStage(level_m=8.3)
    assert by_id(run(sample).data.nodes)["J3"].max_depth_m > max(free, 0.79)


@pytest.mark.parametrize("minutes", [0.01, 0.5, 20.3])
def test_short_simulation(sample, minutes):
    sample.model.simulation.duration_min = minutes
    data = run(sample).data
    assert data.times_s and data.times_s[-1] <= max(1, minutes * 60)


@pytest.mark.parametrize("minutes", [0.3, 179.95, 1500])
def test_rain_of_any_duration_keeps_its_total(sample, minutes):
    sample.model.rain = UniformRain(label="x", duration_min=minutes, total_mm=12)
    sample.model.simulation = UrbanSimulation(duration_min=minutes + 60, report_step_s=300)
    assert run(sample).data.catchments[0].rainfall_mm == pytest.approx(12, rel=0.001)


def test_cancel_then_run_again(sample):
    def cancel(fraction):
        if fraction > 0.3:
            raise Cancelled

    with pytest.raises(Cancelled):
        run(sample, cancel)
    assert run(sample).status == "ok"


def test_swmm_error_is_explained_and_recoverable(sample, monkeypatch, caplog):
    broken = build_inp(sample.model).replace("DYNWAVE", "NONSENSE")
    with monkeypatch.context() as patch:
        patch.setattr(engine_module, "build_inp", lambda model: broken)
        result = run(sample)
    assert result.status == "failed" and result.data is None
    assert [issue.code for issue in result.issues] == ["swmm.failed"]
    assert "ERROR 205" in caplog.text
    assert run(sample).status == "ok"


@pytest.mark.parametrize(("error", "status"), [(7.0, "ok"), (-20.0, "failed")])
def test_poor_water_balance_is_reported(sample, monkeypatch, error, status):
    monkeypatch.setattr(engine_module.solver, "swmm_get_mass_balance", lambda: (0.0, error, 0.0))
    result = run(sample)
    assert result.status == status
    assert [issue.code for issue in result.issues] == ["swmm.water_balance"]


@pytest.mark.parametrize("short_names", [True, False])
def test_chinese_temp_folder(sample, tmp_path, monkeypatch, short_names):
    folder = tmp_path / "王小明"
    folder.mkdir()
    monkeypatch.setattr(tempfile, "tempdir", str(folder))
    if not short_names:
        monkeypatch.setattr(engine_module, "_short_path", lambda path: path)
    assert run(sample).status == "ok"
    assert list(folder.iterdir()) == []


def test_ids_swmm_cannot_read(sample):
    expected = run(sample).data
    model = sample.model
    # 空白、分號、中文、只差大小寫，以及集水區和人孔同名
    renames = {"J1": "人孔 1;", "J2": "a", "J3": "A", "O1": "N_1"}
    for node in (*model.junctions, *model.outfalls):
        node.id = renames[node.id]
    for conduit, id in zip(model.conduits, ["管 1", "[x]", '"'], strict=True):
        conduit.id = id
        conduit.from_id, conduit.to_id = renames[conduit.from_id], renames[conduit.to_id]
    model.catchments[0].id, model.catchments[1].id = "a", "*"
    for catchment in model.catchments:
        catchment.outlet_id = renames[catchment.outlet_id]
    data = run(sample).data
    assert [n.id for n in data.nodes] == list(renames.values())
    assert [c.id for c in data.conduits] == ["管 1", "[x]", '"']
    assert [c.max_flow_cms for c in data.conduits] == [c.max_flow_cms for c in expected.conduits]


def test_export_is_ascii_and_never_overwrites(sample, tmp_path):
    engine = create_engine()
    # Windows 版 SWMM 打不開含中文的檔名
    sample.name = "我的/社區"
    first, second = (engine.export(sample, tmp_path)[0] for _ in range(2))
    assert (first.name, second.name) == ("model.inp", "model (2).inp")
    assert first.read_bytes().isascii()
    assert first.read_text().split() == build_inp(sample.model).split()


def test_checks(sample):
    assert codes(sample) == []
    base = sample.model

    def changed(change):
        project = copy.deepcopy(sample)
        change(project.model)
        return codes(project)

    def two_pipes_to_outfall(model):
        model.conduits.append(copy.copy(model.conduits[2]))
        model.conduits[-1].id = "P4"

    def thick(model):
        model.conduits[1].shape = Circle(diameter_m=1.6)

    def uphill(model):
        model.conduits[1].to_offset_m = 0.7

    def flat(model):
        model.conduits[1].to_offset_m = 0.5

    assert changed(two_pipes_to_outfall) == ["swmm.outfall_many_conduits"]
    assert changed(thick) == ["swmm.conduit_above_ground"] * 2
    assert changed(uphill) == ["swmm.conduit_uphill"]
    assert changed(flat) == ["swmm.conduit_flat"]
    assert changed(lambda m: setattr(m.conduits[0], "length_m", 0.4)) == ["swmm.conduit_too_steep"]
    assert changed(lambda m: setattr(m.catchments[0], "slope_pct", 0)) == ["swmm.flat_catchment"]
    assert changed(lambda m: setattr(m.rain, "total_mm", 0)) == ["swmm.no_rain"]
    assert changed(lambda m: setattr(m.simulation, "duration_min", 60)) == ["swmm.rain_cut_off"]
    assert changed(lambda m: setattr(m.simulation, "duration_min", 1e9)) == [
        "swmm.simulation_too_long"
    ]
    base.catchments = [base.catchments[0]]
    base.catchments[0].outlet_id = "O1"
    base.junctions, base.conduits = [], []
    assert codes(sample) == ["swmm.no_conduit"]
    data = run(sample).data
    assert max(data.catchments[0].runoff_cms) > 0.1
    assert [(n.id, n.max_depth_m, n.flood_start_s) for n in data.nodes] == [("O1", 0, None)]


def test_runs_through_the_app():
    raw = msgspec.json.decode(SAMPLE.read_bytes())
    registry.load_engine.cache_clear()
    assert registry.engine_info("swmm").available
    result = Api().run(raw, "swmm")
    assert result["status"] == "ok" and result["issues"] == []


def test_import_does_not_load_the_window_library():
    """計算模組要能單獨使用，不依賴桌面視窗。"""
    code = "import sys, engine.urban; sys.exit('webview' in sys.modules or 'app' in sys.modules)"
    root = Path(contracts.__file__).parents[1]
    assert subprocess.run([sys.executable, "-c", code], cwd=root).returncode == 0


def test_light_rain_never_fills_pipes(sample):
    sample.model.rain.total_mm = 10
    for conduit in run(sample).data.conduits:
        assert max(conduit.fullness) < 1
        assert conduit.full_start_s is None and conduit.full_duration_s == 0
