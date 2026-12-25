"""在瀏覽器裡操作正式畫面，計算用真正的 Python。

    cd ui && npm ci && npm run build
    uv run --group e2e pytest tests/e2e

- 預設開一般瀏覽器，選檔視窗由測試回答，所以能測存檔與匯出。
- HYDRO_CDP 有網址時，改為操作已經開著的正式程式，只跑標了 installed 的測試。
- HYDRO_BROWSER 可指定瀏覽器：執行檔路徑，或 msedge 這類名稱。
"""

from __future__ import annotations

import json
import os
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pytest
import webview
from playwright.sync_api import sync_playwright

from app import recent
from app.api import Api

DIST = Path(__file__).parents[2] / "ui" / "dist"
CDP = os.environ.get("HYDRO_CDP")

# 正式程式由 pywebview 提供 window.pywebview，這裡用相同的介面連到下面的伺服器
BRIDGE = """
const call = async (name, args) => {
  const response = await fetch("/api/" + name, { method: "POST", body: JSON.stringify(args) });
  const body = await response.json();
  if (!response.ok) throw Object.assign(new Error(body.message), { name: body.name });
  return body;
};
window.pywebview = { api: new Proxy({}, {
  get: (_, name) => name === "then" ? undefined : (...args) => call(String(name), args),
  has: (_, name) => name !== "then",
}) };
"""


def pytest_configure(config):
    config.addinivalue_line("markers", "installed: 也用安裝好的正式程式測試")


def pytest_collection_modifyitems(items):
    if CDP:
        for item in items:
            if "e2e" in item.path.parts and not item.get_closest_marker("installed"):
                item.add_marker(pytest.mark.skip(reason="需要由測試回答選檔視窗"))


class Dialogs:
    """代替使用者回答視窗。"""

    confirm_close = False

    def __init__(self, folder: Path) -> None:
        self.folder = folder
        self.opening: Path | None = None
        self.warnings: list[str] = []

    def create_file_dialog(self, kind, save_filename="", **_):
        if kind == webview.FileDialog.FOLDER:
            return [str(self.folder)]
        if kind == webview.FileDialog.SAVE:
            return [str(self.folder / save_filename)]
        return [str(self.opening)] if self.opening else None

    def create_confirmation_dialog(self, title, message):
        self.warnings.append(message)
        return True


@pytest.fixture
def dialogs(tmp_path):
    folder = tmp_path / "我的 水文專案"
    folder.mkdir()
    return Dialogs(folder)


@pytest.fixture
def server(dialogs, tmp_path, monkeypatch):
    assert (DIST / "index.html").exists(), "請先在 ui/ 執行 npm run build"
    monkeypatch.setattr(recent, "data_dir", lambda: tmp_path / "設定")
    api = Api()
    api._window = dialogs

    class Handler(SimpleHTTPRequestHandler):
        def __init__(self, *args):
            super().__init__(*args, directory=str(DIST))

        def do_GET(self):
            # 一般瀏覽器會自己要這個圖示，桌面視窗不會
            if self.path == "/favicon.ico":
                self.send_response(204)
                self.end_headers()
            else:
                super().do_GET()

        def do_POST(self):
            args = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            name = self.path.removeprefix("/api/")
            try:
                status, body = 200, getattr(api, name)(*args)
            except Exception as error:
                status, body = 500, {"name": type(error).__name__, "message": str(error)}
            data = json.dumps(body).encode()
            self.send_response(status)
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def log_message(self, *_):
            pass

    class Server(ThreadingHTTPServer):
        # 畫面會同時要很多字型檔。預設只排 5 個，Windows 排滿就直接拒絕連線
        request_queue_size = 128

    httpd = Server(("127.0.0.1", 0), Handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{httpd.server_port}/"
    httpd.shutdown()
    httpd.server_close()


@pytest.fixture(scope="session")
def browser():
    with sync_playwright() as playwright:
        if CDP:
            yield playwright.chromium.connect_over_cdp(CDP)
            return
        chosen = os.environ.get("HYDRO_BROWSER")
        which = {}
        if chosen:
            which = {"executable_path" if Path(chosen).exists() else "channel": chosen}
        browser = playwright.chromium.launch(**which)
        yield browser
        browser.close()


@pytest.fixture
def page(browser, request):
    """停在首頁的畫面。過程中有任何程式錯誤，測試就不通過。"""
    if CDP:
        page = browser.contexts[0].pages[0]
        page.reload()
    else:
        # 和正式程式 1280×800 的視窗扣掉邊框、標題列後一樣大
        context = browser.new_context(viewport={"width": 1264, "height": 761})
        page = context.new_page()
        page.add_init_script(BRIDGE)
    errors: list[str] = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    # 載入失敗另外記下網址，主控台的訊息不會說是哪個檔案
    page.on(
        "console",
        lambda m: (
            m.type == "error"
            and not m.text.startswith("Failed to load resource")
            and errors.append(m.text)
        ),
    )
    page.on("requestfailed", lambda r: errors.append(f"{r.url} {r.failure}"))
    page.set_default_timeout(20_000)
    if not CDP:
        page.goto(request.getfixturevalue("server"))
    page.get_by_role("heading", name="你想知道什麼？").wait_for()
    yield page
    if not CDP:
        page.context.close()
    assert not errors
