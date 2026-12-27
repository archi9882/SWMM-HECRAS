import base64
import re
import tempfile
import threading
from pathlib import Path

import msgspec
import pytest

import app.api
import contracts
from app import registry
from app.api import Api, UserError
from contracts import Cancelled, EngineInfo, Issue, RunResult

SAMPLES = Path(contracts.__file__).parent / "samples"


@pytest.fixture(autouse=True)
def data_dir(tmp_path, monkeypatch):
    monkeypatch.setenv("HYDRO_DATA_DIR", str(tmp_path / "data"))
    return tmp_path / "data"


def raw_project(kind="river"):
    return msgspec.json.decode((SAMPLES / f"{kind}.project.json").read_bytes())


class FakeEngine:
    def __init__(self, run=None):
        self.warning = Issue(severity="warning", code="fake.note", message="提醒")
        if run:
            self.run = run

    def info(self):
        return EngineInfo(id="river-steady", name="假引擎", version="1", model_type="river")

    def check(self, project):
        return [self.warning]

    def run(self, project, progress):
        progress(0.5)
        raw = (SAMPLES / "river.result.json").read_bytes()
        result = msgspec.json.decode(raw, type=RunResult)
        result.issues = [self.warning]
        return result


@pytest.fixture
def use_engine(monkeypatch):
    def use(engine):
        monkeypatch.setattr(registry, "load_engine", lambda _: engine)

    return use


class FakeWindow:
    def __init__(self, answer):
        self.answer = answer

    def create_file_dialog(self, *args, **kwargs):
        return self.answer


def api_with_dialog(answer):
    api = Api()
    api._window = FakeWindow(answer)
    return api


def test_typescript_api_lists_the_same_functions():
    text = Path(app.api.__file__).with_suffix(".ts").read_text(encoding="utf-8")
    body = text[text.index("interface AppApi") : text.index("declare global")]
    assert set(re.findall(r"^  (\w+)\(", body, re.M)) == {
        n for n, v in vars(Api).items() if callable(v) and not n.startswith("_")
    }
    assert set(re.findall(r'"([\w-]+)"', text[text.index("type EngineId") :].split(";")[0])) == set(
        registry.ENGINES
    )


def test_missing_engine_is_unavailable(monkeypatch):
    entry = registry.Entry("engine.nothing_here", "測試", "river")
    monkeypatch.setitem(registry.ENGINES, "missing", entry)
    assert registry.engine_info("missing").available is False
    with pytest.raises(UserError, match="無法使用"):
        Api().run(raw_project(), "missing")


def test_save_then_open(tmp_path):
    raw = raw_project()
    saved = api_with_dialog((str(tmp_path / "我的河"),)).save_project(raw)
    assert saved == str(tmp_path / "我的河.hydro")
    assert Api().open_project(saved) == {"path": saved, "project": raw, "notice": None}


def test_recent_projects(tmp_path, data_dir):
    api = Api()
    assert api.recent_projects() == []
    river, urban = str(tmp_path / "a.hydro"), str(tmp_path / "b.hydro")
    api.save_project(raw_project("river"), river)
    api.save_project(raw_project("urban"), urban)
    api.open_project(river)
    assert [(i["path"], i["model_type"]) for i in api.recent_projects()] == [
        (river, "river"),
        (urban, "urban"),
    ]
    Path(urban).unlink()
    assert [i["path"] for i in api.recent_projects()] == [river]
    api.forget_recent(river)
    assert api.recent_projects() == []
    assert Path(river).exists()
    (data_dir / "recent.json").write_text("壞掉", encoding="utf-8")
    assert api.recent_projects() == []


def test_save_export(tmp_path):
    data = base64.b64encode("\ufeff水深\r\n".encode()).decode()
    saved = api_with_dialog((str(tmp_path / "結果"),)).save_export("結果.csv", data)
    assert saved == str(tmp_path / "結果.csv")
    assert Path(saved).read_bytes().decode("utf-8-sig") == "水深\r\n"
    assert api_with_dialog(None).save_export("結果.png", data) is None
    with pytest.raises(UserError, match="PNG"):
        api_with_dialog((str(tmp_path / "x"),)).save_export("x.exe", data)


def test_dialog_cancelled_and_unreadable_file(tmp_path):
    assert api_with_dialog(None).save_project(raw_project()) is None
    assert api_with_dialog(None).open_project() is None
    with pytest.raises(UserError, match="無法讀取"):
        Api().open_project(str(tmp_path / "nope.hydro"))


def test_run_returns_result_with_warnings_once(use_engine):
    use_engine(FakeEngine())
    api = Api()
    result = api.run(raw_project(), "river-steady")
    assert result["status"] == "ok"
    assert [i["code"] for i in result["issues"]] == ["fake.note"]
    assert api.run_progress() == 1.0


