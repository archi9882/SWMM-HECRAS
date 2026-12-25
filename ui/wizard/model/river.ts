import type {
  CrossSection,
  FlowProfile,
  RiverModel,
} from "../../../contracts/generated/contracts";
import { FIXED } from "../content";
import { AnswerConflict, type Answers, type Built, Draft } from "./draft";
import { rainOf } from "./rain";
import { round } from "./urban";

/** 最下游的河底高程。只有相對高低會影響結果，取正數比較好讀。 */
const BED_LEVEL_M = 10;
const SPACING_M = 100;
const MAX_SECTIONS = 41;
/** 岸外的地至少往外畫多遠，再用一道高牆收尾，免得水滿出去後沒有邊界。 */
const OUTSIDE_WIDTH_M = 30;
const WALL_HEIGHT_M = 3;

export interface Channel {
  bottomWidth: number;
  /** 河岸每升高 1 公尺，往外退多少公尺。 */
  run: number;
  left: number;
  right: number;
  /** 河底比原來低多少。 */
  dig: number;
  roughness: number;
  /** 岸外的地畫多寬。 */
  outside: number;
}

export type Improvement = "widen" | "deepen" | "clear";

/** 現在的河道。示意圖也用同一組數字。 */
export function currentChannel(draft: Draft): Channel {
  return {
    bottomWidth: draft.number("bottom_width", "bottom_width_m"),
    run: draft.number("bank_slope", "run_m"),
    left: draft.number("bank_height", "left_m"),
    right: draft.number("bank_height", "right_m"),
    dig: 0,
    roughness: draft.number("bed_material", "channel"),
    outside: OUTSIDE_WIDTH_M,
  };
}

/** 改善前的河道。先在兩旁留出加寬要用的地，前後的斷面疊在一起時才會對齊。 */
export function channelBefore(draft: Draft): Channel {
  const now = currentChannel(draft);
  if (draft.text("improvement", "type") !== "widen") return now;
  return { ...now, outside: now.outside + draft.number("improvement", "widen_m") / 2 };
}

/** 加寬是兩岸一起往外移；挖深時岸頂不動；清雜草只改水流受阻程度。 */
export function improvedChannel(draft: Draft): Channel {
  const now = channelBefore(draft);
  switch (draft.text("improvement", "type") as Improvement) {
    case "widen": {
      const extra = draft.number("improvement", "widen_m");
      return {
        ...now,
        bottomWidth: now.bottomWidth + extra,
        outside: now.outside - extra / 2,
      };
    }
    case "deepen":
      return { ...now, dig: draft.number("improvement", "deepen_m") };
    case "clear":
      return { ...now, roughness: Math.min(now.roughness, draft.number("improvement", "channel")) };
  }
}

export function buildRiver(answers: Answers): Built {
  const draft = new Draft(answers);
  return draft.finish("河水漲多高會淹", river(draft, currentChannel(draft)));
}

export function buildUnimproved(answers: Answers): Built {
  const draft = new Draft(answers);
  return draft.finish("河道改善前", river(draft, channelBefore(draft)));
}

export function buildImproved(answers: Answers): Built {
  const draft = new Draft(answers);
  const now = currentChannel(draft);
  const channel = improvedChannel(draft);
  if (channel.roughness === now.roughness && draft.text("improvement", "type") === "clear") {
    throw new AnswerConflict(
      "improvement",
      "你前面選的河道本來就沒有雜草和石頭，清了水位也不會變。請換一種改法，或把「河裡是什麼樣子」改成雜草或石頭。",
    );
  }
  const model = river(draft, channel);
  model.reaches[0]!.sections.forEach((_, at) => {
    draft.from("improvement", `/model/reaches/0/sections/${at}`);
  });
  return draft.finish("河道改善後", model);
}

