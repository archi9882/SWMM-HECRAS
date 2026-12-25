"""畫面可以呼叫的功能，在網頁裡是 `window.pywebview.api`。型別見 app/api.ts。

pywebview 會為每次呼叫開一條執行緒，所以 run 可以直接等到算完，期間畫面不會卡住。
UserError 與 ProjectFileError 的訊息可以直接顯示給使用者。
"""

from __future__ import annotations

import logging
import threading
import time
from pathlib import Path
from typing import Any

import msgspec
import webview

from app import registry
from app.branding import APP_NAME, APP_VERSION, FILE_EXTENSION
from contracts import (
    Cancelled,
    Engine,
    EngineInfo,
    Issue,
    Project,
    RunResult,
    check_project,
    has_errors,
    load_project,
    parse_project,
    save_project,
)

log = logging.getLogger(__name__)

FILE_TYPES = (f"專案檔 (*{FILE_EXTENSION})",)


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
        """沒有給 path 就跳出選檔視窗。使用者取消時回傳 None。"""
        path = path or self._ask(webview.FileDialog.OPEN, file_types=FILE_TYPES)
        if path is None:
            return None
        try:
            project = load_project(path)
        except OSError as error:
            raise UserError("無法讀取這個檔案，它可能已被移動或刪除。") from error
        return {"path": path, "project": msgspec.to_builtins(project)}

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
        return path

    def check(self, project: dict[str, Any], engine_id: str) -> list[dict[str, Any]]:
        parsed = parse_project(project)
        issues = [parsed] if isinstance(parsed, Issue) else _check(parsed, _engine(engine_id))
        return msgspec.to_builtins(issues)

    def run(self, project: dict[str, Any], engine_id: str) -> dict[str, Any] | None:
        """檢查並計算，算完才回傳。使用者取消時回傳 None。"""
        if not self._running.acquire(blocking=False):
            raise UserError("上一次計算還沒結束，請等它完成或先取消。")
        try:
            self._cancel.clear()
            self._progress = 0.0
            result = self._run(project, engine_id)
        except Cancelled:
            return None
        finally:
            self._running.release()
        return msgspec.to_builtins(result)

    def run_progress(self) -> float:
        """計算進度，0 到 1。"""
        return self._progress

    def cancel_run(self) -> None:
        self._cancel.set()

    def export_project(self, project: dict[str, Any], engine_id: str) -> list[str] | None:
        """匯出成該引擎的檔案格式，回傳寫出的檔案。使用者取消選資料夾時回傳 None。"""
        parsed = _parse(project)
        engine = _engine(engine_id)
        if not hasattr(engine, "export"):
            raise UserError("這個計算功能不支援匯出。")
        if has_errors(check_project(parsed)):
            raise UserError("模型還有問題，請先檢查並修正再匯出。")
        folder = self._ask(webview.FileDialog.FOLDER)
        if folder is None:
            return None
        try:
            return [str(path) for path in engine.export(parsed, Path(folder))]
        except OSError as error:
            raise UserError("無法匯出，請確認資料夾可以寫入，或換個位置。") from error

    def _run(self, raw: dict[str, Any], engine_id: str) -> RunResult:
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
            result = engine.run(project, self._report)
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
