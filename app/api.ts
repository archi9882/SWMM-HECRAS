// 畫面可以呼叫的功能，對應 app/api.py。兩邊的函式名稱由自動測試比對。
//
// 使用前要等 window 的 "pywebviewready" 事件。
// 失敗時 Promise 會 reject，error.name 是 "UserError" 或 "ProjectFileError" 時，
// error.message 可以直接顯示給使用者。

import type { EngineInfo, Issue, Project, RunResult } from "../contracts/generated/contracts";

export type EngineId = "swmm" | "river-steady" | "hec-ras";

export interface AppInfo {
  name: string;
  version: string;
  file_extension: string;
  engines: EngineInfo[];
}

export interface AppApi {
  app_info(): Promise<AppInfo>;
  /** 沒有給 path 就跳出選檔視窗。使用者取消時是 null。 */
  open_project(path?: string): Promise<{ path: string; project: Project } | null>;
  /** 回傳存檔位置。沒有給 path 就跳出存檔視窗，使用者取消時是 null。 */
  save_project(project: Project, path?: string): Promise<string | null>;
  check(project: Project, engineId: EngineId): Promise<Issue[]>;
  /** 檢查並計算，算完才回傳。使用者取消時是 null。 */
  run(project: Project, engineId: EngineId): Promise<RunResult | null>;
  /** 計算進度，0 到 1。計算期間每隔一小段時間詢問一次。 */
  run_progress(): Promise<number>;
  cancel_run(): Promise<void>;
  /** 跳出選資料夾視窗，回傳寫出的檔案。使用者取消時是 null。 */
  export_project(project: Project, engineId: EngineId): Promise<string[] | null>;
}

declare global {
  interface Window {
    pywebview: { api: AppApi };
  }
}
