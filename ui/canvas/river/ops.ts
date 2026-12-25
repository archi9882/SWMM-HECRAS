// 河道模型的編輯動作。

import type {
  CrossSection,
  FlowProfile,
  Reach,
  SectionPoint,
} from "../../../contracts/generated/contracts";
import parameters from "../../../content/parameters.json";
import rain from "../../../content/rain.json";
import {
  assume,
  change,
  freshId,
  freshName,
  insertAt,
  removeAt,
  type RiverProject,
  round,
  settle,
} from "../project";

/** 第一版只有一條河段。 */
export const REACH = "/model/reaches/0";
export const SECTIONS = `${REACH}/sections`;

export const BED_MATERIALS = parameters.questions
  .find((question) => question.id === "bed_material")!
  .options!.map((option) => ({
    id: option.id,
    label: option.label,
    n: (option.values as { channel: number }).channel,
  }));

export const reachOf = (project: RiverProject): Reach => project.model.reaches[0];

export const lowest = (section: CrossSection) => Math.min(...section.points.map((p) => p.z_m));

export const isBank = (section: CrossSection, index: number) => {
  const x = section.points[index]?.x_m;
  return { left: x === section.left_bank_x_m, right: x === section.right_bank_x_m };
};

/** 岸頂高程。同一個位置有好幾點時（垂直牆面）取最高的。 */
export const bankLevel = (section: CrossSection, side: "left" | "right") => {
  const x = side === "left" ? section.left_bank_x_m : section.right_bank_x_m;
  return Math.max(
    ...section.points.filter((p) => Math.abs(p.x_m - x) < 1e-6).map((p) => p.z_m),
  );
};

export function emptyRiver(): RiverProject {
  const slope = 0.002;
  const length = 500;
  const heavy = rain.scenarios.find((scenario) => scenario.id === rain.default)!;
  const estimate = {
    runoff_coefficient: 0.65,
    intensity_mm_per_h: heavy.peak_mm_per_h,
    area_ha: 100,
  };
  const section = (number: number, station: number): CrossSection => {
    const bed = 10 + slope * station;
    const at = (x_m: number, height: number) => ({ x_m, z_m: round(bed + height) });
    return {
      id: `S${number}`,
      name: `斷面 ${number}`,
      station_m: station,
      points: [
        at(0, 6),
        at(1, 3.15),
        at(30, 3),
        at(35, 0),
        at(45, 0),
        at(50, 3),
        at(79, 3.15),
        at(80, 6),
      ],
      left_bank_x_m: 30,
      right_bank_x_m: 50,
      roughness: { left: 0.05, channel: 0.03, right: 0.05 },
      left_length_m: null,
      right_length_m: null,
      contraction: 0.1,
      expansion: 0.3,
    };
  };
  const project: RiverProject = {
    schema_version: 1,
    name: "我的河道模型",
    model: {
      type: "river",
      reaches: [
        {
          id: "R1",
          name: "主河道",
          sections: [section(1, length), section(2, length / 2), section(3, 0)],
        },
      ],
      flow: {
        type: "steady",
        profiles: [
          {
            id: "F1",
            name: heavy.label,
            discharge_cms: rational(estimate),
            downstream: { type: "normal_depth", slope },
            estimate,
          },
        ],
      },
    },
    assumptions: [],
  };
  reachOf(project).sections.forEach((item, index) => {
    const path = `${SECTIONS}/${index}`;
    assume(project, `${path}/station_m`, `「${item.name}」的位置假設離最下游 ${item.station_m} 公尺`);
    assume(project, `${path}/points`, `「${item.name}」的形狀假設為底寬 10、岸頂寬 20、深 3 公尺`);
    assume(
      project,
      `${path}/roughness`,
      `「${item.name}」的河裡假設為泥沙，水流受阻程度（曼寧係數 n）為 0.03`,
    );
  });
  assume(
    project,
    "/model/flow/profiles/0/discharge_cms",
    "水量用估算的：上游 100 公頃的丘陵或森林，下大雨，約每秒 7.2 立方公尺",
  );
  assume(project, "/model/flow/profiles/0/downstream", "下游假設沒有東西擋水");
  return project;
}

