import type { CrossSection, SectionResult } from "../../contracts/generated/contracts";
import { flow, length, names } from "./format";
import type { Finding, RiverRun } from "./types";

export type Side = "left" | "right";
export const SIDE_NAME: Record<Side, string> = { left: "左岸", right: "右岸" };

export interface SectionView {
  id: string;
  name: string;
  section: CrossSection;
  result: SectionResult;
  bed_m: number;
  left_bank_m: number;
  right_bank_m: number;
}

export function bankLevel(section: CrossSection, side: Side): number {
  const x = side === "left" ? section.left_bank_x_m : section.right_bank_x_m;
  const near = Math.min(...section.points.map((p) => Math.abs(p.x_m - x)));
  // 垂直牆面會有兩個相同的 x，岸頂是較高的那一點
  return Math.max(...section.points.filter((p) => Math.abs(p.x_m - x) === near).map((p) => p.z_m));
}

export function sectionsOf(run: RiverRun, profileId: string): SectionView[] {
  const profile = run.data.profiles.find((p) => p.profile_id === profileId) ?? run.data.profiles[0];
  const results = new Map(profile.sections.map((s) => [s.section_id, s]));
  return run.model.reaches[0].sections.flatMap((section) => {
    const result = results.get(section.id);
    if (!result) return [];
    return [
      {
        id: section.id,
        name: section.name,
        section,
        result,
        bed_m: Math.min(...section.points.map((p) => p.z_m)),
        left_bank_m: bankLevel(section, "left"),
        right_bank_m: bankLevel(section, "right"),
      },
    ];
  });
}

export interface BankSpot {
  view: SectionView;
  side: Side;
  /** 水位比岸頂高多少，負值是還差多少。 */
  over_m: number;
}

/** 每個斷面的兩岸，最危險的在前。 */
export function bankSpots(sections: SectionView[]): BankSpot[] {
  return sections
    .flatMap((view): BankSpot[] => [
      { view, side: "left", over_m: view.result.above_left_bank_m },
      { view, side: "right", over_m: view.result.above_right_bank_m },
    ])
    .sort((a, b) => b.over_m - a.over_m);
}

export function floodedSections(sections: SectionView[]): SectionView[] {
  return sections.filter((s) => Math.max(s.result.above_left_bank_m, s.result.above_right_bank_m) > 0);
}

function bankHeight(spot: BankSpot): number {
  return (spot.side === "left" ? spot.view.left_bank_m : spot.view.right_bank_m) - spot.view.bed_m;
}

function dischargeOf(run: RiverRun, profileId: string): number {
  const profiles = run.model.flow.profiles;
  return (profiles.find((p) => p.id === profileId) ?? profiles[0]).discharge_cms;
}

export function riverFinding(run: RiverRun, profileId: string): Finding {
  const sections = sectionsOf(run, profileId);
  const spots = bankSpots(sections);
  const [worst] = spots;
  const place = `${worst.view.name}的水位`;
  const discharge = flow(dischargeOf(run, profileId));
  const flooded = floodedSections(sections);

  if (flooded.length > 0) {
    const both = Math.min(worst.view.result.above_left_bank_m, worst.view.result.above_right_bank_m) > 0;
    const parts = [`水量是${discharge}。`];
    if (flooded.length === sections.length && sections.length > 1) parts.push("整段河都會淹。");
    else if (flooded.length > 1) parts.push(`會淹的有${names(flooded.map((s) => s.name), "個斷面")}。`);
    const height = bankHeight(worst);
    const others = spots.filter((s) => s.over_m <= 0).map(bankHeight);
    if (others.length > 0 && height < Math.min(...others) - 0.1) {
      parts.push(`這裡的${SIDE_NAME[worst.side]}只比河底高 ${length(height)}，比沒淹的地方低。`);
    }
    return {
      tone: "bad",
      headline: `${place}比${SIDE_NAME[worst.side]}高 ${length(worst.over_m)}，${both ? "兩岸都" : SIDE_NAME[worst.side]}會淹水。`,
      detail: parts.join(""),
      focusId: worst.view.id,
    };
  }
  const close = worst.over_m > -0.5;
  return {
    tone: close ? "warn" : "good",
    headline: close
      ? `還沒淹出來，但${place}離${SIDE_NAME[worst.side]}只剩 ${length(worst.over_m)}。`
      : `河水不會淹出來，最近的地方離岸頂還有 ${length(worst.over_m)}。`,
    detail: `水量是${discharge}。${close ? "" : `最接近岸頂的是${worst.view.name}的${SIDE_NAME[worst.side]}。`}`,
    focusId: worst.view.id,
  };
}

