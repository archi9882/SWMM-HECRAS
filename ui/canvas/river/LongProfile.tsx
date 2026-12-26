import { type PointerEvent, useState } from "react";
import type { Issue, Reach } from "../../../contracts/generated/contracts";
import { cx } from "../../components";
import styles from "../canvas.module.css";
import { round } from "../project";
import { useSize } from "../useSize";
import { bankLevel, lowest, stationRange } from "./ops";

export interface LongProfileProps {
  reach: Reach;
  selectedId: string;
  issues: Issue[] | null;
  onSelect(id: string): void;
  onMove(id: string, station: number): void;
}

const PAD = { left: 96, right: 84, top: 40, bottom: 34 };

/** 從上游看到下游的側面圖。左右拖拉斷面可以改位置。 */
export function LongProfile({ reach, selectedId, issues, onSelect, onMove }: LongProfileProps) {
  const [ref, size] = useSize<SVGSVGElement>();
  const [drag, setDrag] = useState<{ index: number; startX: number; station: number } | null>(null);

  const { sections } = reach;
  const first = sections[0].station_m;
  const last = sections[sections.length - 1].station_m;
  const span = Math.max(first - last, 1);
  const width = size.width - PAD.left - PAD.right;
  // 拖拉時先只移動畫面上的線
  const stations = sections.map((section, index) =>
    drag?.index === index ? drag.station : section.station_m,
  );
  const x = (station: number) => PAD.left + ((first - station) / span) * width;

  const beds = sections.map(lowest);
  const lefts = sections.map((section) => bankLevel(section, "left"));
  const rights = sections.map((section) => bankLevel(section, "right"));
  const levels = [...beds, ...lefts, ...rights].filter(Number.isFinite);
  const [low, high] = [Math.min(...levels), Math.max(...levels)];
  const y = (level: number) =>
    size.height - PAD.bottom - ((level - low) / Math.max(high - low, 0.5)) * (size.height - PAD.top - PAD.bottom);
  const line = (values: number[]) =>
    values
      .map((value, i) => `${i ? "L" : "M"}${x(stations[i])} ${y(Number.isFinite(value) ? value : beds[i])}`)
      .join("");
  const base = size.height;

  const stationAt = (event: PointerEvent, index: number, startX: number) => {
    const [min, max] = stationRange(reach, index);
    const moved = sections[index].station_m - ((event.clientX - startX) / width) * span;
    return round(Math.min(Math.max(moved, min), max), 0);
  };

  return (
    <svg
      ref={ref}
      className={styles.profile}
      aria-label="河道側面圖"
      onPointerMove={(event) =>
        drag && setDrag({ ...drag, station: stationAt(event, drag.index, drag.startX) })
      }
      onPointerUp={(event) => {
        if (!drag) return;
        setDrag(null);
        const id = sections[drag.index].id;
        if (Math.abs(event.clientX - drag.startX) > 4) onMove(id, drag.station);
        onSelect(id);
      }}
      onPointerCancel={() => setDrag(null)}
    >
      <path
        d={`${line(beds)}L${x(stations[stations.length - 1])} ${base}L${x(stations[0])} ${base}Z`}
        fill="var(--draw-ground)"
      />
      <path d={line(beds)} fill="none" stroke="var(--draw-ink)" strokeWidth="2.5" />
      <path d={line(lefts)} fill="none" stroke="var(--draw-ink-muted)" strokeWidth="1.5" strokeDasharray="7 5" />
      <path d={line(rights)} fill="none" stroke="var(--draw-ink-muted)" strokeWidth="1.5" strokeDasharray="2 4" />
      <text className={styles.axis} x={PAD.left - 8} y={y(lefts[0]) + 4} textAnchor="end">
        岸頂
      </text>
      <text className={styles.axis} x={PAD.left - 8} y={y(beds[0]) + 4} textAnchor="end">
        河底
      </text>
      <text className={styles.axis} x="12" y="20">
        上游
      </text>
      <text className={styles.axis} x={size.width - 12} y="20" textAnchor="end">
        下游
      </text>
      {sections.map((section, index) => {
        const at = x(stations[index]);
        const selected = section.id === selectedId;
        // 斷面很多時只標出放得下的名稱
        const roomy = width / sections.length > 64 || selected;
        return (
          <g
            key={section.id}
            role="button"
            tabIndex={0}
            aria-label={`${section.name}，離最下游 ${stations[index]} 公尺`}
            aria-pressed={selected}
            className={cx(
              styles.item,
              selected && styles.selected,
              issues?.some((i) => i.target?.kind === "section" && i.target.id === section.id) &&
                styles.problem,
            )}
            style={{ cursor: "ew-resize" }}
            onPointerDown={(event) => {
              ref.current!.setPointerCapture(event.pointerId);
              setDrag({ index, startX: event.clientX, station: section.station_m });
            }}
            onKeyDown={(event) => {
              const step = { ArrowLeft: 5, ArrowRight: -5 }[event.key];
              if (event.key === "Enter" || event.key === " ") onSelect(section.id);
              else if (step) onMove(section.id, section.station_m + step);
              else return;
              event.preventDefault();
            }}
          >
            <rect x={at - 16} y={0} width="32" height={size.height} fill="transparent" />
            <path className={styles.outline} d={`M${at} 26V${size.height - 24}`} />
            {roomy && (
              <text x={at} y={20}>
                {section.name}
              </text>
            )}
            {roomy && (
              <text x={at} y={size.height - 8}>
                {round(stations[index], 1)} 公尺
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}
