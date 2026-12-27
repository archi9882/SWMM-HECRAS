import { expect, test } from "vitest";
import type { SwmmModel } from "../../contracts/generated/contracts";
import { addRow, deleteRow, newName, rename, setCell, textOf, withText } from "./edit";
import { fieldsOf, unitText } from "./fields";

const row = (values: string[], comment: string | null = null) => ({ values, comment });

const model: SwmmModel = {
  type: "swmm",
  encoding: "utf-8",
  sections: [
    { name: "TITLE", rows: [row(["Test model"])] },
    { name: "OPTIONS", rows: [row(["FLOW_UNITS", "CMS"])] },
    { name: "JUNCTIONS", rows: [row(["J1", "10"]), row(["J2", "9"], " 註解")] },
    { name: "OUTFALLS", rows: [row(["Out", "8", "FIXED", "8.5"]), row(["O2", "8", "FREE", "NO"])] },
    { name: "CONDUITS", rows: [row(["C1", "J1", "J2", "100", "0.013", "0", "0"])] },
    { name: "XSECTIONS", rows: [row(["C1", "CIRCULAR", "1", "0", "0", "0"])] },
    { name: "CONTROLS", rows: [row(["RULE", "R1"]), row(["IF", "NODE", "J1", "DEPTH", ">", "J1"])] },
    { name: "COORDINATES", rows: [row(["J1", "0", "0"]), row(["J2", "1", "1"])] },
    { name: "VERTICES", rows: [row(["C1", "0.5", "0.5"])] },
  ],
};

const values = (m: SwmmModel, section: string) =>
  m.sections.find((s) => s.name === section)?.rows.map((r) => r.values);

test("改名時定義和所有引用一起改，控制規則只改元件名稱的位置", () => {
  const next = rename(model, "node", "J1", "MH1");
  if ("error" in next) throw new Error(next.error);
  expect(values(next, "JUNCTIONS")![0]).toEqual(["MH1", "10"]);
  expect(values(next, "CONDUITS")![0].slice(0, 3)).toEqual(["C1", "MH1", "J2"]);
  expect(values(next, "COORDINATES")![0][0]).toBe("MH1");
  // IF NODE J1 DEPTH > J1：只有 NODE 後面那個是元件
  expect(values(next, "CONTROLS")![1]).toEqual(["IF", "NODE", "MH1", "DEPTH", ">", "J1"]);
  // 原本的模型不變，才能復原
  expect(values(model, "JUNCTIONS")![0][0]).toBe("J1");
});

test("改名不能撞名、不能空白，也不能有空白或分號", () => {
  expect(rename(model, "node", "J1", "J2")).toEqual({ error: "已經有叫「J2」的同類元件了。" });
  expect(rename(model, "node", "J1", " ")).toHaveProperty("error");
  expect(rename(model, "node", "J1", "a b")).toHaveProperty("error");
  // 不同種類可以同名（管線可以叫 J1）
  expect(rename(model, "link", "C1", "J1")).not.toHaveProperty("error");
  expect(rename(model, "node", "J1", "J1")).toBe(model);
});

test("刪除元件時，屬於它的行一起刪除；引用它的其他元件留著", () => {
  const next = deleteRow(model, "CONDUITS", 0);
  expect(values(next, "CONDUITS")).toEqual([]);
  expect(values(next, "XSECTIONS")).toEqual([]);
  expect(values(next, "VERTICES")).toEqual([]);
  const node = deleteRow(model, "JUNCTIONS", 0);
  expect(values(node, "COORDINATES")).toEqual([["J2", "1", "1"]]);
  expect(values(node, "CONDUITS")![0][1]).toBe("J1");
});

test("改格子：補齊中間的空欄位，最後的空欄位去掉", () => {
  expect(values(setCell(model, "JUNCTIONS", 0, 3, "0.5"), "JUNCTIONS")![0]).toEqual(["J1", "10", "", "0.5"]);
  expect(values(setCell(model, "OUTFALLS", 1, 3, ""), "OUTFALLS")![1]).toEqual(["O2", "8", "FREE"]);
  // 註解跟著那一行
  expect(setCell(model, "JUNCTIONS", 1, 1, "8").sections[2].rows[1].comment).toBe(" 註解");
});

test("新增：給不重複的名稱；沒有的段落照存檔順序建立", () => {
  expect(newName(model, "JUNCTIONS")).toBe("J3");
  expect(newName(model, "OUTFALLS")).toBe("O3");
  const added = addRow(model, "PUMPS");
  expect(added.model.sections.map((s) => s.name).indexOf("PUMPS")).toBe(5);
  expect(values(added.model, "PUMPS")).toEqual([["P1"]]);
});

test("文字段落：引號和註解可以來回轉換", () => {
  const text = 'RULE R1\nIF NODE J1 DEPTH > 2 ;水深\nTHEN PUMP "P 1" STATUS = ON';
  const next = withText(model, "CONTROLS", text);
  expect(values(next, "CONTROLS")![2]).toEqual(["THEN", "PUMP", "P 1", "STATUS", "=", "ON"]);
  expect(next.sections.find((s) => s.name === "CONTROLS")!.rows[1].comment).toBe("水深");
  expect(textOf(next.sections.find((s) => s.name === "CONTROLS"))).toBe(text);
  expect(values(withText(model, "TITLE", "A  title; note"), "TITLE")).toEqual([["A  title"]]);
});

test("欄位依出口類型變化；單位依流量單位換成公制", () => {
  const zh = (values: string[]) => fieldsOf(model, "OUTFALLS", values).map((f) => f.zh);
  expect(zh(["Out", "8", "FIXED", "8.5"])[3]).toBe("固定水位");
  expect(zh(["O2", "8", "FREE", "NO"])[3]).toBe("防逆閘門");
  const elev = fieldsOf(model, "JUNCTIONS", ["J1", "10"])[1];
  expect(unitText(model, elev.unit)).toBe("m");
  expect(unitText(model, fieldsOf(model, "CONDUITS", [])[7].unit)).toBe("CMS");
});
