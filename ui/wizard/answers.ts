// 使用者的回答，以及把回答換成建模要用的數值。

import type { Answer, Answers } from "./model/draft";
import { getQuestion, type NumberSpec, type Option, type Question, type Scenario } from "./content";

export interface Reply {
  /** 選擇題選了哪一個。 */
  option?: string;
  numbers: Record<string, number>;
  /** 按了「我不知道」而套用的建議值。 */
  assumed: boolean;
}

/** 還沒回答的題目不在裡面。 */
export type Replies = Record<string, Reply>;

const defaults = (fields: NumberSpec[] = []) =>
  Object.fromEntries(fields.map((field) => [field.key, field.default]));

export function optionOf(question: Question, reply: Reply | undefined): Option | null {
  if (question.kind !== "choice") return null;
  return question.options.find((option) => option.id === reply?.option) ?? null;
}

/** 目前這個回答底下要填的數字。 */
export function fieldsOf(question: Question, reply: Reply | undefined): NumberSpec[] {
  return question.kind === "number" ? question.fields : (optionOf(question, reply)?.fields ?? []);
}

export function suggested(question: Question): Reply {
  if (question.kind === "number") return { numbers: defaults(question.fields), assumed: true };
  return { ...choose(question.options.find((o) => o.id === question.default)!), assumed: true };
}

export function choose(option: Option): Reply {
  return { option: option.id, numbers: defaults(option.fields), assumed: false };
}

/** 改一個數字。只要動過，就算是使用者自己的回答。 */
export function fill(reply: Reply | undefined, key: string, value: number): Reply {
  return { ...reply, numbers: { ...reply?.numbers, [key]: value }, assumed: false };
}

export function isComplete(question: Question, reply: Reply | undefined): reply is Reply {
  if (!reply || (question.kind === "choice" && !optionOf(question, reply))) return false;
  return fieldsOf(question, reply).every((field) => reply.numbers[field.key] !== undefined);
}

/** 給摘要看的一行字，例如「2 段，每段長度 100 公尺」。 */
export function describe(question: Question, reply: Reply): string {
  const numbers = fieldsOf(question, reply).map((field, _, all) => {
    const value = `${reply.numbers[field.key]}${field.unit === "%" ? "" : " "}${field.unit}`;
    return all.length > 1 || question.kind === "choice" ? `${field.label} ${value}` : value;
  });
  return [optionOf(question, reply)?.label, ...numbers].filter(Boolean).join("，");
}

export function assumptionText(question: Question, reply: Reply): string {
  const option = optionOf(question, reply);
  const values: Record<string, unknown> = {
    label: option?.label,
    description: option?.description.replace(/。$/, ""),
    ...reply.numbers,
  };
  return question.assumption.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ""));
}

/** 沒回答完的題目一律採用建議值，並算成假設。 */
export function resolve(scenario: Scenario, replies: Replies): Answers {
  const cache = new Map<string, Answer>();
  return (id) => {
    let answer = cache.get(id);
    if (!answer) {
      const question = getQuestion(scenario, id);
      const given = replies[id];
      const reply = isComplete(question, given) ? given : suggested(question);
      answer = {
        values: { ...optionOf(question, reply)?.values, ...reply.numbers },
        option: optionOf(question, reply)?.id ?? null,
        assumption: reply.assumed ? assumptionText(question, reply) : null,
      };
      cache.set(id, answer);
    }
    return answer;
  };
}
