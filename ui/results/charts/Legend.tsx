import styles from "./charts.module.css";

export type LineKind =
  | "main"
  | "previous"
  | "limit"
  | "inflow"
  | "danger"
  | "leftBank"
  | "rightBank"
  | "groundLine";

export function Legend({ items }: { items: { kind: LineKind; label: string }[] }) {
  return (
    <ul className={styles.legend}>
      {items.map(({ kind, label }) => (
        <li key={label}>
          <svg aria-hidden="true" width="26" height="8" viewBox="0 0 26 8">
            <path d="M0 4H26" className={styles[kind]} />
          </svg>
          {label}
        </li>
      ))}
    </ul>
  );
}
