// SWMM .inp 每個段落的欄位：中文名稱、英文原名、單位、說明，以及欄位引用哪一種元件。
// 依據：EPA SWMM 5.2 使用手冊（EPA/600/R-22/030，2022 年 2 月修訂）附錄 D。
// 說明是精簡的中文改寫，不是逐字翻譯。

import type { SwmmModel } from "../../contracts/generated/contracts";

/** 會被別的欄位用名稱引用的元件。 */
export type Kind =
  | "node"
  | "link"
  | "subcatch"
  | "gage"
  | "curve"
  | "series"
  | "pattern"
  | "pollutant"
  | "landuse"
  | "aquifer"
  | "snowpack"
  | "transect"
  | "street"
  | "inlet"
  | "lid"
  | "hydrograph";

/** 單位：[英制, 公制]。流量照 FLOW_UNITS。 */
type Unit = readonly [string, string] | "flow";

export interface Field {
  en: string;
  zh: string;
  tip: string;
  unit?: Unit;
  ref?: Kind | readonly Kind[];
}

const L = ["ft", "m"] as const;
const AREA = ["ft²", "m²"] as const;
const LAND = ["ac", "ha"] as const;
const DEPTH = ["in", "mm"] as const;
const RATE = ["in/hr", "mm/hr"] as const;
const DAILY = ["in/day", "mm/day"] as const;
const TEMP = ["°F", "°C"] as const;
const SPEED = ["ft/s", "m/s"] as const;

const f = (en: string, zh: string, tip: string, more: Omit<Field, "en" | "zh" | "tip"> = {}): Field => ({
  en,
  zh,
  tip,
  ...more,
});

/** 名稱欄：定義一個元件。 */
const name = (zh: string) => f("Name", "名稱", `這個${zh}的名稱，其他段落用它來引用。`);
/** 第一欄是已經存在的元件。 */
const of = (en: string, zh: string, ref: Kind | readonly Kind[]) => f(en, zh, `${zh}的名稱。`, { ref });

export interface SectionSpec {
  /** text：整段當文字編輯；options：一行一個設定。 */
  kind?: "text" | "options";
  /** 第一欄定義的元件。 */
  defines?: Kind;
  /** 第一欄屬於哪一種元件；那個元件刪掉時，這些行一起刪。 */
  belongsTo?: Kind;
  fields: Field[];
  /** 依第 at 欄的關鍵字決定後面的欄位。 */
  variants?: { at: number; by: Record<string, Field[]>; other?: Field[] };
  /** 前面的欄位之後，這幾欄一直重複。 */
  repeat?: Field[];
  /** 不能用一欄決定的欄位，例如入滲要看計算方法。 */
  layout?: (values: string[], model: SwmmModel) => { fields: Field[]; repeat?: Field[] };
}

// ---- 共用欄位 ----

const elev = f("Elev", "底部高程", "節點底部（管底）的高程。", { unit: L });
const ymax = f("Ymax", "最大水深", "從底部到地面的深度。0 代表用相連管線的最高管頂。", { unit: L });
const y0 = f("Y0", "初始水深", "模擬開始時的水深，預設 0。", { unit: L });
const ysur = f("Ysur", "超載水頭", "水可以高出地面多少才溢出（壓力流），預設 0。", { unit: L });
const apond = f("Apond", "積水面積", "溢出後在地面積水的面積；要開啟 ALLOW_PONDING 才有作用。", { unit: AREA });
const gated = f("Gated", "防逆閘門", "YES 代表有閘門防止水倒流，預設 NO。");
const node1 = f("Node1", "上游節點", "水從這個節點流進來。", { ref: "node" });
const node2 = f("Node2", "下游節點", "水流到這個節點。", { ref: "node" });
const curveRef = (zh: string, tip: string) => f("Curve", zh, tip, { ref: "curve" });
const seriesRef = (tip: string) => f("Tseries", "時間序列", tip, { ref: "series" });
const patternRef = (tip: string) => f("Pattern", "時間型態", tip, { ref: "pattern" });
const months = (prefix: string, zh: string, tip: string, unit?: Unit) =>
  Array.from({ length: 12 }, (_, i) => f(`${prefix}${i + 1}`, `${i + 1} 月${zh}`, tip, { unit }));
const offset = f("Offset", "偏移高度", "開口底部高出上游節點底部多少；依 LINK_OFFSETS 是深度或高程。", { unit: L });

// ---- 選項 ----

const OPTION_NAMES: Record<string, [string, string]> = {
  FLOW_UNITS: ["流量單位", "CFS、GPM、MGD 用英制；CMS、LPS、MLD 用公制。其他數值都跟著這個單位系統。"],
  INFILTRATION: ["入滲公式", "HORTON、MODIFIED_HORTON、GREEN_AMPT、MODIFIED_GREEN_AMPT 或 CURVE_NUMBER，預設 HORTON。"],
  FLOW_ROUTING: ["演算方法", "STEADY 穩定流、KINWAVE 運動波、DYNWAVE 動力波，預設 DYNWAVE。"],
  LINK_OFFSETS: ["管線偏移的表示法", "DEPTH 是高出節點底部的深度，ELEVATION 是絕對高程，預設 DEPTH。"],
  FORCE_MAIN_EQUATION: ["壓力管摩擦公式", "H-W（海森－威廉）或 D-W（達西－韋斯巴赫），預設 H-W。"],
  IGNORE_RAINFALL: ["忽略降雨", "YES 時不算降雨和逕流，只算直接給的入流。"],
  IGNORE_SNOWMELT: ["忽略融雪", "YES 時不算融雪。"],
  IGNORE_GROUNDWATER: ["忽略地下水", "YES 時不算地下水。"],
  IGNORE_RDII: ["忽略降雨引起的入滲入流", "YES 時不算 RDII。"],
  IGNORE_ROUTING: ["忽略管網演算", "YES 時只算逕流。"],
  IGNORE_QUALITY: ["忽略水質", "YES 時不算汙染物。"],
  ALLOW_PONDING: ["允許地面積水", "YES 時溢出的水可以積在節點上，之後再流回管網，預設 NO。"],
  SKIP_STEADY_STATE: ["略過穩定時段", "YES 時入流出流幾乎不變的時段不重算，預設 NO。"],
  SYS_FLOW_TOL: ["系統流量容許差", "略過穩定時段用：總入流與總出流的容許差（%），預設 5。"],
  LAT_FLOW_TOL: ["側入流容許差", "略過穩定時段用：側入流前後的容許差（%），預設 5。"],
  START_DATE: ["開始日期", "月/日/年，預設 1/1/2004。"],
  START_TIME: ["開始時間", "時:分，預設 0:00。"],
  END_DATE: ["結束日期", "月/日/年，預設同開始日期。"],
  END_TIME: ["結束時間", "時:分，預設 24:00。"],
  REPORT_START_DATE: ["報表開始日期", "預設同開始日期。"],
  REPORT_START_TIME: ["報表開始時間", "預設同開始時間。"],
  SWEEP_START: ["掃街開始日", "月/日，預設 1/1。"],
  SWEEP_END: ["掃街結束日", "月/日，預設 12/31。"],
  DRY_DAYS: ["先前無雨天數", "模擬開始前已經幾天沒下雨，預設 0。"],
  REPORT_STEP: ["報表時距", "時:分:秒，預設 0:15:00。"],
  WET_STEP: ["雨天逕流時距", "下雨或地面還有積水時的逕流計算時距，預設 0:05:00。"],
  DRY_STEP: ["晴天逕流時距", "沒雨時的逕流計算時距，預設 1:00:00。"],
  ROUTING_STEP: ["演算時距", "管網演算的時距（秒），預設 20。"],
  LENGTHENING_STEP: ["管長加長時距", "動力波演算時把短管加長以求穩定（秒），0 代表不加長。"],
  VARIABLE_STEP: ["變動時距安全係數", "動力波演算的變動時距係數，0 代表不用變動時距。"],
  MINIMUM_STEP: ["最小時距", "變動時距的下限（秒），預設 0.5。"],
  INERTIAL_DAMPING: ["慣性項阻尼", "NONE、PARTIAL、FULL，預設 PARTIAL。"],
  NORMAL_FLOW_LIMITED: ["正常流量限制條件", "SLOPE、FROUDE 或 BOTH，預設 BOTH。"],
  SURCHARGE_METHOD: ["超載處理方法", "EXTRAN 或 SLOT（普瑞斯曼槽），預設 EXTRAN。"],
  MIN_SURFAREA: ["最小節點面積", "動力波演算時節點的最小水面面積，0 代表用直徑 4 ft 人孔的面積。"],
  MIN_SLOPE: ["最小管線坡度", "管線坡度的下限（%），0 代表不限制。"],
  MAX_TRIALS: ["最大疊代次數", "每個時距節點水頭的最大疊代次數，預設 8。"],
  HEAD_TOLERANCE: ["水頭收斂容許差", "預設 0.005 ft（0.0015 m）。"],
  THREADS: ["平行運算執行緒", "動力波演算用幾個執行緒，預設 1。"],
};

