import { type PointerEvent, useState } from "react";
import type { CrossSection } from "../../../contracts/generated/contracts";
import { cx } from "../../components";
import styles from "../canvas.module.css";
import { round } from "../project";
import { useSize } from "../useSize";
import { bankLevel, isBank, movePoint } from "./ops";

export interface SectionDrawingProps {
  section: CrossSection;
  point: number | null;
  onPoint(index: number | null): void;
  onMove(index: number, x: number, z: number): void;
}

const PAD = { left: 60, right: 30, top: 46, bottom: 34 };

/** 把河橫切一刀的樣子。拖拉圓點可以改地形。 */
export function SectionDrawing({ section, point, onPoint, onMove }: SectionDrawingProps) {
  const [ref, size] = useSize<SVGSVGElement>();
  const [drag, setDrag] = useState<{ index: number; x: number; z: number; moved: boolean } | null>(
    null,
  );

  // 比例尺用拖拉前的形狀，拖的時候畫面才不會跟著縮放
  const { points } = section;
  const xs = points.map((p) => p.x_m);
  const zs = points.map((p) => p.z_m);
  const [left, right] = [Math.min(...xs), Math.max(...xs)];
  const [low, high] = [Math.min(...zs), Math.max(...zs)];
  const spanX = Math.max(right - left, 0.5);
  const spanZ = Math.max(high - low, 0.5);
  const width = size.width - PAD.left - PAD.right;
  const height = size.height - PAD.top - PAD.bottom;
  const px = (x: number) => PAD.left + ((x - left) / spanX) * width;
  const py = (z: number) => PAD.top + ((high - z) / spanZ) * height;

  const shown = drag?.moved ? structuredClone(section) : section;
  if (drag?.moved) movePoint(shown, drag.index, drag.x, drag.z);

  const at = (event: PointerEvent) => {
    const box = ref.current!.getBoundingClientRect();
    return {
      x: left + ((event.clientX - box.left - PAD.left) / width) * spanX,
      z: high - ((event.clientY - box.top - PAD.top) / height) * spanZ,
    };
  };

  const ground = shown.points.map((p, i) => `${i ? "L" : "M"}${px(p.x_m)} ${py(p.z_m)}`).join("");
  const banks = [
    { label: "左岸", x: shown.left_bank_x_m, z: bankLevel(shown, "left") },
    { label: "右岸", x: shown.right_bank_x_m, z: bankLevel(shown, "right") },
  ].filter((bank) => Number.isFinite(bank.z));
  const active = drag?.index ?? point;

  return (
    <svg
      ref={ref}
      className={styles.section}
      aria-label={`${section.name}的形狀，面向下游`}
      onPointerDown={() => onPoint(null)}
      onPointerMove={(event) => drag && setDrag({ ...drag, ...at(event), moved: true })}
      onPointerUp={() => {
        if (drag?.moved) onMove(drag.index, drag.x, drag.z);
        setDrag(null);
      }}
      onPointerCancel={() => setDrag(null)}
    >
      {[0, 0.5, 1].map((part) => {
        const level = low + spanZ * part;
        return (
          <g key={part}>
            <path
              d={`M${PAD.left} ${py(level)}H${size.width - PAD.right}`}
              stroke="var(--draw-grid)"
            />
            <text className={styles.axis} x={PAD.left - 8} y={py(level) + 4} textAnchor="end">
              {round(level, 1)}
            </text>
          </g>
        );
      })}
      <text className={styles.axis} x="10" y="20">
        高度（公尺）
      </text>
      <path
        d={`${ground}V${size.height}H${px(shown.points[0].x_m)}Z`}
        fill="url(#hatch-loam)"
      />
      <path d={ground} fill="none" stroke="var(--draw-ink)" strokeWidth="2.5" />
      {banks.map((bank) => (
        <g key={bank.label}>
          <path
            d={`M${px(bank.x)} ${py(bank.z) - 12}V${py(bank.z) - 26}`}
            stroke="var(--draw-ink)"
            strokeWidth="1.5"
          />
          <text className={styles.label} x={px(bank.x)} y={py(bank.z) - 32}>
            {bank.label}
          </text>
        </g>
      ))}
      {shown.points.map((p, index) => {
        const { left: isLeft, right: isRight } = isBank(shown, index);
        return (
          <g
            key={index}
            role="button"
            tabIndex={0}
            aria-label={`第 ${index + 1} 點${isLeft ? "，左岸" : isRight ? "，右岸" : ""}：離左邊 ${p.x_m} 公尺，高 ${p.z_m} 公尺`}
            aria-pressed={active === index}
            className={cx(styles.item, active === index && styles.selected)}
            style={{ cursor: "move" }}
            onPointerDown={(event) => {
              event.stopPropagation();
              ref.current!.setPointerCapture(event.pointerId);
              onPoint(index);
              setDrag({ index, x: p.x_m, z: p.z_m, moved: false });
            }}
            onKeyDown={(event) => {
              const step = {
                ArrowLeft: [-0.5, 0],
                ArrowRight: [0.5, 0],
                ArrowUp: [0, 0.1],
                ArrowDown: [0, -0.1],
              }[event.key];
              if (event.key === "Enter" || event.key === " ") onPoint(index);
              else if (step) onMove(index, p.x_m + step[0], p.z_m + step[1]);
              else return;
              event.preventDefault();
            }}
          >
            <circle cx={px(p.x_m)} cy={py(p.z_m)} r="16" fill="transparent" />
            <circle
              className={styles.outline}
              cx={px(p.x_m)}
              cy={py(p.z_m)}
              r={isLeft || isRight ? 8 : 6}
              fill="var(--draw-node)"
            />
          </g>
        );
      })}
      <text className={styles.axis} x={px(left)} y={size.height - 10}>
        左邊
      </text>
      <text className={styles.axis} x={px(right)} y={size.height - 10} textAnchor="end">
        寬 {round(spanX, 1)} 公尺
      </text>
    </svg>
  );
}
