import { type KeyboardEvent, type PointerEvent, useEffect, useRef, useState } from "react";
import type { Issue, UrbanModel } from "../../../contracts/generated/contracts";
import { cx, IconButton } from "../../components";
import styles from "../canvas.module.css";
import type { Selection } from "../project";
import { same } from "../types";
import { useSize } from "../useSize";
import { KIND_NAMES, type LinkKind, linksOf, nodesOf, type PlacedKind } from "./ops";

export type Tool = "select" | "connect" | PlacedKind;

interface View {
  scale: number;
  x: number;
  y: number;
}

interface Drag {
  target: Selection | null;
  /** 按下時的螢幕位置。 */
  startX: number;
  startY: number;
  /** 按下時物件或畫面的位置。 */
  originX: number;
  originY: number;
  moved: boolean;
}

export interface UrbanMapProps {
  model: UrbanModel;
  selection: Selection | null;
  tool: Tool;
  issues: Issue[] | null;
  /** 連接時已經點選的起點。 */
  source: Selection | null;
  onSelect(selection: Selection | null): void;
  onAdd(kind: PlacedKind, x: number, y: number): void;
  onMove(selection: Selection, x: number, y: number): void;
  onPick(selection: Selection): void;
  /** 從一個物件拖到另一個。 */
  onConnect(from: Selection, to: Selection): void;
}

const LAND = { width: 104, height: 66 };
const NODE = 20;
const MIN_SCALE = 0.05;
const MAX_SCALE = 8;
const DRAG_START = 4;

