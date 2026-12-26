import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import examples from "../../content/examples/examples.json";
import { setApi } from "../api";
import { exampleProject } from "../shell/scenarios";
import flooded from "./fixtures/drainage-flooded.json";
import dry from "./fixtures/drainage-ok.json";
import before from "./fixtures/pond-before.json";
import sized from "./fixtures/pond-sized.json";
import riverOk from "./fixtures/river-ok.json";
import { type Example, ResultsPage, type ResultsPageProps } from "./index";
import type { Run } from "./types";

const run = (raw: unknown) => raw as Run;
const show = (props: Partial<ResultsPageProps> & Run) => {
  const all = { onRun: vi.fn(async () => {}), onEdit: vi.fn(), ...props };
  return { ...all, ...render(<ResultsPage {...all} />) };
};

describe("ResultsPage", () => {
  it("顯示結論、假設值和學習用途的提醒", () => {
    show({ ...run(flooded), scenario: "drainage" });
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("3 號人孔");
    expect(screen.getByText(/等 2 處沒鋪水泥的地方|「上游社區」等 2 處/)).toBeTruthy();
    expect(screen.getByText(/不能當作工程設計或防災依據/)).toBeTruthy();
  });

  it("範例的修改排在前面，按下去就用改好的專案重算", async () => {
    const example = examples.find((e) => e.id === "urban") as unknown as Example;
    const { onRun } = show({ ...run(flooded), example });
    await userEvent.click(screen.getByRole("button", { name: /3 號水管加粗到 50 公分/ }));
    const [project, options] = (onRun as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(project.model.conduits[2].shape.diameter_m).toBe(0.5);
    expect(options).toEqual({ baseline: null, resizePond: false });
  });

  it("改過範例後不再顯示原本的觀察步驟，看上一次時又會出現", async () => {
    const example = examples.find((e) => e.id === "urban") as unknown as Example;
    const original = { ...run(flooded), project: exampleProject(example) };
    const changed = structuredClone(original.project);
    if (changed.model.type === "urban") changed.model.conduits[2].shape = { type: "circle", diameter_m: 0.5 };
    show({ ...run(dry), project: changed, previous: original, example });
    expect(screen.queryByText(/最後一段只有 40 公分/)).toBeNull();
    expect(screen.getByText(/由最窄的那一段決定/)).toBeTruthy();
    await userEvent.click(screen.getByRole("radio", { name: "看上一次" }));
    expect(screen.getByText(/最後一段只有 40 公分/)).toBeTruthy();
  });

  it("可以看上一次的結果，收到新結果會回到這一次", async () => {
    const page = show({ ...run(dry), previous: run(flooded) });
    const title = () => screen.getByRole("heading", { level: 1 }).textContent;
    expect(title()).toContain("沒有人孔冒水");
    await userEvent.click(screen.getByRole("radio", { name: "看上一次" }));
    expect(title()).toContain("開始冒水");
    expect(screen.queryByRole("region", { name: "改改看" })).toBeNull();
    page.rerender(
      <ResultsPage {...run(structuredClone(dry))} previous={run(flooded)} onRun={page.onRun} onEdit={page.onEdit} />,
    );
    expect(title()).toContain("沒有人孔冒水");
  });

  it("滯洪池一直顯示沒有安全餘裕的提醒，換雨時連開發前一起重算", async () => {
    const { onRun } = show({ ...run(sized), baseline: run(before), scenario: "pond" });
    expect(screen.getByText(/沒有安全餘裕/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "換成大豪雨" }));
    const [, options] = (onRun as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(options.baseline.model.rain.label).toBe("大豪雨");
  });

  it("算不出來時說明原因，可以跳到有問題的物件", async () => {
    const target = { kind: "conduit" as const, id: "P3", field: "shape" };
    const { onEdit } = show({
      project: run(flooded).project,
      result: {
        ...run(flooded).result,
        status: "failed",
        data: null,
        issues: [{ severity: "error", code: "x.y", message: "水管太粗。", fix: "請改細。", target }],
      },
    });
    expect(screen.getByText("水管太粗。")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "去修改" }));
    expect(onEdit).toHaveBeenCalledWith(target);
  });

  it("存成 CSV，存檔失敗會說明原因", async () => {
    const save_export = vi.fn(async (_name: string, _data: string): Promise<string | null> => "C:\\結果.csv");
    setApi({ save_export });
    show(run(flooded));
    const card = within(screen.getByRole("heading", { name: "詳細數字" }).closest("section")!);
    await userEvent.click(card.getByRole("button", { name: "存成 CSV" }));
    await screen.findByText(/已經存到/);
    const [name, data] = save_export.mock.calls[0];
    expect(name).toMatch(/\.csv$/);
    const text = new TextDecoder().decode(Uint8Array.from(atob(data), (c) => c.charCodeAt(0)));
    expect(text).toContain("3 號人孔,1.5,1.5,73.7,78.9");

    save_export.mockRejectedValue(Object.assign(new Error("無法存檔。"), { name: "UserError" }));
    await userEvent.click(card.getByRole("button", { name: "存成 CSV" }));
    await waitFor(() => expect(screen.getByText("無法存檔。")).toBeTruthy());
  });

  describe("和 HEC-RAS 比一比", () => {
    const ras = (shift_m: number, at = 1) => {
      const copy = structuredClone(run(riverOk));
      copy.result.engine_id = "hec-ras";
      const data = copy.result.data as { profiles: { sections: { water_level_m: number }[] }[] };
      data.profiles[0].sections[at].water_level_m += shift_m;
      return copy;
    };

    it("沒有裝 HEC-RAS 就不出現", () => {
      show(run(riverOk));
      expect(screen.queryByRole("region", { name: "和 HEC-RAS 比一比" })).toBeNull();
    });

    it("按下去就請 HEC-RAS 計算", async () => {
      const onRun = vi.fn();
      show({ ...run(riverOk), hecRas: { run: null, onRun } });
      await userEvent.click(screen.getByRole("button", { name: "用 HEC-RAS 計算" }));
      expect(onRun).toHaveBeenCalledOnce();
    });

    it("算完把 HEC-RAS 的水位疊在圖上，並說出最多差多少", () => {
      show({ ...run(riverOk), hecRas: { run: ras(-0.03), onRun: vi.fn() } });
      const card = within(screen.getByRole("region", { name: "和 HEC-RAS 比一比" }));
      expect(card.getByText(/水位最多差 3 公分，在斷面 2/)).toBeTruthy();
      expect(card.queryByRole("button", { name: "用 HEC-RAS 計算" })).toBeNull();
      expect(screen.getAllByText("HEC-RAS 的水位").length).toBeGreaterThan(0);
    });

    it("差不到 1 公分時直接說幾乎一樣", () => {
      show({ ...run(riverOk), hecRas: { run: ras(0.004), onRun: vi.fn() } });
      expect(screen.getByText(/各斷面的水位都差不到 1 公分。/)).toBeTruthy();
    });

    it("HEC-RAS 算不出來時說明原因，可以再試一次", () => {
      const failed = {
        project: run(riverOk).project,
        result: {
          ...run(riverOk).result,
          status: "failed" as const,
          data: null,
          issues: [{ severity: "error" as const, code: "hecras.timeout", message: "HEC-RAS 一直沒有回應。", fix: "請先開一次 HEC-RAS。", target: null }],
        },
      };
      show({ ...run(riverOk), hecRas: { run: failed, onRun: vi.fn() } });
      expect(screen.getByText("HEC-RAS 一直沒有回應。")).toBeTruthy();
      expect(screen.getByRole("button", { name: "用 HEC-RAS 計算" })).toBeTruthy();
    });
  });
});
