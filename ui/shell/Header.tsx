import { useEffect, useRef, useState } from "react";
import { Button, Icon, type IconName } from "../components";
import type { View } from "./session";
import styles from "./shell.module.css";

export interface HeaderProps {
  appName: string;
  view: View;
  /** 還沒有專案時是 null。 */
  projectName: string | null;
  dirty: boolean;
  /** 匯出成 SWMM 檔（都市排水和進階模式），否則匯出 HEC-RAS 專案。 */
  isUrban: boolean;
  canWizard: boolean;
  advanced: boolean;
  /** 不能切換模式的原因；可以切換時是 null。 */
  modeBlocked: string | null;
  animate: boolean;
  onMode(button: HTMLElement): void;
  onAnimate(on: boolean): void;
  onHome(): void;
  onBlank(): void;
  onView(view: "wizard" | "canvas" | "results"): void;
  onRename(name: string): void;
  onSave(as?: boolean): void;
  onExport(engine: "swmm" | "hec-ras"): void;
}

const STEPS: Array<{ view: "wizard" | "canvas" | "results"; label: string; icon: IconName }> = [
  { view: "wizard", label: "問答", icon: "help" },
  { view: "canvas", label: "畫布", icon: "link" },
  { view: "results", label: "結果", icon: "chart" },
];

export function Header(props: HeaderProps) {
  const { appName, view, projectName, dirty } = props;
  const working = (projectName !== null || view === "wizard") && !props.advanced;
  return (
    <header className={styles.header}>
      <div className={styles.project}>
        <button type="button" className={styles.brand} title="回首頁" onClick={props.onHome}>
          <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--header-active)" strokeWidth="2" strokeLinecap="round">
            <path d="M3 8c3-3 6 3 9 0s6 3 9 0M3 14c3-3 6 3 9 0s6 3 9 0M3 20c3-3 6 3 9 0s6 3 9 0" />
          </svg>
          {appName}
        </button>
        {projectName !== null && (
          <input
            className={styles.projectName}
            aria-label="專案名稱"
            title="點一下可以改名"
            autoComplete="off"
            value={projectName}
            onChange={(event) => props.onRename(event.target.value)}
          />
        )}
      </div>
      {working && (
        <nav aria-label="步驟" className={styles.steps}>
          {STEPS.map((step) => (
            <button
              key={step.view}
              type="button"
              className={styles.step}
              aria-current={view === step.view ? "page" : undefined}
              disabled={step.view === "wizard" ? !props.canWizard : projectName === null}
              onClick={() => view !== step.view && props.onView(step.view)}
            >
              <Icon name={step.icon} />
              {step.label}
            </button>
          ))}
        </nav>
      )}
      <div className={styles.files}>
        <Button
          size="small"
          className={styles.mode}
          aria-pressed={props.advanced}
          disabled={props.modeBlocked !== null}
          title={props.modeBlocked ?? (props.advanced ? "回到新手模式" : "用完整的 SWMM 模型檢視這個專案")}
          onClick={(event) => props.onMode(event.currentTarget)}
        >
          {props.advanced ? "新手模式" : "進階模式"}
        </Button>
        {projectName !== null ? (
          <>
            <Button size="small" icon="save" onClick={() => props.onSave()}>
              {dirty ? "存檔" : "已存檔"}
            </Button>
            <FileMenu {...props} />
          </>
        ) : (
          view !== "wizard" && <Button onClick={props.onBlank}>從空白畫布開始</Button>
        )}
      </div>
    </header>
  );
}

function FileMenu({ isUrban, animate, onSave, onExport, onAnimate }: HeaderProps) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (event: Event) => {
      if (event instanceof KeyboardEvent ? event.key === "Escape" : !ref.current?.contains(event.target as Node))
        setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);
  const item = (label: string, icon: IconName, action: () => void) => (
    <Button
      variant="plain"
      size="small"
      icon={icon}
      onClick={() => {
        setOpen(false);
        action();
      }}
    >
      {label}
    </Button>
  );
  return (
    <div ref={ref} className={styles.menu}>
      <Button size="small" icon="file" aria-expanded={open} onClick={() => setOpen(!open)}>
        檔案
      </Button>
      {open && (
        <div>
          {item("另存新檔", "save", () => onSave(true))}
          {isUrban
            ? item("匯出 SWMM 檔案（.inp）", "upload", () => onExport("swmm"))
            : item("匯出 HEC-RAS 專案", "upload", () => onExport("hec-ras"))}
          {item(animate ? "關閉切換模式的動畫" : "開啟切換模式的動畫", animate ? "pause" : "play", () =>
            onAnimate(!animate),
          )}
        </div>
      )}
    </div>
  );
}
