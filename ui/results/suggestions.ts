/** 「改改看」：每個建議都是改好的專案，按下去就重算，不預先宣稱結果。 */

import type {
  CrossSection,
  Project,
  RainSeries,
  RiverModel,
  UniformRain,
  UrbanModel,
} from "../../contracts/generated/contracts";
import rain from "../../content/rain.json";
import { flow, length, num } from "./format";
import { bankSpots, floodedSections, SIDE_NAME, sectionsOf } from "./river";
import type { RiverRun, UrbanRun } from "./types";
import { bottleneck, exceedsLimit, floodedNodes, pondView, shapeHeight, shapeText } from "./urban";

export interface Suggestion {
  id: string;
  label: string;
  why: string;
  apply(project: Project): Project;
  /** 開發前或改善前的模型也要套用同樣的修改，例如換一場雨。 */
  toBaseline: boolean;
  resizePond: boolean;
}

export interface Edit {
  path: string;
  value: unknown;
}

/** 市面常見的圓管尺寸（公尺）。 */
const PIPE_SIZES = [0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.2, 1.35, 1.5, 1.8, 2, 2.2, 2.4, 2.6, 2.8, 3];
const CLEAN_N = 0.03;
const WEEDS_N = 0.07;

const RAINS = rain.scenarios as { id: string; label: string; rain: Rain; peak_mm_per_h: number }[];
type Rain = UniformRain | RainSeries;

/** 依 JSON Pointer 改值。 */
export function applyEdits(project: Project, edits: Edit[]): Project {
  const copy = structuredClone(project);
  for (const { path, value } of edits) {
    const keys = pointer(path);
    const last = keys.pop()!;
    const parent = keys.reduce<any>((node, key) => node?.[key], copy);
    if (parent === null || typeof parent !== "object" || !(last in parent)) {
      throw new Error(`專案裡沒有 ${path}`);
    }
    parent[last] = structuredClone(value);
  }
  return dropStaleAssumptions(project, copy);
}

function pointer(path: string): string[] {
  return path
    .split("/")
    .slice(1)
    .map((key) => key.replaceAll("~1", "/").replaceAll("~0", "~"));
}

function valueAt(project: Project, path: string): unknown {
  return pointer(path).reduce<any>((node, key) => node?.[key], project);
}

/** 值被改過之後就不再是假設。 */
function dropStaleAssumptions(before: Project, after: Project): Project {
  after.assumptions = after.assumptions.filter(
    ({ path }) => JSON.stringify(valueAt(before, path)) === JSON.stringify(valueAt(after, path)),
  );
  return after;
}

function edit<M extends "urban" | "river">(
  type: M,
  change: (model: Extract<UrbanModel | RiverModel, { type: M }>) => void,
): (project: Project) => Project {
  return (project) => {
    const copy = structuredClone(project);
    if (copy.model.type !== type) return copy;
    change(copy.model as Extract<UrbanModel | RiverModel, { type: M }>);
    return dropStaleAssumptions(project, copy);
  };
}

function rainMinutes(r: Rain): number {
  return r.type === "uniform" ? r.duration_min : r.interval_min * r.depths_mm.length;
}

function peak(r: Rain): number {
  return r.type === "uniform"
    ? (r.total_mm / r.duration_min) * 60
    : (Math.max(0, ...r.depths_mm) / r.interval_min) * 60;
}

/** 從內建雨量情境裡，找比現在大一級或小一級的雨。 */
function otherRain(now: number, bigger: boolean) {
  return bigger
    ? RAINS.find((r) => r.peak_mm_per_h > now * 1.01)
    : RAINS.findLast((r) => r.peak_mm_per_h < now * 0.99);
}

function urbanRain(model: UrbanModel, bigger: boolean, why: string): Suggestion[] {
  const next = otherRain(peak(model.rain), bigger);
  if (!next) return [];
  return [
    {
      id: "rain",
      label: `換成${next.label}`,
      why,
      apply: edit("urban", (m) => {
        m.rain = structuredClone(next.rain);
        // 雨停後要再算一段時間，水才來得及流完
        m.simulation.duration_min = Math.max(
          m.simulation.duration_min,
          rainMinutes(next.rain) + 120,
        );
      }),
      toBaseline: true,
      resizePond: false,
    },
  ];
}

const own = { toBaseline: false, resizePond: false };

