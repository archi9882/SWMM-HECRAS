import { afterEach, expect, test } from "vitest";
import { getApi, setApi } from ".";

afterEach(() => {
  setApi(null);
  delete (window as Partial<Window>).pywebview;
});

test("waits for pywebview to fill in the functions", async () => {
  // 程式剛開時 pywebview 只放了空的 api
  window.pywebview = { api: {} } as Window["pywebview"];
  let resolved = false;
  const api = getApi().then((value) => {
    resolved = true;
    return value;
  });
  await Promise.resolve();
  expect(resolved).toBe(false);

  const ready = { app_info: async () => ({ name: "水文小教室" }) };
  window.pywebview = { api: ready } as unknown as Window["pywebview"];
  window.dispatchEvent(new Event("pywebviewready"));
  expect(await api).toBe(ready);
});

test("uses functions that are already there", async () => {
  const ready = { app_info: async () => ({ name: "水文小教室" }) };
  window.pywebview = { api: ready } as unknown as Window["pywebview"];
  expect(await getApi()).toBe(ready);
});
