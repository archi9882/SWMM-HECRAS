/** 從 0 開始、好讀的刻度。 */
export function ticks(max: number, count = 4): number[] {
  if (!(max > 0)) return [0, 1];
  const raw = max / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= raw * 0.999)!;
  const last = Math.ceil(max / step - 1e-9);
  return Array.from({ length: last + 1 }, (_, i) => Number((i * step).toPrecision(10)));
}

/** 介於兩個高程之間的刻度，不一定從 0 開始。 */
export function levelTicks(min: number, max: number, count = 4): number[] {
  const [, step] = ticks(max - min, count);
  const list: number[] = [];
  for (let i = Math.ceil(min / step); i * step <= max; i++) list.push(Number((i * step).toPrecision(10)));
  return list;
}

export function minuteTicks(max: number): number[] {
  const step = [5, 10, 15, 30, 60, 120, 180, 360, 720, 1440].find((s) => max / s <= 7) ?? max / 6;
  const list: number[] = [];
  for (let m = 0; m <= max + 1e-9; m += step) list.push(m);
  return list;
}

export type Point = readonly [number, number];

export function path(points: Point[], close = false): string {
  if (points.length === 0) return "";
  return `M${points.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join("L")}${close ? "Z" : ""}`;
}

/** 某個時間最接近的那一筆。times 由小到大。 */
export function nearest(times: number[], t: number): number {
  let low = 0;
  let high = times.length - 1;
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if (times[middle] <= t) low = middle;
    else high = middle;
  }
  return Math.abs(times[high] - t) < Math.abs(times[low] - t) ? high : low;
}
