"""檢查 Windows 有沒有 Edge WebView2。Windows 11 內建，較舊的 Windows 10 可能沒有。"""

from __future__ import annotations

import ctypes
import webbrowser

from app.branding import APP_NAME

# 微軟文件寫明的偵測方式，packaging/installer.iss 也檢查相同位置
_CLIENT = r"Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"
_DOWNLOAD = "https://go.microsoft.com/fwlink/p/?LinkId=2124703"

_MB_YESNO = 0x4
_MB_ICONWARNING = 0x30
_ID_YES = 6


def installed() -> bool:
    import winreg

    for root, key in (
        (winreg.HKEY_LOCAL_MACHINE, rf"SOFTWARE\WOW6432Node\{_CLIENT}"),
        (winreg.HKEY_CURRENT_USER, rf"Software\{_CLIENT}"),
    ):
        try:
            with winreg.OpenKey(root, key) as opened:
                version, _ = winreg.QueryValueEx(opened, "pv")
        except OSError:
            continue
        # 移除後可能留下空白或全 0 的版本
        if version.strip("0."):
            return True
    return False


def ask_to_install() -> None:
    answer = ctypes.windll.user32.MessageBoxW(
        None,
        f"{APP_NAME}要靠微軟的 WebView2 元件顯示畫面，這台電腦還沒有安裝。\n\n"
        "要現在下載嗎？下載需要網路。執行下載的檔案，裝好後再開一次就可以了。",
        APP_NAME,
        _MB_YESNO | _MB_ICONWARNING,
    )
    if answer == _ID_YES:
        webbrowser.open(_DOWNLOAD)
