import { useEffect, useRef, useState } from "react";
import { Button, Card, CardWall, cx, IconButton, type IconName } from "../../components";
import styles from "../canvas.module.css";
import { rename, type Selection, type UrbanProject } from "../project";
import { IssueList, useReveal } from "../shared";
import type { CanvasProps } from "../types";
import {
  addItem,
  connect,
  convertLink,
  deleteItem,
  findItem,
  isItemKind,
  KIND_NAMES,
  linksOf,
  moveItem,
  nextStep,
  nodesOf,
  setRain,
} from "./ops";
import { RainCard } from "./RainCard";
import { SimulationField } from "./SimulationField";
import { type Tool, UrbanMap } from "./UrbanMap";
import { UrbanPanel } from "./UrbanPanel";

const TOOLS: Array<{ tool: Tool; label: string; icon: IconName }> = [
  { tool: "select", label: "選取", icon: "select" },
  { tool: "catchment", label: "加土地", icon: "land" },
  { tool: "junction", label: "加人孔", icon: "junction" },
  { tool: "pond", label: "加滯洪池", icon: "pond" },
  { tool: "outfall", label: "加出口", icon: "outfall" },
  { tool: "connect", label: "連接", icon: "link" },
];

export function UrbanCanvas(props: CanvasProps<UrbanProject>) {
  const { project, onEdit, selection, onSelect, issues } = props;
  const { model } = project;
  const [tool, setTool] = useState<Tool>("select");
  const [source, setSource] = useState<Selection | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const chosen = findItem(model, selection);
  const step = nextStep(model);

  const pickTool = (next: Tool) => {
    setTool(next);
    setSource(null);
    setRefusal(null);
  };

  const remove = () => {
    if (!chosen || !selection) return;
    onEdit(deleteItem(project, selection));
    onSelect(null);
  };

  const join = (from: Selection, to: Selection) => {
    const result = connect(project, from, to);
    if (!result.ok) {
      setSource(null);
      return setRefusal(result.reason);
    }
    setRefusal(null);
    onEdit(result.project);
    onSelect(result.selection);
    // 接著往下游接，不用重新點起點
    setSource(to.kind === "outfall" ? null : to);
  };

  const pick = (item: Selection) => {
    setRefusal(null);
    // 水不會流進土地，所以點土地就是要重新從那裡開始接
    if (source && item.kind !== "catchment") join(source, item);
    else if (item.kind === "outfall") setRefusal("出口是水的終點。請從上游的土地或人孔開始點。");
    else if (item.kind === "conduit" || item.kind === "orifice")
      setRefusal("請點土地、人孔或滯洪池，不是點水管。");
    else setSource(item);
  };

  const onKey = useRef<(event: KeyboardEvent) => void>(() => {});
  onKey.current = (event) => {
    if (event.key === "Escape") {
      if (source) setSource(null);
      else pickTool("select");
    } else if (event.key === "Delete" || event.key === "Backspace") remove();
  };
  useEffect(() => {
    const listen = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (event.defaultPrevented || target.closest("input, select, textarea, dialog")) return;
      onKey.current(event);
    };
    window.addEventListener("keydown", listen);
    return () => window.removeEventListener("keydown", listen);
  }, []);

  const sourceName = source && findItem(model, source)?.item.name;
  const hint =
    refusal ??
    (tool === "connect"
      ? sourceName
        ? `從「${sourceName}」流到哪裡？點下一個地方，按 Esc 結束。`
        : "點水從哪裡來，再點水往哪裡去。"
      : tool === "select"
        ? step?.text
        : `在圖上點一下，放一個${KIND_NAMES[tool]}。放完按「選取」。`);

  const errorOf = (field: string) =>
    issues?.find(
      ({ target }) =>
        target?.kind === selection?.kind && target?.id === selection?.id && target?.field === field,
    )?.message ?? null;

  const rainTarget = selection?.kind === "rain" || selection?.kind === "simulation";
  const rainRef = useReveal(rainTarget);

  return (
    <CardWall>
      {issues && (
        <Card size="large" title="要先修正">
          <IssueList
            issues={issues}
            onGo={(target) => {
              pickTool("select");
              onSelect(target);
            }}
          />
        </Card>
      )}

      <Card size="large" flush className={styles.stage}>
        <UrbanMap
          model={model}
          selection={selection}
          tool={tool}
          source={source}
          issues={issues}
          onSelect={onSelect}
          onPick={pick}
          onConnect={join}
          onMove={(item, x, y) =>
            onEdit(moveItem(project, item, x, y), `move/${item.kind}/${item.id}`)
          }
          onAdd={(kind, x, y) => {
            const added = addItem(project, kind, x, y);
            onEdit(added.project);
            onSelect(added.selection);
          }}
        />
        <ModelTree model={model} selection={selection} issues={issues} onSelect={onSelect} />
        {hint && (
          <p role="status" className={cx(styles.hint, refusal && styles.refused)}>
            {hint}
          </p>
        )}
        <div className={styles.tools}>
          <div role="toolbar" aria-label="畫圖工具" className={styles.toolbar}>
            {TOOLS.map((item) => (
              <Button
                key={item.tool}
                size="small"
                variant="plain"
                icon={item.icon}
                aria-pressed={tool === item.tool}
                onClick={() => pickTool(item.tool)}
              >
                {item.label}
              </Button>
            ))}
            <span className={styles.divider} />
            <IconButton icon="undo" label="復原" disabled={!props.canUndo} onClick={props.onUndo} />
            <IconButton icon="redo" label="重做" disabled={!props.canRedo} onClick={props.onRedo} />
            <IconButton icon="delete" label="刪除選到的物件" disabled={!chosen} onClick={remove} />
          </div>
        </div>
      </Card>

      <Card size="medium" title="屬性">
        {chosen && selection ? (
          <UrbanPanel
            project={project}
            selection={selection}
            autoPond={props.autoPond}
            errorOf={errorOf}
            onEdit={onEdit}
            onRename={(name) => onEdit(rename(project, chosen.path, name), `${chosen.path}/name`)}
            onDelete={remove}
            onConvert={() => {
              const converted = convertLink(project, selection);
              onEdit(converted.project);
              onSelect(converted.selection);
            }}
          />
        ) : (
          <Overview project={project} />
        )}
      </Card>

      <Card size="small" title="這場雨" bodyClassName={styles.side}>
        <span ref={rainRef} />
        <RainCard rain={model.rain} onChange={(rain) => onEdit(setRain(project, rain))} />
        <SimulationField project={project} onEdit={onEdit} open={rainTarget} />
        <div className={styles.spacer} />
        <p className={styles.muted}>{step ? `還缺一步：${step.text}` : "都接好了，可以計算。"}</p>
        <Button variant="filled" icon="play" className={styles.run} onClick={props.onRun}>
          開始計算
        </Button>
      </Card>
    </CardWall>
  );
}