const optionField = (key: string): Field[] => {
  const [zh, tip] = OPTION_NAMES[key.toUpperCase()] ?? ["設定值", ""];
  return [f("Option", "選項", "選項名稱。"), f("Value", zh, tip)];
};

// ---- 斷面 ----

const GEOMETRY: Record<string, string[]> = {
  CIRCULAR: ["直徑"],
  FORCE_MAIN: ["直徑", "粗糙度"],
  FILLED_CIRCULAR: ["直徑", "淤積深度"],
  RECT_CLOSED: ["全高", "頂寬"],
  RECT_OPEN: ["全高", "頂寬"],
  TRAPEZOIDAL: ["全高", "底寬", "左側坡度", "右側坡度"],
  TRIANGULAR: ["全高", "頂寬"],
  HORIZ_ELLIPSE: ["全高", "最大寬度", "尺寸代碼"],
  VERT_ELLIPSE: ["全高", "最大寬度", "尺寸代碼"],
  ARCH: ["全高", "最大寬度", "尺寸代碼"],
  PARABOLIC: ["全高", "頂寬"],
  POWER: ["全高", "頂寬", "指數"],
  RECT_TRIANGULAR: ["全高", "頂寬", "三角形高度"],
  RECT_ROUND: ["全高", "頂寬", "底部半徑"],
  MODBASKETHANDLE: ["全高", "底寬", "頂部半徑"],
};
const barrels = f("Barrels", "管數", "並排、相同的管數，預設 1。");
const culvert = f("Culvert", "涵洞進口代碼", "手冊表 A.10 的進口形式代碼；不是涵洞就留空。");
const geometry = (shape: string): Field[] => {
  const names = GEOMETRY[shape] ?? ["全高"];
  return [
    ...[0, 1, 2, 3].map((i) =>
      f(`Geom${i + 1}`, names[i] ?? `參數 ${i + 1}`, names[i] ? `${shape} 斷面的${names[i]}。` : "這個形狀用不到，填 0。", {
        unit: names[i] === "全高" || names[i] === "直徑" || names[i]?.includes("寬") || names[i]?.includes("深") ? L : undefined,
      }),
    ),
    barrels,
    culvert,
  ];
};

// ---- 入滲 ----

// SWMM 圖形介面一律寫 5 個參數，這個方法用不到的填 0
const unusedParams = [4, 5].map((i) => f(`p${i}`, "（不使用）", "這個入滲公式用不到，填 0。"));
const INFILTRATION_FIELDS: Record<string, Field[]> = {
  HORTON: [
    f("MaxRate", "最大入滲率", "荷頓曲線的最大入滲率。", { unit: RATE }),
    f("MinRate", "最小入滲率", "荷頓曲線的最小入滲率。", { unit: RATE }),
    f("Decay", "衰減常數", "荷頓曲線的衰減常數（1/hr）。"),
    f("DryTime", "乾燥天數", "飽和土壤完全變乾所需的天數。"),
    f("MaxInfil", "最大入滲量", "可以入滲的最大總量，0 代表不限。", { unit: DEPTH }),
  ],
  GREEN_AMPT: [
    f("Suction", "毛細吸力", "土壤毛細吸力水頭。", { unit: DEPTH }),
    f("Ksat", "飽和水力傳導度", "土壤飽和時的水力傳導度。", { unit: RATE }),
    f("IMD", "初始缺水量", "孔隙率減初始含水量（比例）。"),
    ...unusedParams,
  ],
  CURVE_NUMBER: [
    f("CN", "曲線值", "SCS 曲線值（CN）。"),
    f("Unused", "（不使用）", "這一欄已經不使用。"),
    f("DryTime", "乾燥天數", "飽和土壤完全變乾所需的天數。"),
    ...unusedParams,
  ],
};
INFILTRATION_FIELDS.MODIFIED_HORTON = INFILTRATION_FIELDS.HORTON;
INFILTRATION_FIELDS.MODIFIED_GREEN_AMPT = INFILTRATION_FIELDS.GREEN_AMPT;
const METHODS = Object.keys(INFILTRATION_FIELDS);

// ---- 低衝擊開發設施的各層 ----

const LID_LAYERS: Record<string, Field[]> = {
  SURFACE: [
    f("StorHt", "蓄水高度", "表面最多可以積多深的水才溢流；植草溝是斷面高度。", { unit: DEPTH }),
    f("VegFrac", "植生體積比", "表面蓄水空間被植物佔去的比例。"),
    f("Rough", "曼寧 n", "表面漫地流的曼寧係數；沒有漫地流的設施填 0。"),
    f("Slope", "表面坡度", "屋頂、鋪面或植草溝的坡度（%）。"),
    f("Xslope", "側坡", "植草溝側坡（水平/垂直）；其他設施填 0。"),
  ],
  SOIL: [
    f("Thick", "土層厚度", "土壤層厚度。", { unit: DEPTH }),
    f("Por", "孔隙率", "孔隙體積／總體積。"),
    f("FC", "田間容水量", "完全排水後的土壤含水量。"),
    f("WP", "凋萎點", "完全乾燥時的土壤含水量。"),
    f("Ksat", "飽和水力傳導度", "土壤飽和時的水力傳導度。", { unit: RATE }),
    f("Kcoeff", "傳導度衰減斜率", "log(傳導度) 對缺水量曲線的斜率。"),
    f("Suct", "毛細吸力", "土壤毛細吸力水頭。", { unit: DEPTH }),
  ],
  PAVEMENT: [
    f("Thick", "鋪面厚度", "透水鋪面層厚度。", { unit: DEPTH }),
    f("Vratio", "孔隙比", "孔隙體積／固體體積。孔隙率＝孔隙比／(1＋孔隙比)。"),
    f("FracImp", "不透水比例", "模組化鋪面中不透水材料佔的面積比；連續鋪面填 0。"),
    f("Perm", "透水率", "鋪面或填料的透水率。", { unit: RATE }),
    f("Vclog", "阻塞孔隙體積數", "處理多少倍孔隙體積的逕流後完全阻塞；0 代表不考慮阻塞。"),
    f("Treg", "清理週期", "多少天清理一次恢復透水，0 代表不清理。"),
    f("Freg", "清理恢復比例", "清理後透水率恢復的比例，1 代表完全恢復。"),
  ],
  STORAGE: [
    f("Height", "蓄水層厚度", "蓄水層厚度或雨水桶高度。", { unit: DEPTH }),
    f("Vratio", "孔隙比", "孔隙體積／固體體積。"),
    f("Seepage", "滲漏率", "往下方原土滲漏的速率；有不透水底層填 0。", { unit: RATE }),
    f("Vclog", "阻塞孔隙體積數", "0 代表不考慮阻塞。"),
    f("Covrd", "雨水桶有蓋", "YES（預設）代表雨水桶有蓋。"),
  ],
  DRAIN: [
    f("Coeff", "排水係數 C", "排水流量＝C×(水深−排水管高度)^n。屋頂斷接時是排水溝最大排水率。"),
    f("Expon", "排水指數 n", "排水流量公式的指數。"),
    f("Offset", "排水管高度", "排水管高出蓄水層底部多少。", { unit: DEPTH }),
    f("Delay", "延遲時數", "雨水桶在雨停後幾小時才開啟排水；0 代表一直排。"),
    f("Hopen", "開啟水深", "蓄水層水深到這個值時自動開啟排水，0 代表不使用。", { unit: DEPTH }),
    f("Hclose", "關閉水深", "蓄水層水深降到這個值時自動關閉排水，0 代表不使用。", { unit: DEPTH }),
    f("Qcurve", "排水調整曲線", "依水頭調整排水量的控制曲線；不用就留空。", { ref: "curve" }),
  ],
  DRAINMAT: [
    f("Thick", "排水墊厚度", "綠屋頂排水墊厚度。", { unit: DEPTH }),
    f("Vratio", "孔隙比", "排水墊的孔隙體積比。"),
    f("Rough", "曼寧 n", "排水墊內水平流動的曼寧係數。"),
  ],
};

