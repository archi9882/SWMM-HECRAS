import { expect, test } from "vitest";
import sample from "../../../content/examples/urban.project.json";
import { isAssumed, rename, type Selection, type UrbanProject } from "../project";
import {
  addItem,
  connect,
  convertLink,
  deleteItem,
  editItem,
  emptyUrban,
  nextStep,
  setRain,
  UNCONNECTED,
} from "./ops";

const example = () =>
  ({ ...sample, model: { ponds: [], orifices: [], ...sample.model } }) as unknown as UrbanProject;

const at = (kind: Selection["kind"], id: string): Selection => ({ kind, id });

function link(project: UrbanProject, from: Selection, to: Selection): UrbanProject {
  const result = connect(project, from, to);
  if (!result.ok) throw new Error(result.reason);
  return result.project;
}

/** 土地、三個人孔、出口，還沒接。 */
function scattered(): UrbanProject {
  let project = emptyUrban();
  project = addItem(project, "catchment", 0, 0).project;
  for (const x of [0, 100, 200]) project = addItem(project, "junction", x, 100).project;
  return addItem(project, "outfall", 300, 100).project;
}

test("照著提示做就能從空白畫布完成模型", () => {
  let project = emptyUrban();
  const done: string[] = [];
  for (let step = nextStep(project.model); step; step = nextStep(project.model)) {
    done.push(step.text);
    if (step.tool !== "connect") project = addItem(project, step.tool, done.length * 50, 0).project;
    else if (step.text.includes("土地")) project = link(project, at("catchment", "C1"), at("junction", "J1"));
    else project = link(project, at("junction", "J1"), at("outfall", "O1"));
    expect(done.length).toBeLessThan(10);
  }
  expect(done).toHaveLength(5);
  expect(project.model.conduits).toHaveLength(1);
});

test("接起來後，水管一路往下游降低，不管接的順序", () => {
  const nodes = [at("junction", "J1"), at("junction", "J2"), at("junction", "J3"), at("outfall", "O1")];
  for (const order of [
    [0, 1, 2],
    [2, 1, 0],
    [1, 0, 2],
  ]) {
    let project = scattered();
    for (const i of order) project = link(project, nodes[i], nodes[i + 1]);
    const levels = [...project.model.junctions, ...project.model.outfalls].map((n) => n.invert_m);
    expect(levels).toEqual(levels.toSorted((a, b) => b - a));
    expect(new Set(levels).size).toBe(4);
  }
});

test("使用者填過的高程不會被自動調整", () => {
  let project = editItem(scattered(), at("junction", "J2"), "invert_m", 20);
  project = link(project, at("junction", "J2"), at("junction", "J3"));
  expect(project.model.junctions[1].invert_m).toBe(20);
  expect(project.model.junctions[2].invert_m).toBe(8.5);
  project = link(project, at("junction", "J1"), at("junction", "J2"));
  expect(project.model.junctions[1].invert_m).toBe(20);
  expect(project.model.junctions[0].invert_m).toBe(20.5);
});

test("水管接成一圈不會當掉", () => {
  let project = scattered();
  project = link(project, at("junction", "J1"), at("junction", "J2"));
  project = link(project, at("junction", "J2"), at("junction", "J3"));
  project = link(project, at("junction", "J3"), at("junction", "J1"));
  expect(project.model.conduits).toHaveLength(3);
});

test("不合理的連接會說明原因，不改模型", () => {
  const project = example();
  const refused = (from: Selection, to: Selection) => {
    const result = connect(project, from, to);
    return result.ok ? null : result.reason;
  };
  expect(refused(at("outfall", "O1"), at("junction", "J1"))).toContain("終點");
  expect(refused(at("junction", "J1"), at("catchment", "C1"))).toContain("先點土地");
  expect(refused(at("junction", "J2"), at("junction", "J1"))).toContain("已經接在一起");
  expect(refused(at("junction", "J1"), at("junction", "J1"))).toContain("不一樣");
});

test("刪除人孔會帶走水管，並把其他物件的假設對到正確位置", () => {
  let project = scattered();
  project = link(project, at("junction", "J1"), at("junction", "J2"));
  project = link(project, at("junction", "J2"), at("junction", "J3"));
  project = link(project, at("junction", "J3"), at("outfall", "O1"));
  project = editItem(project, at("junction", "J3"), "depth_m", 3);
  project = deleteItem(project, at("junction", "J1"));
  expect(project.model.junctions.map((n) => n.id)).toEqual(["J2", "J3"]);
  expect(project.model.conduits.map((c) => c.id)).toEqual(["P2", "P3"]);
  expect(project.model.catchments[0].outlet_id).toBe(UNCONNECTED);
  expect(isAssumed(project, "/model/junctions/0/depth_m")).toBe(true);
  expect(isAssumed(project, "/model/junctions/1/depth_m")).toBe(false);
  expect(isAssumed(project, "/model/junctions/2")).toBe(false);
  const labels = project.assumptions.filter((a) => a.path.startsWith("/model/conduits/"));
  expect(labels.every((a) => a.label.includes(a.path.includes("/0/") ? "2 號" : "3 號"))).toBe(true);
});

test("改數值後不再是假設，改粗細也算改了形狀", () => {
  const before = link(scattered(), at("junction", "J1"), at("junction", "J2"));
  expect(isAssumed(before, "/model/conduits/0/shape")).toBe(true);
  const after = editItem(before, at("conduit", "P1"), "shape/diameter_m", 0.8);
  expect(after.model.conduits[0].shape).toEqual({ type: "circle", diameter_m: 0.8 });
  expect(isAssumed(after, "/model/conduits/0/shape")).toBe(false);
  expect(isAssumed(after, "/model/conduits/0/length_m")).toBe(true);
  expect(before.model.conduits[0].shape).toEqual({ type: "circle", diameter_m: 0.6 });
});

test("改名時假設說明跟著改", () => {
  const project = rename(example(), "/model/catchments/0", "學校");
  expect(project.assumptions[0].label).toBe("「學校」沒鋪水泥的地方假設為一般土壤");
});

test("流動寬度跟著面積走，使用者改過就不動", () => {
  const land = at("catchment", "C1");
  let project = editItem(example(), land, "area_ha", 4);
  expect(project.model.catchments[0].width_m).toBe(200);
  project = editItem(project, land, "width_m", 50);
  project = editItem(project, land, "area_ha", 1);
  expect(project.model.catchments[0].width_m).toBe(50);
});

test("滯洪池往外接是放流孔，可以改成水管再改回來", () => {
  let { project } = addItem(example(), "pond", 0, 0);
  project = link(project, at("junction", "J1"), at("pond", "T1"));
  const result = connect(project, at("pond", "T1"), at("junction", "J2"));
  if (!result.ok) throw new Error(result.reason);
  expect(result.selection).toEqual({ kind: "orifice", id: "R1" });
  expect(result.project.model.ponds[0].invert_m).toBeLessThan(8.5);
  const pipe = convertLink(result.project, result.selection);
  expect(pipe.selection).toEqual({ kind: "conduit", id: "P5" });
  expect(pipe.project.model.orifices).toEqual([]);
  expect(convertLink(pipe.project, pipe.selection).project.model.orifices).toHaveLength(1);
});

test("換成比較久的雨，模擬時間會跟著加長", () => {
  const project = setRain(example(), {
    type: "series",
    label: "自訂",
    interval_min: 60,
    depths_mm: [10, 20, 30, 40, 50, 60],
  });
  expect(project.model.simulation.duration_min).toBe(480);
});
