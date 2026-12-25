// 選到的物件：白話說明和所有數值。

import type { ReactNode } from "react";
import type {
  Catchment,
  Circle,
  Conduit,
  Junction,
  Orifice,
  Outfall,
  Pond,
  Rectangle,
  UrbanModel,
} from "../../../contracts/generated/contracts";
import { Button, NumberField, type NumberFieldProps, SelectField } from "../../components";
import styles from "../canvas.module.css";
import { optionsOf } from "../content";
import { isAssumed, round, type Selection, type UrbanProject } from "../project";
import { Advanced, NameInput } from "../shared";
import type { FieldError } from "../types";
import {
  editItem,
  findItem,
  KIND_NAMES,
  linksOf,
  nodesOf,
  reverseLink,
  UNCONNECTED,
  type UrbanNode,
} from "./ops";

export interface UrbanPanelProps {
  project: UrbanProject;
  selection: Selection;
  autoPond: boolean;
  errorOf: FieldError;
  onEdit(project: UrbanProject, key?: string): void;
  onRename(name: string): void;
  onConvert(): void;
  onDelete(): void;
}

export function UrbanPanel(props: UrbanPanelProps) {
  const { project, selection, errorOf, onEdit, onRename, onDelete } = props;
  const found = findItem(project.model, selection);
  if (!found) return null;
  const { item, path, kind } = found;

  const set = (field: string, value: unknown) =>
    onEdit(editItem(project, selection, field, value), `${path}/${field}`);
  const assumed = (field: string) => isAssumed(project, `${path}/${field}`);
  /** 數字欄位共用的設定。 */
  const bind = (field: string, value: number): Binding => ({
    value,
    onChange: (next) => set(field, next),
    assumed: assumed(field),
    error: errorOf(field.split("/")[0]),
  });
  const tools: Tools = { ...props, set, bind, assumed };

  const [text, values] = {
    catchment: () => catchment(item as Catchment, tools),
    junction: () => junction(item as Junction, tools),
    pond: () => pond(item as Pond, tools),
    outfall: () => outfall(item as Outfall, tools),
    conduit: () => conduit(item as Conduit, tools),
    orifice: () => orifice(item as Orifice, tools),
  }[kind]();

  return (
    <div className={styles.details}>
      <div className={styles.about}>
        <span className={styles.kind}>選到的{KIND_NAMES[kind]}</span>
        <NameInput value={item.name} onChange={onRename} />
        <p>{text}</p>
        <Button size="small" variant="danger" icon="delete" onClick={onDelete}>
          刪除這個{KIND_NAMES[kind]}
        </Button>
      </div>
      {/* 換選別的物件時，輸入框要重新開始 */}
      <div key={`${kind}${item.id}`} className={styles.values}>
        {values}
      </div>
    </div>
  );
}

type Binding = Pick<NumberFieldProps, "value" | "onChange" | "assumed" | "error">;
interface Tools extends UrbanPanelProps {
  set(field: string, value: unknown): void;
  bind(field: string, value: number): Binding;
  assumed(field: string): boolean;
}
type Section = [text: ReactNode, values: ReactNode];

const nameOf = (model: UrbanModel, id: string) =>
  nodesOf(model).find(({ node }) => node.id === id)?.node.name;

function nodeOptions(model: UrbanModel, current: string) {
  const options = nodesOf(model).map(({ node }) => ({ value: node.id, label: node.name }));
  if (!options.some((option) => option.value === current))
    options.unshift({ value: current, label: "還沒接" });
  return options;
}

function catchment(land: Catchment, { project, set, bind, assumed, errorOf }: Tools): Section {
  const outlet = nameOf(project.model, land.outlet_id);
  return [
    outlet
      ? `雨落在這裡，會流進「${outlet}」。`
      : "這塊地的雨水還沒有地方去。請選「連接」，先點這塊地，再點人孔。",
    <>
      <div className={styles.grid}>
        <NumberField {...bind("area_ha", land.area_ha)} label="面積" unit="公頃" min={0} exclusiveMin />
        <NumberField
          {...bind("impervious_pct", land.impervious_pct)}
          label="水滲不下去的地面"
          term="impervious"
          unit="%"
          min={0}
          max={100}
        />
        <SelectField
          label="沒鋪水泥的地方"
          term="infiltration"
          value={land.infiltration.soil}
          options={optionsOf("soil").map((option) => ({
            value: option.values.soil as Catchment["infiltration"]["soil"],
            label: `${option.label}：${option.description}`,
          }))}
          assumed={assumed("infiltration/soil")}
          onChange={(soil) => set("infiltration/soil", soil)}
        />
        <SelectField
          label="水流到哪裡"
          value={land.outlet_id}
          options={nodeOptions(project.model, land.outlet_id)}
          error={errorOf("outlet_id")}
          onChange={(id) => id !== UNCONNECTED && set("outlet_id", id)}
        />
      </div>
      <Advanced>
        <NumberField
          {...bind("slope_pct", land.slope_pct)}
          label="地面有多斜"
          term="surface_slope"
          unit="%"
          min={0}
        />
        <NumberField
          {...bind("width_m", land.width_m)}
          label="水流的寬度"
          term="overland_width"
          unit="公尺"
          min={0}
          exclusiveMin
        />
      </Advanced>
    </>,
  ];
}

