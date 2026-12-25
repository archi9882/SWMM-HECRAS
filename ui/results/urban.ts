import type { Conduit, NodeResult } from "../../contracts/generated/contracts";
import { duration, flow, length, minute, names, num, volume } from "./format";
import type { Finding, UrbanRun } from "./types";

export interface NodeView {
  id: string;
  name: string;
  kind: "junction" | "pond" | "outfall";
  invert_m: number;
  /** 到地面或池頂的深度。出口沒有。 */
  depth_m: number | null;
  result: NodeResult;
}

export interface LinkView {
  id: string;
  name: string;
  kind: "conduit" | "orifice";
  from_id: string;
  to_id: string;
  height_m: number;
  /** 兩端管底的高程。 */
  from_m: number;
  to_m: number;
  length_m: number;
  flow_cms: number[];
}

export function shapeHeight(shape: Conduit["shape"]): number {
  return shape.type === "circle" ? shape.diameter_m : shape.height_m;
}

export function shapeText(shape: Conduit["shape"]): string {
  return shape.type === "circle"
    ? `${num(shape.diameter_m * 100, 0)} 公分`
    : `寬 ${num(shape.width_m * 100, 0)}、高 ${num(shape.height_m * 100, 0)} 公分`;
}

export function nodesOf(run: UrbanRun): NodeView[] {
  const results = new Map(run.data.nodes.map((n) => [n.id, n]));
  const { junctions, ponds, outfalls } = run.model;
  return [
    ...junctions.map((n) => ({ ...n, kind: "junction" as const })),
    ...ponds.map((n) => ({ ...n, kind: "pond" as const })),
    ...outfalls.map((n) => ({ ...n, kind: "outfall" as const, depth_m: null })),
  ].flatMap(({ id, name, kind, invert_m, depth_m }) => {
    const result = results.get(id);
    return result ? [{ id, name, kind, invert_m, depth_m, result }] : [];
  });
}

export function linksOf(run: UrbanRun): LinkView[] {
  const inverts = new Map(nodesOf(run).map((n) => [n.id, n.invert_m]));
  const flows = new Map(
    [...run.data.conduits, ...run.data.orifices].map((l) => [l.id, l.flow_cms] as const),
  );
  const at = (id: string) => inverts.get(id) ?? 0;
  return [
    ...run.model.conduits.map((c) => ({
      id: c.id,
      name: c.name,
      kind: "conduit" as const,
      from_id: c.from_id,
      to_id: c.to_id,
      height_m: shapeHeight(c.shape),
      from_m: at(c.from_id) + c.from_offset_m,
      to_m: at(c.to_id) + c.to_offset_m,
      length_m: c.length_m,
      flow_cms: flows.get(c.id) ?? [],
    })),
    ...run.model.orifices.map((o) => ({
      id: o.id,
      name: o.name,
      kind: "orifice" as const,
      from_id: o.from_id,
      to_id: o.to_id,
      height_m: shapeHeight(o.shape),
      from_m: at(o.from_id) + o.offset_m,
      to_m: at(o.from_id) + o.offset_m,
      length_m: 0,
      flow_cms: flows.get(o.id) ?? [],
    })),
  ];
}

export function floodedNodes(run: UrbanRun): NodeView[] {
  return nodesOf(run)
    .filter((n) => n.kind !== "outfall" && n.result.flood_start_s !== null)
    .sort((a, b) => b.result.flood_volume_m3 - a.result.flood_volume_m3);
}

/** 離地面（或池頂）最近的節點。 */
export function tightestNode(run: UrbanRun): { node: NodeView; room_m: number } | null {
  let best: { node: NodeView; room_m: number } | null = null;
  for (const node of nodesOf(run)) {
    if (node.depth_m === null) continue;
    const room_m = Math.max(0, node.depth_m - node.result.max_depth_m);
    if (!best || room_m < best.room_m) best = { node, room_m };
  }
  return best;
}

/** 從冒水的地方沿著滿管的水管往下游找，最早滿管的那一段就是瓶頸。 */
export function bottleneck(run: UrbanRun, nodeId: string): { conduit: Conduit; full_s: number } | null {
  const results = new Map(run.data.conduits.map((c) => [c.id, c]));
  let best: { conduit: Conduit; full_s: number } | null = null;
  const seen = new Set<string>();
  const waiting = [nodeId];
  while (waiting.length > 0) {
    const id = waiting.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const conduit of run.model.conduits) {
      if (conduit.from_id !== id) continue;
      const full_s = results.get(conduit.id)?.full_start_s ?? null;
      if (full_s === null) continue;
      if (!best || full_s < best.full_s) best = { conduit, full_s };
      waiting.push(conduit.to_id);
    }
  }
  return best;
}

