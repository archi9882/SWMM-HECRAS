# PyInstaller 設定，由 packaging/build.py 執行。
# 做成一個資料夾而不是單一 exe：單一 exe 每次開啟都要先解壓縮，會慢很多。

import sys
from importlib.util import find_spec
from pathlib import Path

ROOT = Path(SPECPATH).parent
sys.path.insert(0, str(ROOT))

from app import registry
from app.branding import APP_NAME, APP_VERSION, DATA_FOLDER

UI = ROOT / "ui" / "dist"

# 引擎是依名稱載入的，PyInstaller 自己找不到。還沒加入的引擎先略過
engines = [
    entry.module
    for entry in registry.ENGINES.values()
    if find_spec(entry.module.split(".")[0]) and find_spec(entry.module)
]

datas = [(str(ROOT / "build" / "licenses"), "licenses")]
if UI.exists():
    datas.append((str(UI), "ui/dist"))
else:
    datas.append((str(ROOT / "app" / "placeholder.html"), "app"))

a = Analysis(
    [str(ROOT / "packaging" / "launcher.py")],
    pathex=[str(ROOT)],
    datas=datas,
    hiddenimports=engines,
    excludes=["tkinter", "unittest", "pydoc", "pytest", "setuptools", "PIL", "numpy"],
)
a.datas = [entry for entry in a.datas if not entry[0].endswith("pywebview-android.jar")]

version = None
if sys.platform == "win32":
    from PyInstaller.utils.win32 import versioninfo as vi

    numbers = tuple(int(part) for part in APP_VERSION.split(".")) + (0,)
    text = {
        "FileDescription": APP_NAME,
        "ProductName": APP_NAME,
        "FileVersion": APP_VERSION,
        "ProductVersion": APP_VERSION,
        "OriginalFilename": f"{DATA_FOLDER}.exe",
    }
    version = vi.VSVersionInfo(
        ffi=vi.FixedFileInfo(filevers=numbers, prodvers=numbers),
        kids=[
            # 0404 是台灣繁體中文，04B0 是 Unicode
            vi.StringFileInfo(
                [vi.StringTable("040404B0", [vi.StringStruct(k, v) for k, v in text.items()])]
            ),
            vi.VarFileInfo([vi.VarStruct("Translation", [0x0404, 0x04B0])]),
        ],
    )

exe = EXE(
    PYZ(a.pure),
    a.scripts,
    exclude_binaries=True,
    name=DATA_FOLDER,
    icon=str(ROOT / "packaging" / "icon.ico"),
    version=version,
    console=False,
    upx=False,
)
COLLECT(exe, a.binaries, a.datas, name=DATA_FOLDER, upx=False)
