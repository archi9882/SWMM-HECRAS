"""測試案例。每個案例回答一個在雲端無法確認的問題，之後也用來和自己的河道引擎比對。"""

from __future__ import annotations

from dataclasses import dataclass

from bridge.hecras.writer import DEFAULT_TOLERANCE_M
from contracts import (
    CriticalDepth,
    CrossSection,
    FlowProfile,
    KnownStage,
    NormalDepth,
    Project,
    Reach,
    RiverModel,
    Roughness,
    SectionPoint,
    SteadyFlow,
)


@dataclass(frozen=True)
class Case:
    id: str
    question: str
    project: Project
    mixed: bool = True
    cut_lines: bool = True
    tolerance_m: float = DEFAULT_TOLERANCE_M
    folder: str | None = None
    """執行時的資料夾名稱，預設和 id 相同。"""


def channel(
    station: float,
    bed: float,
    *,
    bottom: float = 10,
    side: float = 5 / 3,
    depth: float = 3,
    plain: float = 30,
    wall: float = 3,
    n: tuple[float, float, float] = (0.05, 0.03, 0.05),
) -> CrossSection:
    """梯形河道，兩岸各有一段平坦的岸外地，最外側是擋水的垂直牆。"""
    bank = plain + side * depth
    xs = [0, 0, plain, bank, bank + bottom]
    xs += [xs[-1] + side * depth, xs[-1] + side * depth + plain, xs[-1] + side * depth + plain]
    top = bed + depth
    zs = [top + wall, top, top, bed, bed, top, top, top + wall]
    return CrossSection(
        id=f"S{station:g}",
        name=f"斷面 {station:g}",
        station_m=station,
        points=[
            SectionPoint(x_m=round(x, 3), z_m=round(z, 3)) for x, z in zip(xs, zs, strict=True)
        ],
        left_bank_x_m=round(plain, 3),
        right_bank_x_m=round(xs[5], 3),
        roughness=Roughness(left=n[0], channel=n[1], right=n[2]),
    )


def _project(name: str, sections: list[CrossSection], profiles: list[tuple]) -> Project:
    return Project(
        name=name,
        model=RiverModel(
            reaches=[Reach(id="R1", name="主河道", sections=sections)],
            flow=SteadyFlow(
                profiles=[
                    FlowProfile(id=f"F{i}", name=f"流量 {q:g}", discharge_cms=q, downstream=d)
                    for i, (q, d) in enumerate(profiles, 1)
                ]
            ),
        ),
    )


def _uniform() -> Project:
    normal = NormalDepth(slope=0.002)
    return _project(
        "均勻河道",
        [channel(s, 10 + s * 0.002) for s in range(500, -1, -100)],
        [(8, normal), (50, normal), (100, normal), (200, normal)],
    )


def _backwater() -> Project:
    sections = [
        channel(1200, 12.10, bottom=8, depth=2.5, plain=20),
        channel(1050, 11.72, bottom=12, depth=2.8, plain=35, n=(0.06, 0.035, 0.045)),
        channel(860, 11.31, bottom=9, depth=2.6, plain=15, n=(0.06, 0.035, 0.045)),
        channel(700, 11.02, bottom=14, depth=3.1, plain=40),
        channel(480, 10.55, bottom=10, depth=2.9, plain=25, n=(0.08, 0.032, 0.05)),
        channel(250, 10.21, bottom=16, depth=3.0, plain=50),
        channel(0, 9.80, bottom=12, depth=3.2, plain=30),
    ]
    return _project(
        "寬窄不一的河道",
        sections,
        [
            (30, KnownStage(level_m=12.5)),
            (80, KnownStage(level_m=13.4)),
            (80, NormalDepth(slope=0.0018)),
            (30, CriticalDepth()),
        ],
    )


def _steep() -> Project:
    concrete = (0.02, 0.015, 0.02)
    beds = {600: 24.0, 500: 22.0, 400: 20.0, 300: 18.0, 200: 17.9, 100: 17.8, 0: 17.7}
    return _project(
        "先陡後緩的水泥河道",
        [channel(s, z, side=1, n=concrete) for s, z in beds.items()],
        [(40, KnownStage(level_m=20.2))],
    )


def _overtopped() -> Project:
    normal = NormalDepth(slope=0.002)
    return _project(
        "水位高過斷面兩端",
        [channel(s, 10 + s * 0.002, plain=5, wall=0.3) for s in range(500, -1, -100)],
        [(150, normal), (300, normal)],
    )


def _near_critical() -> Project:
    rough = (0.035, 0.03, 0.035)
    return _project(
        "漫過河岸且接近臨界",
        [channel(s, 10 + s * 0.006, depth=1.5, plain=50, n=rough) for s in range(500, -1, -100)],
        [(70, CriticalDepth()), (100, CriticalDepth()), (160, CriticalDepth())],
    )


def cases() -> list[Case]:
    uniform = _uniform()
    return [
        Case("01-uniform", "從零產生的專案能不能計算？水深和手算一致嗎？", uniform),
        Case("02-backwater", "寬窄不一、三種下游條件都讀得進去嗎？", _backwater()),
        Case("03-steep", "急流和水躍算得出來嗎？", _steep()),
        Case("04-subcritical", "緩流與混合流設定的結果相同嗎？", uniform, mixed=False),
        Case("05-no-cutlines", "沒有示意座標也能計算嗎？", uniform, cut_lines=False),
        Case(
            "06-chinese-path", "資料夾名稱含中文和空格能計算嗎？", uniform, folder="06 中文資料夾"
        ),
        Case("07-overtopped", "水位高過斷面兩端時怎麼算？", _overtopped()),
        Case("08-near-critical", "漫過河岸又接近臨界時怎麼算？", _near_critical()),
        Case("09-tight", "迭代誤差調小後能計算嗎？", _backwater(), tolerance_m=0.0005),
    ]
