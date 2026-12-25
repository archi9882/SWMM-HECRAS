// 都市排水模型的編輯動作。

import type {
  Catchment,
  Conduit,
  Junction,
  Orifice,
  Outfall,
  Pond,
  RainSeries,
  UniformRain,
  UrbanModel,
} from "../../../contracts/generated/contracts";
import { DEFAULT_RAIN, suggested, suggestedValue } from "../content";
import {
  assume,
  change,
  freshId,
  freshName,
  isAssumed,
  removeAt,
  round,
  settle,
  type Selection,
  type UrbanProject,
} from "../project";

export type NodeKind = "junction" | "outfall" | "pond";
export type LinkKind = "conduit" | "orifice";
export type PlacedKind = NodeKind | "catchment";
export type ItemKind = PlacedKind | LinkKind;
export type UrbanNode = Junction | Outfall | Pond;
export type UrbanItem = Catchment | UrbanNode | Conduit | Orifice;

export const LISTS = {
  catchment: "catchments",
  junction: "junctions",
  pond: "ponds",
  outfall: "outfalls",
  conduit: "conduits",
  orifice: "orifices",
} as const satisfies Record<ItemKind, keyof UrbanModel>;

export const KIND_NAMES: Record<ItemKind, string> = {
  catchment: "土地",
  junction: "人孔",
  pond: "滯洪池",
  outfall: "出口",
  conduit: "水管",
  orifice: "放流孔",
};

/** 集水區還沒接到任何地方時的 outlet_id。格式不允許空字串，檢查時會提醒使用者。 */
export const UNCONNECTED = "-";

const ORIFICE_DROP = 0.1;
const PIPE_SLOPE = suggestedValue("pipe_slope", "slope");
const PIPE = {
  length_m: suggested("pipes", "length_m"),
  diameter_m: suggested("pipe_size", "diameter_m"),
  roughness_n: suggestedValue("pipe_roughness", "roughness_n"),
};
const AREA_HA = suggested("area", "area_ha");
const IMPERVIOUS_PCT = suggested("impervious", "impervious_pct");
const MANHOLE_DEPTH_M = suggested("manhole_depth", "depth_m");
const POND_DEPTH_M = suggested("pond_depth", "depth_m");

/** 漫地流寬度，見 content/README.md。 */
export const defaultWidth = (areaHa: number) => round(Math.sqrt(areaHa * 10_000));

export const isItemKind = (kind: string): kind is ItemKind => kind in LISTS;

export function findItem(model: UrbanModel, selection: Selection | null) {
  if (!selection || !isItemKind(selection.kind)) return null;
  const kind = selection.kind;
  const list: UrbanItem[] = model[LISTS[kind]];
  const index = list.findIndex((item) => item.id === selection.id);
  if (index < 0) return null;
  return { kind, index, item: list[index], path: `/model/${LISTS[kind]}/${index}` };
}

export const nodesOf = (model: UrbanModel): Array<{ kind: NodeKind; node: UrbanNode }> => [
  ...model.junctions.map((node) => ({ kind: "junction" as const, node })),
  ...model.ponds.map((node) => ({ kind: "pond" as const, node })),
  ...model.outfalls.map((node) => ({ kind: "outfall" as const, node })),
];

export const linksOf = (model: UrbanModel): Array<{ kind: LinkKind; link: Conduit | Orifice }> => [
  ...model.conduits.map((link) => ({ kind: "conduit" as const, link })),
  ...model.orifices.map((link) => ({ kind: "orifice" as const, link })),
];

export function emptyUrban(): UrbanProject {
  return {
    schema_version: 1,
    name: "我的排水模型",
    model: {
      type: "urban",
      catchments: [],
      junctions: [],
      outfalls: [],
      conduits: [],
      ponds: [],
      orifices: [],
      rain: DEFAULT_RAIN.rain,
      simulation: { duration_min: 300, report_step_s: 60 },
    },
    assumptions: [
      {
        path: "/model/rain",
        label: `雨量假設為${DEFAULT_RAIN.label}（${DEFAULT_RAIN.description.replace(/。$/, "")}）`,
      },
    ],
  };
}

