import re
import shutil
import subprocess
import sys
import time
import zipfile
from pathlib import Path

import h5py
import msgspec
import pytest

from bridge.hecras import create_engine, runner
from bridge.hecras.engine import HecRasEngine
from bridge.hecras.install import Installation, find_installations, pick_installation
from bridge.hecras.results import read_results
from bridge.hecras.testkit.build import build
from bridge.hecras.testkit.cases import cases
from bridge.hecras.testkit.report import (
    level_difference,
    load_reference,
    normal_depth_level,
    report,
)
from bridge.hecras.tests.fake_ras import BASE
from bridge.hecras.writer import ExportError, fixed, render, write_project
from contracts import Cancelled, SectionPoint, check_project, load_project
from engine.river import create_engine as river_engine

SAMPLE = Path("contracts/samples/river.project.json")
CASES = cases()
REFERENCE = load_reference()


def engine(exe: Path) -> HecRasEngine:
    return HecRasEngine(lambda: Installation("7.0.2", exe))


@pytest.fixture
def sample():
    return load_project(SAMPLE)


# ---- 寫檔 ----


@pytest.mark.parametrize(
    ("value", "text"),
    [
        (0, "0"),
        (10, "10"),
        (0.002, "0.002"),
        (0.0123456789, ".0123457"),
        (1234.56789, "1234.568"),
        (-0.5, "-0.5"),
        (-1234.5678, "-1234.57"),
        (12345678, "12345678"),
    ],
)
def test_fixed_width(value, text):
    assert fixed(value) == text.rjust(8)


@pytest.mark.parametrize("value", [1e9, 1e-9, -1e8])
def test_fixed_width_refuses_to_lose_the_number(value):
    with pytest.raises(ExportError):
        fixed(value, relative=True)


def test_rounding_noise_in_coordinates_becomes_zero():
    assert fixed(1e-12).strip() == "0"


