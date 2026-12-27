// 修改 SWMM 模型：改格子、新增和刪除行、改名。都回傳新的模型，原本的不動，才能復原。

import type { SwmmModel, SwmmRow, SwmmSection } from "../../contracts/generated/contracts";
import { DEFINED_IN, fieldsOf, type Kind, SECTIONS } from "./fields";

const copy = (model: SwmmModel): SwmmModel => structuredClone(model);

const sectionOf = (model: SwmmModel, name: string) => model.sections.find((s) => s.name === name);

/** 這一格引用（或定義）的元件種類。 */
export function kindsAt(model: SwmmModel, section: string, values: string[], column: number): Kind[] {
  const ref = fieldsOf(model, section, values)[column]?.ref;
  const kinds: Kind[] = ref === undefined ? [] : typeof ref === "string" ? [ref] : [...ref];
  const defines = SECTIONS[section]?.defines;
  if (column === 0 && defines && !kinds.includes(defines)) kinds.push(defines);
  return kinds;
}

/** 這一格定義元件時，回傳它的種類；改這一格就是改名。 */
export function definesAt(section: string, values: string[], column: number): Kind | null {
  if (section === "TRANSECTS") return column === 1 && values[0]?.toUpperCase() === "X1" ? "transect" : null;
  return column === 0 ? (SECTIONS[section]?.defines ?? null) : null;
}

/** 某一種元件現有的名稱。 */
export function namesOf(model: SwmmModel, kind: Kind): Set<string> {
  const names = new Set<string>();
  for (const name of DEFINED_IN[kind])
    for (const row of sectionOf(model, name)?.rows ?? []) {
      const at = name === "TRANSECTS" ? (row.values[0]?.toUpperCase() === "X1" ? 1 : -1) : 0;
      if (at >= 0 && row.values[at] !== undefined) names.add(row.values[at]);
    }
  return names;
}

/** 補空字串到要改的欄位，最後的空欄位去掉（SWMM 用省略代表預設值）。 */
function setValue(row: SwmmRow, column: number, value: string) {
  while (row.values.length <= column) row.values.push("");
  row.values[column] = value;
  while (row.values.length && row.values[row.values.length - 1] === "") row.values.pop();
}

/** 改一格。定義元件的格子請用 rename。 */
export function setCell(model: SwmmModel, section: string, row: number, column: number, value: string): SwmmModel {
  const next = copy(model);
  setValue(sectionOf(next, section)!.rows[row], column, value.trim());
  return next;
}

// 控制規則裡元件種類關鍵字後面接名稱，例如 IF NODE J1 DEPTH > 2
const CONTROL_WORDS: Record<string, Kind> = {
  NODE: "node",
  JUNCTION: "node",
  OUTFALL: "node",
  STORAGE: "node",
  DIVIDER: "node",
  LINK: "link",
  CONDUIT: "link",
  PUMP: "link",
  ORIFICE: "link",
  WEIR: "link",
  OUTLET: "link",
  GAGE: "gage",
  SUBCATCH: "subcatch",
  CURVE: "curve",
  TIMESERIES: "series",
};

