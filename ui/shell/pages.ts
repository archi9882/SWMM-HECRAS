// 問答和結果頁由各自的資料夾提供。還沒合併進來時，用說明文字代替，其他功能照常可用。

import type { ComponentType } from "react";
import type { Project, RunResult, Target } from "../../contracts/generated/contracts";
import type { Example } from "./scenarios";

export interface WizardOutcome {
  scenarioId: string;
  project: Project;
  /** 比較用的情況：滯洪池情境是還沒開發的地，河道改善情境是還沒改的河。 */
  baseline?: { label: string; project: Project };
}

export interface WizardProps {
  scenarioId: string;
  onExit(): void;
  onDone(outcome: WizardOutcome): void;
}

export interface Run {
  project: Project;
  result: RunResult;
}

export interface RunOptions {
  baseline?: Project | null;
  /** 先算 baseline 的尖峰流量，再找出放流不超過它的最小池子。 */
  resizePond?: boolean;
}

export interface ResultsPageProps extends Run {
  scenario: string | null;
  previous: Run | null;
  baseline: Run | null;
  example: Example | null;
  onRun(project: Project, options?: RunOptions): Promise<void>;
  onEdit(target?: Target): void;
  onRestore?(): void;
  /** 有裝 HEC-RAS 的河道才給。run 是 HEC-RAS 算這一次模型的結果，還沒算是 null。 */
  hecRas: { run: Run | null; onRun(): void } | null;
}

const wizard = import.meta.glob<{ Wizard: ComponentType<WizardProps> }>("../wizard/index.ts", {
  eager: true,
});
const results = import.meta.glob<{ ResultsPage: ComponentType<ResultsPageProps> }>(
  "../results/index.ts",
  { eager: true },
);

export const Wizard = Object.values(wizard)[0]?.Wizard ?? null;
export const ResultsPage = Object.values(results)[0]?.ResultsPage ?? null;
