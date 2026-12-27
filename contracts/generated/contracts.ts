// 自動產生，請勿手改。修改 contracts/*.py 後執行：uv run python -m contracts.generate

export const SCHEMA_VERSION = 1;

/** 使用者選了「我不知道」而套用的建議值，結果頁要列出來。 */
export interface Assumption {
  /** 欄位位置，JSON Pointer，例如 /model/conduits/0/length_m。 */
  path: string;
  /** 白話說明，例如「水管長度假設為 100 公尺」。 */
  label: string;
}

/** 集水區：雨落在上面，流到 `outlet_id` 指定的人孔、滯洪池或出口。 */
export interface Catchment {
  id: string;
  name: string;
  /** 畫布座標，只影響畫面，不影響計算。 */
  x: number;
  y: number;
  outlet_id: string;
  area_ha: number;
  impervious_pct: number;
  /** 地表坡度，百分比。 */
  slope_pct: number;
  /** 漫地流寬度（SWMM 的 Width）。問答沒有問，由建模程式估算。 */
  width_m: number;
  infiltration: SoilPreset;
}

export interface CatchmentResult {
  id: string;
  runoff_cms: Array<number>;
  rainfall_mm: number;
  infiltration_mm: number;
  runoff_mm: number;
}

export interface Circle {
  type: "circle";
  diameter_m: number;
}

/** 水管，從 `from_id` 流向 `to_id`。 */
export interface Conduit {
  id: string;
  name: string;
  from_id: string;
  to_id: string;
  length_m: number;
  roughness_n: number;
  shape: Circle | Rectangle;
  /** 管底比上游節點底部高多少。 */
  from_offset_m: number;
  to_offset_m: number;
}

export interface ConduitResult {
  id: string;
  /** 正值代表從 from_id 流向 to_id。 */
  flow_cms: Array<number>;
  velocity_ms: Array<number>;
  /** 管內水深除以管高，0 到 1。 */
  fullness: Array<number>;
  /** 流量絕對值的最大值。 */
  max_flow_cms: number;
  max_flow_time_s: number;
  /** 第一次滿管的時間，沒有滿管就是 null。 */
  full_start_s: number | null;
  full_duration_s: number;
}

/** 下游是跌水。 */
export interface CriticalDepth {
  type: "critical_depth";
}

/** 河道斷面。 */
export interface CrossSection {
  id: string;
  name: string;
  /** 沿河道中心線到河段最下游的距離，越上游越大。 */
  station_m: number;
  /** 由左到右，x_m 不可遞減；相同的 x_m 代表垂直牆面。 */
  points: Array<SectionPoint>;
  /** 左岸頂的位置，必須等於某一點的 x_m。 */
  left_bank_x_m: number;
  right_bank_x_m: number;
  roughness: Roughness;
  /** 左岸外到下一個下游斷面的距離。null 代表和河道中心線相同。 */
  left_length_m: number | null;
  right_length_m: number | null;
  /** 斷面束縮的能量損失係數。 */
  contraction: number;
  expansion: number;
}

export interface EngineInfo {
  /** 固定代碼：swmm、river-steady、hec-ras。 */
  id: string;
  name: string;
  version: string;
  model_type: "river" | "urban";
  /** 這台電腦能不能用，例如有沒有安裝 HEC-RAS。 */
  available: boolean;
  /** 不能用的白話原因。 */
  unavailable_reason: string | null;
}

/** 出口外面有固定水位。 */
export interface FixedStage {
  type: "fixed";
  level_m: number;
}

/** 一個固定流量的情境。 */
export interface FlowProfile {
  id: string;
  name: string;
  discharge_cms: number;
  downstream: NormalDepth | KnownStage | CriticalDepth;
  estimate: RationalEstimate | null;
}

/** 出口外面沒有水擋著。 */
export interface FreeOutfall {
  type: "free";
}

