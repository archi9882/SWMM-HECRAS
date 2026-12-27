import type {
  Issue,
  Project,
  RiverModel,
  RiverSteadyResult,
  RunResult,
  Target,
  UrbanModel,
  UrbanResult,
} from "../../contracts/generated/contracts";

export type ScenarioId = "drainage" | "pond" | "river-level" | "channel";

/** 一次計算的輸入與結果。 */
export interface Run {
  project: Project;
  result: RunResult;
}

/** 算成功的都市排水。 */
export interface UrbanRun {
  project: Project;
  model: UrbanModel;
  data: UrbanResult;
  issues: Issue[];
}

/** 算成功的河道。 */
export interface RiverRun {
  project: Project;
  model: RiverModel;
  data: RiverSteadyResult;
  issues: Issue[];
}

export type Tone = "bad" | "warn" | "good";

/** 最上方的結論。 */
export interface Finding {
  tone: Tone;
  headline: string;
  detail: string;
  /** 圖上預設要看的節點或斷面。 */
  focusId: string | null;
}

export interface RunOptions {
  /** 滯洪池的「開發前」或河道的「改善前」，要用這份一起重算。沒有就是 null。 */
  baseline: Project | null;
  /** 先重算開發前的尖峰流量，再用 size_pond 重新決定池子大小。 */
  resizePond: boolean;
}

/** 電腦有裝 HEC-RAS 時，可以用它再算一次同一個河道模型來比較。 */
export interface HecRasCompare {
  /** HEC-RAS 算的結果，還沒算時是 null。 */
  run: Run | null;
  onRun(): void;
}

export type { Issue, Project, RunResult, Target };

export function urbanRun(run: Run | null | undefined): UrbanRun | null {
  const model = run?.project.model;
  const data = run?.result.data;
  if (model?.type !== "urban" || data?.type !== "urban") return null;
  return { project: run!.project, model, data, issues: run!.result.issues };
}

export function riverRun(run: Run | null | undefined): RiverRun | null {
  const model = run?.project.model;
  const data = run?.result.data;
  if (model?.type !== "river" || data?.type !== "river_steady") return null;
  return { project: run!.project, model, data, issues: run!.result.issues };
}

/** 重新開啟專案或從空白畫布開始時沒有情境，依模型內容判斷。 */
export function scenarioOf(project: Project, chosen: ScenarioId | null | undefined): ScenarioId {
  const model = project.model;
  if (model.type === "river") return chosen === "channel" ? "channel" : "river-level";
  if (model.type === "swmm") return "drainage";
  if (chosen === "pond" || chosen === "drainage") {
    return chosen === "pond" && model.ponds.length === 0 ? "drainage" : chosen;
  }
  return model.ponds.length > 0 ? "pond" : "drainage";
}
