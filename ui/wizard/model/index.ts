import type { Answers, Built } from "./draft";
import { buildImproved, buildRiver, buildUnimproved } from "./river";
import { buildDrainage, buildPond, buildUndeveloped } from "./urban";

export { AnswerConflict, type Answers, type Built, questionForIssue } from "./draft";
export { POND_ID } from "./urban";

export interface Models {
  main: Built;
  /** 用來比較的情況：開發前的地，或改善前的河道。 */
  baseline?: Built & { label: string };
}

const BUILDERS: Record<string, (answers: Answers) => Models> = {
  drainage: (answers) => ({ main: buildDrainage(answers) }),
  pond: (answers) => ({
    main: buildPond(answers),
    baseline: { label: "開發前", ...buildUndeveloped(answers) },
  }),
  "river-level": (answers) => ({ main: buildRiver(answers) }),
  channel: (answers) => ({
    main: buildImproved(answers),
    baseline: { label: "改善前", ...buildUnimproved(answers) },
  }),
};

/** 答案彼此矛盾時拋出 AnswerConflict。 */
export function buildModels(scenarioId: string, answers: Answers): Models {
  const build = BUILDERS[scenarioId];
  if (!build) throw new Error(`情境 ${scenarioId} 還沒有建模方式`);
  return build(answers);
}