export function drainageSuggestions(run: UrbanRun): Suggestion[] {
  const [worst] = floodedNodes(run);
  if (!worst) return urbanRain(run.model, true, "看看更大的雨還撐不撐得住。");
  const list: Suggestion[] = [];
  const found = bottleneck(run, worst.id);
  if (found) {
    const { conduit } = found;
    const bigger = largerShape(run.model, conduit.id);
    if (bigger) {
      const text = bigger.type === "circle" ? "加粗" : "加寬";
      list.push({
        id: "pipe",
        label: `把${conduit.name}${text}一級再算一次`,
        why: `從${shapeText(conduit.shape)}換成${shapeText(bigger)}。它最早滿管，是最先塞住的地方。`,
        apply: edit("urban", (m) => {
          m.conduits.find((c) => c.id === conduit.id)!.shape = bigger;
        }),
        ...own,
      });
    }
  }
  const area = run.model.catchments.reduce((sum, c) => sum + c.area_ha, 0);
  const paved = run.model.catchments.reduce((sum, c) => sum + c.impervious_pct * c.area_ha, 0) / area;
  if (paved >= 30) {
    list.push({
      id: "green",
      label: "多留一些綠地",
      why: "水泥和柏油的地面各減少 20 個百分點，讓泥土多吸一點水。",
      apply: edit("urban", (m) => {
        for (const c of m.catchments) c.impervious_pct = Math.max(0, c.impervious_pct - 20);
      }),
      ...own,
    });
  }
  return [...list, ...urbanRain(run.model, false, "看看小一點的雨會不會冒水。")];
}

/** 大一級的水管。人孔不夠深、放不下時回傳 null。 */
function largerShape(model: UrbanModel, conduitId: string) {
  const conduit = model.conduits.find((c) => c.id === conduitId)!;
  const { shape } = conduit;
  if (shape.type === "rectangle") return { ...shape, width_m: Number(num(shape.width_m + 0.2)) };
  const size = PIPE_SIZES.find((s) => s > shape.diameter_m + 0.001);
  if (!size) return null;
  const bigger = { type: "circle" as const, diameter_m: size };
  const depth = new Map([...model.junctions, ...model.ponds].map((n) => [n.id, n.depth_m]));
  const fits = [
    [conduit.from_id, conduit.from_offset_m] as const,
    [conduit.to_id, conduit.to_offset_m] as const,
  ].every(([id, offset]) => offset + shapeHeight(bigger) <= (depth.get(id) ?? Infinity) + 1e-6);
  return fits ? bigger : null;
}

export function pondSuggestions(run: UrbanRun, before: UrbanRun | null): Suggestion[] {
  const pond = pondView(run, before);
  if (!pond) return drainageSuggestions(run);
  const list: Suggestion[] = [];
  const unchanged = (project: Project) => project;
  // size_pond 要有開發前的流量當目標，而且池子只能有一個放流孔
  const canResize =
    before !== null && run.model.orifices.filter((o) => o.from_id === pond.id).length === 1;
  if (canResize && (pond.overflow_m3 > 0 || exceedsLimit(pond))) {
    list.push({
      id: "resize",
      label: "重新算池子要多大",
      why: "池深不變，找出不溢出、放流也不超過開發前的最小池子。",
      apply: unchanged,
      toBaseline: false,
      resizePond: true,
    });
  } else if (canResize) {
    list.push({
      id: "deeper",
      label: "池子挖深 50 公分",
      why: `從 ${num(pond.depth_m)} 公尺變成 ${num(pond.depth_m + 0.5)} 公尺，看看底面積可以省多少。`,
      apply: edit("urban", (m) => {
        const target = m.ponds.find((p) => p.id === pond.id)!;
        target.depth_m += 0.5;
      }),
      toBaseline: false,
      resizePond: true,
    });
  }
  return [...list, ...urbanRain(run.model, true, "池子大小不變，看看遇到更大的雨會不會溢出。")];
}

// ---- 河道 ----

function riverRain(run: RiverRun, profileId: string, bigger: boolean, why: string): Suggestion[] {
  const profile = run.model.flow.profiles.find((p) => p.id === profileId);
  if (!profile) return [];
  const next = profile.estimate && otherRain(profile.estimate.intensity_mm_per_h, bigger);
  if (next) {
    const { runoff_coefficient, area_ha } = profile.estimate!;
    const discharge = (runoff_coefficient * next.peak_mm_per_h * area_ha) / 360;
    return [
      {
        id: "rain",
        label: `換成${next.label}`,
        why: `${why}水量會變成${flow(discharge)}。`,
        apply: edit("river", (m) => {
          const target = m.flow.profiles.find((p) => p.id === profileId);
          if (!target?.estimate) return;
          target.name = next.label;
          target.discharge_cms = discharge;
          target.estimate.intensity_mm_per_h = next.peak_mm_per_h;
        }),
        toBaseline: true,
        resizePond: false,
      },
    ];
  }
  const factor = bigger ? 1.5 : 0.5;
  return [
    {
      id: "rain",
      label: bigger ? "水量增加一半" : "水量減少一半",
      why: `${why}水量會變成${flow(profile.discharge_cms * factor)}。`,
      apply: edit("river", (m) => {
        const target = m.flow.profiles.find((p) => p.id === profileId);
        if (!target) return;
        target.discharge_cms *= factor;
        // 改成直接指定的水量，原本的估算來源不再成立
        target.estimate = null;
      }),
      toBaseline: true,
      resizePond: false,
    },
  ];
}

