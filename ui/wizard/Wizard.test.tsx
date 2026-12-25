import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { setApi } from "../api";
import { getScenario } from "./content";
import { Wizard } from "./Wizard";

function start(scenarioId: string) {
  const onDone = vi.fn();
  const onExit = vi.fn();
  render(<Wizard scenarioId={scenarioId} onDone={onDone} onExit={onExit} />);
  return { user: userEvent.setup(), onDone, onExit };
}

const button = (name: string | RegExp) => screen.getByRole("button", { name });

async function skipAll(user: ReturnType<typeof userEvent.setup>, scenarioId: string) {
  for (const _ of getScenario(scenarioId).questions) await user.click(button("我不知道"));
}

test("全部按「我不知道」就能畫出模型", async () => {
  setApi({ check: async () => [], run_progress: async () => 0 });
  const { user, onDone } = start("channel");
  await skipAll(user, "channel");
  await user.click(button("畫出我的模型"));
  await waitFor(() => expect(onDone).toHaveBeenCalledOnce());
  const outcome = onDone.mock.calls[0]![0];
  expect(outcome.scenarioId).toBe("channel");
  expect(outcome.baseline.label).toBe("改善前");
});

test("數字題填完才能到下一題，回來時答案還在", async () => {
  const { user } = start("drainage");
  expect(button("下一題")).toHaveProperty("disabled", true);
  await user.type(screen.getByLabelText("面積"), "2.5{Enter}");
  expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("占幾成");
  await user.click(button("上一步"));
  expect(screen.getByLabelText<HTMLInputElement>("面積").value).toBe("2.5");
});

test("只填一半的題目不算答完", async () => {
  const { user } = start("drainage");
  await user.click(button(/^4/));
  await user.type(screen.getByLabelText("段數"), "3");
  expect(button("下一題")).toHaveProperty("disabled", true);
  expect(button(/^4/).textContent).toContain("還沒回答");
});

test("檢查有錯時說明原因，並能回到那一題", async () => {
  setApi({
    check: async () => [
      {
        severity: "error",
        code: "x",
        message: "水管太粗。",
        fix: "改細。",
        target: { kind: "conduit", id: "P1", field: "shape" },
      },
    ],
    run_progress: async () => 0,
  });
  const { user, onDone } = start("drainage");
  await skipAll(user, "drainage");
  await user.click(button("畫出我的模型"));
  await screen.findByText("水管太粗。");
  expect(onDone).not.toHaveBeenCalled();
  await user.click(button("去改這題"));
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("水管多粗？");
});

test("滯洪池用開發前的尖峰當上限，取消後可以再按一次", async () => {
  const data = { type: "urban", times_s: [0, 60], catchments: [{ runoff_cms: [0.02, 0.05] }] };
  const size_pond = vi.fn().mockResolvedValue(null);
  setApi({
    check: async () => [],
    run: async () => ({ status: "ok", issues: [], data }) as never,
    size_pond,
    run_progress: async () => 0,
  });
  const { user, onDone } = start("pond");
  await skipAll(user, "pond");
  await user.click(button("畫出我的模型"));
  await waitFor(() => expect(size_pond).toHaveBeenCalled());
  expect(size_pond.mock.calls[0]!.slice(1)).toEqual(["S1", 0.05]);
  await waitFor(() => expect(button("畫出我的模型")).toHaveProperty("disabled", false));
  expect(onDone).not.toHaveBeenCalled();
});

test("已經有答案時，離開前先確認", async () => {
  const { user, onExit } = start("pond");
  await user.click(button("我不知道"));
  await user.click(button(/蓋房子/));
  expect(onExit).not.toHaveBeenCalled();
  await user.click(button("離開"));
  expect(onExit).toHaveBeenCalledOnce();
});
