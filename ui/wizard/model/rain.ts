import type { UrbanModel } from "../../../contracts/generated/contracts";
import { CUSTOM_RAIN, RAINS, type RainScenario } from "../content";
import type { Draft } from "./draft";

export type Rain = Pick<RainScenario, "label" | "rain" | "peak_mm_per_h">;

export function rainOf(draft: Draft): Rain {
  const id = draft.text("rain", "rain");
  if (id === CUSTOM_RAIN) {
    const hours = draft.number("rain", "hours");
    const total_mm = draft.number("rain", "total_mm");
    const label = "自訂的雨";
    return {
      label,
      rain: { type: "uniform", label, duration_min: hours * 60, total_mm },
      peak_mm_per_h: total_mm / hours,
    };
  }
  const found = RAINS.find((rain) => rain.id === id);
  if (!found) throw new Error(`content/rain.json 沒有 ${id}`);
  return structuredClone(found);
}

export function rainMinutes(rain: UrbanModel["rain"]): number {
  return rain.type === "uniform" ? rain.duration_min : rain.interval_min * rain.depths_mm.length;
}
