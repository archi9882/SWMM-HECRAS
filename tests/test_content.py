"""教學內容互相對得起來，而且範例與「改改看」都是合格的專案檔。"""

import json
import re
from pathlib import Path

import msgspec
import pytest

import contracts

CONTENT = Path(__file__).parents[1] / "content"


def read(name):
    return json.loads((CONTENT / name).read_text(encoding="utf-8"))


EXAMPLES = read("examples/examples.json")
QUESTIONS = read("parameters.json")["questions"]
BY_ID = {q["id"]: q for q in QUESTIONS}
SCENARIOS = read("scenarios.json")
TERMS = read("terms.json")
RAIN = read("rain.json")


def resolve(document, pointer):
    """回傳 pointer 所指的容器與鍵。"""
    *parents, last = pointer.removeprefix("/").split("/")
    for key in parents:
        document = document[int(key)] if isinstance(document, list) else document[key]
    return document, int(last) if isinstance(document, list) else last


def load_raw(example):
    return read(f"examples/{example['project']}")


@pytest.mark.parametrize("example", EXAMPLES, ids=lambda e: e["id"])
def test_example_is_valid(example):
    path = CONTENT / "examples" / example["project"]
    project = contracts.load_project(path)
    assert contracts.check_project(project) == []
    raw = msgspec.to_builtins(project)
    for assumption in project.assumptions:
        container, key = resolve(raw, assumption.path)
        assert container[key] is not None


@pytest.mark.parametrize(
    ("example", "change"),
    [(e, t) for e in EXAMPLES for t in e["try"]],
    ids=lambda value: value.get("label"),
)
def test_suggested_change_is_valid(example, change):
    raw = load_raw(example)
    for edit in change["edits"]:
        container, key = resolve(raw, edit["path"])
        assert container[key] != edit["value"]
        container[key] = edit["value"]
    assert contracts.check_project(contracts.decode_project(json.dumps(raw))) == []


def test_river_example_discharge_matches_its_estimate():
    river = next(e for e in EXAMPLES if e["id"] == "river")
    raw = load_raw(river)
    changed = load_raw(river)
    for edit in river["try"][0]["edits"]:
        container, key = resolve(changed, edit["path"])
        container[key] = edit["value"]
    for document in (raw, changed):
        flow = document["model"]["flow"]["profiles"][0]
        estimate = flow["estimate"]
        expected = (
            estimate["runoff_coefficient"] * estimate["intensity_mm_per_h"] * estimate["area_ha"]
        ) / 360
        assert flow["discharge_cms"] == pytest.approx(expected, abs=0.06)


def test_rain_scenarios_fit_the_contract_and_state_their_peak():
    for scenario in RAIN["scenarios"]:
        rain = msgspec.convert(
            scenario["rain"], contracts.project.UniformRain | contracts.project.RainSeries
        )
        if isinstance(rain, contracts.project.UniformRain):
            peak = rain.total_mm * 60 / rain.duration_min
        else:
            peak = max(rain.depths_mm) * 60 / rain.interval_min
        assert scenario["peak_mm_per_h"] == peak
    peaks = [s["peak_mm_per_h"] for s in RAIN["scenarios"]]
    assert peaks == sorted(set(peaks))


def check_answer(question, answer):
    """建議值要落在題目允許的範圍或選項裡。"""
    if question["kind"] == "number":
        fields = {f["key"]: f for f in question["fields"]}
        assert set(answer) <= set(fields)
        for key, value in answer.items():
            assert fields[key]["min"] <= value <= fields[key]["max"]
    elif question["kind"] == "rain":
        assert answer in {s["id"] for s in RAIN["scenarios"]}
    else:
        assert question["kind"] == "choice"
        assert answer in {o["id"] for o in question["options"]}


@pytest.mark.parametrize("question", QUESTIONS, ids=lambda q: q["id"])
def test_question(question):
    assert set(question["terms"]) <= {t["id"] for t in TERMS}
    assert question["basis"] in {"reference", "judgement"}
    assert question["basis"] == "judgement" or question["sources"]
    if question["kind"] == "number":
        default = {f["key"]: f["default"] for f in question["fields"]}
        filled = question["assumption"].format(**default)
    else:
        default = question["default"]
        filled = question["assumption"].format(label="", description="")
    assert "{" not in filled
    check_answer(question, default)
    for option in question.get("options", []):
        if limits := option.get("range"):
            [value] = [v for v in option["values"].values() if isinstance(v, int | float)]
            assert limits["min"] <= value <= limits["max"]
        for field in option.get("fields", []):
            assert field["min"] <= field["default"] <= field["max"]


@pytest.mark.parametrize("scenario", SCENARIOS, ids=lambda s: s["id"])
def test_scenario(scenario):
    used = [*scenario["questions"], *scenario["advanced"]]
    assert len(used) == len(set(used))
    assert scenario["model"] in {"urban", "river"}
    for id, default in scenario["defaults"].items():
        assert id in used
        check_answer(BY_ID[id], default)


def test_nothing_is_unused():
    assert len(BY_ID) == len(QUESTIONS)
    assert {q for s in SCENARIOS for q in [*s["questions"], *s["advanced"]]} == set(BY_ID)
    assert len({t["id"] for t in TERMS}) == len(TERMS)
    assert RAIN["default"] in {s["id"] for s in RAIN["scenarios"]}
    cited = [*QUESTIONS, *SCENARIOS, *read("parameters.json")["fixed"], RAIN]
    assert {s for item in cited for s in item["sources"]} == set(read("sources.json"))


def test_text_is_traditional_chinese():
    # 只在簡體出現的常用字
    simplified = re.compile("[这个们为时来说对会过还没开关区计数据宽压气风阵电软东车长门问间]")
    for path in CONTENT.rglob("*"):
        if path.is_file():
            found = set(simplified.findall(path.read_text(encoding="utf-8")))
            assert not found, f"{path.name}: {found}"
