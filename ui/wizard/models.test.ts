import { describe, expect, test } from "vitest";
import type { RiverModel, UrbanModel } from "../../contracts/generated/contracts";
import { getTerm } from "../components";
import { choose, type Replies, resolve } from "./answers";
import { AnswerConflict, buildModels, questionForIssue } from "./model";
import { getQuestion, getScenario, type Question, SCENARIOS } from "./content";

const models = (id: string, replies: Replies = {}) =>
  buildModels(id, resolve(getScenario(id), replies));

function pick(scenarioId: string, questionId: string, optionId: string): Replies {
  const question = getQuestion(getScenario(scenarioId), questionId);
  if (question.kind !== "choice") throw new Error(questionId);
  return { [questionId]: choose(question.options.find((o) => o.id === optionId)!) };
}

const given = (questionId: string, numbers: Record<string, number>): Replies => ({
  [questionId]: { numbers, assumed: false },
});

describe.each(SCENARIOS.map((s) => [s.id, s] as const))("情境 %s", (id, scenario) => {
  // 這份檔案由 tests/test_wizard.py 交給真正的引擎計算
  test("全部按「我不知道」的模型", async () => {
    const { main, baseline } = models(id);
    await expect(
      `${JSON.stringify({ main: main.project, baseline: baseline?.project ?? null }, null, 2)}\n`,
    ).toMatchFileSnapshot(`samples/${id}.json`);
  });

  test("每一題的建議值都列在假設裡", () => {
    const { main, baseline } = models(id);
    const labels = [main, baseline].flatMap((m) => m?.project.assumptions.map((a) => a.label) ?? []);
    for (const questionId of [...scenario.questions, ...scenario.advanced]) {
      const { assumption } = resolve(scenario, {})(questionId);
      expect(assumption).not.toMatch(/[{}]|undefined/);
      expect(labels).toContain(assumption);
    }
  });

  test("假設的位置都指到模型裡的值", () => {
    const { project } = models(id).main;
    for (const { path } of project.assumptions) {
      const value = path
        .slice(1)
        .split("/")
        .reduce<unknown>((at, key) => (at as Record<string, unknown>)[key], project);
      expect(value, path).toBeDefined();
    }
  });

  test("每個選項都能畫出模型，或說明為什麼不行", () => {
    for (const questionId of [...scenario.questions, ...scenario.advanced]) {
      const question: Question = getQuestion(scenario, questionId);
      question.terms.forEach(getTerm);
      if (question.kind !== "choice") continue;
      expect(question.options.map((o) => o.id)).toContain(question.default);
      for (const option of question.options) {
        expect(models(id, { [questionId]: choose(option) }).main.project.model).toBeTruthy();
      }
    }
  });
});

test("自己回答的題目不算假設", () => {
  const { project } = models("drainage", given("area", { area_ha: 3 })).main;
  expect(project.assumptions.some((a) => a.path.endsWith("/area_ha"))).toBe(false);
  const model = project.model as UrbanModel;
  expect(model.catchments.map((c) => c.area_ha)).toEqual([1.5, 1.5]);
});

test("水管依序往下接到出口，坡度和答案相同", () => {
  const model = models("drainage", given("pipes", { count: 3, length_m: 50 })).main.project
    .model as UrbanModel;
  expect(model.conduits.map((c) => `${c.from_id}-${c.to_id}`)).toEqual(["J1-J2", "J2-J3", "J3-O1"]);
  expect(model.junctions.map((j) => j.invert_m)).toEqual([10.75, 10.5, 10.25]);
});

test("自訂的雨用平均強度估算河道流量", () => {
  const rain = pick("river-level", "rain", "custom");
  const model = models("river-level", rain).main.project.model as RiverModel;
  expect(model.flow.profiles[0]!.estimate!.intensity_mm_per_h).toBe(40);
});

test("加寬前後的斷面左右對齊，編號相同", () => {
  const { main, baseline } = models("channel");
  const first = (m: typeof main) => (m.project.model as RiverModel).reaches[0]!.sections[0]!;
  const [after, before] = [first(main), first(baseline!)];
  expect(after.id).toBe(before.id);
  expect(after.points.at(-1)!.x_m).toBe(before.points.at(-1)!.x_m);
  const middle = (s: typeof after) => (s.left_bank_x_m + s.right_bank_x_m) / 2;
  expect(middle(after)).toBe(middle(before));
});

test.each([
  ["drainage", given("pipe_size", { diameter_m: 2 }), "manhole_depth"],
  ["pond", given("post_impervious", { impervious_pct: 5 }), "post_impervious"],
  [
    "channel",
    { ...pick("channel", "bed_material", "sand"), ...pick("channel", "improvement", "clear") },
    "improvement",
  ],
])("%s 的答案矛盾時指出要改的題目", (id, replies, questionId) => {
  try {
    models(id, replies);
    expect.unreachable();
  } catch (error) {
    expect(error).toBeInstanceOf(AnswerConflict);
    expect((error as AnswerConflict).questionId).toBe(questionId);
  }
});

test("從計算錯誤找回題目", () => {
  const { main } = models("drainage");
  const issue = { severity: "error", code: "x", message: "x", fix: null } as const;
  const target = { kind: "conduit", id: "P2", field: "shape" } as const;
  expect(questionForIssue(main, { ...issue, target })).toBe("pipe_size");
  expect(questionForIssue(main, { ...issue, target: { kind: "rain", id: null, field: null } })).toBe(
    "rain",
  );
  expect(questionForIssue(main, { ...issue, target: null })).toBeNull();
});
