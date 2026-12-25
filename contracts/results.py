"""計算結果格式。單位規則與 project.py 相同。

時間序列採欄位式：`times_s` 只存一份，其他序列都和它等長、逐項對應。
"""

from __future__ import annotations

from typing import Literal

from contracts.issues import Issue
from contracts.project import Base


class NodeResult(Base, kw_only=True):
    """人孔、滯洪池或出口。"""

    id: str
    depth_m: list[float]
    """水深，從節點底部量起。"""
    flooding_cms: list[float]
    """冒出地面（滯洪池則是溢出池頂）的流量。"""
    max_depth_m: float
    max_depth_time_s: float
    flood_volume_m3: float
    flood_start_s: float | None
    """第一次冒水的時間，沒有冒水就是 null。"""


class ConduitResult(Base, kw_only=True):
    id: str
    flow_cms: list[float]
    """正值代表從 from_id 流向 to_id。"""
    velocity_ms: list[float]
    fullness: list[float]
    """管內水深除以管高，0 到 1。"""
    max_flow_cms: float
    """流量絕對值的最大值。"""
    max_flow_time_s: float
    full_start_s: float | None
    """第一次滿管的時間，沒有滿管就是 null。"""
    full_duration_s: float


class OrificeResult(Base, kw_only=True):
    """滯洪池的放流孔。"""

    id: str
    flow_cms: list[float]
    """正值代表從 from_id 流向 to_id。"""
    max_flow_cms: float
    """流量絕對值的最大值。"""
    max_flow_time_s: float


class CatchmentResult(Base, kw_only=True):
    id: str
    runoff_cms: list[float]
    rainfall_mm: float
    infiltration_mm: float
    runoff_mm: float


class UrbanResult(Base, tag="urban", kw_only=True):
    times_s: list[float]
    """從開始下雨算起。"""
    rainfall_mm_per_h: list[float]
    catchments: list[CatchmentResult]
    nodes: list[NodeResult]
    conduits: list[ConduitResult]
    orifices: list[OrificeResult] = []
    runoff_error_pct: float
    """地表逕流的水量平衡誤差。"""
    routing_error_pct: float
    """管網水流的水量平衡誤差。"""


class SectionResult(Base, kw_only=True):
    section_id: str
    discharge_cms: float
    water_level_m: float
    energy_level_m: float
    critical_level_m: float | None
    """臨界水位，引擎沒有提供時為 null。"""
    max_depth_m: float
    """水面到斷面最低點。"""
    velocity_ms: float
    """河道（左右岸點之間）的平均流速。"""
    flow_area_m2: float
    top_width_m: float
    froude: float
    """河道的福祿數。"""
    above_left_bank_m: float
    """水位減左岸高程，正值代表淹過左岸。"""
    above_right_bank_m: float


class ProfileResult(Base, kw_only=True):
    profile_id: str
    sections: list[SectionResult]
    """順序與 Reach.sections 相同，由上游到下游。"""


class RiverSteadyResult(Base, tag="river_steady", kw_only=True):
    profiles: list[ProfileResult]


class RunResult(Base, kw_only=True):
    """一次計算的完整回覆。失敗時 data 是 null，issues 至少有一個 error。"""

    status: Literal["ok", "failed"]
    engine_id: str
    engine_version: str
    elapsed_s: float
    issues: list[Issue] = []
    data: UrbanResult | RiverSteadyResult | None = None

    def __post_init__(self) -> None:
        failed = any(issue.severity == "error" for issue in self.issues)
        if self.status == "ok" and (self.data is None or failed):
            raise ValueError("status 為 ok 時必須有 data，且不能有 error")
        if self.status == "failed" and (self.data is not None or not failed):
            raise ValueError("status 為 failed 時 data 必須是 null，且至少有一個 error")
