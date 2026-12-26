import { useEffect, useRef, useState } from "react";
import { Button, Card, CardWall, IconButton } from "../../components";
import styles from "../canvas.module.css";
import { rename, type RiverProject } from "../project";
import { IssueList, useReveal } from "../shared";
import type { CanvasProps } from "../types";
import { FlowCard } from "./FlowCard";
import { LongProfile } from "./LongProfile";
import { addSection, deleteSection, editSection, movePoint, moveSection, reachOf, SECTIONS } from "./ops";
import { RiverPanel } from "./RiverPanel";
import { SectionDrawing } from "./SectionDrawing";

export function RiverCanvas(props: CanvasProps<RiverProject>) {
  const { project, onEdit, selection, onSelect, issues } = props;
  const reach = reachOf(project);
  const [message, setMessage] = useState<string | null>(null);
  const [point, setPoint] = useState<number | null>(null);

  // 河道畫布一定有一個斷面打開著
  const [lastIndex, setLastIndex] = useState(0);
  const found = reach.sections.findIndex(
    (section) => selection?.kind === "section" && section.id === selection.id,
  );
  const index = found >= 0 ? found : Math.min(lastIndex, reach.sections.length - 1);
  const section = reach.sections[index];
  useEffect(() => setLastIndex(index), [index]);

  const select = (id: string) => {
    if (id !== section.id) setPoint(null);
    setMessage(null);
    onSelect({ kind: "section", id });
  };

  const add = () => {
    const added = addSection(project, section.id);
    if ("reason" in added) return setMessage(added.reason);
    onEdit(added.project);
    select(added.id);
  };
  const remove = () => {
    const next = deleteSection(project, section.id);
    if (!next) return setMessage("至少要留兩個斷面，才能從下游往上游推算水位。");
    setPoint(null);
    onEdit(next);
    onSelect(null);
  };

  const onKey = useRef<(event: KeyboardEvent) => void>(() => {});
  onKey.current = (event) => {
    if (event.key === "Escape") setPoint(null);
  };
  useEffect(() => {
    const listen = (event: KeyboardEvent) => {
      if (!event.defaultPrevented) onKey.current(event);
    };
    window.addEventListener("keydown", listen);
    return () => window.removeEventListener("keydown", listen);
  }, []);

  const errorFor = (kind: string, id: string) => (field: string) =>
    issues?.find(
      ({ target }) => target?.kind === kind && target.id === id && target.field === field,
    )?.message ?? null;

  const flowRef = useReveal(selection?.kind === "flow_profile");

  return (
    <CardWall>
      {issues && (
        <Card size="large" title="要先修正">
          <IssueList issues={issues} onGo={onSelect} />
        </Card>
      )}

      <Card size="large" flush className={styles.stage}>
        <div className={styles.riverStage}>
          <LongProfile
            reach={reach}
            selectedId={section.id}
            issues={issues}
            onSelect={select}
            onMove={(id, station) =>
              onEdit(moveSection(project, id, station), `move/section/${id}`)
            }
          />
          <SectionDrawing
            key={section.id}
            section={section}
            point={point}
            onPoint={setPoint}
            onMove={(at, x, z) =>
              onEdit(
                editSection(project, section.id, "points", (draft) => movePoint(draft, at, x, z)),
                `move/${section.id}/${at}`,
              )
            }
          />
        </div>
        <div className={styles.zoom} style={{ top: "auto", bottom: "var(--space-3)", flexDirection: "row" }}>
          <IconButton icon="undo" label="復原" disabled={!props.canUndo} onClick={props.onUndo} />
          <IconButton icon="redo" label="重做" disabled={!props.canRedo} onClick={props.onRedo} />
        </div>
        {message && (
          <p role="status" className={styles.hint} style={{ top: "auto", bottom: "var(--space-3)" }}>
            {message}
          </p>
        )}
      </Card>

      <Card size="medium" title="屬性">
        <RiverPanel
          project={project}
          index={index}
          point={point}
          onPoint={setPoint}
          onEdit={onEdit}
          onRename={(name) => onEdit(rename(project, `${SECTIONS}/${index}`, name), `${section.id}/name`)}
          onAdd={add}
          onDelete={remove}
          onMessage={setMessage}
          errorOf={errorFor("section", section.id)}
        />
      </Card>

      <Card size="small" title="水量" bodyClassName={styles.side}>
        <span ref={flowRef} />
        <FlowCard
          project={project}
          onEdit={onEdit}
          errorOf={errorFor("flow_profile", project.model.flow.profiles[0].id)}
        />
        <div className={styles.spacer} />
        <Button variant="filled" icon="play" className={styles.run} onClick={props.onRun}>
          開始計算
        </Button>
      </Card>
    </CardWall>
  );
}
