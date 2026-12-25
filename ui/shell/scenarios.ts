import examples from "../../content/examples/examples.json";
import riverExample from "../../content/examples/river.project.json";
import urbanExample from "../../content/examples/urban.project.json";
import scenarios from "../../content/scenarios.json";
import type { Project } from "../../contracts/generated/contracts";

export interface Scenario {
  id: string;
  model: "urban" | "river";
  title: string;
  summary: string;
  questions: string[];
}

export const SCENARIOS: Scenario[] = scenarios as Scenario[];

export interface Example {
  id: string;
  title: string;
  summary: string;
  steps: string[];
  lesson: string;
  try: Array<{
    label: string;
    expect: string;
    edits: Array<{ path: string; value: unknown }>;
  }>;
}

/** 哪個情境有範例可以先看。 */
const EXAMPLE_OF: Record<string, string> = { drainage: "urban", "river-level": "river" };

export const exampleFor = (scenarioId: string): Example | null =>
  (examples as Example[]).find((example) => example.id === EXAMPLE_OF[scenarioId]) ?? null;

/** 範例直接從檔案匯入，沒有經過 Python 補上預設欄位，所以在這裡補。 */
export function exampleProject(example: Pick<Example, "id">): Project {
  const project = structuredClone(example.id === "urban" ? urbanExample : riverExample) as Project;
  if (project.model.type === "urban") {
    project.model.ponds ??= [];
    project.model.orifices ??= [];
  }
  return project;
}
