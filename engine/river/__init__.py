"""河道水位計算引擎。說明見 engine/river/README.md。"""

from engine.river.discharge import rational_discharge
from engine.river.engine import RiverEngine

__all__ = ["RiverEngine", "create_engine", "rational_discharge"]


def create_engine() -> RiverEngine:
    return RiverEngine()
