/** 四捨五入並去掉結尾的 0。 */
export function num(value: number, digits = 2): string {
  const text = value.toFixed(digits);
  const trimmed = text.includes(".") ? text.replace(/\.?0+$/, "") : text;
  return trimmed === "-0" ? "0" : trimmed;
}

/** 不到 1 公尺時用公分，比較好想像。 */
export function length(m: number): string {
  const cm = Math.round(Math.abs(m) * 100);
  if (cm === 0) return "不到 1 公分";
  return cm < 100 ? `${cm} 公分` : `${num(Math.abs(m))} 公尺`;
}

export function volume(m3: number): string {
  if (m3 < 1) return "不到 1 立方公尺";
  const digits = m3 < 10 ? 1 : 0;
  return `約 ${Number(num(m3, digits)).toLocaleString("en-US")} 立方公尺`;
}

export function flow(cms: number): string {
  const digits = cms >= 10 ? 1 : cms >= 0.1 ? 2 : 3;
  return `每秒 ${num(cms, digits)} 立方公尺`;
}

export function minute(seconds: number): string {
  return `第 ${Math.round(seconds / 60)} 分鐘`;
}

export function duration(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  if (minutes < 1) return "不到 1 分鐘";
  if (minutes < 60) return `${minutes} 分鐘`;
  const rest = minutes % 60;
  return `${Math.floor(minutes / 60)} 小時${rest ? ` ${rest} 分鐘` : ""}`;
}

/** 「甲、乙、丙等 5 個人孔」。 */
export function names(list: string[], unit: string): string {
  const shown = list.slice(0, 3).join("、");
  return list.length > 3 ? `${shown}等 ${list.length} ${unit}` : shown;
}
