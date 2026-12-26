"""照規格書的驗收項目，從首頁一路操作到結果頁。"""

import csv
import io
import json
import math
import os
import re
import subprocess
from pathlib import Path

import pytest
from playwright.sync_api import expect

from app import registry
from engine.urban.output import LINK_FLOW, OutputFile

ROOT = Path(__file__).parents[2]
SCENARIOS = json.loads((ROOT / "content" / "scenarios.json").read_text(encoding="utf-8"))
EXAMPLES = {"drainage": "urban", "river-level": "river"}
DISCLAIMER = "不能當作工程設計或防災依據"


def title_of(scenario_id):
    return next(s["title"] for s in SCENARIOS if s["id"] == scenario_id)


def answer_unknown(page, scenario):
    page.get_by_role("button", name=scenario["title"]).click()
    if scenario["id"] in EXAMPLES:
        page.get_by_role("button", name="從零開始").click()
    for number in range(1, len(scenario["questions"]) + 1):
        page.get_by_text(f"第 {number} 題，共").wait_for()
        page.get_by_role("button", name="我不知道", exact=True).click()
    page.get_by_role("button", name="畫出我的模型").click()


def open_example(page, scenario_id):
    page.get_by_role("button", name=title_of(scenario_id)).click()
    page.get_by_role("button", name="先看範例").click()
    result_of(page)


def result_of(page):
    """等結果頁出現，傳回最上面的結論。"""
    page.get_by_text(DISCLAIMER).wait_for()
    headline = page.locator("main h1").inner_text()
    assert headline and "沒有算出結果" not in headline
    return headline


def back_home(page):
    page.get_by_title("回首頁").click()
    unsaved = page.get_by_role("button", name="不存檔")
    heading = page.get_by_role("heading", name="你想知道什麼？")
    unsaved.or_(heading).first.wait_for()
    if unsaved.is_visible():
        unsaved.click()
    heading.wait_for()


@pytest.mark.installed
@pytest.mark.parametrize("scenario", SCENARIOS, ids=lambda s: s["id"])
def test_every_question_unknown_still_gives_a_result(page, scenario):
    answer_unknown(page, scenario)
    run = page.get_by_role("button", name=re.compile("開始計算"))
    # 新手不一定會往下捲。視窗縮到最小時，按鈕旁的卡片會排到最下面
    expect(run).to_be_in_viewport()
    if not os.environ.get("HYDRO_CDP"):
        page.set_viewport_size({"width": 944, "height": 601})
        expect(run).to_be_in_viewport()
    run.click()
    print(result_of(page))
    assumed = page.locator("section", has=page.get_by_text("這些數字是假設的")).last
    assert assumed.get_by_role("listitem").count() > 0
    back_home(page)


@pytest.mark.installed
@pytest.mark.parametrize("scenario_id", EXAMPLES)
def test_example_opens_with_result_and_can_be_changed(page, scenario_id):
    open_example(page, scenario_id)
    page.get_by_label("改改看").get_by_role("button").first.click()
    page.get_by_text("和上一次比一比").wait_for()
    back_home(page)


def test_chinese_names_survive_save_reopen_and_exports(page, dialogs):
    open_example(page, "drainage")
    name = "淹水的巷子（測試）許功蓋"
    page.get_by_label("專案名稱").fill(name)
    page.get_by_role("button", name="存檔", exact=True).click()
    page.get_by_text("已經存檔").wait_for()
    saved = dialogs.folder / f"{name}.hydro"
    assert json.loads(saved.read_text(encoding="utf-8"))["name"] == name

    page.get_by_role("button", name="把「").first.click()
    page.get_by_text("已經存到").wait_for()
    [picture] = dialogs.folder.glob("*.png")
    assert picture.name.startswith(name) and picture.read_bytes().startswith(b"\x89PNG")
    page.get_by_role("button", name="關閉", exact=True).click()

    page.get_by_role("button", name="存成 CSV").click()
    page.get_by_text("已經存到").wait_for()
    [table] = dialogs.folder.glob("*.csv")
    assert table.name.startswith(name)
    rows = list(csv.reader(io.StringIO(table.read_text(encoding="utf-8-sig"))))
    assert any("人孔" in cell for row in rows for cell in row)

    # 從最近的專案重開，再用選檔視窗重開
    page.get_by_title("回首頁").click()
    page.get_by_role("button", name=re.compile(re.escape(name) + ".*下雨和排水")).click()
    assert page.get_by_label("專案名稱").input_value() == name
    page.get_by_title("回首頁").click()
    dialogs.opening = saved
    page.get_by_role("button", name="開啟檔案").click()
    assert page.get_by_label("專案名稱").input_value() == name


@pytest.mark.parametrize("encoding", ["utf-8-sig", "big5"])
def test_import_csv_with_chinese_name(page, dialogs, encoding):
    rain = dialogs.folder / "七月豪雨 雨量.csv"
    rain.write_text("時間,雨量\r\n08:00,5\r\n08:10,12.5\r\n08:20,7.5\r\n", encoding=encoding)
    page.get_by_role("button", name="從空白畫布開始").click()
    page.get_by_role("button", name="下雨和排水").click()
    page.get_by_role("button", name=re.compile("自訂雨量|編輯雨量")).click()
    page.locator("dialog input[type=file]").set_input_files(rain)
    page.locator("dialog").get_by_text(re.compile(r"25\s*毫米")).wait_for()

    page.locator("dialog").get_by_role("button", name="取消").click()
    page.get_by_title("回首頁").click()

    section = dialogs.folder / "大漢溪 斷面.csv"
    section.write_text("距離,高程\r\n0,9\r\n5,4\r\n15,4\r\n20,9\r\n", encoding=encoding)
    page.get_by_role("button", name="從空白畫布開始").click()
    page.get_by_role("button", name="河水和淹水").click()
    page.locator("input[type=file]").first.set_input_files(section)
    page.get_by_role("button", name="存檔", exact=True).click()
    page.get_by_text("已經存檔").wait_for()
    [saved] = dialogs.folder.glob("*.hydro")
    sections = json.loads(saved.read_text(encoding="utf-8"))["model"]["reaches"][0]["sections"]
    assert [4, 4] in [[p["z_m"] for p in s["points"][1:3]] for s in sections]