export interface Issue {
  /** error 代表不能計算或結果不可用。 */
  severity: "error" | "warning";
  /** 給程式判斷用的固定代碼，格式為「來源.名稱」，例如 model.no_outfall。 */
  code: string;
  /** 白話說明哪裡不對。 */
  message: string;
  /** 白話說明怎麼改。 */
  fix: string | null;
  target: Target | null;
}

/** 人孔。水位超過 invert_m + depth_m 就會冒出地面。 */
export interface Junction {
  id: string;
  name: string;
  x: number;
  y: number;
  /** 人孔底部高程。 */
  invert_m: number;
  /** 從底部到地面的深度。 */
  depth_m: number;
}

/** 下游水位已知，例如有水庫或潮位。 */
export interface KnownStage {
  type: "known_stage";
  level_m: number;
}

/** 人孔、滯洪池或出口。 */
export interface NodeResult {
  id: string;
  /** 水深，從節點底部量起。 */
  depth_m: Array<number>;
  /** 冒出地面（滯洪池則是溢出池頂）的流量。 */
  flooding_cms: Array<number>;
  max_depth_m: number;
  max_depth_time_s: number;
  flood_volume_m3: number;
  /** 第一次冒水的時間，沒有冒水就是 null。 */
  flood_start_s: number | null;
}

/** 下游沒有東西擋水，以能量坡降推算正常水深。 */
export interface NormalDepth {
  type: "normal_depth";
  slope: number;
}

/** 滯洪池的放流孔，開在池壁上，從 `from_id` 流向 `to_id`。 */
export interface Orifice {
  id: string;
  name: string;
  /** 必須是滯洪池。 */
  from_id: string;
  /** 人孔、出口或另一座滯洪池。 */
  to_id: string;
  shape: Circle | Rectangle;
  /** 孔的底部比池底高多少。 */
  offset_m: number;
  discharge_coefficient: number;
}

/** 滯洪池的放流孔。 */
export interface OrificeResult {
  id: string;
  /** 正值代表從 from_id 流向 to_id。 */
  flow_cms: Array<number>;
  /** 流量絕對值的最大值。 */
  max_flow_cms: number;
  max_flow_time_s: number;
}

export interface Outfall {
  id: string;
  name: string;
  x: number;
  y: number;
  invert_m: number;
  boundary: FreeOutfall | FixedStage;
}

/** 滯洪池：垂直池壁，先把水存起來再慢慢放掉。水深超過 depth_m 就會溢出。 */
export interface Pond {
  id: string;
  name: string;
  x: number;
  y: number;
  /** 池底高程。 */
  invert_m: number;
  /** 從池底到池頂的深度。 */
  depth_m: number;
  /** 池底面積，乘上 depth_m 就是容量。 */
  area_m2: number;
}

export interface ProfileResult {
  profile_id: string;
  /** 順序與 Reach.sections 相同，由上游到下游。 */
  sections: Array<SectionResult>;
}

export interface Project {
  schema_version: number;
  name: string;
  model: UrbanModel | RiverModel | SwmmModel;
  assumptions: Array<Assumption>;
}

/** 每隔 interval_min 一筆，每筆是該時段內的累積雨量。 */
export interface RainSeries {
  type: "series";
  label: string;
  interval_min: number;
  depths_mm: Array<number>;
}

/** 用合理化公式估算流量時的輸入，只供畫面顯示來源。計算一律採用 discharge_cms。 */
export interface RationalEstimate {
  runoff_coefficient: number;
  intensity_mm_per_h: number;
  area_ha: number;
}

/** 河段。斷面由上游排到下游，station_m 嚴格遞減。 */
export interface Reach {
  id: string;
  name: string;
  sections: Array<CrossSection>;
}

/** 加蓋的矩形管溝。 */
export interface Rectangle {
  type: "rectangle";
  width_m: number;
  height_m: number;
}

export interface RiverModel {
  type: "river";
  /** 第一版的引擎只接受一條河段。 */
  reaches: Array<Reach>;
  flow: SteadyFlow;
}

export interface RiverSteadyResult {
  type: "river_steady";
  profiles: Array<ProfileResult>;
}

