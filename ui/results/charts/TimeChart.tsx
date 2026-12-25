import type { PointerEvent, Ref } from "react";
import { cx } from "../../components";
import { num } from "../format";
import styles from "./charts.module.css";
import type { LineKind } from "./Legend";
import { minuteTicks, nearest, path, type Point, ticks } from "./scale";

export interface Series {
  kind: Extract<LineKind, "main" | "previous" | "limit" | "inflow">;
  label: string;
  times_s: number[];
  values: number[];
}

export interface TimeChartProps {
  ref?: Ref<SVGSVGElement>;
  label: string;
  series: Series[];
  /** 水平參考線，例如地面。 */
  line?: { value: number; label: string };
  rain?: { times_s: number[]; mm_per_h: number[] };
  time_s: number;
  onTime(time_s: number): void;
  /** 放在較寬的卡片裡，讓字不要被放得太大。 */
  wide?: boolean;
}

const LEFT = 52;

export function TimeChart({ ref, label, series, line, rain, time_s, onTime, wide }: TimeChartProps) {
  const W = wide ? 900 : 640;
  const RIGHT = W - 16;
  const end = Math.max(60, ...series.map((s) => s.times_s.at(-1) ?? 0));
  const top = rain ? 84 : 26;
  const bottom = top + 170;
  const H = bottom + 34;
  const scale = ticks(Math.max(line?.value ?? 0, ...series.flatMap((s) => s.values)));
  const max = scale.at(-1)!;
  const x = (t: number) => LEFT + ((RIGHT - LEFT) * t) / end;
  const y = (v: number) => bottom - ((bottom - top) * v) / max;
  const digits = max < 0.05 ? 3 : max < 1 ? 2 : 1;

  const move = (event: PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const at = ((event.clientX - box.left) / box.width) * W;
    onTime(Math.min(end, Math.max(0, ((at - LEFT) / (RIGHT - LEFT)) * end)));
  };

  return (
    <svg
      ref={ref}
      role="img"
      aria-label={label}
      viewBox={`0 0 ${W} ${H}`}
      className={styles.svg}
      onPointerMove={move}
      onPointerDown={move}
    >
      {rain && <Rain rain={rain} x={x} end={end} />}
      {scale.map((v) => (
        <g key={v}>
          <path d={`M${LEFT} ${y(v)}H${RIGHT}`} className={v === 0 ? styles.axis : styles.grid} />
          <text x={LEFT - 8} y={y(v) + 5} textAnchor="end" className={styles.minor}>
            {num(v, digits)}
          </text>
        </g>
      ))}
      {minuteTicks(end / 60).map((m) => (
        <text key={m} x={x(m * 60)} y={bottom + 22} textAnchor="middle" className={styles.minor}>
          {num(m, 0)}
        </text>
      ))}
      <text x={LEFT - 8} y={bottom + 22} textAnchor="end" className={styles.minor}>
        分鐘
      </text>
      <path d={`M${x(time_s)} ${top - 6}V${bottom}`} className={styles.cursor} data-screen-only />
      {line && (
        <>
          <path d={`M${LEFT} ${y(line.value)}H${RIGHT}`} className={styles.edge} />
          <text
            x={RIGHT}
            y={y(line.value) - 7}
            textAnchor="end"
            className={cx(styles.strong, styles.halo)}
          >
            {line.label}
          </text>
        </>
      )}
      {series.map((s) => (
        <path
          key={s.label}
          d={path(s.times_s.map((t, i): Point => [x(t), y(s.values[i])]))}
          className={styles[s.kind]}
        />
      ))}
      {series.map((s) => {
        if (time_s > (s.times_s.at(-1) ?? 0) + 1) return null;
        const i = nearest(s.times_s, time_s);
        return (
          <circle
            key={s.label}
            cx={x(s.times_s[i])}
            cy={y(s.values[i])}
            r="5"
            className={cx(styles.dot, styles[s.kind])}
            data-screen-only
          />
        );
      })}
    </svg>
  );
}

/** 雨量放在上方另一格，用自己的刻度。 */
function Rain({
  rain,
  x,
  end,
}: {
  rain: NonNullable<TimeChartProps["rain"]>;
  x(t: number): number;
  end: number;
}) {
  const [top, height] = [26, 36];
  const max = Math.max(0, ...rain.mm_per_h);
  const points: Point[] = [[x(0), top + height]];
  // 每一筆是到這個時刻為止的那一段雨
  rain.times_s.forEach((t, i) => {
    const y = top + height - (max > 0 ? (height * rain.mm_per_h[i]) / max : 0);
    points.push([x(i === 0 ? 0 : rain.times_s[i - 1]), y], [x(t), y]);
  });
  points.push([x(rain.times_s.at(-1) ?? 0), top + height]);
  return (
    <g>
      <path d={path(points, true)} className={styles.rain} />
      <path d={`M${x(0)} ${top + height}H${x(end)}`} className={styles.axis} />
      <text x={x(0)} y={top - 9} className={styles.minor}>
        雨量，最大每小時 {num(max, 0)} 毫米
      </text>
    </g>
  );
}