/** 合理化公式，每秒立方公尺。 */
export const rational = (estimate: NonNullable<FlowProfile["estimate"]>) =>
  round((estimate.runoff_coefficient * estimate.intensity_mm_per_h * estimate.area_ha) / 360, 2);

/** 修改斷面。mutate 收到的是複本，field 是被使用者填過的欄位。 */
export function editSection(
  project: RiverProject,
  id: string,
  field: string,
  mutate: (section: CrossSection) => void,
): RiverProject {
  return change(project, (draft) => {
    const index = reachOf(draft).sections.findIndex((section) => section.id === id);
    if (index < 0) return;
    mutate(reachOf(draft).sections[index]);
    settle(draft, `${SECTIONS}/${index}/${field}`);
  });
}

/** 斷面能移動的範圍，不能越過前後的斷面。 */
export function stationRange(reach: Reach, index: number): [number, number] {
  const above = reach.sections[index - 1];
  const below = reach.sections[index + 1];
  return [below ? below.station_m + 1 : 0, above ? above.station_m - 1 : 1_000_000];
}

export function moveSection(project: RiverProject, id: string, station: number): RiverProject {
  const index = reachOf(project).sections.findIndex((section) => section.id === id);
  const [min, max] = stationRange(reachOf(project), index);
  if (min > max) return project;
  return editSection(project, id, "station_m", (section) => {
    section.station_m = round(Math.min(Math.max(station, min), max), 1);
  });
}

/** 在這個斷面和下一個斷面的正中間加一個，形狀取兩邊的中間值。最下游的斷面則加在它的上游。 */
export function addSection(
  project: RiverProject,
  afterId: string,
): { project: RiverProject; id: string } | { reason: string } {
  const { sections } = reachOf(project);
  const at = sections.findIndex((section) => section.id === afterId);
  const upper = Math.min(at, sections.length - 2);
  const [above, below] = [sections[upper], sections[upper + 1]];
  if (above.station_m - below.station_m < 2) return { reason: "這兩個斷面太近，中間放不下。" };
  const id = freshId(
    "S",
    sections.map((section) => section.id),
  );
  const middle: CrossSection = {
    ...blend(above, below),
    id,
    name: freshName(
      "斷面 #",
      sections.map((section) => section.name),
    ),
    station_m: round((above.station_m + below.station_m) / 2, 1),
  };
  return {
    id,
    project: change(project, (draft) => {
      insertAt(draft, SECTIONS, upper + 1, middle);
      const path = `${SECTIONS}/${upper + 1}`;
      assume(draft, `${path}/points`, `「${middle.name}」的形狀取自前後兩個斷面的中間值`);
    }),
  };
}

function blend(above: CrossSection, below: CrossSection): CrossSection {
  const bankAt = (section: CrossSection, x: number) =>
    section.points.findIndex((point) => point.x_m === x);
  const banks = (section: CrossSection) => [
    bankAt(section, section.left_bank_x_m),
    bankAt(section, section.right_bank_x_m),
  ];
  const [left, right] = banks(above);
  const [otherLeft, otherRight] = banks(below);
  const copy = structuredClone(above);
  // 分段長度是到下一個斷面的距離，中間加了斷面後就不適用
  copy.left_length_m = null;
  copy.right_length_m = null;
  if (above.points.length === below.points.length && left === otherLeft && right === otherRight) {
    copy.points = above.points.map((point, index) => ({
      x_m: round((point.x_m + below.points[index].x_m) / 2),
      z_m: round((point.z_m + below.points[index].z_m) / 2),
    }));
    if (left >= 0) copy.left_bank_x_m = copy.points[left].x_m;
    if (right >= 0) copy.right_bank_x_m = copy.points[right].x_m;
  } else {
    // 點數不同就沿用上游的形狀，只調整高低
    const drop = (lowest(above) - lowest(below)) / 2;
    for (const point of copy.points) point.z_m = round(point.z_m - drop);
  }
  return copy;
}

