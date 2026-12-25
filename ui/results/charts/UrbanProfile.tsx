import type { Ref } from "react";
import { cx } from "../../components";
import { num } from "../format";
import type { UrbanRun } from "../types";
import { type LinkView, type NodeView, pathThrough } from "../urban";
import styles from "./charts.module.css";
import { path, type Point } from "./scale";

export interface UrbanProfileProps {
  ref?: Ref<SVGSVGElement>;
  run: UrbanRun;
  /** 剖面會經過這個節點。 */
  nodeId: string;
  index: number;
  onSelect(nodeId: string): void;
}

const H = 300;
const TOP = 62;
const BOTTOM = H - 46;

/** 從側面看水管和人孔裡的水。 */
export function UrbanProfile({ ref, run, nodeId, index, onSelect }: UrbanProfileProps) {
  const { nodes, links } = pathThrough(run, nodeId);
  if (nodes.length === 0) return null;
  const W = Math.max(820, 100 + links.length * 120);
  const conduits = new Map(run.data.conduits.map((c) => [c.id, c]));

  const half = (n: NodeView) => (n.kind === "pond" ? 44 : n.kind === "junction" ? 14 : 0);
  // 太短的水管也要看得到，所以每段至少占平均長度的一半
  const total = links.reduce((sum, l) => sum + l.length_m, 0);
  const weight = links.map((l) => Math.max(l.length_m, total / links.length / 2, 1));
  const sum = weight.reduce((a, b) => a + b, 0) || 1;
  const [x0, x1] = [half(nodes[0]) + 56, W - 100];
  const xs = [x0];
  for (const w of weight) xs.push(xs.at(-1)! + ((x1 - x0) * w) / sum);

  const crown = (n: NodeView) =>
    Math.max(n.invert_m, ...links.filter((l) => l.to_id === n.id).map((l) => l.to_m + l.height_m));
  const ground = (n: NodeView) => (n.depth_m === null ? crown(n) + 0.3 : n.invert_m + n.depth_m);
  const low = Math.min(...nodes.map((n) => n.invert_m), ...links.flatMap((l) => [l.from_m, l.to_m]));
  const high = Math.max(...nodes.map(ground));
  const y = (m: number) => BOTTOM - ((BOTTOM - TOP) * (m - low)) / Math.max(high - low, 0.1);
  const level = (n: NodeView) => n.invert_m + (n.result.depth_m[index] ?? 0);

  const last = nodes.at(-1)!;
  const isOutfall = last.kind === "outfall";
  const lastX = xs.at(-1)!;
  const surface: Point[] = [
    [0, y(ground(nodes[0]))],
    ...nodes.map((n, i): Point => [xs[i], y(ground(n))]),
  ];
  if (!isOutfall) surface.push([W, y(ground(last))]);

  const pipeEnds = (link: LinkView, i: number) => {
    const a = xs[i] + half(nodes[i]);
    const b = xs[i + 1] - half(nodes[i + 1]);
    const fullness = conduits.get(link.id)?.fullness[index] ?? 0;
    // 水管接在比人孔水面高的地方時，用整段的平均水深
    const depth = (bottom: number, water: number) =>
      Math.min(link.height_m, water > bottom ? water - bottom : fullness * link.height_m);
    return { a, b, da: depth(link.from_m, level(nodes[i])), db: depth(link.to_m, level(nodes[i + 1])) };
  };

  return (
    <div className={styles.scroll}>
      <svg
        ref={ref}
        role="img"
        aria-label={`水管縱剖面，從${nodes[0].name}到${last.name}`}
        viewBox={`0 0 ${W} ${H}`}
        className={styles.svg}
        style={W > 820 ? { minWidth: W * 0.75 } : undefined}
      >
        <rect width={W} height={H} className={styles.sky} />
        <path
          d={path([...surface, [isOutfall ? lastX : W, H], [0, H]], true)}
          className={styles.ground}
        />
        <path d={path(surface)} className={styles.groundLine} />
        {isOutfall && (
          <>
            <path d={`M${lastX} ${H}V${H - 26}H${W}V${H}Z`} className={styles.water} />
            <text x={(lastX + W) / 2} y={H - 34} textAnchor="middle">
              {last.name}
            </text>
          </>
        )}

        {links.map((link, i) => {
          const { a, b, da, db } = pipeEnds(link, i);
          const middle = (a + b) / 2;
          return (
            <g key={link.id}>
              <path
                d={path(
                  [
                    [a, y(link.from_m + link.height_m)],
                    [b, y(link.to_m + link.height_m)],
                    [b, y(link.to_m)],
                    [a, y(link.from_m)],
                  ],
                  true,
                )}
                className={styles.pipe}
              />
              <path
                d={path(
                  [
                    [a, y(link.from_m + da)],
                    [b, y(link.to_m + db)],
                    [b, y(link.to_m)],
                    [a, y(link.from_m)],
                  ],
                  true,
                )}
                className={styles.water}
              />
              <text x={middle} y={y((link.from_m + link.to_m) / 2) + 24} textAnchor="middle">
                {link.name}，{num(link.height_m * 100, 0)} 公分
              </text>
            </g>
          );
        })}

        {nodes.map((n, i) => {
          if (n.kind === "outfall") return null;
          const [x, w] = [xs[i], half(n)];
          const top = y(ground(n));
          const flooding = (n.result.flooding_cms[index] ?? 0) > 0;
          return (
            <g key={n.id}>
              <path d={`M${x - w} ${top}V${y(n.invert_m)}H${x + w}V${top}`} className={styles.pipe} />
              <path
                d={`M${x - w + 1} ${y(Math.min(level(n), ground(n)))}H${x + w - 1}V${y(n.invert_m) - 1}H${x - w + 1}Z`}
                className={styles.water}
              />
              {flooding && (
                <path
                  d={`M${x - w - 46} ${top + 1}Q${x} ${top - 30} ${x + w + 46} ${top + 1}Z`}
                  className={styles.flood}
                />
              )}
              <text
                x={x}
                y={top - (flooding ? 40 : 12)}
                textAnchor="middle"
                className={cx(n.id === nodeId && styles.strong)}
              >
                {n.name}
              </text>
              {flooding && (
                <text x={x} y={top - 22} textAnchor="middle" className={cx(styles.strong, styles.minor)}>
                  {n.kind === "pond" ? "溢出中" : "冒水中"}
                </text>
              )}
              <rect
                x={x - w - 20}
                y={TOP - 56}
                width={(w + 20) * 2}
                height={H - TOP}
                className={styles.hit}
                onClick={() => onSelect(n.id)}
                data-screen-only
              />
            </g>
          );
        })}
      </svg>
    </div>
  );
}
