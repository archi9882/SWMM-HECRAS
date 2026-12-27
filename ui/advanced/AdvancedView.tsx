// 進階模式：完整的 SWMM 模型。左邊是段落、中間是地圖、右邊是選到的段落，可以直接改。
// 地圖編輯在 M3，中文檢查在 M4，計算結果在 M5。

import { useMemo, useState } from "react";
import type { SwmmModel, SwmmSection } from "../../contracts/generated/contracts";
import { Button, cx, IconButton } from "../components";
import styles from "./advanced.module.css";
import { addRow, definesAt, deleteRow, rename, setCell, textOf, withText } from "./edit";
import { type Field, fieldsOf, SECTIONS, unitText } from "./fields";
import { countOf, groupsOf, headerOf, optionOf, sectionLabel, shapesOf } from "./sections";

export interface AdvancedViewProps {
  model: SwmmModel;
  /** key 相同的連續修改算同一步復原。 */
  onEdit(model: SwmmModel, key?: string): void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo(): void;
  onRedo(): void;
}

const FIRST_CHOICE = ["JUNCTIONS", "SUBCATCHMENTS", "CONDUITS"];

export function AdvancedView({ model, onEdit, canUndo, canRedo, onUndo, onRedo }: AdvancedViewProps) {
  const groups = useMemo(() => groupsOf(model), [model]);
  const shapes = useMemo(() => shapesOf(model), [model]);
  const present = groups.flatMap((group) => group.sections).filter((s) => s.section);
  const [chosen, setChosen] = useState<string | null>(null);
  const name =
    chosen ??
    present.find((s) => FIRST_CHOICE.includes(s.name))?.name ??
    present[0]?.name ??
    "JUNCTIONS";
  const section = model.sections.find((s) => s.name === name);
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
                  className={cx(styles.item, s.name === name && styles.on, !s.section && styles.absent)}
                  aria-current={s.name === name ? "true" : undefined}
                  onClick={() => setChosen(s.name)}
                >
                  <span>
                    {sectionLabel(s.name)} <span className={styles.keyword}>{s.name}</span>
                  </span>
                  <span className={styles.count}>{s.section ? countOf(s.section) : "—"}</span>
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

      <section className={styles.pane} aria-label={sectionLabel(name)}>
        <h2 className={styles.title}>
          {sectionLabel(name)} <span className={styles.keyword}>{name}</span>
        </h2>
        {SECTIONS[name]?.kind === "text" ? (
          <SectionText key={name} model={model} name={name} onEdit={onEdit} />
        ) : (
          <SectionTable key={name} model={model} name={name} onEdit={onEdit} />
        )}
      </section>

      <footer className={styles.status}>
        <span>
          段落 {present.length} · 節點 {shapes.nodes.length} · 管線 {shapes.links.length} · 集水區{" "}
          {shapes.areas.length}
        </span>
        {routing && <span>{routing}</span>}
        {units && <span>流量單位 {units}（照原檔，不換算）</span>}
        <span className={styles.grow} />
        <Button size="small" icon="undo" disabled={!canUndo} onClick={onUndo} title="Ctrl+Z">
          復原
        </Button>
        <Button size="small" icon="redo" disabled={!canRedo} onClick={onRedo} title="Ctrl+Y">
          重做
        </Button>
        <Button size="small" variant="filled" disabled title="進階模式的計算結果在之後的版本加入">
          開始計算
        </Button>
      </footer>
    </div>
  );
}

const namesIn = (section: SwmmSection) =>
  new Set(section.rows.filter((row) => row.values.length).map((row) => row.values[0]));

interface PartProps {
  model: SwmmModel;
  name: string;
  onEdit(model: SwmmModel, key?: string): void;
}

const describe = (model: SwmmModel, field: Field) => {
  const unit = unitText(model, field.unit);
  return [`${field.zh}（${field.en}）`, unit && `單位：${unit}`, field.tip].filter(Boolean).join("\n");
};

