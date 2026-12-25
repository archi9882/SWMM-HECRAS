# 共同格式

所有資料夾之間只透過這裡的格式溝通。格式以 Python 定義為準，TypeScript 型別由它自動產生。

| 檔案 | 內容 |
| --- | --- |
| `project.py` | 專案檔：都市排水與河道淹水兩種模型、讀檔與存檔 |
| `results.py` | 計算結果 `RunResult` |
| `issues.py` | 檢查與計算發現的問題，含白話說明與所在物件 |
| `engine.py` | 計算引擎介面 `Engine` 與匯出介面 `Exporter` |
| `validate.py` | 與引擎無關的檢查 `check_project` |
| `generated/contracts.ts` | 給畫面用的型別，不要手改 |
| `samples/` | 每個功能一份專案檔與一份結果，畫面開發先用這些 |

## 規則

- **單位**寫在欄位名稱結尾，全部公制：`_m`、`_ha`、`_cms`（每秒立方公尺）、`_pct`（0 到 100）、`_s`。`slope` 是比值，0.002 代表 0.2%。
- **河道方向**：斷面由上游排到下游，`station_m` 是到最下游的距離。左右以面向下游為準，斷面點由左到右。
- **滯洪池**：`ponds` 是節點，池壁垂直，容量是 `area_m2` 乘 `depth_m`。水由 `orifices`（放流孔）或水管流出，溢出池頂的水算在該節點的 `flooding_cms`。節點編號不可重複，水管和放流孔的編號也不可重複。
- **失敗**：算不出可信的答案時回傳 `status="failed"` 和至少一個 `error`，不附結果。`error` 與 `warning` 的文字會直接給使用者看，要用白話。
- **假設值**：使用者選「我不知道」時，把欄位位置和說明記在 `Project.assumptions`。使用者之後改了那個值，就要移除該筆。
- **輸入不變**：引擎不可修改收到的 `project`。

## 實作一個計算引擎

在自己的資料夾提供一個不需參數的 `create_engine()`，程式會依下表載入。`engine/` 和 `bridge/` 本身不放 `__init__.py`，避免不同工作改到同一個檔案。

| 模組 | `EngineInfo.id` | 結果 |
| --- | --- | --- |
| `engine.urban` | `swmm` | `UrbanResult` |
| `engine.river` | `river-steady` | `RiverSteadyResult` |
| `bridge.hecras` | `hec-ras` | `RiverSteadyResult` |

測試放在自己資料夾的 `tests/`，執行 `uv run pytest` 會一起跑。

## 修改格式

1. 修改 `contracts/*.py`，再執行 `uv run python -m contracts.generate`。
2. 新增有預設值的欄位，或新增一種帶 `tag` 的選項時，舊檔仍可開啟。改名、刪除或改變意義則需要提高 `SCHEMA_VERSION` 並寫轉換程式。
3. 先通知所有討論串再合併。

新版軟體存的檔案若用到新欄位，舊版軟體會說明無法開啟，不會默默丟掉資料。

## 之後的擴充位置

依序加入不定量流、橋梁與涵洞、二維淹水。目前都還沒有定義。

| 階段 | 加在哪裡 |
| --- | --- |
| 不定量流 | `RiverModel.flow` 多一種選項 `UnsteadyFlow`，`RunResult.data` 多一種有時間序列的結果 |
| 橋梁與涵洞 | `Reach` 多一個預設為空的 `structures` 清單 |
| 二維淹水 | `Project.model` 多一種選項，`RunResult.data` 多一種網格結果 |

## 範例資料的來源

- **都市排水**：用 swmm-toolkit 0.17.0（SWMM 5.2.4）實際算出，入滲採暫定參數。
- **河道淹水**：用一次性的標準步推法試算，尚未和 HEC-RAS 比對，不能當成引擎的驗證答案。
