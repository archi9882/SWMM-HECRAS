# 畫面

React 與 TypeScript，用 Vite 建置到 `ui/dist/`，由桌面程式載入。

| 資料夾 | 內容 |
| --- | --- |
| `theme/` | 顏色、字型、圓角、間距。換風格只改 `tokens.css` |
| `components/` | 共用元件，從 `../components` 匯入 |
| `api/` | 呼叫 Python 的唯一入口 |
| `shell/` | 首頁、開檔存檔、流程切換、檢查與計算 |
| `canvas/` | 都市排水與河道的建模畫布 |
| `wizard/` | 情境問答 |
| `results/` | 結果頁 |

## 開發

```
npm ci
npm run api      # 視窗 1：讓瀏覽器也能用真正的計算引擎
npm run dev      # 視窗 2：開 http://localhost:5173
npm test
npm run build    # 含型別檢查
```

想在桌面視窗裡看，執行 `uv run python -m app --url http://localhost:5173`，不需要 `npm run api`。

## 規則

- 顏色、字級、圓角、間距一律用 `var(--…)`，不要寫死。圖面顏色用 `--draw-` 開頭的變數。
- 樣式寫在旁邊的 `*.module.css`。離線也要能用，所以不從網路載入字型或圖片。
- 名詞先寫白話，旁邊附專業名稱：`<NumberField label="水管有多粗" term="diameter" />`。說明取自 `content/terms.json`。
- 測試檔放在程式旁邊，命名為 `*.test.ts` 或 `*.test.tsx`。用 `setApi({...})` 換掉 Python。
