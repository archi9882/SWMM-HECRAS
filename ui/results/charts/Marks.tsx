import { cx } from "../../components";
import { num } from "../format";
import styles from "./charts.module.css";
import { levelTicks } from "./scale";

/** 左側的高程尺：主刻度有數字和橫線，中間加一格短刻度。 */
export function LevelRule({
  low,
  high,
  x,
  right,
  y,
}: {
  low: number;
  high: number;
  x: number;
  right: number;
  y(m: number): number;
}) {
  const major = levelTicks(low, high);
  const step = major.length > 1 ? major[1] - major[0] : 1;
  const digits = step < 0.1 ? 2 : step < 1 ? 1 : 0;
  return (
    <g>
      {major.map((m) => (
        <g key={m}>
          <path d={`M${x} ${y(m)}H${right}`} className={styles.grid} />
          <path d={`M${x} ${y(m)}h14`} className={styles.rule} />
          {m + step / 2 <= high && (
            <path d={`M${x} ${y(m + step / 2)}h8`} className={styles.rule} />
          )}
          <text x={x - 8} y={y(m) + 5} textAnchor="end" className={styles.minor}>
            {num(m, digits)}
          </text>
        </g>
      ))}
    </g>
  );
}

/** 用引線標在物件上方的名稱。 */
export function Flag({
  x,
  y,
  name,
  strong,
  alert,
}: {
  x: number;
  y: number;
  name: string;
  strong?: boolean;
  /** 名稱下方的紅字，例如「冒水中」。 */
  alert?: string;
}) {
  const top = y - (alert ? 43 : 24);
  return (
    <g>
      <path d={`M${x} ${y}V${top - 13}`} className={styles.flag} />
      <text x={x + 8} y={top} className={cx(styles.halo, strong && styles.strong)}>
        {name}
      </text>
      {alert && (
        <text x={x + 8} y={top + 19} className={cx(styles.halo, styles.alertText)}>
          {alert}
        </text>
      )}
    </g>
  );
}

/** 有框的標籤，壓在底紋上也看得清楚。y 是文字的基線。 */
export function Tag({ x, y, text }: { x: number; y: number; text: string }) {
  // 中文字約和字級同寬，數字和標點約一半
  const width = [...text].reduce((sum, c) => sum + (c.charCodeAt(0) > 0xff ? 14 : 8), 18);
  return (
    <g>
      <rect x={x - width / 2} y={y - 17} width={width} height="24" className={styles.tag} />
      <text x={x} y={y} textAnchor="middle" className={styles.small}>
        {text}
      </text>
    </g>
  );
}
