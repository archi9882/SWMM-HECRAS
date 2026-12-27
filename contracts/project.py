"""專案檔格式。

單位一律寫在欄位名稱結尾：m 公尺、ha 公頃、cms 每秒立方公尺、pct 百分比（0 到 100）。
坡度例外，寫成 `slope` 的是比值（0.002 代表 0.2%）。
高程（elevation、invert、level）都以同一個基準面起算。

有 `tag` 的類別是可擴充的選項，JSON 裡用 `type` 分辨。之後要加不定量流、
結構物或二維時，新增一個帶 tag 的類別或有預設值的欄位，不改既有欄位。
"""

from __future__ import annotations

import os
from pathlib import Path
from typing import Annotated, Literal

import msgspec
from msgspec import Meta, Struct

SCHEMA_VERSION = 1

Id = Annotated[str, Meta(min_length=1)]
Positive = Annotated[float, Meta(gt=0)]
NonNegative = Annotated[float, Meta(ge=0)]
Percent = Annotated[float, Meta(ge=0, le=100)]


class Base(Struct, forbid_unknown_fields=True):
    """拒絕不認得的欄位，拼錯字時立刻報錯而不是默默忽略。

    子類別都要寫 kw_only=True，之後新增欄位才不會影響建構順序（msgspec 不會繼承這個設定）。
    """


# ---- 都市排水 ----


class SoilPreset(Base, tag="preset", kw_only=True):
    """用土壤種類決定入滲參數，數值由計算引擎對照 SWMM 手冊決定。"""

    soil: Literal["sand", "loam", "clay"] = "loam"


class Catchment(Base, kw_only=True):
    """集水區：雨落在上面，流到 `outlet_id` 指定的人孔、滯洪池或出口。"""

    id: Id
    name: str
    x: float
    """畫布座標，只影響畫面，不影響計算。"""
    y: float
    outlet_id: Id
    area_ha: Positive
    impervious_pct: Percent
    slope_pct: NonNegative
    """地表坡度，百分比。"""
    width_m: Positive
    """漫地流寬度（SWMM 的 Width）。問答沒有問，由建模程式估算。"""
    infiltration: SoilPreset = msgspec.field(default_factory=SoilPreset)


class Junction(Base, kw_only=True):
    """人孔。水位超過 invert_m + depth_m 就會冒出地面。"""

    id: Id
    name: str
    x: float
    y: float
    invert_m: float
    """人孔底部高程。"""
    depth_m: Positive
    """從底部到地面的深度。"""


class Pond(Base, kw_only=True):
    """滯洪池：垂直池壁，先把水存起來再慢慢放掉。水深超過 depth_m 就會溢出。"""

    id: Id
    name: str
    x: float
    y: float
    invert_m: float
    """池底高程。"""
    depth_m: Positive
    """從池底到池頂的深度。"""
    area_m2: Positive
    """池底面積，乘上 depth_m 就是容量。"""


class FreeOutfall(Base, tag="free", kw_only=True):
    """出口外面沒有水擋著。"""


class FixedStage(Base, tag="fixed", kw_only=True):
    """出口外面有固定水位。"""

    level_m: float


class Outfall(Base, kw_only=True):
    id: Id
    name: str
    x: float
    y: float
    invert_m: float
    boundary: FreeOutfall | FixedStage = msgspec.field(default_factory=FreeOutfall)


class Circle(Base, tag="circle", kw_only=True):
    diameter_m: Positive


class Rectangle(Base, tag="rectangle", kw_only=True):
    """加蓋的矩形管溝。"""

    width_m: Positive
    height_m: Positive


class Conduit(Base, kw_only=True):
    """水管，從 `from_id` 流向 `to_id`。"""

    id: Id
    name: str
    from_id: Id
    to_id: Id
    length_m: Positive
    roughness_n: Positive
    shape: Circle | Rectangle
    from_offset_m: NonNegative = 0.0
    """管底比上游節點底部高多少。"""
    to_offset_m: NonNegative = 0.0


class Orifice(Base, kw_only=True):
    """滯洪池的放流孔，開在池壁上，從 `from_id` 流向 `to_id`。"""

    id: Id
    name: str
    from_id: Id
    """必須是滯洪池。"""
    to_id: Id
    """人孔、出口或另一座滯洪池。"""
    shape: Circle | Rectangle
    offset_m: NonNegative = 0.0
    """孔的底部比池底高多少。"""
    discharge_coefficient: Positive = 0.65


class UniformRain(Base, tag="uniform", kw_only=True):
    """總雨量平均分配在整段時間。"""

    label: str
    """畫面上的名稱，例如「大雨」。"""
    duration_min: Positive
    total_mm: NonNegative


class RainSeries(Base, tag="series", kw_only=True):
    """每隔 interval_min 一筆，每筆是該時段內的累積雨量。"""

    label: str
    interval_min: Annotated[int, Meta(ge=1)]
    depths_mm: Annotated[list[NonNegative], Meta(min_length=1)]


class UrbanSimulation(Base, kw_only=True):
    duration_min: Positive = 360.0
    """從開始下雨算起，模擬到第幾分鐘。"""
    report_step_s: Annotated[int, Meta(ge=1)] = 60


class SwmmRow(Base, kw_only=True):
    """.inp 的一行。只有註解的行 values 是空的。"""

    values: list[str]
    """SWMM 讀到的欄位，引號已拿掉。[TITLE] 每行只有一個值，就是整行文字。"""
    comment: str | None = None
    """分號後面的文字，不含分號本身。"""