/** 出口外的水位有沒有蓋過水管頂端。 */
function blockedOutfall(run: UrbanRun): string | null {
  for (const outfall of run.model.outfalls) {
    if (outfall.boundary.type !== "fixed") continue;
    for (const link of linksOf(run)) {
      if (link.to_id === outfall.id && outfall.boundary.level_m >= link.to_m + link.height_m) {
        return outfall.name;
      }
    }
  }
  return null;
}

export function drainageFinding(run: UrbanRun): Finding {
  const flooded = floodedNodes(run);
  if (flooded.length > 0) {
    const [worst] = flooded;
    const { flood_volume_m3, flood_start_s } = worst.result;
    const cause = bottleneck(run, worst.id);
    const blocked = blockedOutfall(run);
    const total = flooded.reduce((sum, n) => sum + n.result.flood_volume_m3, 0);
    const parts = [`前後共冒出${volume(flood_volume_m3)}的水。`];
    if (cause) {
      parts.push(
        `下游的${cause.conduit.name}在${minute(cause.full_s)}就滿了，水來不及送走，只好從這裡冒出來。`,
      );
    }
    if (blocked) parts.push(`「${blocked}」外面的水位比管頂還高，水也比較難排出去。`);
    if (flooded.length > 1) {
      parts.push(
        `${names(flooded.map((n) => n.name), "個地方")}都冒水，合計${volume(total)}。`,
      );
    }
    return {
      tone: "bad",
      headline: `${worst.name}在${minute(flood_start_s!)}開始${worst.kind === "pond" ? "溢出" : "冒水"}。`,
      detail: parts.join(""),
      focusId: worst.id,
    };
  }

  const tight = tightestNode(run);
  const full = run.data.conduits
    .filter((c) => c.full_start_s !== null)
    .sort((a, b) => b.full_duration_s - a.full_duration_s);
  const nameOf = new Map(run.model.conduits.map((c) => [c.id, c.name]));
  const parts: string[] = [];
  if (tight) {
    parts.push(
      `水位最高的是${tight.node.name}，最高時離${tight.node.kind === "pond" ? "池頂" : "地面"}還有 ${length(tight.room_m)}。`,
    );
  }
  if (full.length > 0) {
    parts.push(
      `${nameOf.get(full[0].id)}滿管了 ${duration(full[0].full_duration_s)}，雨再大一點，最可能先從它的上游冒水。`,
    );
  }
  const close = tight !== null && tight.room_m < 0.3;
  return {
    tone: close ? "warn" : "good",
    headline: close ? "這場雨沒有冒水，但水位很接近地面。" : "這場雨沒有人孔冒水。",
    detail: parts.join(""),
    focusId: tight?.node.id ?? null,
  };
}

// ---- 滯洪池 ----

function sumSeries(series: number[][], count: number): number[] {
  return Array.from({ length: count }, (_, i) => series.reduce((sum, s) => sum + (s[i] ?? 0), 0));
}

export function runoffSeries(run: UrbanRun): number[] {
  return sumSeries(run.data.catchments.map((c) => c.runoff_cms), run.data.times_s.length);
}

export interface PondView {
  id: string;
  name: string;
  depth_m: number;
  area_m2: number;
  capacity_m3: number;
  max_depth_m: number;
  /** 最多存了多少水。 */
  stored_m3: number;
  overflow_m3: number;
  /** 沒有池子時會直接流走的水，也就是地面逕流。 */
  inflow: number[];
  /** 離開池子的水，含溢出。 */
  outflow: number[];
  peak_in: number;
  peak_out: number;
  /** 開發前的尖峰流量，沒有開發前的模型就是 null。 */
  limit: number | null;
  before: number[] | null;
}

