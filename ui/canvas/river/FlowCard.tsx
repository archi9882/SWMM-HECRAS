import { useState } from "react";
import type { FlowProfile } from "../../../contracts/generated/contracts";
import { NumberField, Segmented, SelectField } from "../../components";
import { optionsOf, RAINS } from "../content";
import { isAssumed, type RiverProject, round } from "../project";
import type { FieldError } from "../types";
import { averageSlope, editFlow, lowest, rational, reachOf } from "./ops";

export function FlowCard({
  project,
  onEdit,
  errorOf,
}: {
  project: RiverProject;
  onEdit(project: RiverProject, key?: string): void;
  errorOf: FieldError;
}) {
  const { profiles } = project.model.flow;
  const [shown, setShown] = useState(0);
  const index = Math.min(shown, profiles.length - 1);
  const profile = profiles[index];
  const { estimate, downstream } = profile;
  const path = `/model/flow/profiles/${index}`;

  const edit = (
    field: "discharge_cms" | "downstream",
    mutate: (profile: FlowProfile) => void,
    key = "",
  ) => onEdit(editFlow(project, index, field, mutate), key && `${path}/${key}`);
  const editEstimate = (field: keyof NonNullable<FlowProfile["estimate"]>, value: number) =>
    edit(
      "discharge_cms",
      (draft) => {
        draft.estimate![field] = value;
        draft.discharge_cms = Math.max(rational(draft.estimate!), 0.01);
        if (field !== "intensity_mm_per_h") return;
        const rain = RAINS.find((item) => item.peak_mm_per_h === value);
        draft.name = rain?.label ?? `每小時 ${value} 毫米的雨`;
      },
      field,
    );
  const assumed = isAssumed(project, `${path}/discharge_cms`);

  const lands = optionsOf("upstream_land").map((option) => ({
    value: String(option.values.runoff_coefficient),
    label: option.label,
  }));
  if (estimate && !lands.some((land) => Number(land.value) === estimate.runoff_coefficient))
    lands.unshift({
      value: String(estimate.runoff_coefficient),
      label: `自訂（${estimate.runoff_coefficient}）`,
    });
  const rains = RAINS.map((rain) => ({ value: String(rain.peak_mm_per_h), label: rain.label }));
  if (estimate && !rains.some((rain) => Number(rain.value) === estimate.intensity_mm_per_h))
    rains.unshift({ value: String(estimate.intensity_mm_per_h), label: "自訂" });

  const outlet = reachOf(project).sections.at(-1)!;

  return (
    <>
      {profiles.length > 1 && (
        <SelectField
          label="哪一種水量"
          value={String(index)}
          options={profiles.map((item, i) => ({ value: String(i), label: item.name }))}
          onChange={(value) => setShown(Number(value))}
        />
      )}
      <Segmented
        label="水量怎麼決定"
        value={estimate ? "rain" : "direct"}
        options={[
          { value: "rain", label: "用雨量估算" },
          { value: "direct", label: "直接填水量" },
        ]}
        onChange={(value) =>
          edit("discharge_cms", (draft) => {
            draft.estimate =
              value === "rain"
                ? { runoff_coefficient: 0.65, intensity_mm_per_h: 40, area_ha: 100 }
                : null;
            if (draft.estimate) {
              draft.discharge_cms = rational(draft.estimate);
              draft.name = RAINS[0].label;
            }
          })
        }
      />
      {estimate ? (
        <>
          <SelectField
            label="這場雨有多大"
            term="rain_intensity"
            value={String(estimate.intensity_mm_per_h)}
            options={rains}
            assumed={assumed}
            onChange={(value) => editEstimate("intensity_mm_per_h", Number(value))}
          />
          <NumberField
            key={`${index}/area`}
            label="上游有多大一片地"
            term="rational_method"
            unit="公頃"
            min={0}
            exclusiveMin
            value={estimate.area_ha}
            assumed={assumed}
            onChange={(value) => editEstimate("area_ha", value)}
            help={
              estimate.area_ha > 1000
                ? "超過 1000 公頃時，這個估算法不準，請直接填水量。"
                : undefined
            }
          />
          <SelectField
            label="上游是什麼樣的地"
            term="runoff_coefficient"
            value={String(estimate.runoff_coefficient)}
            options={lands}
            assumed={assumed}
            onChange={(value) => editEstimate("runoff_coefficient", Number(value))}
          />
          <p>
            估算出來是每秒 <strong>{round(profile.discharge_cms, 1)}</strong> 立方公尺。
          </p>
        </>
      ) : (
        <NumberField
          key={`${index}/discharge`}
          label="河裡的水量"
          term="discharge"
          unit="每秒立方公尺"
          min={0}
          exclusiveMin
          value={profile.discharge_cms}
          assumed={assumed}
          error={errorOf("discharge_cms")}
          onChange={(value) =>
            edit("discharge_cms", (draft) => void (draft.discharge_cms = value), "discharge")
          }
        />
      )}
      <SelectField
        label="下游有沒有東西擋水"
        term="downstream_boundary"
        value={downstream.type}
        options={[
          { value: "normal_depth", label: "沒有，水順順流走" },
          { value: "known_stage", label: "有，水位固定" },
          { value: "critical_depth", label: "下游是跌水或瀑布" },
        ]}
        assumed={isAssumed(project, `${path}/downstream`)}
        error={errorOf("downstream")}
        onChange={(type) =>
          edit("downstream", (draft) => {
            draft.downstream =
              type === "normal_depth"
                ? { type, slope: averageSlope(reachOf(project)) }
                : type === "known_stage"
                  ? { type, level_m: round(lowest(outlet) + 2) }
                  : { type };
          })
        }
      />
      {downstream.type === "normal_depth" && (
        <NumberField
          label="下游河床有多斜"
          term="bed_slope"
          unit="%"
          scale={100}
          min={0}
          exclusiveMin
          max={0.5}
          value={downstream.slope}
          onChange={(slope) =>
            edit("downstream", (draft) => void (draft.downstream = { type: "normal_depth", slope }), "slope")
          }
        />
      )}
      {downstream.type === "known_stage" && (
        <NumberField
          label="下游的水位"
          term="elevation"
          unit="公尺"
          value={downstream.level_m}
          onChange={(level_m) =>
            edit(
              "downstream",
              (draft) => void (draft.downstream = { type: "known_stage", level_m }),
              "level",
            )
          }
          help={`最下游的河底是 ${round(lowest(outlet))} 公尺`}
        />
      )}
    </>
  );
}
