// 用 7 個 EPA 範例檢查欄位對照和編輯程式。
// 改好的模型由 tests/test_advanced_edits.py 交給引擎，和直接改文字檔的結果比對；
// 改了計畫或編輯程式後用 npx vitest run -u 更新。

import { describe, expect, test } from "vitest";
import type { SwmmModel } from "../../contracts/generated/contracts";
import { addRow, deleteRow, rename, setCell } from "./edit";
import { fieldsOf, type Kind, SECTIONS } from "./fields";
import plans from "./epa/plan.json";

const samples = import.meta.glob<SwmmModel>("./epa/*_Model.json", { eager: true, import: "default" });
const sample = (name: string) => samples[`./epa/${name}.json`];

interface Plan {
  set: { section: string; name: string; column: number; value: string };
  rename: { kind: Kind; from: string; to: string };
  delete: { section: string; name: string; attached: string[] };
  add: { section: string; values: string[] };
}

const rowOf = (model: SwmmModel, section: string, name: string) =>
  model.sections.find((s) => s.name === section)!.rows.findIndex((r) => r.values[0] === name);

const ok = (result: SwmmModel | { error: string }) => {
  if ("error" in result) throw new Error(result.error);
  return result;
};

function apply(model: SwmmModel, plan: Plan): SwmmModel {
  const { set, rename: name, delete: drop, add } = plan;
  model = setCell(model, set.section, rowOf(model, set.section, set.name), set.column, set.value);
  model = ok(rename(model, name.kind, name.from, name.to));
  model = deleteRow(model, drop.section, rowOf(model, drop.section, drop.name));
  const added = addRow(model, add.section);
  const generated = added.model.sections.find((s) => s.name === add.section)!.rows[added.row].values[0];
  model = ok(rename(added.model, "series", generated, add.values[0]));
  add.values.slice(1).forEach((value, i) => {
    model = setCell(model, add.section, added.row, i + 1, value);
  });
  return model;
}

describe.each(Object.keys(plans))("%s", (name) => {
  test("認得的段落，每一欄都有對照", () => {
    const model = sample(name);
    const missing = model.sections.flatMap((section) =>
      SECTIONS[section.name] && SECTIONS[section.name].kind !== "text"
        ? section.rows
            .filter((row) => row.values.length)
            .flatMap((row) =>
              fieldsOf(model, section.name, row.values)
                .slice(0, row.values.length)
                .filter((field) => field.zh.startsWith("欄位 "))
                .map(() => `${section.name}: ${row.values.join(" ")}`),
            )
        : [],
    );
    expect(missing).toEqual([]);
  });

  test("照計畫改值、改名、刪除、新增", async () => {
    const plan = (plans as Record<string, Plan>)[name];
    const before = sample(name);
    const after = apply(before, plan);
    // 刪掉的元件和它的附屬行都不見了
    for (const section of [plan.delete.section, ...plan.delete.attached])
      expect(rowOf(after, section, plan.delete.name), section).toBe(-1);
    // 原本的模型沒有被改到，才能復原
    expect(rowOf(before, plan.delete.section, plan.delete.name)).toBeGreaterThanOrEqual(0);
    await expect(`${JSON.stringify(after, null, 1)}\n`).toMatchFileSnapshot(`epa/edited/${name}.json`);
  });
});
