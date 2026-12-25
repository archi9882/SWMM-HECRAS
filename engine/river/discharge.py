"""用合理化公式估算流量，供「水量多大？」這一題使用。"""

from __future__ import annotations

from contracts import RationalEstimate

MAX_AREA_HA = 1000.0
"""水土保持技術規範第 17 條：合理化公式適用於 1,000 公頃以下的集水區。"""


def rational_discharge(estimate: RationalEstimate) -> float:
    """洪峰流量（每秒立方公尺）= 逕流係數 × 降雨強度（毫米/小時）× 面積（公頃）÷ 360。"""
    return estimate.runoff_coefficient * estimate.intensity_mm_per_h * estimate.area_ha / 360
