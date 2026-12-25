"""開發畫面時，讓一般瀏覽器也能使用真正的計算引擎：uv run python -m ui.dev.server

只供開發使用，不會包進正式程式。選檔視窗改用暫存資料夾裡的固定檔案。
"""

from __future__ import annotations

import json
import os
import tempfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import webview

FOLDER = Path(tempfile.gettempdir()) / "hydro-dev"
# 不要動到開發者自己的最近專案清單
os.environ["HYDRO_DATA_DIR"] = str(FOLDER / "data")

from app.api import Api  # noqa: E402
from app.branding import FILE_EXTENSION  # noqa: E402


class FakeWindow:
    confirm_close = False

    def create_file_dialog(self, kind, save_filename="", **_):
        if kind == webview.FileDialog.FOLDER:
            return [str(FOLDER)]
        if kind == webview.FileDialog.SAVE:
            return [str(FOLDER / save_filename)]
        saved = sorted(FOLDER.glob(f"*{FILE_EXTENSION}"), key=lambda p: p.stat().st_mtime)
        return [str(saved[-1])] if saved else None


api = Api()
api._window = FakeWindow()


class Handler(BaseHTTPRequestHandler):
    def do_POST(self):
        name = self.path.removeprefix("/api/")
        # 要求 JSON 可以擋掉其他網站的跨站請求
        if name.startswith("_") or not hasattr(Api, name) or not self._is_json():
            return self._reply(404, {"name": "UserError", "message": "沒有這個功能。"})
        args = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        try:
            self._reply(200, getattr(api, name)(*args))
        except Exception as error:
            self._reply(500, {"name": type(error).__name__, "message": str(error)})

    def _is_json(self):
        return self.headers.get("Content-Type") == "application/json"

    def _reply(self, status, body):
        data = json.dumps(body, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, *_):
        pass


if __name__ == "__main__":
    FOLDER.mkdir(exist_ok=True)
    print(f"http://127.0.0.1:8765，檔案存在 {FOLDER}")
    ThreadingHTTPServer(("127.0.0.1", 8765), Handler).serve_forever()
