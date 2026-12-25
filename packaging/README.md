# 安裝檔

```
uv run --group packaging python packaging/build.py
```

需要 Windows、Node.js 和 [Inno Setup 6](https://jrsoftware.org/isdl.php)，做好的安裝檔在 `dist/`。GitHub 每次更新也會自動製作並測試，可在 Actions 的 installer 頁下載。

- **改名或改版**：只改 `app/branding.py`。檔名、安裝資料夾和 `installer.iss` 的 `AppId` 不隨名稱變動，改名後仍能直接更新舊版。
- **WebView2**：Windows 11 內建。缺少時，安裝檔會從微軟下載；下載失敗時照常裝完，之後開啟程式會再提醒。
- **Visual C++ 元件**：SWMM 需要 `vcomp140.dll`，套件沒有附。`build.py` 會確認這類檔案都已包進去，缺少就停止。
- **權限**：裝在使用者自己的資料夾，不需要系統管理員。
- **沒有數位簽章**：第一次執行時，Windows 可能顯示「已保護您的電腦」，要按「其他資訊」再按「仍要執行」。

`tests/e2e/test_installer.ps1` 會在 GitHub 的 Windows 上移除 WebView2、安裝到含中文的路徑、斷網操作四個情境，再更新和移除。`tests/e2e/test_app_flow.py` 測畫面流程、中文檔名，並用官方 SWMM 5.2.4 重算匯出的模型。執行方式見 `tests/e2e/conftest.py`。