def test_invalid_value_points_to_the_object(use_engine):
    use_engine(FakeEngine())
    raw = raw_project()
    raw["model"]["reaches"][0]["sections"][1]["roughness"]["channel"] = 0
    [issue] = Api().check(raw, "river-steady")
    assert issue["code"] == "model.invalid_value"
    assert issue["target"] == {"kind": "section", "id": "S2", "field": "roughness"}
    assert "斷面 2" in issue["message"]
    assert Api().run(raw, "river-steady")["status"] == "failed"


def test_wrong_model_for_engine(use_engine):
    use_engine(FakeEngine())
    with pytest.raises(UserError, match="不適用"):
        Api().run(raw_project("urban"), "river-steady")


def test_engine_crash_becomes_failed_result(use_engine):
    def crash(project, progress):
        raise ZeroDivisionError

    use_engine(FakeEngine(crash))
    result = Api().run(raw_project(), "river-steady")
    assert result["status"] == "failed"
    assert result["issues"][-1]["code"] == "app.engine_crashed"


def test_cancel_and_single_run(use_engine):
    started = threading.Event()

    def endless(project, progress):
        while True:
            progress(0.1)
            started.set()

    use_engine(FakeEngine(endless))
    api = Api()
    results = []
    worker = threading.Thread(target=lambda: results.append(api.run(raw_project(), "river-steady")))
    worker.start()
    assert started.wait(5)
    with pytest.raises(UserError, match="還沒結束"):
        api.run(raw_project(), "river-steady")
    api.cancel_run()
    worker.join(5)
    assert results == [None]


class ExportWindow:
    """依序回答選資料夾視窗，並記下提醒。"""

    def __init__(self, folders, confirm):
        self.folders = [str(f) if f else None for f in folders]
        self.confirm = confirm
        self.warnings = []

    def create_file_dialog(self, *args, **kwargs):
        return self.folders.pop(0)

    def create_confirmation_dialog(self, title, message):
        self.warnings.append(message)
        return self.confirm


def export_urban(folders, confirm):
    api = Api()
    api._window = ExportWindow(folders, confirm)
    return api.export_project(raw_project("urban"), "swmm"), api._window.warnings


@pytest.fixture
def folders():
    # tmp_path 會帶測試名稱，這裡要確定只有其中一個含中文
    with tempfile.TemporaryDirectory() as root:
        english, chinese = Path(root, "Hydro"), Path(root, "我的 資料夾")
        english.mkdir()
        chinese.mkdir()
        yield english, chinese


def test_export_warns_about_chinese_folder_and_lets_user_choose_again(folders):
    english, chinese = folders
    files, warnings = export_urban([chinese, english], confirm=False)
    assert [Path(f).parent for f in files] == [english]
    assert len(warnings) == 1 and str(chinese) in warnings[0]
    assert not list(chinese.iterdir())

    assert export_urban([chinese, None], confirm=False)[0] is None


def test_export_works_without_hecras_installed(folders, monkeypatch):
    # 裝了 HEC-RAS 的電腦也要模擬成沒裝
    nothing = lambda: []  # noqa: E731
    monkeypatch.setattr("bridge.hecras.install.find_installations", nothing)
    monkeypatch.setattr("bridge.hecras.engine.find_installations", nothing)
    api = Api()
    api._window = ExportWindow([folders[0]], confirm=False)
    assert registry.engine_info("hec-ras").available is False
    assert api.export_project(raw_project("river"), "hec-ras")


def test_export_to_chinese_folder_after_confirming(folders):
    english, chinese = folders
    [file] = export_urban([chinese], confirm=True)[0]
    assert Path(file).parent == chinese
    # 範例的名稱是中文，檔名仍要讓 SWMM 打得開
    assert Path(file).name == "model.inp"
    assert export_urban([english], confirm=False)[1] == []


@pytest.fixture
def pond_project():
    """範例的 2 號人孔換成滯洪池，再由放流孔排到 3 號人孔。"""
    raw = raw_project("urban")
    model = raw["model"]
    junction = model["junctions"].pop(1)
    model["conduits"].pop(1)
    model["ponds"] = [{**junction, "area_m2": 500}]
    hole = {"type": "circle", "diameter_m": 0.1}
    model["orifices"] = [
        {"id": "R1", "name": "放流孔", "from_id": "J2", "to_id": "J3", "shape": hole}
    ]
    return raw


def test_size_pond_returns_resized_project_and_result(pond_project):
    api = Api()
    size = api.size_pond(pond_project, "J2", 0.05)
    assert size["result"]["status"] == "ok"
    [pond] = size["project"]["model"]["ponds"]
    assert pond["area_m2"] != 500
    [node] = [n for n in size["result"]["data"]["nodes"] if n["id"] == "J2"]
    assert node["flood_start_s"] is None
    assert api.run_progress() == 1.0
    # 回傳的專案可以直接再計算，結果相同
    assert api.run(size["project"], "swmm")["data"] == size["result"]["data"]


