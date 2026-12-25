import { cx } from "../components";
import type { CompareRow } from "./compare";
import { spaced } from "./format";
import styles from "./results.module.css";

const WORD = { better: "變好", worse: "變差", same: "一樣" } as const;

export function CompareTable({
  caption,
  before,
  after,
  rows,
}: {
  caption: string;
  before: string;
  after: string;
  rows: CompareRow[];
}) {
  return (
    <div className={styles.scroll}>
      <table className={styles.table}>
        <caption>{caption}</caption>
        <thead>
          <tr>
            <th scope="col">項目</th>
            <th scope="col">{before}</th>
            <th scope="col">{after}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.label}>
              <th scope="row">{spaced(row.label)}</th>
              <td>{row.before}</td>
              <td>
                {row.after}
                {row.change && (
                  <span className={cx(styles.change, styles[row.change])}>{WORD[row.change]}</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
