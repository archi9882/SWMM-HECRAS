"""四個情境全部按「我不知道」，畫出的模型都要能用真正的引擎算出結果。

模型由 ui/wizard/models.test.ts 產生並比對，改了問答後用 npx vitest run -u 更新。
"""

import json
from pathlib import Path

import pytest

from app.api import Api

SAMPLES = Path(__file__).parents[1] / "ui" / "wizard" / "samples"


def sample(scenario):
    return json.loads((SAMPLES / f"{scenario}.json").read_text(encoding="utf-8"))


def run(project):
    engine = "swmm" if project["model"]["type"] == "urban" else "river-steady"
    result = Api().run(project, engine)
    assert result["status"] == "ok", result["issues"]
    return result["data"]


def highest_above_bank(data):
    [profile] = data["profiles"]
    return max(max(s["above_left_bank_m"], s["above_right_bank_m"]) for s in profile["sections"])


def test_every_scenario_has_a_sample():
    scenarios = json.loads((SAMPLES.parents[2] / "content/scenarios.json").read_text("utf-8"))
    assert {s["id"] for s in scenarios} == {p.stem for p in SAMPLES.glob("*.json")}


@pytest.mark.parametrize("scenario", ["drainage", "river-level"])
def test_defaults_can_be_computed(scenario):
    run(sample(scenario)["main"])


def test_channel_improvement_lowers_the_water():
    models = sample("channel")
    assert highest_above_bank(run(models["baseline"])) > 0
    assert highest_above_bank(run(models["main"])) < 0


def test_pond_keeps_the_peak_at_the_level_before_development():
    models = sample("pond")
    [before] = run(models["baseline"])["catchments"]
    target = max(before["runoff_cms"])
    size = Api().size_pond(models["main"], "S1", target)
    assert size["project"], size["result"]["issues"]
    [hole] = size["result"]["data"]["orifices"]
    assert 0 < hole["max_flow_cms"] <= target * 1.01
