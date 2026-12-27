// 目前這份專案的狀態：內容、復原紀錄、計算結果與所在畫面。

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  Issue,
  Project,
  RunResult,
  UrbanResult,
} from "../../contracts/generated/contracts";
import { type EngineId, getApi, messageOf } from "../api";
import { isUrban, settle, type Selection } from "../canvas/project";
import type { Run, RunOptions } from "./pages";
import type { Example } from "./scenarios";

export type View = "home" | "start" | "wizard" | "canvas" | "results";

export interface Runs {
  current: Run & { baseline: Run | null };
  previous: Runs["current"] | null;
}

export interface Session {
  view: View;
  /** 每開一份新的專案就加一，畫面用它重新開始。 */
  serial: number;
  scenario: string | null;
  example: Example | null;
  path: string | null;
  past: Project[];
  present: Project | null;
  future: Project[];
  saved: Project | null;
  selection: Selection | null;
  /** 上次按「開始計算」時發現的問題。null 代表沒有問題或還沒檢查。 */
  issues: Issue[] | null;
  baseline: { label: string; project: Project } | null;
  /** 軟體決定的池子大小。跟目前的一樣，代表使用者沒有自己改過，計算時可以重新找。 */
  autoPond: string | null;
  runs: Runs | null;
  /** 用 HEC-RAS 算 of 那一次結果的模型。of 不是目前的結果就作廢。 */
  hecRas: { of: RunResult; run: Run } | null;
  /** 另一個模式的專案：新手模式時是進階副本，進階模式時是原本的新手專案。 */
  other: Session | null;
  /** 進階副本是從哪一版新手專案轉來的。新手專案之後改過，就要重新轉。 */
  from: Project | null;
}

export interface Message {
  tone: "info" | "danger" | "success";
  text: string;
}

const EMPTY: Session = {
  view: "home",
  serial: 0,
  scenario: null,
  example: null,
  path: null,
  past: [],
  present: null,
  future: [],
  saved: null,
  selection: null,
  issues: null,
  baseline: null,
  autoPond: null,
  runs: null,
  hecRas: null,
  other: null,
  from: null,
};

const HISTORY_LIMIT = 200;
/** 同一個欄位連續打字時，這段時間內算同一步。 */
const TYPING_MS = 1000;

export const engineFor = (project: Project): EngineId =>
  project.model.type === "river" ? "river-steady" : "swmm";

const isDirty = (s: Session) => s.present !== null && s.present !== s.saved;

export function pondKey(project: Project): string | null {
  if (!isUrban(project)) return null;
  const { ponds, orifices } = project.model;
  if (!ponds.length || orifices.filter((o) => o.from_id === ponds[0].id).length !== 1) return null;
  return JSON.stringify([ponds.map((p) => p.area_m2), orifices.map((o) => o.shape)]);
}

/** 對照情況要用同一場雨、同樣的流量，才能比較。 */
export function matchLoad(baseline: Project, project: Project): Project {
  const copy = structuredClone(baseline);
  if (copy.model.type === "urban" && project.model.type === "urban") {
    copy.model.rain = structuredClone(project.model.rain);
    copy.model.simulation = structuredClone(project.model.simulation);
  } else if (copy.model.type === "river" && project.model.type === "river") {
    copy.model.flow = structuredClone(project.model.flow);
  }
  return copy;
}

/** 整塊地流出來的水，最急的那一刻。 */
export function peakRunoff(result: RunResult): number {
  const data = result.data as UrbanResult;
  return data.times_s.reduce(
    (peak, _, i) =>
      Math.max(
        peak,
        data.catchments.reduce((sum, land) => sum + land.runoff_cms[i], 0),
      ),
    0,
  );
}