@pytest.mark.installed
@pytest.mark.skipif(not os.environ.get("HYDRO_CDP"), reason="只有正式程式會跳出 Windows 視窗")
def test_native_save_dialog_accepts_chinese_names(page):
    """在 Windows 的存檔視窗直接按「存檔」，用程式建議的中文檔名。"""
    from tests.e2e.windows_dialog import answer_save_dialog

    name = "許功蓋 測試"
    open_example(page, "drainage")
    page.get_by_label("專案名稱").fill(name)
    saved = []
    for button in (
        page.get_by_role("button", name="把「").first,
        page.get_by_role("button", name="存成 CSV"),
    ):
        button.click()
        answer_save_dialog()
        toast = page.get_by_text("已經存到")
        toast.wait_for()
        path = Path(toast.inner_text().removeprefix("已經存到").strip())
        saved.append(path)
        assert path.name.startswith(name) and path.stat().st_size > 0
        page.get_by_role("button", name="關閉", exact=True).click()

    page.get_by_role("button", name="存檔", exact=True).click()
    answer_save_dialog()
    page.get_by_text("已經存檔").wait_for()
    back_home(page)
    recent = page.get_by_role("button", name=re.compile(re.escape(name) + ".*下雨和排水"))
    project = Path(recent.get_attribute("title"))
    saved.append(project)
    assert project.name == f"{name}.hydro"
    recent.click()
    assert page.get_by_label("專案名稱").input_value() == name
    back_home(page)
    for path in saved:
        path.unlink()


@pytest.mark.skipif(
    not registry.engine_info("hec-ras").available, reason="這台電腦沒有安裝 HEC-RAS"
)
def test_hecras_compares_water_levels(page):
    """用電腦上的 HEC-RAS 再算一次河道範例，兩邊的水位差在 5 公分內。"""
    open_example(page, "river-level")
    card = page.get_by_role("region", name="和 HEC-RAS 比一比")
    card.get_by_role("button", name="用 HEC-RAS 計算").click()
    gap = card.get_by_text(re.compile("水位(最多差|都差不到)"))
    gap.wait_for(timeout=120_000)
    text = gap.inner_text()
    print(text)
    found = re.search(r"最多差 (\d+) 公分", text)
    assert "都差不到 1 公分" in text or (found and int(found.group(1)) <= 5)
    expect(page.get_by_text("HEC-RAS 的水位").first).to_be_visible()


def export(page, label):
    page.get_by_role("button", name="檔案", exact=True).click()
    page.get_by_role("button", name=label).click()
    page.get_by_text("已經匯出").wait_for()


def test_export_warns_about_chinese_folder(page, dialogs):
    open_example(page, "river-level")
    # 沒有安裝 HEC-RAS 的電腦也能匯出
    export(page, "匯出 HEC-RAS 專案")
    assert len(dialogs.warnings) == 1
    assert (dialogs.folder / "river.prj").exists()


def peak_flows_shown(rows):
    """「每個時刻的 CSV」裡，每條水管和放流孔的尖峰流量。"""
    header = next(row for row in rows if row[0].startswith("時間"))
    data = rows[rows.index(header) + 1 :]
    columns = [i for i, name in enumerate(header) if " 流量（" in name]
    return [max(abs(float(row[i])) for row in data) for i in columns]


OFFICIAL = os.environ.get("HYDRO_OFFICIAL_SWMM")


@pytest.mark.skipif(not OFFICIAL, reason="沒有用 HYDRO_OFFICIAL_SWMM 指定官方 SWMM 的執行檔")
@pytest.mark.parametrize("scenario_id", ["drainage", "pond"])
def test_exported_model_matches_official_swmm(page, dialogs, tmp_path, scenario_id):
    answer_unknown(page, next(s for s in SCENARIOS if s["id"] == scenario_id))
    page.get_by_role("button", name=re.compile("開始計算")).click()
    result_of(page)
    page.get_by_role("button", name="每個時刻的 CSV").click()
    page.get_by_text("已經存到").wait_for()
    export(page, "匯出 SWMM 檔案")

    work = tmp_path / "official"
    work.mkdir()
    [exported] = dialogs.folder.glob("*.inp")
    inp = work / "model.inp"
    inp.write_bytes(exported.read_bytes())
    subprocess.run(
        [OFFICIAL, "model.inp", "model.rpt", "model.out"], cwd=work, check=True, timeout=60
    )

    [table] = dialogs.folder.glob("*.csv")
    rows = list(csv.reader(io.StringIO(table.read_text(encoding="utf-8-sig"))))
    ours = peak_flows_shown(rows)
    results = OutputFile(work / "model.out")
    official = [max(abs(q) for q in results.link(i, LINK_FLOW)) for i in range(len(ours))]
    assert ours and min(ours) > 0
    for mine, theirs in zip(ours, official, strict=True):
        # 畫面的數字四捨五入到小數第五位
        assert math.isclose(mine, theirs, rel_tol=0.01, abs_tol=1e-5)