function setChannelN(n: (now: number) => number) {
  return edit("river", (m) => {
    for (const s of m.reaches[0].sections) s.roughness.channel = n(s.roughness.channel);
  });
}

function channelN(run: RiverRun): number {
  return Math.max(...run.model.reaches[0].sections.map((s) => s.roughness.channel));
}

const CLEAN: Suggestion = {
  id: "clean",
  label: "把河裡的雜草清乾淨",
  why: "雜草和石頭會擋住水。清掉後水流得比較順。",
  apply: setChannelN((n) => Math.min(n, CLEAN_N)),
  ...own,
};

/** 河底和河面都加寬，右岸和岸外的地往外移。 */
export function widen(section: CrossSection, by_m: number): void {
  const bed = Math.min(...section.points.map((p) => p.z_m));
  let last = -1;
  section.points.forEach((p, i) => {
    if (p.z_m <= bed + 0.05) last = i;
  });
  const alone = section.points.filter((p) => p.z_m <= bed + 0.05).length === 1;
  // 河底只有一個點（V 形）時，多加一點才會變寬
  if (alone) section.points.splice(last + 1, 0, { ...section.points[last] });
  const start = alone ? last + 1 : last;
  section.points.forEach((p, i) => {
    if (i >= start) p.x_m += by_m;
  });
  section.right_bank_x_m += by_m;
}

/** 兩岸之間的河床往下挖，岸頂不動。 */
export function deepen(section: CrossSection, by_m: number): void {
  for (const p of section.points) {
    if (p.x_m > section.left_bank_x_m && p.x_m < section.right_bank_x_m) p.z_m -= by_m;
  }
}

export function riverSuggestions(run: RiverRun, profileId: string): Suggestion[] {
  const sections = sectionsOf(run, profileId);
  const flooded = floodedSections(sections);
  const n = channelN(run);
  const list: Suggestion[] = [];
  if (flooded.length > 0) {
    const [worst] = bankSpots(sections);
    // 比淹水高度多留至少 30 公分，取整到半公尺
    const raise = Math.ceil((worst.over_m + 0.3) * 2) / 2;
    const targets = bankSpots(sections).filter((s) => s.over_m > 0);
    const sides = new Set(targets.map((t) => t.side));
    const where = sides.size === 2 ? "河岸" : SIDE_NAME[worst.side];
    list.push({
      id: "bank",
      label: `把會淹的${where}加高 ${num(raise)} 公尺`,
      why: "只加高會淹的斷面。水不能往旁邊散開，別的地方水位可能會升高。",
      apply: edit("river", (m) => {
        for (const { view, side } of targets) {
          const s = m.reaches[0].sections.find((x) => x.id === view.id)!;
          for (const p of s.points) {
            const outside = side === "left" ? p.x_m <= s.left_bank_x_m : p.x_m >= s.right_bank_x_m;
            if (outside) p.z_m += raise;
          }
        }
      }),
      ...own,
    });
    if (n >= 0.05) list.push(CLEAN);
    return [...list, ...riverRain(run, profileId, false, "看看小一點的雨會不會淹。")];
  }
  list.push(...riverRain(run, profileId, true, "看看更大的雨會不會淹出來。"));
  if (n < 0.05) {
    list.push({
      id: "weeds",
      label: "讓河裡長滿雜草",
      why: "水量不變，看看沒有整理的河道水位會高多少。",
      apply: setChannelN(() => WEEDS_N),
      ...own,
    });
  }
  return list;
}

export function channelSuggestions(run: RiverRun, profileId: string): Suggestion[] {
  const flooded = floodedSections(sectionsOf(run, profileId)).length > 0;
  const heavier = riverRain(run, profileId, true, "改善前後都用同一場雨重算。");
  if (!flooded) return heavier;
  const all = (change: (s: CrossSection) => void) =>
    edit("river", (m) => m.reaches[0].sections.forEach(change));
  return [
    {
      id: "widen",
      label: "再加寬 2 公尺",
      why: "整段河的河底和河面都加寬。",
      apply: all((s) => widen(s, 2)),
      ...own,
    },
    {
      id: "deepen",
      label: `再挖深 ${length(0.5)}`,
      why: "整段河的河床都往下挖，岸頂不動。",
      apply: all((s) => deepen(s, 0.5)),
      ...own,
    },
    ...(channelN(run) > CLEAN_N + 1e-6 ? [CLEAN] : []),
  ];
}
