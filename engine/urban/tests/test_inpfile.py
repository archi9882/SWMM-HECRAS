"""進階模式的 .inp 匯入匯出：照 2026-12-27 定的標準，匯入再匯出不能改變計算結果。

epa/ 是官方 SWMM 5.2.4 圖形介面附的 7 個範例，原封不動。
"""

import math
import os
import re
import subprocess
from pathlib import Path

import pytest

import contracts
from engine.urban.engine import run_inp
from engine.urban.inp import build_inp
from engine.urban.inpfile import InpFileError, external_files, read_inp, write_inp

EPA = sorted((Path(__file__).parent / "epa").glob("*.inp"))
EXAMPLE = Path(contracts.__file__).parents[1] / "content" / "examples" / "urban.project.json"
OFFICIAL = os.environ.get("HYDRO_OFFICIAL_SWMM")

# 每次執行都不同的行
_CLOCK = ("Analysis begun", "Analysis ended", "Total elapsed time")


def report_body(text: str) -> list[str]:
    return [line.rstrip() for line in text.splitlines() if not any(c in line for c in _CLOCK)]


def models():
    yield from ((path.stem, path.read_bytes()) for path in EPA)
    project = contracts.load_project(EXAMPLE)
    yield "our-urban-example", build_inp(project.model).encode("ascii")


MODELS = list(models())
IDS = [name for name, _ in MODELS]


def test_all_epa_samples_are_here():
    assert len(EPA) == 7


@pytest.mark.parametrize(("name", "data"), MODELS, ids=IDS)
def test_writing_back_keeps_every_row(name, data):
    model = read_inp(data)
    again = read_inp(write_inp(model))
    assert again == model


@pytest.mark.parametrize(("name", "data"), MODELS, ids=IDS)
def test_round_trip_gives_the_same_report(name, data):
    """匯入→不修改→匯出，報表和直接算原檔逐行相同。"""
    model = read_inp(data)
    original = run_inp(read_inp(data))
    again = run_inp(read_inp(write_inp(model)))
    assert "ERROR" not in original
    assert report_body(again) == report_body(original)


@pytest.mark.skipif(not OFFICIAL, reason="沒有用 HYDRO_OFFICIAL_SWMM 指定官方 SWMM 的執行檔")
@pytest.mark.parametrize(("name", "data"), MODELS, ids=IDS)
def test_official_swmm_gives_the_same_report(name, data, tmp_path):
    """官方 runswmm 算原檔，和我們匯入再匯出後用內建引擎算，差距不超過 EPA 兩個官方版本之間。

    2026-12-27 實測：圖形介面和命令列的 runswmm 都是 5.2.4，在 Detention_Pond 與
    Pump_Control 兩個範例上，數值差到 0.68%（只差最後一位數），連續性誤差差 0.05 個百分點，
    最大值相同時發生時刻差到 34 分鐘。內建引擎和它們的差距在同一個範圍。
    """
    (tmp_path / "model.inp").write_bytes(data)
    subprocess.run(
        [OFFICIAL, "model.inp", "model.rpt", "model.out"], cwd=tmp_path, check=True, timeout=300
    )
    official = report_body((tmp_path / "model.rpt").read_text(encoding="latin-1"))
    ours = report_body(run_inp(read_inp(write_inp(read_inp(data)))))
    ours = [line for line in ours if "PYSWMM TOOLKIT" not in line]
    assert len(ours) == len(official)
    for theirs, mine in zip(official, ours, strict=True):
        if theirs != mine:
            assert_close(theirs, mine)


def assert_close(theirs: str, mine: str) -> None:
    a, b = theirs.split(), mine.split()
    assert len(a) == len(b), (theirs, mine)
    continuity = "Continuity Error" in theirs
    for x, y in zip(a, b, strict=True):
        if x == y or re.fullmatch(r"\d+:\d\d", x):
            # 發生時刻：最大值本身另外比對，平頂的最大值時刻本來就不穩定
            continue
        try:
            fx, fy = float(x), float(y)
        except ValueError:
            # 報表的單位符號（例如 ft³）在兩邊的文字編碼不同
            assert not x.isascii() or not y.isascii(), (theirs, mine)
            continue
        if continuity:
            assert abs(fx - fy) <= 0.1, (theirs, mine)
        else:
            last_digit = 10.0 ** -len(x.partition(".")[2])
            assert abs(fx - fy) <= last_digit * 1.001 or math.isclose(fx, fy, rel_tol=0.01), (
                theirs,
                mine,
            )


def test_comments_and_quotes_survive():
    data = (
        b"[TITLE]\r\n;;Notes\r\nA title; with a semicolon\r\n\r\n"
        b'[LABELS]\r\n1.0  2.0  "Two words"  ""  "Arial" ;label\r\n'
        b"[JUNCTIONS]\r\n;description\r\nJ1  10  2  0  0  0\r\n"
    )
    model = read_inp(data)
    title, labels, junctions = model.sections
    assert title.rows[1].values == ["A title"] and title.rows[1].comment == " with a semicolon"
    assert labels.rows[0].values == ["1.0", "2.0", "Two words", "", "Arial"]
    assert labels.rows[0].comment == "label"
    assert junctions.rows[0].values == [] and junctions.rows[0].comment == "description"
    assert read_inp(write_inp(model)) == model


def test_big5_file_keeps_its_encoding():
    data = "[TITLE]\r\n排水模型\r\n[JUNCTIONS]\r\nJ1 10 2\r\n".encode("cp950")
    model = read_inp(data)
    assert model.encoding == "cp950" and model.sections[0].rows[0].values == ["排水模型"]
    written = write_inp(model)
    assert "排水模型".encode("cp950") in written and read_inp(written) == model


def test_not_an_inp_file():
    with pytest.raises(InpFileError):
        read_inp(b"just some text\r\n")


def test_lists_external_input_files():
    data = (
        b'[RAINGAGES]\r\nG1 INTENSITY 0:05 1.0 FILE "rain data.dat" STA1 IN\r\n'
        b"[TIMESERIES]\r\nTS1 FILE inflow.dat\r\nTS2 0:00 1.0\r\n"
        b"[BACKDROP]\r\nFILE map.jpg\r\n"
    )
    assert external_files(read_inp(data)) == ["rain data.dat", "inflow.dat"]
