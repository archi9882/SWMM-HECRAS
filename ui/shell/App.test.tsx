import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import type { Issue, Project, RunResult, SwmmModel } from "../../contracts/generated/contracts";
import { type AppApi, setApi } from "../api";
import { App } from "./App";

const missing: Issue = {
  severity: "error",
  code: "model.no_path_to_outfall",
  message: "「3 號人孔」的水流不到任何出口。",
  fix: "請往下游接到出口。",
  target: { kind: "junction", id: "J3", field: null },
};

let issues: Issue[];
let saved: Project[];
const api = {
  app_info: async () => ({ name: "測試", version: "0" }),
  recent_projects: async () => [],
  set_unsaved: vi.fn(async () => {}),
  run_progress: async () => 0,
  check: async () => issues,
  run: async (_: Project, engine: string) =>
    ({ engine, status: "failed", issues, elapsed_s: 0, data: null }) as unknown as RunResult,
  to_advanced: vi.fn(async (project: Project) => advancedOf(project)),
  open_project: async () => ({
    path: null,
    project: advancedOf({ name: "外面的檔案" } as Project),
    notice: "這個檔案用到其他檔案：rain.dat。",
  }),
  save_project: async (project: Project, path?: string) => {
    saved.push(project);
    return path ?? "/tmp/a.hydro";
  },
};

const swmm: SwmmModel = {
  type: "swmm",
  encoding: "utf-8",
  sections: [
    { name: "OPTIONS", rows: [{ values: ["FLOW_UNITS", "CMS"], comment: null }] },
    {
      name: "JUNCTIONS",
      rows: [
        { values: [], comment: ";Name Elevation MaxDepth" },
        { values: ["J1", "10", "2"], comment: null },
        { values: ["J2", "9", "2"], comment: null },
      ],
    },
    { name: "CONDUITS", rows: [{ values: ["C1", "J1", "J2", "100"], comment: null }] },
    {
      name: "COORDINATES",
      rows: [
        { values: ["J1", "0", "0"], comment: null },
        { values: ["J2", "100", "50"], comment: null },
      ],
    },
  ],
};

const advancedOf = (project: Project): Project =>
  ({ ...project, name: `${project.name}（進階）`, model: swmm }) as Project;

beforeEach(() => {
  api.to_advanced.mockClear();
  issues = [missing];
  saved = [];
  setApi(api as unknown as Partial<AppApi>);
});

const click = (name: string | RegExp) => userEvent.click(screen.getByRole("button", { name }));

const objectName = () => screen.getByRole<HTMLInputElement>("textbox", { name: "名稱" }).value;

/** 打開範例。計算失敗時會停在畫布上。 */
async function openExample() {
  render(<App />);
  await click(/排水溝夠不夠用/);
  await click(/第一次用/);
  await screen.findByText(missing.message);
}

test("計算發現問題時，選到有問題的物件，改好後訊息自己消失", async () => {
  await openExample();
  expect(objectName()).toBe("3 號人孔");

  await click("人孔：1 號人孔");
  await click("帶我去");
  expect(objectName()).toBe("3 號人孔");

  issues = [];
  await userEvent.type(screen.getByRole("textbox", { name: "名稱" }), "x");
  await waitFor(() => expect(screen.queryByText(missing.message)).toBeNull());
});

test("刪除後可以復原和重做", async () => {
  await openExample();
  await click("刪除這個人孔");
  expect(screen.queryByRole("button", { name: "人孔：3 號人孔" })).toBeNull();
  await click("復原");
  expect(screen.getByRole("button", { name: "人孔：3 號人孔" })).toBeTruthy();
  await userEvent.keyboard("{Control>}y{/Control}");
  expect(screen.queryByRole("button", { name: "人孔：3 號人孔" })).toBeNull();
});

test("有修改時回首頁會先問要不要存檔，存完才離開", async () => {
  await openExample();
  await userEvent.type(screen.getByRole("textbox", { name: "專案名稱" }), "二");
  await waitFor(() => expect(api.set_unsaved).toHaveBeenLastCalledWith(true));

  await userEvent.click(screen.getByTitle("回首頁"));
  await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "存檔" }));
  expect(await screen.findByText("你想知道什麼？")).toBeTruthy();
  expect(saved.map((project) => project.name)).toEqual([expect.stringMatching(/二$/)]);
});

test("進階模式按鈕把專案轉成完整的 SWMM 模型，再按一次回到新手模式", async () => {
  await openExample();
  await click("進階模式");
  expect(await screen.findByRole("navigation", { name: "模型段落" })).toBeTruthy();
  expect(document.documentElement.dataset.mode).toBe("advanced");
  expect(screen.getByRole("textbox", { name: "專案名稱" })).toHaveProperty(
    "value",
    expect.stringMatching(/（進階）$/),
  );
  // 欄位名稱來自手冊附錄 D 的對照，中文附英文原名
  expect(screen.getByRole("columnheader", { name: "底部高程 Elev" })).toBeTruthy();
  expect(screen.queryByRole("navigation", { name: "步驟" })).toBeNull();
  expect(screen.getByText(/流量單位 CMS/)).toBeTruthy();

  await click("新手模式");
  expect(screen.getByRole("button", { name: "人孔：3 號人孔" })).toBeTruthy();
  expect(document.documentElement.dataset.mode).toBeUndefined();

  // 新手專案沒改過，沿用剛才的進階副本
  await click("進階模式");
  expect(await screen.findByRole("navigation", { name: "模型段落" })).toBeTruthy();
  expect(api.to_advanced).toHaveBeenCalledTimes(1);
});

test("直接開啟的 SWMM 檔沒有新手版本，並提示用到的外部檔案", async () => {
  render(<App />);
  await click("開啟檔案");
  expect(await screen.findByText(/rain\.dat/)).toBeTruthy();
  expect(screen.getByRole("navigation", { name: "模型段落" })).toBeTruthy();
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "新手模式" }).disabled).toBe(true);
});

test("進階模式可以改表格、復原，改名撞名時說明原因", async () => {
  await openExample();
  await click("進階模式");
  const elev = await screen.findByRole<HTMLInputElement>("textbox", { name: "第 1 行的底部高程" });
  expect(elev.value).toBe("10");
  await userEvent.clear(elev);
  await userEvent.type(elev, "12");
  expect(elev.value).toBe("12");
  await click("復原");
  expect(screen.getByRole<HTMLInputElement>("textbox", { name: "第 1 行的底部高程" }).value).toBe("10");

  const name = screen.getByRole<HTMLInputElement>("textbox", { name: "第 1 行的名稱" });
  await userEvent.clear(name);
  await userEvent.type(name, "J2{Enter}");
  expect(screen.getByRole("alert").textContent).toBe("已經有叫「J2」的同類元件了。");

  await click("新增一行");
  expect(screen.getByRole<HTMLInputElement>("textbox", { name: "第 3 行的名稱" }).value).toBe("J3");
});