// ---- 段落 ----

const dividerTail = [ymax, y0, ysur, apond];
const outfallTail = [gated, f("RouteTo", "排入集水區", "出口的水再排到這個集水區；預設不排。", { ref: "subcatch" })];
const storageTail = [
  f("Ysur", "超載水頭", "封閉蓄水池滿水後還能承受的額外水頭，預設 0。", { unit: L }),
  f("Fevap", "蒸發比例", "水面潛在蒸發量實際發生的比例，預設 0。"),
  f("Psi", "毛細吸力", "周圍土壤的毛細吸力，算滲漏用。", { unit: DEPTH }),
  f("Ksat", "飽和水力傳導度", "周圍土壤的飽和水力傳導度；0 代表不滲漏。", { unit: RATE }),
  f("IMD", "初始缺水量", "周圍土壤的初始缺水量（比例）。"),
];
const storageShape = (l: string, w: string, z: string) => [
  f("L", l, `蓄水池的${l}。`, { unit: L }),
  f("W", w, `蓄水池的${w}。`, { unit: L }),
  f("Z", z, `蓄水池的${z}。`),
  ...storageTail,
];
const inflowTail = [
  f("Type", "入流型式", "流量填 FLOW；汙染物填 CONCEN（濃度，預設）或 MASS（質量流率）。"),
  f("Mfactor", "單位換算係數", "把質量流率換成專案單位的係數，預設 1.0；流量固定 1.0。"),
  f("Sfactor", "放大倍數", "時間序列數值乘上這個倍數，預設 1.0。"),
  f("Base", "基線值", "加在時間序列上的固定值，預設 0。"),
  patternRef("調整基線值的時間型態。"),
];
const outletTail = (head: boolean) => [
  f("C1", "係數", `出流量＝C1×${head ? "水頭差" : "水深"}^C2 的係數。`),
  f("C2", "指數", "出流量公式的指數。"),
  gated,
];
const xy = [f("Xcoord", "X 座標", "地圖上的水平座標。"), f("Ycoord", "Y 座標", "地圖上的垂直座標。")];
export const SECTIONS: Record<string, SectionSpec> = {
  TITLE: { kind: "text", fields: [] },
  OPTIONS: { kind: "options", fields: [], layout: (v) => ({ fields: optionField(v[0] ?? "") }) },
  REPORT: {
    fields: [f("Keyword", "項目", "報表要列出的內容。")],
    layout: (v) => {
      const head = [f("Keyword", "項目", "報表要列出的內容。")];
      const lists: Record<string, [Kind, string]> = {
        SUBCATCHMENTS: ["subcatch", "集水區"],
        NODES: ["node", "節點"],
        LINKS: ["link", "管線"],
      };
      const key = (v[0] ?? "").toUpperCase();
      if (lists[key]) {
        const [ref, zh] = lists[key];
        return { fields: head, repeat: [f("Names", `${zh}名稱`, `要列出結果的${zh}：ALL、NONE，或一個個列出名稱。`, { ref })] };
      }
      if (key === "LID")
        return {
          fields: [
            ...head,
            f("Name", "設施名稱", "低衝擊開發設施名稱。", { ref: "lid" }),
            f("Subcat", "集水區", "設施所在的集水區。", { ref: "subcatch" }),
            f("Fname", "報表檔名", "詳細結果要寫到的檔案。"),
          ],
        };
      return {
        fields: [
          ...head,
          f("Value", "設定值", "YES 或 NO。DISABLED 關閉報表；INPUT 列出輸入；CONTINUITY 連續性檢查；FLOWSTATS 流量統計；CONTROLS 控制動作。"),
        ],
      };
    },
  },
  FILES: {
    fields: [
      f("Action", "動作", "USE 讀取或 SAVE 儲存。"),
      f("Type", "檔案種類", "RAINFALL、RUNOFF、HOTSTART、RDII、INFLOWS 或 OUTFLOWS。"),
      f("Fname", "檔名", "介面檔的路徑；有空白要加雙引號。"),
    ],
  },
  RAINGAGES: {
    defines: "gage",
    fields: [
      name("雨量站"),
      f("Form", "雨量形式", "INTENSITY 強度、VOLUME 雨量或 CUMULATIVE 累積雨量。"),
      f("Intvl", "記錄時距", "兩筆記錄的間隔，小時或 時:分。"),
      f("SCF", "降雪修正係數", "降雪量的修正係數，不修正填 1.0。"),
      f("Source", "資料來源", "TIMESERIES 或 FILE。"),
    ],
    variants: {
      at: 4,
      by: {
        TIMESERIES: [seriesRef("雨量資料的時間序列。")],
        FILE: [
          f("Fname", "雨量檔", "外部雨量檔的路徑。"),
          f("Sta", "測站代號", "使用者整理的雨量檔裡的測站名稱。"),
          f("Units", "雨量單位", "IN 或 MM。"),
        ],
      },
    },
  },
  EVAPORATION: {
    fields: [f("Method", "方法", "CONSTANT、MONTHLY、TIMESERIES、TEMPERATURE、FILE、RECOVERY 或 DRY_ONLY。")],
    variants: {
      at: 0,
      by: {
        CONSTANT: [f("Evap", "蒸發率", "固定的蒸發率。", { unit: DAILY })],
        MONTHLY: months("e", "蒸發率", "該月的蒸發率。", DAILY),
        TIMESERIES: [seriesRef("蒸發率的時間序列。")],
        TEMPERATURE: [],
        FILE: months("p", "蒸發皿係數", "該月的蒸發皿係數（可省略）。"),
        RECOVERY: [patternRef("調整入滲恢復率的月型態。")],
        DRY_ONLY: [f("DryOnly", "只在晴天蒸發", "YES 代表下雨時不蒸發，預設 NO。")],
      },
    },
  },
  TEMPERATURE: {
    fields: [f("Item", "項目", "TIMESERIES、FILE、WINDSPEED、SNOWMELT 或 ADC。")],
    variants: {
      at: 0,
      by: {
        TIMESERIES: [seriesRef("氣溫的時間序列。")],
        FILE: [
          f("Fname", "氣候檔", "外部氣候檔的路徑。"),
          f("Start", "開始日期", "從檔案的哪一天開始讀（月/日/年），預設從頭。"),
          f("Units", "溫度單位", "GHCN 檔的溫度單位：C10、C 或 F。"),
        ],
        WINDSPEED: [
          f("Source", "風速來源", "MONTHLY 或 FILE。"),
          ...months("s", "平均風速", "該月平均風速（mph 或 km/hr）。"),
        ],
        SNOWMELT: [
          f("Stemp", "降雪溫度", "氣溫低於此值時降水為雪。", { unit: TEMP }),
          f("ATIwt", "前期溫度指數權重", "預設 0.5。"),
          f("RNM", "負融雪比", "預設 0.6。"),
          f("Elev", "平均高程", "研究區平均海拔，預設 0。", { unit: L }),
          f("Lat", "緯度", "北緯幾度，預設 50。"),
          f("DTLong", "時間修正", "真太陽時與標準時的差（分鐘），預設 0。"),
        ],
        ADC: [
          f("Surface", "地表", "IMPERVIOUS 或 PERVIOUS。"),
          ...Array.from({ length: 10 }, (_, i) =>
            f(`f.${i}`, `積雪比 ${i / 10}`, `雪深比為 ${i / 10} 時的積雪覆蓋比例。`),
          ),
        ],
      },
    },
  },
  ADJUSTMENTS: {
    fields: [f("Item", "項目", "TEMPERATURE、EVAPORATION、RAINFALL 或 CONDUCTIVITY。")],
    variants: {
      at: 0,
      by: {
        TEMPERATURE: months("t", "溫度調整", "加減的溫度。", TEMP),
        EVAPORATION: months("e", "蒸發調整", "加減的蒸發率。", DAILY),
        RAINFALL: months("r", "降雨倍數", "降雨強度乘上的倍數。"),
        CONDUCTIVITY: months("c", "傳導度倍數", "土壤水力傳導度乘上的倍數。"),
      },
    },
  },
  SUBCATCHMENTS: {
    defines: "subcatch",
    fields: [
      name("集水區"),
      f("Rgage", "雨量站", "這個集水區用的雨量站。", { ref: "gage" }),
      f("Outlet", "出口", "逕流排到的節點或集水區。", { ref: ["node", "subcatch"] }),
      f("Area", "面積", "集水區面積。", { unit: LAND }),
      f("%Imperv", "不透水比例", "不透水面積佔的百分比。"),
      f("Width", "漫地流寬度", "集水區的特性寬度。", { unit: L }),
      f("Slope", "坡度", "平均坡度（%）。"),
      f("Clength", "路緣長度", "算汙染物累積用的路緣總長，不用填 0。"),
      f("Spack", "積雪參數", "積雪參數組的名稱（可省略）。", { ref: "snowpack" }),
    ],
  },
  SUBAREAS: {
    belongsTo: "subcatch",
    fields: [
      of("Subcat", "集水區", "subcatch"),
      f("Nimp", "不透水面曼寧 n", "不透水面漫地流的曼寧係數。"),
      f("Nperv", "透水面曼寧 n", "透水面漫地流的曼寧係數。"),
      f("Simp", "不透水面窪蓄", "不透水面的窪地蓄水深。", { unit: DEPTH }),
      f("Sperv", "透水面窪蓄", "透水面的窪地蓄水深。", { unit: DEPTH }),
      f("%Zero", "無窪蓄比例", "不透水面中沒有窪地蓄水的百分比。"),
      f("RouteTo", "內部流向", "IMPERVIOUS、PERVIOUS 或 OUTLET（預設）。"),
      f("%Routed", "轉流比例", "從一種面流到另一種面的百分比，預設 100。"),
    ],
  },
  INFILTRATION: {
    belongsTo: "subcatch",
    fields: [of("Subcat", "集水區", "subcatch")],
    layout: (v, model) => {
      const last = (v[v.length - 1] ?? "").toUpperCase();
      const own = v.length > 1 && METHODS.includes(last);
      const option = model.sections
        .find((s) => s.name === "OPTIONS")
        ?.rows.find((r) => r.values[0]?.toUpperCase() === "INFILTRATION")?.values[1];
      const method = own ? last : (option ?? "HORTON").toUpperCase();
      const params = INFILTRATION_FIELDS[method] ?? INFILTRATION_FIELDS.HORTON;
      const fields = [of("Subcat", "集水區", "subcatch"), ...params];
      if (own) {
        while (fields.length < v.length - 1) fields.push(f(`p${fields.length}`, `參數 ${fields.length}`, "這個方法用不到。"));
        fields.length = v.length - 1;
        fields.push(f("Method", "入滲公式", "這個集水區自己的入滲公式；省略時用選項的 INFILTRATION。"));
      }
      return { fields };
    },
  },
  LID_CONTROLS: {
    defines: "lid",
    fields: [name("低衝擊開發設施"), f("Layer", "類型／層", "第一行是設施類型（BC、RG、GR、IT、PP、RB、RD、VS），之後每行一層。")],
    layout: (v) => {
      const layer = (v[1] ?? "").toUpperCase();
      const head = [name("低衝擊開發設施"), f("Layer", "類型／層", "第一行是設施類型（BC 生物滯留、RG 雨水花園、GR 綠屋頂、IT 滲透溝、PP 透水鋪面、RB 雨水桶、RD 屋頂斷接、VS 植草溝），之後每行一層。")];
      if (layer === "REMOVALS")
        return {
          fields: head,
          repeat: [f("Pollut", "汙染物", "被去除的汙染物。", { ref: "pollutant" }), f("Rmvl", "去除率", "去除的百分比。")],
        };
      return { fields: [...head, ...(LID_LAYERS[layer] ?? [])] };
    },
  },
  LID_USAGE: {
    belongsTo: "subcatch",
    fields: [
      of("Subcat", "集水區", "subcatch"),
      f("LID", "設施", "使用的低衝擊開發設施。", { ref: "lid" }),
      f("Number", "數量", "設置幾個相同的單元。"),
      f("Area", "單元面積", "每個單元的面積。", { unit: AREA }),
      f("Width", "出流面寬度", "每個單元出流面的寬度；溢流式設施可填 0。", { unit: L }),
      f("InitSat", "初始飽和度", "土壤、蓄水層一開始的飽和百分比。"),
      f("FromImp", "承接不透水面比例", "集水區不透水面逕流有多少百分比流進設施。"),
      f("ToPerv", "回流透水面", "1 代表設施出流再流回集水區的透水面，預設 0。"),
      f("RptFile", "報表檔", "詳細結果檔名；不用但後面還有欄位時填 *。"),
      f("DrainTo", "排水去處", "排水管排到的集水區或節點；不用但後面還有欄位時填 *。", { ref: ["node", "subcatch"] }),
      f("FromPerv", "承接透水面比例", "集水區透水面逕流有多少百分比流進設施，預設 0。"),
    ],
  },
  AQUIFERS: {
    defines: "aquifer",
    fields: [
      name("含水層"),
      f("Por", "孔隙率", "孔隙體積／總體積。"),
      f("WP", "凋萎點", "完全乾燥時的土壤含水量。"),
      f("FC", "田間容水量", "完全排水後的土壤含水量。"),
      f("Ks", "飽和水力傳導度", "飽和水力傳導度。", { unit: RATE }),
      f("Kslp", "傳導度斜率", "log(傳導度) 對缺水量的斜率。"),
      f("Tslp", "張力斜率", "土壤張力對含水量的斜率。", { unit: DEPTH }),
      f("ETu", "上層蒸散比例", "總蒸發量中可在上方未飽和層蒸散的比例。"),
      f("ETs", "下層蒸散深度", "飽和層中可以蒸散的最大深度。", { unit: L }),
      f("Seep", "深層滲漏率", "地下水面在地表時往深層的滲漏率。", { unit: RATE }),
      f("Ebot", "含水層底高程", "含水層底部高程。", { unit: L }),
      f("Egw", "初始地下水位", "模擬開始時的地下水面高程。", { unit: L }),
      f("Umc", "初始上層含水量", "模擬開始時未飽和層的含水量（體積比）。"),
      patternRef("調整上層蒸發比例的月型態（可省略）。"),
    ],
  },
  GROUNDWATER: {
    belongsTo: "subcatch",
    fields: [
      of("Subcat", "集水區", "subcatch"),
      f("Aquifer", "含水層", "集水區下方的含水層。", { ref: "aquifer" }),
      f("Node", "交換節點", "和地下水交換水量的管網節點。", { ref: "node" }),
      f("Esurf", "地表高程", "集水區地表高程。", { unit: L }),
      f("A1", "地下水流係數", "側向地下水流公式的係數 A1。"),
      f("B1", "地下水流指數", "側向地下水流公式的指數 B1。"),
      f("A2", "地表水係數", "地表水項的係數 A2。"),
      f("B2", "地表水指數", "地表水項的指數 B2。"),
      f("A3", "交互作用係數", "地表水與地下水交互作用係數 A3。"),
      f("Dsw", "固定地表水深", "節點的固定地表水深；0 代表用演算結果。", { unit: L }),
      f("Egwt", "出流門檻水位", "地下水面高過這個高程才開始出流；* 代表用節點底部。", { unit: L }),
      f("Ebot", "含水層底高程", "覆寫含水層的底部高程。", { unit: L }),
      f("Egw", "初始地下水位", "覆寫含水層的初始地下水位。", { unit: L }),
      f("Umc", "初始上層含水量", "覆寫含水層的初始含水量。"),
    ],
  },
  GWF: {
    belongsTo: "subcatch",
    fields: [of("Subcat", "集水區", "subcatch"), f("Flow", "流向", "LATERAL 側向或 DEEP 深層。")],
    repeat: [f("Expr", "算式", "地下水流量算式（可用 Hgw、Hsw、Hcb、Hgs、Ks、K、Theta、Phi、Fi、Fu、A）。")],
  },
  SNOWPACKS: {
    defines: "snowpack",
    fields: [name("積雪參數組"), f("Surface", "地面種類", "PLOWABLE、IMPERVIOUS、PERVIOUS 或 REMOVAL。")],
    layout: (v) => {
      const head = SECTIONS.SNOWPACKS.fields;
      const melt = [
        f("Cmin", "最小融雪係數", "in/hr-°F 或 mm/hr-°C。"),
        f("Cmax", "最大融雪係數", "in/hr-°F 或 mm/hr-°C。"),
        f("Tbase", "融雪基準溫度", "", { unit: TEMP }),
        f("FWF", "自由水容量比", "自由水容量與雪深的比例。"),
        f("SD0", "初始雪深", "水當量。", { unit: DEPTH }),
        f("FW0", "初始自由水", "", { unit: DEPTH }),
      ];
      const kind = (v[1] ?? "").toUpperCase();
      if (kind === "PLOWABLE") return { fields: [...head, ...melt, f("SNN0", "可剷雪比例", "不透水面中可以剷雪的比例。")] };
      if (kind === "IMPERVIOUS" || kind === "PERVIOUS")
        return { fields: [...head, ...melt, f("SD100", "全覆蓋雪深", "雪深超過此值時完全覆蓋（水當量）。", { unit: DEPTH })] };
      if (kind === "REMOVAL")
        return {
          fields: [
            ...head,
            f("Dplow", "開始剷雪雪深", "", { unit: DEPTH }),
            f("Fout", "運出比例", "剷除的雪運出集水區的比例。"),
            f("Fimp", "移到不透水面比例", ""),
            f("Fperv", "移到透水面比例", ""),
            f("Fimelt", "立即融化比例", ""),
            f("Fsub", "移到其他集水區比例", ""),
            f("Scatch", "接收集水區", "接收 Fsub 部分的集水區。", { ref: "subcatch" }),
          ],
        };
      return { fields: head };
    },
  },
  JUNCTIONS: { defines: "node", fields: [name("人孔"), elev, ymax, y0, ysur, apond] },
  OUTFALLS: {
    defines: "node",
    fields: [name("出口"), elev, f("Type", "出口類型", "FREE、NORMAL、FIXED、TIDAL 或 TIMESERIES。")],
    variants: {
      at: 2,
      by: {
        FREE: outfallTail,
        NORMAL: outfallTail,
        FIXED: [f("Stage", "固定水位", "出口外的固定水位高程。", { unit: L }), ...outfallTail],
        TIDAL: [curveRef("潮位曲線", "一天內各小時的潮位曲線。"), ...outfallTail],
        TIMESERIES: [seriesRef("出口水位隨時間變化的時間序列。"), ...outfallTail],
      },
    },
  },
  DIVIDERS: {
    defines: "node",
    fields: [
      name("分流點"),
      elev,
      f("DivLink", "分流管線", "被分走的水流進的管線。", { ref: "link" }),
      f("Type", "分流方式", "OVERFLOW、CUTOFF、TABULAR 或 WEIR。"),
    ],
    variants: {
      at: 3,
      by: {
        OVERFLOW: dividerTail,
        CUTOFF: [f("Qmin", "分流起始流量", "超過這個流量才開始分流。", { unit: "flow" }), ...dividerTail],
        TABULAR: [curveRef("分流曲線", "分流量對總流量的曲線。"), ...dividerTail],
        WEIR: [
          f("Qmin", "分流起始流量", "超過這個流量才開始分流。", { unit: "flow" }),
          f("Ht", "堰高", "", { unit: L }),
          f("Cd", "流量係數", "堰的流量係數。"),
          ...dividerTail,
        ],
      },
    },
  },
  STORAGE: {
    defines: "node",
    fields: [
      name("蓄水池"),
      elev,
      f("Ymax", "最大水深", "蓄水池滿水時的水深。", { unit: L }),
      f("Y0", "初始水深", "模擬開始時的水深。", { unit: L }),
      f("Shape", "形狀", "TABULAR、FUNCTIONAL，或 CYLINDRICAL、CONICAL、PARABOLOID、PYRAMIDAL。"),
    ],
    variants: {
      at: 4,
      by: {
        TABULAR: [curveRef("面積曲線", "水面面積對水深的曲線。"), ...storageTail],
        FUNCTIONAL: [
          f("A1", "係數", "面積＝A0＋A1×水深^A2 的係數。"),
          f("A2", "指數", "面積公式的指數。"),
          f("A0", "常數", "面積公式的常數。", { unit: AREA }),
          ...storageTail,
        ],
        CYLINDRICAL: storageShape("長軸長", "短軸寬", "（不使用）"),
        CONICAL: storageShape("底部長軸長", "底部短軸寬", "側坡（水平/垂直）"),
        PARABOLOID: storageShape("滿水長軸長", "滿水短軸寬", "滿水高度"),
        PYRAMIDAL: storageShape("底長", "底寬", "側坡（水平/垂直）"),
      },
    },
  },
  CONDUITS: {
    defines: "link",
    fields: [
      name("管渠"),
      node1,
      node2,
      f("Length", "長度", "管渠長度。", { unit: L }),
      f("N", "曼寧 n", "曼寧粗糙係數。"),
      f("Z1", "上游偏移", "上游端高出上游節點底部多少；依 LINK_OFFSETS 是深度或高程。", { unit: L }),
      f("Z2", "下游偏移", "下游端高出下游節點底部多少。", { unit: L }),
      f("Q0", "初始流量", "模擬開始時的流量，預設 0。", { unit: "flow" }),
      f("Qmax", "最大流量", "管渠允許的最大流量，預設不限。", { unit: "flow" }),
    ],
  },
  PUMPS: {
    defines: "link",
    fields: [
      name("抽水機"),
      f("Node1", "進水節點", "抽水機從這個節點抽水。", { ref: "node" }),
      f("Node2", "出水節點", "抽到這個節點。", { ref: "node" }),
      curveRef("抽水曲線", "抽水機的性能曲線。"),
      f("Status", "初始狀態", "ON（預設）或 OFF。"),
      f("Startup", "啟動水深", "進水節點水深到這個值時啟動，預設 0。", { unit: L }),
      f("Shutoff", "停止水深", "進水節點水深降到這個值時停止，預設 0。", { unit: L }),
    ],
  },
  ORIFICES: {
    defines: "link",
    fields: [
      name("放流孔"),
      f("Node1", "進水節點", "", { ref: "node" }),
      f("Node2", "出水節點", "", { ref: "node" }),
      f("Type", "方向", "SIDE 側孔或 BOTTOM 底孔。"),
      offset,
      f("Cd", "流量係數", "放流孔流量係數。"),
      gated,
      f("Orate", "開關時間", "從全關到全開所需的小時數；0 代表瞬間。"),
    ],
  },
  WEIRS: {
    defines: "link",
    fields: [
      name("堰"),
      f("Node1", "進水節點", "", { ref: "node" }),
      f("Node2", "出水節點", "", { ref: "node" }),
      f("Type", "堰型", "TRANSVERSE、SIDEFLOW、V-NOTCH、TRAPEZOIDAL 或 ROADWAY。"),
      f("CrstHt", "堰頂偏移", "堰口高出進水節點底部多少。", { unit: L }),
      f("Cd", "流量係數", "堰的流量係數。"),
      gated,
      f("EC", "端部收縮數", "TRANSVERSE 或 TRAPEZOIDAL 堰的端部收縮數，預設 0。"),
      f("Cd2", "三角端流量係數", "TRAPEZOIDAL 堰兩端三角形部分的流量係數，預設同 Cd。"),
      f("Sur", "可超載", "YES（預設）代表上游水位可以高於堰口。"),
      f("Width", "路面寬度", "ROADWAY 堰的車道加路肩寬度。", { unit: L }),
      f("Surf", "路面種類", "ROADWAY 堰的路面：PAVED 或 GRAVEL。"),
    ],
  },
  OUTLETS: {
    defines: "link",
    fields: [
      name("出流設施"),
      f("Node1", "進水節點", "", { ref: "node" }),
      f("Node2", "出水節點", "", { ref: "node" }),
      offset,
      f("Type", "率定方式", "TABULAR/DEPTH、TABULAR/HEAD、FUNCTIONAL/DEPTH 或 FUNCTIONAL/HEAD。"),
    ],
    variants: {
      at: 4,
      by: {
        "TABULAR/DEPTH": [curveRef("率定曲線", "出流量對進水節點水深的曲線。"), gated],
        "TABULAR/HEAD": [curveRef("率定曲線", "出流量對上下游水頭差的曲線。"), gated],
        "FUNCTIONAL/DEPTH": outletTail(false),
        "FUNCTIONAL/HEAD": outletTail(true),
      },
    },
  },
  XSECTIONS: {
    belongsTo: "link",
    fields: [of("Link", "管線", "link"), f("Shape", "斷面形狀", "CIRCULAR、RECT_CLOSED、TRAPEZOIDAL、CUSTOM、IRREGULAR、STREET 等。")],
    layout: (v) => {
      const shape = (v[1] ?? "").toUpperCase();
      const head = SECTIONS.XSECTIONS.fields;
      if (shape === "CUSTOM")
        return {
          fields: [
            ...head,
            f("Geom1", "全高", "斷面全高。", { unit: L }),
            curveRef("形狀曲線", "寬度隨高度變化的形狀曲線。"),
            barrels,
          ],
        };
      if (shape === "IRREGULAR")
        return { fields: [...head, f("Tsect", "不規則斷面", "描述斷面的 TRANSECTS 名稱。", { ref: "transect" })] };
      if (shape === "STREET")
        return { fields: [...head, f("Street", "街道斷面", "描述斷面的 STREETS 名稱。", { ref: "street" })] };
      return { fields: [...head, ...geometry(shape)] };
    },
  },
  TRANSECTS: {
    fields: [f("Line", "行別", "NC 曼寧係數、X1 斷面名稱與設定、GR 高程與測站。")],
    layout: (v) => {
      const line = (v[0] ?? "").toUpperCase();
      const head = SECTIONS.TRANSECTS.fields;
      if (line === "NC")
        return {
          fields: [
            ...head,
            f("Nleft", "左岸曼寧 n", "0 代表沿用上一個 NC。"),
            f("Nright", "右岸曼寧 n", "0 代表沿用上一個 NC。"),
            f("Nchanl", "主槽曼寧 n", "0 代表沿用上一個 NC。"),
          ],
        };
      if (line === "X1")
        return {
          fields: [
            ...head,
            f("Name", "名稱", "這個不規則斷面的名稱，斷面形狀用它來引用。", { ref: "transect" }),
            f("Nsta", "測站數", "斷面上給高程的測站數。"),
            f("Xleft", "左岸終點", "左岸結束的測站位置。", { unit: L }),
            f("Xright", "右岸起點", "右岸開始的測站位置。", { unit: L }),
            f("0", "（不使用）", "填 0。"),
            f("0", "（不使用）", "填 0。"),
            f("0", "（不使用）", "填 0。"),
            f("Lfactor", "蜿蜒係數", "主槽長度與灘地長度的比，不用填 0。"),
            f("Wfactor", "寬度倍數", "測站間距乘上的倍數，不用填 0。"),
            f("Eoffset", "高程修正", "每個測站高程加減的值。", { unit: L }),
          ],
        };
      return {
        fields: head,
        repeat: [f("Elev", "高程", "測站的渠底高程。", { unit: L }), f("Station", "測站", "測站與基準點的距離。", { unit: L })],
      };
    },
  },
  STREETS: {
    defines: "street",
    fields: [
      name("街道斷面"),
      f("Tcrown", "路緣到路冠距離", "", { unit: L }),
      f("Hcurb", "路緣高度", "", { unit: L }),
      f("Sx", "橫坡", "路面橫坡（%）。"),
      f("nRoad", "路面曼寧 n", ""),
      f("a", "邊溝下凹深度", "預設 0。", { unit: DEPTH }),
      f("W", "下凹邊溝寬度", "預設 0。", { unit: L }),
      f("Sides", "單雙側", "1 單側、2 雙側（預設）。"),
      f("Tback", "人行道寬度", "預設 0。", { unit: L }),
      f("Sback", "人行道坡度", "（%），預設 0。"),
      f("nBack", "人行道曼寧 n", "預設 0。"),
    ],
  },
  INLETS: {
    defines: "inlet",
    fields: [name("進水口"), f("Type", "進水口型式", "GRATE、DROP_GRATE、CURB、DROP_CURB、SLOTTED 或 CUSTOM。")],
    layout: (v) => {
      const type = (v[1] ?? "").toUpperCase();
      const head = SECTIONS.INLETS.fields;
      const length = f("Length", "長度", "沿路緣方向的長度。", { unit: L });
      if (type === "GRATE" || type === "DROP_GRATE")
        return {
          fields: [
            ...head,
            length,
            f("Width", "寬度", "", { unit: L }),
            f("Grate", "格柵種類", "P_BAR-50、P_BAR-50X100、P_BAR-30、CURVED_VANE、TILT_BAR-45、TILT_BAR-30、RETICULINE 或 GENERIC。"),
            f("Aopen", "開孔比例", "GENERIC 格柵的開孔面積比例。"),
            f("Vsplash", "濺越流速", "GENERIC 格柵的濺越流速。", { unit: SPEED }),
          ],
        };
      if (type === "CURB" || type === "DROP_CURB")
        return {
          fields: [
            ...head,
            length,
            f("Height", "開口高度", "", { unit: L }),
            f("Throat", "喉口角度", "HORIZONTAL、INCLINED 或 VERTICAL。"),
          ],
        };
      if (type === "SLOTTED") return { fields: [...head, length, f("Width", "寬度", "", { unit: L })] };
      if (type === "CUSTOM") return { fields: [...head, curveRef("捕捉曲線", "分流曲線或率定曲線。")] };
      return { fields: head };
    },
  },
  INLET_USAGE: {
    belongsTo: "link",
    fields: [
      of("Conduit", "管渠", "link"),
      f("Inlet", "進水口", "使用的進水口設計。", { ref: "inlet" }),
      f("Node", "接收節點", "進水口捕捉的水送到這個下水道節點。", { ref: "node" }),
      f("Number", "數量", "每側的進水口數，預設 1。"),
      f("%Clogged", "阻塞比例", "因阻塞減少的容量（%），預設 0。"),
      f("Qmax", "最大捕捉流量", "0 代表不限。", { unit: "flow" }),
      f("aLocal", "局部下凹深度", "", { unit: DEPTH }),
      f("wLocal", "局部下凹寬度", "", { unit: L }),
      f("Placement", "設置位置", "AUTOMATIC（預設）、ON_GRADE 或 ON_SAG。"),
    ],
  },
  LOSSES: {
    belongsTo: "link",
    fields: [
      of("Conduit", "管渠", "link"),
      f("Kentry", "進口損失係數", ""),
      f("Kexit", "出口損失係數", ""),
      f("Kavg", "平均損失係數", ""),
      f("Flap", "防逆閥", "YES 代表有防逆閥，預設 NO。"),
      f("Seepage", "滲漏率", "往周圍土壤的滲漏率，預設 0。", { unit: RATE }),
    ],
  },
  CONTROLS: { kind: "text", fields: [] },
  POLLUTANTS: {
    defines: "pollutant",
    fields: [
      name("汙染物"),
      f("Units", "濃度單位", "MG/L、UG/L 或 #/L。"),
      f("Crain", "雨水濃度", ""),
      f("Cgw", "地下水濃度", ""),
      f("Cii", "入滲入流濃度", "降雨引起的入滲入流中的濃度。"),
      f("Kdecay", "一階衰減係數", "（1/天）。"),
      f("Sflag", "只在積雪時累積", "預設 NO。"),
      f("CoPoll", "共汙染物", "沒有就填 *。", { ref: "pollutant" }),
      f("CoFract", "共汙染物比例", "預設 0。"),
      f("Cdwf", "旱季污水濃度", "預設 0。"),
      f("Cinit", "初始濃度", "管網一開始的濃度，預設 0。"),
    ],
  },
  LANDUSES: {
    defines: "landuse",
    fields: [
      name("土地利用"),
      f("SweepInterval", "掃街間隔", "幾天掃一次街。"),
      f("Availability", "可掃除比例", "累積汙染物中可以被掃除的比例。"),
      f("LastSweep", "距上次掃街天數", "模擬開始時距離上次掃街幾天。"),
    ],
  },
  COVERAGES: {
    belongsTo: "subcatch",
    fields: [of("Subcat", "集水區", "subcatch")],
    repeat: [f("Landuse", "土地利用", "", { ref: "landuse" }), f("Percent", "面積比例", "佔集水區面積的百分比。")],
  },
  LOADINGS: {
    belongsTo: "subcatch",
    fields: [of("Subcat", "集水區", "subcatch")],
    repeat: [
      f("Pollut", "汙染物", "", { ref: "pollutant" }),
      f("InitBuildup", "初始累積量", "lbs/acre 或 kg/ha。"),
    ],
  },
  BUILDUP: {
    fields: [
      f("Landuse", "土地利用", "", { ref: "landuse" }),
      f("Pollutant", "汙染物", "", { ref: "pollutant" }),
      f("FuncType", "累積函數", "POW、EXP、SAT 或 EXT。"),
      f("C1", "參數 C1", "最大累積量等，依函數而定。"),
      f("C2", "參數 C2", ""),
      f("C3", "參數 C3", "EXT 函數時是時間序列名稱。"),
      f("PerUnit", "計量基準", "AREA 每單位面積，CURBLENGTH 每單位路緣長。"),
    ],
  },
  WASHOFF: {
    fields: [
      f("Landuse", "土地利用", "", { ref: "landuse" }),
      f("Pollutant", "汙染物", "", { ref: "pollutant" }),
      f("FuncType", "沖刷函數", "EXP、RC 或 EMC。"),
      f("C1", "係數 C1", ""),
      f("C2", "指數 C2", ""),
      f("SweepRmvl", "掃街去除率", "（%）。"),
      f("BmpRmvl", "最佳管理措施去除率", "（%）。"),
    ],
  },
  TREATMENT: {
    belongsTo: "node",
    fields: [of("Node", "節點", "node"), f("Pollut", "汙染物", "", { ref: "pollutant" })],
    repeat: [f("Expr", "處理算式", "例如 C = BOD * exp(-0.05*HRT)；C 算濃度，R 算去除率。")],
  },
  INFLOWS: {
    belongsTo: "node",
    fields: [
      of("Node", "節點", "node"),
      f("Constituent", "流量或汙染物", "FLOW 代表流量，其他是汙染物名稱。", { ref: "pollutant" }),
      seriesRef("入流隨時間變化的時間序列；只用基線值時填 \"\"。"),
      ...inflowTail,
    ],
  },
  DWF: {
    belongsTo: "node",
    fields: [
      of("Node", "節點", "node"),
      f("Constituent", "流量或汙染物", "FLOW 代表流量，其他是汙染物名稱。", { ref: "pollutant" }),
      f("Base", "平均基線值", "平均旱季流量或濃度。"),
    ],
    repeat: [patternRef("最多四個時間型態（月、日、時、週末）。")],
  },
  RDII: {
    belongsTo: "node",
    fields: [
      of("Node", "節點", "node"),
      f("UHgroup", "單位歷線組", "", { ref: "hydrograph" }),
      f("SewerArea", "污水集水面積", "貢獻 RDII 的面積。", { unit: LAND }),
    ],
  },
  HYDROGRAPHS: {
    defines: "hydrograph",
    fields: [name("單位歷線組")],
    layout: (v) => {
      const head = [name("單位歷線組")];
      if (v.length <= 2) return { fields: [...head, f("Raingage", "雨量站", "這組單位歷線用的雨量站。", { ref: "gage" })] };
      return {
        fields: [
          ...head,
          f("Month", "月份", "JAN、FEB…或 ALL。"),
          f("Term", "反應", "SHORT、MEDIUM 或 LONG。"),
          f("R", "反應比", "降雨深度變成 RDII 的比例。"),
          f("T", "尖峰時間", "單位歷線到達尖峰的時數。"),
          f("K", "退水比", "退水段長度與尖峰時間的比。"),
          f("Dmax", "最大初期扣除", "雨量深度單位。"),
          f("Drec", "初期扣除恢復率", "每天恢復的雨量深度。"),
          f("D0", "已填初期扣除", "模擬開始時已填滿的初期扣除深度。"),
        ],
      };
    },
  },
  CURVES: {
    defines: "curve",
    fields: [name("曲線")],
    layout: (v) => {
      const head = [name("曲線")];
      const point = [f("X", "X 值", "自變數，要遞增。"), f("Y", "Y 值", "對應的應變數。")];
      if (/^[a-z]/i.test(v[1] ?? "") && CURVE_TYPES.includes(v[1].toUpperCase()))
        return {
          fields: [
            ...head,
            f("Type", "曲線類型", "STORAGE、SHAPE、DIVERSION、TIDAL、PUMP1–5、RATING、CONTROL 或 WEIR。只寫在第一行。"),
          ],
          repeat: point,
        };
      return { fields: head, repeat: point };
    },
  },
  TIMESERIES: {
    defines: "series",
    fields: [name("時間序列")],
    layout: (v) => {
      const head = [name("時間序列")];
      if ((v[1] ?? "").toUpperCase() === "FILE")
        return { fields: [...head, f("FILE", "外部檔案", "填 FILE。"), f("Fname", "檔名", "外部資料檔的路徑。")] };
      return {
        fields: head,
        repeat: [
          f("Time", "日期或時間", "月/日/年 日期、時:分 時間，或從模擬開始起算的小時數。"),
          f("Value", "數值", "對應的數值。"),
        ],
      };
    },
  },
  PATTERNS: {
    defines: "pattern",
    fields: [name("時間型態")],
    layout: (v) => {
      const head = [name("時間型態")];
      const factor = [f("Factor", "倍數", "乘在基線值上的倍數。")];
      if (/^(MONTHLY|DAILY|HOURLY|WEEKEND)$/i.test(v[1] ?? ""))
        return { fields: [...head, f("Type", "型態", "MONTHLY 每月、DAILY 每日（星期日是第 1 天）、HOURLY 每小時、WEEKEND 週末每小時。")], repeat: factor };
      return { fields: head, repeat: factor };
    },
  },
  MAP: {
    fields: [f("Item", "項目", "DIMENSIONS 或 UNITS。")],
    variants: {
      at: 0,
      by: {
        DIMENSIONS: [
          f("X1", "左下 X", ""),
          f("Y1", "左下 Y", ""),
          f("X2", "右上 X", ""),
          f("Y2", "右上 Y", ""),
        ],
        UNITS: [f("Units", "座標單位", "FEET、METERS、DEGREES 或 NONE。")],
      },
    },
  },
  COORDINATES: { belongsTo: "node", fields: [of("Node", "節點", "node"), ...xy] },
  VERTICES: { belongsTo: "link", fields: [of("Link", "管線", "link"), ...xy] },
  POLYGONS: { belongsTo: "subcatch", fields: [of("Subcat", "集水區", "subcatch"), ...xy] },
  SYMBOLS: { belongsTo: "gage", fields: [of("Gage", "雨量站", "gage"), ...xy] },
  LABELS: {
    fields: [
      ...xy,
      f("Label", "文字", "標籤文字。"),
      f("Anchor", "錨定元件", "放大時標籤跟著的節點或集水區；沒有填 \"\"。", { ref: ["node", "subcatch"] }),
      f("Font", "字型", ""),
      f("Size", "字級", "點數。"),
      f("Bold", "粗體", "YES 或 NO（GUI 存成 1 或 0）。"),
      f("Italic", "斜體", "YES 或 NO（GUI 存成 1 或 0）。"),
    ],
  },
  BACKDROP: {
    fields: [f("Item", "項目", "FILE 或 DIMENSIONS。")],
    variants: {
      at: 0,
      by: {
        FILE: [f("Fname", "圖檔", "背景圖的路徑。")],
        DIMENSIONS: [f("X1", "左下 X", ""), f("Y1", "左下 Y", ""), f("X2", "右上 X", ""), f("Y2", "右上 Y", "")],
      },
    },
  },
  TAGS: {
    fields: [f("Type", "元件種類", "Node、Link 或 Subcatch。")],
    layout: (v) => {
      const kinds: Record<string, Kind> = { NODE: "node", LINK: "link", SUBCATCH: "subcatch", GAGE: "gage" };
      const kind = kinds[(v[0] ?? "").toUpperCase()];
      return {
        fields: [
          f("Type", "元件種類", "Node、Link 或 Subcatch。"),
          f("Name", "元件名稱", "", kind ? { ref: kind } : {}),
          f("Tag", "標記", "自訂的分類文字。"),
        ],
      };
    },
  },
};

