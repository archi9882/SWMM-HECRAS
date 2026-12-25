"""引擎與共同格式的銜接。"""

from pathlib import Path

import msgspec
import pytest

from contracts import (
    CriticalDepth,
    CrossSection,
    FlowProfile,
    KnownStage,
    NormalDepth,
    Project,
    RationalEstimate,
    Reach,
    RiverModel,
    Roughness,
    SectionPoint,
    SteadyFlow,
    check_project,
    encode_project,
    load_project,
)
from engine.river import create_engine, rational_discharge

SAMPLE = Path(__file__).parents[3] / "contracts" / "samples" / "river.project.json"


def run(project):
    assert check_project(project) == []
    before = encode_project(project)
    progress = []
    result = create_engine().run(project, progress.append)
    assert encode_project(project) == before  # 不可修改輸入
    msgspec.json.decode(msgspec.json.encode(result), type=type(result))
    return result, progress


def channel(slope=0.002, discharge=40.0, downstream=None, bank=3.0, count=6, estimate=None):
    sections = [
        CrossSection(
            id=f"S{i}",
            name=f"斷面 {i}",
            station_m=(count - i) * 50.0,
            points=[
                SectionPoint(x_m=x, z_m=z + (count - i) * 50 * slope)
                for x, z in ((0, bank), (5, 0), (15, 0), (20, bank))
            ],
            left_bank_x_m=0,
            right_bank_x_m=20,
            roughness=Roughness(left=0.05, channel=0.03, right=0.05),
        )
        for i in range(1, count + 1)
    ]
    profile = FlowProfile(
        id="Q1",
        name="大雨",
        discharge_cms=discharge,
        downstream=downstream or NormalDepth(slope=slope),
        estimate=estimate,
    )
    return Project(
        name="測試",
        model=RiverModel(
            reaches=[Reach(id="R1", name="河", sections=sections)],
            flow=SteadyFlow(profiles=[profile]),
        ),
    )


def codes(result):
    return {issue.code for issue in result.issues}


def test_sample_project():
    project = load_project(SAMPLE)
    result, progress = run(project)
    assert result.status == "ok"
    assert progress[-1] == 1.0
    for profile, given in zip(result.data.profiles, project.model.flow.profiles, strict=True):
        assert profile.profile_id == given.id
        assert [s.section_id for s in profile.sections] == [
            s.id for s in project.model.reaches[0].sections
        ]
        energy = [s.energy_level_m for s in profile.sections]
        assert energy == sorted(energy, reverse=True)


def test_mild_channel_has_no_warnings():
    result, _ = run(channel())
    assert (result.status, result.issues) == ("ok", [])
    section = result.data.profiles[0].sections[0]
    assert section.above_left_bank_m == pytest.approx(section.max_depth_m - 3)


def test_steep_channel_is_computed_and_explained():
    result, _ = run(channel(slope=0.03))
    assert result.status == "ok"
    assert "river.supercritical" in codes(result)
    assert all(s.water_level_m < s.critical_level_m for s in result.data.profiles[0].sections[1:])


def test_hydraulic_jump_is_explained():
    result, _ = run(channel(slope=0.03, count=12, downstream=KnownStage(level_m=4.5), bank=8))
    assert {"river.supercritical", "river.hydraulic_jump"} <= codes(result)


def test_water_above_section_ends_is_explained():
    result, _ = run(channel(discharge=400))
    assert "river.extended" in codes(result)


def test_downstream_level_below_critical_is_replaced():
    result, _ = run(channel(downstream=KnownStage(level_m=0.2)))
    assert "river.stage_not_used" in codes(result)


def test_critical_depth_boundary():
    result, _ = run(channel(downstream=CriticalDepth()))
    last = result.data.profiles[0].sections[-1]
    assert last.water_level_m == pytest.approx(last.critical_level_m)


def test_downstream_level_below_bed_fails():
    result, _ = run(channel(downstream=KnownStage(level_m=-1)))
    assert (result.status, result.data) == ("failed", None)
    assert codes(result) == {"river.stage_below_bed"}


def test_multiple_reaches_are_rejected():
    project = channel()
    other = msgspec.convert(msgspec.to_builtins(project.model.reaches[0]), Reach)
    other.id = "R2"
    for section in other.sections:
        section.id += "b"
    project.model.reaches.append(other)
    result, _ = run(project)
    assert codes(result) == {"river.multiple_reaches"}


def test_flat_section_is_rejected():
    project = channel()
    for point in project.model.reaches[0].sections[2].points:
        point.z_m = 1.0
    result, _ = run(project)
    assert codes(result) == {"river.invalid_section"}
    assert result.issues[0].target.id == "S3"


def test_rational_formula():
    estimate = RationalEstimate(runoff_coefficient=0.5, intensity_mm_per_h=40, area_ha=100)
    assert rational_discharge(estimate) == pytest.approx(5.5556, abs=1e-4)
    large = RationalEstimate(runoff_coefficient=0.5, intensity_mm_per_h=40, area_ha=1001)
    result, _ = run(channel(estimate=large))
    assert (result.status, codes(result)) == ("ok", {"river.rational_area"})
