import { expect, test } from "vitest";
import type { SwmmModel } from "../../contracts/generated/contracts";
import { countOf, groupsOf, headerOf, optionOf, shapesOf } from "./sections";

const row = (values: string[], comment: string | null = null) => ({ values, comment });

const model: SwmmModel = {
  type: "swmm",
  encoding: "utf-8",
  sections: [
    { name: "", rows: [row([], "; 檔頭註解")] },
    { name: "OPTIONS", rows: [row(["flow_units", "CFS"]), row(["FLOW_ROUTING", "DYNWAVE"])] },
    { name: "JUNCTIONS", rows: [row([], ";Name Elevation"), row([], ";---- ------"), row(["J1", "1"]), row(["J2", "2"])] },
    { name: "TIMESERIES", rows: [row(["TS", "0:00", "1"]), row(["TS", "1:00", "2"])] },
    { name: "CONDUITS", rows: [row(["C1", "J1", "J2"]), row(["C2", "J2", "NOWHERE"])] },
    { name: "COORDINATES", rows: [row(["J1", "0", "0"]), row(["J2", "10", "20"])] },
    { name: "VERTICES", rows: [row(["C1", "5", "5"])] },
    { name: "POLYGONS", rows: [row(["S1", "-5", "0"]), row(["S1", "0", "30"])] },
    { name: "MYSTERY", rows: [row(["x"])] },
  ],
};

test("列出全部段落，檔案裡有的帶內容，不認得的放在「其他」，檔頭不算段落", () => {
  const groups = groupsOf(model);
  const present = groups.map((g) => [g.label, g.sections.filter((s) => s.section).map((s) => s.name)]);
  expect(present).toEqual([
    ["水文", []],
    ["水理", ["JUNCTIONS", "CONDUITS"]],
    ["入流", []],
    ["水質", []],
    ["資料", ["TIMESERIES"]],
    ["設定", ["OPTIONS"]],
    ["地圖", ["COORDINATES", "VERTICES", "POLYGONS"]],
    ["其他", ["MYSTERY"]],
  ]);
  expect(groups[0].sections.map((s) => s.name)).toContain("RAINGAGES");
});

test("同名的多行算一個；欄位名稱取自 ;;Name 註解；選項不分大小寫", () => {
  const find = (name: string) => model.sections.find((s) => s.name === name)!;
  expect(countOf(find("TIMESERIES"))).toBe(1);
  expect(countOf(find("JUNCTIONS"))).toBe(2);
  expect(headerOf(find("JUNCTIONS"))).toEqual(["Name", "Elevation"]);
  expect(headerOf(find("CONDUITS"))).toBeNull();
  expect(optionOf(model, "FLOW_UNITS")).toBe("CFS");
  expect(optionOf(model, "ROUTING_STEP")).toBeNull();
});

test("地圖：管線經過轉折點，接不到座標的管線不畫，範圍包含集水區", () => {
  const shapes = shapesOf(model);
  expect(shapes.links).toEqual([{ id: "C1", points: [[0, 0], [5, 5], [10, 20]] }]);
  expect(shapes.bounds).toEqual({ x: -5, y: 0, width: 15, height: 30 });
});
