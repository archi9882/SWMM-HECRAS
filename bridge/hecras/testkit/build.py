"""產生測試包：uv run python -m bridge.hecras.testkit.build <輸出.zip>"""

from __future__ import annotations

import json
import sys
import tempfile
import zipfile
from pathlib import Path

from bridge.hecras.testkit.cases import cases
from bridge.hecras.writer import write_project

HERE = Path(__file__).parent
KIT_VERSION = "2"


def build(output: Path) -> Path:
    manifest = {
        "kit": KIT_VERSION,
        "cases": [
            {"id": c.id, "question": c.question, "folder": c.folder or c.id} for c in cases()
        ],
    }
    with (
        tempfile.TemporaryDirectory() as temporary,
        zipfile.ZipFile(output, "w", zipfile.ZIP_DEFLATED) as archive,
    ):
        for case in cases():
            folder = Path(temporary) / case.id
            for path in write_project(
                case.project.model,
                folder,
                mixed=case.mixed,
                cut_lines=case.cut_lines,
                tolerance_m=case.tolerance_m,
            ):
                archive.write(path, f"kit/cases/{case.id}/{path.name}")
        archive.writestr("kit/manifest.json", json.dumps(manifest, ensure_ascii=False, indent=2))
        # Windows PowerShell 5.1 要有 BOM 才會把中文當 UTF-8 讀，cmd 則需要 CRLF。
        script = (HERE / "run.ps1").read_text(encoding="utf-8")
        archive.writestr("kit/run.ps1", script.replace("\n", "\r\n").encode("utf-8-sig"))
        batch = (HERE / "run.bat").read_text(encoding="ascii")
        archive.writestr("run-test.bat", batch.replace("\n", "\r\n"))
    return output


if __name__ == "__main__":
    print(build(Path(sys.argv[1])))
