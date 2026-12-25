"""水面線計算：解析解、公開案例與隨機河道。

公開案例來自英國環境署的軟體評比，內含當時 HEC-RAS 3.1.0 的定量流結果：
- W5-105/TR1 測試規格與解析解
  https://assets.publishing.service.gov.uk/media/602ac6a2d3bf7f031e1bdcea/_Benchmarking_of_Hydraulic_River_Modelling_Software_Packages_-_Test_Specifications.pdf
- W5-105/TR2A 測試 A 結果 https://assets.publishing.service.gov.uk/media/5a7ce168ed915d7c849adcc5/scho0305bixp-e-e.pdf
- W5-105/TR2C 測試 C 結果 https://assets.publishing.service.gov.uk/media/5a7b9e4340f0b645ba3c57b6/scho0305bixr-e-e.pdf
"""

import math
import random

import pytest

from engine.river.section import CrossSection
from engine.river.steady import Critical, G, Known, Normal, critical_level, normal_level, solve


def rectangle(name, bed, width, n, length, losses=(0.0, 0.0), height=20.0):
    points = [(0, bed + height), (0, bed), (width, bed), (width, bed + height)]
    return CrossSection(name, points, 0, width, (n,) * 3, length, *losses)


def levels(states):
    return [s.water_level for s in states]


# ---- 手算 ----


def test_critical_depth_of_rectangle():
    section = rectangle("a", 3.0, 10, 0.03, 0)
    assert critical_level(section, 50) == pytest.approx(3 + (25 / G) ** (1 / 3), abs=1e-5)


def test_critical_depth_takes_lowest_energy_in_compound_section():
    points = [(0, 5), (0, 2), (100, 2), (100, 0), (110, 0), (110, 2), (210, 2), (210, 5)]
    section = CrossSection("a", points, 100, 110, (0.05, 0.03, 0.05))
    for q in (20, 60, 90, 120, 200, 400):
        found = critical_level(section, q)

        def energy(z, q=q):
            return z + section.flow_properties(z)[2] * q * q / (2 * G)

        lowest = min(energy(0.05 + i * 0.001) for i in range(8000))
        assert energy(found) <= lowest + 1e-6


def test_normal_depth_satisfies_manning():
    section = rectangle("a", 1.0, 10, 0.03, 0)
    depth = normal_level(section, 40, 0.002) - 1.0
    area, perimeter = 10 * depth, 10 + 2 * depth
    assert area * (area / perimeter) ** (2 / 3) * 0.002**0.5 / 0.03 == pytest.approx(40)


def test_uniform_channel_stays_at_normal_depth():
    """規格書驗收項目：均勻河道的水深與曼寧公式差距在 1% 內。"""
    for slope, regime in ((0.002, "subcritical"), (0.03, "supercritical")):
        sections = [rectangle(i, (10 - i) * 50 * slope, 10, 0.03, 50) for i in range(11)]
        states = solve(sections, 40, Normal(slope), Normal(slope))
        depth = normal_level(sections[-1], 40, slope)
        assert [s.max_depth for s in states] == pytest.approx([depth] * 11, abs=1e-5)
        assert {s.regime for s in states} == {regime}


# ---- MacDonald 解析解（測試 A）----

HC = (4 / G) ** (1 / 3)
JUMP = 200 / 3


def depth_1(x):
    return HC * (1 + 0.5 * math.exp(-4 * (x / 100 - 0.5) ** 2))


def depth_2(x):
    return HC * (1 - 0.25 * math.exp(-4 * (x / 100 - 0.5) ** 2))


def depth_3(x):
    return HC * (1 - (x - 50) / 200 + (x - 50) ** 2 / 30000)


def depth_4(x):
    if x <= JUMP:
        return HC * (4 / 3 - x / 100) - 9 * x / 1000 * (x / 100 - 2 / 3)
    y = x / 100 - 2 / 3
    return HC * (0.674202 * y**4 + 0.674202 * y**3 - 21.7112 * y**2 + 14.492 * y + 1.4305)


def bed_levels(depth):
    """由已知水深反推河床，使該水深成為精確解：10 公尺寬矩形、Q = 20、n = 0.03。"""

    def slope(x):
        h, e = depth(x), 1e-6
        dh = (depth(x + e) - depth(x - e)) / (2 * e)
        friction = (0.03 * 2 / h) ** 2 / (10 * h / (10 + 2 * h)) ** (4 / 3)
        return (4 / (G * h**3) - 1) * dh - friction

    beds, z, count = [0.0], 0.0, 20
    for i in range(99, -1, -1):
        ends = [i, JUMP, i + 1] if i < JUMP < i + 1 else [i, i + 1]
        for a, b in zip(ends, ends[1:], strict=False):
            w = (b - a) / count
            z -= w * sum(slope(a + (k + 0.5) * w) for k in range(count))
        beds.append(z)
    return beds[::-1]


# 報告列出的解析水位，距下游 100、75、50、25、0 公尺；以及 HEC-RAS 的均方根誤差
# （束縮與擴張係數為 0，報告表 4.1）
TEST_A = [
    (depth_1, (1.32769, None, 1.20260, 1.08558, 0.87803), 0.020),
    (depth_2, (2.99080, None, 1.62262, 1.03320, 0.67341), 0.009),
    (depth_3, (2.16148, None, 1.60724, 1.16234, 0.61801), 0.024),
    (depth_4, (3.58583, None, 3.00015, 2.85155, 2.87904), 0.028),
]


