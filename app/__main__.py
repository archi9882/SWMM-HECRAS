"""開啟程式：uv run python -m app"""

from __future__ import annotations

import argparse
import logging
import sys
import time
from pathlib import Path

import webview

from app.api import Api
from app.branding import APP_NAME

ROOT = Path(__file__).resolve().parent.parent
UI = ROOT / "ui" / "dist" / "index.html"
PLACEHOLDER = ROOT / "app" / "placeholder.html"


def main() -> int:
    parser = argparse.ArgumentParser(prog="app")
    parser.add_argument("--url", help="改開這個網址，開發畫面時用來連 Vite")
    parser.add_argument("--debug", action="store_true", help="開啟網頁開發工具")
    parser.add_argument(
        "--smoke-test", action="store_true", help="開啟視窗，確認畫面能呼叫 Python 後自動關閉"
    )
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO)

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
    smoke_test = (lambda: passed.append(_smoke_test(window))) if args.smoke_test else None
    # 用內建的本機伺服器載入，網頁的模組才能正常執行
    webview.start(smoke_test, http_server=True, debug=args.debug)
    return 0 if not args.smoke_test or passed == [True] else 1


def _smoke_test(window: webview.Window, timeout_s: float = 60) -> bool:
    try:
        if not window.events.loaded.wait(timeout_s):
            print("畫面沒有載入", file=sys.stderr)
            return False
        window.evaluate_js("window.pywebview.api.app_info().then((i) => { window.smoke = i.name })")
        deadline = time.monotonic() + timeout_s
        while time.monotonic() < deadline:
            if window.evaluate_js("window.smoke || null") == APP_NAME:
                print("視窗與 Python 溝通正常")
                return True
            time.sleep(0.1)
        print("畫面無法呼叫 Python", file=sys.stderr)
        return False
    finally:
        window.destroy()


if __name__ == "__main__":
    sys.exit(main())
