# SWMM-HECRAS

給完全沒有背景的人用的繁體中文水文模擬軟體，一套程式包含「都市排水」和「河道淹水」兩個功能。

目前在開發共同基礎，還不能實際使用。內容見[規格書](docs/規格書.md)，資料格式見[共同格式](contracts/README.md)。

## 開發

需要 [uv](https://docs.astral.sh/uv/) 和 Python 3.12 以上。

```
uv sync                  # 安裝套件
uv run python -m app     # 開啟程式
uv run pytest            # 執行測試
uv run ruff check        # 檢查程式風格
uv run --group packaging python packaging/build.py  # 製作 Windows 安裝檔
```

- 在 Linux 開啟視窗，要改用 `uv run --with "pywebview[qt]" python -m app`。
- 開發畫面時，用 `uv run python -m app --url http://localhost:5173` 連到 Vite。
- 畫面建置到 `ui/dist/` 後，程式會自動改用它。畫面可呼叫的功能列在 `app/api.ts`。
