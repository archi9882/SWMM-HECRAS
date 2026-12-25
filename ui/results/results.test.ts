import { describe, expect, it } from "vitest";
import channel from "./fixtures/channel-widened.json";
import flooded from "./fixtures/drainage-flooded.json";
import dry from "./fixtures/drainage-ok.json";
import before from "./fixtures/pond-before.json";
import sized from "./fixtures/pond-sized.json";
import small from "./fixtures/pond-too-small.json";
import riverFlooded from "./fixtures/river-flooded.json";
import riverOk from "./fixtures/river-ok.json";
import { compareDrainage, inputChanges } from "./compare";
import { mergeLabels, spaced } from "./format";
import { channelFinding, riverFinding, sectionsOf } from "./river";
import {
  applyEdits,
  channelSuggestions,
  deepen,
  drainageSuggestions,
  pondSuggestions,
  riverSuggestions,
  widen,
} from "./suggestions";
import { riverTable, toCsv, urbanSeries } from "./table";
import { type Project, type Run, riverRun, urbanRun } from "./types";
import { bottleneck, drainageFinding, exceedsLimit, pathThrough, pondFinding, pondView } from "./urban";

const urban = (raw: unknown) => urbanRun(raw as Run)!;
const river = (raw: unknown) => riverRun(raw as Run)!;
const P = riverFlooded.project.model.flow.profiles[0].id;

describe("排水溝夠不夠用", () => {
  it("說出哪裡冒水、冒多少、被哪段水管塞住", () => {
    const finding = drainageFinding(urban(flooded));
    expect(finding).toMatchObject({ tone: "bad", focusId: "J3" });
    expect(finding.headline).toBe("3 號人孔在第 79 分鐘開始冒水。");
    expect(finding.detail).toContain("約 74 立方公尺");
    expect(finding.detail).toContain("3 號水管在第 64 分鐘就滿了");
  });

  it("沒有冒水時說還剩多少", () => {
    const finding = drainageFinding(urban(dry));
    expect(finding.tone).toBe("good");
    expect(finding.detail).toContain("98 公分");
  });

  it("瓶頸往下游找最早滿管的，不會繞圈", () => {
    const run = urban(structuredClone(flooded));
    expect(bottleneck(run, "J1")!.conduit.id).toBe("P3");
    run.model.conduits.push({ ...run.model.conduits[2], id: "loop", from_id: "J3", to_id: "J1" });
    run.data.conduits.push({ ...run.data.conduits[2], id: "loop", full_start_s: 9999 });
    expect(bottleneck(run, "J1")!.conduit.id).toBe("P3");
    expect(pathThrough(run, "J2").nodes.at(-1)!.id).toBe("O1");
  });

  it("建議加粗瓶頸，不改原本的專案", () => {
    const run = urban(flooded);
    const original = structuredClone(run.project);
    const [pipe] = drainageSuggestions(run);
    const changed = pipe.apply(run.project);
    expect(inputChanges(run.project, changed)).toEqual([
      { label: "3 號水管的尺寸", before: "40 公分", after: "50 公分", change: null },
    ]);
    expect(run.project).toEqual(original);
  });

  it("人孔放不下更粗的水管時不建議加粗", () => {
    const run = urban(structuredClone(flooded));
    for (const j of run.model.junctions) j.depth_m = 0.45;
    expect(drainageSuggestions(run).map((s) => s.id)).not.toContain("pipe");
  });

  it("換更大的雨時，模擬時間夠長", () => {
    const run = urban(structuredClone(dry));
    run.model.simulation.duration_min = 60;
    const { model } = drainageSuggestions(run)[0].apply(run.project);
    expect(model).toMatchObject({ rain: { label: "大豪雨" }, simulation: { duration_min: 300 } });
  });

  it("和上一次比較", () => {
    const rows = compareDrainage(urban(flooded), urban(dry));
    expect(rows[0]).toEqual({
      label: "冒出的水",
      before: "約 74 立方公尺",
      after: "沒有",
      change: "better",
    });
    expect(rows.find((r) => r.label === "3 號人孔離地面")).toMatchObject({ after: "98 公分" });
  });
});

describe("滯洪池要多大", () => {
  it("剛好夠用時說出大小，不說成總水量變少", () => {
    const finding = pondFinding(urban(sized), urban(before));
    expect(finding.tone).toBe("good");
    expect(finding.headline).toContain("約 200 立方公尺");
    expect(finding.headline).toContain("最大流量就不會超過開發前");
  });

  it("太小會溢出，並建議重算大小", () => {
    expect(pondFinding(urban(small), urban(before)).headline).toContain("池子太小");
    expect(pondSuggestions(urban(small), urban(before))[0]).toMatchObject({ resizePond: true });
  });

  it("放流超過開發前時不能說夠用", () => {
    const run = urban(before);
    const tight = structuredClone(run);
    for (const c of tight.data.catchments) c.runoff_cms = c.runoff_cms.map((q) => q / 2);
    expect(exceedsLimit(pondView(urban(sized), run)!)).toBe(false);
    expect(exceedsLimit(pondView(urban(sized), tight)!)).toBe(true);
    expect(pondFinding(urban(sized), tight).tone).toBe("bad");
  });

  it("沒有開發前的模型也能用，但不能重算大小", () => {
    expect(pondFinding(urban(sized), null).headline).toContain("這場雨不會溢出");
    expect(pondSuggestions(urban(sized), null).some((s) => s.resizePond)).toBe(false);
  });

  it("換雨時開發前也要一起換", () => {
    const rain = pondSuggestions(urban(sized), urban(before)).find((s) => s.id === "rain")!;
    expect(rain.toBaseline).toBe(true);
    expect(rain.apply(urban(before).project).model).toMatchObject({ rain: { label: "大豪雨" } });
  });
});

