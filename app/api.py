"""畫面可以呼叫的功能，在網頁裡是 `window.pywebview.api`。型別見 app/api.ts。

pywebview 會為每次呼叫開一條執行緒，所以 run 可以直接等到算完，期間畫面不會卡住。
UserError 與 ProjectFileError 的訊息可以直接顯示給使用者。
"""

from __future__ import annotations

import base64
import logging
import math
import threading
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any

import msgspec
import webview

from app import recent, registry
from app.branding import APP_NAME, APP_VERSION, FILE_EXTENSION
from contracts import (
    Cancelled,
    Engine,
    EngineInfo,
    Issue,
    Project,
    RunResult,
    UrbanModel,
    check_project,
    has_errors,
    load_project,
    parse_project,
    save_project,
)

log = logging.getLogger(__name__)

Compute = Callable[[Project, Engine], RunResult]

FILE_TYPES = (f"專案檔 (*{FILE_EXTENSION})",)
OPEN_TYPES = (
    f"專案檔或 SWMM 檔 (*{FILE_EXTENSION};*.inp)",
    f"專案檔 (*{FILE_EXTENSION})",
    "SWMM 檔 (*.inp)",
)
EXPORT_TYPES = {".png": "PNG 圖片 (*.png)", ".csv": "CSV 表格 (*.csv)"}


class UserError(Exception):
    """訊息是可以直接顯示的中文。"""


