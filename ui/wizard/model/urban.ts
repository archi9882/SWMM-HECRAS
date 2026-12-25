import type {
  Catchment,
  Conduit,
  Junction,
  SoilPreset,
  UrbanModel,
} from "../../../contracts/generated/contracts";
import { AnswerConflict, type Answers, type Built, Draft } from "./draft";
import { rainMinutes, rainOf } from "./rain";

const HECTARE_M2 = 10_000;
/** 出口底部的高程。只有相對高低會影響結果，取正數比較好讀。 */
const OUTFALL_LEVEL_M = 10;
const SPACING = 180;

export const POND_ID = "S1";

/** 一塊地的性質。面積和鋪面在不同情境由不同題目決定。 */
function land(
  draft: Draft,
  at: number,
  areaHa: number,
  areaQuestion: string,
  imperviousQuestion: string,
): Omit<Catchment, "id" | "name" | "x" | "y" | "outlet_id"> {
  const path = `/model/catchments/${at}`;
  draft.from(areaQuestion, `${path}/area_ha`);
  draft.from(imperviousQuestion, `${path}/impervious_pct`);
  draft.from("surface_slope", `${path}/slope_pct`);
  draft.from("site_shape", `${path}/width_m`);
  draft.from("soil", `${path}/infiltration/soil`);
  return {
    area_ha: areaHa,
    impervious_pct: draft.number(imperviousQuestion, "impervious_pct"),
    slope_pct: draft.number("surface_slope", "slope_pct"),
    // 不取整數位，畫布靠它剛好等於面積的平方根，判斷要不要跟著面積更新
    width_m: Math.sqrt(areaHa * HECTARE_M2) * draft.number("site_shape", "width_factor"),
    infiltration: { type: "preset", soil: draft.text("soil", "soil") as SoilPreset["soil"] },
  };
}

export function buildDrainage(answers: Answers): Built {
  const draft = new Draft(answers);
  const count = Math.round(draft.number("pipes", "count"));
  const length = draft.number("pipes", "length_m");
  const diameter = draft.number("pipe_size", "diameter_m");
  const roughness = draft.number("pipe_roughness", "roughness_n");
  const depth = draft.number("manhole_depth", "depth_m");
  const drop = draft.number("pipe_slope", "slope") * length;
  if (diameter > depth) {
    throw new AnswerConflict(
      "manhole_depth",
      `人孔深 ${depth} 公尺，放不下粗 ${diameter} 公尺的水管。請把人孔加深，或把水管改細。`,
    );
  }

  // 每個人孔收一樣大的一塊地，越下游的水管水越多
  const areaHa = round(draft.number("area", "area_ha") / count, 4);
  const catchments: Catchment[] = [];
  const junctions: Junction[] = [];
  const conduits: Conduit[] = [];
  for (let i = 0; i < count; i++) {
    const x = 60 + i * SPACING;
    const label = `${i + 1} 號`;
    catchments.push({
      id: `C${i + 1}`,
      name: count === 1 ? "這塊地" : `第 ${i + 1} 塊地`,
      x,
      y: 60,
      outlet_id: `J${i + 1}`,
      ...land(draft, i, areaHa, "area", "impervious"),
    });
    junctions.push({
      id: `J${i + 1}`,
      name: `${label}人孔`,
      x,
      y: 200,
      invert_m: round(OUTFALL_LEVEL_M + drop * (count - i), 3),
      depth_m: depth,
    });
    draft.from("pipe_slope", `/model/junctions/${i}/invert_m`);
    draft.from("manhole_depth", `/model/junctions/${i}/depth_m`);
    conduits.push({
      id: `P${i + 1}`,
      name: `${label}水管`,
      from_id: `J${i + 1}`,
      to_id: i + 1 < count ? `J${i + 2}` : "O1",
      length_m: length,
      roughness_n: roughness,
      shape: { type: "circle", diameter_m: diameter },
      from_offset_m: 0,
      to_offset_m: 0,
    });
    draft.from("pipes", `/model/conduits/${i}/length_m`);
    draft.from("pipe_size", `/model/conduits/${i}/shape/diameter_m`);
    draft.from("pipe_roughness", `/model/conduits/${i}/roughness_n`);
  }
  const { rain } = rainOf(draft);
  draft.from("rain", "/model/rain");
  return draft.finish("排水溝夠不夠用", {
    type: "urban",
    catchments,
    junctions,
    outfalls: [
      {
        id: "O1",
        name: "出口",
        x: 60 + count * SPACING,
        y: 200,
        invert_m: OUTFALL_LEVEL_M,
        boundary: { type: "free" },
      },
    ],
    conduits,
    ponds: [],
    orifices: [],
    rain,
    simulation: { duration_min: rainMinutes(rain) + 120, report_step_s: 60 },
  });
}

/** 開發後的地接到滯洪池。池面積和放流孔是暫時的數字，要再交給 size_pond 計算。 */
export function buildPond(answers: Answers): Built {
  const draft = new Draft(answers);
  const before = draft.number("pre_land", "impervious_pct");
  const after = draft.number("post_impervious", "impervious_pct");
  if (after <= before) {
    throw new AnswerConflict(
      "post_impervious",
      `開發前已經有 ${before}% 的地不吸水，開發後是 ${after}%，水不會流得更急，所以不需要滯洪池。想試算池子，請把開發後的比例調高。`,
    );
  }
  const model = site(draft, "post_impervious", "開發後的地", POND_ID);
  const depth = draft.number("pond_depth", "depth_m");
  draft.from("pond_depth", "/model/ponds/0/depth_m");
  model.ponds = [
    {
      id: POND_ID,
      name: "滯洪池",
      x: 240,
      y: 200,
      invert_m: OUTFALL_LEVEL_M,
      depth_m: depth,
      area_m2: 100,
    },
  ];
  model.orifices = [
    {
      id: "R1",
      name: "放流孔",
      from_id: POND_ID,
      to_id: "O1",
      shape: { type: "circle", diameter_m: Math.min(0.1, depth) },
      offset_m: 0,
      discharge_coefficient: 0.65,
    },
  ];
  return draft.finish("滯洪池要多大", model);
}

/** 開發前的地，水直接流到出口。除了鋪面，其他條件和開發後相同。 */
export function buildUndeveloped(answers: Answers): Built {
  const draft = new Draft(answers);
  return draft.finish("開發前", site(draft, "pre_land", "開發前的地", "O1"));
}

function site(
  draft: Draft,
  imperviousQuestion: string,
  name: string,
  outletId: string,
): UrbanModel {
  const areaHa = draft.number("site_area", "area_ha");
  const base = land(draft, 0, areaHa, "site_area", imperviousQuestion);
  const { rain } = rainOf(draft);
  draft.from("rain", "/model/rain");
  return {
    type: "urban",
    catchments: [{ id: "C1", name, x: 60, y: 60, outlet_id: outletId, ...base }],
    junctions: [],
    outfalls: [
      {
        id: "O1",
        name: "出口",
        x: 420,
        y: 200,
        invert_m: OUTFALL_LEVEL_M,
        boundary: { type: "free" },
      },
    ],
    conduits: [],
    ponds: [],
    orifices: [],
    rain,
    simulation: { duration_min: rainMinutes(rain) + 180, report_step_s: 60 },
  };
}

export function round(value: number, digits: number): number {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}
