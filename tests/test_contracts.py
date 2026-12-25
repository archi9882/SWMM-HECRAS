import copy
from pathlib import Path

import msgspec
import pytest

import contracts
from contracts import generate

SAMPLES = Path(contracts.__file__).parent / "samples"


def sample(kind):
    return contracts.load_project(SAMPLES / f"{kind}.project.json")


def result(kind):
    return msgspec.json.decode(
        (SAMPLES / f"{kind}.result.json").read_bytes(), type=contracts.RunResult
    )


def codes(project):
    return [issue.code for issue in contracts.check_project(project)]


@pytest.mark.parametrize("kind", ["urban", "river"])
def test_sample_project_is_valid_and_round_trips(kind, tmp_path):
    project = sample(kind)
    assert codes(project) == []
    path = tmp_path / "案例.json"
    contracts.save_project(project, path)
    assert contracts.load_project(path) == project
    assert list(tmp_path.iterdir()) == [path]


def test_urban_sample_result_matches_project():
    model, data = sample("urban").model, result("urban").data
    assert [c.id for c in data.conduits] == [c.id for c in model.conduits]
    assert {n.id for n in data.nodes} == {n.id for n in [*model.junctions, *model.outfalls]}
    series = [data.rainfall_mm_per_h]
    series += [s for n in data.nodes for s in (n.depth_m, n.flooding_cms)]
    series += [s for c in data.conduits for s in (c.flow_cms, c.velocity_ms, c.fullness)]
    series += [c.runoff_cms for c in data.catchments]
    assert {len(s) for s in series} == {len(data.times_s)}
    assert any(n.flood_volume_m3 > 0 for n in data.nodes)


def test_river_sample_result_matches_project():
    model, data = sample("river").model, result("river").data
    assert [p.profile_id for p in data.profiles] == [p.id for p in model.flow.profiles]
    sections = data.profiles[0].sections
    assert [s.section_id for s in sections] == [s.id for s in model.reaches[0].sections]
    assert any(s.above_left_bank_m > 0 for s in sections)


def test_generated_typescript_is_current():
    assert generate.OUTPUT.read_text(encoding="utf-8") == generate.generate()


@pytest.mark.parametrize(
    ("data", "message"),
    [
        (b"not json", "不是專案檔"),
        (b"\xff\xfe\x00", "不是專案檔"),
        (b'{"schema_version": 999, "future": 1}', "較新版"),
        (b'{"schema_version": 0}', "版本不正確"),
        (b'{"schema_version": 1, "name": "x"}', "內容有誤"),
    ],
)
def test_bad_file_gives_readable_message(data, message):
    with pytest.raises(contracts.ProjectFileError, match=message):
        contracts.decode_project(data)


def test_unknown_field_is_rejected():
    raw = msgspec.json.decode((SAMPLES / "urban.project.json").read_bytes())
    raw["model"]["conduits"][0]["lenght_m"] = 5
    with pytest.raises(contracts.ProjectFileError, match="lenght_m"):
        contracts.decode_project(msgspec.json.encode(raw))


def test_urban_connection_errors():
    project = sample("urban")
    model = project.model
    model.catchments[0].outlet_id = "nope"
    model.conduits[0].to_id = "J1"
    model.conduits[2].to_id = "nope"
    model.junctions.append(copy.copy(model.junctions[0]))
    assert set(codes(project)) == {
        "model.missing_outlet",
        "model.self_loop",
        "model.missing_node",
        "model.duplicate_id",
        "model.no_path_to_outfall",
    }


def test_pond_connection_errors():
    project = sample("urban")
    model = project.model
    place = {"x": 0, "y": 0, "invert_m": 7, "depth_m": 1.5, "area_m2": 100}
    model.ponds = [contracts.Pond(id=id, name=id, **place) for id in ("S1", "S2", "J1")]
    hole = contracts.Circle(diameter_m=0.1)
    model.orifices = [
        contracts.Orifice(id="R1", name="1", from_id="S1", to_id="J3", shape=hole),
        contracts.Orifice(id="R2", name="2", from_id="J2", to_id="J3", shape=hole),
        contracts.Orifice(id="P1", name="3", from_id="J1", to_id="nope", shape=hole),
    ]
    issues = contracts.check_project(project)
    assert [(i.code, i.target.kind, i.target.id) for i in issues] == [
        ("model.duplicate_id", "junction", "J1"),
        ("model.duplicate_id", "conduit", "P1"),
        ("model.orifice_not_on_pond", "orifice", "R2"),
        ("model.missing_node", "orifice", "P1"),
        ("model.no_path_to_outfall", "pond", "S2"),
    ]


def test_loop_without_outfall_path_terminates():
    project = sample("urban")
    project.model.conduits[2].to_id = "J1"
    assert codes(project) == ["model.no_path_to_outfall"] * 3


def test_river_geometry_errors():
    project = sample("river")
    first, second, third, *_ = project.model.reaches[0].sections
    second.station_m = first.station_m
    first.left_bank_x_m = 31
    second.points.reverse()
    third.left_bank_x_m, third.right_bank_x_m = third.right_bank_x_m, third.left_bank_x_m
    assert set(codes(project)) == {
        "model.section_order",
        "model.bank_not_on_point",
        "model.section_points_order",
        "model.bank_order",
    }


def test_run_result_status_must_match_content():
    data = result("river").data
    error = contracts.Issue(severity="error", code="x.y", message="壞了")
    common = {"engine_id": "x", "engine_version": "1", "elapsed_s": 0.0}
    contracts.RunResult(status="failed", issues=[error], **common)
    for bad in (
        {"status": "ok"},
        {"status": "ok", "data": data, "issues": [error]},
        {"status": "failed"},
        {"status": "failed", "data": data, "issues": [error]},
    ):
        with pytest.raises(ValueError):
            contracts.RunResult(**bad, **common)
