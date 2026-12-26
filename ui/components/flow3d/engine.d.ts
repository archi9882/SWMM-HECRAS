// engine.js 的型別。場景物件的欄位見 engine.js 裡的 net() 與 chan()。

export type Rgb = [number, number, number];

/** 排水管網：一排人孔與水管，每段水管一個流速。 */
export interface NetScene {
  kind: "net";
  /** 各段管徑（公尺）。 */
  dia: number[];
  /** 各人孔的管底高度，比 dia 多一個（出口）。 */
  inv: number[];
  /** 人孔深度（公尺）。 */
  dep: number;
  /** 各人孔水深，比 dia 多一個。 */
  d: number[];
  /** 各段流速（公尺/秒）。 */
  v: number[];
  vmax: number;
  /** 冒水量（每秒立方公尺）、累積冒水量與冒水的人孔。 */
  flood?: number;
  vol?: number;
  fi?: number;
  /** 水泥地的比例 0–1。 */
  paved?: number;
  /** 雨的強度 0–1。 */
  rain?: number;
  out?: boolean;
  pond?: boolean;
  lands?: boolean;
  /** 1：標流速，2：標名稱。 */
  labels?: 0 | 1 | 2;
  sel?: string | null;
  /** 顏色代表充滿程度，而不是流速。 */
  vari?: "fill";
  probe?: boolean;
  np?: number;
  blds?: number;
  soil?: Rgb;
  rk?: number;
}

/** 河道或滯洪池：一個梯形斷面沿長度延伸。 */
export interface ChannelScene {
  kind: "river" | "pond";
  bed: number;
  top: number;
  h: number;
  /** 水深（公尺）。 */
  y: number;
  /** 曼寧式的 √S/n。 */
  vk?: number;
  vmax?: number;
  rain?: number;
  /** 改善前的斷面，畫成虛線。 */
  old?: { bed: number; top: number; h: number } | null;
  np?: number;
}

export type Scene = NetScene | ChannelScene;

export interface Flow3DOptions {
  /** 可以拖曳轉動。 */
  orbit?: boolean | 1;
  /** 左下角畫長寬高的方向。 */
  triad?: boolean | 1;
  yaw?: number;
  pitch?: number;
  zoom?: number;
  /** 上下左右留給其他東西的空間（像素）。 */
  pt?: number;
  pb?: number;
  pl?: number;
}

export class Flow3D {
  constructor(el: HTMLCanvasElement, options: Flow3DOptions);
  el: HTMLCanvasElement;
  yaw: number;
  pitch: number;
  zoom: number;
  /** 拖曳轉動過，放開時不要當成點選。 */
  dragged?: boolean;
  draw(scene: Scene, dt: number, moving: boolean): void;
  /** 畫面座標上最近的物件，例如 "m0"、"p1"、"l2"、"o"。 */
  pick(x: number, y: number): string | null;
}

export interface LoopItem {
  v: Flow3D;
  s(): Scene;
}

/** 每一格畫一次所有看得見的視窗。回傳停止的函式。 */
export function runLoop(items: () => LoopItem[], tick?: (dt: number, moving: boolean) => void): () => void;
export function cmap(u: number, k?: number): Rgb;
export function rgb(color: Rgb, alpha?: number): string;
export const VIR: Rgb[];
