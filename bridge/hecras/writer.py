"""把 RiverModel 寫成 HEC-RAS 定量流專案（.prj、.g01、.f01、.p01）。

格式依 HEC 隨 7.0.2 發布的範例專案整理：固定欄寬的純文字，換行為 CRLF。
每個專案只放一個計畫，因為 7.0.2 的命令列會忽略指定的計畫，把專案內全部計畫都算一次。
"""

from __future__ import annotations

from collections.abc import Iterable
from pathlib import Path

from contracts import (
    CriticalDepth,
    CrossSection,
    FlowProfile,
    KnownStage,
    NormalDepth,
    RiverModel,
    Target,
)

RIVER = "River"
REACH = "Main"
PROGRAM_VERSION = "7.00"
MAX_POINTS = 500
"""HEC-RAS 每個斷面的點數上限。"""
DEFAULT_TOLERANCE_M = 0.003
"""水位與臨界水深的迭代容許誤差，和 HEC-RAS 的公制預設值相同。"""


class ExportError(ValueError):
    """模型無法寫成有效的 HEC-RAS 專案。訊息可以直接給使用者看。"""

    def __init__(self, code: str, message: str, fix: str, target: Target | None = None) -> None:
        super().__init__(message)
        self.code = code
        self.fix = fix
        self.target = target


def fixed(value: float, width: int = 8, *, relative: bool = False) -> str:
    """數字靠右放進固定欄寬，在放得下的前提下保留最多小數。

    高程和距離容許 5 公釐的誤差，因為 10 公里以上的里程只放得下兩位小數。
    relative 用在坡度、曼寧係數和流量，容許 0.1%。
    """
    for decimals in range(width - 1, -1, -1):
        text = f"{value:.{decimals}f}"
        if "." in text:
            text = text.rstrip("0").rstrip(".")
        if text == "-0":
            text = "0"
        if len(text) > width and text.startswith("0."):
            text = text[1:]
        elif len(text) > width and text.startswith("-0."):
            text = "-" + text[2:]
        if len(text) <= width:
            if abs(float(text) - value) <= (abs(value) * 1e-3 if relative else 0.0051):
                return text.rjust(width)
            break
    raise ExportError(
        "number_too_long",
        f"數字 {value:g} 太大或太小，HEC-RAS 的檔案放不下。",
        "請檢查這個數字的單位是否正確。",
    )


def station_text(section: CrossSection) -> str:
    return fixed(section.station_m).strip()


def _rows(
    values: Iterable[float], per_row: int, width: int = 8, *, relative: bool = False
) -> list[str]:
    cells = [fixed(v, width, relative=relative) for v in values]
    return ["".join(cells[i : i + per_row]) for i in range(0, len(cells), per_row)]


def _project() -> list[str]:
    return [
        "Proj Title=River model",
        "Current Plan=p01",
        "Default Exp/Contr=0.3,0.1",
        "SI Units",
        "Geom File=g01",
        "Flow File=f01",
        "Plan File=p01",
        "Y Axis Title=Elevation",
        "X Axis Title(PF)=Main Channel Distance",
        "X Axis Title(XS)=Station",
        "BEGIN DESCRIPTION:",
        "",
        "END DESCRIPTION:",
        "DSS Start Date=",
        "DSS Start Time=",
        "DSS End Date=",
        "DSS End Time=",
        "DSS Export Filename=",
        "DSS Export Rating Curves= 0 ",
        "DSS Export Rating Curve Sorted= 0 ",
        "DSS Export Volume Flow Curves= 0 ",
        "DXF Filename=",
        "DXF OffsetX= 0 ",
        "DXF OffsetY= 0 ",
        "DXF ScaleX= 1 ",
        "DXF ScaleY= 10 ",
        "GIS Export Profiles= 0 ",
    ]


