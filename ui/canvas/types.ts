import type { Issue, Project } from "../../contracts/generated/contracts";
import type { Selection } from "./project";

export interface CanvasProps<P extends Project = Project> {
  project: P;
  /** key 相同的連續修改會合併成一步復原。 */
  onEdit(project: P, key?: string): void;
  selection: Selection | null;
  onSelect(selection: Selection | null): void;
  issues: Issue[] | null;
  /** 滯洪池的大小計算時會由軟體決定。 */
  autoPond: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onUndo(): void;
  onRedo(): void;
  onRun(): void;
}

/** 這個欄位被檢查出來的問題。 */
export type FieldError = (field: string) => string | null;

export const same = (a: Selection | null, b: Selection | null) =>
  a?.kind === b?.kind && a?.id === b?.id;
