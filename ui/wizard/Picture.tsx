// 跟著答案變化的示意圖。只表達大小關係，不畫計算結果，免得被當成答案。

import type { ReactNode } from "react";
import styles from "./Picture.module.css";
import type { Answers } from "./model";
import type { Values } from "./content";

export interface PictureProps {
  scenarioId: string;
  answers: Answers;
  /** 正在回答的題目，圖上只標出和它有關的地方。 */
  questionId: string | null;
  /** 目前答案的文字。 */
  caption: string;
}

const W = 800;
const H = 400;
/** 地面上方留給天空和雨的高度。 */
const SKY = 150;
const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high);
const num = (values: Values, key: string) => Number(values[key]);

const RAIN_PER_HOUR: Record<string, number> = { heavy: 40, extremely_heavy: 50, torrential: 100 };

export function Picture({ scenarioId, answers, questionId, caption }: PictureProps) {
  const river = scenarioId === "river-level" || scenarioId === "channel";
  return (
    <figure className={styles.figure}>
      <figcaption className={styles.caption}>
        <strong className={styles.tag}>{caption}</strong>
        <span>示意圖，沒有按比例畫</span>
      </figcaption>
      <svg
        role="img"
        aria-label={`示意圖。${caption}`}
        viewBox={`0 ${-SKY} ${W} ${H + SKY}`}
        className={styles.picture}
      >
        <Rain values={answers("rain").values} />
        {river ? (
          <River
            answers={answers}
            // 還沒問到怎麼改之前，只畫現在的河道
            improve={
              scenarioId === "channel" && (questionId === null || questionId === "improvement")
            }
            active={questionId}
          />
        ) : (
          <Land answers={answers} pond={scenarioId === "pond"} active={questionId} />
        )}
      </svg>
    </figure>
  );
}

function Rain({ values }: { values: Values }) {
  const perHour =
    RAIN_PER_HOUR[String(values.rain)] ?? num(values, "total_mm") / num(values, "hours");
  const count = Math.round(clamp(perHour * 1.6, 8, 240));
  const d = Array.from({ length: count }, (_, k) => {
    return `M${(k * 137 + 30) % 780} ${((k * 89) % (SKY + 60)) - SKY + 4}l-5 16`;
  });
  return <path d={d.join("")} className={styles.rain} />;
}

/** 兩端有短線的尺寸線，加上文字。 */
function Measure({
  from,
  to,
  children,
}: {
  from: [number, number];
  to: [number, number];
  children: ReactNode;
}) {
  const vertical = from[0] === to[0];
  const tick = vertical ? "m-7 0h14" : "m0 -7v14";
  const [x, y] = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
  return (
    <g>
      <path
        d={`M${from.join(" ")}L${to.join(" ")}M${from.join(" ")}${tick}M${to.join(" ")}${tick}`}
        className={styles.measure}
      />
      <Label x={vertical ? x + 14 : x} y={vertical ? y + 6 : y - 12} middle={!vertical}>
        {children}
      </Label>
    </g>
  );
}

function Label({
  x,
  y,
  middle,
  children,
}: {
  x: number;
  y: number;
  middle?: boolean;
  children: ReactNode;
}) {
  return (
    <text x={x} y={y} textAnchor={middle ? "middle" : "start"} className={styles.label}>
      {children}
    </text>
  );
}

const SOIL: Record<string, string | undefined> = {
  sand: styles.sand,
  loam: styles.loam,
  clay: styles.clay,
};
/** 鋪面先後出現的順序，看起來才不會全部擠在同一邊。 */
const PAVE_ORDER = [0, 13, 6, 17, 3, 10, 15, 1, 8, 19, 5, 12, 2, 16, 9, 4, 14, 7, 18, 11];

