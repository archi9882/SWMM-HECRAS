import { useMemo, useState } from "react";
import { SelectField, TermTip } from "../components";
import { ChartCard } from "./ChartCard";
import { Legend } from "./charts/Legend";
import { PeakBars, PondTank } from "./charts/PondTank";
import { nearest } from "./charts/scale";
import { TimeChart } from "./charts/TimeChart";
import { UrbanProfile } from "./charts/UrbanProfile";
import { flow, length, num } from "./format";
import styles from "./results.module.css";
import { TimeControl, useClock } from "./TimeControl";
import type { UrbanRun } from "./types";
import { type NodeView, nodesOf, pondView } from "./urban";

/** 一開始停在最值得看的時刻：水位最高，或冒水最多。 */
function peakTime(run: UrbanRun, nodeId: string | null): number {
  const node = run.data.nodes.find((n) => n.id === nodeId);
  if (!node) return 0;
  // 滿到地面之後水深不再增加，改看冒水最多的時候
  const flood = Math.max(...node.flooding_cms);
  return flood > 0 ? run.data.times_s[node.flooding_cms.indexOf(flood)] : node.max_depth_time_s;
}

const edgeOf = (n: NodeView) => (n.kind === "pond" ? "池頂" : "地面");

export interface UrbanViewsProps {
  run: UrbanRun;
  /** 要疊在圖上比較的另一次。 */
  other: UrbanRun | null;
  otherLabel: string;
  focusId: string | null;
}

export function DrainageViews({ run, other, otherLabel, focusId }: UrbanViewsProps) {
  const nodes = useMemo(() => nodesOf(run).filter((n) => n.kind !== "outfall"), [run]);
  const [chosen, setChosen] = useState<string | null>(null);
  const node = nodes.find((n) => n.id === (chosen ?? focusId)) ?? nodes[0];
  const times = run.data.times_s;
  const clock = useClock(times.at(-1) ?? 0, peakTime(run, node?.id ?? null));
  if (!node) return null;
  const index = nearest(times, clock.time_s);
  const depth = node.result.depth_m[index];
  const old = other && nodesOf(other).find((n) => n.id === node.id);
  const room = node.depth_m! - depth;

  return (
    <>
      <ChartCard
        size="medium"
        title="從側面看水管裡的水"
        note="直向放大，不是真實比例"
      >
        {(ref) => (
          <>
            <UrbanProfile ref={ref} run={run} nodeId={node.id} index={index} onSelect={setChosen} />
            <TimeControl clock={clock} times_s={times} index={index} />
          </>
        )}
      </ChartCard>
      <ChartCard size="half" title={`${node.name}的水有多深`} note="單位：公尺">
        {(ref) => (
          <>
            {nodes.length > 1 && (
              <SelectField
                label="看哪一個"
                value={node.id}
                options={nodes.map((n) => ({ value: n.id, label: n.name }))}
                onChange={setChosen}
              />
            )}
            <TimeChart
              ref={ref}
              label={`${node.name}的水深隨時間變化，最深 ${num(node.result.max_depth_m)} 公尺`}
              series={[
                ...(old
                  ? [
                      {
                        kind: "previous" as const,
                        label: otherLabel,
                        times_s: other.data.times_s,
                        values: old.result.depth_m,
                      },
                    ]
                  : []),
                { kind: "main", label: "這一次", times_s: times, values: node.result.depth_m },
              ]}
              line={{ value: node.depth_m!, label: `${edgeOf(node)}，${num(node.depth_m!)} 公尺` }}
              rain={{ times_s: times, mm_per_h: run.data.rainfall_mm_per_h }}
              time_s={clock.time_s}
              onTime={clock.seek}
            />
            {old && (
              <Legend
                items={[
                  { kind: "main", label: "這一次" },
                  { kind: "previous", label: otherLabel },
                ]}
              />
            )}
            <p className={styles.reading}>
              第 {num(times[index] / 60, 0)} 分鐘：水深 {num(depth)} 公尺，
              {room < 0.005 ? `已經到${edgeOf(node)}` : `離${edgeOf(node)}還有 ${length(room)}`}
            </p>
          </>
        )}
      </ChartCard>
    </>
  );
}

export function PondViews({ run, before }: { run: UrbanRun; before: UrbanRun | null }) {
  const pond = useMemo(() => pondView(run, before), [run, before]);
  const times = run.data.times_s;
  const clock = useClock(times.at(-1) ?? 0, peakTime(run, pond?.id ?? null));
  if (!pond) return null;
  const index = nearest(times, clock.time_s);
  const beforeTimes = before?.data.times_s ?? [];

  return (
    <>
      <ChartCard size="medium" title="池子裡的水" note="直向放大，不是真實比例">
        {(ref) => (
          <>
            {run.model.junctions.length > 0 ? (
              <UrbanProfile ref={ref} run={run} nodeId={pond.id} index={index} onSelect={() => {}} />
            ) : (
              <PondTank ref={ref} run={run} pond={pond} index={index} />
            )}
            <TimeControl clock={clock} times_s={times} index={index} />
          </>
        )}
      </ChartCard>
      <ChartCard size="medium" title="流進和流出池子的水" note="單位：每秒立方公尺">
        {(ref) => (
          <>
            <TimeChart
              ref={ref}
              wide
              label={`流量隨時間變化。沒有池子最大${flow(pond.peak_in)}，有池子最大${flow(pond.peak_out)}`}
              series={[
                { kind: "inflow", label: "沒有池子", times_s: times, values: pond.inflow },
                ...(pond.before
                  ? [
                      {
                        kind: "limit" as const,
                        label: "開發前",
                        times_s: beforeTimes,
                        values: pond.before,
                      },
                    ]
                  : []),
                { kind: "main", label: "有池子", times_s: times, values: pond.outflow },
              ]}
              rain={{ times_s: times, mm_per_h: run.data.rainfall_mm_per_h }}
              time_s={clock.time_s}
              onTime={clock.seek}
            />
            <Legend
              items={[
                { kind: "inflow", label: "沒有池子" },
                { kind: "main", label: "有池子" },
                ...(pond.before ? [{ kind: "limit" as const, label: "開發前" }] : []),
              ]}
            />
            <p className={styles.reading}>
              第 {num(times[index] / 60, 0)} 分鐘：流進池子{flow(pond.inflow[index])}，流出去
              {flow(pond.outflow[index])}
            </p>
          </>
        )}
      </ChartCard>
      <ChartCard
        size="small"
        title="最大流量比一比"
        note={
          <>
            每秒立方公尺 <TermTip id="peak" />
          </>
        }
      >
        {(ref) => <PeakBars ref={ref} pond={pond} />}
      </ChartCard>
    </>
  );
}
