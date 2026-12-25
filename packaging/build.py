"""製作 Windows 安裝檔：uv run --group packaging python packaging/build.py

在其他系統只會做到程式資料夾，不會產生安裝檔。
"""

from __future__ import annotations

import re
import shutil
import subprocess
import sys
import tomllib
from importlib import metadata
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from packaging.requirements import Requirement  # noqa: E402

from app.branding import APP_NAME, APP_VERSION, DATA_FOLDER  # noqa: E402

BUILD = ROOT / "build"
DIST = ROOT / "dist"
BUNDLE = DIST / DATA_FOLDER


def main() -> None:
    build_ui()
    collect_licenses(BUILD / "licenses")
    run(
        *(sys.executable, "-m", "PyInstaller", "--noconfirm", "--clean"),
        *("--distpath", DIST, "--workpath", BUILD / "pyinstaller"),
        ROOT / "packaging" / "app.spec",
    )
    print(f"程式資料夾：{size_mb(*BUNDLE.rglob('*')):.1f} MB")
    if sys.platform != "win32":
        return
    check_vc_runtime()
    run(
        find_inno_setup(),
        "/Qp",
        f"/DAppName={APP_NAME}",
        f"/DAppVersion={APP_VERSION}",
        f"/DAppFolder={DATA_FOLDER}",
        ROOT / "packaging" / "installer.iss",
    )
    installer = DIST / f"{DATA_FOLDER}-setup-{APP_VERSION}.exe"
    print(f"安裝檔：{size_mb(installer):.1f} MB，{installer}")


def run(*command: object, cwd: Path = ROOT) -> None:
    subprocess.run([str(part) for part in command], cwd=cwd, check=True)


def size_mb(*paths: Path) -> float:
    return sum(path.stat().st_size for path in paths if path.is_file()) / 1e6


def build_ui() -> None:
    if not (ROOT / "ui" / "package.json").exists():
        print("還沒有正式畫面，先用開發中的頁面")
        return
    # Windows 的 npm 是 npm.cmd，要用完整路徑才找得到
    npm = shutil.which("npm")
    if npm is None:
        raise SystemExit("找不到 npm，請先安裝 Node.js")
    run(npm, "ci", cwd=ROOT / "ui")
    run(npm, "run", "build", cwd=ROOT / "ui")


def collect_licenses(folder: Path) -> None:
    """收集一起發布的套件授權條款。"""
    shutil.rmtree(folder, ignore_errors=True)
    shutil.copytree(ROOT / "packaging" / "licenses", folder)
    python = next(
        (p for p in (Path(sys.base_prefix) / "LICENSE.txt", *_stdlib_license()) if p.exists()), None
    )
    if python is None:
        raise SystemExit("找不到 Python 的授權條款")
    shutil.copy(python, folder / "Python.txt")
    project = tomllib.loads((ROOT / "pyproject.toml").read_text(encoding="utf-8"))["project"]
    pending = [Requirement(line) for line in project["dependencies"]]
    done: set[str] = set()
    while pending:
        requirement = pending.pop()
        if requirement.marker and not requirement.marker.evaluate({"extra": ""}):
            continue
        name = re.sub(r"[-_.]+", "-", requirement.name).lower()
        if name in done:
            continue
        done.add(name)
        package = metadata.distribution(name)
        pending += [Requirement(line) for line in package.requires or []]
        files = [
            file
            for file in package.files or []
            if re.search(r"\.dist-info.*(licen[sc]e|copying|notice)", str(file), re.I)
        ]
        texts = [file.locate().read_text(encoding="utf-8", errors="replace") for file in files]
        if not texts:
            # 有些套件沒有附全文，至少留下名稱、授權種類與網址
            info = package.metadata
            fields = ("Name", "Version", "License", "License-Expression", "Home-page", "Author")
            texts = ["\n".join(f"{key}: {info[key]}" for key in fields if info[key])]
        text = "\n\n".join(texts)
        (folder / f"{name}.txt").write_text(text, encoding="utf-8")


def _stdlib_license() -> list[Path]:
    # Linux 的 Python 把授權條款放在標準函式庫裡
    return [Path(shutil.__file__).parent / "LICENSE.txt"]


def check_vc_runtime() -> None:
    """乾淨的 Windows 沒有 Visual C++ 元件，漏掉時只有使用者的電腦會壞。

    例如 SWMM 需要 vcomp140.dll，它的套件沒有附，要從製作安裝檔的電腦複製。
    """
    import pefile

    libraries = [p for p in BUNDLE.rglob("*") if p.suffix.lower() in (".dll", ".pyd", ".exe")]
    bundled = {path.name.lower() for path in libraries}
    missing = set()
    for path in libraries:
        with pefile.PE(str(path), fast_load=True) as pe:
            pe.parse_data_directories()
            for kind in ("DIRECTORY_ENTRY_IMPORT", "DIRECTORY_ENTRY_DELAY_IMPORT"):
                for entry in getattr(pe, kind, []):
                    name = entry.dll.decode().lower()
                    if re.match(r"vcruntime|msvcp|vcomp|concrt|mfc\d", name):
                        if name not in bundled:
                            missing.add(f"{path.name} 需要 {name}")
    if missing:
        raise SystemExit("程式資料夾缺少 Visual C++ 元件：\n" + "\n".join(sorted(missing)))


def find_inno_setup() -> str:
    usual = Path(r"C:\Program Files (x86)\Inno Setup 6\ISCC.exe")
    found = shutil.which("iscc") or (str(usual) if usual.exists() else None)
    if found is None:
        raise SystemExit("找不到 Inno Setup 6，請到 https://jrsoftware.org/isdl.php 安裝")
    return found


if __name__ == "__main__":
    main()
