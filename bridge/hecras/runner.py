"""用命令列呼叫 Ras.exe 計算，不依賴每一版名稱都不同的 COM 介面。"""

from __future__ import annotations

import os
import subprocess
import sys
import time
from collections.abc import Callable
from pathlib import Path

POLL_S = 0.2
FLUSH_S = 15.0
"""Ras.exe 結束後，再等結果檔出現的時間。"""


class HecRasError(Exception):
    """HEC-RAS 沒有正常算完。"""


class HecRasTimeout(HecRasError):
    """超過時間仍未結束，通常是 HEC-RAS 跳出視窗在等人回應。"""


def _stop(process: subprocess.Popen) -> None:
    """結束我們自己啟動的 Ras.exe 和它帶起的計算程式。"""
    if process.poll() is not None:
        return
    if sys.platform == "win32":
        subprocess.run(
            ["taskkill", "/PID", str(process.pid), "/T", "/F"],
            capture_output=True,
            creationflags=subprocess.CREATE_NO_WINDOW,
            check=False,
        )
    else:
        process.kill()
    try:
        process.wait(timeout=10)
    except subprocess.TimeoutExpired:
        process.kill()


def compute_messages(project: Path) -> str:
    """HEC-RAS 留下的計算訊息，沒有就回傳空字串。"""
    for suffix in ("computeMsgs.txt", "comp_msgs.txt"):
        path = project.with_suffix(f".p01.{suffix}")
        if path.is_file():
            return path.read_text(encoding="utf-8", errors="replace").strip()
    return ""


def run_project(
    exe: Path, project: Path, *, timeout_s: float = 180, tick: Callable[[], None] = lambda: None
) -> Path:
    """計算專案並回傳結果檔 .p01.hdf。tick 會持續被呼叫，丟出例外就會中止計算。"""
    plan = project.with_suffix(".p01")
    result = project.with_suffix(".p01.hdf")
    result.unlink(missing_ok=True)
    command: str | list[str] = [str(exe), "-c", str(project), str(plan)]
    if sys.platform == "win32":
        # HEC-RAS 要求檔名一定要有引號，Python 傳清單時只有含空格的路徑才會加
        command = f'"{exe}" -c "{project}" "{plan}"'
    # 使用者名稱是中文時 TEMP 也是中文，HEC-RAS 會寫不出結果
    work = str(project.parent)
    process = subprocess.Popen(
        command,
        cwd=project.parent,
        env={**os.environ, "TEMP": work, "TMP": work},
        stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    deadline = time.monotonic() + timeout_s
    try:
        while process.poll() is None:
            tick()
            if time.monotonic() > deadline:
                raise HecRasTimeout(f"超過 {timeout_s:.0f} 秒仍未完成")
            time.sleep(POLL_S)
        flush = time.monotonic() + FLUSH_S
        while not result.is_file():
            tick()
            if time.monotonic() > flush:
                raise HecRasError(compute_messages(project) or "沒有產生結果檔")
            time.sleep(POLL_S)
    finally:
        _stop(process)
    return result
