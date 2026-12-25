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
  const digits = cms >= 10 ? 1 : cms >= 1 ? 2 : 3;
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

/** 名稱常以數字開頭或結尾，例如「3 號水管」，和前後的中文之間補一個空格。 */
export function spaced(text: string): string {
  return text
    .replace(/([\u4e00-\u9fff])([0-9A-Za-z])/g, "$1 $2")
    .replace(/([0-9A-Za-z%])([\u4e00-\u9fff])/g, "$1 $2");
}

/** 只差在名稱的假設合併成一句，例如「斷面 1」等 6 處。 */
export function mergeLabels(labels: string[]): string[] {
  const groups = new Map<string, string[]>();
  for (const label of labels) {
    const [, name = "", rest = label] = /^「([^」]+)」(.+)$/.exec(label) ?? [];
    groups.set(rest, [...(groups.get(rest) ?? []), name]);
  }
  return [...groups].map(([rest, who]) => {
    if (who.length > 1 && who[0]) return `「${who[0]}」等 ${who.length} 處${rest}`;
    return who[0] ? `「${who[0]}」${rest}` : rest;
  });
}