export function UrbanMap(props: UrbanMapProps) {
  const { model, selection, tool, issues, source, onSelect, onAdd, onMove, onPick, onConnect } = props;
  const [ref, size] = useSize<SVGSVGElement>();
  const [view, setView] = useState<View | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [pointer, setPointer] = useState<{ x: number; y: number } | null>(null);

  const nodes = nodesOf(model);
  const links = linksOf(model);
  const placed = [...model.catchments, ...nodes.map(({ node }) => node)];

  const fitted = (): View => {
    if (!placed.length) return { scale: 1.5, x: size.width / 2, y: size.height / 2 };
    const xs = placed.map((item) => item.x);
    const ys = placed.map((item) => item.y);
    const [left, right, top, bottom] = [
      Math.min(...xs),
      Math.max(...xs),
      Math.min(...ys),
      Math.max(...ys),
    ];
    // 四周留給名稱，下方多留給工具列
    const width = Math.max(size.width - 200, 100);
    const height = Math.max(size.height - 190, 80);
    const scale = Math.min(width / Math.max(right - left, 1), height / Math.max(bottom - top, 1), 2.5);
    return {
      scale: Math.max(scale, MIN_SCALE),
      x: size.width / 2 - ((left + right) / 2) * scale,
      y: (size.height - 50) / 2 - ((top + bottom) / 2) * scale,
    };
  };
  // 使用者自己移動或縮放之前，畫面大小改變時都重新置中
  const [initial, setInitial] = useState<View | null>(null);
  useEffect(() => setInitial(fitted()), [size.width, size.height]);
  const { scale, x: offsetX, y: offsetY } = view ?? initial ?? fitted();

  const toScreen = (x: number, y: number) => ({ x: x * scale + offsetX, y: y * scale + offsetY });
  const toWorld = (x: number, y: number) => ({ x: (x - offsetX) / scale, y: (y - offsetY) / scale });
  const local = (event: { clientX: number; clientY: number }) => {
    const box = ref.current!.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  };

  const zoom = (factor: number, x = size.width / 2, y = size.height / 2) => {
    const next = Math.min(Math.max(scale * factor, MIN_SCALE), MAX_SCALE);
    const at = toWorld(x, y);
    setView({ scale: next, x: x - at.x * next, y: y - at.y * next });
  };

  const wheel = useRef<(event: WheelEvent) => void>(() => {});
  wheel.current = (event) => {
    event.preventDefault();
    const { x, y } = local(event);
    zoom(Math.exp(-Math.max(-60, Math.min(60, event.deltaY)) * 0.004), x, y);
  };
  useEffect(() => {
    const element = ref.current!;
    // React 掛的滾輪事件不能擋掉整頁捲動
    const onWheel = (event: WheelEvent) => wheel.current(event);
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, [ref]);

  /** 拖拉時先只移動畫面上的位置，放開才寫進模型。 */
  const position = (item: Selection, x: number, y: number) => {
    if (drag?.moved && tool === "select" && same(drag.target, item) && pointer)
      return toScreen(
        drag.originX + (pointer.x - drag.startX) / scale,
        drag.originY + (pointer.y - drag.startY) / scale,
      );
    return toScreen(x, y);
  };

  const down = (event: PointerEvent, target: Selection | null, x = offsetX, y = offsetY) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    ref.current!.setPointerCapture(event.pointerId);
    const at = local(event);
    setPointer(at);
    setDrag({ target, startX: at.x, startY: at.y, originX: x, originY: y, moved: false });
  };

  const move = (event: PointerEvent) => {
    const at = local(event);
    if (drag || source) setPointer(at);
    if (!drag) return;
    const moved = drag.moved || Math.hypot(at.x - drag.startX, at.y - drag.startY) > DRAG_START;
    if (moved !== drag.moved) setDrag({ ...drag, moved });
    if (moved && !drag.target)
      setView({ scale, x: drag.originX + at.x - drag.startX, y: drag.originY + at.y - drag.startY });
  };

  const itemAt = (event: PointerEvent): Selection | null => {
    const element = document
      .elementFromPoint(event.clientX, event.clientY)
      ?.closest<SVGGElement>("[data-kind]");
    return element
      ? { kind: element.dataset.kind as Selection["kind"], id: element.dataset.id! }
      : null;
  };

  const up = (event: PointerEvent) => {
    if (!drag) return;
    const at = local(event);
    setDrag(null);
    const { target, moved } = drag;
    if (tool === "connect") {
      if (moved && target) {
        const end = itemAt(event);
        if (end && !same(end, target)) onConnect(target, end);
      } else if (!moved && target) onPick(target);
      return;
    }
    if (target) {
      if (!moved) onSelect(target);
      else if (tool === "select" && isPlaced(target)) {
        onMove(
          target,
          drag.originX + (at.x - drag.startX) / scale,
          drag.originY + (at.y - drag.startY) / scale,
        );
        onSelect(target);
      }
    } else if (!moved) {
      if (tool === "select") onSelect(null);
      else {
        const world = toWorld(at.x, at.y);
        onAdd(tool, world.x, world.y);
      }
    }
  };

  const keys = (event: KeyboardEvent, item: Selection, at?: { x: number; y: number }) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (tool === "connect") onPick(item);
      else onSelect(item);
      return;
    }
    const step = { ArrowLeft: [-5, 0], ArrowRight: [5, 0], ArrowUp: [0, -5], ArrowDown: [0, 5] }[
      event.key
    ];
    if (step && at) {
      event.preventDefault();
      onMove(item, at.x + step[0], at.y + step[1]);
    }
  };

  const itemProps = (item: Selection, name: string, at?: { x: number; y: number }) => ({
    role: "button",
    tabIndex: 0,
    "aria-label": `${KIND_NAMES[item.kind as PlacedKind]}：${name}`,
    "aria-pressed": same(selection, item),
    "data-kind": item.kind,
    "data-id": item.id!,
    className: cx(
      styles.item,
      (same(selection, item) || same(source, item)) && styles.selected,
      issues?.some((issue) => same(issue.target && { kind: issue.target.kind, id: issue.target.id }, item)) &&
        styles.problem,
    ),
    onPointerDown: (event: PointerEvent) => down(event, item, at?.x, at?.y),
    onKeyDown: (event: KeyboardEvent) => keys(event, item, at),
  });

  const where = new Map(
    nodes.map(({ kind, node }) => [node.id, position({ kind, id: node.id }, node.x, node.y)]),
  );
  const crowded = scale < 0.35;

  const rubber = (() => {
    const from = source ?? (tool === "connect" && drag?.moved ? drag.target : null);
    if (!from || !pointer) return null;
    const land = model.catchments.find((item) => from.kind === "catchment" && item.id === from.id);
    const start = land ? toScreen(land.x, land.y) : where.get(from.id!);
    return start && { start, end: pointer };
  })();

  return (
    <>
      <svg
        ref={ref}
        className={styles.drawing}
        aria-label="排水系統平面圖"
        style={{ cursor: tool === "select" ? "grab" : "crosshair" }}
        onPointerDown={(event) => down(event, null)}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={() => setDrag(null)}
      >
        {model.catchments.map((land) => {
          const item: Selection = { kind: "catchment", id: land.id };
          const at = position(item, land.x, land.y);
          const end = where.get(land.outlet_id);
          return (
            <g key={land.id}>
              {end && (
                <path
                  d={`M${at.x} ${at.y}L${end.x} ${end.y}`}
                  stroke="var(--draw-ink-muted)"
                  strokeWidth="2"
                  strokeDasharray="6 6"
                />
              )}
              <g {...itemProps(item, land.name, land)}>
                <path
                  className={styles.outline}
                  d={landShape(at.x, at.y)}
                  fill={same(selection, item) ? "var(--draw-land-selected)" : "var(--draw-land)"}
                />
                <text x={at.x} y={at.y + 5}>
                  {land.name}
                </text>
              </g>
            </g>
          );
        })}

        {links.map(({ kind, link }) => {
          const from = where.get(link.from_id);
          const to = where.get(link.to_id);
          if (!from || !to) return null;
          const item: Selection = { kind, id: link.id };
          return (
            <g key={`${kind}${link.id}`} {...itemProps(item, link.name)}>
              <LinkShape
                kind={kind}
                from={from}
                to={to}
                width={"diameter_m" in link.shape ? link.shape.diameter_m : link.shape.height_m}
                selected={same(selection, item)}
                name={crowded && !same(selection, item) ? "" : link.name}
              />
            </g>
          );
        })}

        {nodes.map(({ kind, node }) => {
          const at = where.get(node.id)!;
          return (
            <g key={node.id} {...itemProps({ kind, id: node.id }, node.name, node)}>
              {kind === "junction" && (
                <>
                  <circle className={styles.outline} cx={at.x} cy={at.y} r={NODE} fill="var(--draw-node)" />
                  <text className={styles.inside} x={at.x} y={at.y + 5}>
                    {/\d+/.exec(node.name)?.[0] ?? ""}
                  </text>
                </>
              )}
              {kind === "pond" && (
                <>
                  <path
                    className={styles.outline}
                    d={`M${at.x - 34} ${at.y - 20}h68l-12 40h-44z`}
                    fill="var(--draw-node)"
                  />
                  <path
                    d={`M${at.x - 30} ${at.y - 6}h60l-9 24h-42z`}
                    fill="url(#hatch-water)"
                    pointerEvents="none"
                  />
                </>
              )}
              {kind === "outfall" && (
                <path
                  className={styles.outline}
                  d={`M${at.x - NODE} ${at.y - NODE}h${NODE * 2}v${NODE * 2}h-${NODE * 2}z`}
                  fill="url(#hatch-water)"
                />
              )}
              {(!crowded || same(selection, { kind, id: node.id })) && (
                <text x={at.x} y={at.y + NODE + 18}>
                  {node.name}
                </text>
              )}
            </g>
          );
        })}

        {rubber && (
          <path
            d={`M${rubber.start.x} ${rubber.start.y}L${rubber.end.x} ${rubber.end.y}`}
            stroke="var(--draw-selected)"
            strokeWidth="3"
            strokeDasharray="4 6"
            pointerEvents="none"
          />
        )}
      </svg>
      <div className={styles.zoom}>
        <IconButton icon="add" label="放大" onClick={() => zoom(1.3)} />
        <IconButton icon="minus" label="縮小" onClick={() => zoom(1 / 1.3)} />
        <IconButton icon="fit" label="看全部" onClick={() => setView(fitted())} />
      </div>
    </>
  );
}