function river(
  draft: Draft,
  channel: Channel,
): RiverModel {
  const length = draft.number("reach_length", "length_m");
  const slope = draft.number("bed_slope", "slope");
  const gaps = Math.min(MAX_SECTIONS - 1, Math.max(2, Math.round(length / SPACING_M)));
  const sections = Array.from({ length: gaps + 1 }, (_, i) => {
    const station = round((length * (gaps - i)) / gaps, 2);
    const path = `/model/reaches/0/sections/${i}`;
    draft.from("reach_length", `${path}/station_m`);
    draft.from("bottom_width", `${path}/points`);
    draft.from("bank_slope", `${path}/points`);
    draft.from("bank_height", `${path}/points`);
    draft.from("bed_material", `${path}/roughness/channel`);
    draft.from("floodplain", `${path}/roughness/left`);
    return section(draft, channel, i, station, BED_LEVEL_M + slope * station);
  });
  draft.from("bed_slope", "/model/reaches/0/sections/0/points");
  return {
    type: "river",
    reaches: [{ id: "R1", name: "主河道", sections }],
    flow: { type: "steady", profiles: [profile(draft, slope, channel)] },
  };
}

function section(
  draft: Draft,
  channel: Channel,
  at: number,
  station: number,
  bed: number,
): CrossSection {
  const { bottomWidth, run, left, right, dig, outside } = channel;
  const leftBank = 1 + outside;
  const leftToe = leftBank + left * run;
  const rightToe = leftToe + bottomWidth;
  const rightBank = rightToe + right * run;
  const rise = draft.number("floodplain", "side_slope") * outside;
  const wall = Math.max(left, right) + rise + WALL_HEIGHT_M;
  const n = draft.number("floodplain", "overbank_n");
  const shape: Array<[number, number]> = [
    [0, wall],
    [1, left + rise],
    [leftBank, left],
    [leftToe, -dig],
    [rightToe, -dig],
    [rightBank, right],
    [rightBank + outside, right + rise],
    [rightBank + outside + 1, wall],
  ];
  return {
    id: `X${at + 1}`,
    name: `斷面 ${at + 1}`,
    station_m: station,
    points: shape.map(([x, z]) => ({ x_m: round(x, 3), z_m: round(bed + z, 3) })),
    left_bank_x_m: round(leftBank, 3),
    right_bank_x_m: round(rightBank, 3),
    roughness: { left: n, channel: channel.roughness, right: n },
    left_length_m: null,
    right_length_m: null,
    contraction: FIXED.contraction,
    expansion: FIXED.expansion,
  };
}

function profile(
  draft: Draft,
  slope: number,
  channel: Channel,
): FlowProfile {
  const rain = rainOf(draft);
  const estimate = {
    runoff_coefficient: draft.number("upstream_land", "runoff_coefficient"),
    intensity_mm_per_h: rain.peak_mm_per_h,
    area_ha: draft.number("upstream_area", "area_ha"),
  };
  const path = "/model/flow/profiles/0";
  draft.from("rain", `${path}/estimate/intensity_mm_per_h`);
  draft.from("upstream_area", `${path}/estimate/area_ha`);
  draft.from("upstream_land", `${path}/estimate/runoff_coefficient`);
  draft.from("downstream", `${path}/downstream`);
  const discharge =
    (estimate.runoff_coefficient * estimate.intensity_mm_per_h * estimate.area_ha) / 360;
  return {
    id: "F1",
    name: rain.label,
    discharge_cms: Number(discharge.toPrecision(3)),
    downstream: downstream(draft, slope, channel),
    estimate,
  };
}

function downstream(draft: Draft, slope: number, channel: Channel): FlowProfile["downstream"] {
  if (draft.text("downstream", "type") !== "known_stage") return { type: "normal_depth", slope };
  // 使用者填的是「比河底高多少」，以挖深前的河底為準，改善前後才會是同一個水面
  const depth = draft.number("downstream", "depth_m");
  if (depth >= Math.min(channel.left, channel.right)) {
    throw new AnswerConflict(
      "downstream",
      "下游的水面已經和河岸一樣高，還沒下雨就淹了。請把水面高度改低一點。",
    );
  }
  return { type: "known_stage", level_m: round(BED_LEVEL_M + depth, 3) };
}