const flowsInto = (model: UrbanModel, id: string) => [
  ...model.catchments.filter((land) => land.outlet_id === id).map((land) => land.name),
  ...linksOf(model)
    .filter(({ link }) => link.to_id === id)
    .map(({ link }) => link.name),
];

function inflow(model: UrbanModel, id: string): string {
  const names = flowsInto(model, id);
  if (!names.length) return "目前還沒有水流進來。";
  const shown = names.slice(0, 3).map((name) => `「${name}」`);
  return `${shown.join("、")}${names.length > 3 ? `等 ${names.length} 處` : ""}的水會流到這裡。`;
}

function junction(node: Junction, { project, bind }: Tools): Section {
  return [
    `${inflow(project.model, node.id)}水位高過人孔蓋，就會冒到路面上。`,
    <>
      <div className={styles.grid}>
        <NumberField
          {...bind("depth_m", node.depth_m)}
          label="人孔有多深"
          unit="公尺"
          min={0}
          exclusiveMin
          help={`地面高度是 ${round(node.invert_m + node.depth_m)} 公尺`}
        />
        <NumberField {...bind("invert_m", node.invert_m)} label="底部的高度" term="invert" unit="公尺" />
      </div>
    </>,
  ];
}

function pond(node: Pond, { project, autoPond, bind }: Tools): Section {
  return [
    <>
      先把水存起來，再慢慢放掉。{inflow(project.model, node.id)}
      {autoPond && "計算時，軟體會自動找出剛好夠用的池底面積和放流孔。自己改過後，就照你的數字算。"}
    </>,
    <div className={styles.grid}>
      <NumberField
        {...bind("area_m2", node.area_m2)}
        label="池底面積"
        unit="平方公尺"
        min={0}
        exclusiveMin
        help={`最多可以裝 ${round(node.area_m2 * node.depth_m, 0).toLocaleString()} 立方公尺`}
      />
      <NumberField {...bind("depth_m", node.depth_m)} label="池子有多深" unit="公尺" min={0} exclusiveMin />
      <NumberField {...bind("invert_m", node.invert_m)} label="池底的高度" term="elevation" unit="公尺" />
    </div>,
  ];
}

function outfall(node: Outfall, { project, set, bind, assumed }: Tools): Section {
  const { boundary } = node;
  return [
    `水從這裡離開排水系統，流進河或大排水溝。${inflow(project.model, node.id)}`,
    <div className={styles.grid}>
      <NumberField {...bind("invert_m", node.invert_m)} label="底部的高度" term="invert" unit="公尺" />
      <SelectField
        label="外面有沒有水擋住"
        value={boundary.type}
        options={[
          { value: "free", label: "沒有" },
          { value: "fixed", label: "有，水位固定" },
        ]}
        assumed={assumed("boundary")}
        onChange={(type) =>
          set(
            "boundary",
            type === "free" ? { type } : { type, level_m: round(node.invert_m + 0.5) },
          )
        }
      />
      {boundary.type === "fixed" && (
        <NumberField
          {...bind("boundary/level_m", boundary.level_m)}
          label="外面的水位"
          term="elevation"
          unit="公尺"
        />
      )}
    </div>,
  ];
}

function shapeFields(shape: Circle | Rectangle, { set, bind }: Tools): ReactNode {
  return (
    <>
      {shape.type === "circle" ? (
        <NumberField
          {...bind("shape/diameter_m", shape.diameter_m)}
          label="粗細"
          term="diameter"
          unit="公分"
          scale={100}
          min={0}
          exclusiveMin
        />
      ) : (
        <>
          <NumberField
            {...bind("shape/width_m", shape.width_m)}
            label="裡面的寬度"
            unit="公分"
            scale={100}
            min={0}
            exclusiveMin
          />
          <NumberField
            {...bind("shape/height_m", shape.height_m)}
            label="裡面的高度"
            unit="公分"
            scale={100}
            min={0}
            exclusiveMin
          />
        </>
      )}
      <SelectField
        label="形狀"
        value={shape.type}
        options={[
          { value: "circle", label: "圓管" },
          { value: "rectangle", label: "方形溝" },
        ]}
        onChange={(type) => {
          const size = shape.type === "circle" ? shape.diameter_m : shape.height_m;
          set(
            "shape",
            type === "circle"
              ? { type, diameter_m: size }
              : { type, width_m: size, height_m: size },
          );
        }}
      />
    </>
  );
}

