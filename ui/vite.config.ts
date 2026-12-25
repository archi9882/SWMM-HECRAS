import react from "@vitejs/plugin-react";
import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";

/** 字型套件同時附 woff 與 woff2。只留 woff2，安裝檔少一半的字型。 */
const woff2Only: Plugin = {
  name: "woff2-only",
  enforce: "pre",
  transform: (code, id) =>
    id.includes("@fontsource") ? code.replace(/, url\([^)]*\.woff\) format\('woff'\)/g, "") : null,
};

export default defineConfig({
  plugins: [react(), woff2Only],
  // 程式從本機檔案或內建伺服器載入，路徑必須是相對的
  base: "./",
  server: {
    port: 5173,
    strictPort: true,
    // contracts/ 與 content/ 在上一層
    fs: { allow: [".."] },
    // 一般瀏覽器沒有 pywebview，改連 dev/server.py
    // 只轉送功能名稱，ui/api/ 裡的程式檔要照常載入
    proxy: { "^/api/\\w+$": "http://127.0.0.1:8765" },
  },
  build: { target: "chrome111", chunkSizeWarningLimit: 1000 },
  test: { environment: "jsdom", setupFiles: ["./dev/test-setup.ts"], restoreMocks: true },
});
