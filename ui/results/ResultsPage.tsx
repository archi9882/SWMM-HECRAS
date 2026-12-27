import { type ReactNode, useMemo, useState } from "react";
import scenarios from "../../content/scenarios.json";
import { messageOf } from "../api";
import { Button, Card, CardWall, cx, Icon, Notice, Segmented, SelectField } from "../components";
import { exampleProject } from "../shell/scenarios";
import { CompareTable } from "./CompareTable";
import { type CompareRow, compareDrainage, comparePond, compareRiver, inputChanges } from "./compare";
import { savePicture, saveTables } from "./export";
import { length, mergeLabels, spaced } from "./format";
import styles from "./results.module.css";
import { RiverViews } from "./RiverViews";
import { channelFinding, riverFinding, sectionsOf } from "./river";
import { type Save, SaveContext, useSave } from "./save";
import {
  applyEdits,
  channelSuggestions,
  drainageSuggestions,
  type Edit,
  pondSuggestions,
  riverSuggestions,
  type Suggestion,
} from "./suggestions";
import { riverTable, type Table, urbanSeries, urbanTables } from "./table";
import {
  type Finding,
  type HecRasCompare,
  type Issue,
  type Project,
  type RiverRun,
  type Run,
  type RunOptions,
  type RunResult,
  riverRun,
  type ScenarioId,
  scenarioOf,
  type Target,
  urbanRun,
} from "./types";
import { DrainageViews, PondViews } from "./UrbanViews";
import { drainageFinding, pondFinding } from "./urban";

/** content/examples/examples.json 的一筆。 */
export interface Example {
  id: string;
  title: string;
  steps: string[];
  lesson: string;
  try: { label: string; edits: Edit[] }[];
}

export interface PreviousRun extends Run {
  /** 上一次用的對照模型。沒給時，只有雨或水量相同才沿用這一次的。 */
  baseline?: Run | null;
}

export interface ResultsPageProps {
  project: Project;
  result: RunResult;
  /** 重新開啟專案時不知道情境，給 null 會依模型判斷。 */
  scenario?: string | null;
  previous?: PreviousRun | null;
  /** 滯洪池的開發前，或河道的改善前。 */
  baseline?: Run | null;
  example?: Example | null;
  /** 套用修改並重算。baseline 不是 null 時也要重算它，再傳回來。 */
  onRun(project: Project, options: RunOptions): Promise<unknown>;
  /** 回到畫布，有 target 就跳到那個物件。 */
  onEdit(target?: Target | null): void;
  /** 放棄這次的修改，回到 previous。 */
  onRestore?(): void;
  /** 沒有裝 HEC-RAS 或不是河道時不給。 */
  hecRas?: HecRasCompare | null;
}

const NOTICES = new Map(
  (scenarios as { id: string; notice?: string | null }[]).map((s) => [s.id, s.notice]),
);

export function ResultsPage(props: ResultsPageProps) {
  const { project, result, previous } = props;
  const [message, setMessage] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  // 記住「在看哪一次結果的上一次」，有新結果時就會自動回到新結果
  const [lookingBackFrom, setLookingBackFrom] = useState<RunResult | null>(null);
  const back = lookingBackFrom === result && previous?.result.status === "ok";
  const shown = back ? previous! : { project, result };

  const runNumber = useRunNumber(result);

  const save = useMemo<Save>(() => {
    const report = async (work: Promise<string | null>) => {
      try {
        const path = await work;
        if (path) setMessage({ tone: "success", text: `已經存到 ${path}` });
      } catch (error) {
        setMessage({ tone: "danger", text: messageOf(error) });
      }
    };
    return {
      picture: (svg, title) =>
        void report(savePicture(svg, `${project.name}：${title}`, `${project.name} ${title}`)),
      tables: (tables, title) => void report(saveTables(tables, `${project.name} ${title}`)),
    };
  }, [project.name]);

  return (
    <SaveContext value={save}>
      <div className={styles.page}>
        {message && (
          <Notice
            tone={message.tone}
            action={
              <Button variant="text" size="small" onClick={() => setMessage(null)}>
                關閉
              </Button>
            }
          >
            {message.text}
          </Notice>
        )}
        {result.status === "failed" || !result.data ? (
          <Failed {...props} />
        ) : (
          <Report
            // 換一次結果就重設時間和選到的物件
            key={`${runNumber}-${back}`}
            {...props}
            shown={shown}
            back={back}
            setBack={(value) => setLookingBackFrom(value ? result : null)}
          />
        )}
        <p className={styles.disclaimer}>
          <Icon name="info" />
          這是學習用的簡化計算，不能當作工程設計或防災依據。
        </p>
      </div>
    </SaveContext>
  );
}