const isPlaced = (item: Selection) => item.kind !== "conduit" && item.kind !== "orifice";

/** 四角不整齊的一塊地，看起來像地圖上的地塊。 */
function landShape(x: number, y: number): string {
  const [w, h] = [LAND.width / 2, LAND.height / 2];
  return `M${x - w} ${y - h + 6}L${x + w - 8} ${y - h}L${x + w} ${y + h - 6}L${x - w + 6} ${y + h}Z`;
}

interface Point {
  x: number;
  y: number;
}

function LinkShape({
  kind,
  from,
  to,
  width,
  selected,
  name,
}: {
  kind: LinkKind;
  from: Point;
  to: Point;
  width: number;
  selected: boolean;
  name: string;
}) {
  const d = `M${from.x} ${from.y}L${to.x} ${to.y}`;
  const middle = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
  const angle = (Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI;
  const thickness = Math.min(6 + width * 6, 16);
  const color = selected ? "var(--draw-selected)" : "var(--draw-pipe)";
  // 接近垂直的線，名稱放旁邊才不會蓋住
  const steep = Math.abs(to.y - from.y) > Math.abs(to.x - from.x);
  return (
    <>
      <path d={d} stroke="transparent" strokeWidth="28" />
      <path
        className={styles.outline}
        d={d}
        style={{
          stroke: color,
          strokeWidth: thickness,
          strokeDasharray: kind === "orifice" ? "10 5" : undefined,
        }}
      />
      <path
        d="M-5 -7L6 0L-5 7Z"
        transform={`translate(${middle.x} ${middle.y}) rotate(${angle})`}
        fill="var(--draw-paper)"
        stroke={color}
        strokeWidth="1.5"
      />
      {name && (
        <text
          x={middle.x + (steep ? 16 : 0)}
          y={middle.y + (steep ? 5 : 28)}
          style={steep ? { textAnchor: "start" } : undefined}
        >
          {name}
        </text>
      )}
    </>
  );
}