def test_geometry_reads_back(sample):
    text = render(sample.model)["g01"].decode("ascii")
    assert "\n" not in text.replace("\r\n", "")
    blocks = re.split(r"(?=^Type RM)", text.replace("\r\n", "\n"), flags=re.M)[1:]
    sections = sample.model.reaches[0].sections
    assert len(blocks) == len(sections)
    for block, section in zip(blocks, sections, strict=True):
        lines = block.split("\n")
        assert float(lines[0].split(",")[1]) == section.station_m
        start = next(i for i, line in enumerate(lines) if line.startswith("#Sta/Elev"))
        count = int(lines[start].split("=")[1])
        cells = []
        for line in lines[start + 1 : start + 1 + -(-count // 5)]:
            assert len(line) <= 80
            cells += [float(line[i : i + 8]) for i in range(0, len(line), 8)]
        assert list(zip(cells[::2], cells[1::2], strict=True)) == [
            (p.x_m, p.z_m) for p in section.points
        ]
        assert f"Bank Sta={section.left_bank_x_m:g},{section.right_bank_x_m:g}" in lines
    assert lines[0].endswith(",0,0,0")


def test_every_flow_has_its_boundary():
    text = render(CASES[1].project.model)["f01"].decode("ascii")
    assert "Number of Profiles= 4 \r\n" in text
    for expected in ("Dn Known WS=12.5", "Dn Known WS=13.4", "Dn Slope=0.0018", "Dn Type= 2 "):
        assert expected + "\r\n" in text


def test_write_never_overwrites(tmp_path, sample):
    write_project(sample.model, tmp_path)
    with pytest.raises(FileExistsError):
        write_project(sample.model, tmp_path)
    exported = create_engine().export(sample, tmp_path)
    assert [p.name for p in exported] == [
        "river_2.prj",
        "river_2.g01",
        "river_2.f01",
        "river_2.p01",
    ]


def test_export_warns_about_chinese_paths(tmp_path, sample):
    folder = tmp_path / "我的專案"
    folder.mkdir()
    assert create_engine().export(sample, folder)[-1].name == "請先讀我.txt"


def test_check_reports_too_many_points(sample):
    section = sample.model.reaches[0].sections[0]
    a, b = section.points[1:3]
    step = (b.x_m - a.x_m) / 600
    extra = [SectionPoint(x_m=a.x_m + step * i, z_m=a.z_m) for i in range(1, 600)]
    section.points[2:2] = extra
    issues = create_engine().check(sample)
    assert [i.code for i in issues] == ["hecras.too_many_points"]
    assert issues[0].target.id == section.id


# ---- 安裝偵測 ----


def test_finds_newest_supported_version(tmp_path, monkeypatch):
    for variable in ("ProgramFiles(x86)", "ProgramFiles", "ProgramW6432"):
        monkeypatch.setenv(variable, str(tmp_path))
    monkeypatch.setattr("bridge.hecras.install._from_registry", lambda: [])
    assert pick_installation() is None
    assert not create_engine().info().available
    root = tmp_path / "HEC" / "HEC-RAS"
    for version in ("5.0.7", "6.6", "7.0.2", "6.7 Beta 5", "6.10"):
        (root / version).mkdir(parents=True)
        (root / version / "Ras.exe").touch()
    order = [i.version for i in find_installations()]
    assert order == ["7.0.2", "6.10", "6.7 Beta 5", "6.6", "5.0.7"]
    info = create_engine().info()
    assert (info.available, info.version) == (True, "7.0.2")


# ---- 執行與讀回 ----


def test_ras_gets_quoted_paths(monkeypatch, tmp_path):
    """HEC-RAS 要求檔名一定要有引號。Python 傳清單時，只有含空格的路徑才會加。"""
    monkeypatch.chdir(tmp_path)
    project = Path("river.prj")  # 不能含空格，否則清單也會被加上引號
    plan, result = project.with_suffix(".p01"), project.with_suffix(".p01.hdf")
    commands = []

    class Finished:
        def __init__(self, command, **_):
            commands.append(command)
            result.touch()

        def poll(self):
            return 0

    monkeypatch.setattr(runner.sys, "platform", "win32")
    monkeypatch.setattr(runner.subprocess, "Popen", Finished)
    runner.run_project(Path("Ras.exe"), project)
    [command] = commands
    line = command if isinstance(command, str) else subprocess.list2cmdline(command)
    assert line.endswith(f'-c "{project}" "{plan}"')


def test_ras_temp_folder_is_the_work_folder(monkeypatch, tmp_path):
    """使用者名稱是中文時 TEMP 也是中文，HEC-RAS 會寫不出結果，所以改用專案所在的英文資料夾。"""
    monkeypatch.setenv("TEMP", str(tmp_path / "中文"))
    monkeypatch.setenv("TMP", str(tmp_path / "中文"))
    project = tmp_path / "river.prj"
    environments = []

    class Finished:
        def __init__(self, command, env=None, **_):
            environments.append(env)
            project.with_suffix(".p01.hdf").touch()

        def poll(self):
            return 0

    monkeypatch.setattr(runner.subprocess, "Popen", Finished)
    runner.run_project(Path("Ras.exe"), project)
    [env] = environments
    assert env["TEMP"] == env["TMP"] == str(tmp_path)


def test_run_reads_results(fake_exe, sample):
    before = msgspec.json.encode(sample)
    result = engine(fake_exe).run(sample, lambda _: None)
    assert result.status == "ok", result.issues
    sections = result.data.profiles[0].sections
    assert [s.section_id for s in sections] == ["S1", "S2", "S3", "S4", "S5", "S6"]
    assert sections[0].water_level_m == pytest.approx(12.0)
    assert sections[0].above_left_bank_m == pytest.approx(-2.0)
    assert sections[0].critical_level_m is None
    assert msgspec.json.encode(sample) == before


def test_no_result_is_a_plain_failure(fake_exe, sample, monkeypatch):
    monkeypatch.setenv("FAKE_RAS_MODE", "nothing")
    monkeypatch.setattr(runner, "FLUSH_S", 0.3)
    result = engine(fake_exe).run(sample, lambda _: None)
    assert [i.code for i in result.issues] == ["hecras.no_result"]


def test_work_folder_removed_after_ras_helper_exits(fake_exe, sample, monkeypatch, tmp_path):
    """Ras.exe 結束後，它帶起的 RasPlotDriver.exe 還會佔住資料夾幾秒，第一次刪不掉。"""
    import bridge.hecras.engine as module

    monkeypatch.setattr(module.tempfile, "tempdir", str(tmp_path))
    real_rmtree, calls = shutil.rmtree, []

    def busy_first(path, **options):
        calls.append(path)
        if len(calls) > 1:
            real_rmtree(path, **options)

    monkeypatch.setattr(module.shutil, "rmtree", busy_first)
    assert engine(fake_exe).run(sample, lambda _: None).status == "ok"
    for _ in range(50):
        if not list(tmp_path.glob("hecras-*")):
            break
        time.sleep(0.1)
    assert not list(tmp_path.glob("hecras-*"))


def test_work_folder_removed_even_if_program_exits_right_away(fake_exe, tmp_path):
    """算完馬上關閉程式時，也要等資料夾刪掉才結束。畫面呼叫 Python 時是在 daemon 執行緒裡。"""
    root = Path(__file__).parents[3]
    script = tmp_path / "run_and_exit.py"
    script.write_text(
        f"""
import shutil, sys, tempfile, threading
from pathlib import Path
sys.path.insert(0, {str(root)!r})
import bridge.hecras.engine as module
from bridge.hecras.install import Installation
from contracts import load_project

tempfile.tempdir = {str(tmp_path)!r}
real, calls = shutil.rmtree, []

def busy_first(path, **options):
    calls.append(path)
    if len(calls) > 1:
        real(path, **options)

module.shutil.rmtree = busy_first
engine = module.HecRasEngine(lambda: Installation("7.0.2", Path({str(fake_exe)!r})))
project = load_project({str(root / SAMPLE)!r})
results = []
thread = threading.Thread(
    target=lambda: results.append(engine.run(project, lambda _: None).status), daemon=True
)
thread.start()
thread.join()
assert results == ["ok"]
""",
        encoding="utf-8",
    )
    subprocess.run([sys.executable, str(script)], check=True, timeout=60)
    assert not list(tmp_path.glob("hecras-*"))


def test_hanging_ras_is_stopped(fake_exe, sample, monkeypatch, tmp_path):
    monkeypatch.setenv("FAKE_RAS_MODE", "hang")
    project = write_project(sample.model, tmp_path)[0]
    with pytest.raises(runner.HecRasTimeout):
        runner.run_project(fake_exe, project, timeout_s=1)


def test_cancel_passes_through(fake_exe, sample, monkeypatch):
    monkeypatch.setenv("FAKE_RAS_MODE", "hang")
    calls = []

    def progress(value):
        calls.append(value)
        if len(calls) > 3:
            raise Cancelled

    with pytest.raises(Cancelled):
        engine(fake_exe).run(sample, progress)


def test_results_from_another_model_are_refused(fake_exe, sample, tmp_path):
    project = write_project(sample.model, tmp_path)[0]
    hdf = runner.run_project(fake_exe, project)
    with h5py.File(hdf, "a") as content:
        del content[f"{BASE}/Profile Names"]
        content[f"{BASE}/Profile Names"] = [b"other"]
    with pytest.raises(runner.HecRasError):
        read_results(hdf, sample.model)


# ---- HEC-RAS 7.0.2 的實際結果（2026-12-25 在 Windows 電腦上執行） ----


def test_reads_a_real_result_file():
    path = Path(__file__).with_name("backwater-7.0.2.hdf")
    result = read_results(path, CASES[1].project.model)
    levels = [s.water_level_m for s in result.profiles[0].sections]
    assert levels == pytest.approx([13.531, 13.296, 12.856, 12.737, 12.584, 12.543, 12.5], abs=1e-3)
    # 最後一個情境的下游是臨界水深，換算的福祿數應該是 1。
    assert result.profiles[3].sections[-1].froude == pytest.approx(1, abs=0.01)


@pytest.mark.parametrize("case", [c for c in CASES if c.id in REFERENCE], ids=lambda c: c.id)
def test_built_in_engine_matches_hec_ras(case):
    """規格書的標準是 5 公分；實測最大差 0.9 公分，這裡用 2 公分防止退步。"""
    ours = river_engine().run(case.project, lambda _: None)
    assert ours.data is not None, ours.issues
    assert level_difference(ours.data, REFERENCE[case.id]) < 0.02


# ---- 測試包 ----


@pytest.mark.parametrize("case", CASES, ids=lambda c: c.id)
def test_cases_are_valid(case):
    assert check_project(case.project) == []
    assert create_engine().check(case.project) == []


def test_hand_calculation():
    section = CASES[0].project.model.reaches[0].sections[-1]
    # 水深 2 公尺的梯形：面積 26.6667、濕周 10 + 4 × √(1 + (5/3)²)
    area, perimeter = 26.66667, 10 + 4 * (1 + (5 / 3) ** 2) ** 0.5
    flow = area * (area / perimeter) ** (2 / 3) * 0.002**0.5 / 0.03
    assert normal_depth_level(section, flow, 0.002) == pytest.approx(12, abs=1e-3)


def run_kit(fake_exe: Path, folder: Path, *extra: str) -> str:
    kit = build(folder / "kit.zip")
    unpacked = folder / "解壓縮"
    with zipfile.ZipFile(kit) as content:
        content.extractall(unpacked)
    work = folder / "work"
    work.mkdir()
    shell = "powershell" if sys.platform == "win32" else "pwsh"
    arguments = ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File"]
    arguments += [str(unpacked / "kit" / "run.ps1")]
    arguments += ["-RasExe", str(fake_exe), "-WorkRoot", str(work), "-Quiet", *extra]
    subprocess.run([shell, *arguments], check=True, timeout=120)
    archives = list(unpacked.glob("hecras-result-*.zip"))
    assert len(archives) == 1
    return report(archives[0])


@pytest.mark.skipif(
    not (shutil.which("powershell") or shutil.which("pwsh")), reason="需要 PowerShell"
)
def test_kit_round_trip(fake_exe, tmp_path):
    text = run_kit(fake_exe, tmp_path)
    assert "失敗" not in text
    assert text.count("'state': 'finished'") == len(CASES)


@pytest.mark.skipif(sys.platform != "win32", reason="只有 Windows 能列出子程序")
def test_kit_stops_after_two_timeouts(fake_exe, tmp_path, monkeypatch):
    monkeypatch.setenv("FAKE_RAS_MODE", "hang")
    text = run_kit(fake_exe, tmp_path, "-TimeoutSec", "3")
    assert text.count("'state': 'timeout'") == 2
    assert text.count("'state': 'skipped'") == len(CASES) - 2
