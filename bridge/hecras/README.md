# HEC-RAS 銜接

把河道模型寫成 HEC-RAS 專案、呼叫使用者安裝的 HEC-RAS 計算、讀回水位。對外是 `create_engine()`，同時實作 `Engine` 與 `Exporter`。

**目前狀態**：檔案格式已對照 HEC 隨 7.0.2 發布的範例專案，流程用假的 `Ras.exe` 測過。還沒有在真的 HEC-RAS 上執行過。

## 做法

| 步驟 | 檔案 | 說明 |
| --- | --- | --- |
| 寫專案 | `writer.py` | 從零寫出 `.prj`、`.g01`、`.f01`、`.p01`，公制單位 |
| 找安裝 | `install.py` | 讀登錄檔與 Program Files，需要 6.0 以上 |
| 計算 | `runner.py` | 執行 `Ras.exe -c 專案 計畫`，逾時或取消時只結束自己啟動的程式 |
| 讀結果 | `results.py` | 用 h5py 讀 `.p01.hdf`；斷面或流量對不上就回報失敗 |

- **不用 COM 介面**：COM 名稱每一版不同，ras-commander 0.128.0 的對照表只到 7.0，沒有 7.0.2。命令列不受影響。
- **不用 ras-commander**：它會帶進大量地理資料套件，和輕量的目標衝突。這裡只多用 h5py。
- **每個專案只放一個計畫**：7.0.2 的命令列會忽略指定的計畫，把專案內全部計畫都算一次。
- **一律用混合流**：上游邊界用臨界水深，緩流和急流都能算。測試包的第 4 項會確認緩流河道不受影響。

## 限制

- 一條河段，每個斷面最多 500 點。
- 岸外地比岸頂低時，HEC-RAS 會讓水在淹過岸頂之前就流進去，因為我們沒有寫入堤防設定。

## 在 Windows 上實測

```
uv run python -m bridge.hecras.testkit.build hecras-test.zip
uv run python -m bridge.hecras.testkit.report hecras-result-日期.zip
```

第一行產生測試包。在裝有 HEC-RAS 的電腦上解壓縮，按兩下 `run-test.bat`，會得到結果檔。第二行檢查結果檔。要和自己的河道引擎比對時，用同一批案例（`testkit/cases.py`）。
