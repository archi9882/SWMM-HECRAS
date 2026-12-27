// 建模時記下「哪個欄位來自哪一題」，用來列出假設值，也用來從計算錯誤找回要改的題目。

import type { Assumption, Issue, Project } from "../../../contracts/generated/contracts";
import type { Values } from "../content";


export interface Answer {
  values: Values;
  /** 選擇題選了哪個選項，數字題是 null。 */
  option: string | null;
  /** 套用建議值時的說明，使用者自己回答的是 null。 */
  assumption: string | null;
}

/** 依題目代碼取得答案。情境沒有問的題目回傳建議值，並算成假設。 */
export type Answers = (questionId: string) => Answer;

/** 答案彼此矛盾，沒辦法畫出模型。message 直接給使用者看。 */
export class AnswerConflict extends Error {
  constructor(
    readonly questionId: string,
    message: string,
  ) {
    super(message);
  }
}

export interface Built {
  project: Project;
  /** 欄位位置（JSON Pointer）對應的題目。 */
  sources: Record<string, string>;
}

export class Draft {
  private readonly sources: Record<string, string> = {};
  private readonly assumptions: Assumption[] = [];

  constructor(private readonly answers: Answers) {}

  number(questionId: string, key: string): number {
    const value = this.answers(questionId).values[key];
    if (typeof value !== "number" || !Number.isFinite(value)) {
      throw new Error(`題目 ${questionId} 沒有數值 ${key}`);
    }
    return value;
  }

  text(questionId: string, key: string): string {
    const value = this.answers(questionId).values[key];
    if (typeof value !== "string") throw new Error(`題目 ${questionId} 沒有 ${key}`);
    return value;
  }

  /** 記下 path 的值由 questionId 決定。 */
  from(questionId: string, path: string): void {
    this.sources[path] = questionId;
    const label = this.answers(questionId).assumption;
    if (label !== null) this.assumptions.push({ path, label });
  }

  finish(name: string, model: Project["model"]): Built {
    return {
      project: { schema_version: 1, name, model, assumptions: this.assumptions },
      sources: this.sources,
    };
  }
}

const COLLECTIONS: Record<string, string> = {
  catchment: "catchments",
  junction: "junctions",
  outfall: "outfalls",
  conduit: "conduits",
  pond: "ponds",
  orifice: "orifices",
};

/** 找出造成這個問題的題目。找不到就回傳 null。 */
export function questionForIssue(built: Built, issue: Issue): string | null {
  const target = issue.target;
  if (!target) return null;
  const prefix = pathOf(built.project, target.kind, target.id);
  if (prefix === null) return null;
  const candidates = Object.entries(built.sources).filter(
    ([path]) => path === prefix || path.startsWith(`${prefix}/`),
  );
  const exact = candidates.find(([path]) => target.field && path.startsWith(`${prefix}/${target.field}`));
  return (exact ?? candidates[0])?.[1] ?? null;
}

function pathOf(project: Project, kind: string, id: string | null): string | null {
  const model = project.model;
  const index = (items: Array<{ id: string }>) => items.findIndex((item) => item.id === id);
  if (model.type === "river") {
    if (kind === "section") {
      const at = index(model.reaches[0]!.sections);
      return at < 0 ? null : `/model/reaches/0/sections/${at}`;
    }
    if (kind === "flow_profile") {
      const at = index(model.flow.profiles);
      return at < 0 ? null : `/model/flow/profiles/${at}`;
    }
    return null;
  }
  if (model.type === "swmm") return null;
  if (kind === "rain" || kind === "simulation") return `/model/${kind}`;
  const key = COLLECTIONS[kind];
  if (!key) return null;
  const at = index(model[key as "catchments"]);
  return at < 0 ? null : `/model/${key}/${at}`;
}