const CURVE_TYPES = ["STORAGE", "SHAPE", "DIVERSION", "TIDAL", "PUMP1", "PUMP2", "PUMP3", "PUMP4", "PUMP5", "RATING", "CONTROL", "WEIR"];

/** 這一行每一欄的說明。比對照表多的欄位用「欄位 n」。 */
export function fieldsOf(model: SwmmModel, section: string, values: string[]): Field[] {
  const spec = SECTIONS[section];
  if (!spec) return generic(values.length);
  let fields: Field[];
  let repeat: Field[] | undefined;
  if (spec.layout) ({ fields, repeat } = spec.layout(values, model));
  else {
    fields = spec.fields;
    repeat = spec.repeat;
    if (spec.variants) {
      const key = (values[spec.variants.at] ?? "").toUpperCase();
      const tail = spec.variants.by[key] ?? spec.variants.other;
      if (tail) fields = [...fields, ...tail];
    }
  }
  const all = [...fields];
  if (repeat?.length) while (all.length < values.length) all.push(...repeat);
  while (all.length < values.length) all.push(...generic(values.length).slice(all.length, all.length + 1));
  return all;
}

const generic = (count: number): Field[] =>
  Array.from({ length: count }, (_, i) => f(`${i + 1}`, `欄位 ${i + 1}`, "這一欄沒有對照說明。"));