/** 每收到一份新結果就加一。 */
function useRunNumber(result: RunResult): number {
  const [seen, setSeen] = useState({ result, number: 0 });
  if (seen.result === result) return seen.number;
  const next = { result, number: seen.number + 1 };
  setSeen(next);
  return next.number;
}

function Failed({ result, previous, onEdit, onRestore }: ResultsPageProps) {
  return (
    <CardWall>
      <Card size="large" className={cx(styles.finding, styles.warn)}>
        <Icon name="warning" />
        <h1>這次沒有算出結果。</h1>
        <p>請先處理下面的問題，再重新計算。</p>
        <div className={styles.buttons}>
          <Button variant="filled" onClick={() => onEdit(firstTarget(result.issues))}>
            回畫布修改
          </Button>
          {previous && onRestore && <Button onClick={onRestore}>回到上一次的模型</Button>}
        </div>
      </Card>
      <Card size="large" className={styles.stack}>
        <h2>要處理的問題</h2>
        <Issues issues={result.issues} onEdit={onEdit} />
      </Card>
    </CardWall>
  );
}

const firstTarget = (issues: Issue[]) =>
  issues.find((i) => i.severity === "error" && i.target)?.target;

function Issues({ issues, onEdit }: { issues: Issue[]; onEdit: ResultsPageProps["onEdit"] }) {
  return (
    <ul className={styles.issues}>
      {issues.map((issue, i) => (
        <li key={i}>
          <Notice
            tone={issue.severity === "error" ? "danger" : "warning"}
            title={issue.message}
            action={
              issue.target && (
                <Button variant="text" size="small" onClick={() => onEdit(issue.target)}>
                  去修改
                </Button>
              )
            }
          >
            {issue.fix}
          </Notice>
        </li>
      ))}
    </ul>
  );
}

interface ReportProps extends ResultsPageProps {
  shown: Run;
  back: boolean;
  setBack(back: boolean): void;
}

/** 上一次有自己的對照模型就用它；否則只有雨或水量沒變時，現在的對照才適用。 */
function baselineOf(previous: PreviousRun, project: Project, baseline: Run | null): Run | null {
  if (previous.baseline !== undefined) return previous.baseline;
  const load = (p: Project) =>
    JSON.stringify(p.model.type === "river" ? p.model.flow : p.model.type === "urban" ? p.model.rain : null);
  return load(previous.project) === load(project) ? baseline : null;
}

/** 步驟寫的是範例原本的數字和結果，模型一改就對不上。 */
const isOriginal = (project: Project, example: Example) =>
  JSON.stringify(project.model) === JSON.stringify(exampleProject(example).model);

