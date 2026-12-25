// 問答的資料，全部來自 content/。增減題目、改選項或建議值都只改那邊。

import parametersJson from "../../content/parameters.json";
import rainJson from "../../content/rain.json";
import scenariosJson from "../../content/scenarios.json";
import type { RainSeries, UniformRain } from "../../contracts/generated/contracts";

export type Values = Record<string, number | string>;

export interface NumberSpec {
  key: string;
  label: string;
  unit: string;
  min: number;
  max: number;
  step: number;
  default: number;
}

export interface Option {
  id: string;
  label: string;
  description: string;
  values: Values;
  /** 選了這個選項才要再填的數字。 */
  fields?: NumberSpec[];
}

interface QuestionBase {
  id: string;
  question: string;
  help: string;
  /** content/terms.json 的 id。 */
  terms: string[];
  /** 套用建議值時的說明，{…} 由答案填入。 */
  assumption: string;
}

export interface NumberQuestion extends QuestionBase {
  kind: "number";
  fields: NumberSpec[];
}

/** 選擇題。雨量題的選項來自 rain.json，載入時就整理成同一種形狀。 */
export interface ChoiceQuestion extends QuestionBase {
  kind: "choice";
  default: string;
  options: Option[];
}

export type Question = NumberQuestion | ChoiceQuestion;

export interface Scenario {
  id: string;
  model: "urban" | "river";
  title: string;
  summary: string;
  questions: string[];
  /** 不問、直接套用建議值的題目，確認時可以改。 */
  advanced: string[];
  defaults: Record<string, string | Record<string, number>>;
  notice: string | null;
}

export interface RainScenario {
  id: string;
  label: string;
  description: string;
  rain: UniformRain | RainSeries;
  peak_mm_per_h: number;
}

export const RAINS = rainJson.scenarios as RainScenario[];
export const CUSTOM_RAIN = "custom";

const RAIN_OPTIONS: Option[] = [
  ...RAINS.map(({ id, label, description }) => ({ id, label, description, values: { rain: id } })),
  {
    id: CUSTOM_RAIN,
    label: "自訂",
    description: "自己填下多久、下多少，假設雨平均地下",
    values: { rain: CUSTOM_RAIN },
    fields: [
      { key: "hours", label: "下多久", unit: "小時", min: 0.5, max: 72, step: 0.5, default: 2 },
      { key: "total_mm", label: "總共下多少", unit: "毫米", min: 1, max: 2000, step: 10, default: 80 },
    ],
  },
];

type RawQuestion = Omit<QuestionBase, "id"> & { id: string; kind: string } & Record<string, unknown>;

const QUESTIONS = new Map(
  (parametersJson.questions as unknown as RawQuestion[]).map((raw) => [
    raw.id,
    (raw.kind === "rain"
      ? { ...raw, kind: "choice", options: RAIN_OPTIONS }
      : raw) as unknown as Question,
  ]),
);

export const SCENARIOS = scenariosJson as unknown as Scenario[];

export function getScenario(id: string): Scenario {
  const found = SCENARIOS.find((scenario) => scenario.id === id);
  if (!found) throw new Error(`content/scenarios.json 沒有 ${id}`);
  return found;
}

/** 取得題目，並換上這個情境專用的建議值。 */
export function getQuestion(scenario: Scenario, id: string): Question {
  const question = QUESTIONS.get(id);
  if (!question) throw new Error(`content/parameters.json 沒有 ${id}`);
  const override = scenario.defaults[id];
  if (override === undefined) return question;
  if (question.kind === "choice") return { ...question, default: override as string };
  return {
    ...question,
    fields: question.fields.map((field) => ({
      ...field,
      default: (override as Record<string, number>)[field.key] ?? field.default,
    })),
  };
}

export interface FixedValues {
  contraction: number;
  expansion: number;
}

export const FIXED = parametersJson.fixed.find((item) => item.id === "contraction_expansion")!
  .values as FixedValues;