class Api:
    # 底線開頭的名稱不會開放給畫面。

    def __init__(self) -> None:
        self._window: webview.Window | None = None
        self._running = threading.Lock()
        self._cancel = threading.Event()
        self._progress = 0.0

    def app_info(self) -> dict[str, Any]:
        return {
            "name": APP_NAME,
            "version": APP_VERSION,
            "file_extension": FILE_EXTENSION,
            "engines": [msgspec.to_builtins(registry.engine_info(id)) for id in registry.ENGINES],
        }

    def open_project(self, path: str | None = None) -> dict[str, Any] | None:
        """沒有給 path 就跳出選檔視窗。使用者取消時回傳 None。

        也可以開 SWMM 的 .inp，成為進階專案。這時回傳的 path 是 None，第一次存檔會另存成
        專案檔，不會把專案檔的內容寫進原本的 .inp。notice 是要提醒使用者的話，沒有就是 None。
        """
        path = path or self._ask(webview.FileDialog.OPEN, file_types=OPEN_TYPES)
        if path is None:
            return None
        if Path(path).suffix.lower() == ".inp":
            return self._open_inp(path)
        try:
            project = load_project(path)
        except OSError as error:
            raise UserError("無法讀取這個檔案，它可能已被移動或刪除。") from error
        recent.remember(path, project)
        return {"path": path, "project": msgspec.to_builtins(project), "notice": None}

    def _open_inp(self, path: str) -> dict[str, Any]:
        from engine.urban.inpfile import InpFileError, external_files, read_inp

        try:
            model = read_inp(Path(path).read_bytes())
        except OSError as error:
            raise UserError("無法讀取這個檔案，它可能已被移動或刪除。") from error
        except InpFileError as error:
            raise UserError(str(error)) from error
        project = Project(name=Path(path).stem, model=model)
        recent.remember(path, project)
        files = external_files(model)
        notice = (
            f"這個模型會讀取外部檔案：{'、'.join(files)}。目前還不支援，計算時可能找不到這些檔案。"
            if files
            else None
        )
        return {"path": None, "project": msgspec.to_builtins(project), "notice": notice}

    def to_advanced(self, project: dict[str, Any]) -> dict[str, Any]:
        """把新手的排水模型轉成進階專案，名稱加上「（進階）」。傳進來的專案不變。"""
        from engine.urban.inp import build_inp
        from engine.urban.inpfile import read_inp

        parsed = _parse(project)
        if not isinstance(parsed.model, UrbanModel):
            raise UserError("目前只有排水模型可以轉成進階模式。")
        if has_errors(check_project(parsed)):
            raise UserError("模型還有問題，請先檢查並修正，再轉成進階模式。")
        # 和計算、匯出用的是同一份 .inp，轉換前後算出來的結果相同
        model = read_inp(build_inp(parsed.model).encode("ascii"))
        return msgspec.to_builtins(Project(name=f"{parsed.name}（進階）", model=model))

    def save_project(self, project: dict[str, Any], path: str | None = None) -> str | None:
        """回傳存檔位置。沒有給 path 就跳出存檔視窗，使用者取消時回傳 None。"""
        parsed = _parse(project)
        if path is None:
            path = self._ask(
                webview.FileDialog.SAVE,
                save_filename=_safe_filename(parsed.name) + FILE_EXTENSION,
                file_types=FILE_TYPES,
            )
            if path is None:
                return None
            if not path.lower().endswith(FILE_EXTENSION):
                path += FILE_EXTENSION
        try:
            save_project(parsed, path)
        except OSError as error:
            raise UserError("無法存檔，請確認資料夾可以寫入，或換個位置。") from error
        recent.remember(path, parsed)
        return path

    def recent_projects(self) -> list[dict[str, Any]]:
        """最近開過或存過的專案，新的在前。"""
        return msgspec.to_builtins(recent.listed())

    def forget_recent(self, path: str) -> None:
        """從清單移除，不會刪除檔案。"""
        recent.forget(path)

    def set_unsaved(self, unsaved: bool) -> None:
        """有還沒存的修改時，關閉視窗前會先詢問。"""
        assert self._window is not None
        self._window.confirm_close = unsaved

    def check(self, project: dict[str, Any], engine_id: str) -> list[dict[str, Any]]:
        parsed = parse_project(project)
        issues = [parsed] if isinstance(parsed, Issue) else _check(parsed, _engine(engine_id))
        return msgspec.to_builtins(issues)

    def run(self, project: dict[str, Any], engine_id: str) -> dict[str, Any] | None:
        """檢查並計算，算完才回傳。使用者取消時回傳 None。"""
        result = self._compute(
            project, engine_id, lambda parsed, engine: engine.run(parsed, self._report)
        )
        return msgspec.to_builtins(result)

    def size_pond(
        self, project: dict[str, Any], pond_id: str, target_cms: float | None
    ) -> dict[str, Any] | None:
        """找出放流不超過 target_cms、又不溢出的最小滯洪池。進度與取消和 run 共用。

        回傳換上新池面積和放流孔的 project，以及它的計算結果 result。
        找不到合適的大小時 project 是 None，原因在 result。使用者取消時整個回傳 None。
        """
        # 畫面的欄位留白時會傳來 null
        if target_cms is None or not 0 < target_cms < math.inf:
            raise UserError("最大放流量必須大於 0。")
        resized: Project | None = None

        def compute(parsed: Project, engine: Engine) -> RunResult:
            nonlocal resized
            from engine.urban.sizing import size_pond

            if not any(p.id == pond_id for p in parsed.model.ponds):
                raise UserError("找不到這個滯洪池，它可能已被刪除。")
            if sum(o.from_id == pond_id for o in parsed.model.orifices) != 1:
                raise UserError("滯洪池要剛好有一個放流孔，才能計算大小。")
            size = size_pond(parsed, pond_id, target_cms, self._report)
            resized = size.project
            return size.result

        result = self._compute(project, "swmm", compute)
        if result is None:
            return None
        return msgspec.to_builtins({"project": resized, "result": result})

    def run_progress(self) -> float:
        """計算進度，0 到 1。"""
        return self._progress

    def cancel_run(self) -> None:
        self._cancel.set()

    def export_project(self, project: dict[str, Any], engine_id: str) -> list[str] | None:
        """匯出成該引擎的檔案格式，回傳寫出的檔案。使用者取消選資料夾時回傳 None。"""
        parsed = _parse(project)
        # 匯出只是寫檔案，沒有安裝 HEC-RAS 也可以帶到別台電腦用
        engine = registry.load_engine(engine_id)
        if engine is None:
            raise UserError("這個計算功能目前無法使用。")
        if not hasattr(engine, "export"):
            raise UserError("這個計算功能不支援匯出。")
        if has_errors(check_project(parsed)):
            raise UserError("模型還有問題，請先檢查並修正再匯出。")
        folder = self._ask_export_folder()
        if folder is None:
            return None
        try:
            return [str(path) for path in engine.export(parsed, Path(folder))]
        except OSError as error:
            raise UserError("無法匯出，請確認資料夾可以寫入，或換個位置。") from error

    def save_export(self, filename: str, data_base64: str) -> str | None:
        """把結果頁的圖片或 CSV 存成檔案，回傳存檔位置。使用者取消時回傳 None。"""
        suffix = Path(filename).suffix.lower()
        if suffix not in EXPORT_TYPES:
            raise UserError("只能存成 PNG 圖片或 CSV 表格。")
        path = self._ask(
            webview.FileDialog.SAVE,
            save_filename=_safe_filename(Path(filename).stem) + suffix,
            file_types=(EXPORT_TYPES[suffix],),
        )
        if path is None:
            return None
        if not path.lower().endswith(suffix):
            path += suffix
        try:
            Path(path).write_bytes(base64.b64decode(data_base64))
        except OSError as error:
            raise UserError("無法存檔，請關閉正在使用這個檔案的程式，或換個位置。") from error
        return path

    def _ask_export_folder(self) -> str | None:
        """SWMM 和 HEC-RAS 在含中文的路徑裡可能打不開或算不了，先提醒，讓使用者能重選。"""
        while True:
            folder = self._ask(webview.FileDialog.FOLDER)
            if folder is None or str(Path(folder).resolve()).isascii():
                return folder
            assert self._window is not None
            if self._window.create_confirmation_dialog(
                "資料夾的位置含有中文",
                f"{folder}\n\n"
                "SWMM 和 HEC-RAS 可能無法開啟或計算這裡的檔案。"
                "建議改用只有英文和數字的資料夾，例如 C:\\Hydro。\n\n"
                "按「確定」仍然匯出到這裡，按「取消」重新選擇。",
            ):
                return folder

    def _compute(self, raw: dict[str, Any], engine_id: str, compute: Compute) -> RunResult | None:
        """一次只允許一個計算。使用者取消時回傳 None。"""
        if not self._running.acquire(blocking=False):
            raise UserError("上一次計算還沒結束，請等它完成或先取消。")
        try:
            self._cancel.clear()
            self._progress = 0.0
            return self._check_and_compute(raw, engine_id, compute)
        except Cancelled:
            return None
        finally:
            self._running.release()

    def _check_and_compute(
        self, raw: dict[str, Any], engine_id: str, compute: Compute
    ) -> RunResult:
        started = time.perf_counter()
        info = registry.engine_info(engine_id)

        def failed(issues: list[Issue]) -> RunResult:
            return RunResult(
                status="failed",
                engine_id=info.id,
                engine_version=info.version,
                elapsed_s=time.perf_counter() - started,
                issues=issues,
            )

        project = parse_project(raw)
        if isinstance(project, Issue):
            return failed([project])
        engine = _engine(engine_id, info)
        issues: list[Issue] = []
        try:
            issues = _check(project, engine)
            if has_errors(issues):
                return failed(issues)
            result = compute(project, engine)
        except (Cancelled, UserError):
            raise
        except Exception:
            log.exception("引擎 %s 計算時發生錯誤", engine_id)
            return failed(
                [
                    *issues,
                    Issue(
                        severity="error",
                        code="app.engine_crashed",
                        message="計算過程發生意外錯誤，沒有得到結果。",
                        fix="請先存檔再試一次。若仍然失敗，請回報這個專案檔。",
                    ),
                ]
            )
        # 引擎可能把檢查時的提醒再回報一次
        result.issues = [*issues, *(i for i in result.issues if i not in issues)]
        self._progress = 1.0
        return result

    def _report(self, fraction: float) -> None:
        if self._cancel.is_set():
            raise Cancelled
        self._progress = min(max(fraction, 0.0), 1.0)

    def _ask(self, dialog: webview.FileDialog, **options: Any) -> str | None:
        assert self._window is not None
        chosen = self._window.create_file_dialog(dialog, **options)
        if not chosen:
            return None
        # 不同平台會回傳字串或序列
        return chosen if isinstance(chosen, str) else chosen[0]


def _parse(raw: dict[str, Any]) -> Project:
    parsed = parse_project(raw)
    if isinstance(parsed, Issue):
        raise UserError(parsed.message)
    return parsed


def _engine(engine_id: str, info: EngineInfo | None = None) -> Engine:
    info = info or registry.engine_info(engine_id)
    engine = registry.load_engine(engine_id)
    if engine is None or not info.available:
        raise UserError(info.unavailable_reason or "這個計算功能目前無法使用。")
    return engine


def _check(project: Project, engine: Engine) -> list[Issue]:
    issues = check_project(project)
    if project.model.__struct_config__.tag != engine.info().model_type:
        raise UserError("這個計算功能不適用於目前的模型。")
    # 基本結構有錯時，引擎的檢查沒有意義，還可能因此出錯
    return issues if has_errors(issues) else issues + engine.check(project)


def _safe_filename(name: str) -> str:
    cleaned = "".join("_" if c in '<>:"/\\|?*' or ord(c) < 32 else c for c in name)
    return cleaned.strip(" .") or "未命名專案"
