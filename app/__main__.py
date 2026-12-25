"""開啟程式：uv run python -m app"""

from __future__ import annotations

import argparse
import json
import logging
import os
import sys
import time
from pathlib import Path
from typing import Any

import webview

from app import registry, webview2
from app.api import Api
from app.branding import APP_NAME

ROOT = Path(__file__).resolve().parent.parent
UI = ROOT / "ui" / "dist" / "index.html"
PLACEHOLDER = ROOT / "app" / "placeholder.html"

EXIT_NO_WEBVIEW2 = 3


def main() -> int:
    parser = argparse.ArgumentParser(prog="app")
    parser.add_argument("--url", help="改開這個網址，開發畫面時用來連 Vite")
    parser.add_argument("--debug", action="store_true", help="開啟網頁開發工具")
    parser.add_argument(
        "--smoke-test",
        nargs="*",
        type=Path,
        metavar="專案檔",
        help="開啟視窗，確認畫面能呼叫 Python、也能算完這些專案後自動關閉",
    )
    # 打包後沒有主控台，這兩個會是 None。輸出導向檔案時，Windows 的預設編碼寫不了中文
    for stream in (sys.stdout, sys.stderr):
        if stream is not None:
            stream.reconfigure(encoding="utf-8")
    args = parser.parse_args()
    smoke_test = args.smoke_test is not None
    logging.basicConfig(level=logging.INFO)

    # 少了 WebView2，pywebview 會改用舊的 IE 元件，畫面會是一片空白
    if sys.platform == "win32" and not webview2.installed():
        print("沒有安裝 WebView2", file=sys.stderr)
        if not smoke_test:
            webview2.ask_to_install()
        return EXIT_NO_WEBVIEW2

    # 自動測試用來從外面操作畫面。只聽本機，平常不會開啟
    if port := os.environ.get("HYDRO_DEBUG_PORT"):
        webview.settings["REMOTE_DEBUGGING_PORT"] = int(port)

    api = Api()
    window = webview.create_window(
        APP_NAME,
        args.url or str(UI if UI.exists() else PLACEHOLDER),
        js_api=api,
        width=1280,
        height=800,
        min_size=(960, 640),
        text_select=True,
        localization={"global.quitConfirmation": "還有修改沒有存檔，確定要關閉嗎？"},
    )
    api._window = window

    passed: list[bool] = []
    check = (lambda: passed.append(_smoke_test(window, args.smoke_test))) if smoke_test else None
    # 用內建的本機伺服器載入，網頁的模組才能正常執行
    webview.start(check, http_server=True, debug=args.debug)
    return 0 if not smoke_test or passed == [True] else 1


class _SmokeTestFailed(Exception):
    pass


def _smoke_test(window: webview.Window, projects: list[Path], timeout_s: float = 60) -> bool:
    try:
        if not window.events.loaded.wait(timeout_s):
            raise _SmokeTestFailed("畫面沒有載入")
        # 安裝檔的測試用這個時間計算開啟速度
        print(f"loaded_at={time.time():.3f}")
        if sys.platform == "win32" and webview.renderer != "edgechromium":
            raise _SmokeTestFailed(f"用了不支援的瀏覽器元件：{webview.renderer}")
        if _call(window, "app_info().then((i) => i.name)", timeout_s) != APP_NAME:
            raise _SmokeTestFailed("畫面無法呼叫 Python")
        if outside := window.evaluate_js(_OUTSIDE_RESOURCES):
            raise _SmokeTestFailed(f"畫面用到網路上的檔案，離線時會缺少：{outside}")
        for path in projects:
            project = json.loads(path.read_text(encoding="utf-8"))
            model_type = project["model"]["type"]
            engine = next(i for i, e in registry.ENGINES.items() if e.model_type == model_type)
            arguments = f"{json.dumps(project)}, {json.dumps(engine)}"
            status = _call(window, f"run({arguments}).then((r) => r.status)", timeout_s)
            if status != "ok":
                raise _SmokeTestFailed(f"{path.name} 沒有算出結果")
            print(f"{path.name} 計算正常")
        print("視窗與 Python 溝通正常")
        return True
    except _SmokeTestFailed as error:
        print(error, file=sys.stderr)
        return False
    finally:
        window.destroy()


_OUTSIDE_RESOURCES = """
performance.getEntriesByType("resource").map((r) => r.name)
  .filter((url) => /^(https?|wss?):/.test(url) && !url.startsWith(location.origin + "/"))
"""


def _call(window: webview.Window, call: str, timeout_s: float) -> Any:
    """從網頁呼叫 Python，等到有結果。"""
    window.evaluate_js(
        "window.smoke = null; window.pywebview.api."
        + call
        + ".then((value) => { window.smoke = { value } },"
        " (error) => { window.smoke = { error: String(error) } })"
    )
    deadline = time.monotonic() + timeout_s
    while time.monotonic() < deadline:
        if answer := window.evaluate_js("window.smoke"):
            if "error" in answer:
                raise _SmokeTestFailed(answer["error"])
            return answer["value"]
        time.sleep(0.1)
    raise _SmokeTestFailed("畫面呼叫 Python 沒有回應")


if __name__ == "__main__":
    sys.exit(main())