export function addItem(
  project: UrbanProject,
  kind: PlacedKind,
  x: number,
  y: number,
): { project: UrbanProject; selection: Selection } {
  let id = "";
  const next = change(project, (draft) => {
    const { model } = draft;
    const place = { x: round(x, 1), y: round(y, 1) };
    const nodes = nodesOf(model).map(({ node }) => node);
    const nodeId = (prefix: string) =>
      (id = freshId(
        prefix,
        nodes.map((node) => node.id),
      ));
    const names = (kind: ItemKind) => model[LISTS[kind]].map((item) => item.name);
    const note = (field: string, text: string) => {
      const list = model[LISTS[kind]];
      const item = list[list.length - 1];
      assume(draft, `/model/${LISTS[kind]}/${list.length - 1}/${field}`, `「${item.name}」${text}`);
    };

    if (kind === "catchment") {
      id = freshId(
        "C",
        model.catchments.map((item) => item.id),
      );
      model.catchments.push({
        id,
        name: freshName("# 號土地", names(kind)),
        ...place,
        outlet_id: nearest(nodes, x, y)?.id ?? UNCONNECTED,
        area_ha: AREA_HA,
        impervious_pct: IMPERVIOUS_PCT,
        slope_pct: 1,
        width_m: defaultWidth(AREA_HA),
        infiltration: { type: "preset", soil: "loam" },
      });
      note("area_ha", `假設為 ${AREA_HA} 公頃`);
      note("impervious_pct", `水滲不下去的地面假設占 ${IMPERVIOUS_PCT}%`);
      note("slope_pct", "地面假設為微斜，每 100 公尺降 1 公尺");
      note("infiltration/soil", "沒鋪水泥的地方假設為一般土壤");
    } else if (kind === "junction") {
      model.junctions.push({
        id: nodeId("J"),
        name: freshName("# 號人孔", names(kind)),
        ...place,
        invert_m: 8.5,
        depth_m: MANHOLE_DEPTH_M,
      });
      note("invert_m", "的底部高度由軟體假設");
      note("depth_m", `假設深 ${MANHOLE_DEPTH_M} 公尺`);
    } else if (kind === "pond") {
      model.ponds.push({
        id: nodeId("T"),
        name: freshName("# 號滯洪池", names(kind)),
        ...place,
        invert_m: 8,
        depth_m: POND_DEPTH_M,
        area_m2: 200,
      });
      note("invert_m", "的池底高度由軟體假設");
      note("depth_m", `假設深 ${POND_DEPTH_M} 公尺`);
      note("area_m2", "池底假設為 200 平方公尺");
    } else {
      model.outfalls.push({
        id: nodeId("O"),
        name: names(kind).includes("出口") ? freshName("出口 #", ["出口 1", ...names(kind)]) : "出口",
        ...place,
        invert_m: 7,
        boundary: { type: "free" },
      });
      note("invert_m", "的底部高度由軟體假設");
      note("boundary", "外面假設沒有水擋著");
    }
  });
  return { project: next, selection: { kind, id } };
}

function nearest(nodes: UrbanNode[], x: number, y: number): UrbanNode | undefined {
  const distance = (node: UrbanNode) => Math.hypot(node.x - x, node.y - y);
  return nodes.toSorted((a, b) => distance(a) - distance(b))[0];
}

export type Connected =
  | { ok: true; project: UrbanProject; selection: Selection }
  | { ok: false; reason: string };

/** 土地接到節點是排水方向，滯洪池往外接是放流孔，其他是水管。 */
export function connect(project: UrbanProject, from: Selection, to: Selection): Connected {
  const refuse = (reason: string): Connected => ({ ok: false, reason });
  if (from.id === to.id && from.kind === to.kind) return refuse("起點和終點要不一樣。");
  if (to.kind === "catchment") return refuse("水要從土地流出來。請先點土地，再點人孔。");
  if (from.kind === "outfall") return refuse("出口是水的終點，不能再往外接。請從上游開始點。");
  if (!nodesOf(project.model).some(({ node }) => node.id === to.id))
    return refuse("水要接到人孔、滯洪池或出口。");

  if (from.kind === "catchment") {
    const found = findItem(project.model, from)!;
    return {
      ok: true,
      selection: from,
      project: change(project, (draft) => {
        draft.model.catchments[found.index].outlet_id = to.id!;
      }),
    };
  }

  const joins = ({ link }: { link: Conduit | Orifice }) =>
    (link.from_id === from.id && link.to_id === to.id) ||
    (link.from_id === to.id && link.to_id === from.id);
  if (linksOf(project.model).some(joins)) return refuse("這兩個地方已經接在一起了。");

  const kind: LinkKind = from.kind === "pond" ? "orifice" : "conduit";
  const id = freshId(
    kind === "conduit" ? "P" : "R",
    linksOf(project.model).map(({ link }) => link.id),
  );
  return {
    ok: true,
    selection: { kind, id },
    project: change(project, (draft) => {
      addLink(draft, kind, id, from.id!, to.id!);
      levelLink(draft, from.id!, to.id!);
    }),
  };
}

