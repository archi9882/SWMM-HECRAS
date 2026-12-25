import type { Ref } from "react";
import type { CrossSection } from "../../../contracts/generated/contracts";
import { cx } from "../../components";
import { num } from "../format";
import type { SectionView } from "../river";
import styles from "./charts.module.css";
import { levelTicks, path, type Point } from "./scale";

const W = 820;
const LEFT = 56;
const RIGHT = W - 20;

/** 水面以下、河床以上的範圍。沒有水的地方高度是 0。 */
function wet(section: CrossSection, level: number): Point[] {
  const bed: Point[] = [];
  section.points.forEach((p, i) => {
    const prior = section.points[i - 1];
    if (prior && prior.z_m < level !== p.z_m < level && prior.z_m !== p.z_m) {
      const f = (level - prior.z_m) / (p.z_m - prior.z_m);
      bed.push([prior.x_m + f * (p.x_m - prior.x_m), level]);
    }
    bed.push([p.x_m, Math.min(p.z_m, level)]);
  });
  return bed;
}

export function SectionChart({
  ref,
  view,
  old,
  oldLabel,
}: {
  ref?: Ref<SVGSVGElement>;
  view: SectionView;
  /** 要比較的那一次，畫成虛線。 */
  old: SectionView | null;
  oldLabel: string;
}) {
  const [H, TOP, BOTTOM] = [300, 40, 262];
  const all = [...view.section.points, ...(old?.section.points ?? [])];
  const levels = [view.result.water_level_m, ...(old ? [old.result.water_level_m] : [])];
  const [x0, x1] = [Math.min(...all.map((p) => p.x_m)), Math.max(...all.map((p) => p.x_m))];
  const low = Math.min(...all.map((p) => p.z_m));
  // 兩端的高牆不用全部畫出來，看得到岸和水面就好
  const high = Math.min(
    Math.max(...all.map((p) => p.z_m), ...levels),
    Math.max(view.left_bank_m, view.right_bank_m, ...levels) + 1.2,
  );
  const x = (m: number) => LEFT + ((RIGHT - LEFT) * (m - x0)) / Math.max(x1 - x0, 0.1);
  const y = (m: number) =>
    Math.max(TOP - 14, BOTTOM - ((BOTTOM - TOP) * (m - low)) / Math.max(high - low, 0.1));
  const line = (section: CrossSection) => section.points.map((p): Point => [x(p.x_m), y(p.z_m)]);
  const ground = line(view.section);
  const level = view.result.water_level_m;
  const water = wet(view.section, level).map(([a, b]): Point => [x(a), y(b)]);
  const banks = [
    { name: "左岸", at: view.section.left_bank_x_m, top: view.left_bank_m, over: view.result.above_left_bank_m },
    { name: "右岸", at: view.section.right_bank_x_m, top: view.right_bank_m, over: view.result.above_right_bank_m },
  ];
  return (
    <svg
      ref={ref}
      role="img"
      aria-label={`${view.name}的橫剖面，水位 ${num(level)} 公尺${old ? `，${oldLabel} ${num(old.result.water_level_m)} 公尺` : ""}`}
      viewBox={`0 0 ${W} ${H}`}
      className={styles.svg}
    >
      <rect width={W} height={H} className={styles.sky} />
      <path d={path(water, true)} className={styles.water} />
      <path d={path([...ground, [x(x1), H], [x(x0), H]], true)} className={styles.ground} />
      <path d={path(ground)} className={styles.groundLine} />
      <WetLine points={water} level={y(level)} />
      {old && (
        <>
          {JSON.stringify(old.section.points) !== JSON.stringify(view.section.points) && (
            <path d={path(line(old.section))} className={styles.previous} />
          )}
          <path
            d={`M${x(old.section.left_bank_x_m)} ${y(old.result.water_level_m)}H${x(old.section.right_bank_x_m)}`}
            className={styles.previous}
          />
        </>
      )}
      {banks.map((bank) => (
        <g key={bank.name}>
          <circle cx={x(bank.at)} cy={y(bank.top)} r="5" className={bank.over > 0 ? styles.alert : styles.surfaceLine} />
          <text
            x={x(bank.at)}
            y={y(Math.max(bank.top, bank.over > 0 ? level : bank.top)) - 14}
            textAnchor="middle"
            className={cx(styles.halo, bank.over > 0 && styles.strong)}
          >
            {bank.name}
            {bank.over > 0 && "，淹過"}
          </text>
        </g>
      ))}
      {levelTicks(low, high).map((m) => (
        <text key={m} x={LEFT - 8} y={y(m) + 5} textAnchor="end" className={cx(styles.minor, styles.halo)}>
          {num(m, 1)}
        </text>
      ))}
      <text
        x={(x(view.section.left_bank_x_m) + x(view.section.right_bank_x_m)) / 2}
        y={(y(level) + y(view.bed_m)) / 2 + 5}
        textAnchor="middle"
        className={styles.strong}
      >
        水深 {num(view.result.max_depth_m)} 公尺
      </text>
      <text x={RIGHT} y={H - 12} textAnchor="end">
        寬 {num(x1 - x0, 0)} 公尺，面向下游
      </text>
    </svg>
  );
}