describe("河水漲多高", () => {
  it("說出最嚴重的斷面和哪一岸", () => {
    const finding = riverFinding(river(riverFlooded), P);
    expect(finding.headline).toBe("斷面 4的水位比左岸高 78 公分，左岸會淹水。");
    expect(finding.detail).toContain("只比河底高 2 公尺");
  });

  it("沒淹但很接近時要提醒", () => {
    const finding = riverFinding(river(riverOk), P);
    expect(finding.tone).toBe("warn");
    expect(finding.headline).toContain("36 公分");
  });

  it("加高河岸只動會淹的那幾處", () => {
    const run = river(riverFlooded);
    const bank = riverSuggestions(run, P)[0].apply(run.project);
    const changed = river({ project: bank, result: riverFlooded.result });
    const heights = sectionsOf(changed, P).map((s) => s.left_bank_m - s.bed_m);
    expect(heights.map((h) => Math.round(h * 10) / 10)).toEqual([3, 3, 3.5, 3.5, 3, 3]);
    expect(sectionsOf(changed, P)[2].right_bank_m).toBe(sectionsOf(run, P)[2].right_bank_m);
  });

  it("換雨時用合理化公式重算流量", () => {
    const run = river(riverFlooded);
    const rain = riverSuggestions(run, P).find((s) => s.id === "rain")!;
    const { model } = rain.apply(run.project);
    expect(model.type === "river" && model.flow.profiles[0].discharge_cms).toBeCloseTo(45.14, 2);
  });
});

describe("河道怎麼改", () => {
  it("說出做了什麼、降多少、還會不會淹", () => {
    const finding = channelFinding(river(channel), river(riverFlooded), P);
    expect(finding.headline).toBe("加寬後，水位最多降 54 公分，斷面 4的左岸還是會淹。");
    expect(finding.detail).toContain("一樣是 2 個");
  });

  it("加寬和挖深不改變岸頂高度", () => {
    const section = structuredClone(sectionsOf(river(riverFlooded), P)[0].section);
    widen(section, 2);
    deepen(section, 0.5);
    expect(section.points.map((p) => [p.x_m, p.z_m])).toEqual([
      [0, 17], [1, 14.2], [30, 14], [35, 10.5], [47, 10.5], [52, 14], [81, 14.2], [82, 17],
    ]);
    expect(section.right_bank_x_m).toBe(52);
  });

  it("V 形河底也能加寬", () => {
    const section = structuredClone(sectionsOf(river(riverFlooded), P)[0].section);
    section.points = [{ x_m: 0, z_m: 3 }, { x_m: 5, z_m: 0 }, { x_m: 10, z_m: 3 }];
    section.right_bank_x_m = 10;
    widen(section, 2);
    expect(section.points.map((p) => p.x_m)).toEqual([0, 5, 7, 12]);
  });

  it("還會淹時建議繼續改河道", () => {
    expect(channelSuggestions(river(channel), P).map((s) => s.id)).toEqual(["widen", "deepen"]);
  });
});

describe("修改與匯出", () => {
  it("改過的值不再列為假設", () => {
    const project = flooded.project as Project;
    const path = "/model/catchments/0/infiltration/soil";
    const changed = applyEdits(project, [{ path, value: "clay" }]);
    expect(project.assumptions).toHaveLength(2);
    expect(changed.assumptions.map((a) => a.path)).not.toContain(path);
    expect(() => applyEdits(project, [{ path: "/model/ponds/9/depth_m", value: 1 }])).toThrow();
  });

  it("CSV 可以用 Excel 開，名稱不會變成公式", () => {
    const csv = toCsv([
      { title: "表", columns: ["名稱", "值"], rows: [["=1+1", -0.5], ['甲,"乙"', null]] },
    ]);
    expect(csv).toBe('\uFEFF名稱,值\r\n\'=1+1,-0.5\r\n"甲,""乙""",\r\n');
    const series = urbanSeries(urban(flooded));
    expect(series.rows).toHaveLength(flooded.result.data.times_s.length);
    expect(series.rows.every((r) => r.length === series.columns.length)).toBe(true);
    expect(riverTable(river(riverFlooded), P).rows[3].at(-1)).toBe("會");
  });

  it("文字整理", () => {
    expect(spaced("斷面 4的水位，下游的3 號水管")).toBe("斷面 4 的水位，下游的 3 號水管");
    expect(mergeLabels(["「甲」假設為沙", "「乙」假設為沙", "雨量假設為大雨"])).toEqual([
      "「甲」等 2 處假設為沙",
      "雨量假設為大雨",
    ]);
  });
});
