/** 詳細數字：畫面上的表格和 CSV 用同一份資料。 */

import { num } from "./format";
import { floodedSections, sectionsOf } from "./river";
import type { RiverRun, UrbanRun } from "./types";
import { linksOf, nodesOf, runoffSeries } from "./urban";

export interface Table {
  title: string;
  columns: string[];
  rows: (string | number | null)[][];
}

const minutes = (s: number | null) => (s === null ? null : Number(num(s / 60, 1)));

export function urbanTables(run: UrbanRun): Table[] {
  const nodes = nodesOf(run).filter((n) => n.kind !== "outfall");
  const conduits = new Map(run.model.conduits.map((c) => [c.id, c.name]));
  const orifices = new Map(run.model.orifices.map((o) => [o.id, o.name]));
  const tables: Table[] = [
    {
      title: run.model.ponds.length > 0 ? "人孔和滯洪池" : "人孔",
      columns: ["名稱", "最大水深（公尺）", "可容納的深度（公尺）", "冒水量（立方公尺）", "開始冒水（分）"],
      rows: nodes.map((n) => [
        n.name,
        Number(num(n.result.max_depth_m)),
        n.depth_m,
        Number(num(n.result.flood_volume_m3, 1)),
        minutes(n.result.flood_start_s),
      ]),
    },
  ];
  if (run.data.conduits.length > 0) {
    tables.push({
      title: "水管",
      columns: ["名稱", "最大流量（每秒立方公尺）", "發生時間（分）", "開始滿管（分）", "滿管多久（分）"],
      rows: run.data.conduits.map((c) => [
        conduits.get(c.id) ?? c.id,
        Number(num(c.max_flow_cms, 3)),
        minutes(c.max_flow_time_s),
        minutes(c.full_start_s),
        minutes(c.full_duration_s),
      ]),
    });
  }
  if (run.data.orifices.length > 0) {
    tables.push({
      title: "放流孔",
      columns: ["名稱", "最大流量（每秒立方公尺）", "發生時間（分）"],
      rows: run.data.orifices.map((o) => [
        orifices.get(o.id) ?? o.id,
        Number(num(o.max_flow_cms, 3)),
        minutes(o.max_flow_time_s),
      ]),
    });
  }
  return tables;
}

export function urbanSeries(run: UrbanRun): Table {
  const nodes = nodesOf(run).filter((n) => n.kind !== "outfall");
  const links = linksOf(run);
  const runoff = runoffSeries(run);
  return {
    title: "隨時間變化",
    columns: [
      "時間（分）",
      "雨量（毫米/小時）",
      "地面逕流（每秒立方公尺）",
      ...nodes.flatMap((n) => [`${n.name} 水深（公尺）`, `${n.name} 冒水（每秒立方公尺）`]),
      ...links.map((l) => `${l.name} 流量（每秒立方公尺）`),
    ],
    rows: run.data.times_s.map((t, i) => [
      Number(num(t / 60, 2)),
      run.data.rainfall_mm_per_h[i],
      runoff[i],
      ...nodes.flatMap((n) => [n.result.depth_m[i], n.result.flooding_cms[i]]),
      ...links.map((l) => l.flow_cms[i]),
    ]),
  };
}

export function riverTable(run: RiverRun, profileId: string): Table {
  const sections = sectionsOf(run, profileId);
  const flooded = new Set(floodedSections(sections).map((s) => s.id));
  return {
    title: "各斷面",
    columns: [
      "斷面",
      "離下游（公尺）",
      "水位（公尺）",
      "水深（公尺）",
      "流速（公尺/秒）",
      "水面寬（公尺）",
      "高出左岸（公尺）",
      "高出右岸（公尺）",
      "會不會淹",
    ],
    rows: sections.map((s) => [
      s.name,
      s.section.station_m,
      Number(num(s.result.water_level_m)),
      Number(num(s.result.max_depth_m)),
      Number(num(s.result.velocity_ms)),
      Number(num(s.result.top_width_m, 1)),
      Number(num(s.result.above_left_bank_m)),
      Number(num(s.result.above_right_bank_m)),
      flooded.has(s.id) ? "會" : "不會",
    ]),
  };
}

/** 開頭加 BOM，Excel 才會用正確的編碼打開中文。 */
export function toCsv(tables: Table[]): string {
  const cell = (value: string | number | null) => {
    if (value === null) return "";
    if (typeof value === "number") return String(value);
    // 名稱以這些符號開頭時，Excel 會當成公式執行
    const text = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
    return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  };
  const block = (t: Table) =>
    [...(tables.length > 1 ? [[t.title]] : []), t.columns, ...t.rows]
      .map((r) => r.map(cell).join(","))
      .join("\r\n");
  return `\uFEFF${tables.map(block).join("\r\n\r\n")}\r\n`;
}
