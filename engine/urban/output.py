"""讀 SWMM 的二進位結果檔（.out）。

套件附的讀取函式每個時刻都要跳著讀一次檔案，大模型會比計算本身還慢，所以整份讀進來再切。
格式見 SWMM 原始碼 output.c 的 output_open 與 output_end。
"""

from __future__ import annotations

import struct
import sys
from array import array
from pathlib import Path

MAGIC = 516114522

# 每個物件在每個時刻存的欄位數，沒有水質模擬時固定
CATCHMENT_VARS, NODE_VARS, LINK_VARS, SYSTEM_VARS = 8, 6, 5, 15

# 用到的欄位
CATCHMENT_RAINFALL, CATCHMENT_RUNOFF = 0, 4
NODE_DEPTH, NODE_FLOODING = 0, 5
LINK_FLOW, LINK_DEPTH, LINK_VELOCITY = 0, 1, 2


class OutputFile:
    def __init__(self, path: Path) -> None:
        data = path.read_bytes()
        magic, _, _, catchments, nodes, links, pollutants = struct.unpack_from("<7i", data)
        _, _, start, self.periods, error, end_magic = struct.unpack_from(
            "<6i", data, len(data) - 24
        )
        # 每個時刻先存 8 位元組的日期，再存所有數值
        self._stride = (
            2 + catchments * CATCHMENT_VARS + nodes * NODE_VARS + links * LINK_VARS + SYSTEM_VARS
        )
        size = self.periods * self._stride * 4
        if magic != MAGIC or end_magic != MAGIC or error or pollutants:
            raise ValueError("SWMM 結果檔不完整")
        if start + size != len(data) - 24:
            raise ValueError("SWMM 結果檔的長度不對")
        self._values = array("f")
        self._values.frombytes(memoryview(data)[start : start + size])
        if sys.byteorder == "big":
            self._values.byteswap()
        self._nodes = 2 + catchments * CATCHMENT_VARS
        self._links = self._nodes + nodes * NODE_VARS

    def catchment(self, index: int, variable: int) -> array[float]:
        return self._values[2 + index * CATCHMENT_VARS + variable :: self._stride]

    def node(self, index: int, variable: int) -> array[float]:
        return self._values[self._nodes + index * NODE_VARS + variable :: self._stride]

    def link(self, index: int, variable: int) -> array[float]:
        return self._values[self._links + index * LINK_VARS + variable :: self._stride]