export function useSession() {
  const [state, setState] = useState(EMPTY);
  const [message, setMessage] = useState<Message | null>(null);
  const [running, setRunning] = useState(false);
  // 非同步的動作要讀到最新的狀態
  const latest = useRef(state);
  const typing = useRef({ key: "", at: 0 });
  const busy = useRef(false);

  const update = useCallback((patch: Partial<Session> | ((s: Session) => Partial<Session>)) => {
    const next = typeof patch === "function" ? patch(latest.current) : patch;
    latest.current = { ...latest.current, ...next };
    setState(latest.current);
  }, []);

  const fail = useCallback(
    (error: unknown) => setMessage({ tone: "danger", text: messageOf(error) }),
    [],
  );

  const dirty = isDirty(state);
  /** 另一個模式的專案也還沒存檔。 */
  const otherDirty = state.other !== null && isDirty(state.other);
  useEffect(() => {
    getApi()
      .then((api) => api.set_unsaved(dirty || otherDirty))
      .catch(() => {});
  }, [dirty, otherDirty]);

  // 有問題時，使用者每改一處就重新檢查，改好的項目會自己消失
  const { present, issues } = state;
  const checking = issues !== null;
  useEffect(() => {
    if (!checking || !present) return;
    let stale = false;
    const timer = setTimeout(async () => {
      try {
        const found = await (await getApi()).check(present, engineFor(present));
        const errors = found.filter((issue) => issue.severity === "error");
        if (!stale) update({ issues: errors.length ? errors : null });
      } catch {
        // 下次修改或計算時會再檢查
      }
    }, 300);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [present, checking, update]);

  const actions = useMemo(() => {
    const start = (project: Project | null, patch: Partial<Session>) => {
      typing.current = { key: "", at: 0 };
      setMessage(null);
      update((s) => ({ ...EMPTY, serial: s.serial + 1, present: project, ...patch }));
    };

    /** 記一步修改。key 相同的連續修改合併成一步。 */
    const edit = (project: Project, key = "") => {
      const now = Date.now();
      const merge = key !== "" && key === typing.current.key && now - typing.current.at < TYPING_MS;
      typing.current = { key, at: now };
      update((s) => {
        if (project === s.present) return {};
        if (merge && s.past.length) return { present: project, future: [] };
        return {
          past: s.present ? [...s.past, s.present].slice(-HISTORY_LIMIT) : s.past,
          present: project,
          future: [],
        };
      });
    };

    const undo = () => {
      typing.current.key = "";
      update((s) =>
        s.past.length && s.present
          ? {
              past: s.past.slice(0, -1),
              present: s.past[s.past.length - 1],
              future: [s.present, ...s.future],
            }
          : {},
      );
    };
    const redo = () => {
      typing.current.key = "";
      update((s) =>
        s.future.length && s.present
          ? { past: [...s.past, s.present], present: s.future[0], future: s.future.slice(1) }
          : {},
      );
    };

    const run = async (given: Project, options: RunOptions = {}): Promise<void> => {
      if (busy.current) return;
      busy.current = true;
      setRunning(true);
      setMessage(null);
      edit(given);
      const { serial } = latest.current;
      let project = given;
      try {
        const api = await getApi();
        const engine = engineFor(project);
        let baseline: Run | null = null;
        if (options.baseline) {
          const result = await api.run(options.baseline, engine);
          if (!result) return;
          if (result.status === "ok") baseline = { project: options.baseline, result };
          else
            setMessage({
              tone: "danger",
              text: "用來比較的情況算不出來，所以只列出目前模型的結果。",
            });
        }

        const target = options.resizePond && baseline ? peakRunoff(baseline.result) : 0;
        let result: RunResult | null;
        if (target > 0 && isUrban(project) && pondKey(project)) {
          const sized = await api.size_pond(project, project.model.ponds[0].id, target);
          if (!sized) return;
          result = sized.result;
          if (sized.project) {
            project = sized.project;
            settle(project, "/model/ponds/0/area_m2");
            const { orifices, ponds } = project.model as typeof given.model & { type: "urban" };
            settle(
              project,
              `/model/orifices/${orifices.findIndex((o) => o.from_id === ponds[0].id)}/shape`,
            );
          }
        } else {
          result = await api.run(project, engine);
        }
        // 取消了，或等待時已經換成別的專案
        if (!result || latest.current.serial !== serial) return;

        if (result.status === "failed") {
          const errors = result.issues.filter((issue) => issue.severity === "error");
          update({ view: "canvas", issues: errors, selection: targetOf(errors[0]) });
          return;
        }
        if (project !== given) {
          update({ present: project, autoPond: pondKey(project) });
        }
        const done = result;
        update((s) => ({
          view: "results",
          issues: null,
          baseline:
            s.baseline && options.baseline
              ? { ...s.baseline, project: options.baseline }
              : s.baseline,
          runs: {
            current: { project, result: done, baseline },
            previous: s.runs && { ...s.runs.current },
          },
        }));
      } catch (error) {
        fail(error);
      } finally {
        busy.current = false;
        setRunning(false);
      }
    };

    /** 從畫布按「開始計算」。 */
    const runPresent = () => {
      const { present, baseline, autoPond } = latest.current;
      if (!present) return Promise.resolve();
      return run(present, {
        baseline: baseline && matchLoad(baseline.project, present),
        resizePond: autoPond !== null && autoPond === pondKey(present),
      });
    };

    /** 用 HEC-RAS 再算一次目前結果的模型，和內建的計算比較。 */
    const runHecRas = async (): Promise<void> => {
      const current = latest.current.runs?.current;
      if (!current || busy.current) return;
      busy.current = true;
      setRunning(true);
      setMessage(null);
      try {
        const result = await (await getApi()).run(current.project, "hec-ras");
        // 取消了，或等待時已經重新計算
        if (!result || latest.current.runs?.current !== current) return;
        update({ hecRas: { of: current.result, run: { project: current.project, result } } });
      } catch (error) {
        fail(error);
      } finally {
        busy.current = false;
        setRunning(false);
      }
    };

    /** 回到上一次計算的模型和結果。 */
    const restore = () => {
      const previous = latest.current.runs?.previous;
      if (!previous) return;
      edit(previous.project);
      update({ runs: { current: previous, previous: null } });
    };

    /** 切換新手和進階模式。commit 要同步套用畫面，讓呼叫的地方可以包進換場動畫。 */
    const switchMode = async (animate: (commit: () => void) => void): Promise<void> => {
      const s = latest.current;
      if (!s.present || busy.current) return;
      const swap = (next: Session) =>
        animate(() =>
          update((now) => ({ ...next, serial: now.serial + 1, other: { ...now, other: null } })),
        );
      if (s.present.model.type === "swmm") {
        if (s.other) swap(s.other);
        return;
      }
      const copy = s.other;
      // 進階副本還沒動過，新手專案又改了，就重新轉一份
      if (copy && (copy.from === s.present || copy.present !== copy.saved || copy.path)) {
        if (copy.from !== s.present)
          setMessage({ tone: "info", text: "新手模式的修改不會帶到已經改過的進階副本。" });
        swap(copy);
        return;
      }
      try {
        const advanced = await (await getApi()).to_advanced(s.present);
        if (latest.current.serial !== s.serial) return;
        // 轉出來還沒改過的副本隨時可以重轉，不算沒存檔
        swap({ ...EMPTY, view: "canvas", present: advanced, saved: advanced, from: s.present });
      } catch (error) {
        fail(error);
      }
    };

    /** 另一個模式的專案存檔。 */
    const saveOther = async (): Promise<boolean> => {
      const other = latest.current.other;
      if (!other?.present) return true;
      try {
        const saved = await (await getApi()).save_project(other.present, other.path ?? undefined);
        if (!saved) return false;
        if (latest.current.other === other)
          update({ other: { ...other, path: saved, saved: other.present } });
        return true;
      } catch (error) {
        fail(error);
        return false;
      }
    };

    const save = async (as = false): Promise<boolean> => {
      const { present, path, serial } = latest.current;
      if (!present) return true;
      try {
        const saved = await (await getApi()).save_project(present, as || !path ? undefined : path);
        if (!saved) return false;
        if (latest.current.serial === serial) update({ path: saved, saved: present });
        setMessage({ tone: "success", text: "已經存檔。" });
        return true;
      } catch (error) {
        fail(error);
        return false;
      }
    };

    const open = async (path?: string): Promise<boolean> => {
      try {
        const opened = await (await getApi()).open_project(path);
        if (!opened) return false;
        start(opened.project, { path: opened.path, saved: opened.project, view: "canvas" });
        if (opened.notice) setMessage({ tone: "info", text: opened.notice });
        return true;
      } catch (error) {
        fail(error);
        return false;
      }
    };

    const exportFiles = async (engine: EngineId) => {
      const { present } = latest.current;
      if (!present) return;
      try {
        const files = await (await getApi()).export_project(present, engine);
        if (files?.length)
          setMessage({ tone: "success", text: `已經匯出：${files.map(baseName).join("、")}` });
      } catch (error) {
        fail(error);
      }
    };

    return {
      start,
      edit,
      undo,
      redo,
      run,
      runPresent,
      runHecRas,
      restore,
      save,
      saveOther,
      switchMode,
      open,
      exportFiles,
    };
  }, [update, fail]);

  return { state, dirty, otherDirty, running, message, setMessage, update, ...actions };
}

export const baseName = (path: string) => path.split(/[\\/]/).pop()!;

export const targetOf = (issue: Issue | undefined): Selection | null =>
  issue?.target ? { kind: issue.target.kind, id: issue.target.id } : null;