def test_size_pond_rejects_bad_input_in_plain_words(pond_project):
    api = Api()
    for target in (0, -1, None, float("nan"), float("inf")):
        with pytest.raises(UserError, match="大於 0"):
            api.size_pond(pond_project, "J2", target)
    with pytest.raises(UserError, match="找不到這個滯洪池"):
        api.size_pond(pond_project, "nope", 0.05)
    second = {**pond_project["model"]["orifices"][0], "id": "R2"}
    pond_project["model"]["orifices"].append(second)
    with pytest.raises(UserError, match="一個放流孔"):
        api.size_pond(pond_project, "J2", 0.05)


def test_size_pond_with_invalid_model_has_no_project(pond_project):
    pond_project["model"]["ponds"][0]["depth_m"] = 0
    size = Api().size_pond(pond_project, "J2", 0.05)
    assert size["project"] is None
    assert size["result"]["status"] == "failed"


def test_size_pond_can_be_cancelled(pond_project, monkeypatch):
    api = Api()
    report = api._report

    def cancel_then_report(fraction):
        api.cancel_run()
        report(fraction)

    monkeypatch.setattr(api, "_report", cancel_then_report)
    assert api.size_pond(pond_project, "J2", 0.05) is None


def test_cancelled_is_not_swallowed(use_engine):
    def cancelled(project, progress):
        raise Cancelled

    use_engine(FakeEngine(cancelled))
    assert Api().run(raw_project(), "river-steady") is None


@pytest.mark.parametrize(
    ("name", "expected"), [("a/b:c", "a_b_c"), (" .. ", "未命名專案"), ("我的河", "我的河")]
)
def test_safe_filename(name, expected):
    assert app.api._safe_filename(name) == expected


def test_user_guide_uses_the_app_name():
    # 使用說明在 GitHub 上直接閱讀，無法代入名稱；改名時這裡會提醒一起改
    from app.branding import APP_NAME

    guide = Path(__file__).parents[1] / "docs" / "使用說明.md"
    assert guide.read_text(encoding="utf-8").startswith(f"# {APP_NAME} 使用說明\n")


# ---- 進階模式 ----

EPA_SAMPLE = Path(__file__).parents[1] / "engine" / "urban" / "tests" / "epa" / "LID_Model.inp"


def test_open_inp_becomes_an_untitled_advanced_project(tmp_path):
    inp = tmp_path / "LID_Model.inp"
    inp.write_bytes(EPA_SAMPLE.read_bytes())
    api = api_with_dialog(str(inp))
    opened = api.open_project()
    assert opened["path"] is None and opened["notice"] is None
    project = contracts.decode_project(msgspec.json.encode(opened["project"]))
    assert project.name == "LID_Model" and project.model.__struct_config__.tag == "swmm"
    # 存檔時另存成專案檔，再開回來內容相同
    saved = Api().save_project(opened["project"], str(tmp_path / "lid.hydro"))
    assert Api().open_project(saved)["project"] == opened["project"]
    assert [item["model_type"] for item in api.recent_projects()] == ["swmm", "swmm"]


def test_open_inp_warns_about_external_files(tmp_path):
    inp = tmp_path / "rain.inp"
    inp.write_bytes(b"[RAINGAGES]\r\nG1 INTENSITY 0:05 1.0 FILE rain.dat STA1 IN\r\n")
    assert "rain.dat" in Api().open_project(str(inp))["notice"]


def test_open_broken_inp(tmp_path):
    inp = tmp_path / "broken.inp"
    inp.write_bytes(b"not a model\r\n")
    with pytest.raises(UserError, match="SWMM"):
        Api().open_project(str(inp))


def test_to_advanced_uses_the_same_inp_as_the_calculation():
    from engine.urban.inp import build_inp
    from engine.urban.inpfile import read_inp

    raw = raw_project("urban")
    before = msgspec.json.encode(raw)
    advanced = Api().to_advanced(raw)
    assert msgspec.json.encode(raw) == before
    project = contracts.decode_project(msgspec.json.encode(advanced))
    original = contracts.parse_project(raw)
    assert project.name == f"{original.name}（進階）"
    assert project.model == read_inp(build_inp(original.model).encode("ascii"))


def test_to_advanced_only_for_drainage_models_without_errors():
    with pytest.raises(UserError, match="排水"):
        Api().to_advanced(raw_project("river"))
    broken = raw_project("urban")
    broken["model"]["conduits"][0]["to_id"] = "nowhere"
    with pytest.raises(UserError, match="問題"):
        Api().to_advanced(broken)


def test_export_advanced_project_writes_the_kept_inp(folders):
    from engine.urban.inpfile import write_inp

    english, _ = folders
    inp = english / "source.inp"
    inp.write_bytes(EPA_SAMPLE.read_bytes())
    project = Api().open_project(str(inp))["project"]
    api = Api()
    api._window = ExportWindow([english], confirm=False)
    [written] = api.export_project(project, "swmm")
    model = contracts.decode_project(msgspec.json.encode(project)).model
    assert Path(written).read_bytes() == write_inp(model)
