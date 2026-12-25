import { type ReactNode, useEffect, useId, useRef } from "react";
import { cx } from "./cx";
import styles from "./feedback.module.css";
import { Icon } from "./Icon";

export interface NoticeProps {
  tone?: "info" | "warning" | "danger" | "success";
  title?: ReactNode;
  children?: ReactNode;
  /** 右側的按鈕。 */
  action?: ReactNode;
}

const NOTICE_ICON = { info: "info", warning: "warning", danger: "warning", success: "check" } as const;

export function Notice({ tone = "info", title, children, action }: NoticeProps) {
  return (
    <div
      role={tone === "danger" ? "alert" : "status"}
      className={cx(styles.notice, tone !== "info" && styles[tone])}
    >
      <Icon name={NOTICE_ICON[tone]} />
      <div className={styles.body}>
        {title && <p className={styles.title}>{title}</p>}
        {children}
      </div>
      {action}
    </div>
  );
}

/** value 是 0 到 1。 */
export function ProgressBar({ value, label }: { value: number; label: string }) {
  const percent = Math.round(Math.min(Math.max(value, 0), 1) * 100);
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      className={styles.track}
    >
      <div className={styles.bar} style={{ width: `${percent}%` }} />
    </div>
  );
}

export interface DialogProps {
  title: string;
  children?: ReactNode;
  /** 右下角的按鈕，主要動作放最後。 */
  actions?: ReactNode;
  /** 按 Esc 時呼叫。不能關閉的對話框就不要給。 */
  onClose?(): void;
}

/** 掛上就開啟，要關閉就不要繼續顯示它。 */
export function Dialog({ title, children, actions, onClose }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current!;
    if (!dialog.open) dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={styles.dialog}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose?.();
      }}
    >
      <h2 id={titleId}>{title}</h2>
      {children && <div className={styles.dialogBody}>{children}</div>}
      {actions && <div className={styles.actions}>{actions}</div>}
    </dialog>
  );
}
