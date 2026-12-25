"""河道斷面的幾何與水力性質。

斷面由折線組成，所以任兩個相鄰的地面高程之間，面積是水位的二次式，水面寬與濕周是一次式。
建構時先算好每一段的係數，之後查任何水位都是精確值，不必逐點重算，也不是內插近似。

單位一律為公制（公尺、秒）。座標從左岸往右岸，面向下游。
"""

from __future__ import annotations

import math
from bisect import bisect_right
from dataclasses import dataclass

LOB, CH, ROB = 0, 1, 2  # 左灘地、主河槽、右灘地

_FLAT = 1e-9  # 兩點高差小於此值視為水平


@dataclass(frozen=True)
class Ineffective:
    """無效流區：水位超過 elevation 之前，left 到 right 之間只蓄水、不輸水。"""

    left: float
    right: float
    elevation: float


@dataclass(frozen=True)
class Levee:
    """堤防：水位超過 elevation 之前，堤防外側不進水。"""

    station: float
    elevation: float


class CrossSection:
    """一個斷面，以及到下一個（下游）斷面的距離。

    points           [(橫距, 高程), ...]，橫距由左到右不得遞減
    left_bank/right_bank  主河槽左右岸的橫距
    n                (左灘地, 主河槽, 右灘地) 的曼寧係數，或 [(起始橫距, n), ...]
    lengths          到下游斷面的 (左灘地, 主河槽, 右灘地) 距離；最下游斷面不使用
    contraction/expansion 束縮與擴張損失係數，用於本斷面到下游斷面之間
    """

    def __init__(
        self,
        name,
        points,
        left_bank,
        right_bank,
        n,
        lengths=(0.0, 0.0, 0.0),
        contraction=0.1,
        expansion=0.3,
        ineffective=(),
        left_levee=None,
        right_levee=None,
    ):
        self.name = str(name)
        self.points = [(float(x), float(z)) for x, z in points]
        self.left_bank = float(left_bank)
        self.right_bank = float(right_bank)
        self.lengths = (
            (float(lengths),) * 3
            if isinstance(lengths, (int, float))
            else tuple(map(float, lengths))
        )
        self.contraction = float(contraction)
        self.expansion = float(expansion)
        self.ineffective = tuple(ineffective)
        self.left_levee = left_levee
        self.right_levee = right_levee
        self._validate(n)
        if isinstance(n[0], (int, float)):
            x0 = self.points[0][0]
            n = [(x0, n[LOB]), (self.left_bank, n[CH]), (self.right_bank, n[ROB])]
        self.n = [(float(x), float(v)) for x, v in n]
        self.left_bank_elevation = self._ground(self.left_bank)
        self.right_bank_elevation = self._ground(self.right_bank)
        # 水位高於任一端點時，HEC-RAS 會把斷面兩端垂直往上延伸
        self.end_elevation = min(self.points[0][1], self.points[-1][1])
        self._build()

    # ---- 建構 ----------------------------------------------------------

    def _validate(self, n):
        def fail(why):
            raise ValueError(f"斷面 {self.name}：{why}")

        p = self.points
        if len(p) < 3:
            fail("至少需要 3 個地面點")
        if not all(math.isfinite(v) for q in p for v in q):
            fail("地面點含有無效的數字")
        if any(b[0] < a[0] for a, b in zip(p, p[1:], strict=False)):
            fail("地面點的橫距必須由左到右遞增")
        if not p[0][0] <= self.left_bank < self.right_bank <= p[-1][0]:
            fail("左右岸位置必須在斷面範圍內，且左岸在右岸的左邊")
        if max(z for _, z in p) - min(z for _, z in p) < _FLAT:
            fail("所有地面點一樣高，水沒有地方可以流")
        if isinstance(n[0], (int, float)):
            if len(n) != 3:
                fail("曼寧係數需要左灘地、主河槽、右灘地三個值")
            values = n
        else:
            if n[0][0] > p[0][0]:
                fail("第一個曼寧係數必須從斷面最左端開始")
            if any(b[0] <= a[0] for a, b in zip(n, n[1:], strict=False)):
                fail("曼寧係數的起始橫距必須遞增")
            values = [v for _, v in n]
        if not all(math.isfinite(v) and v > 0 for v in values):
            fail("曼寧係數必須大於 0")
        if not all(math.isfinite(v) and v >= 0 for v in self.lengths):
            fail("到下游斷面的距離不得為負")
        if not (0 <= self.contraction < 1 and 0 <= self.expansion < 1):
            fail("束縮與擴張係數必須介於 0 和 1 之間")
        if (
            self.left_levee
            and self.right_levee
            and self.left_levee.station >= self.right_levee.station
        ):
            fail("左堤防必須在右堤防的左邊")

    def _ground(self, x):
        """橫距 x 的地面高程；x 位於垂直壁時取壁頂。"""
        at = [z for s, z in self.points if s == x]
        if at:
            return max(at)
        for (x1, z1), (x2, z2) in zip(self.points, self.points[1:], strict=False):
            if x1 < x < x2:
                return z1 + (z2 - z1) * (x - x1) / (x2 - x1)
        raise ValueError(f"斷面 {self.name}：橫距 {x} 超出斷面範圍")

    def _split_points(self):
        """在岸、糙度、無效流區與堤防的位置把地面線切開。"""
        cuts = {self.left_bank, self.right_bank}
        cuts.update(x for x, _ in self.n)
        for a in self.ineffective:
            cuts.update((a.left, a.right))
        cuts.update(v.station for v in (self.left_levee, self.right_levee) if v)
        have = {x for x, _ in self.points}
        lo, hi = self.points[0][0], self.points[-1][0]
        extra = [(x, self._ground(x)) for x in cuts if lo < x < hi and x not in have]
        return sorted(self.points + extra, key=lambda p: p[0]) if extra else self.points

    def _n_at(self, x):
        i = bisect_right(self.n, x, key=lambda r: r[0]) - 1
        return self.n[max(i, 0)][1]

    def _is_composite_channel(self):
        """主河槽內有多個 n，且任一 n 分區的坡度陡於 5H:1V 時，HEC-RAS 改用合成糙度。"""
        xs = (
            [self.left_bank]
            + [x for x, _ in self.n if self.left_bank < x < self.right_bank]
            + [self.right_bank]
        )
        if len(xs) < 3:
            return False
        return any(
            abs(self._ground(b) - self._ground(a)) * 5 > (b - a)
            for a, b in zip(xs, xs[1:], strict=False)
        )

    def _build(self):
        pts = self._split_points()
        composite = self._is_composite_channel()
        self.composite_channel = composite
        ll, rl = self.left_levee, self.right_levee

        # 高程 -> [(分區, 面積, 寬, 濕周權重, 寬變率, 濕周權重變率, 是否輸水, 力矩, 濕周, 濕周變率)]
        events = {}

        def event(e, *delta):
            events.setdefault(e, []).append(delta)

        subs = {}  # (灘地或河槽, n 分區) -> 分區編號
        zones = []

        def sub_of(zone, x):
            n = self._n_at(x)
            # 相鄰且 n 相同的部分併為同一分區；合成糙度時整個河槽為一區
            key = (zone, None) if composite and zone == CH else (zone, self._region(x, n))
            if key not in subs:
                subs[key] = len(zones)
                zones.append(zone)
            return subs[key], n**1.5

        bottom = math.inf
        for (x1, z1), (x2, z2) in zip(pts, pts[1:], strict=False):
            xm = 0.5 * (x1 + x2)
            if xm < self.left_bank:
                zone = LOB
            elif xm > self.right_bank:
                zone = ROB
            else:
                zone = CH  # 岸上的垂直壁也屬於主河槽
            if x1 == x2 and x1 == self.right_bank:
                xm = math.nextafter(xm, -math.inf)
            sub, w = sub_of(zone, xm)
            lo, hi = min(z1, z2), max(z1, z2)
            dx, dz = x2 - x1, hi - lo
            length = math.hypot(dx, dz)

            storage_from = lo
            if ll and xm < ll.station:
                storage_from = max(storage_from, ll.elevation)
            if rl and xm > rl.station:
                storage_from = max(storage_from, rl.elevation)
            flow_from = storage_from
            for a in self.ineffective:
                if a.left <= xm <= a.right:
                    flow_from = max(flow_from, a.elevation)
            bottom = min(bottom, storage_from)

            for active, start in ((True, flow_from), (False, storage_from)):
                s = _segment_state(start, lo, hi, dx, length)
                area, width, wet, moment = s
                dwidth = dwet = 0.0
                if start < hi and dz >= _FLAT:
                    dwidth, dwet = dx / dz, length / dz
                    event(hi, sub, 0, 0, 0, -dwidth, -dwet * w, active, 0, 0, -dwet)
                event(start, sub, area, width, wet * w, dwidth, dwet * w, active, moment, wet, dwet)

        # 斷面兩端的垂直延伸壁與堤防壁：只增加濕周
        def wall(x, base, top, inside):
            sub, w = sub_of(
                LOB if inside < self.left_bank else ROB if inside > self.right_bank else CH, inside
            )
            event(base, sub, 0, 0, 0, 0, w, True, 0, 0, 1.0)
            if top is not None:
                event(top, sub, 0, 0, -(top - base) * w, 0, -w, True, 0, -(top - base), -1.0)

        (xl, zl), (xr, zr) = self.points[0], self.points[-1]
        wall(xl, max(zl, ll.elevation) if ll else zl, None, math.nextafter(xl, math.inf))
        wall(xr, max(zr, rl.elevation) if rl else zr, None, math.nextafter(xr, -math.inf))
        if ll and ll.elevation > (g := self._ground(ll.station)):
            wall(ll.station, g, ll.elevation, math.nextafter(ll.station, math.inf))
        if rl and rl.elevation > (g := self._ground(rl.station)):
            wall(rl.station, g, rl.elevation, math.nextafter(rl.station, -math.inf))

        # 由低往高掃描，記下每一段起點的值與變率
        count = len(zones)
        flow = [[0.0] * 7 for _ in range(count)]  # A, T, W, dT, dW, P, dP
        tot = [0.0] * 4  # M, A, T, dT（含無效流區）
        self._z, self._flow, self._full = [], [], []
        prev = None
        for e in sorted(events):
            if prev is not None:
                d = e - prev
                for f in flow:
                    f[0] += d * (f[1] + 0.5 * d * f[3])
                    f[1] += d * f[3]
                    f[2] += d * f[4]
                    f[5] += d * f[6]
                m, a, t, dt = tot
                tot = [
                    m + d * (a + d * (0.5 * t + d * dt / 6)),
                    a + d * (t + 0.5 * d * dt),
                    t + d * dt,
                    dt,
                ]
            for sub, a, t, w, dt, dw, active, m, p, dp in events[e]:
                if active:
                    f = flow[sub]
                    f[0] += a
                    f[1] += t
                    f[2] += w
                    f[3] += dt
                    f[4] += dw
                    f[5] += p
                    f[6] += dp
                else:
                    tot[0] += m
                    tot[1] += a
                    tot[2] += t
                    tot[3] += dt
            self._z.append(e)
            live = [(zones[i], f) for i, f in enumerate(flow) if f[1] > _FLAT or f[3] > _FLAT]
            self._flow.append(tuple((z, f[0], f[1], 0.5 * f[3], f[2], f[4]) for z, f in live))
            self._full.append((tuple(tot), tuple((z, f[1], f[3], f[5], f[6]) for z, f in live)))
            prev = e
        self.bottom = bottom

    def _region(self, x, n):
        """x 所在、n 值相同的連續範圍編號。"""
        i = max(bisect_right(self.n, x, key=lambda r: r[0]) - 1, 0)
        while i > 0 and self.n[i - 1][1] == n:
            i -= 1
        return i

    # ---- 查詢 ----------------------------------------------------------

    def flow_properties(self, z):
        """回傳 (A, K, α/A², K左, K槽, K右)。求解時每次試算只呼叫這個函式，因此刻意寫得精簡。"""
        i = bisect_right(self._z, z) - 1
        if i < 0:
            return 0.0, 0.0, math.inf, 0.0, 0.0, 0.0
        d = z - self._z[i]
        rows = self._flow[i]
        if len(rows) == 1:
            zone, a, t, ht, w, dw = rows[0]
            a += d * (t + d * ht)
            if a <= 0.0:
                return 0.0, 0.0, math.inf, 0.0, 0.0, 0.0
            k = a * (a / (w + d * dw)) ** (2 / 3)
            ks = [0.0, 0.0, 0.0]
            ks[zone] = k
            return a, k, 1.0 / (a * a), ks[0], ks[1], ks[2]
        areas = [0.0, 0.0, 0.0]
        ks = [0.0, 0.0, 0.0]
        for zone, a, t, ht, w, dw in rows:
            a += d * (t + d * ht)
            if a > 0.0:
                areas[zone] += a
                ks[zone] += a * (a / (w + d * dw)) ** (2 / 3)
        a0, a1, a2 = areas
        k0, k1, k2 = ks
        k = k0 + k1 + k2
        if k <= 0.0:
            return 0.0, 0.0, math.inf, 0.0, 0.0, 0.0
        s = 0.0
        if a0 > 0.0:
            s += k0 * k0 * k0 / (a0 * a0)
        if a1 > 0.0:
            s += k1 * k1 * k1 / (a1 * a1)
        if a2 > 0.0:
            s += k2 * k2 * k2 / (a2 * a2)
        return a0 + a1 + a2, k, s / (k * k * k), k0, k1, k2

    def breakpoints(self, lo, hi, limit):
        """lo 與 hi 之間的地形轉折高程，最多約 limit 個。"""
        zs = self._z[bisect_right(self._z, lo) : bisect_right(self._z, hi)]
        return zs[:: len(zs) // limit + 1]

    def zone_properties(self, z):
        """各區（左灘地、主河槽、右灘地）的輸水面積、水面寬、濕周、輸水容量。"""
        out = [[0.0, 0.0, 0.0, 0.0] for _ in range(3)]
        i = bisect_right(self._z, z) - 1
        if i < 0:
            return out
        d = z - self._z[i]
        for (zone, a, t, ht, w, dw), (_, t0, dt, p, dp) in zip(
            self._flow[i], self._full[i][1], strict=True
        ):
            a += d * (t + d * ht)
            o = out[zone]
            o[0] += a
            o[1] += t0 + d * dt
            o[2] += p + d * dp
            if a > 0:
                o[3] += a * (a / (w + d * dw)) ** (2 / 3)
        return out

    def total_area_width(self, z):
        """含無效流區的總面積與水面寬。"""
        i = bisect_right(self._z, z) - 1
        if i < 0:
            return 0.0, 0.0
        d = z - self._z[i]
        _, a, t, dt = self._full[i][0]
        return a + d * (t + 0.5 * d * dt), t + d * dt

    def specific_force(self, z, q, g):
        """比力 βQ²/(gA) + 總面積 × 形心深度，用來判斷水躍發生在哪裡。"""
        i = bisect_right(self._z, z) - 1
        d = z - self._z[i]
        m, a, t, dt = self._full[i][0]
        moment = m + d * (a + d * (0.5 * t + d * dt / 6))
        zones = self.zone_properties(z)
        k = sum(o[3] for o in zones)
        return q * q / g * sum((o[3] / k) ** 2 / o[0] for o in zones if o[0] > 0) + moment


def _segment_state(z, lo, hi, dx, length):
    """一段地面線在水位 z 時的 (面積, 水面寬, 濕周, 面積對水面的力矩)。"""
    h = hi - lo
    if h < _FLAT:
        d = z - lo
        return dx * d, dx, length, 0.5 * dx * d * d
    if z >= hi:
        d = z - hi
        return dx * (d + 0.5 * h), dx, length, dx * (0.5 * d * d + 0.5 * h * d + h * h / 6)
    d = max(z - lo, 0.0)
    return 0.5 * dx * d * d / h, dx * d / h, length * d / h, dx * d**3 / (6 * h)
