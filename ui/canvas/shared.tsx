// 兩種畫布共用的小元件。

import { type ReactNode, useEffect, useRef } from "react";
import type { Issue } from "../../contracts/generated/contracts";
import { Button, type ButtonProps, Notice } from "../components";
import styles from "./canvas.module.css";
import { readText } from "./csv";
import type { Selection } from "./project";

/** 物件名稱，直接點了就能改。 */
export function NameInput({ value, onChange }: { value: string; onChange(value: string): void }) {
  return (
    <input
      className={styles.nameInput}
      aria-label="名稱"
      title="點一下可以改名"
      autoComplete="off"
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

export function Advanced({ children, open }: { children: ReactNode; open?: boolean }) {
  return (
    <details className={styles.advanced} open={open || undefined}>
      <summary>進階設定</summary>
      <div className={styles.grid}>{children}</div>
    </details>
  );
}

export function IssueList({ issues, onGo }: { issues: Issue[]; onGo(target: Selection): void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.scrollIntoView({ block: "nearest" });
  }, []);
  return (
    <div ref={ref} className={styles.issues}>
      {issues.map((issue, index) => (
        <Notice
          key={index}
          tone="danger"
          title={issue.message}
          action={
            issue.target && (
              <Button size="small" onClick={() => onGo({ kind: issue.target!.kind, id: issue.target!.id })}>
                帶我去
              </Button>
            )
          }
        >
          {issue.fix && <p>{issue.fix}</p>}
        </Notice>
      ))}
    </div>
  );
}

export function CsvButton({
  onText,
  onError,
  children,
  ...button
}: {
  onText(text: string): void;
  onError(message: string): void;
} & Omit<ButtonProps, "onError">) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button size="small" icon="upload" {...button} onClick={() => input.current!.click()}>
        {children}
      </Button>
      <input
        ref={input}
        type="file"
        accept=".csv,.txt,text/csv,text/plain"
        tabIndex={-1}
        aria-hidden="true"
        className={styles.file}
        onChange={async (event) => {
          const file = event.target.files?.[0];
          // 同一個檔案改過後要能再選一次
          event.target.value = "";
          if (!file) return;
          try {
            onText(await readText(file));
          } catch (error) {
            onError(error instanceof Error ? error.message : "讀不到這個檔案。");
          }
        }}
      />
    </>
  );
}

/** 選到的東西如果在卡片裡，把卡片捲進畫面。 */
export function useReveal(active: boolean) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (active) ref.current?.closest("section")?.scrollIntoView({ block: "nearest" });
  }, [active]);
  return ref;
}
