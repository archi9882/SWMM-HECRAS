"""一維固定流量的水面線計算：標準步推法，含緩流、急流與混合流。

方程式與預設選項依照 HEC-RAS 水力參考手冊第 2 章：能量方程式、平均輸水容量法的摩擦坡降、
以流量加權的河段長度、束縮與擴張損失，混合流以比力決定水躍位置。
差別在求解方式：HEC-RAS 預設誤差在 0.003 公尺內就停止，這裡解到約 0.000001 公尺。
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field

from engine.river.section import CrossSection

G = 9.80665
TOLERANCE = 1e-6  # 能量方程式的容許誤差（公尺）
FROUDE_CHECK = 0.94  # 超過此值就精算臨界水位，確認流況（與 HEC-RAS 相同）


@dataclass(frozen=True)
class Known:
    """已知水位。"""

    level: float


@dataclass(frozen=True)
class Normal:
    """正常水深，slope 為能量坡降。"""

    slope: float


@dataclass(frozen=True)
class Critical:
    """臨界水深。"""


FRICTION = {
    "average_conveyance": lambda q1, k1, q2, k2: ((q1 + q2) / (k1 + k2)) ** 2,
    "average_slope": lambda q1, k1, q2, k2: 0.5 * ((q1 / k1) ** 2 + (q2 / k2) ** 2),
    "geometric_mean": lambda q1, k1, q2, k2: (q1 / k1) * (q2 / k2),
    "harmonic_mean": lambda q1, k1, q2, k2: 2 / ((k1 / q1) ** 2 + (k2 / q2) ** 2),
}


@dataclass
class SectionState:
    """一個斷面的計算結果。"""

    name: str
    discharge: float
    water_level: float
    energy_level: float
    critical_level: float | None
    energy_slope: float
    velocity: float  # 主河槽平均流速
    flow_area: float
    top_width: float
    max_depth: float
    froude: float  # 主河槽
    froude_section: float  # 全斷面
    alpha: float
    zone_discharge: tuple  # 左灘地、主河槽、右灘地
    above_left_bank: float
    above_right_bank: float
    regime: str  # subcritical、supercritical、critical
    friction_loss: float | None  # 到下游斷面；最下游斷面與水躍處為 None
    expansion_loss: float | None
    notes: list = field(default_factory=list)


class _Point:
    """某斷面在某水位下的狀態，只留求解需要的量。"""

    __slots__ = ("z", "a", "k", "hv", "eg", "ks", "critical")

    def __init__(self, z, props, q, critical=False):
        a, k, aoa2, k0, k1, k2 = props
        self.z, self.a, self.k = z, a, k
        self.hv = aoa2 * q * q / (2 * G)
        self.eg = z + self.hv
        self.ks = (k0, k1, k2)
        self.critical = critical  # 能量方程式無解而改用臨界水位


def solve(
    sections,
    discharge,
    downstream,
    upstream=None,
    regime="mixed",
    friction="average_conveyance",
    critical_levels=True,
):
    """計算一個固定流量的水面線。

    sections    由上游到下游的 CrossSection
    discharge   單一流量，或每個斷面一個流量
    downstream  下游邊界；regime 為 supercritical 時可為 None
    upstream    急流的上游邊界，預設為臨界水深；只用於 supercritical 與 mixed
    regime      subcritical、supercritical 或 mixed
    critical_levels  是否替每個斷面計算臨界水位。False 時只在判斷流況需要時計算，較快
    """
    if len(sections) < 2:
        raise ValueError("至少需要兩個斷面")
    qs = (
        [float(discharge)] * len(sections)
        if isinstance(discharge, (int, float))
        else [float(v) for v in discharge]
    )
    if len(qs) != len(sections):
        raise ValueError("流量的數量必須和斷面相同")
    if not all(math.isfinite(q) and q > 0 for q in qs):
        raise ValueError("流量必須大於 0")
    if regime not in ("subcritical", "supercritical", "mixed"):
        raise ValueError(f"不認得的流況：{regime}")
    return _Run(sections, qs, FRICTION[friction]).solve(
        downstream, upstream or Critical(), regime, critical_levels
    )


class _Run:
    def __init__(self, sections, qs, friction):
        self.sections, self.qs, self.friction = sections, qs, friction
        self.default_friction = friction is FRICTION["average_conveyance"]
        self.zc = [None] * len(sections)

    # ---- 單一斷面 ------------------------------------------------------

    def point(self, i, z, critical=False):
        return _Point(z, self.sections[i].flow_properties(z), self.qs[i], critical)

    def critical(self, i):
        if self.zc[i] is None:
            self.zc[i] = critical_level(self.sections[i], self.qs[i])
        return self.zc[i]

    def critical_point(self, i):
        return self.point(i, self.critical(i), critical=True)

    def boundary(self, i, bc, supercritical):
        """邊界斷面的狀態。邊界水位落在另一種流況時改用臨界水位。"""
        if isinstance(bc, Critical):
            return self.critical_point(i)
        z = (
            bc.level
            if isinstance(bc, Known)
            else normal_level(self.sections[i], self.qs[i], bc.slope)
        )
        zc = self.critical(i)
        if z <= self.sections[i].bottom or (z > zc if supercritical else z < zc):
            return self.critical_point(i)
        return self.point(i, z)

    # ---- 兩斷面之間 ----------------------------------------------------

    def losses(self, i, up, down):
        """斷面 i（上游）到 i+1（下游）的 (摩擦損失, 束縮或擴張損失)。"""
        s, q1, q2 = self.sections[i], self.qs[i], self.qs[i + 1]
        if self.default_friction:
            sf = ((q1 + q2) / (up.k + down.k)) ** 2
        else:
            sf = self.friction(q1, up.k, q2, down.k)
        l0, l1, l2 = s.lengths
        if l0 == l1 == l2:
            length = l1
        else:
            r1, r2 = q1 / up.k, q2 / down.k
            f0 = up.ks[0] * r1 + down.ks[0] * r2
            f1 = up.ks[1] * r1 + down.ks[1] * r2
            f2 = up.ks[2] * r1 + down.ks[2] * r2
            length = (l0 * f0 + l1 * f1 + l2 * f2) / (f0 + f1 + f2)
        dh = down.hv - up.hv
        return length * sf, s.contraction * dh if dh > 0 else -s.expansion * dh

    def step_up(self, i, down):
        """由下游狀態推算斷面 i 的緩流水位。"""
        s = self.sections[i]

        def error(z):
            p = self.point(i, z)
            if p.k <= 0:
                return p, math.inf
            hf, he = self.losses(i, p, down)
            return p, p.eg - down.eg - hf - he

        # 先用割線法，從下游水深投影起算；多數斷面 4 到 5 次就收斂
        z = s.bottom + max(down.z - self.sections[i + 1].bottom, 1e-3)
        p, e = error(z)
        z0 = e0 = None
        for _ in range(12):
            if abs(e) <= TOLERANCE:
                if self.max_froude(i, p) <= FROUDE_CHECK or p.z >= self.critical(i):
                    return p
                break
            if not math.isfinite(e):
                break
            step = -0.7 * e if z0 is None or e == e0 else -e * (z - z0) / (e - e0)
            limit = 0.5 * (z - s.bottom)
            z0, e0 = z, e
            z += max(-limit, min(limit, step))
            p, e = error(z)

        # 割線法不成功，或結果可能不是緩流：從臨界水位往上找
        lo = self.critical(i)
        p, e = error(lo)
        if e >= -TOLERANCE:
            p.critical = e > TOLERANCE
            return p
        return self._bracket(error, lo, e, max(0.1, 0.5 * (lo - s.bottom)))

    def step_down(self, i, up):
        """由上游狀態推算斷面 i+1 的急流水位；沒有急流解時回傳 None。"""
        s = self.sections[i + 1]

        def error(z):
            p = self.point(i + 1, z)
            if p.k <= 0:
                return p, -math.inf
            hf, he = self.losses(i, up, p)
            return p, up.eg - p.eg - hf - he

        hi = self.critical(i + 1)
        p, e = error(hi)
        if e < -TOLERANCE:
            return None
        if e <= TOLERANCE:
            return p
        depth = hi - s.bottom
        lo = hi
        for _ in range(60):
            depth *= 0.7
            lo = s.bottom + depth
            if error(lo)[1] < 0:
                break
        return _root(error, lo, hi)

    def _bracket(self, error, lo, e_lo, step):
        for _ in range(60):
            hi = lo + step
            if error(hi)[1] > 0:
                return _root(error, lo, hi)
            lo, step = hi, step * 1.6
        raise ArithmeticError("找不到符合能量方程式的水位")

    def max_froude(self, i, p):
        s, q = self.sections[i], self.qs[i]
        zones = s.zone_properties(p.z)
        width = sum(o[1] for o in zones)
        if width <= 0:
            return math.inf
        whole = q / p.a / math.sqrt(G * p.a / width)
        a, t = zones[1][0], zones[1][1]
        channel = q * p.ks[1] / p.k / a / math.sqrt(G * a / t) if a > 0 and t > 0 else 0.0
        return max(whole, channel)

    # ---- 整段河道 ------------------------------------------------------

    def subcritical(self, bc):
        n = len(self.sections)
        out = [None] * n
        out[-1] = self.boundary(n - 1, bc, supercritical=False)
        for i in range(n - 2, -1, -1):
            out[i] = self.step_up(i, out[i + 1])
        return out

    def supercritical(self, bc):
        out = [self.boundary(0, bc, supercritical=True)]
        for i in range(len(self.sections) - 1):
            out.append(self.step_down(i, out[-1]) or self.critical_point(i + 1))
        return out

    def mixed(self, down_bc, up_bc):
        """先算緩流，再從急流可能開始的位置往下游算急流，由比力較大者控制。"""
        n = len(self.sections)
        sub = self.subcritical(down_bc)
        out = list(sub)
        regimes = ["sub"] * n

        def force(i, p):
            return self.sections[i].specific_force(p.z, self.qs[i], G)

        start = self.boundary(0, up_bc, supercritical=True)
        if not sub[0].critical and (start.critical or force(0, start) <= force(0, sub[0])):
            start = None
        i = 0
        while True:
            if start is None:
                i = next((j for j in range(i, n) if sub[j].critical), None)
                if i is None:
                    return out, regimes
                start = sub[i]
            out[i], regimes[i] = start, "sup"
            while i < n - 1:
                p = self.step_down(i, out[i])
                i += 1
                if p is None:
                    break
                if not sub[i].critical and force(i, p) <= force(i, sub[i]):
                    break  # 水躍發生在上一個斷面與這個斷面之間
                out[i], regimes[i] = p, "sup"
            else:
                return out, regimes
            start = None

    def solve(self, downstream, upstream, regime, critical_levels):
        n = len(self.sections)
        if regime == "subcritical":
            points, regimes = self.subcritical(downstream), ["sub"] * n
        elif regime == "supercritical":
            points, regimes = self.supercritical(upstream), ["sup"] * n
        else:
            points, regimes = self.mixed(downstream, upstream)
        if critical_levels:
            for i in range(n):
                self.critical(i)
        states = [self.report(i, p) for i, p in enumerate(points)]
        for i in range(n - 1):
            self.connect(i, points, regimes, states)
        return states

    # ---- 整理結果 ------------------------------------------------------

    def report(self, i, p):
        s, q, z = self.sections[i], self.qs[i], p.z
        zones = s.zone_properties(z)
        q_zone = tuple(q * k / p.k for k in p.ks)
        width = sum(o[1] for o in zones)
        a, t = zones[1][0], zones[1][1]
        velocity = q_zone[1] / a if a > 0 else 0.0
        zc = self.zc[i]
        if zc is not None and abs(z - zc) < 1e-4:
            regime = "critical"
        elif zc is not None and z < zc:
            regime = "supercritical"
        else:
            regime = "subcritical"
        notes = ["critical_default"] if p.critical else []
        if z > s.end_elevation:
            notes.append("extended_vertically")
        return SectionState(
            name=s.name,
            discharge=q,
            water_level=z,
            energy_level=p.eg,
            critical_level=zc,
            energy_slope=(q / p.k) ** 2,
            velocity=velocity,
            flow_area=p.a,
            top_width=s.total_area_width(z)[1],
            max_depth=z - s.bottom,
            froude=velocity / math.sqrt(G * a / t) if a > 0 and t > 0 else 0.0,
            froude_section=q / p.a / math.sqrt(G * p.a / width),
            alpha=p.hv * 2 * G * (p.a / q) ** 2,
            zone_discharge=q_zone,
            above_left_bank=z - s.left_bank_elevation,
            above_right_bank=z - s.right_bank_elevation,
            regime=regime,
            friction_loss=None,
            expansion_loss=None,
            notes=notes,
        )

    def connect(self, i, points, regimes, states):
        """兩斷面之間的損失，以及和 HEC-RAS 相同門檻的提醒。"""
        up, down, state = points[i], points[i + 1], states[i]
        if regimes[i] == "sup" and regimes[i + 1] == "sub" and not down.critical:
            state.notes.append("hydraulic_jump")
        else:
            state.friction_loss, state.expansion_loss = self.losses(i, up, down)
        if abs(up.hv - down.hv) > 0.15:
            state.notes.append("velocity_head_change")
        if up.eg - down.eg > 0.3:
            state.notes.append("energy_loss")
        if not 0.7 <= up.k / down.k <= 1.4:
            state.notes.append("conveyance_ratio")


def _root(error, lo, hi):
    """在 error(lo) < 0 < error(hi) 之間求根（Illinois 法，必要時二分）。"""
    p_lo, e_lo = error(lo)
    p_hi, e_hi = error(hi)
    side = 0
    for n in range(100):
        if n % 3 == 2 or not math.isfinite(e_lo):
            z = 0.5 * (lo + hi)
        else:
            z = (lo * e_hi - hi * e_lo) / (e_hi - e_lo)
        p, e = error(z)
        if abs(e) <= TOLERANCE:
            return p
        if e > 0:
            hi, e_hi, p_hi = z, e, p
            if side > 0:
                e_lo *= 0.5
            side = 1
        else:
            lo, e_lo, p_lo = z, e, p
            if side < 0:
                e_hi *= 0.5
            side = -1
        if hi - lo < 1e-9:
            break
    # 堤防溢頂或無效流區啟用時，斷面性質會跳動，能量方程式可能沒有精確解
    return p_lo if abs(error(lo)[1]) < abs(error(hi)[1]) else p_hi


def critical_level(section: CrossSection, q: float) -> float:
    """比能最小的水位。複式斷面可能有好幾個極小值，取能量最低者。"""
    props, c = section.flow_properties, q * q / (2 * G)

    def energy(z):
        return z + props(z)[2] * c

    # 最小能量不會高於任何一點的能量，因此能量線以上不必找
    depth = 0.1
    top = energy(section.bottom + depth)
    for _ in range(60):
        depth *= 2
        e = energy(section.bottom + depth)
        if e >= top:
            break
        top = e
    top = min(top, e)
    span = top - section.bottom
    # 均勻取樣，再加上地形轉折處，避免漏掉灘地造成的極小值
    zs = {section.bottom + span * j / 24 for j in range(1, 25)}
    zs.update(section.breakpoints(section.bottom, top, 60))
    zs = sorted(zs)
    count = len(zs)
    es = [energy(z) for z in zs]
    best = min(range(count), key=es.__getitem__)
    margin = 0.05 * span
    result = None
    for j in range(count):
        left = es[j - 1] if j else math.inf
        right = es[j + 1] if j + 1 < count else math.inf
        if es[j] <= left and es[j] <= right and es[j] <= es[best] + margin:
            lo = zs[j - 1] if j else section.bottom
            hi = zs[j + 1] if j + 1 < count else zs[j]
            found = _minimum(energy, lo, zs[j], hi, es[j])
            if result is None or found[1] < result[1] - 1e-9:
                result = found
    return result[0]


def _minimum(f, lo, x, hi, fx):
    """Brent 法求 (lo, hi) 內的極小值。"""
    golden = 0.3819660112501051
    w = v = x
    fw = fv = fx
    d = e = 0.0
    for _ in range(80):
        m = 0.5 * (lo + hi)
        tol = 1e-6
        if abs(x - m) <= 2 * tol - 0.5 * (hi - lo):
            break
        use_golden = True
        if abs(e) > tol:
            r = (x - w) * (fx - fv)
            q = (x - v) * (fx - fw)
            p = (x - v) * q - (x - w) * r
            q = 2 * (q - r)
            if q > 0:
                p = -p
            q = abs(q)
            if abs(p) < abs(0.5 * q * e) and q * (lo - x) < p < q * (hi - x):
                e, d = d, p / q
                use_golden = False
        if use_golden:
            e = (hi if x < m else lo) - x
            d = golden * e
        u = x + (d if abs(d) >= tol else math.copysign(tol, d))
        fu = f(u)
        if fu <= fx:
            if u < x:
                hi = x
            else:
                lo = x
            v, fv, w, fw, x, fx = w, fw, x, fx, u, fu
        else:
            if u < x:
                lo = u
            else:
                hi = u
            if fu <= fw or w == x:
                v, fv, w, fw = w, fw, u, fu
            elif fu <= fv or v == x or v == w:
                v, fv = u, fu
    return x, fx


def normal_level(section: CrossSection, q: float, slope: float) -> float:
    """正常水深：Q = K √S。"""
    if not slope > 0:
        raise ValueError("計算正常水深的坡度必須大於 0")
    target = q / math.sqrt(slope)
    props, b = section.flow_properties, section.bottom
    lo, hi = b, b + 0.1
    for _ in range(80):
        if props(hi)[1] >= target:
            break
        lo, hi = hi, b + 2 * (hi - b)
    for _ in range(200):
        mid = 0.5 * (lo + hi)
        if hi - lo < 1e-9 or mid in (lo, hi):
            break
        if props(mid)[1] < target:
            lo = mid
        else:
            hi = mid
    return hi
