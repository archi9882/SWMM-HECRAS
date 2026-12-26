import { useMemo, useState } from "react";
import { SelectField, TermTip } from "../components";
import { ChartCard } from "./ChartCard";
import { Legend } from "./charts/Legend";
import { RiverProfile, SectionChart } from "./charts/RiverCharts";
import { length, num } from "./format";
import styles from "./results.module.css";
import { sectionsOf } from "./river";
import type { RiverRun } from "./types";

export function RiverViews({
  run,
  other,
  otherLabel,
  profileId,
  focusId,
}: {
  run: RiverRun;
  /** 要疊在圖上比較的另一次。 */
  other: RiverRun | null;
  otherLabel: string;
  profileId: string;
  focusId: string | null;
}) {
  const [chosen, setChosen] = useState<string | null>(null);
  const sections = useMemo(() => sectionsOf(run, profileId), [run, profileId]);
  const old = useMemo(() => other && sectionsOf(other, profileId), [other, profileId]);
  const view = sections.find((s) => s.id === (chosen ?? focusId)) ?? sections[0];
  const was = old?.find((s) => s.id === view.id) ?? null;
  const change = was ? view.result.water_level_m - was.result.water_level_m : 0;
  // 英文名稱和中文之間空一格，例如「HEC-RAS 的水位」
  const gap = /[A-Za-z]/.test(otherLabel) ? " " : "";
  const oldLevel = old ? [{ kind: "previous" as const, label: `${otherLabel}${gap}的水位` }] : [];

  return (
    <>
      <ChartCard
        size="medium"
        title={`把河切開看：${view.name}`}
        note={
          <>
            直向放大，不是真實比例 <TermTip id="cross_section" />
          </>
        }
      >
        {(ref) => (
          <>
            <SectionChart ref={ref} view={view} old={was} oldLabel={`${otherLabel}${gap}的水位`} />
            <div className={styles.below}>
              {sections.length > 1 && (
                <SelectField
                  label="看哪個斷面"
                  value={view.id}
                  options={sections.map((s) => ({ value: s.id, label: s.name }))}
                  onChange={setChosen}
                />
              )}
              <p className={styles.reading}>
                水位 {num(view.result.water_level_m)} 公尺，水面寬 {num(view.result.top_width_m, 1)}{" "}
                公尺，流速每秒 {num(view.result.velocity_ms, 1)} 公尺。
                {was &&
                  (Math.abs(change) < 0.005
                    ? `水位和${gap}${otherLabel}${gap}一樣。`
                    : `水位比${gap}${otherLabel}${gap}${change < 0 ? "低" : "高"} ${length(change)}。`)}
              </p>
            </div>
            {was && <Legend items={[{ kind: "previous", label: `${otherLabel}${gap}的水位和河床` }]} />}
          </>
        )}
      </ChartCard>
      <ChartCard size="half" title="從上游看到下游" note="按斷面可以切開看">
        {(ref) => (
          <>
            <RiverProfile
              ref={ref}
              sections={sections}
              old={old}
              selectedId={view.id}
              onSelect={setChosen}
            />
            <Legend
              items={[
                { kind: "main", label: "水面" },
                { kind: "leftBank", label: "左岸頂" },
                { kind: "rightBank", label: "右岸頂" },
                ...oldLevel,
              ]}
            />
          </>
        )}
      </ChartCard>
    </>
  );
}