function Land({
  answers,
  pond,
  active,
}: {
  answers: Answers;
  pond: boolean;
  active: string | null;
}) {
  const before = active === "pre_land";
  const areaHa = num(answers(pond ? "site_area" : "area").values, "area_ha");
  const paved = num(
    answers(pond ? (before ? "pre_land" : "post_impervious") : "impervious").values,
    "impervious_pct",
  );
  const slope = num(answers("surface_slope").values, "slope_pct");
  const tilt = clamp(14 + slope * 12, 14, 74);
  const right = pond ? 530 : 690;
  const ground = (x: number) => 158 - tilt / 2 + (tilt * x) / W;

  const tiles = PAVE_ORDER.length;
  const step = right / tiles;
  const tile = (k: number) => {
    const [a, b] = [k * step, (k + 1) * step];
    return `M${a} ${ground(a) - 1}L${b} ${ground(b) - 1}v9L${a} ${ground(a) + 8}Z`;
  };
  const pavedCount = Math.round((paved / 100) * tiles);
  const houses = before && paved < 10 ? 0 : clamp(Math.round(2 + Math.log2(areaHa + 1) * 2), 2, 9);
  const shown = Math.round(clamp((houses * paved) / 70, paved > 0 && houses ? 1 : 0, 9));

  return (
    <>
      <path
        d={
          pond
            ? `M0 ${ground(0)}L${W} ${ground(W)}V${H}H0Z`
            : `M0 ${ground(0)}L${right} ${ground(right)}V${ground(right) + 150}L${right + 24} ${H}H0Z`
        }
        className={SOIL[String(answers("soil").values.soil)]}
      />
      {Array.from({ length: shown }, (_, k) => {
        const x = 40 + (k * (right - 110)) / Math.max(shown - 1, 1);
        const height = 34 + ((k * 23) % 30);
        return (
          <path
            key={k}
            d={`M${x} ${ground(x) + 1}v${-height}l22 -14l22 14V${ground(x + 44) + 1}Z`}
            className={styles.house}
          />
        );
      })}
      <path d={PAVE_ORDER.slice(0, pavedCount).map(tile).join("")} className={styles.pavement} />
      <path d={PAVE_ORDER.slice(pavedCount).map(tile).join("")} className={styles.grass} />
      {pond ? (
        !before && <PondBasin answers={answers} ground={ground} active={active} />
      ) : (
        <Pipes answers={answers} ground={ground} active={active} />
      )}
      {(active === "area" || active === "site_area") && (
        <Measure from={[12, ground(0) + 44]} to={[right - 12, ground(0) + 44]}>
          {areaHa} 公頃
        </Measure>
      )}
      {(active === "impervious" || active === "pre_land" || active === "post_impervious") && (
        <Label x={right / 2} y={ground(right / 2) + 40} middle>
          不吸水的地面 {paved}%
        </Label>
      )}
      {active === "soil" && (
        <Label x={pond ? 60 : 340} y={pond ? 300 : ground(340) + 40}>
          這裡的土
        </Label>
      )}
    </>
  );
}

interface PartProps {
  answers: Answers;
  ground: (x: number) => number;
  active: string | null;
}

function Pipes({ answers, ground, active }: PartProps) {
  const count = num(answers("pipes").values, "count");
  const length = num(answers("pipes").values, "length_m");
  const diameter = num(answers("pipe_size").values, "diameter_m");
  const depth = num(answers("manhole_depth").values, "depth_m");
  const slope = num(answers("pipe_slope").values, "slope");
  const roughness = num(answers("pipe_roughness").values, "roughness_n");

  const thick = clamp(diameter * 48, 9, 74);
  const start = 70;
  const end = 690;
  const gap = (end - start) / count;
  const half = Math.min(13, gap / 4);
  const deep = clamp(60 + depth * 22, 78, 150);
  const invert = (x: number) =>
    Math.max(ground(start) + deep, ground(start) + thick + 24) +
    ((x - start) / (end - start)) * clamp(slope * 5000, 8, 60);
  const xs = Array.from({ length: count }, (_, k) => start + k * gap);
  const inner = thick * 0.4;
  return (
    <>
      <path d={`M${end} ${ground(end) + 150}H${W}V${H}H${end + 24}Z`} className={styles.water} />
      <path
        d={xs.map((x) => `M${x - half} ${ground(x)}H${x + half}V${invert(x)}H${x - half}Z`).join("")}
        className={active === "manhole_depth" || active === "pipes" ? styles.partActive : styles.part}
      />
      <path
        d={`M${start} ${invert(start) - thick}L${end} ${invert(end) - thick}V${invert(end)}L${start} ${invert(start)}Z`}
        className={
          active === "pipe_size" || active === "pipe_slope" || active === "pipes"
            ? styles.partActive
            : styles.part
        }
      />
      <path
        d={`M${start} ${invert(start) - inner}L${end} ${invert(end) - inner}V${invert(end)}L${start} ${invert(start)}Z`}
        className={styles.water}
      />
      {/* 內壁越粗糙，管底畫得越起伏 */}
      <path
        d={`M${start} ${invert(start)}L${end} ${invert(end)}`}
        strokeDasharray={roughness > 0.014 ? "3 5" : roughness > 0.012 ? "2 12" : undefined}
        className={active === "pipe_roughness" ? styles.wallActive : styles.wall}
      />
      {active === "pipe_size" && (
        <Label x={start + gap / 2} y={invert(start + gap / 2) + 34} middle>
          內徑 {diameter} 公尺
        </Label>
      )}
      {active === "pipes" && (
        <Measure
          from={[start, invert(end) + 44]}
          to={[start + gap, invert(end) + 44]}
        >
          每段 {length} 公尺，共 {count} 段
        </Measure>
      )}
      {active === "manhole_depth" && (
        <Measure from={[start + half + 12, ground(start)]} to={[start + half + 12, invert(start)]}>
          深 {depth} 公尺
        </Measure>
      )}
      {active === "pipe_slope" && (
        <Label x={(start + end) / 2} y={invert(end) + 40} middle>
          每 100 公尺降 {Number((slope * 100).toFixed(2))} 公尺
        </Label>
      )}
      {active === "pipe_roughness" && (
        <Label x={start + gap / 2} y={invert(start + gap / 2) + 36} middle>
          水管內壁
        </Label>
      )}
    </>
  );
}