def _section(section: CrossSection, below: CrossSection | None, cut_lines: bool) -> list[str]:
    if below is None:
        lengths = "0,0,0"
    else:
        channel = section.station_m - below.station_m
        lengths = ",".join(
            fixed(value).strip()
            for value in (
                section.left_length_m or channel,
                channel,
                section.right_length_m or channel,
            )
        )
    left, right = section.left_bank_x_m, section.right_bank_x_m
    first, last = section.points[0].x_m, section.points[-1].x_m
    n = section.roughness
    out = [f"Type RM Length L Ch R = 1 ,{station_text(section):<8},{lengths}"]
    if cut_lines:
        # 河道畫成往南的直線，左岸在東側。只供 RAS Mapper 顯示，定量流計算不用這些座標。
        middle = (left + right) / 2
        y = section.station_m
        out.append("XS GIS Cut Line=2")
        out += _rows((middle - first, y, middle - last, y), 4, 16)
    out.append(f"#Sta/Elev= {len(section.points)} ")
    out += _rows((value for p in section.points for value in (p.x_m, p.z_m)), 10)
    out.append("#Mann= 3 , 0 , 0 ")
    out.append(
        "".join(
            fixed(x) + fixed(rough, relative=True) + fixed(0)
            for x, rough in ((first, n.left), (left, n.channel), (right, n.right))
        )
    )
    out += [
        f"Bank Sta={fixed(left).strip()},{fixed(right).strip()}",
        "XS Rating Curve= 0 ,0",
        f"Exp/Cntr={section.expansion:g},{section.contraction:g}",
        "",
    ]
    return out


def _check_section(section: CrossSection, seen: set[str]) -> None:
    target = Target(kind="section", id=section.id, field="points")
    if len(section.points) > MAX_POINTS:
        raise ExportError(
            "too_many_points",
            f"「{section.name}」有 {len(section.points)} 個點，HEC-RAS 最多只收 {MAX_POINTS} 個。",
            "請刪掉一些幾乎在同一直線上的點。",
            target,
        )
    station = station_text(section)
    if station in seen:
        raise ExportError(
            "stations_too_close",
            f"「{section.name}」和另一個斷面太近，HEC-RAS 分不出來。",
            "請刪掉其中一個斷面，或把距離拉開。",
            Target(kind="section", id=section.id, field="station_m"),
        )
    seen.add(station)


def _geometry(model: RiverModel, cut_lines: bool) -> list[str]:
    sections = model.reaches[0].sections
    top, bottom = sections[0].station_m, sections[-1].station_m
    margin = (top - bottom) * 0.05
    half = max(
        abs(p.x_m - (s.left_bank_x_m + s.right_bank_x_m) / 2) for s in sections for p in s.points
    )
    out = [
        "Geom Title=River model",
        f"Program Version={PROGRAM_VERSION}",
        f"Viewing Rectangle= {-half:.3f} , {half:.3f} ,"
        f" {top + margin:.3f} , {bottom - margin:.3f} ",
        "",
        f"River Reach={RIVER:<16},{REACH:<16}",
        # 中心線頭尾各多留一點，每條斷面線才會和河道相交。
        "Reach XY= 2 ",
        *_rows((0, top + margin, 0, bottom - margin), 4, 16),
        f"Rch Text X Y={half / 2:.3f},{(top + bottom) / 2:.3f}",
        "Reverse River Text= 0 ",
        "",
    ]
    seen: set[str] = set()
    for section, below in zip(sections, [*sections[1:], None], strict=True):
        _check_section(section, seen)
        try:
            out += _section(section, below, cut_lines)
        except ExportError as error:
            error.target = error.target or Target(kind="section", id=section.id)
            raise
    out += [
        "LCMann Time=Dec/30/1899 00:00:00",
        "LCMann Region Time=Dec/30/1899 00:00:00",
        "LCMann Table=0",
        "Chan Stop Cuts=-1 ",
        "",
        "Use User Specified Reach Order=0",
        "GIS Ratio Cuts To Invert=-1",
        "GIS Limit At Bridges=0",
        "Composite Channel Slope=5",
    ]
    return out


def _downstream(profile: FlowProfile) -> list[str]:
    match profile.downstream:
        case KnownStage(level_m=level):
            return ["Dn Type= 1 ", f"Dn Known WS={fixed(level).strip()}"]
        case CriticalDepth():
            return ["Dn Type= 2 "]
        case NormalDepth(slope=slope):
            return ["Dn Type= 3 ", f"Dn Slope={fixed(slope, relative=True).strip()}"]


def profile_names(model: RiverModel) -> list[str]:
    return [f"PF {i}" for i in range(1, len(model.flow.profiles) + 1)]


