"""尋找使用者安裝的 HEC-RAS。只讀登錄檔和資料夾，不啟動任何程式。"""

from __future__ import annotations

import os
import re
import sys
from dataclasses import dataclass
from pathlib import Path

MIN_VERSION = (6, 0)
"""6.0 起才會把定量流結果寫成我們能讀的 HDF 檔。"""
_ROOTS = ("ProgramFiles(x86)", "ProgramFiles", "ProgramW6432")
_REGISTRY = (r"SOFTWARE\HEC\HEC-RAS", r"SOFTWARE\WOW6432Node\HEC\HEC-RAS")
_VALUES = ("InstallDir", "InstallPath", "Install Path", "Path", "ExePath", "RasExePath")


@dataclass(frozen=True)
class Installation:
    version: str
    exe: Path

    @property
    def number(self) -> tuple[int, ...]:
        match = re.match(r"\d+(\.\d+)*", self.version)
        return tuple(int(part) for part in match.group().split(".")) if match else ()

    @property
    def supported(self) -> bool:
        return self.number >= MIN_VERSION


def _from_registry() -> list[Path]:
    if sys.platform != "win32":
        return []
    import winreg

    found = []
    for hive in (winreg.HKEY_LOCAL_MACHINE, winreg.HKEY_CURRENT_USER):
        for path in _REGISTRY:
            try:
                with winreg.OpenKey(hive, path) as root:
                    for i in range(winreg.QueryInfoKey(root)[0]):
                        with winreg.OpenKey(root, winreg.EnumKey(root, i)) as key:
                            for name in _VALUES:
                                try:
                                    value = str(winreg.QueryValueEx(key, name)[0]).strip(' "')
                                except OSError:
                                    continue
                                if value:
                                    folder = Path(os.path.expandvars(value))
                                    found.append(
                                        folder
                                        if folder.suffix.lower() == ".exe"
                                        else folder / "Ras.exe"
                                    )
            except OSError:
                continue
    return found


def find_installations() -> list[Installation]:
    """由新到舊列出安裝的版本。版本號取自安裝資料夾名稱。"""
    candidates = _from_registry()
    for variable in _ROOTS:
        if root := os.environ.get(variable):
            candidates += (Path(root) / "HEC" / "HEC-RAS").glob("*/Ras.exe")
    found = {}
    for exe in candidates:
        if exe.name.lower() == "ras.exe" and exe.is_file():
            found.setdefault(str(exe).lower(), Installation(exe.parent.name, exe))
    # 正式版排在同號的測試版（例如 6.7 Beta 5）前面。
    return sorted(found.values(), key=lambda i: (i.number, "beta" not in i.version.lower()))[::-1]


def pick_installation() -> Installation | None:
    """挑最新的可用版本。"""
    return next((i for i in find_installations() if i.supported), None)
