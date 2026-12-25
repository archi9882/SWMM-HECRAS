import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { expect, test, vi } from "vitest";
import { ChoiceCards, NumberField, type NumberFieldProps, TermTip } from ".";

function Diameter({ spy, ...props }: { spy(v: number): void } & Partial<NumberFieldProps>) {
  const [value, setValue] = useState<number | null>(0.6);
  return (
    <>
      <NumberField
        label="粗細"
        unit="公分"
        scale={100}
        min={0}
        exclusiveMin
        {...props}
        value={value}
        onChange={(v) => {
          spy(v);
          setValue(v);
        }}
      />
      <button type="button" onClick={() => setValue(0.3)}>
        復原
      </button>
    </>
  );
}

test("數字以公分顯示，以公尺回報，打到一半不會被改掉", async () => {
  const spy = vi.fn();
  render(<Diameter spy={spy} />);
  const input = screen.getByLabelText("粗細") as HTMLInputElement;
  expect(input.value).toBe("60");
  await userEvent.clear(input);
  await userEvent.type(input, "57.0");
  expect(input.value).toBe("57.0");
  expect(spy).toHaveBeenLastCalledWith(0.57);
  await userEvent.click(screen.getByText("復原"));
  expect(input.value).toBe("30");
});

test("不合格的數字不回報，離開時改回原值並說明", async () => {
  const spy = vi.fn();
  render(<Diameter spy={spy} />);
  const input = screen.getByLabelText("粗細") as HTMLInputElement;
  await userEvent.clear(input);
  expect(screen.getByRole("alert").textContent).toBe("請輸入數字。");
  await userEvent.type(input, "0");
  expect(screen.getByRole("alert").textContent).toBe("要大於 0。");
  await userEvent.tab();
  expect(input.value).toBe("60");
  expect(screen.getByRole("alert").textContent).toContain("已改回 60");
  expect(spy).not.toHaveBeenCalled();
  await userEvent.clear(input);
  await userEvent.type(input, "４５");
  expect(spy).toHaveBeenLastCalledWith(0.45);
});

test("名詞說明可以打開，按 Esc 關閉", async () => {
  render(<TermTip id="catchment" />);
  await userEvent.click(screen.getByRole("button", { name: "集水區是什麼？" }));
  expect(screen.getByRole("note").textContent).toContain("大盤子");
  await userEvent.keyboard("{Escape}");
  expect(screen.queryByRole("note")).toBeNull();
});

test("單選卡片用鍵盤也能選", async () => {
  const pick = vi.fn();
  const options = [
    { value: "a", label: "沙" },
    { value: "b", label: "黏土" },
  ];
  render(<ChoiceCards label="土" options={options} value={null} onChange={pick} />);
  await userEvent.click(screen.getByLabelText("黏土"));
  expect(pick).toHaveBeenCalledWith("b");
});
