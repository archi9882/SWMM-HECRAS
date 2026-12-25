"""斷面水力性質：和逐段直接積分的結果比對。"""

import math
import random

import pytest

from engine.river.section import CrossSection, Ineffective, Levee


def brute_force(points, z, left, right, n, wet=lambda x: True, flows=lambda x: True, walls=()):
    """不分段、不預先計算，直接把每段地面切細後加總。"""
    zones = [[0.0, 0.0, 0.0] for _ in range(3)]  # A, P, 總面積
    for (x1, z1), (x2, z2) in zip(points, points[1:], strict=False):
        cuts = sorted({0.0, 1.0} | {t for t in _cuts(x1, z1, x2, z2, z, left, right, walls)})
        for t1, t2 in zip(cuts, cuts[1:], strict=False):
            xm = x1 + (x2 - x1) * (t1 + t2) / 2
            zm = z1 + (z2 - z1) * (t1 + t2) / 2
            if zm >= z or not wet(xm):
                continue
            zone = zones[0 if xm < left else 2 if xm > right else 1]
            area = (x2 - x1) * (t2 - t1) * (z - zm)
            zone[2] += area
            if flows(xm):
                zone[0] += area
                zone[1] += math.hypot(x2 - x1, z2 - z1) * (t2 - t1)
    for x, ground in walls:
        zone = zones[0 if x < left else 2 if x > right else 1]
        zone[1] += max(0.0, z - ground)
    ks = [a * (a / p) ** (2 / 3) / m if a else 0.0 for (a, p, _), m in zip(zones, n, strict=True)]
    area, k = sum(o[0] for o in zones), sum(ks)
    alpha = area**2 / k**3 * sum(c**3 / o[0] ** 2 for c, o in zip(ks, zones, strict=True) if c)
    return area, k, alpha, sum(o[2] for o in zones)


def _cuts(x1, z1, x2, z2, z, left, right, walls):
    if (z1 - z) * (z2 - z) < 0:
        yield (z - z1) / (z2 - z1)
    for x in (left, right, *(w[0] for w in walls), *EXTRA_CUTS):
        if x1 < x < x2:
            yield (x - x1) / (x2 - x1)


EXTRA_CUTS = (12.0, 28.0)  # 無效流區邊界


def natural_section(rng):
    xs = [0.0, 10.0, 20.0, 25.0, 35.0, 40.0, 50.0, 60.0]
    zs = [6, 4, 3.5, 0, 0.5, 3, 4.5, 6]
    return [(x, z + rng.uniform(-0.4, 0.4)) for x, z in zip(xs, zs, strict=True)]


@pytest.mark.parametrize("seed", range(20))
def test_matches_direct_integration(seed):
    rng = random.Random(seed)
    points = natural_section(rng)
    n = (0.06, 0.03, 0.08)
    section = CrossSection("a", points, 20, 40, n)
    for _ in range(20):
        z = rng.uniform(section.bottom + 0.05, 8)
        walls = [points[0], points[-1]]
        area, k, alpha, _ = brute_force(points, z, 20, 40, n, walls=walls)
        a, conveyance, alpha_over_a2, *_ = section.flow_properties(z)
        assert a == pytest.approx(area, rel=1e-9)
        assert conveyance == pytest.approx(k, rel=1e-9)
        assert alpha_over_a2 * a * a == pytest.approx(alpha, rel=1e-9)


def test_rectangle_by_hand():
    section = CrossSection("a", [(0, 5), (0, 0), (10, 0), (10, 5)], 0, 10, (0.03,) * 3)
    a, k, alpha_over_a2, *_ = section.flow_properties(2.0)
    assert a == pytest.approx(20)
    assert k == pytest.approx(20 * (20 / 14) ** (2 / 3) / 0.03)
    assert alpha_over_a2 * a * a == pytest.approx(1)
    # 比力 Q²/(gA) + A × 形心深度
    assert section.specific_force(2.0, 30, 9.81) == pytest.approx(900 / (9.81 * 20) + 20)
    assert section.total_area_width(2.0) == pytest.approx((20, 10))