@pytest.mark.parametrize(("depth", "published", "hecras_rms"), TEST_A)
def test_macdonald_analytic_solution(depth, published, hecras_rms):
    beds = bed_levels(depth)
    exact = [z + depth(x) for x, z in enumerate(beds)]
    for x, level in zip((0, 25, 50, 75, 100), published, strict=True):
        if level is not None:  # 先確認重建的河床和報告是同一題
            assert exact[x] == pytest.approx(level, abs=2e-4)

    sections = [rectangle(x, z, 10, 0.03, 1) for x, z in enumerate(beds)]
    states = solve(sections, 20, Known(exact[-1]), Known(exact[0]))
    errors = [a - b for a, b in zip(levels(states), exact, strict=True)]
    rms = math.sqrt(sum(e * e for e in errors) / len(errors))
    assert rms < 0.0005 < hecras_rms
    assert max(map(abs, errors)) < 0.002


def test_hydraulic_jump_is_located_between_the_right_sections():
    sections = [rectangle(x, z, 10, 0.03, 1) for x, z in enumerate(bed_levels(depth_4))]
    states = solve(sections, 20, Known(depth_4(100)))
    assert [s.name for s in states if "hydraulic_jump" in s.notes] == ["66"]  # 解析解在 66.67


# ---- 三角形渠道（測試 C），逐斷面對照 HEC-RAS 3.1.0 ----


def triangle(bed, length):
    points = [(0, bed + 5), (10, bed), (20, bed + 5)]
    return CrossSection(bed, points, 0, 20, (0.035,) * 3, length)


def test_triangular_channel_subcritical_matches_published_hecras():
    hecras = [
        16.012, 15.712, 15.412, 15.112, 14.812, 14.511, 14.211, 13.910, 13.608, 13.306, 13.000,
    ]  # fmt: skip
    sections = [triangle(10 + 0.3 * (10 - i), 300) for i in range(11)]
    assert levels(solve(sections, 20, Known(13.0))) == pytest.approx(hecras, abs=0.001)


def test_triangular_channel_supercritical_matches_published_hecras():
    hecras = [
        14.700, 14.437, 14.118, 13.818, 13.518, 13.218, 12.918, 12.618, 12.319, 12.020, 11.721,
    ]  # fmt: skip
    sections = [triangle(10 + 0.3 * (10 - i), 15) for i in range(11)]
    # 上游邊界採 HEC-RAS 結果中的最上游水位；0.004 約為 HEC-RAS 本身的收斂誤差 0.003
    states = solve(sections, 20, Known(11.7), Known(14.7))
    assert levels(states) == pytest.approx(hecras, abs=0.004)


# ---- 隨機天然河道：每一步都要滿足能量方程式 ----


def random_river(rng):
    count, length = rng.randint(3, 15), rng.uniform(10, 300)
    slope = 10 ** rng.uniform(-4, -1.3)
    sections = []
    for i in range(count):
        z0 = (count - i) * length * slope
        xs = [100 * k / 14 for k in range(15)]
        points = [
            (x, z0 + (abs(x - 50) / 12) ** 2 * rng.uniform(0.5, 1.5) + rng.uniform(0, 0.8))
            for x in xs
        ]
        n = (0.06, rng.uniform(0.02, 0.05), 0.08)
        lengths = (length * rng.uniform(0.8, 1.2), length, length * rng.uniform(0.8, 1.2))
        sections.append(CrossSection(i, points, xs[5], xs[9], n, lengths))
    downstream = rng.choice(
        [Normal(slope), Critical(), Known(sections[-1].bottom + rng.uniform(0.1, 8))]
    )
    return sections, 10 ** rng.uniform(-1, 3), downstream


@pytest.mark.parametrize("seed", range(100))
def test_random_rivers_conserve_energy(seed):
    sections, q, downstream = random_river(random.Random(seed))
    states = solve(sections, q, downstream)
    for up, down in zip(states, states[1:], strict=False):
        assert sum(up.zone_discharge) == pytest.approx(q)
        if "hydraulic_jump" in up.notes:
            # 水躍落在兩斷面之間，能量只會因斷面間距有限而略有誤差
            assert up.energy_level >= down.energy_level - 0.05
            continue
        if "critical_default" in up.notes + down.notes:
            continue
        lost = up.friction_loss + up.expansion_loss
        assert up.energy_level - down.energy_level == pytest.approx(lost, abs=1e-5)


@pytest.mark.parametrize(
    "friction", ["average_conveyance", "average_slope", "geometric_mean", "harmonic_mean"]
)
def test_friction_methods_converge_to_the_same_profile(friction):
    sections = [rectangle(i, (400 - i) * 0.005, 10, 0.03, 5) for i in range(401)]
    base = levels(solve(sections, 40, Known(4.0)))
    assert levels(solve(sections, 40, Known(4.0), friction=friction)) == pytest.approx(
        base, abs=1e-3
    )


def test_flow_change_along_reach():
    sections = [rectangle(i, (3 - i) * 0.1, 10, 0.03, 50) for i in range(4)]
    states = solve(sections, [20, 20, 30, 30], Known(3.0))
    assert [s.discharge for s in states] == [20, 20, 30, 30]


def test_skipping_critical_levels_does_not_change_the_profile():
    for seed in range(30):
        sections, q, downstream = random_river(random.Random(seed))
        full = solve(sections, q, downstream)
        fast = solve(sections, q, downstream, critical_levels=False)
        assert levels(fast) == levels(full)


@pytest.mark.parametrize("q", [0, -1, float("nan"), [1, 2, 3]])
def test_rejects_invalid_flow(q):
    sections = [rectangle(i, 1 - i * 0.1, 10, 0.03, 50) for i in range(2)]
    with pytest.raises(ValueError):
        solve(sections, q, Critical())
