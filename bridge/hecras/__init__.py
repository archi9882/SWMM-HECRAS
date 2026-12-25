"""HEC-RAS 銜接：從零產生定量流專案、呼叫使用者安裝的 HEC-RAS、讀回水位。"""

from bridge.hecras.engine import HecRasEngine

__all__ = ["HecRasEngine", "create_engine"]


def create_engine() -> HecRasEngine:
    return HecRasEngine()
