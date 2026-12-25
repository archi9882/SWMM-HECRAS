"""把 HEC-RAS 包成共同的計算引擎與匯出介面。"""

from __future__ import annotations

import os
import shutil
import tempfile
import time
from collections.abc import Callable
from pathlib import Path

from bridge.hecras.install import Installation, find_installations, pick_installation
from bridge.hecras.results import read_results
from bridge.hecras.runner import HecRasError, HecRasTimeout, run_project
from bridge.hecras.writer import ExportError, render, write_project
from contracts import EngineInfo, Issue, Progress, Project, RiverModel, RunResult

ID = "hec-ras"


def _error(code: str, message: str, fix: str) -> Issue:
    return Issue(severity="error", code=f"hecras.{code}", message=message, fix=fix)


def _work_parent() -> str | None:
    """HEC-RAS 是舊式程式，暫存路徑含中文（例如中文使用者名稱）時改用公用資料夾。"""
    for path in (tempfile.gettempdir(), os.environ.get("PUBLIC"), os.environ.get("ProgramData")):
        if path and path.isascii() and os.access(path, os.W_OK):
            return path
    return None


class HecRasEngine:
    def __init__(self, find: Callable[[], Installation | None] = pick_installation) -> None:
        self._find = find

    def info(self) -> EngineInfo:
        found = self._find()
        reason = None
        if found is None:
            older = find_installations()
            reason = (
                f"電腦上的 HEC-RAS {older[0].version} 太舊，需要 6.0 以上的版本。"
                if older
                else "這台電腦沒有安裝 HEC-RAS。它是美國陸軍工兵團的免費軟體，要另外安裝。"
            )
        return EngineInfo(
            id=ID,
            name="HEC-RAS",
            version=found.version if found else "",
            model_type="river",
            available=found is not None,
            unavailable_reason=reason,
        )

    def check(self, project: Project) -> list[Issue]:
        if not isinstance(project.model, RiverModel):
            return [_error("river_only", "HEC-RAS 只能計算河道。", "請改用都市排水的計算。")]
        try:
            render(project.model)
        except ExportError as error:
            return [
                Issue(
                    severity="error",
                    code=f"hecras.{error.code}",
                    message=str(error),
                    fix=error.fix,
                    target=error.target,
                )
            ]
        return []

    def run(self, project: Project, progress: Progress) -> RunResult:
        started = time.monotonic()
        found = self._find()

        def failed(issue: Issue) -> RunResult:
            return RunResult(
                status="failed",
                engine_id=ID,
                engine_version=found.version if found else "",
                elapsed_s=time.monotonic() - started,
                issues=[issue],
            )

        if found is None:
            return failed(
                _error("not_installed", self.info().unavailable_reason, "請先安裝 HEC-RAS。")
            )
        progress(0.0)
        folder = Path(tempfile.mkdtemp(prefix="hecras-", dir=_work_parent()))
        try:
            prj = write_project(project.model, folder)[0]
            progress(0.1)
            hdf = run_project(found.exe, prj, tick=lambda: progress(0.1))
            progress(0.9)
            data = read_results(hdf, project.model)
        except HecRasTimeout:
            return failed(
                _error(
                    "timeout",
                    "HEC-RAS 一直沒有回應，可能正在等你按某個視窗。",
                    "請先自己開啟一次 HEC-RAS，看完並回應它跳出的視窗，再回來計算。",
                )
            )
        except HecRasError as error:
            return failed(
                _error(
                    "no_result",
                    f"HEC-RAS 沒有算出結果。它的訊息是：{str(error)[-500:]}",
                    "可以先用內建的簡化計算，或匯出後用 HEC-RAS 開啟檢查。",
                )
            )
        except OSError as error:
            return failed(
                _error("launch", f"無法執行 HEC-RAS：{error}", "請確認 HEC-RAS 能正常開啟。")
            )
        finally:
            shutil.rmtree(folder, ignore_errors=True)
        progress(1.0)
        return RunResult(
            status="ok",
            engine_id=ID,
            engine_version=found.version,
            elapsed_s=time.monotonic() - started,
            data=data,
        )

    def export(self, project: Project, destination: Path) -> list[Path]:
        """檔名固定用英數字；資料夾已有 river 時改用 river_2、river_3……，不覆蓋使用者的檔案。"""
        name, number = "river", 1
        while any(destination.glob(f"{name}.*")):
            number += 1
            name = f"river_{number}"
        return write_project(project.model, destination, name)
