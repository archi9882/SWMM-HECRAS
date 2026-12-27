"""進階模式的表格編輯：照 2026-12-27 定的標準，和直接改 .inp 文字的結果比對。

ui/advanced/epa/plan.json 對 7 個 EPA 範例各列一次改值、改名、刪除、新增。
畫面的編輯程式（ui/advanced/edit.ts）照計畫改出 ui/advanced/epa/edited/*.json，
由 ui/advanced/epa.test.ts 產生，改了計畫或編輯程式後用 npx vitest run -u 更新。
這裡用最單純的文字取代把同樣的修改直接寫進原檔，兩邊算出的報表要相同。

ui/advanced/epa/*.json 是讀檔結果，給畫面的測試用；讀檔程式改了之後用
UPDATE_SAMPLES=1 uv run pytest tests/test_advanced_edits.py 更新。
"""

import json
import os
import subprocess
from pathlib import Path

import msgspec
import pytest

from contracts import SwmmModel
from engine.urban.engine import run_inp
from engine.urban.inpfile import read_inp, write_inp
from engine.urban.tests.test_inpfile import EPA, OFFICIAL, report_body

SAMPLES = Path(__file__).parents[1] / "ui" / "advanced" / "epa"
PLAN = json.loads((SAMPLES / "plan.json").read_text(encoding="utf-8"))
NAMES = [path.stem for path in EPA]


def test_every_sample_has_a_plan():
    assert sorted(PLAN) == NAMES


@pytest.mark.parametrize("name", NAMES)
def test_samples_for_the_ui_match_the_reader(name):
    data = msgspec.json.format(msgspec.json.encode(read_inp(_inp(name).read_bytes())), indent=1)
    path = SAMPLES / f"{name}.json"
    if os.environ.get("UPDATE_SAMPLES"):
        path.write_bytes(data + b"\n")
    assert path.read_bytes() == data + b"\n"


def _inp(name: str) -> Path:
    return next(path for path in EPA if path.stem == name)


def _edited(name: str) -> SwmmModel:
    return msgspec.json.decode((SAMPLES / "edited" / f"{name}.json").read_bytes(), type=SwmmModel)


def hand_edit(text: str, plan: dict) -> str:
    """不經過我們的程式，直接在文字上做同樣的修改。只改有關的行，其他行原封不動。"""
    out: list[str] = []
    section = ""
    put, rename, drop, add = plan["set"], plan["rename"], plan["delete"], plan["add"]
    gone = {drop["section"], *drop["attached"]}
    for line in text.splitlines():
        stripped = line.strip()
        if stripped.startswith("[") and stripped.endswith("]"):
            if section == add["section"]:
                out.append("\t".join(add["values"]))
            section = stripped[1:-1].upper()
            out.append(line)
            continue
        data, semicolon, comment = line.partition(";")
        tokens = data.split()
        if not tokens or section == "TITLE":
            out.append(line)
            continue
        if section in gone and tokens[0] == drop["name"]:
            continue
        changed = False
        if section == put["section"] and tokens[0] == put["name"]:
            tokens[put["column"]] = put["value"]
            changed = True
        if rename["from"] in tokens:
            tokens = [rename["to"] if t == rename["from"] else t for t in tokens]
            changed = True
        out.append("\t".join(tokens) + (f"\t;{comment}" if semicolon else "") if changed else line)
    if section == add["section"]:
        out.append("\t".join(add["values"]))
    elif f"[{add['section']}]" not in text.upper():
        out += [f"[{add['section']}]", "\t".join(add["values"])]
    return "\r\n".join(out) + "\r\n"


@pytest.mark.parametrize("name", NAMES)
def test_edited_model_is_written_back_unchanged(name):
    model = _edited(name)
    assert read_inp(write_inp(model)) == model


@pytest.mark.parametrize("name", NAMES)
def test_edits_give_the_same_report_as_editing_the_text(name):
    plan = PLAN[name]
    by_hand = hand_edit(_inp(name).read_text(encoding="latin-1"), plan)
    # 確定文字真的改到了，比對才有意義
    assert plan["rename"]["to"] in by_hand and plan["add"]["values"][0] in by_hand
    expected = run_inp(read_inp(by_hand.encode("latin-1")))
    ours = run_inp(read_inp(write_inp(_edited(name))))
    assert "ERROR" not in expected
    assert report_body(ours) == report_body(expected)


@pytest.mark.skipif(not OFFICIAL, reason="沒有用 HYDRO_OFFICIAL_SWMM 指定官方 SWMM 的執行檔")
@pytest.mark.parametrize("name", NAMES)
def test_official_swmm_gives_the_same_report(name, tmp_path):
    """官方 runswmm 算我們改出的檔和直接改文字的檔，報表逐行相同。"""
    by_hand = hand_edit(_inp(name).read_text(encoding="latin-1"), PLAN[name])
    reports = []
    for label, data in [("hand", by_hand.encode("latin-1")), ("ours", write_inp(_edited(name)))]:
        (tmp_path / f"{label}.inp").write_bytes(data)
        subprocess.run(
            [OFFICIAL, f"{label}.inp", f"{label}.rpt", f"{label}.out"],
            cwd=tmp_path,
            check=True,
            timeout=300,
        )
        reports.append(report_body((tmp_path / f"{label}.rpt").read_text(encoding="latin-1")))
    assert not any("ERROR" in line for line in reports[0])
    assert reports[1] == reports[0]