export function deleteSection(project: RiverProject, id: string): RiverProject | null {
  const { sections } = reachOf(project);
  const index = sections.findIndex((section) => section.id === id);
  if (index < 0 || sections.length <= 2) return null;
  return change(project, (draft) => {
    const above = reachOf(draft).sections[index - 1];
    if (above) {
      above.left_length_m = null;
      above.right_length_m = null;
    }
    removeAt(draft, SECTIONS, index);
  });
}

// ---- 斷面上的地形點 ----

/** 移動一點。左右不能越過旁邊的點，岸頂跟著它的點走。 */
export function movePoint(section: CrossSection, index: number, x: number, z: number): void {
  const { points } = section;
  const point = points[index];
  const { left, right } = isBank(section, index);
  // 垂直牆面有兩點在同一個位置，岸頂留在另一點就不用跟著動
  const shared = points.some((other, i) => i !== index && other.x_m === point.x_m);
  let min = points[index - 1]?.x_m ?? -Infinity;
  let max = points[index + 1]?.x_m ?? Infinity;
  // 左右岸不能碰在一起
  if (left) max = Math.min(max, section.right_bank_x_m - 0.1);
  if (right) min = Math.max(min, section.left_bank_x_m + 0.1);
  point.x_m = round(Math.max(min, Math.min(max, x)));
  point.z_m = round(z);
  if (left && !shared) section.left_bank_x_m = point.x_m;
  if (right && !shared) section.right_bank_x_m = point.x_m;
}

/** 在這一點和右邊那一點的中間加一點，回傳新點的位置。 */
export function addPoint(section: CrossSection, index: number): number {
  const at = Math.min(index, section.points.length - 2);
  const [a, b] = [section.points[at], section.points[at + 1]];
  section.points.splice(at + 1, 0, {
    x_m: round((a.x_m + b.x_m) / 2),
    z_m: round((a.z_m + b.z_m) / 2),
  });
  return at + 1;
}

/** 這一點不能刪的原因，可以刪就是 null。 */
export function whyKeepPoint(section: CrossSection, index: number): string | null {
  if (section.points.length <= 3) return "至少要有 3 個點。";
  const { left, right } = isBank(section, index);
  const shared = section.points.some(
    (other, i) => i !== index && other.x_m === section.points[index].x_m,
  );
  if ((left || right) && !shared) return `請先把${left ? "左岸" : "右岸"}改到別的點。`;
  return null;
}

/** 換上整組地形點，並猜左右岸：從最低點往兩側走，第一個不再明顯變高的點。 */
export function replacePoints(section: CrossSection, points: SectionPoint[]): void {
  const floor = Math.min(...points.map((point) => point.z_m));
  const first = points.findIndex((point) => point.z_m === floor);
  const last = points.findLastIndex((point) => point.z_m === floor);
  const climb = (start: number, step: 1 | -1) => {
    let at = start;
    for (let next = at + step; next >= 0 && next < points.length; next += step) {
      const rise = points[next].z_m - points[at].z_m;
      const run = Math.abs(points[next].x_m - points[at].x_m);
      // 離開河底後，坡度小於 5% 就當作已經到岸上
      if (rise <= run * 0.05 && points[at].z_m > floor + 0.2) break;
      at = next;
    }
    return points[at].x_m;
  };
  section.points = points;
  section.left_bank_x_m = climb(first, -1);
  section.right_bank_x_m = climb(last, 1);
}

// ---- 水量 ----

export function editFlow(
  project: RiverProject,
  index: number,
  field: "discharge_cms" | "downstream" | "name",
  mutate: (profile: FlowProfile) => void,
): RiverProject {
  return change(project, (draft) => {
    mutate(draft.model.flow.profiles[index]);
    settle(draft, `/model/flow/profiles/${index}/${field}`);
  });
}

/** 整條河平均每公尺降多少，給正常水深用。 */
export function averageSlope(reach: Reach): number {
  const first = reach.sections[0];
  const last = reach.sections[reach.sections.length - 1];
  const slope = (lowest(first) - lowest(last)) / (first.station_m - last.station_m);
  return slope > 0 ? Number(slope.toPrecision(3)) : 0.001;
}