function addLink(draft: UrbanProject, kind: LinkKind, id: string, from: string, to: string): void {
  const { model } = draft;
  const names = model[LISTS[kind]].map((item) => item.name);
  if (kind === "conduit") {
    const name = freshName("# 號水管", names);
    model.conduits.push({
      id,
      name,
      from_id: from,
      to_id: to,
      length_m: PIPE.length_m,
      roughness_n: PIPE.roughness_n,
      shape: { type: "circle", diameter_m: PIPE.diameter_m },
      from_offset_m: 0,
      to_offset_m: 0,
    });
    const path = `/model/conduits/${model.conduits.length - 1}`;
    assume(draft, `${path}/shape`, `「${name}」假設粗 ${PIPE.diameter_m * 100} 公分`);
    assume(draft, `${path}/length_m`, `「${name}」假設長 ${PIPE.length_m} 公尺`);
    assume(
      draft,
      `${path}/roughness_n`,
      `「${name}」水流受阻程度（曼寧係數 n）假設為 ${PIPE.roughness_n}`,
    );
  } else {
    const name = freshName("# 號放流孔", names);
    model.orifices.push({
      id,
      name,
      from_id: from,
      to_id: to,
      shape: { type: "circle", diameter_m: 0.2 },
      offset_m: 0,
      discharge_coefficient: 0.65,
    });
    assume(
      draft,
      `/model/orifices/${model.orifices.length - 1}/shape`,
      `「${name}」假設粗 20 公分`,
    );
  }
}

/** 滯洪池的放流孔和水管互換，兩端不變。 */
export function convertLink(
  project: UrbanProject,
  selection: Selection,
): { project: UrbanProject; selection: Selection } {
  const found = findItem(project.model, selection)!;
  const link = found.item as Conduit | Orifice;
  const kind: LinkKind = found.kind === "orifice" ? "conduit" : "orifice";
  const id = freshId(
    kind === "conduit" ? "P" : "R",
    linksOf(project.model).map((item) => item.link.id),
  );
  return {
    selection: { kind, id },
    project: change(project, (draft) => {
      removeAt(draft, `/model/${LISTS[found.kind]}`, found.index);
      addLink(draft, kind, id, link.from_id, link.to_id);
      levelLink(draft, link.from_id, link.to_id);
    }),
  };
}

export function reverseLink(project: UrbanProject, selection: Selection): UrbanProject {
  return change(project, (draft) => {
    const link = findItem(draft.model, selection)?.item as Conduit | undefined;
    if (!link) return;
    [link.from_id, link.to_id] = [link.to_id, link.from_id];
    [link.from_offset_m, link.to_offset_m] = [link.to_offset_m, link.from_offset_m];
    levelLink(draft, link.from_id, link.to_id);
  });
}

// ---- 高程 ----
// 新手不會自己安排管底高程，所以還是假設值的高程會自動調整，讓水往下游流。
// 使用者填過的高程一律不動。

function nodeEntry(draft: UrbanProject, id: string) {
  for (const kind of ["junction", "pond", "outfall"] as const) {
    const found = findItem(draft.model, { kind, id });
    if (found) {
      const path = `${found.path}/invert_m`;
      return { node: found.item as UrbanNode, free: isAssumed(draft, path) };
    }
  }
  return null;
}

const dropOf = (link: Conduit | Orifice) =>
  "length_m" in link
    ? link.length_m * PIPE_SLOPE - link.from_offset_m + link.to_offset_m
    : ORIFICE_DROP;

function levelLink(draft: UrbanProject, fromId: string, toId: string): void {
  const from = nodeEntry(draft, fromId);
  const to = nodeEntry(draft, toId);
  if (!from || !to || to.node.invert_m < from.node.invert_m) return;
  if (to.free) lowerDownstream(draft, fromId);
  else if (from.free) raiseUpstream(draft, toId);
}

/** 從這個節點往下游，把太高的假設高程降下來。 */
export function lowerDownstream(draft: UrbanProject, startId: string): void {
  walk(startId, (id) => {
    const from = nodeEntry(draft, id)!;
    return linksOf(draft.model)
      .filter(({ link }) => link.from_id === id)
      .flatMap(({ link }) => {
        const to = nodeEntry(draft, link.to_id);
        if (!to?.free || to.node.invert_m < from.node.invert_m) return [];
        to.node.invert_m = round(from.node.invert_m - dropOf(link));
        return [link.to_id];
      });
  });
}

function raiseUpstream(draft: UrbanProject, startId: string): void {
  walk(startId, (id) => {
    const to = nodeEntry(draft, id)!;
    return linksOf(draft.model)
      .filter(({ link }) => link.to_id === id)
      .flatMap(({ link }) => {
        const from = nodeEntry(draft, link.from_id);
        if (!from?.free || from.node.invert_m > to.node.invert_m) return [];
        from.node.invert_m = round(to.node.invert_m + dropOf(link));
        return [link.from_id];
      });
  });
}

