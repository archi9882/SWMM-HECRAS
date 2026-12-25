import subprocess
import sys
from pathlib import Path

import pytest

FAKE = Path(__file__).with_name("fake_ras.py")


@pytest.fixture(scope="session")
def fake_exe(tmp_path_factory) -> Path:
    """可執行的假 Ras.exe。Windows 上用內建的 PowerShell 編譯一個小程式轉呼叫 Python。"""
    folder = tmp_path_factory.mktemp("HEC-RAS") / "7.0.2"
    folder.mkdir()
    exe = folder / "Ras.exe"
    if sys.platform != "win32":
        exe.write_text(f'#!/bin/sh\nexec "{sys.executable}" "{FAKE}" "$@"\n')
        exe.chmod(0o755)
        return exe
    source = folder / "ras.cs"
    code = r"""
using System.Diagnostics;
class P { static int Main(string[] a) {
  var s = new ProcessStartInfo(@"PYTHON", "\"SCRIPT\" \"" + string.Join("\" \"", a) + "\"");
  s.UseShellExecute = false;
  var p = Process.Start(s); p.WaitForExit(); return p.ExitCode; } }
"""
    code = code.replace("PYTHON", sys.executable).replace("SCRIPT", FAKE.as_posix())
    source.write_text(code, encoding="utf-8-sig")
    subprocess.run(
        [
            "powershell",
            "-NoProfile",
            "-Command",
            f"Add-Type -Path '{source}' -OutputAssembly '{exe}' -OutputType ConsoleApplication",
        ],
        check=True,
    )
    return exe