// ---- 河道改善 ----

/** 兩次都有的斷面。change_m 是水位變化，負值是降低。 */
export function levelChanges(before: SectionView[], after: SectionView[]) {
  const old = new Map(before.map((s) => [s.id, s]));
  return after.flatMap((view) => {
    const was = old.get(view.id);
    return was ? [{ view, was, change_m: view.result.water_level_m - was.result.water_level_m }] : [];
  });
}

/** 河底寬度：比最低點高不到 5 公分的範圍。 */
export function bedWidth(section: CrossSection): number {
  const bed = Math.min(...section.points.map((p) => p.z_m));
  const xs = section.points.filter((p) => p.z_m <= bed + 0.05).map((p) => p.x_m);
  return Math.max(...xs) - Math.min(...xs);
}

/** 用一句話說明改了河道的什麼，例如「加寬、清雜草」。 */
export function channelWork(before: SectionView[], after: SectionView[]): string {
  const pairs = levelChanges(before, after);
  const some = (test: (p: (typeof pairs)[number]) => boolean) => pairs.some(test);
  const work = [
    some((p) => bedWidth(p.view.section) > bedWidth(p.was.section) + 0.05) && "加寬",
    some((p) => p.view.bed_m < p.was.bed_m - 0.01) && "挖深",
    some((p) => p.view.section.roughness.channel < p.was.section.roughness.channel - 1e-6) &&
      "清雜草",
    some(
      (p) =>
        p.view.left_bank_m > p.was.left_bank_m + 0.01 ||
        p.view.right_bank_m > p.was.right_bank_m + 0.01,
    ) && "加高河岸",
  ].filter((w) => w !== false);
  return work.join("、") || "修改";
}

export function channelFinding(run: RiverRun, before: RiverRun | null, profileId: string): Finding {
  const now = riverFinding(run, profileId);
  if (!before) return now;
  const oldSections = sectionsOf(before, profileId);
  const sections = sectionsOf(run, profileId);
  const changes = levelChanges(oldSections, sections);
  if (changes.length === 0) return now;

  const work = channelWork(oldSections, sections);
  const drop = changes.reduce((a, b) => (b.change_m < a.change_m ? b : a));
  const rise = changes.reduce((a, b) => (b.change_m > a.change_m ? b : a));
  const wasFlooded = floodedSections(oldSections);
  const flooded = floodedSections(sections);
  const [worst] = bankSpots(sections);

  const effect =
    drop.change_m < -0.005
      ? `水位最多降 ${length(drop.change_m)}`
      : rise.change_m > 0.005
        ? `水位反而最多升 ${length(rise.change_m)}`
        : "水位幾乎沒變";
  const outcome =
    flooded.length > 0
      ? `，${worst.view.name}的${SIDE_NAME[worst.side]}還是會淹`
      : wasFlooded.length > 0
        ? "，不會再淹水"
        : "，兩岸都不會淹";

  const parts: string[] = [];
  if (drop.change_m < -0.005) parts.push(`降最多的是${drop.view.name}。`);
  if (drop.change_m < -0.005 && rise.change_m > 0.005) {
    parts.push(`但${rise.view.name}的水位升高了 ${length(rise.change_m)}。`);
  }
  if (flooded.length > 0) {
    parts.push(
      wasFlooded.length > 0
        ? `會淹的斷面${wasFlooded.length === flooded.length ? "一樣是" : `從 ${wasFlooded.length} 個變成`} ${flooded.length} 個，最嚴重的地方水位還比岸頂高 ${length(worst.over_m)}。`
        : `原本不會淹，現在有 ${flooded.length} 個斷面會淹。`,
    );
  } else {
    parts.push(`最接近岸頂的是${worst.view.name}的${SIDE_NAME[worst.side]}，還有 ${length(worst.over_m)}。`);
  }
  return {
    tone: flooded.length > 0 ? "bad" : now.tone,
    headline: `${work}後，${effect}${outcome}。`,
    detail: parts.join(""),
    focusId: worst.view.id,
  };
}

