// 答完之後：建立模型、檢查，滯洪池再算出需要的大小。

import type { Issue, Project, RunResult } from "../../contracts/generated/contracts";
import { type AppApi, type EngineId } from "../api";
import { type Replies, resolve } from "./answers";
import { AnswerConflict, type Built, buildModels, POND_ID, questionForIssue } from "./build";
import type { Scenario } from "./content";

export interface Outcome {
  scenarioId: string;
  project: Project;
  /** 用來比較的情況：開發前的地，或改善前的河道。 */
  baseline?: { label: string; project: Project };
}

export interface Problem {
  message: string;
  fix: string | null;
  /** 改哪一題可以解決。 */
  questionId: string | null;
}

export type Finished =
  | { kind: "done"; outcome: Outcome }
  | { kind: "problems"; problems: Problem[] }
  | { kind: "cancelled" };

export async function finish(
  scenario: Scenario,
  replies: Replies,
  api: Pick<AppApi, "check" | "run" | "size_pond">,
): Promise<Finished> {
  let models;
  try {
    models = buildModels(scenario.id, resolve(scenario, replies));
  } catch (error) {
    if (!(error instanceof AnswerConflict)) throw error;
    return {
      kind: "problems",
      problems: [{ message: error.message, fix: null, questionId: error.questionId }],
    };
  }

  const engine: EngineId = scenario.model === "urban" ? "swmm" : "river-steady";
  const { main, baseline } = models;
  for (const built of baseline ? [main, baseline] : [main]) {
    const failed = problemsIn(built, await api.check(built.project, engine));
    if (failed) return failed;
  }

  let project = main.project;
  if (scenario.id === "pond" && baseline) {
    const before = await api.run(baseline.project, engine);
    if (!before) return { kind: "cancelled" };
    const failedBefore = problemsIn(baseline, before.issues);
    if (failedBefore) return failedBefore;
    const target = peakRunoff(before);
    if (!(target > 0)) {
      return {
        kind: "problems",
        problems: [
          {
            message: "開發前的雨水全部被土吸收，沒有流出去，所以訂不出池子最多可以放多少水。",
            fix: "請把雨選大一點，或改選別種土。",
            questionId: "rain",
          },
        ],
      };
    }
    const size = await api.size_pond(project, POND_ID, target);
    if (!size) return { kind: "cancelled" };
    if (!size.project) {
      return problemsIn(main, size.result.issues) ?? { kind: "problems", problems: [] };
    }
    project = size.project;
  }
  return {
    kind: "done",
    outcome: {
      scenarioId: scenario.id,
      project,
      ...(baseline && { baseline: { label: baseline.label, project: baseline.project } }),
    },
  };
}

/** 所有集水區同一時刻逕流加總後的最大值。 */
export function peakRunoff(result: RunResult): number {
  if (result.data?.type !== "urban") return 0;
  const { times_s, catchments } = result.data;
  return times_s.reduce(
    (peak, _, i) => Math.max(peak, catchments.reduce((sum, c) => sum + c.runoff_cms[i]!, 0)),
    0,
  );
}

function problemsIn(built: Built, issues: Issue[]): Finished | null {
  const errors = issues.filter((issue) => issue.severity === "error");
  if (!errors.length) return null;
  return {
    kind: "problems",
    problems: errors.map((issue) => ({
      message: issue.message,
      fix: issue.fix,
      questionId: questionForIssue(built, issue),
    })),
  };
}