/** 曼寧係數 n，以左右岸點分成三段。 */
export interface Roughness {
  left: number;
  channel: number;
  right: number;
}

/** 一次計算的完整回覆。失敗時 data 是 null，issues 至少有一個 error。 */
export interface RunResult {
  status: "failed" | "ok";
  engine_id: string;
  engine_version: string;
  elapsed_s: number;
  issues: Array<Issue>;
  data: UrbanResult | RiverSteadyResult | null;
}

export interface SectionPoint {
  /** 面向下游時，從左邊量起的水平距離。 */
  x_m: number;
  /** 地面高程。 */
  z_m: number;
}

export interface SectionResult {
  section_id: string;
  discharge_cms: number;
  water_level_m: number;
  energy_level_m: number;
  /** 臨界水位，引擎沒有提供時為 null。 */
  critical_level_m: number | null;
  /** 水面到斷面最低點。 */
  max_depth_m: number;
  /** 河道（左右岸點之間）的平均流速。 */
  velocity_ms: number;
  flow_area_m2: number;
  top_width_m: number;
  /** 河道的福祿數。 */
  froude: number;
  /** 水位減左岸高程，正值代表淹過左岸。 */
  above_left_bank_m: number;
  above_right_bank_m: number;
}

/** 用土壤種類決定入滲參數，數值由計算引擎對照 SWMM 手冊決定。 */
export interface SoilPreset {
  type: "preset";
  soil: "clay" | "loam" | "sand";
}

/** 固定流量。 */
export interface SteadyFlow {
  type: "steady";
  profiles: Array<FlowProfile>;
}

/**
 * 進階模式：完整保存的 SWMM .inp，所有段落照原樣保留。
 *
 * 數值照原檔的單位，不換算。
 */
export interface SwmmModel {
  type: "swmm";
  sections: Array<SwmmSection>;
  /** 原檔的文字編碼，寫回時沿用。 */
  encoding: string;
}

/** .inp 的一行。只有註解的行 values 是空的。 */
export interface SwmmRow {
  /** SWMM 讀到的欄位，引號已拿掉。[TITLE] 每行只有一個值，就是整行文字。 */
  values: Array<string>;
  /** 分號後面的文字，不含分號本身。 */
  comment: string | null;
}

export interface SwmmSection {
  /** 段落名稱，不含方括號，例如 JUNCTIONS。 */
  name: string;
  rows: Array<SwmmRow>;
}

/** 問題所在的物件。 */
export interface Target {
  kind: "catchment" | "conduit" | "flow_profile" | "junction" | "orifice" | "outfall" | "pond" | "rain" | "reach" | "section" | "simulation";
  /** rain 與 simulation 沒有 id。 */
  id: string | null;
  /** 欄位名稱，例如 length_m。 */
  field: string | null;
}

/** 總雨量平均分配在整段時間。 */
export interface UniformRain {
  type: "uniform";
  /** 畫面上的名稱，例如「大雨」。 */
  label: string;
  duration_min: number;
  total_mm: number;
}

export interface UrbanModel {
  type: "urban";
  catchments: Array<Catchment>;
  junctions: Array<Junction>;
  outfalls: Array<Outfall>;
  conduits: Array<Conduit>;
  ponds: Array<Pond>;
  orifices: Array<Orifice>;
  rain: UniformRain | RainSeries;
  simulation: UrbanSimulation;
}

export interface UrbanResult {
  type: "urban";
  /** 從開始下雨算起。 */
  times_s: Array<number>;
  rainfall_mm_per_h: Array<number>;
  catchments: Array<CatchmentResult>;
  nodes: Array<NodeResult>;
  conduits: Array<ConduitResult>;
  orifices: Array<OrificeResult>;
  /** 地表逕流的水量平衡誤差。 */
  runoff_error_pct: number;
  /** 管網水流的水量平衡誤差。 */
  routing_error_pct: number;
}

export interface UrbanSimulation {
  /** 從開始下雨算起，模擬到第幾分鐘。 */
  duration_min: number;
  report_step_s: number;
}
