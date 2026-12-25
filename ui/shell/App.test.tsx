import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import type { Issue, Project, RunResult } from "../../contracts/generated/contracts";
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
  save_project: async (project: Project, path?: string) => {
    saved.push(project);
    return path ?? "/tmp/a.hydro";
  },
};

beforeEach(() => {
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