function ends(model: UrbanModel, link: Conduit | Orifice) {
  const find = (id: string): UrbanNode | undefined =>
    nodesOf(model).find(({ node }) => node.id === id)?.node;
  return [find(link.from_id), find(link.to_id)] as const;
}

function conduit(pipe: Conduit, tools: Tools): Section {
  const { project, set, bind, assumed, errorOf, onConvert } = tools;
  const [from, to] = ends(project.model, pipe);
  const drop =
    from && to
      ? round(from.invert_m + pipe.from_offset_m - to.invert_m - pipe.to_offset_m)
      : null;
  const per100 = drop === null ? null : round((drop / pipe.length_m) * 100);
  const fromPond = project.model.ponds.some((node) => node.id === pipe.from_id);
  return [
    <>
      把「{from?.name ?? "？"}」的水送到「{to?.name ?? "？"}」。
      {per100 !== null &&
        (per100 > 0
          ? `每 100 公尺往下降 ${per100} 公尺。`
          : per100 === 0
            ? "兩端一樣高，水會流得很慢。請把下游的底部放低。"
            : "下游反而比較高，水不容易流走。請把下游的底部放低，或把方向反過來。")}
    </>,
    <>
      <div className={styles.grid}>
        {shapeFields(pipe.shape, tools)}
        <NumberField
          {...bind("length_m", pipe.length_m)}
          label="長度"
          unit="公尺"
          min={0}
          exclusiveMin
          help="圖上的距離只是示意，以這裡的數字計算"
        />
        <SelectField
          label="水管裡面"
          term="roughness"
          value={String(pipe.roughness_n)}
          options={roughnessOptions(pipe.roughness_n)}
          assumed={assumed("roughness_n")}
          onChange={(value) => set("roughness_n", Number(value))}
        />
      </div>
      <Advanced open={!!errorOf("from_offset_m") || !!errorOf("to_offset_m")}>
        <NumberField
          {...bind("roughness_n", pipe.roughness_n)}
          label="水流受阻的程度"
          term="roughness"
          min={0}
          exclusiveMin
          max={1}
        />
        <NumberField
          {...bind("from_offset_m", pipe.from_offset_m)}
          label="上游端比底部高"
          unit="公尺"
          min={0}
        />
        <NumberField
          {...bind("to_offset_m", pipe.to_offset_m)}
          label="下游端比底部高"
          unit="公尺"
          min={0}
        />
      </Advanced>
      <div className={styles.row} style={{ marginTop: "var(--space-4)" }}>
        <Reverse {...tools} link={pipe} />
        {fromPond && (
          <Button size="small" onClick={onConvert}>
            改成放流孔
          </Button>
        )}
      </div>
    </>,
  ];
}

function roughnessOptions(current: number) {
  const options = optionsOf("pipe_roughness").map((option) => ({
    value: String(option.values.roughness_n),
    label: `${option.label}：${option.description}`,
  }));
  if (!options.some((option) => option.value === String(current)))
    options.unshift({ value: String(current), label: `自訂（n = ${current}）` });
  return options;
}

function Reverse({ link, project, selection, onEdit }: Tools & { link: Conduit }) {
  if (project.model.outfalls.some((node) => node.id === link.to_id)) return null;
  return (
    <Button
      size="small"
      onClick={() => onEdit(reverseLink(project, selection))}
    >
      把方向反過來
    </Button>
  );
}

function orifice(hole: Orifice, tools: Tools): Section {
  const { project, bind, onConvert, errorOf } = tools;
  const [from, to] = ends(project.model, hole);
  return [
    `開在「${from?.name ?? "？"}」池壁上的洞，把水慢慢放到「${to?.name ?? "？"}」。洞越小，流出去的水越慢，池子就要越大。`,
    <>
      <div className={styles.grid}>
        {shapeFields(hole.shape, tools)}
        <NumberField {...bind("offset_m", hole.offset_m)} label="比池底高" unit="公尺" min={0} />
      </div>
      <Advanced open={!!errorOf("discharge_coefficient")}>
        <NumberField
          {...bind("discharge_coefficient", hole.discharge_coefficient)}
          label="放流係數"
          min={0}
          exclusiveMin
          max={1}
          help="水流過洞口時損失的程度，一般用 0.65"
        />
      </Advanced>
      <div className={styles.row} style={{ marginTop: "var(--space-4)" }}>
        <Button size="small" onClick={onConvert}>
          改成水管
        </Button>
      </div>
    </>,
  ];
}