/** 管線接成一圈時不會停，所以每個節點只走一次。 */
function walk(start: string, visit: (id: string) => string[]): void {
  const seen = new Set([start]);
  const pending = [start];
  while (pending.length) {
    for (const id of visit(pending.shift()!))
      if (!seen.has(id)) {
        seen.add(id);
        pending.push(id);
      }
  }
}

// ---- 修改 ----

/** 修改物件的一個欄位，並維持跟它連動的值。field 可以是 shape/diameter_m 這樣的路徑。 */
export function editItem(
  project: UrbanProject,
  selection: Selection,
  field: string,
  value: unknown,
): UrbanProject {
  return change(project, (draft) => {
    const found = findItem(draft.model, selection);
    if (!found) return;
    const { item, path } = found;
    if (found.kind === "catchment" && field === "area_ha") {
      const land = item as Catchment;
      if (Math.abs(land.width_m - defaultWidth(land.area_ha)) < 0.01)
        land.width_m = defaultWidth(value as number);
    }
    const keys = field.split("/");
    const last = keys.pop()!;
    let parent = item as unknown as Record<string, unknown>;
    for (const key of keys) parent = parent[key] as Record<string, unknown>;
    parent[last] = value;
    settle(draft, `${path}/${field}`);
    if (field === "invert_m") lowerDownstream(draft, item.id);
  });
}

export function moveItem(
  project: UrbanProject,
  selection: Selection,
  x: number,
  y: number,
): UrbanProject {
  return change(project, (draft) => {
    const item = findItem(draft.model, selection)?.item;
    if (item && "x" in item) {
      item.x = round(x, 1);
      item.y = round(y, 1);
    }
  });
}

/** 刪除物件。刪節點時，接在上面的水管也會一起刪掉。 */
export function deleteItem(project: UrbanProject, selection: Selection): UrbanProject {
  return change(project, (draft) => {
    const { model } = draft;
    const found = findItem(model, selection);
    if (!found) return;
    removeAt(draft, `/model/${LISTS[found.kind]}`, found.index);
    if (found.kind === "catchment" || found.kind === "conduit" || found.kind === "orifice") return;
    const id = found.item.id;
    for (const kind of ["conduit", "orifice"] as const) {
      const list: Array<Conduit | Orifice> = model[LISTS[kind]];
      for (let index = list.length - 1; index >= 0; index -= 1)
        if (list[index].from_id === id || list[index].to_id === id)
          removeAt(draft, `/model/${LISTS[kind]}`, index);
    }
    for (const land of model.catchments) if (land.outlet_id === id) land.outlet_id = UNCONNECTED;
  });
}

export function rainMinutes(value: UniformRain | RainSeries): number {
  return value.type === "uniform" ? value.duration_min : value.interval_min * value.depths_mm.length;
}

export const rainTotal = (value: UniformRain | RainSeries) =>
  round(value.type === "uniform" ? value.total_mm : value.depths_mm.reduce((a, b) => a + b, 0), 1);

/** 換一場雨。雨停後至少再算兩小時，才看得到水退。 */
export function setRain(project: UrbanProject, value: UniformRain | RainSeries): UrbanProject {
  return change(project, (draft) => {
    draft.model.rain = value;
    settle(draft, "/model/rain");
    const needed = rainMinutes(value) + 120;
    if (draft.model.simulation.duration_min < needed) draft.model.simulation.duration_min = needed;
  });
}

/** 模型還缺什麼。完整了就是 null。 */
export function nextStep(model: UrbanModel): { text: string; tool: PlacedKind | "connect" } | null {
  const nodes = nodesOf(model);
  const links = linksOf(model);
  if (!model.catchments.length) return { text: "先加一塊會下雨的土地。", tool: "catchment" };
  if (!model.junctions.length && !model.ponds.length && !model.outfalls.length)
    return { text: "加一個人孔，讓雨水流進去。", tool: "junction" };
  if (!model.outfalls.length) return { text: "加一個出口，讓水有地方離開。", tool: "outfall" };
  const loose = model.catchments.find(
    (land) => !nodes.some(({ node }) => node.id === land.outlet_id),
  );
  if (loose) return { text: `把「${loose.name}」接到人孔。`, tool: "connect" };
  const dead = nodes.find(
    ({ kind, node }) => kind !== "outfall" && !links.some(({ link }) => link.from_id === node.id),
  );
  if (dead) return { text: `從「${dead.node.name}」往下游接。`, tool: "connect" };
  return null;
}