/** 沒有選東西時的說明。 */
function Overview({ project }: { project: UrbanProject }) {
  const { model } = project;
  const empty = !model.catchments.length && !nodesOf(model).length;
  if (empty)
    return (
      <div className={styles.about}>
        <h2 className={styles.objectName}>從一塊土地開始</h2>
        <p>
          雨落在土地上，流進人孔，再沿著水管流到出口。用圖上的工具把這四樣放好，再用「連接」把它們接起來。
        </p>
      </div>
    );
  return (
    <div className={styles.about}>
      <h2 className={styles.objectName}>點一個東西來看</h2>
      <p>在圖上點，或從左上角的模型清單選。選到的東西會在這裡列出所有數值。</p>
    </div>
  );
}

const DOTS: Record<string, string | undefined> = {
  junction: styles.round,
  conduit: styles.line,
  orifice: styles.line,
};

/** 視窗左上角的模型清單。物件多時比在圖上找快。 */
function ModelTree({
  model,
  selection,
  issues,
  onSelect,
}: {
  model: UrbanProject["model"];
  selection: Selection | null;
  issues: CanvasProps["issues"];
  onSelect(selection: Selection): void;
}) {
  const all = [
    ...model.catchments.map((item) => ({ kind: "catchment" as const, item })),
    ...nodesOf(model).map(({ kind, node }) => ({ kind, item: node })),
    ...linksOf(model).map(({ kind, link }) => ({ kind, item: link })),
  ];
  if (!all.length) return null;
  return (
    <nav aria-label="模型裡的東西" className={styles.tree}>
      <h2>模型</h2>
      <ul>
        {all.map(({ kind, item }) => {
          const wrong = issues?.some((issue) => issue.target?.kind === kind && issue.target.id === item.id);
          return (
            <li key={`${kind}/${item.id}`}>
              <button
                type="button"
                aria-pressed={selection?.kind === kind && selection.id === item.id}
                className={cx(wrong && styles.problem)}
                onClick={() => isItemKind(kind) && onSelect({ kind, id: item.id })}
              >
                <span aria-hidden="true" className={cx(styles.dot, DOTS[kind])} />
                {item.name}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
