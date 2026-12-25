import { expect, test } from "vitest";
import { CsvError, decode, parseRain, parseSection } from "./csv";

test("斷面：略過標題，接受 Tab 與分號", () => {
  expect(parseSection("距離,高程\r\n0,14\r\n5,11\r\n10,14\r\n")).toEqual([
    { x_m: 0, z_m: 14 },
    { x_m: 5, z_m: 11 },
    { x_m: 10, z_m: 14 },
  ]);
  expect(parseSection("0\t1\n1;0\n2,1")).toHaveLength(3);
});

test("斷面：指出錯在哪一列", () => {
  expect(() => parseSection("x,z\n0,1\n1,abc\n2,1")).toThrow(/第 3 列/);
  expect(() => parseSection("0,1\n1,\n2,1")).toThrow(/第 2 列/);
  expect(() => parseSection("0,1\n3,0\n2,1")).toThrow(/由小到大/);
  expect(() => parseSection("0,1\n3,0")).toThrow(CsvError);
});

test("雨量：一欄、分鐘、時刻、日期", () => {
  expect(parseRain("雨量\n5\n10\n0", 10)).toEqual({
    type: "series",
    interval_min: 10,
    depths_mm: [5, 10, 0],
  });
  expect(parseRain("0,1\n15,2\n30,3", 60).interval_min).toBe(15);
  expect(parseRain("時間,雨量\n23:30,1\n00:00,2\n00:30,3", 60).interval_min).toBe(30);
  expect(parseRain("2026/12/31 23:00,1\n2027/1/1 00:00,2", 5).interval_min).toBe(60);
});

test("雨量：間隔不一樣或負值會說明", () => {
  expect(() => parseRain("0,1\n10,2\n30,3", 60)).toThrow(/間隔要一樣/);
  expect(() => parseRain("0,1\n10,-2\n20,3", 60)).toThrow(/第 2 列/);
  expect(() => parseRain("", 60)).toThrow(/沒有雨量/);
});

test("Big5 檔案", () => {
  // 「雨量」的 Big5 編碼
  expect(decode(new Uint8Array([0xab, 0x42, 0xb6, 0x71, 0x0a, 0x31]))).toBe("雨量\n1");
  expect(decode(new TextEncoder().encode("\ufeff雨量"))).toBe("雨量");
});