function PondBasin({ answers, ground, active }: PartProps) {
  const depth = num(answers("pond_depth").values, "depth_m");
  const deep = clamp(depth * 38, 24, 180);
  const [left, right] = [552, 682];
  const top = ground(right);
  const bottom = top + deep;
  return (
    <>
      <path d={`M${left} ${ground(left) - 3}H${right}V${bottom}H${left}Z`} className={styles.sky} />
      <path d={`M${left} ${bottom - deep * 0.45}H${right}V${bottom}H${left}Z`} className={styles.water} />
      <path
        d={`M${left} ${ground(left)}V${bottom}H${right}V${top}`}
        className={active === "pond_depth" ? styles.wallActive : styles.wall}
      />
      <path d={`M${right} ${bottom - 12}H${W}V${bottom}H${right}Z`} className={styles.water} />
      <path d={`M${right} ${bottom - 12}H${W}M${right} ${bottom}H${W}`} className={styles.wall} />
      <Label x={(left + right) / 2} y={bottom + 28} middle>
        滯洪池
      </Label>
      {active === "pond_depth" && (
        <Measure from={[right + 18, top]} to={[right + 18, bottom]}>
          {depth} 公尺
        </Measure>
      )}
    </>
  );
}

/** 上游的山有多高，依「上游是什麼樣的地」的選項代碼。 */
const RISE: Record<string, number> = {
  steep_mountain: 1.5,
  mountain: 1.1,
  hills: 0.7,
  farmland: 0.2,
  built_up: 0.2,
};

