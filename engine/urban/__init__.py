"""都市排水計算：用官方 SWMM 引擎。"""

from engine.urban.engine import SwmmEngine


def create_engine() -> SwmmEngine:
    return SwmmEngine()