export function pondView(run: UrbanRun, before: UrbanRun | null): PondView | null {
  const pond = run.model.ponds[0];
  const node = run.data.nodes.find((n) => n.id === pond?.id);
  if (!pond || !node) return null;
  const count = run.data.times_s.length;
  const out = linksOf(run).filter((l) => l.from_id === pond.id);
  const outflow = sumSeries([...out.map((l) => l.flow_cms), node.flooding_cms], count);
  // 圖表只有每個輸出時刻的值，只有一個出口時改用引擎逐步記下的最大值
  const recorded = [...run.data.orifices, ...run.data.conduits].find((l) => l.id === out[0]?.id);
  const exact = out.length === 1 && node.flood_start_s === null ? (recorded?.max_flow_cms ?? 0) : 0;
  const inflow = runoffSeries(run);
  const beforeSeries = before ? runoffSeries(before) : null;
  return {
    id: pond.id,
    name: pond.name,
    depth_m: pond.depth_m,
    area_m2: pond.area_m2,
    capacity_m3: pond.area_m2 * pond.depth_m,
    max_depth_m: node.max_depth_m,
    stored_m3: Math.min(node.max_depth_m, pond.depth_m) * pond.area_m2,
    overflow_m3: node.flood_volume_m3,
    inflow,
    outflow,
    peak_in: Math.max(0, ...inflow),
    peak_out: Math.max(0, exact, ...outflow),
    limit: beforeSeries ? Math.max(0, ...beforeSeries) : null,
    before: beforeSeries,
  };
}

/** 放流超過開發前 1% 以上才算超過，避免把計算的零頭當成不合格。 */
export function exceedsLimit(pond: PondView): boolean {
  return pond.limit !== null && pond.peak_out > pond.limit * 1.01;
}

export function pondFinding(run: UrbanRun, before: UrbanRun | null): Finding {
  const pond = pondView(run, before);
  if (!pond) return drainageFinding(run);
  const start = run.data.nodes.find((n) => n.id === pond.id)!.flood_start_s;
  const size = `${volume(pond.capacity_m3)}（底面積 ${num(pond.area_m2, 0)} 平方公尺、深 ${num(pond.depth_m)} 公尺）`;
  const compare =
    pond.limit === null
      ? `池子把最大流量從${flow(pond.peak_in)}降到${flow(pond.peak_out)}。`
      : `開發後的最大流量是${flow(pond.peak_in)}，經過池子降到${flow(pond.peak_out)}；開發前是${flow(pond.limit)}。`;

  if (start !== null) {
    return {
      tone: "bad",
      headline: `池子太小，在${minute(start)}開始溢出。`,
      detail: `前後共溢出${volume(pond.overflow_m3)}的水。目前的容量是${size}。`,
      focusId: pond.id,
    };
  }
  if (exceedsLimit(pond)) {
    return {
      tone: "bad",
      headline: "池子沒有溢出，但水放得太快，超過開發前。",
      detail: `${compare}放流孔要縮小，池子也要跟著加大。`,
      focusId: pond.id,
    };
  }
  const tight = pond.max_depth_m >= pond.depth_m * 0.95;
  const goal = pond.limit === null ? "這場雨不會溢出" : "流出去的最大流量就不會超過開發前";
  return {
    tone: "good",
    headline: tight
      ? `滯洪池要挖${volume(pond.capacity_m3)}，${goal}。`
      : `這座${volume(pond.capacity_m3)}的池子夠大，最滿時離池頂還有 ${length(pond.depth_m - pond.max_depth_m)}。`,
    detail: `${tight ? `這是剛好夠用的大小：底面積 ${num(pond.area_m2, 0)} 平方公尺、深 ${num(pond.depth_m)} 公尺，沒有多留空間。` : ""}${compare}`,
    focusId: pond.id,
  };
}

// ---- 縱剖面 ----

/** 經過指定節點的一條水路：往上游和下游都跟著流量最大的水管走。 */
export function pathThrough(run: UrbanRun, nodeId: string): { nodes: NodeView[]; links: LinkView[] } {
  const nodes = new Map(nodesOf(run).map((n) => [n.id, n]));
  const links = linksOf(run)
    .map((link) => ({ link, peak: Math.max(0, ...link.flow_cms.map(Math.abs)) }))
    .sort((a, b) => b.peak - a.peak)
    .map(({ link }) => link);
  const seen = new Set([nodeId]);
  const follow = (up: boolean): LinkView[] => {
    const found: LinkView[] = [];
    let here = nodeId;
    for (;;) {
      const link = links.find((l) => {
        const [near, far] = up ? [l.to_id, l.from_id] : [l.from_id, l.to_id];
        return near === here && !seen.has(far) && nodes.has(far);
      });
      if (!link) return found;
      found.push(link);
      here = up ? link.from_id : link.to_id;
      seen.add(here);
    }
  };
  // 先走下游，環狀管網才不會被上游佔走通往出口的路
  const below = follow(false);
  const above = follow(true).reverse();
  const path = [...above, ...below];
  const ids = path.length > 0 ? [path[0].from_id, ...path.map((l) => l.to_id)] : [nodeId];
  return { nodes: ids.flatMap((id) => nodes.get(id) ?? []), links: path };
}
