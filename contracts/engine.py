"""計算引擎介面。內建引擎與 HEC-RAS 銜接都實作同一套。"""

from __future__ import annotations

from collections.abc import Callable
from pathlib import Path
from typing import Literal, Protocol

from contracts.issues import Issue
from contracts.project import Base, Project
from contracts.results import RunResult

Progress = Callable[[float], None]
"""回報進度，0 到 1。使用者按取消時會拋出 Cancelled，引擎不要攔下它，只做必要的清理。"""


class Cancelled(Exception):
    """使用者取消計算。"""


class EngineInfo(Base, kw_only=True):
    id: str
    """固定代碼：swmm、river-steady、hec-ras。"""
    name: str
    version: str
    model_type: Literal["urban", "river"]
    available: bool = True
    """這台電腦能不能用，例如有沒有安裝 HEC-RAS。"""
    unavailable_reason: str | None = None
    """不能用的白話原因。"""


class Engine(Protocol):
    def info(self) -> EngineInfo:
        """要快速回覆，不可啟動外部程式。"""
        ...

    def check(self, project: Project) -> list[Issue]:
        """只檢查這個引擎特有的限制。共用檢查 check_project 已經先通過。"""
        ...

    def run(self, project: Project, progress: Progress) -> RunResult:
        """計算。預期內的失敗回傳 status="failed"，不要拋例外。

        會在背景執行緒呼叫，不可修改 project。只有 check 沒有 error 時才會被呼叫。
        """
        ...


class Exporter(Protocol):
    def export(self, project: Project, destination: Path) -> list[Path]:
        """把專案寫成別的軟體的檔案，回傳寫出的檔案。destination 是已存在的資料夾。"""
        ...
