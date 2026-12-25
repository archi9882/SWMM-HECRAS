"""讀取 HEC-RAS 6.0 以上的定量流結果（.p01.hdf）。"""

from __future__ import annotations

import math
from pathlib import Path

import h5py

from bridge.hecras.runner import HecRasError
from bridge.hecras.writer import profile_names, station_text
from contracts import ProfileResult, RiverModel, RiverSteadyResult, SectionResult

GRAVITY = 9.81
BASE = "Results/Steady/Output/Output Blocks/Base Output/Steady Profiles"
ATTRIBUTES = (
    "Results/Steady/Output/Geometry Info/Cross Section Attributes",
    "Geometry/Cross Sections/Attributes",
)


def _text(value: object) -> str:
    return (value.decode("utf-8", "replace") if isinstance(value, bytes) else str(value)).strip()


def _stations(hdf: h5py.File) -> list[str]:
    for path in ATTRIBUTES:
        if path in hdf:
            table = hdf[path]
            names = {name.lower(): name for name in table.dtype.names or ()}
            field = names.get("station") or names.get("rs")
            if field:
                return [_text(value) for value in table[field]]
    raise HecRasError("結果檔裡找不到斷面名稱")


def _same_station(found: str, expected: str) -> bool:
    try:
        return math.isclose(float(found.rstrip("*")), float(expected), abs_tol=1e-6)
    except ValueError:
        return False


def read_results(path: Path, model: RiverModel) -> RiverSteadyResult:
    """讀回每個流量、每個斷面的結果。斷面或流量對不上就丟出 HecRasError，不猜。"""
    sections = model.reaches[0].sections
    try:
        with h5py.File(path, "r") as hdf:
            if BASE not in hdf:
                raise HecRasError("結果檔裡沒有定量流結果")
            stations = _stations(hdf)
            if len(stations) != len(sections) or not all(
                _same_station(found, station_text(s))
                for found, s in zip(stations, sections, strict=True)
            ):
                raise HecRasError(f"結果的斷面和模型不同：{stations}")
            names = [_text(value) for value in hdf[f"{BASE}/Profile Names"][()]]
            if names != profile_names(model):
                raise HecRasError(f"結果的流量情境和模型不同：{names}")
            shape = (len(names), len(sections))

            def table(*choices: str, required: bool = True):
                for name in choices:
                    for group in ("Cross Sections", "Cross Sections/Additional Variables"):
                        full = f"{BASE}/{group}/{name}"
                        if full in hdf:
                            if hdf[full].shape != shape:
                                raise HecRasError(f"結果「{name}」的大小不對")
                            return hdf[full][()]
                if required:
                    raise HecRasError(f"結果檔裡找不到「{choices[0]}」")
                return None

            level = table("Water Surface")
            energy = table("Energy Grade")
            flow = table("Flow", "Flow Total")
            velocity = table("Velocity Channel")
            area = table("Area Flow Total")
            width = table("Top Width Total")
            hydraulic_depth = table("Hydraulic Depth Channel")
            critical = table("Critical Water Surface", required=False)
    except OSError as error:
        raise HecRasError(f"結果檔打不開：{error}") from error

    def number(values, i: int, j: int) -> float:
        value = float(values[i][j])
        if not math.isfinite(value) or abs(value) > 1e30:
            raise HecRasError(f"「{sections[j].name}」沒有算出有效的數字")
        return value

    def section(i: int, j: int) -> SectionResult:
        s = sections[j]
        lowest = min(p.z_m for p in s.points)
        wse = number(level, i, j)
        if wse <= lowest:
            raise HecRasError(f"「{s.name}」的水位低於河底")

        def bank(x: float) -> float:
            return max(p.z_m for p in s.points if p.x_m == x)

        crit = float(critical[i][j]) if critical is not None else math.nan
        return SectionResult(
            section_id=s.id,
            discharge_cms=number(flow, i, j),
            water_level_m=wse,
            energy_level_m=number(energy, i, j),
            critical_level_m=crit if lowest < crit < 1e30 else None,
            max_depth_m=wse - lowest,
            velocity_ms=number(velocity, i, j),
            flow_area_m2=number(area, i, j),
            top_width_m=number(width, i, j),
            # 7.0.2 的結果檔沒有福祿數，用它存的河道流速和水力深度換算。
            froude=number(velocity, i, j) / math.sqrt(GRAVITY * number(hydraulic_depth, i, j)),
            above_left_bank_m=wse - bank(s.left_bank_x_m),
            above_right_bank_m=wse - bank(s.right_bank_x_m),
        )

    return RiverSteadyResult(
        profiles=[
            ProfileResult(
                profile_id=profile.id, sections=[section(i, j) for j in range(len(sections))]
            )
            for i, profile in enumerate(model.flow.profiles)
        ]
    )
