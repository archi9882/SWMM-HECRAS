import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AdvancedView } from "../advanced/AdvancedView";
import { getApi } from "../api";
import { Canvas, emptyRiver, emptyUrban } from "../canvas";
import { change } from "../canvas/project";
import { ActionCard, Button, CardWall, Dialog, HatchSheet, IconButton, Notice } from "../components";
import { Header } from "./Header";
import { Home } from "./Home";
import { ResultsPage, Wizard, type WizardOutcome } from "./pages";
import { animationOn, reveal, setAnimation } from "./reveal";
import { RunDialog } from "./RunDialog";
import { type Example, exampleFor, exampleProject, SCENARIOS } from "./scenarios";
import { pondKey, useSession } from "./session";
import { Start } from "./Start";
import styles from "./shell.module.css";

export function App() {
  const session = useSession();
  const { state, dirty, otherDirty, running, message, setMessage, update } = session;
  const { view, present } = state;
  const advanced = present?.model.type === "swmm";
  const [animate, setAnimate] = useState(animationOn);
  const [appName, setAppName] = useState("");
  const [hasHecRas, setHasHecRas] = useState(false);
  const [choosingBlank, setChoosingBlank] = useState(false);
  /** 要離開目前的專案，等使用者決定存不存檔。 */
  const [leaving, setLeaving] = useState<{ go(): void } | null>(null);

  useEffect(() => {
    getApi()
      .then((api) => api.app_info())
      .then((info) => {
        setAppName(info.name);
        document.title = info.name;
        setHasHecRas(info.engines?.some((e) => e.id === "hec-ras" && e.available) ?? false);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!message || message.tone === "danger") return;
    const timer = setTimeout(() => setMessage(null), 6000);
    return () => clearTimeout(timer);
  }, [message, setMessage]);

  // 進階模式換成 stitch 風格（theme/tokens.css）；要在換場動畫拍下新畫面前套上
  useLayoutEffect(() => {
    if (advanced) document.documentElement.dataset.mode = "advanced";
    else delete document.documentElement.dataset.mode;
  }, [advanced]);

  useEffect(() => {
    // 新版瀏覽器的 scrollTo 會回傳 Promise，不能直接當成清除函式
    window.scrollTo(0, 0);
  }, [view, state.serial]);

  /** 換專案前先確認有沒有要存檔。 */
  const leave = (go: () => void) => (dirty || otherDirty ? setLeaving({ go }) : go());
  const unsaved = [dirty && present?.name, otherDirty && state.other?.present?.name].filter(
    (name): name is string => typeof name === "string",
  );

  const modeBlocked = !present
    ? "先開啟或建立一個專案"
    : running
      ? "計算中，算完才能切換"
      : view !== "canvas" && view !== "results"
        ? "先完成問答"
        : present.model.type === "river"
          ? "河道的進階模式還沒做好"
          : advanced && !state.other
            ? "這個 SWMM 檔是直接開啟的，沒有新手版本"
            : null;

  const scenario = SCENARIOS.find((item) => item.id === state.scenario) ?? null;
  const example = state.example;

  const onKey = useRef<(event: KeyboardEvent) => void>(() => {});
  onKey.current = (event) => {
    if (!(event.ctrlKey || event.metaKey) || !present || running) return;
    if (document.querySelector("dialog[open]")) return;
    const key = event.key.toLowerCase();
    if (key === "s") {
      event.preventDefault();
      session.save(event.shiftKey);
    } else if ((key === "z" || key === "y") && view === "canvas") {
      // 打字時也復原模型，數字欄位會跟著模型更新
      event.preventDefault();
      if (key === "y" || event.shiftKey) session.redo();
      else session.undo();
    }
  };
  useEffect(() => {
    const listen = (event: KeyboardEvent) => onKey.current(event);
    window.addEventListener("keydown", listen);
    return () => window.removeEventListener("keydown", listen);
  }, []);

  const chooseScenario = (id: string) => {
    const found = exampleFor(id);
    session.start(null, { scenario: id, example: found, view: found ? "start" : "wizard" });
  };

  const openExample = (chosen: Example) => {
    const project = exampleProject(chosen);
    session.start(project, {
      scenario: state.scenario,
      example: chosen,
      saved: project,
      view: "canvas",
    });
    session.run(project);
  };

  const finishWizard = (outcome: WizardOutcome) => {
    const again = state.present !== null;
    session.edit(outcome.project);
    update({
      view: "canvas",
      example: null,
      issues: null,
      selection: null,
      baseline: outcome.baseline ?? null,
      autoPond: outcome.baseline ? pondKey(outcome.project) : null,
    });
    if (again)
      setMessage({ tone: "info", text: "已經照新的答案重畫模型。按「復原」可以回到剛才的模型。" });
  };

  const startBlank = (kind: "urban" | "river") => {
    const project = kind === "urban" ? emptyUrban() : emptyRiver();
    setChoosingBlank(false);
    session.start(project, { saved: project, view: "canvas" });
  };

  // 算完才改名時，匯出的檔名和下一次計算都要用新的名稱
  const calculated = state.runs?.current.project;
  const name = present?.name;
  const shownProject = useMemo(
    () => calculated && { ...calculated, name: name ?? calculated.name },
    [calculated, name],
  );

  const stale = state.runs?.current.project !== present;
  const show = (next: "wizard" | "canvas" | "results") => {
    // 模型改過後，舊的結果不能再代表它，所以重新計算
    if (next === "results" && stale) session.runPresent();
    else update({ view: next });
  };

  return (
    <div className={styles.app}>
      <HatchSheet />
      <Header
        appName={appName}
        view={view}
        projectName={present?.name ?? null}
        dirty={dirty}
        isUrban={present?.model.type === "urban" || advanced}
        canWizard={!example && scenario !== null}
        advanced={advanced}
        modeBlocked={modeBlocked}
        animate={animate}
        onMode={(button) => session.switchMode((commit) => reveal(button, commit))}
        onAnimate={(on) => {
          setAnimation(on);
          setAnimate(on);
        }}
        onHome={() => leave(() => session.start(null, {}))}
        onBlank={() => setChoosingBlank(true)}
        onView={show}
        onRename={(name) =>
          present && session.edit(change(present, (draft) => void (draft.name = name)), "name")
        }
        onSave={(as) => session.save(as)}
        onExport={(engine) => session.exportFiles(engine)}
      />

      {view === "home" && <Home onScenario={chooseScenario} onOpen={(path) => session.open(path)} />}

      {view === "start" && scenario && example && (
        <Start
          scenario={scenario}
          example={example}
          onExample={() => openExample(example)}
          onWizard={() => update({ view: "wizard", example: null })}
          onBack={() => session.start(null, {})}
        />
      )}

      {/* 問答一直留著，回頭改答案時才不用重答 */}
      {scenario && !example && (
        <div hidden={view !== "wizard"} className={styles.main}>
          {Wizard ? (
            <Wizard
              key={state.serial}
              scenarioId={scenario.id}
              onExit={() =>
                present ? update({ view: "canvas" }) : session.start(null, {})
              }
              onDone={finishWizard}
            />
          ) : (
            <Missing text="問答還沒做好。可以先從空白畫布開始。">
              <Button onClick={() => session.start(null, {})}>回首頁</Button>
            </Missing>
          )}
        </div>
      )}

      {view === "canvas" && present?.model.type === "swmm" && (
        <main className={styles.main}>
          <AdvancedView
            key={state.serial}
            model={present.model}
            onEdit={(model, key) => session.edit({ ...present, model }, key)}
            canUndo={state.past.length > 0}
            canRedo={state.future.length > 0}
            onUndo={session.undo}
            onRedo={session.redo}
          />
        </main>
      )}

      {view === "canvas" && present && present.model.type !== "swmm" && (
        <main className={styles.main}>
          <Canvas
            key={state.serial}
            project={present}
            onEdit={session.edit}
            selection={state.selection}
            onSelect={(selection) => update({ selection })}
            issues={state.issues}
            autoPond={state.autoPond !== null && state.autoPond === pondKey(present)}
            canUndo={state.past.length > 0}
            canRedo={state.future.length > 0}
            onUndo={session.undo}
            onRedo={session.redo}
            onRun={() => session.runPresent()}
          />
        </main>
      )}

      {view === "results" && state.runs && shownProject && (
        <main className={styles.main}>
          {ResultsPage ? (
            <ResultsPage
              project={shownProject}
              result={state.runs.current.result}
              baseline={state.runs.current.baseline}
              previous={state.runs.previous}
              scenario={state.scenario}
              example={example}
              onRun={session.run}
              onEdit={(target) =>
                update({
                  view: "canvas",
                  selection: target ? { kind: target.kind, id: target.id } : state.selection,
                })
              }
              onRestore={state.runs.previous ? session.restore : undefined}
              hecRas={
                hasHecRas && shownProject.model.type === "river"
                  ? {
                      run:
                        state.hecRas?.of === state.runs.current.result ? state.hecRas.run : null,
                      onRun: session.runHecRas,
                    }
                  : null
              }
            />
          ) : (
            <Missing
              text={`計算完成，花了 ${state.runs.current.result.elapsed_s.toFixed(2)} 秒。結果頁還沒做好。`}
            >
              <Button onClick={() => update({ view: "canvas" })}>回畫布</Button>
            </Missing>
          )}
        </main>
      )}

      {running && <RunDialog />}

      {choosingBlank && (
        <Dialog
          title="想畫哪一種模型？"
          onClose={() => setChoosingBlank(false)}
          actions={<Button onClick={() => setChoosingBlank(false)}>取消</Button>}
        >
          <CardWall>
            <ActionCard size="half" onClick={() => startBlank("urban")}>
              <span className={styles.cardTitle}>下雨和排水</span>
              <span className={styles.muted}>土地、人孔、水管、滯洪池</span>
            </ActionCard>
            <ActionCard size="half" onClick={() => startBlank("river")}>
              <span className={styles.cardTitle}>河水和淹水</span>
              <span className={styles.muted}>一段河，先給三個一樣的斷面</span>
            </ActionCard>
          </CardWall>
        </Dialog>
      )}

      {leaving && (
        <Dialog
          title={`要先把「${unsaved.join("」和「")}」存檔嗎？`}
          onClose={() => setLeaving(null)}
          actions={
            <>
              <Button variant="text" onClick={() => setLeaving(null)}>
                取消
              </Button>
              <Button
                onClick={() => {
                  setLeaving(null);
                  leaving.go();
                }}
              >
                不存檔
              </Button>
              <Button
                variant="filled"
                onClick={async () => {
                  if (dirty && !(await session.save())) return;
                  if (otherDirty && !(await session.saveOther())) return;
                  setLeaving(null);
                  leaving.go();
                }}
              >
                存檔
              </Button>
            </>
          }
        >
          <p>不存檔的話，剛才的修改會不見。</p>
        </Dialog>
      )}

      {message && (
        <div className={styles.toast}>
          <Notice
            tone={message.tone}
            action={<IconButton icon="close" label="關閉訊息" onClick={() => setMessage(null)} />}
          >
            {message.text}
          </Notice>
        </div>
      )}
    </div>
  );
}

function Missing({ text, children }: { text: string; children: ReactNode }) {
  return (
    <div className={styles.empty}>
      <p>{text}</p>
      {children}
    </div>
  );
}