def test_bank_on_vertical_wall_uses_wall_top():
    section = CrossSection("a", [(0, 5), (0, 0), (10, 0), (10, 4)], 0, 10, (0.03,) * 3)
    assert (section.left_bank_elevation, section.right_bank_elevation) == (5, 4)


def test_specific_force_moment_matches_integral_of_area():
    section = CrossSection("a", natural_section(random.Random(1)), 20, 40, (0.05, 0.03, 0.05))
    top, steps = 7.0, 20000
    h = (top - section.bottom) / steps
    integral = h * sum(
        section.total_area_width(section.bottom + (i + 0.5) * h)[0] for i in range(steps)
    )
    assert section.specific_force(top, 1e-9, 9.81) == pytest.approx(integral, rel=1e-6)


def test_ineffective_area_stores_but_does_not_convey():
    points, n = natural_section(random.Random(2)), (0.06, 0.03, 0.08)
    section = CrossSection("a", points, 20, 40, n, ineffective=[Ineffective(0, 12, 5.0)])
    walls = [points[0], points[-1]]
    area, k, _, total = brute_force(
        points, 4.9, 20, 40, n, flows=lambda x: x > 12, walls=[points[-1]]
    )
    a, conveyance, *_ = section.flow_properties(4.9)
    assert (a, conveyance) == pytest.approx((area, k), rel=1e-9)
    assert section.total_area_width(4.9)[0] == pytest.approx(total, rel=1e-9)
    # 超過指定高程後整區開始輸水
    area, k, *_ = brute_force(points, 5.1, 20, 40, n, walls=walls)
    assert section.flow_properties(5.1)[:2] == pytest.approx((area, k), rel=1e-9)


def test_levee_keeps_water_out_until_overtopped():
    points = [(0, 6), (5, 2), (12, 2), (20, 3), (25, 0), (35, 0), (40, 3), (60, 6)]
    n = (0.06, 0.03, 0.08)
    section = CrossSection("a", points, 20, 40, n, left_levee=Levee(12, 4.5))
    area, k, *_ = brute_force(
        points, 4.0, 20, 40, n, wet=lambda x: x > 12, flows=lambda x: x > 12, walls=[(12.0, 2.0)]
    )
    assert section.flow_properties(4.0)[:2] == pytest.approx((area, k), rel=1e-9)
    area, k, *_ = brute_force(points, 4.6, 20, 40, n)
    assert section.flow_properties(4.6)[:2] == pytest.approx((area, k), rel=1e-9)


def test_composite_roughness_in_steep_channel():
    points = [(0, 4), (4, 0), (14, 0), (18, 4)]
    n = [(0, 0.05), (4, 0.03), (14, 0.05)]
    section = CrossSection("a", points, 0, 18, n)
    assert section.composite_channel
    side = math.hypot(3, 3)
    wetted = 10 + 2 * side
    composite = ((10 * 0.03**1.5 + 2 * side * 0.05**1.5) / wetted) ** (2 / 3)
    expected = 39 * (39 / wetted) ** (2 / 3) / composite
    assert section.flow_properties(3.0)[1] == pytest.approx(expected)


@pytest.mark.parametrize(
    "change",
    [
        {"points": [(0, 1), (1, 0)]},
        {"points": [(0, 1), (2, 0), (1, 1)]},
        {"points": [(0, 1), (1, 1), (2, 1)]},
        {"points": [(0, 1), (1, float("nan")), (2, 1)]},
        {"left_bank": 2, "right_bank": 0},
        {"n": (0.03, 0, 0.03)},
        {"lengths": (-1, 1, 1)},
        {"expansion": 1.5},
    ],
)
def test_rejects_invalid_sections(change):
    good = {
        "points": [(0, 1), (1, 0), (2, 1)],
        "left_bank": 0,
        "right_bank": 2,
        "n": (0.03, 0.03, 0.03),
    }
    CrossSection("a", **good)
    with pytest.raises(ValueError, match="斷面 a"):
        CrossSection("a", **{**good, **change})