class SwmmSection(Base, kw_only=True):
    name: str
    """段落名稱，不含方括號，例如 JUNCTIONS。"""
    rows: list[SwmmRow]


class SwmmModel(Base, tag="swmm", kw_only=True):
    """進階模式：完整保存的 SWMM .inp，所有段落照原樣保留。

    數值照原檔的單位，不換算。
    """

    sections: list[SwmmSection]
    encoding: str = "utf-8"
    """原檔的文字編碼，寫回時沿用。"""


class UrbanModel(Base, tag="urban", kw_only=True):
    catchments: list[Catchment]
    junctions: list[Junction]
    outfalls: list[Outfall]
    conduits: list[Conduit]
    ponds: list[Pond] = []
    orifices: list[Orifice] = []
    rain: UniformRain | RainSeries
    simulation: UrbanSimulation = msgspec.field(default_factory=UrbanSimulation)


# ---- 河道淹水 ----


class SectionPoint(Base, kw_only=True):
    x_m: float
    """面向下游時，從左邊量起的水平距離。"""
    z_m: float
    """地面高程。"""


class Roughness(Base, kw_only=True):
    """曼寧係數 n，以左右岸點分成三段。"""

    left: Positive
    channel: Positive
    right: Positive


class CrossSection(Base, kw_only=True):
    """河道斷面。"""

    id: Id
    name: str
    station_m: NonNegative
    """沿河道中心線到河段最下游的距離，越上游越大。"""
    points: Annotated[list[SectionPoint], Meta(min_length=3)]
    """由左到右，x_m 不可遞減；相同的 x_m 代表垂直牆面。"""
    left_bank_x_m: float
    """左岸頂的位置，必須等於某一點的 x_m。"""
    right_bank_x_m: float
    roughness: Roughness
    left_length_m: Positive | None = None
    """左岸外到下一個下游斷面的距離。null 代表和河道中心線相同。"""
    right_length_m: Positive | None = None
    contraction: NonNegative = 0.1
    """斷面束縮的能量損失係數。"""
    expansion: NonNegative = 0.3


class Reach(Base, kw_only=True):
    """河段。斷面由上游排到下游，station_m 嚴格遞減。"""

    id: Id
    name: str
    sections: Annotated[list[CrossSection], Meta(min_length=2)]


class NormalDepth(Base, tag="normal_depth", kw_only=True):
    """下游沒有東西擋水，以能量坡降推算正常水深。"""

    slope: Positive


class KnownStage(Base, tag="known_stage", kw_only=True):
    """下游水位已知，例如有水庫或潮位。"""

    level_m: float


class CriticalDepth(Base, tag="critical_depth", kw_only=True):
    """下游是跌水。"""


class RationalEstimate(Base, kw_only=True):
    """用合理化公式估算流量時的輸入，只供畫面顯示來源。計算一律採用 discharge_cms。"""

    runoff_coefficient: Annotated[float, Meta(gt=0, le=1)]
    intensity_mm_per_h: NonNegative
    area_ha: Positive


class FlowProfile(Base, kw_only=True):
    """一個固定流量的情境。"""

    id: Id
    name: str
    discharge_cms: Positive
    downstream: NormalDepth | KnownStage | CriticalDepth
    estimate: RationalEstimate | None = None


class SteadyFlow(Base, tag="steady", kw_only=True):
    """固定流量。"""

    profiles: Annotated[list[FlowProfile], Meta(min_length=1)]


class RiverModel(Base, tag="river", kw_only=True):
    reaches: Annotated[list[Reach], Meta(min_length=1)]
    """第一版的引擎只接受一條河段。"""
    flow: SteadyFlow


# ---- 專案 ----


class Assumption(Base, kw_only=True):
    """使用者選了「我不知道」而套用的建議值，結果頁要列出來。"""

    path: str
    """欄位位置，JSON Pointer，例如 /model/conduits/0/length_m。"""
    label: str
    """白話說明，例如「水管長度假設為 100 公尺」。"""


class Project(Base, kw_only=True):
    schema_version: int = SCHEMA_VERSION
    name: str
    model: UrbanModel | RiverModel | SwmmModel
    assumptions: list[Assumption] = []


class ProjectFileError(Exception):
    """專案檔打不開。訊息是可以直接顯示的中文。"""


class _Version(Struct):
    schema_version: int


def decode_project(data: bytes | str) -> Project:
    try:
        version = msgspec.json.decode(data, type=_Version).schema_version
    except (msgspec.DecodeError, UnicodeDecodeError) as error:
        raise ProjectFileError("這個檔案不是專案檔，或內容已損壞。") from error
    if version > SCHEMA_VERSION:
        raise ProjectFileError("這個專案是用較新版的軟體存的，請先更新軟體再開啟。")
    if version < 1:
        raise ProjectFileError("這個檔案的版本不正確，無法開啟。")
    try:
        return msgspec.json.decode(data, type=Project)
    except (msgspec.DecodeError, UnicodeDecodeError) as error:
        raise ProjectFileError(f"專案檔的內容有誤：{error}") from error


def encode_project(project: Project) -> bytes:
    return msgspec.json.format(msgspec.json.encode(project), indent=2) + b"\n"


def load_project(path: str | os.PathLike[str]) -> Project:
    return decode_project(Path(path).read_bytes())


def save_project(project: Project, path: str | os.PathLike[str]) -> None:
    """先寫到暫存檔再取代，存檔中途當機也不會弄壞原檔。"""
    target = Path(path)
    temporary = target.with_name(target.name + ".tmp")
    try:
        temporary.write_bytes(encode_project(project))
        os.replace(temporary, target)
    finally:
        temporary.unlink(missing_ok=True)