function Report(props: ReportProps) {
  const { project, previous, baseline = null, shown, back, example, onRun, onEdit } = props;
  const scenario = scenarioOf(project, props.scenario as ScenarioId | null);
  const [profileChoice, setProfile] = useState<string | null>(null);

  const same = previous?.result.status === "ok" && previous.project.model.type === project.model.type;
  const last = same ? previous : null;
  const lastBaseline = last && baselineOf(last, project, baseline);
  const shownBaseline = back ? lastBaseline : baseline;
  const other = back ? { project, result: props.result } : last;
  const otherLabel = back ? "這一次" : "上一次";

  const urban = useMemo(() => urbanRun(shown), [shown.project, shown.result]);
  const river = useMemo(() => riverRun(shown), [shown.project, shown.result]);
  const urbanBefore = useMemo(() => urbanRun(shownBaseline), [shownBaseline]);
  const riverBefore = useMemo(() => riverRun(shownBaseline), [shownBaseline]);
  const urbanOther = useMemo(() => urbanRun(other), [other?.project, other?.result]);
  const riverOther = useMemo(() => riverRun(other), [other?.project, other?.result]);
  const hecRas = back ? null : (props.hecRas ?? null);
  const riverRas = useMemo(() => riverRun(hecRas?.run), [hecRas?.run]);

  const profiles = river?.model.flow.profiles ?? [];
  const profileId = profiles.find((p) => p.id === profileChoice)?.id ?? profiles[0]?.id ?? "";

  let finding: Finding;
  let suggestions: Suggestion[];
  let tables: Table[];
  let views: ReactNode;
  if (urban) {
    const pond = scenario === "pond" && urban.model.ponds.length > 0;
    finding = pond ? pondFinding(urban, urbanBefore) : drainageFinding(urban);
    suggestions = pond ? pondSuggestions(urban, urbanBefore) : drainageSuggestions(urban);
    tables = urbanTables(urban);
    views = pond ? (
      <PondViews run={urban} before={urbanBefore} />
    ) : (
      <DrainageViews
        run={urban}
        other={urbanOther}
        otherLabel={otherLabel}
        focusId={finding.focusId}
      />
    );
  } else if (river) {
    const channel = scenario === "channel" && riverBefore !== null;
    finding = channel
      ? channelFinding(river, riverBefore, profileId)
      : riverFinding(river, profileId);
    suggestions = channel ? channelSuggestions(river, profileId) : riverSuggestions(river, profileId);
    tables = [riverTable(river, profileId)];
    views = (
      <RiverViews
        run={river}
        other={riverRas ?? (channel ? riverBefore : riverOther)}
        otherLabel={riverRas ? "HEC-RAS" : channel ? "改善前" : otherLabel}
        profileId={profileId}
        focusId={finding.focusId}
      />
    );
  } else {
    return null;
  }

  const warnings = shown.result.issues;
  const notice = NOTICES.get(scenario);

  const numbers = (
    <Card key="numbers" size={example ? "large" : "medium"} className={styles.stack}>
      <Numbers tables={tables} series={urban ? [urbanSeries(urban)] : null} />
    </Card>
  );
  const assumed = (
    <Card key="assumed" size={example ? "half" : "small"} className={styles.stack}>
      <h2>這些數字是假設的</h2>
      {shown.project.assumptions.length > 0 ? (
        <ul className={styles.list}>
          {mergeLabels(shown.project.assumptions.map((a) => a.label)).map((label) => (
            <li key={label}>{label}</li>
          ))}
        </ul>
      ) : (
        <p>沒有。所有數字都是你自己填的。</p>
      )}
      {notice && <Notice>{notice}</Notice>}
      {warnings.length > 0 && (
        <>
          <h3>計算時的提醒</h3>
          <Issues issues={warnings} onEdit={onEdit} />
        </>
      )}
    </Card>
  );

  return (
    <CardWall>
      <FindingCard finding={finding} back={back}>
        {profiles.length > 1 && (
          <SelectField
            label="看哪一種水量"
            value={profileId}
            options={profiles.map((p) => ({ value: p.id, label: p.name }))}
            onChange={setProfile}
          />
        )}
      </FindingCard>
      {views}
      {river && hecRas && (
        <Card size="half" className={styles.stack}>
          <HecRas
            hecRas={hecRas}
            river={river}
            ras={riverRas}
            profileId={profileId}
            onEdit={onEdit}
          />
        </Card>
      )}
      <Card size={scenario === "pond" ? "large" : "half"} className={styles.stack}>
        {riverBefore && river && scenario === "channel" && (
          <CompareTable
            caption="改善前後比一比"
            before="改善前"
            after="改善後"
            rows={[
              ...inputChanges(riverBefore.project, river.project),
              ...compareRiver(riverBefore, river, profileId),
            ]}
          />
        )}
        {last && (
          <LastTime {...props} last={last} rows={compareLast(props, last, lastBaseline, profileId)} />
        )}
        {!back && (
          <TryIt
            project={project}
            baseline={baseline?.project ?? null}
            suggestions={suggestions}
            example={example ?? null}
            onRun={onRun}
            onEdit={onEdit}
          />
        )}
      </Card>
      {example && (
        <Card size="half" className={styles.stack}>
          <h2>{example.title}</h2>
          {isOriginal(shown.project, example) ? (
            <ol className={styles.list}>
              {example.steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          ) : (
            <p>你改過這個範例了，原本的觀察步驟不再適用。範例想說的是：</p>
          )}
          <p className={styles.lesson}>{example.lesson}</p>
        </Card>
      )}
      {example ? [assumed, numbers] : [numbers, assumed]}
    </CardWall>
  );
}

function HecRas({
  hecRas,
  river,
  ras,
  profileId,
  onEdit,
}: {
  hecRas: HecRasCompare;
  river: RiverRun;
  ras: RiverRun | null;
  profileId: string;
  onEdit: ResultsPageProps["onEdit"];
}) {
  const result = hecRas.run?.result;
  const theirs = ras ? sectionsOf(ras, profileId) : [];
  const gaps = sectionsOf(river, profileId).flatMap((mine) => {
    const other = theirs.find((s) => s.id === mine.id);
    return other ? [{ name: mine.name, m: Math.abs(mine.result.water_level_m - other.result.water_level_m) }] : [];
  });
  const widest = gaps.reduce<(typeof gaps)[number] | null>((a, b) => (a && a.m >= b.m ? a : b), null);
  return (
    <section className={styles.stack} aria-label="和 HEC-RAS 比一比">
      <h2>和 HEC-RAS 比一比</h2>
      <p>
        HEC-RAS 是美國陸軍工兵團的專業河道軟體。用你電腦上的 HEC-RAS 再算一次同一個模型，看兩邊的水位差多少，大約要
        10 秒。
      </p>
      {widest && (
        <p>
          上面的圖已經疊上 HEC-RAS 的水位。
          {Math.round(widest.m * 100) === 0
            ? "各斷面的水位都差不到 1 公分。"
            : `各斷面的水位最多差 ${length(widest.m)}，在${widest.name}。`}
        </p>
      )}
      {result?.status === "failed" && <Issues issues={result.issues} onEdit={onEdit} />}
      {!ras && (
        <div className={styles.buttons}>
          <Button onClick={hecRas.onRun}>用 HEC-RAS 計算</Button>
        </div>
      )}
    </section>
  );
}

function compareLast(
  { project, result, baseline = null, scenario }: ReportProps,
  last: Run,
  lastBaseline: Run | null,
  profileId: string,
): CompareRow[] {
  const now = { project, result };
  const [a, b] = [urbanRun(last), urbanRun(now)];
  const [x, y] = [riverRun(last), riverRun(now)];
  const changes = inputChanges(last.project, project);
  if (a && b) {
    const pond = scenarioOf(project, scenario as ScenarioId | null) === "pond";
    return [
      ...changes,
      ...(pond
        ? comparePond({ run: a, before: urbanRun(lastBaseline) }, { run: b, before: urbanRun(baseline) })
        : compareDrainage(a, b)),
    ];
  }
  return x && y ? [...changes, ...compareRiver(x, y, profileId)] : changes;
}

function FindingCard({
  finding,
  back,
  children,
}: {
  finding: Finding;
  back: boolean;
  children?: ReactNode;
}) {
  return (
    <Card size="small" className={cx(styles.finding, styles[finding.tone])} aria-live="polite">
      <Icon name={finding.tone === "good" ? "check" : "warning"} />
      {back && <p className={styles.tag}>上一次的結果</p>}
      <h1>
        <Phrases text={finding.headline} />
      </h1>
      <p>
        <Phrases text={finding.detail} />
      </p>
      {children}
    </Card>
  );
}

/** 數字和單位、名稱和編號不要被拆到兩行。 */
function Phrases({ text }: { text: string }) {
  const parts = spaced(text).split(
    /((?:第 |約 |每秒 )?[\d.,]+ (?:分鐘|公分|公尺|立方公尺|平方公尺|小時|個)|斷面 \d+|\d+ 號..)/,
  );
  return parts.map((part, i) =>
    i % 2 === 1 ? (
      <span key={i} className={styles.phrase}>
        {part}
      </span>
    ) : (
      part
    ),
  );
}

function LastTime({
  back,
  setBack,
  onRestore,
  rows,
}: ReportProps & { last: Run; rows: CompareRow[] }) {
  return (
    <>
      <CompareTable caption="和上一次比一比" before="上一次" after="這一次" rows={rows} />
      <div className={styles.buttons}>
        <Segmented
          label="要看哪一次"
          options={[
            { value: "last", label: "看上一次" },
            { value: "now", label: "看這一次" },
          ]}
          value={back ? "last" : "now"}
          onChange={(value) => setBack(value === "last")}
        />
        {onRestore && (
          <Button variant="text" icon="undo" onClick={onRestore}>
            改回上一次的模型
          </Button>
        )}
      </div>
    </>
  );
}

/** 範例附的修改排在前面。改了等於沒改、或結果相同的都不列。 */
function choices(project: Project, suggestions: Suggestion[], example: Example | null): Suggestion[] {
  const fromExample = (example?.try ?? []).map(
    (item, i): Suggestion => ({
      id: `example-${i}`,
      label: item.label,
      why: "",
      apply: (p) => applyEdits(p, item.edits),
      toBaseline: false,
      resizePond: false,
    }),
  );
  const seen = new Set([JSON.stringify(project.model)]);
  return [...fromExample, ...suggestions]
    .filter((s) => {
      let key: string;
      try {
        key = JSON.stringify(s.apply(project).model);
      } catch {
        // 使用者刪掉了範例裡的物件，這個修改就不適用
        return false;
      }
      if (s.resizePond) return true;
      return !seen.has(key) && seen.add(key);
    })
    .slice(0, 3);
}

function TryIt({
  project,
  baseline,
  suggestions,
  example,
  onRun,
  onEdit,
}: {
  project: Project;
  baseline: Project | null;
  suggestions: Suggestion[];
  example: Example | null;
  onRun: ResultsPageProps["onRun"];
  onEdit: ResultsPageProps["onEdit"];
}) {
  const [running, setRunning] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const list = choices(project, suggestions, example);

  const run = async (s: Suggestion) => {
    setRunning(s.id);
    setError(null);
    try {
      await onRun(s.apply(project), {
        baseline: baseline && (s.toBaseline ? s.apply(baseline) : baseline),
        resizePond: s.resizePond,
      });
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setRunning(null);
    }
  };

  return (
    <section className={styles.stack} aria-label="改改看">
      <h2>改改看</h2>
      <ul className={styles.tries}>
        {list.map((s, i) => (
          <li key={s.id}>
            {s.why && <p>{spaced(s.why)}</p>}
            <Button
              variant={i === 0 ? "filled" : "tonal"}
              disabled={running !== null}
              onClick={() => run(s)}
            >
              {running === s.id ? "計算中…" : spaced(s.label)}
            </Button>
          </li>
        ))}
      </ul>
      {error && <Notice tone="danger">{error}</Notice>}
      <Button
        variant="text"
        className={styles.own}
        onClick={() => onEdit()}
        disabled={running !== null}
      >
        自己到畫布上改
      </Button>
    </section>
  );
}

function Numbers({ tables, series }: { tables: Table[]; series: Table[] | null }) {
  const save = useSave();
  return (
    <>
      <header className={styles.head}>
        <h2>詳細數字</h2>
        <div className={styles.buttons}>
          <Button size="small" icon="download" onClick={() => save.tables(tables, "詳細數字")}>
            存成 CSV
          </Button>
          {series && (
            <Button size="small" icon="download" onClick={() => save.tables(series, "隨時間變化")}>
              每個時刻的 CSV
            </Button>
          )}
        </div>
      </header>
      {tables.map((table) => (
        <div key={table.title} className={styles.scroll}>
          <table className={cx(styles.table, styles.numbers)}>
            <caption>{table.title}</caption>
            <thead>
              <tr>
                {table.columns.map((c) => (
                  <th key={c} scope="col">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.rows.map((row, i) => (
                <tr key={i}>
                  {row.map((cell, j) =>
                    j === 0 ? (
                      <th key={j} scope="row">
                        {cell}
                      </th>
                    ) : (
                      <td key={j}>{cell ?? "沒有"}</td>
                    ),
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </>
  );
}
