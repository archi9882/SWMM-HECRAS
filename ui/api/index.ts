// 畫面呼叫 Python 的唯一入口。元件用 await getApi()，測試用 setApi() 換成假的。

import type { AppApi } from "../../app/api";

export type { AppApi, AppInfo, EngineId, RecentProject } from "../../app/api";

let current: Promise<AppApi> | null = null;

export function getApi(): Promise<AppApi> {
  current ??= connect();
  return current;
}

export function setApi(api: Partial<AppApi> | null): void {
  current = api && Promise.resolve(api as AppApi);
}

/** 可以直接給使用者看的錯誤文字。意外的錯誤只寫進主控台。 */
export function messageOf(error: unknown): string {
  const { name, message } = (error ?? {}) as Partial<Error>;
  if ((name === "UserError" || name === "ProjectFileError") && message) return message;
  console.error(error);
  return "發生意外的錯誤，請再試一次。";
}

function connect(): Promise<AppApi> {
  const desktop = new Promise<AppApi>((resolve) => {
    // pywebview 先放一個空的 api，載入完才補上功能並發出事件，程式剛開時可能拿到空的
    if ("app_info" in (window.pywebview?.api ?? {})) resolve(window.pywebview.api);
    else
      window.addEventListener("pywebviewready", () => resolve(window.pywebview.api), {
        once: true,
      });
  });
  return import.meta.env.DEV ? Promise.race([desktop, devServer()]) : desktop;
}

/** 只在開發時使用，見 dev/server.py。連不上時不回應，讓桌面視窗有機會接手。 */
async function devServer(): Promise<AppApi> {
  const call = async (name: string, args: unknown[]) => {
    const response = await fetch(`/api/${name}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(args),
    });
    const body = await response.json();
    if (!response.ok) throw Object.assign(new Error(body.message), { name: body.name });
    return body;
  };
  try {
    await call("app_info", []);
  } catch {
    console.warn("沒有連到計算功能。請另外執行 npm run api。");
    return new Promise(() => {});
  }
  return new Proxy({} as AppApi, {
    // Promise 會檢查 then，不能把它當成功能名稱
    get: (_, name) =>
      name === "then" ? undefined : (...args: unknown[]) => call(String(name), args),
  });
}
