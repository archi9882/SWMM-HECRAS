// 首頁四張情境卡片的立體圖。排水的那張用一次真正的 SWMM 結果（設計討論串算好的，
// 社區排水、三段 40 公分水管），其他三張依時間漲落的示意。

import type { Flow3DOptions, Scene } from "../components";
import demo from "./drainage-demo.json";

/** 雨型：前 40% 漸強，之後漸弱，最大是 1。 */
const RAIN = (() => {
  const n = 36;
  const peak = 0.4;
  const w = Array.from({ length: n }, (_, i) =>
    i + 0.5 < n * peak ? (i + 0.5) / (n * peak) : (n - i - 0.5) / (n * (1 - peak)),
  );
  const top = Math.max(...w);
  return w.map((x) => x / top);
})();

const lerp = (values: number[], t: number) => {
  const i = Math.min(values.length - 2, Math.floor(t));
  return values[i] + (values[i + 1] - values[i]) * (t - i);
};

/** 第 t 筆（每 5 分鐘一筆）的排水結果，中間線性內插。 */
function drainageAt(t: number): Scene {
  let vol = 0;
  for (let k = 1; k <= Math.floor(t); k++) vol += ((demo.f[k] + demo.f[k - 1]) / 2) * 300;
  return {
    kind: "net",
    dia: [0.4, 0.4, 0.4],
    inv: [1.5, 1, 0.5, 0],
    dep: 2,
    d: demo.d.map((series) => lerp(series, t)),
    v: demo.v.map((series) => lerp(series, t)),
    vmax: 2.4,
    flood: lerp(demo.f, t),
    vol,
    fi: 1,
    paved: 0.7,
    rain: t < 36 ? RAIN[Math.min(35, Math.floor(t))] : 0,
  };
}

const swing = (clock: number, speed: number) => 0.5 - 0.5 * Math.cos(clock * speed);
const RIVER_VK = Math.sqrt(0.002) / 0.03;

export interface HomeScene {
  scene(clock: number): Scene;
  options: Flow3DOptions;
  legend: { title: string; high: string };
  label: string;
}

export const HOME_SCENES: Record<string, HomeScene> = {
  drainage: {
    scene: (clock) => drainageAt((clock * 2.6) % 36),
    options: { yaw: -0.42, pitch: 0.4, zoom: 1.12 },
    legend: { title: "流速（公尺/秒）", high: "2.4" },
    label: "人孔和水管的流速，顏色是 SWMM 算出的結果",
  },
  pond: {
    scene: (clock) => ({ kind: "pond", bed: 8, top: 14, h: 2, y: 2 * (0.15 + 0.8 * swing(clock, 0.35)), rain: 0.8 }),
    options: { yaw: -0.55, pitch: 0.62, zoom: 1.05 },
    legend: { title: "水深（池深的比例）", high: "100%" },
    label: "滯洪池裝水的樣子，顏色代表水深",
  },
  "river-level": {
    scene: (clock) => ({
      kind: "river",
      bed: 10,
      top: 16,
      h: 3,
      y: 1.6 + 1.2 * swing(clock, 0.3),
      vk: RIVER_VK,
      vmax: 3,
      rain: 0.8,
    }),
    options: { yaw: -0.6, pitch: 0.55, zoom: 1.05 },
    legend: { title: "流速（公尺/秒）", high: "3" },
    label: "河道的水流，顏色代表流速",
  },
  channel: {
    scene: () => ({
      kind: "river",
      bed: 14,
      top: 20,
      h: 3,
      y: 2.1,
      vk: RIVER_VK,
      vmax: 3,
      rain: 0.6,
      old: { bed: 10, top: 16, h: 3 },
    }),
    options: { yaw: -0.6, pitch: 0.55, zoom: 1.05 },
    legend: { title: "流速（公尺/秒）", high: "3" },
    label: "改善前後的河道，虛線是原本的河岸",
  },
};
