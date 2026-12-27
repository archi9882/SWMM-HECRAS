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

export interface PondSize {
  /** 換上新池面積和放流孔的專案。找不到合適的大小時是 null，原因在 result.issues。 */
  project: Project | null;
  /** 用上面的專案計算的結果。 */
  result: RunResult;
}

export interface RecentProject {
  path: string;
  name: string;
  model_type: "urban" | "river" | "swmm";
  /** Unix 時間，秒。 */
  opened_at: number;
}

export interface AppApi {
  app_info(): Promise<AppInfo>;
  /**
   * 沒有給 path 就跳出選檔視窗。使用者取消時是 null。
   * 也可以開 SWMM 的 .inp：這時 path 是 null，第一次存檔會另存成專案檔。
   * notice 是要提醒使用者的話。
   */
  open_project(
    path?: string,
  ): Promise<{ path: string | null; project: Project; notice: string | null } | null>;
  /** 把新手的排水模型轉成進階專案，名稱加上「（進階）」。 */
  to_advanced(project: Project): Promise<Project>;
  /** 回傳存檔位置。沒有給 path 就跳出存檔視窗，使用者取消時是 null。 */
  save_project(project: Project, path?: string): Promise<string | null>;
  /** 最近開過或存過的專案，新的在前。 */
  recent_projects(): Promise<RecentProject[]>;
  /** 從清單移除，不會刪除檔案。 */
  forget_recent(path: string): Promise<void>;
  /** 有還沒存的修改時，關閉視窗前會先詢問。 */
  set_unsaved(unsaved: boolean): Promise<void>;
  check(project: Project, engineId: EngineId): Promise<Issue[]>;
  /** 檢查並計算，算完才回傳。使用者取消時是 null。 */
  run(project: Project, engineId: EngineId): Promise<RunResult | null>;
  /**
   * 找出放流不超過 targetCms（每秒立方公尺）、又不溢出的最小滯洪池，池深維持不變。
   * 池子必須剛好有一個放流孔。進度與取消和 run 共用，使用者取消時是 null。
   */
  size_pond(project: Project, pondId: string, targetCms: number): Promise<PondSize | null>;
  /** 計算進度，0 到 1。計算期間每隔一小段時間詢問一次。 */
  run_progress(): Promise<number>;
  cancel_run(): Promise<void>;
  /** 跳出存檔視窗，把 .png 或 .csv 存起來。回傳存檔位置，使用者取消時是 null。 */
  save_export(filename: string, dataBase64: string): Promise<string | null>;
  /** 跳出選資料夾視窗，回傳寫出的檔案。使用者取消時是 null。 */
  export_project(project: Project, engineId: EngineId): Promise<string[] | null>;
}

declare global {
  interface Window {
    pywebview: { api: AppApi };
  }
}