/** 改名：定義和所有引用一起改，跟 SWMM 原版一樣。 */
export function rename(model: SwmmModel, kind: Kind, from: string, to: string): SwmmModel | { error: string } {
  to = to.trim();
  if (to === from) return model;
  if (!to) return { error: "名稱不能是空的。" };
  if (/[\s;"]/.test(to)) return { error: "名稱不能有空白、分號或雙引號。" };
  if (namesOf(model, kind).has(to)) return { error: `已經有叫「${to}」的同類元件了。` };
  const next = copy(model);
  for (const section of next.sections) {
    if (section.name === "CONTROLS") {
      for (const row of section.rows)
        row.values.forEach((value, i) => {
          if (value === from && CONTROL_WORDS[row.values[i - 1]?.toUpperCase()] === kind) row.values[i] = to;
        });
      continue;
    }
    if (!section.name || SECTIONS[section.name]?.kind === "text") continue;
    for (const row of section.rows) {
      if (!row.values.length) continue;
      // 先算好每一欄的種類，改了第一欄不會影響後面怎麼判斷
      const kinds = row.values.map((_, i) => kindsAt(model, section.name, row.values, i));
      row.values.forEach((value, i) => {
        if (value === from && kinds[i].includes(kind)) row.values[i] = to;
      });
    }
  }
  return next;
}

const PREFIX: Record<string, string> = {
  JUNCTIONS: "J",
  OUTFALLS: "Out",
  DIVIDERS: "D",
  STORAGE: "SU",
  CONDUITS: "C",
  PUMPS: "P",
  ORIFICES: "Or",
  WEIRS: "W",
  OUTLETS: "OL",
  SUBCATCHMENTS: "S",
  RAINGAGES: "RG",
  CURVES: "Curve",
  TIMESERIES: "TS",
  PATTERNS: "Pat",
  POLLUTANTS: "Pollut",
  LANDUSES: "Landuse",
  AQUIFERS: "Aquifer",
  SNOWPACKS: "Snow",
  STREETS: "Street",
  INLETS: "Inlet",
  LID_CONTROLS: "LID",
  HYDROGRAPHS: "UH",
};

/** 新的元件名稱：沿用段落最後一個名稱的字首加編號，例如 J1、J2 之後是 J3。 */
export function newName(model: SwmmModel, section: string): string {
  const names = namesOf(model, SECTIONS[section].defines!);
  const own = (sectionOf(model, section)?.rows ?? []).filter((r) => r.values.length);
  const prefix = own[own.length - 1]?.values[0].replace(/\d+$/, "") || PREFIX[section] || section;
  let n = new Set(own.map((r) => r.values[0])).size + 1;
  while (names.has(`${prefix}${n}`)) n++;
  return `${prefix}${n}`;
}

// SWMM 圖形介面存檔時的段落順序（7 個 EPA 範例都是這個順序）
const FILE_ORDER = (
  "TITLE OPTIONS FILES EVAPORATION TEMPERATURE ADJUSTMENTS RAINGAGES SUBCATCHMENTS SUBAREAS INFILTRATION " +
  "LID_CONTROLS LID_USAGE AQUIFERS GROUNDWATER GWF SNOWPACKS JUNCTIONS OUTFALLS DIVIDERS STORAGE CONDUITS " +
  "PUMPS ORIFICES WEIRS OUTLETS XSECTIONS TRANSECTS STREETS INLETS INLET_USAGE LOSSES CONTROLS POLLUTANTS " +
  "LANDUSES COVERAGES LOADINGS BUILDUP WASHOFF TREATMENT INFLOWS DWF RDII HYDROGRAPHS CURVES TIMESERIES " +
  "PATTERNS REPORT TAGS MAP COORDINATES VERTICES POLYGONS SYMBOLS LABELS BACKDROP"
).split(" ");

/** 新增一行。段落不存在就照存檔的段落順序建一個。定義元件的段落先給一個不重複的名稱。 */
export function addRow(model: SwmmModel, section: string): { model: SwmmModel; row: number } {
  const next = copy(model);
  let target = sectionOf(next, section);
  if (!target) {
    target = { name: section, rows: [] };
    const rank = FILE_ORDER.indexOf(section);
    const at = next.sections.findIndex((s) => FILE_ORDER.indexOf(s.name) > rank);
    next.sections.splice(at < 0 ? next.sections.length : at, 0, target);
  }
  const defines = SECTIONS[section]?.defines;
  target.rows.push({ values: defines && section !== "TRANSECTS" ? [newName(model, section)] : [], comment: null });
  return { model: next, row: target.rows.length - 1 };
}

/** 屬於某個元件、要跟著刪除的段落，例如管線的斷面、損失、轉折點。 */
const ATTACHED = (kind: Kind) =>
  Object.entries(SECTIONS)
    .filter(([, spec]) => spec.belongsTo === kind)
    .map(([name]) => name);

/**
 * 刪除一行。若刪掉的是某個元件的最後一行定義，屬於它的行也一起刪除。
 * 引用它的其他元件（例如接到這個人孔的管線）留著，由檢查提醒。
 */
export function deleteRow(model: SwmmModel, section: string, row: number): SwmmModel {
  const next = copy(model);
  const target = sectionOf(next, section)!;
  const [removed] = target.rows.splice(row, 1);
  const column = section === "TRANSECTS" ? 1 : 0;
  const kind = removed && definesAt(section, removed.values, column);
  const name = removed?.values[column];
  if (kind && name !== undefined && !namesOf(next, kind).has(name)) {
    for (const attached of ATTACHED(kind)) {
      const s = sectionOf(next, attached);
      if (s) s.rows = s.rows.filter((r) => r.values[0] !== name);
    }
  }
  return next;
}

// ---- 文字段落（標題、控制規則） ----

/** 段落內容轉成文字，一行一列；註解保留在行尾。 */
export function textOf(section: SwmmSection | undefined): string {
  return (section?.rows ?? [])
    .map((row) => {
      const text = section!.name === "TITLE" ? row.values.join(" ") : row.values.map(quote).join(" ");
      return row.comment === null ? text : text ? `${text} ;${row.comment}` : `;${row.comment}`;
    })
    .join("\n");
}

const quote = (value: string) => (!value || /\s/.test(value) ? `"${value}"` : value);

// 跟 engine/urban/inpfile.py 讀檔的切法相同
const TOKEN = /"([^"]*)"?|([^\s"]\S*)/g;

/** 文字改回段落。空白行去掉，跟讀檔時一樣。 */
export function withText(model: SwmmModel, name: string, text: string): SwmmModel {
  const rows: SwmmRow[] = text
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .map((raw) => {
      const line = raw.trim();
      const at = line.indexOf(";");
      const data = (at < 0 ? line : line.slice(0, at)).trim();
      const comment = at < 0 ? null : line.slice(at + 1);
      if (!data) return { values: [], comment };
      if (name === "TITLE") return { values: [data], comment };
      return { values: [...data.matchAll(TOKEN)].map((m) => m[1] ?? m[2]), comment };
    });
  let next = copy(model);
  if (!sectionOf(next, name)) next = addRow(next, name).model;
  sectionOf(next, name)!.rows = rows;
  return next;
}
