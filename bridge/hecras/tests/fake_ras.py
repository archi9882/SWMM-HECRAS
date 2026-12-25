"""假的 HEC-RAS：讀 .g01 和 .f01，寫出和真的 HEC-RAS 相同結構的結果檔。

水深固定 1 公尺，只用來測試流程，不代表真的計算結果。
"""

from __future__ import annotations

import os
import re
import sys
import time
from pathlib import Path

import h5py
import numpy as np

BASE = "Results/Steady/Output/Output Blocks/Base Output/Steady Profiles"


def compute(project: Path) -> None:
    geometry = project.with_suffix(".g01").read_text("ascii")
    flow = project.with_suffix(".f01").read_text("ascii")
    stations = re.findall(r"^Type RM Length L Ch R = 1 ,(.{8}),", geometry, re.M)
    names = re.search(r"^Profile Names=(.*)$", flow, re.M).group(1).split(",")
    beds = []
    for block in re.findall(r"#Sta/Elev= \d+ \n((?:[ \d.-]+\n)+)", geometry):
        cells = [
            float(line[i : i + 8]) for line in block.splitlines() for i in range(0, len(line), 8)
        ]
        beds.append(min(cells[1::2]))
    level = np.tile(np.array(beds) + 1, (len(names), 1)).astype("f4")
    with h5py.File(project.with_suffix(".p01.hdf"), "w") as hdf:
        table = np.array(
            [(b"River", b"Main", s.strip().encode()) for s in stations],
            dtype=[("River", "S16"), ("Reach", "S16"), ("Station", "S8")],
        )
        hdf["Results/Steady/Output/Geometry Info/Cross Section Attributes"] = table
        hdf[f"{BASE}/Profile Names"] = np.array([n.encode() for n in names])
        for name, values in {
            "Water Surface": level,
            "Energy Grade": level + 0.1,
            "Flow": np.full_like(level, 5),
            "Additional Variables/Velocity Channel": np.full_like(level, 1.4),
            "Additional Variables/Area Flow Total": np.full_like(level, 12),
            "Additional Variables/Top Width Total": np.full_like(level, 13),
            "Additional Variables/Hydraulic Depth Channel": np.full_like(level, 0.9),
        }.items():
            hdf[f"{BASE}/Cross Sections/{name}"] = values


if __name__ == "__main__":
    mode = os.environ.get("FAKE_RAS_MODE", "ok")
    if mode == "hang":
        time.sleep(60)
    if mode == "ok":
        assert sys.argv[1] == "-c"
        compute(Path(sys.argv[2]))
