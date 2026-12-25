"""代替使用者在 Windows 的存檔視窗輸入檔名並按「存檔」。"""

import ctypes
import time
from ctypes import wintypes
from pathlib import Path

WM_SETTEXT, WM_COMMAND, IDOK = 0x000C, 0x0111, 1


def answer_save_dialog(path: Path, timeout_s: float = 20) -> None:
    user32 = ctypes.WinDLL("user32")
    callback = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
    user32.SendMessageW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPCWSTR]
    user32.PostMessageW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]

    def visible(enumerate_windows, class_name):
        found = []

        @callback
        def collect(window, _):
            name = ctypes.create_unicode_buffer(64)
            user32.GetClassNameW(window, name, 64)
            if name.value == class_name and user32.IsWindowVisible(window):
                found.append(window)
            return True

        enumerate_windows(collect)
        return found

    def filename_box():
        for dialog in visible(lambda f: user32.EnumWindows(f, 0), "#32770"):
            edits = visible(lambda f, d=dialog: user32.EnumChildWindows(d, f, 0), "Edit")
            if edits:
                return dialog, edits[0]
        return None

    deadline = time.monotonic() + timeout_s
    while (found := filename_box()) is None:
        assert time.monotonic() < deadline, "存檔視窗沒有出現"
        time.sleep(0.2)
    # 視窗剛出現時還在填預設檔名
    time.sleep(1)
    dialog, edit = found
    user32.SendMessageW(edit, WM_SETTEXT, 0, str(path))
    user32.PostMessageW(dialog, WM_COMMAND, IDOK, 0)
    while user32.IsWindow(dialog):
        assert time.monotonic() < deadline, "存檔視窗沒有關閉"
        time.sleep(0.2)
