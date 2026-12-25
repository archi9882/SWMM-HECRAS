// 讀使用者的 CSV。台灣的 Excel 常存成 Big5，分隔也可能是分號或 Tab。

import type { RainSeries, SectionPoint } from "../../contracts/generated/contracts";

/** 訊息可以直接給使用者看。 */
export class CsvError extends Error {}

const MAX_BYTES = 5_000_000;

export async function readText(file: Blob): Promise<string> {
  if (file.size > MAX_BYTES) throw new CsvError("這個檔案太大了，請確認選對檔案。");
  return decode(await file.arrayBuffer());
}

export function decode(bytes: ArrayBuffer | Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("big5").decode(bytes);
  }
}

const rowsOf = (text: string) =>
  text
    .split(/\r\n|\n|\r/)
    .map((line) => line.split(/[,;\t]/).map((cell) => cell.trim().replace(/^"(.*)"$/, "$1")))
    .filter((cells) => cells.some((cell) => cell !== ""));

const toNumber = (cell: string | undefined) =>
  cell === undefined || cell === "" ? Number.NaN : Number(cell);

/** 第一列如果是標題就略過。其他列有問題時指出是第幾列。 */
function dataRows(text: string, valid: (cells: string[]) => boolean, expected: string) {
  const rows = rowsOf(text);
  const start = rows.length && !valid(rows[0]) ? 1 : 0;
  const body = rows.slice(start);
  const bad = body.findIndex((cells) => !valid(cells));
  if (bad >= 0) throw new CsvError(`第 ${bad + start + 1} 列看不懂。${expected}`);
  return body;
}

/** 兩欄：水平距離、高程。 */
export function parseSection(text: string): SectionPoint[] {
  const rows = dataRows(
    text,
    ([x, z]) => Number.isFinite(toNumber(x)) && Number.isFinite(toNumber(z)),
    "每一列要有兩個數字：水平距離、地面高程，單位都是公尺。",
  );
  if (rows.length < 3) throw new CsvError("至少要有 3 個點。");
  const points = rows.map(([x, z]) => ({ x_m: Number(x), z_m: Number(z) }));
  if (points.some((point, i) => i > 0 && point.x_m < points[i - 1].x_m))
    throw new CsvError("水平距離要由小到大排列，從左岸量到右岸。");
  return points;
}

/** 一欄（每段雨量）或兩欄（時間、該段雨量）。只有一欄時，每段的長度用 fallbackMin。 */
export function parseRain(text: string, fallbackMin: number): Omit<RainSeries, "label"> {
  const single = rowsOf(text).every((cells) => cells.filter((cell) => cell !== "").length <= 1);
  const rows = dataRows(
    text,
    (cells) =>
      single
        ? toNumber(cells[0]) >= 0
        : Number.isFinite(toMinutes(cells[0])) && toNumber(cells[1]) >= 0,
    single
      ? "每一列要有一個雨量，單位是毫米。"
      : "每一列要有時間和雨量，例如 10,2.5 或 08:10,2.5。雨量的單位是毫米。",
  );
  if (!rows.length) throw new CsvError("檔案裡沒有雨量。");
  const depths_mm = rows.map((cells) => Number(cells[single ? 0 : 1]));
  if (single || rows.length === 1)
    return { type: "series", interval_min: fallbackMin, depths_mm };

  const times = rows.map((cells) => toMinutes(cells[0]));
  // 只寫時刻的資料可能跨過午夜
  for (let i = 1; i < times.length; i += 1)
    if (rows[i][0].includes(":") && times[i] < 1440) while (times[i] <= times[i - 1]) times[i] += 1440;
  const interval_min = Math.round(times[1] - times[0]);
  const even = times.every((time, i) => i === 0 || Math.abs(time - times[i - 1] - interval_min) < 0.01);
  if (interval_min < 1 || !even)
    throw new CsvError("時間的間隔要一樣，而且至少 1 分鐘。沒有下雨的時段請填 0。");
  return { type: "series", interval_min, depths_mm };
}

/** 分鐘數、08:10，或 2026/12/25 08:10。 */
function toMinutes(cell: string): number {
  const plain = toNumber(cell);
  if (Number.isFinite(plain)) return plain;
  const clock = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(cell);
  if (clock) return Number(clock[1]) * 60 + Number(clock[2]);
  const full = /^(\d{4})[/-](\d{1,2})[/-](\d{1,2})[ T](\d{1,2}):(\d{2})(?::\d{2})?$/.exec(cell);
  if (!full) return Number.NaN;
  const [, year, month, day, hour, minute] = full.map(Number);
  return Date.UTC(year, month - 1, day, hour, minute) / 60_000;
}
