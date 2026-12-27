// 進階模式：完整的 SWMM 模型。左邊是段落、中間是地圖、右邊是選到的段落。
// M2a 只能看；表格編輯在 M2b，地圖編輯在 M3，計算結果在 M5。

import { useMemo, useState } from "react";
import type { SwmmModel, SwmmSection } from "../../contracts/generated/contracts";
import { Button, cx } from "../components";
import styles from "./advanced.module.css";
import { countOf, groupsOf, headerOf, optionOf, sectionLabel, shapesOf } from "./sections";

export interface AdvancedViewProps {
  model: SwmmModel;
}

const FIRST_CHOICE = ["JUNCTIONS", "SUBCATCHMENTS", "CONDUITS"];

export function AdvancedView({ model }: AdvancedViewProps) {
  const groups = useMemo(() => groupsOf(model), [model]);
  const shapes = useMemo(() => shapesOf(model), [model]);
  const present = groups.flatMap((group) => group.sections);
  const [chosen, setChosen] = useState<string | null>(null);
  const section =
    present.find((s) => s.name === chosen) ??
    present.find((s) => FIRST_CHOICE.includes(s.name)) ??
    present[0];
  const units = optionOf(model, "FLOW_UNITS");
  const routing = optionOf(model, "FLOW_ROUTING");

  return (
    <div className={styles.view}>
      <nav className={styles.pane} aria-label="模型段落">
        <h2 className={styles.title}>模型元件</h2>
        <div className={styles.tree}>
          {groups.map((group) => (
            <div key={group.label} role="group" aria-label={group.label}>
              <div className={styles.group}>{group.label}</div>
              {group.sections.map((s) => (
                <button
                  key={s.name}
                  type="button"
                  className={cx(styles.item, s === section && styles.on)}
                  aria-current={s === section ? "true" : undefined}
                  onClick={() => setChosen(s.name)}
                >
                  <span>
                    {sectionLabel(s.name)} <span className={styles.keyword}>{s.name}</span>
                  </span>
                  <span className={styles.count}>{countOf(s)}</span>
                </button>
              ))}
            </div>
          ))}
        </div>
      </nav>

      <section className={styles.pane} aria-label="地圖">
        <h2 className={styles.title}>地圖</h2>
        <MapView shapes={shapes} highlight={section ? namesIn(section) : new Set()} />
        <p className={styles.later}>在地圖上新增、移動元件會在下一版加入。</p>
      </section>

      <section className={styles.pane} aria-label={section ? sectionLabel(section.name) : "段落"}>
        {section && <SectionTable section={section} />}
      </section>

      <footer className={styles.status}>
        <span>
          段落 {present.length} · 節點 {shapes.nodes.length} · 管線 {shapes.links.length} · 集水區{" "}
          {shapes.areas.length}
        </span>
        {routing && <span>{routing}</span>}
        {units && <span>流量單位 {units}（照原檔，不換算）</span>}
        <span className={styles.grow} />
        <Button size="small" variant="filled" disabled title="進階模式的計算結果在之後的版本加入">
          開始計算
        </Button>
      </footer>
    </div>
  );
}

const namesIn = (section: SwmmSection) =>
  new Set(section.rows.filter((row) => row.values.length).map((row) => row.values[0]));

function SectionTable({ section }: { section: SwmmSection }) {
  const rows = section.rows.filter((row) => row.values.length);
  const header = headerOf(section);
  const width = Math.max(0, ...rows.map((row) => row.values.length));
  const columns = Array.from({ length: width }, (_, i) => header?.[i] ?? `欄位 ${i + 1}`);
  return (
    <>
      <h2 className={styles.title}>
        {sectionLabel(section.name)} <span className={styles.keyword}>{section.name}</span>
      </h2>
      <div className={styles.table}>
        {rows.length ? (
          <table>
            <thead>
              <tr>
                {columns.map((name, i) => (
                  <th key={i} scope="col">
                    {name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, i) => (
                <tr key={i}>
                  {columns.map((_, j) => (
                    <td key={j}>{row.values[j] ?? ""}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className={styles.later}>這個段落沒有資料。</p>
        )}
      </div>
      <p className={styles.later}>表格編輯會在下一版加入。</p>
    </>
  );
}

function MapView({
  shapes,
  highlight,
}: {
  shapes: ReturnType<typeof shapesOf>;
  highlight: Set<string>;
}) {
  const box = shapes.bounds;
  if (!box) return <p className={styles.later}>這個模型沒有座標，無法畫出地圖。</p>;
  const pad = Math.max(box.width, box.height) * 0.05;
  // SWMM 的 y 往上，畫面的 y 往下
  const flip = (y: number) => box.y + box.height - (y - box.y);
  const path = (points: Array<[number, number]>) => points.map(([x, y]) => `${x},${flip(y)}`).join(" ");
  const size = Math.max(box.width, box.height) / 120;
  return (
    <svg
      className={styles.map}
      role="img"
      aria-label={`地圖：${shapes.nodes.length} 個節點、${shapes.links.length} 條管線`}
      viewBox={`${box.x - pad} ${box.y - pad} ${box.width + 2 * pad} ${box.height + 2 * pad}`}
      preserveAspectRatio="xMidYMid meet"
    >
      {shapes.areas.map((area) => (
        <polygon
          key={area.id}
          points={path(area.points)}
          className={cx(styles.area, highlight.has(area.id) && styles.lit)}
          strokeWidth={size / 3}
        />
      ))}
      {shapes.links.map((link) => (
        <polyline
          key={link.id}
          points={path(link.points)}
          className={cx(styles.link, highlight.has(link.id) && styles.lit)}
          strokeWidth={size / 1.5}
        />
      ))}
      {shapes.nodes.map((node) => (
        <circle
          key={node.id}
          cx={node.x}
          cy={flip(node.y)}
          r={size}
          className={cx(styles.node, highlight.has(node.id) && styles.lit)}
          strokeWidth={size / 3}
        >
          <title>{node.id}</title>
        </circle>
      ))}
    </svg>
  );
}