/** 只在有水的地方畫水面線。 */
function WetLine({ points, level }: { points: Point[]; level: number }) {
  const parts: string[] = [];
  points.forEach(([x, y], i) => {
    const prior = points[i - 1];
    if (prior && (y > level + 0.05 || prior[1] > level + 0.05)) {
      parts.push(`M${prior[0].toFixed(1)} ${level.toFixed(1)}H${x.toFixed(1)}`);
    }
  });
  return <path d={parts.join("")} className={styles.surfaceLine} />;
}

export function RiverProfile({
  ref,
  sections,
  old,
  selectedId,
  onSelect,
}: {
  ref?: Ref<SVGSVGElement>;
  sections: SectionView[];
  old: SectionView[] | null;
  selectedId: string;
  onSelect(id: string): void;
}) {
  const [H, TOP, BOTTOM] = [280, 40, 226];
  const far = sections[0].section.station_m;
  const near = sections.at(-1)!.section.station_m;
  // 上游在左，水往右流
  const x = (station: number) =>
    LEFT + 24 + ((RIGHT - LEFT - 60) * (far - station)) / Math.max(far - near, 1);
  const heights = sections.flatMap((s) => [s.left_bank_m, s.right_bank_m, s.result.water_level_m]);
  const low = Math.min(...sections.map((s) => s.bed_m), ...(old ?? []).map((s) => s.bed_m));
  const high = Math.max(...heights, ...(old ?? []).map((s) => s.result.water_level_m));
  const y = (m: number) => BOTTOM - ((BOTTOM - TOP) * (m - low)) / Math.max(high - low, 0.1);
  const line = (list: SectionView[], value: (s: SectionView) => number) =>
    path(list.map((s): Point => [x(s.section.station_m), y(value(s))]));
  const points = (value: (s: SectionView) => number) =>
    sections.map((s): Point => [x(s.section.station_m), y(value(s))]);
  const [a, b] = [x(far), x(near)];
  // 名稱太擠時只標選到的和會淹的
  const roomy = sections.length <= 8;

  return (
    <svg
      ref={ref}
      role="img"
      aria-label={`河道縱剖面，從${sections[0].name}到${sections.at(-1)!.name}`}
      viewBox={`0 0 ${W} ${H}`}
      className={styles.svg}
    >
      <rect width={W} height={H} className={styles.sky} />
      <path
        d={path([...points((s) => s.result.water_level_m), ...points((s) => s.bed_m).reverse()], true)}
        className={styles.water}
      />
      <path d={path([...points((s) => s.bed_m), [b, H], [a, H]], true)} className={styles.ground} />
      <path d={line(sections, (s) => s.bed_m)} className={styles.groundLine} />
      <path d={line(sections, (s) => s.left_bank_m)} className={styles.leftBank} />
      <path d={line(sections, (s) => s.right_bank_m)} className={styles.rightBank} />
      <path d={line(sections, (s) => s.result.water_level_m)} className={styles.surfaceLine} />
      {old && <path d={line(old, (s) => s.result.water_level_m)} className={styles.previous} />}
      {levelTicks(low, high).map((m) => (
        <text key={m} x={LEFT + 10} y={y(m) + 5} textAnchor="end" className={styles.minor}>
          {num(m, 1)}
        </text>
      ))}
      {sections.map((s) => {
        const at = x(s.section.station_m);
        const over = Math.max(s.result.above_left_bank_m, s.result.above_right_bank_m) > 0;
        const top = y(s.result.water_level_m);
        const selected = s.id === selectedId;
        return (
          <g key={s.id}>
            {selected && <rect x={at - 14} y={TOP - 34} width="28" height={H - TOP + 34} className={styles.selected} data-screen-only />}
            {over && (
              <>
                <path d={`M${at} ${top - 3}l-8 -13h16Z`} className={styles.alert} />
                <text x={at} y={top - 21} textAnchor="middle" className={cx(styles.minor, styles.strong)}>
                  會淹
                </text>
              </>
            )}
            {(roomy || selected) && (
              <text x={at} y={H - 14} textAnchor="middle" className={cx(selected && styles.strong)}>
                {s.name}
              </text>
            )}
            <rect
              x={at - Math.min(50, (RIGHT - LEFT) / sections.length / 2)}
              y="0"
              width={Math.min(100, (RIGHT - LEFT) / sections.length)}
              height={H}
              className={styles.hit}
              onClick={() => onSelect(s.id)}
              data-screen-only
            />
          </g>
        );
      })}
    </svg>
  );
}