function River({
  answers,
  improve,
  active,
}: {
  answers: Answers;
  improve: boolean;
  active: string | null;
}) {
  const bottomWidth = num(answers("bottom_width").values, "bottom_width_m");
  const run = num(answers("bank_slope").values, "run_m");
  const { left_m, right_m } = answers("bank_height").values;
  const [left, right] = [Number(left_m), Number(right_m)];
  const n = num(answers("bed_material").values, "channel");
  const down = answers("downstream").values;
  const held = down.type === "known_stage" ? num(down, "depth_m") : null;
  const slope = num(answers("bed_slope").values, "slope");

  const change = improve ? answers("improvement").values : {};
  const widen = change.type === "widen" ? num(change, "widen_m") : 0;
  const dig = change.type === "deepen" ? num(change, "deepen_m") : 0;
  const cleared = change.type === "clear";

  const high = Math.max(left, right);
  const top = bottomWidth + widen + (left + right) * run;
  const sx = Math.min(480 / top, 24);
  const sy = Math.min(165 / (high + dig), 55);
  const bedY = 185 + high * sy;
  const outline = (extra: number, lower: number) => {
    const toeL = W / 2 - ((bottomWidth + extra) / 2) * sx;
    const toeR = W / 2 + ((bottomWidth + extra) / 2) * sx;
    return {
      toeL,
      toeR,
      bankL: toeL - left * run * sx,
      bankR: toeR + right * run * sx,
      floor: bedY + lower * sy,
    };
  };
  const now = outline(widen, dig);
  const old = outline(0, 0);
  const yL = bedY - left * sy;
  const yR = bedY - right * sy;

  const depth = clamp(held ?? Math.min(left, right) * 0.18, 0, Math.min(left, right)) * sy;
  const surface = bedY - depth;
  /** 水面和岸坡交會的位置。 */
  const edge = (toe: number, bank: number, bankY: number) =>
    toe + ((bank - toe) * (now.floor - surface)) / (now.floor - bankY || 1);

  const land = answers("upstream_land").option ?? "hills";
  const areaHa = num(answers("upstream_area").values, "area_ha");
  const spread = clamp(150 + Math.log10(areaHa) * 190, 150, 720);
  const peak = 70 * (RISE[land] ?? RISE.hills!);
  const horizon = 185;

  return (
    <>
      <path
        d={
          `M${W / 2 - spread / 2} ${horizon}` +
          [0.7, 1, 0.8].map((h) => `q${spread / 6} ${-2 * peak * h} ${spread / 3} 0`).join("") +
          "Z"
        }
        className={styles.forest}
      />
      {land === "built_up" &&
        Array.from({ length: Math.round(spread / 48) }, (_, k) => (
          <path
            key={k}
            d={`M${W / 2 - spread / 2 + 8 + k * 48} ${horizon}v${-24 - ((k * 17) % 26)}h32V${horizon}Z`}
            className={styles.house}
          />
        ))}
      <path
        d={`M0 ${yL}H${now.bankL}L${now.toeL} ${now.floor}H${now.toeR}L${now.bankR} ${yR}H${W}V${H}H0Z`}
        className={styles.loam}
      />
      <path
        d={`M${edge(now.toeL, now.bankL, yL)} ${surface}L${now.toeL} ${now.floor}H${now.toeR}L${edge(now.toeR, now.bankR, yR)} ${surface}Z`}
        className={styles.water}
      />
      <Bed n={cleared ? Math.min(n, num(change, "channel")) : n} from={now.toeL} to={now.toeR} y={now.floor} />
      {(widen > 0 || dig > 0) && (
        <path
          d={`M${old.bankL} ${yL}L${old.toeL} ${old.floor}H${old.toeR}L${old.bankR} ${yR}`}
          className={styles.previous}
        />
      )}
      <Label x={16} y={yL + 26}>
        左岸
      </Label>
      <text x={W - 16} y={yR + 26} textAnchor="end" className={styles.label}>
        右岸
      </text>
      {active === "upstream_area" && (
        <Label x={W / 2} y={horizon - Math.max(peak, land === "built_up" ? 50 : 0) * 1.1 - 12} middle>
          上游 {areaHa} 公頃
        </Label>
      )}
      {active === "upstream_land" && (
        <Label x={W / 2} y={horizon - Math.max(peak, land === "built_up" ? 50 : 0) * 1.1 - 12} middle>
          上游的地
        </Label>
      )}
      {active === "bottom_width" && (
        <Measure from={[now.toeL, now.floor + 30]} to={[now.toeR, now.floor + 30]}>
          {bottomWidth} 公尺
        </Measure>
      )}
      {active === "bank_height" && (
        <>
          <Measure from={[now.bankL - 24, yL]} to={[now.bankL - 24, bedY]}>
            {left} 公尺
          </Measure>
          <Measure from={[now.bankR + 14, yR]} to={[now.bankR + 14, bedY]}>
            {right} 公尺
          </Measure>
        </>
      )}
      {active === "bed_slope" && (
        <g>
          <rect x={W - 262} y={14} width={248} height={104} className={styles.inset} />
          <path
            d={`M${W - 246} ${88 - clamp(slope * 9000, 5, 50)}L${W - 32} 88H${W - 246}Z`}
            className={styles.loam}
          />
          <Label x={W - 138} y={108} middle>
            每 100 公尺降 {Number((slope * 100).toFixed(2))} 公尺
          </Label>
        </g>
      )}
      {active === "downstream" && held !== null && (
        <Label x={W / 2} y={surface - 10} middle>
          水深 {held} 公尺
        </Label>
      )}
      {active === "improvement" && (
        <Label x={W / 2} y={now.floor + 34} middle>
          {widen > 0 ? `加寬 ${widen} 公尺` : dig > 0 ? `挖深 ${dig} 公尺` : "清掉雜草和石頭"}
          {!cleared && "，虛線是原本的河道"}
        </Label>
      )}
    </>
  );
}

/** 河底的樣子，依水流受阻程度決定。 */
function Bed({ n, from, to, y }: { n: number; from: number; to: number; y: number }) {
  const spots = (gap: number) =>
    Array.from({ length: Math.floor((to - from) / gap) }, (_, k) => from + gap / 2 + k * gap);
  if (n < 0.02) return <path d={`M${from} ${y}H${to}`} className={styles.concrete} />;
  if (n < 0.035) {
    return (
      <path
        d={spots(18).map((x, k) => `M${x} ${y + 5 + (k % 3) * 4}h.1`).join("")}
        className={styles.grains}
      />
    );
  }
  if (n < 0.05) {
    return (
      <>
        {spots(26).map((x, k) => (
          <ellipse key={k} cx={x} cy={y - 3} rx={11} ry={6 + (k % 3)} className={styles.stone} />
        ))}
      </>
    );
  }
  return (
    <path
      d={spots(15).map((x, k) => `M${x} ${y}q-2 -12 -7 ${-20 - (k % 3) * 5}M${x} ${y}q2 -14 6 -24`).join("")}
      className={styles.weed}
    />
  );
}

/** 選項上方的小圖。沒有圖的題目回傳 undefined。 */
export function optionPicture(questionId: string, values: Values): ReactNode {
  if (questionId !== "bed_material") return undefined;
  return (
    <svg viewBox="0 0 200 80" aria-hidden="true" className={styles.picture}>
      <rect width="200" height="80" className={styles.sky} />
      <rect y="24" width="200" height="34" className={styles.water} />
      <rect y="56" width="200" height="24" className={styles.loam} />
      <Bed n={num(values, "channel")} from={0} to={200} y={57} />
    </svg>
  );
}