/** 英制或公制，依 FLOW_UNITS。 */
export function unitText(model: SwmmModel, unit: Unit | undefined): string {
  if (!unit) return "";
  const flow =
    model.sections
      .find((s) => s.name === "OPTIONS")
      ?.rows.find((r) => r.values[0]?.toUpperCase() === "FLOW_UNITS")
      ?.values[1]?.toUpperCase() ?? "CFS";
  if (unit === "flow") return flow;
  return ["CFS", "GPM", "MGD"].includes(flow) ? unit[0] : unit[1];
}

/** 定義每一種元件的段落；TRANSECTS 的名稱在 X1 行的第 2 欄，另外處理。 */
export const DEFINED_IN: Record<Kind, string[]> = {
  node: ["JUNCTIONS", "OUTFALLS", "DIVIDERS", "STORAGE"],
  link: ["CONDUITS", "PUMPS", "ORIFICES", "WEIRS", "OUTLETS"],
  subcatch: ["SUBCATCHMENTS"],
  gage: ["RAINGAGES"],
  curve: ["CURVES"],
  series: ["TIMESERIES"],
  pattern: ["PATTERNS"],
  pollutant: ["POLLUTANTS"],
  landuse: ["LANDUSES"],
  aquifer: ["AQUIFERS"],
  snowpack: ["SNOWPACKS"],
  transect: ["TRANSECTS"],
  street: ["STREETS"],
  inlet: ["INLETS"],
  lid: ["LID_CONTROLS"],
  hydrograph: ["HYDROGRAPHS"],
};