def _flow(model: RiverModel, mixed: bool) -> list[str]:
    profiles = model.flow.profiles
    top = station_text(model.reaches[0].sections[0])
    out = [
        "Flow Title=Steady flow",
        f"Program Version={PROGRAM_VERSION}",
        f"Number of Profiles= {len(profiles)} ",
        "Profile Names=" + ",".join(profile_names(model)),
        f"River Rch & RM={RIVER},{REACH:<16},{top:<8}",
        *_rows((p.discharge_cms for p in profiles), 10, relative=True),
    ]
    for i, profile in enumerate(profiles, 1):
        out.append(f"Boundary for River Rch & Prof#={RIVER},{REACH:<16}, {i} ")
        out.append("Up Type= 2 " if mixed else "Up Type= 0 ")
        try:
            out += _downstream(profile)
        except ExportError as error:
            error.target = Target(kind="flow_profile", id=profile.id, field="downstream")
            raise
    out += [
        "DSS Import StartDate=",
        "DSS Import StartTime=",
        "DSS Import EndDate=",
        "DSS Import EndTime=",
        "DSS Import GetInterval= 0 ",
        "DSS Import Interval=",
        "DSS Import GetPeak= 0 ",
        "DSS Import FillOption= 0 ",
    ]
    return out


def _plan(mixed: bool, tolerance_m: float) -> list[str]:
    return [
        "Plan Title=Steady flow",
        f"Program Version={PROGRAM_VERSION}",
        "Short Identifier=Steady      ",
        "Simulation Date=,,,",
        "Geom File=g01",
        "Flow File=f01",
        "Mixed Flow" if mixed else "Subcritical Flow",
        "K Sum by GR= 0 ",
        f"Std Step Tol= {tolerance_m:g} ",
        f"Critical Tol= {tolerance_m:g} ",
        "Num of Std Step Trials= 20 ",
        "Max Error Tol= 0.1 ",
        "Flow Tol Ratio= 0.001 ",
        "Split Flow NTrial= 30 ",
        "Split Flow Tol= 0.006 ",
        "Split Flow Ratio= 0.02 ",
        "Log Output Level= 0 ",
        "Friction Slope Method= 1 ",
        "Unsteady Friction Slope Method= 2 ",
        "Unsteady Bridges Friction Slope Method= 1 ",
        "Calc Critical at every XS",
        "Parabolic Critical Depth",
        "Global Vel Dist= 0 , 0 , 0 ",
        "Global Log Level= 0 ",
        "CheckData=True",
        "Encroach Param=-1 ,0,0, 0 ",
        "Computation Interval=1HOUR",
        "Output Interval=1HOUR",
        "Run HTab= 0 ",
        "Run UNet= 0 ",
        "Run Sediment= 0 ",
        "Run PostProcess= 0 ",
        "Run WQNet= 0 ",
        "Run RASMapper= 0 ",
    ]


def render(
    model: RiverModel,
    *,
    mixed: bool = True,
    cut_lines: bool = True,
    tolerance_m: float = DEFAULT_TOLERANCE_M,
) -> dict[str, bytes]:
    """回傳副檔名對應的檔案內容。有問題時丟出 ExportError。

    mixed 為真時採混合流，上游邊界用臨界水深，緩流與急流都能算；緩流河道不受影響。
    """
    if len(model.reaches) != 1:
        raise ExportError(
            "one_reach_only",
            "目前只能把一條河段交給 HEC-RAS。",
            "請只保留一條河段。",
            Target(kind="reach", id=model.reaches[1].id),
        )
    files = {
        "g01": _geometry(model, cut_lines),
        "f01": _flow(model, mixed),
        "p01": _plan(mixed, tolerance_m),
        "prj": _project(),
    }
    return {ext: ("\r\n".join(lines) + "\r\n").encode("ascii") for ext, lines in files.items()}


def write_project(
    model: RiverModel,
    folder: Path,
    name: str = "river",
    *,
    mixed: bool = True,
    cut_lines: bool = True,
    tolerance_m: float = DEFAULT_TOLERANCE_M,
) -> list[Path]:
    """寫出四個檔案，第一個是 .prj。已有同名專案時丟出 FileExistsError，不覆蓋。"""
    contents = render(model, mixed=mixed, cut_lines=cut_lines, tolerance_m=tolerance_m)
    folder.mkdir(parents=True, exist_ok=True)
    if any(folder.glob(f"{name}.*")):
        raise FileExistsError(f"{folder} 裡已經有 {name} 專案")
    for ext, data in contents.items():
        (folder / f"{name}.{ext}").write_bytes(data)
    return [folder / f"{name}.{ext}" for ext in ("prj", "g01", "f01", "p01")]
