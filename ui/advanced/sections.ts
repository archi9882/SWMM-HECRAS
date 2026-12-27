// SWMM .inp 段落的中文名稱、分組，以及從段落取出地圖要畫的東西。
// 段落清單依 SWMM 5.2 使用手冊附錄 D；欄位的中文對照在 M2b 補上。

import type { SwmmModel, SwmmSection } from "../../contracts/generated/contracts";

export interface Group {
  label: string;
  sections: Array<[name: string, label: string]>;
}

export const GROUPS: Group[] = [
  {
    label: "水文",
    sections: [
      ["RAINGAGES", "雨量站"],
      ["SUBCATCHMENTS", "集水區"],
      ["SUBAREAS", "集水區地表"],
      ["INFILTRATION", "入滲"],
      ["LID_CONTROLS", "低衝擊開發設施"],
      ["LID_USAGE", "低衝擊開發配置"],
      ["AQUIFERS", "含水層"],
      ["GROUNDWATER", "地下水"],
      ["GWF", "地下水流公式"],
      ["SNOWPACKS", "積雪"],
      ["EVAPORATION", "蒸發"],
      ["TEMPERATURE", "氣溫"],
      ["ADJUSTMENTS", "氣候調整"],
    ],
  },
  {
    label: "水理",
    sections: [
      ["JUNCTIONS", "人孔"],
      ["OUTFALLS", "出口"],
      ["DIVIDERS", "分流點"],
      ["STORAGE", "蓄水池"],
      ["CONDUITS", "管渠"],
      ["PUMPS", "抽水機"],
      ["ORIFICES", "放流孔"],
      ["WEIRS", "堰"],
      ["OUTLETS", "出流設施"],
      ["XSECTIONS", "斷面形狀"],
      ["TRANSECTS", "不規則斷面"],
      ["STREETS", "街道斷面"],
      ["INLETS", "進水口"],
      ["INLET_USAGE", "進水口配置"],
      ["LOSSES", "損失"],
      ["CONTROLS", "控制規則"],
    ],
  },
  {
    label: "入流",
    sections: [
      ["INFLOWS", "外加入流"],
      ["DWF", "旱季污水"],
      ["RDII", "降雨引起的入滲入流"],
      ["HYDROGRAPHS", "單位歷線"],
    ],
  },
  {
    label: "水質",
    sections: [
      ["POLLUTANTS", "汙染物"],
      ["LANDUSES", "土地利用"],
      ["COVERAGES", "土地覆蓋"],
      ["LOADINGS", "初始負荷"],
      ["BUILDUP", "累積"],
      ["WASHOFF", "沖刷"],
      ["TREATMENT", "處理"],
    ],
  },
  {
    label: "資料",
    sections: [
      ["CURVES", "曲線"],
      ["TIMESERIES", "時間序列"],
      ["PATTERNS", "時間型態"],
    ],
  },
  {
    label: "設定",
    sections: [
      ["TITLE", "標題"],
      ["OPTIONS", "選項"],
      ["REPORT", "報表"],
      ["FILES", "檔案"],
      ["EVENTS", "計算時段"],
    ],
  },
  {
    label: "地圖",
    sections: [
      ["MAP", "地圖範圍"],
      ["COORDINATES", "節點座標"],
      ["VERTICES", "管線轉折點"],
      ["POLYGONS", "集水區邊界"],
      ["SYMBOLS", "雨量站位置"],
      ["LABELS", "文字標籤"],
      ["BACKDROP", "背景圖"],
      ["TAGS", "標記"],
      ["PROFILES", "縱剖面"],
    ],
  },
];

const LABELS = new Map(GROUPS.flatMap((group) => group.sections));

export const sectionLabel = (name: string) => LABELS.get(name) ?? name;

const dataRows = (section: SwmmSection | undefined) =>
  section?.rows.filter((row) => row.values.length) ?? [];

/** 段落裡有幾個東西：同名的多行（例如時間序列）算一個。 */
export const countOf = (section: SwmmSection) =>
  new Set(dataRows(section).map((row) => row.values[0])).size;

/** 依分組列出全部段落，檔案裡沒有的 section 是 undefined；不認得的段落放在最後的「其他」。 */
export function groupsOf(
  model: SwmmModel,
): Array<{ label: string; sections: Array<{ name: string; section?: SwmmSection }> }> {
  const byName = new Map(model.sections.filter((s) => s.name).map((s) => [s.name, s]));
  const known = GROUPS.map((group) => ({
    label: group.label,
    sections: group.sections.map(([name]) => ({ name, section: byName.get(name) })),
  }));
  const others = [...byName.values()].filter((s) => !LABELS.has(s.name)).map((s) => ({ name: s.name, section: s }));
  return others.length ? [...known, { label: "其他", sections: others }] : known;
}

/** SWMM 圖形介面寫在段落開頭的欄位名稱（;;Name Elevation ...），沒有就是 null。 */
export function headerOf(section: SwmmSection): string[] | null {
  const comment = section.rows.find((row) => !row.values.length && row.comment?.startsWith(";"));
  const names = comment?.comment?.slice(1).trim().split(/\s+/);
  return names && names.length > 1 && !/^-+$/.test(names[0]) ? names : null;
}

export const optionOf = (model: SwmmModel, key: string): string | null =>
  dataRows(model.sections.find((s) => s.name === "OPTIONS")).find(
    (row) => row.values[0].toUpperCase() === key,
  )?.values[1] ?? null;

export interface MapShapes {
  nodes: Array<{ id: string; x: number; y: number }>;
  links: Array<{ id: string; points: Array<[number, number]> }>;
  areas: Array<{ id: string; points: Array<[number, number]> }>;
  bounds: { x: number; y: number; width: number; height: number } | null;
}

const LINK_SECTIONS = ["CONDUITS", "PUMPS", "ORIFICES", "WEIRS", "OUTLETS"];

/** 地圖要畫的節點、管線與集水區。座標照 SWMM（y 往上）。 */
export function shapesOf(model: SwmmModel): MapShapes {
  const rows = (name: string) => dataRows(model.sections.find((s) => s.name === name));
  const xy = (row: { values: string[] }): [number, number] => [
    Number(row.values[1]),
    Number(row.values[2]),
  ];
  const where = new Map(rows("COORDINATES").map((row) => [row.values[0], xy(row)]));
  const bends = new Map<string, Array<[number, number]>>();
  for (const row of rows("VERTICES")) bends.set(row.values[0], [...(bends.get(row.values[0]) ?? []), xy(row)]);
  const outlines = new Map<string, Array<[number, number]>>();
  for (const row of rows("POLYGONS"))
    outlines.set(row.values[0], [...(outlines.get(row.values[0]) ?? []), xy(row)]);

  const nodes = [...where].map(([id, [x, y]]) => ({ id, x, y }));
  const links = LINK_SECTIONS.flatMap((name) =>
    rows(name).flatMap((row) => {
      const [id, from, to] = row.values;
      const a = where.get(from);
      const b = where.get(to);
      return a && b ? [{ id, points: [a, ...(bends.get(id) ?? []), b] }] : [];
    }),
  );
  const areas = [...outlines].map(([id, points]) => ({ id, points }));
  const all = [...nodes.map((n): [number, number] => [n.x, n.y]), ...areas.flatMap((a) => a.points)]
    .filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y));
  if (!all.length) return { nodes, links, areas, bounds: null };
  const xs = all.map(([x]) => x);
  const ys = all.map(([, y]) => y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return {
    nodes,
    links,
    areas,
    bounds: { x, y, width: Math.max(...xs) - x || 1, height: Math.max(...ys) - y || 1 },
  };
}