function SectionTable({ model, name, onEdit }: PartProps) {
  const section = model.sections.find((s) => s.name === name);
  const rows = (section?.rows ?? []).flatMap((row, index) => (row.values.length ? [{ row, index }] : []));
  // 依類型變化的段落每一行欄位不同，表頭跟著目前所在的行
  const [focused, setFocused] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const current = rows.find((r) => r.index === focused) ?? rows[0];
  const fieldsAt = (values: string[]) => {
    const fields = fieldsOf(model, name, values);
    const header = !SECTIONS[name] && section ? headerOf(section) : null;
    return header ? fields.map((field, i) => ({ ...field, zh: header[i] ?? field.zh })) : fields;
  };
  const width = Math.max(
    fieldsAt([]).length,
    ...rows.map(({ row }) => Math.max(row.values.length, fieldsAt(row.values).length)),
  );
  const headerFields = fieldsAt(current?.row.values ?? []);

  const commitName = (values: string[], column: number, value: string) => {
    const kind = definesAt(name, values, column)!;
    const result = rename(model, kind, values[column] ?? "", value);
    if ("error" in result) setError(result.error);
    else {
      setError(null);
      if (result !== model) onEdit(result);
    }
  };

  return (
    <>
      <div className={styles.table}>
        {rows.length > 0 ? (
          <table>
            <thead>
              <tr>
                {Array.from({ length: width }, (_, i) => {
                  const field = headerFields[i];
                  return (
                    <th key={i} scope="col" title={field && describe(model, field)}>
                      {field ? (
                        <>
                          {field.zh} <span className={styles.keyword}>{field.en}</span>
                        </>
                      ) : (
                        `欄位 ${i + 1}`
                      )}
                    </th>
                  );
                })}
                <th scope="col">
                  <span className={styles.hidden}>刪除</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ row, index }, n) => {
                const fields = fieldsAt(row.values);
                return (
                  <tr
                    key={index}
                    className={cx(index === current?.index && styles.current)}
                    onFocus={() => setFocused(index)}
                  >
                    {Array.from({ length: width }, (_, column) => {
                      const field = fields[column];
                      const label = `第 ${n + 1} 行的${field?.zh ?? `欄位 ${column + 1}`}`;
                      const value = row.values[column] ?? "";
                      const tip = field && describe(model, field);
                      if (definesAt(name, row.values, column))
                        return (
                          <td key={column}>
                            <input
                              // 改名在離開欄位或按 Enter 時才套用，打到一半的名稱不會撞名
                              key={value}
                              className={styles.cell}
                              aria-label={label}
                              title={tip}
                              defaultValue={value}
                              onBlur={(event) => commitName(row.values, column, event.target.value)}
                              onKeyDown={(event) => {
                                if (event.key === "Enter") event.currentTarget.blur();
                                if (event.key === "Escape") {
                                  event.currentTarget.value = value;
                                  event.currentTarget.blur();
                                }
                              }}
                            />
                          </td>
                        );
                      return (
                        <td key={column}>
                          <input
                            className={styles.cell}
                            aria-label={label}
                            title={tip}
                            value={value}
                            onChange={(event) =>
                              onEdit(
                                setCell(model, name, index, column, event.target.value),
                                `${name}/${index}/${column}`,
                              )
                            }
                          />
                        </td>
                      );
                    })}
                    <td>
                      <IconButton
                        icon="delete"
                        label={`刪除第 ${n + 1} 行`}
                        onClick={() => onEdit(deleteRow(model, name, index))}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <p className={styles.later}>這個段落還沒有資料。</p>
        )}
      </div>
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
      <div className={styles.actions}>
        <Button
          size="small"
          icon="add"
          onClick={() => {
            const added = addRow(model, name);
            setFocused(added.row);
            onEdit(added.model);
          }}
        >
          新增一行
        </Button>
        <span className={styles.later}>改名時引用它的地方一起改；刪除元件時它的附屬資料一起刪除。</span>
      </div>
    </>
  );
}

function SectionText({ model, name, onEdit }: PartProps) {
  const text = textOf(model.sections.find((s) => s.name === name));
  return (
    <>
      <textarea
        // 復原時內容會換，要重新載入
        key={text}
        className={styles.text}
        aria-label={sectionLabel(name)}
        defaultValue={text}
        spellCheck={false}
        onBlur={(event) => {
          if (event.target.value !== text) onEdit(withText(model, name, event.target.value));
        }}
      />
      <p className={styles.later}>離開文字框時套用。分號後面是註解。</p>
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
