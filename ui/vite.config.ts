import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  // 程式從本機檔案或內建伺服器載入，路徑必須是相對的
  base: "./",
  server: {
    port: 5173,
    strictPort: true,
    // contracts/ 與 content/ 在上一層
    fs: { allow: [".."] },
    // 一般瀏覽器沒有 pywebview，改連 dev/server.py
    proxy: { "/api/": "http://127.0.0.1:8765" },
  },
  build: { target: "chrome111", chunkSizeWarningLimit: 1000 },
  test: { environment: "jsdom", setupFiles: ["./dev/test-setup.ts"], restoreMocks: true },
});
