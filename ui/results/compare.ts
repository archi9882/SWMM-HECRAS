import type { Project, RainSeries, UniformRain } from "../../contracts/generated/contracts";
import { duration, flow, length, num, volume } from "./format";
import { bankSpots, bedWidth, floodedSections, sectionsOf } from "./river";
import type { RiverRun, UrbanRun } from "./types";
import { floodedNodes, nodesOf, pondView, shapeText, tightestNode } from "./urban";

export interface CompareRow {
  label: string;
  before: string;
  after: string;
  /** 對使用者是變好還是變差。改了什麼的那幾列沒有好壞。 */
  change: "better" | "worse" | "same" | null;
}

function row(label: string, a: number, b: number, text: (v: number) => string, lowerIsBetter = true): CompareRow {
  const [before, after] = [text(a), text(b)];
  if (before === after) return { label, before, after, change: "same" };
  return { label, before, after, change: b < a === lowerIsBetter ? "better" : "worse" };
}

/** 兩次輸入差在哪裡。相同的修改合併成一列。 */
export function inputChanges(before: Project, after: Project): CompareRow[] {
  const [a, b] = [before.model, after.model];
  const found: CompareRow[] = [];
  const add = (label: string, was: string, now: string) => {
    if (was !== now) found.push({ label, before: was, after: now, change: null });
  };
  /** 每個物件的同一個欄位；改法都一樣就只列一次。 */
  const each = <T extends { id: string; name: string }>(
    was: T[],
    now: T[],
    field: string,
    unit: string,
    text: (item: T) => string,
  ) => {
    const old = new Map(was.map((item) => [item.id, item]));
    const changed = now.flatMap((item) => {
      const prior = old.get(item.id);
      return prior && text(prior) !== text(item) ? [{ item, was: text(prior), now: text(item) }] : [];
    });
    const groups = new Map<string, typeof changed>();
    for (const c of changed) {
      const key = `${c.was}→${c.now}`;
      groups.set(key, [...(groups.get(key) ?? []), c]);
    }
    for (const [first, ...rest] of groups.values()) {
      const who = rest.length === 0 ? first.item.name : `${rest.length + 1} ${unit}`;
      add(`${who}的${field}`, first.was, first.now);
    }
  };

  if (a.type === "urban" && b.type === "urban") {
    add("雨", rainText(a.rain), rainText(b.rain));
    each(a.conduits, b.conduits, "尺寸", "條水管", (c) => shapeText(c.shape));
    each(a.catchments, b.catchments, "水泥地面", "塊地", (c) => `${num(c.impervious_pct, 0)}%`);
    each(a.ponds, b.ponds, "底面積", "座池子", (p) => `${num(p.area_m2, 0)} 平方公尺`);
    each(a.ponds, b.ponds, "深度", "座池子", (p) => `${num(p.depth_m)} 公尺`);
    each(a.orifices, b.orifices, "尺寸", "個放流孔", (o) => shapeText(o.shape));
  }
  if (a.type === "river" && b.type === "river") {
    each(a.flow.profiles, b.flow.profiles, "水量", "種水量", (p) => flow(p.discharge_cms));
    const [was, now] = [a.reaches[0].sections, b.reaches[0].sections];
    each(was, now, "河底寬度", "個斷面", (s) => `${num(bedWidth(s), 1)} 公尺`);
    each(was, now, "河底高程", "個斷面", (s) => `${num(Math.min(...s.points.map((p) => p.z_m)))} 公尺`);
    each(was, now, "粗糙度（曼寧 n）", "個斷面", (s) => num(s.roughness.channel, 3));
  }
  if (found.length === 0 && JSON.stringify(a) !== JSON.stringify(b)) {
    found.push({ label: "模型", before: "原本", after: "改過", change: null });
  }
  return found;
}

function rainText(rain: UniformRain | RainSeries): string {
  const total =
    rain.type === "uniform" ? rain.total_mm : rain.depths_mm.reduce((sum, d) => sum + d, 0);
  return `${rain.label}（共 ${num(total, 0)} 毫米）`;
}

export function compareDrainage(a: UrbanRun, b: UrbanRun): CompareRow[] {
  const total = (run: UrbanRun) =>
    floodedNodes(run).reduce((sum, n) => sum + n.result.flood_volume_m3, 0);
  const water = (v: number) => (v === 0 ? "沒有" : volume(v));
  const rows = [
    row("冒出的水", total(a), total(b), water),
    row("冒水的地方", floodedNodes(a).length, floodedNodes(b).length, (n) => (n ? `${n} 個` : "沒有")),
  ];
  // 兩次最危險的地方可能不同，固定看第一次的那一個
  const spot = tightestNode(a)?.node;
  const same = spot && nodesOf(b).find((n) => n.id === spot.id);
  if (spot?.depth_m != null && same?.depth_m != null) {
    const room = (n: typeof spot) => Math.max(0, n.depth_m! - n.result.max_depth_m);
    const edge = spot.kind === "pond" ? "池頂" : "地面";
    rows.push(
      row(`${spot.name}離${edge}`, room(spot), room(same), (v) => (v < 0.005 ? `到${edge}` : length(v)), false),
    );
  }
  const full = (run: UrbanRun) => Math.max(0, ...run.data.conduits.map((c) => c.full_duration_s));
  rows.push(row("滿管最久", full(a), full(b), (s) => (s ? duration(s) : "沒有滿管")));
  return rows;
}

export function comparePond(
  a: { run: UrbanRun; before: UrbanRun | null },
  b: { run: UrbanRun; before: UrbanRun | null },
): CompareRow[] {
  const [x, y] = [pondView(a.run, a.before), pondView(b.run, b.before)];
  if (!x || !y) return compareDrainage(a.run, b.run);
  return [
    row("池子容量", x.capacity_m3, y.capacity_m3, volume),
    row("溢出的水", x.overflow_m3, y.overflow_m3, (v) => (v ? volume(v) : "沒有")),
    row("流出去的最大流量", x.peak_out, y.peak_out, flow),
  ];
}

export function compareRiver(a: RiverRun, b: RiverRun, profileId: string): CompareRow[] {
  const [x, y] = [sectionsOf(a, profileId), sectionsOf(b, profileId)];
  const [worst] = bankSpots(x);
  const same = y.find((s) => s.id === worst.view.id);
  const rows = [
    row("會淹的斷面", floodedSections(x).length, floodedSections(y).length, (n) => (n ? `${n} 個` : "沒有")),
  ];
  if (same) {
    const over = worst.side === "left" ? same.result.above_left_bank_m : same.result.above_right_bank_m;
    const text = (v: number) => (v > 0 ? `淹過 ${length(v)}` : `還有 ${length(v)}`);
    rows.push(
      row(`${same.name}的水位`, worst.view.result.water_level_m, same.result.water_level_m, (v) => `${num(v)} 公尺`),
      row(`${same.name}離岸頂`, worst.over_m, over, text),
    );
  }
  const speed = (list: typeof x) => Math.max(...list.map((s) => s.result.velocity_ms));
  rows.push({ ...row("最快流速", speed(x), speed(y), (v) => `每秒 ${num(v, 1)} 公尺`), change: null });
  return rows;
}
