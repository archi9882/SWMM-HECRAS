// 從 content/ 取建議值與選項，畫布不另外訂數字。

import parameters from "../../content/parameters.json";
import rain from "../../content/rain.json";
import type { RainSeries, UniformRain } from "../../contracts/generated/contracts";

interface QuestionField {
  key: string;
  min?: number;
  max?: number;
  default: number;
}

export interface QuestionOption {
  id: string;
  label: string;
  description: string;
  values: Record<string, number | string>;
}

interface Question {
  id: string;
  default?: unknown;
  fields?: QuestionField[];
  options?: QuestionOption[];
}

const question = (id: string): Question => {
  const found = (parameters.questions as unknown as Question[]).find((item) => item.id === id);
  if (!found) throw new Error(`content/parameters.json 沒有 ${id}`);
  return found;
};

/** 數字題的建議值。 */
export function suggested(id: string, key: string): number {
  const field = question(id).fields?.find((item) => item.key === key);
  if (!field) throw new Error(`content/parameters.json 的 ${id} 沒有 ${key}`);
  return field.default;
}

export const optionsOf = (id: string): QuestionOption[] => question(id).options ?? [];

/** 選擇題建議選項裡的數值。 */
export function suggestedValue(id: string, key: string): number {
  const { default: chosen, options } = question(id);
  return options!.find((option) => option.id === chosen)!.values[key] as number;
}

export interface RainScenario {
  id: string;
  label: string;
  description: string;
  rain: UniformRain | RainSeries;
  peak_mm_per_h: number;
}

export const RAINS = rain.scenarios as RainScenario[];
export const DEFAULT_RAIN = RAINS.find((scenario) => scenario.id === rain.default)!;
