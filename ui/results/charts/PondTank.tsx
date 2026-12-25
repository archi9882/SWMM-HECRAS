import type { Ref } from "react";
import { Hatches } from "../../components";
import { num } from "../format";
import type { UrbanRun } from "../types";
import { linksOf, type PondView } from "../urban";
import styles from "./charts.module.css";
import { LevelRule, Tag } from "./Marks";

const [W, H, TOP, BOTTOM, LEFT, RIGHT] = [820, 276, 50, 222, 210, 620];

/** 池子的側面，水位跟著時間變。 */
export function PondTank({
  ref,
  run,
  pond,
  index,
}: {
  ref?: Ref<SVGSVGElement>;
  run: UrbanRun;
  pond: PondView;
  index: number;
}) {
  const node = run.data.nodes.find((n) => n.id === pond.id)!;
  const y = (depth: number) => BOTTOM - ((BOTTOM - TOP) * depth) / pond.depth_m;
  const depth = Math.min(node.depth_m[index], pond.depth_m);
  const flooding = node.flooding_cms[index] > 0;
  const holes = linksOf(run).filter((l) => l.from_id === pond.id);
  const bottom = run.model.ponds.find((p) => p.id === pond.id)!.invert_m;
  const water = y(depth);
  return (
    <svg
      ref={ref}
      role="img"
      aria-label={`${pond.name}的側面，目前水深 ${num(depth)} 公尺`}
      viewBox={`0 0 ${W} ${H}`}
      className={styles.svg}
    >
      <Hatches />
      <rect width={W} height={H} className={styles.sky} />
      <LevelRule low={0} high={pond.depth_m} x={LEFT - 60} right={RIGHT} y={y} />
      <path
        d={`M${LEFT - 60} ${TOP}H${LEFT}V${BOTTOM}H${RIGHT}V${TOP}H${W}V${H}H${LEFT - 60}Z`}
        className={styles.ground}
      />
      <rect x={LEFT} y={water} width={RIGHT - LEFT} height={BOTTOM - water} className={styles.water} />
      {flooding && (
        <path
          d={`M${LEFT - 60} ${TOP + 1}Q${(LEFT + RIGHT) / 2} ${TOP - 44} ${RIGHT + 60} ${TOP + 1}Z`}
          className={styles.flood}
        />
      )}
      {holes.map((hole) => {
        const base = y(hole.from_m - bottom);
        // 小孔也要看得到
        const height = Math.max(8, y(0) - y(hole.height_m));
        const wet = Math.min(height, Math.max(0, base - water));
        return (
          <g key={hole.id}>
            <rect x={RIGHT} y={base - height} width={W - RIGHT} height={height} className={styles.pipe} />
            {hole.flow_cms[index] > 1e-5 && (
              <rect x={RIGHT} y={base - wet} width={W - RIGHT} height={wet} className={styles.water} />
            )}
            <Tag
              x={(RIGHT + W) / 2}
              y={base - height - 16}
              text={`${hole.name}，${num(hole.height_m * 100, 0)} 公分`}
            />
          </g>
        );
      })}
      <path d={`M${LEFT - 60} ${TOP}H${LEFT}V${BOTTOM}H${RIGHT}V${TOP}H${W}`} className={styles.groundLine} />
      <Tag
        x={(LEFT + RIGHT) / 2 + 20}
        y={Math.min(water + 30, BOTTOM - 14)}
        text={`水深 ${num(depth)} 公尺${flooding ? "，溢出中" : ""}`}
      />
      <Tag
        x={(LEFT + RIGHT) / 2}
        y={H - 14}
        text={`${pond.name}，底面積 ${num(pond.area_m2, 0)} 平方公尺`}
      />
    </svg>
  );
}

/** 開發前、沒有池子、有池子的最大流量。 */
export function PeakBars({ ref, pond }: { ref?: Ref<SVGSVGElement>; pond: PondView }) {
  const bars = [
    ...(pond.limit === null
      ? []
      : [{ label: "開發前", value: pond.limit, className: styles.barBefore }]),
    { label: "開發後，沒有池子", value: pond.peak_in, className: styles.barWithout },
    { label: "開發後，有池子", value: pond.peak_out, className: styles.bar },
  ];
  const max = Math.max(...bars.map((b) => b.value), 1e-9);
  const height = bars.length * 58 + 6;
  return (
    <svg
      ref={ref}
      role="img"
      aria-label={bars.map((b) => `${b.label}每秒 ${num(b.value, 3)} 立方公尺`).join("，")}
      viewBox={`0 0 420 ${height}`}
      className={styles.svg}
    >
      {bars.map((bar, i) => {
        const width = Math.max(4, (310 * bar.value) / max);
        const top = i * 58 + 28;
        return (
          <g key={bar.label}>
            <text x="0" y={top - 9}>
              {bar.label}
            </text>
            <path
              d={`M0 ${top}H${width}V${top + 18}H0Z`}
              className={bar.className}
            />
            <text x={width + 10} y={top + 15} className={styles.strong}>
              {num(bar.value, 3)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
