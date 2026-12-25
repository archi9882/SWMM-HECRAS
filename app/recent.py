"""最近開過的專案，存在使用者的設定資料夾。讀寫失敗都不影響開檔與存檔。"""

from __future__ import annotations

import logging
import os
import sys
import time
from pathlib import Path

import msgspec

from app.branding import DATA_FOLDER
from contracts import Project

log = logging.getLogger(__name__)

LIMIT = 12


class RecentProject(msgspec.Struct, kw_only=True):
    path: str
    name: str
    model_type: str
    opened_at: float
    """Unix 時間，秒。"""


def data_dir() -> Path:
    if custom := os.environ.get("HYDRO_DATA_DIR"):
        return Path(custom)
    if sys.platform == "win32":
        base = os.environ.get("APPDATA") or Path.home() / "AppData" / "Roaming"
    else:
        base = os.environ.get("XDG_DATA_HOME") or Path.home() / ".local" / "share"
    return Path(base) / DATA_FOLDER


def _load() -> list[RecentProject]:
    try:
        return msgspec.json.decode(_file().read_bytes(), type=list[RecentProject])
    except FileNotFoundError:
        return []
    except (OSError, msgspec.DecodeError):
        log.warning("無法讀取最近的專案清單", exc_info=True)
        return []


def _save(items: list[RecentProject]) -> None:
    try:
        file = _file()
        file.parent.mkdir(parents=True, exist_ok=True)
        temporary = file.with_suffix(".tmp")
        temporary.write_bytes(msgspec.json.encode(items))
        temporary.replace(file)
    except OSError:
        log.warning("無法記錄最近的專案", exc_info=True)


def _file() -> Path:
    return data_dir() / "recent.json"


def _same(a: str, b: str) -> bool:
    return os.path.normcase(os.path.abspath(a)) == os.path.normcase(os.path.abspath(b))


def listed() -> list[RecentProject]:
    """新的在前，略過已經不在的檔案。"""
    return [item for item in _load() if os.path.isfile(item.path)]


def remember(path: str, project: Project) -> None:
    item = RecentProject(
        path=os.path.abspath(path),
        name=project.name,
        model_type=project.model.__struct_config__.tag,
        opened_at=time.time(),
    )
    _save([item, *(old for old in _load() if not _same(old.path, path))][:LIMIT])


def forget(path: str) -> None:
    _save([item for item in _load() if not _same(item.path, path)])
