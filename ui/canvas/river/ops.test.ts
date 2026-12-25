import { expect, test } from "vitest";
import sample from "../../../content/examples/river.project.json";
import { isAssumed, type RiverProject } from "../project";
import {
  addPoint,
  addSection,
  averageSlope,
  deleteSection,
  editSection,
  emptyRiver,
  movePoint,
  moveSection,
  reachOf,
  replacePoints,
  whyKeepPoint,
} from "./ops";

const example = () => structuredClone(sample) as unknown as RiverProject;
const names = (project: RiverProject) => reachOf(project).sections.map((s) => s.name);

test("加斷面取中間值，假設的位置跟著移", () => {
  const added = addSection(example(), "S2");
  if ("reason" in added) throw new Error(added.reason);
  const { sections } = reachOf(added.project);
  expect(added.id).toBe("S7");
  expect(sections[2]).toMatchObject({ id: "S7", station_m: 350, left_bank_x_m: 30 });
  expect(sections[2].points[3].z_m).toBeCloseTo((10.8 + 10.6) / 2);
  expect(isAssumed(added.project, "/model/reaches/0/sections/2/points")).toBe(true);
  const label = added.project.assumptions.find((a) => a.path.includes("/sections/3/"));
  expect(label?.label).toContain("斷面 3");
});

test("選最下游時加在它的上游，太近就不加", () => {
  let project = example();
  const added = addSection(project, "S6");
  expect("id" in added && reachOf(added.project).sections[5].id).toBe("S7");
  project = moveSection(project, "S2", 499);
  expect(addSection(project, "S1")).toHaveProperty("reason");
});

test("斷面不能越過前後的斷面，至少留兩個", () => {
  let project = moveSection(example(), "S2", 9999);
  expect(reachOf(project).sections[1].station_m).toBe(499);
  project = moveSection(project, "S6", -5);
  expect(reachOf(project).sections[5].station_m).toBe(0);
  for (const id of ["S1", "S2", "S3", "S4"]) project = deleteSection(project, id)!;
  expect(names(project)).toEqual(["斷面 5", "斷面 6"]);
  expect(deleteSection(project, "S5")).toBeNull();
});

test("拖岸頂時左右岸跟著走，而且不會越過旁邊的點", () => {
  const project = editSection(example(), "S1", "points", (section) => {
    movePoint(section, 2, 28, 15);
    movePoint(section, 3, 99, 10.5);
  });
  const [section] = reachOf(project).sections;
  expect(section.left_bank_x_m).toBe(28);
  expect(section.points[3]).toEqual({ x_m: 45, z_m: 10.5 });
  expect(section.points[2].z_m).toBe(15);
});

test("加點與刪點的限制", () => {
  const [section] = reachOf(example()).sections;
  expect(whyKeepPoint(section, 2)).toContain("左岸");
  expect(whyKeepPoint(section, 1)).toBeNull();
  expect(addPoint(section, 3)).toBe(4);
  expect(section.points[4]).toEqual({ x_m: 40, z_m: 11 });
});

test("匯入斷面後猜得到左右岸", () => {
  const [section] = reachOf(example()).sections;
  const { points } = structuredClone(section);
  replacePoints(section, points);
  expect([section.left_bank_x_m, section.right_bank_x_m]).toEqual([30, 50]);
  replacePoints(section, [
    { x_m: 0, z_m: 3 },
    { x_m: 0, z_m: 0 },
    { x_m: 4, z_m: 0 },
    { x_m: 4, z_m: 3 },
  ]);
  expect([section.left_bank_x_m, section.right_bank_x_m]).toEqual([0, 4]);
});

test("空白河道和範例的坡度", () => {
  const project = emptyRiver();
  expect(averageSlope(reachOf(project))).toBe(0.002);
  expect(project.model.flow.profiles[0].discharge_cms).toBe(7.22);
  expect(isAssumed(project, "/model/flow/profiles/0/discharge_cms")).toBe(true);
});
