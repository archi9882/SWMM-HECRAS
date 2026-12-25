# 在拋棄式的 Windows 上測試安裝檔：缺少 WebView2、安裝、斷網使用、移除。
# 會移除系統的 WebView2 並加防火牆規則，不要在自己的電腦上執行。

param([Parameter(Mandatory)][string]$Installer)

$ErrorActionPreference = 'Stop'
if ($env:CI -ne 'true') { throw '這個測試會改動系統，只能在 CI 執行' }

$maxInstallerMB = 40
$maxStartSeconds = 15

$root = Resolve-Path "$PSScriptRoot/../.."
$examples = "$root/content/examples/urban.project.json", "$root/content/examples/river.project.json"
$work = Join-Path $env:RUNNER_TEMP '測試 使用者'
$app = Join-Path $work 'hydro'
New-Item -ItemType Directory -Force "$work/temp" | Out-Null
# 使用者名稱是中文時，暫存資料夾也會含中文
$env:TEMP = $env:TMP = "$work\temp"

function Assert($condition, $message) {
    if (-not $condition) { throw "沒通過：$message" }
    Write-Host "通過：$message"
}

function Get-WebView2 {
    $client = 'Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}'
    foreach ($key in "HKLM:\SOFTWARE\WOW6432Node\$client", "HKCU:\Software\$client") {
        $version = (Get-ItemProperty $key -ErrorAction SilentlyContinue).pv
        if ($version -and $version -ne '0.0.0.0') { return $version }
    }
}

function Invoke-Installer($path, [string[]]$options) {
    $process = Start-Process $path $options -PassThru -Wait
    Assert ($process.ExitCode -eq 0) "$(Split-Path $path -Leaf) 正常結束（$($process.ExitCode)）"
}

function Install {
    Invoke-Installer $Installer '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART',
        "/LOG=`"$work\install.log`"", "/DIR=`"$app`""
}

# 開啟程式並計算兩個範例，回傳結束代碼與開啟秒數
function Invoke-App {
    $out = "$work\out.txt"; $err = "$work\err.txt"
    $arguments = @('--smoke-test') + ($examples | ForEach-Object { "`"$_`"" })
    $started = [DateTimeOffset]::UtcNow
    $process = Start-Process "$app\hydro.exe" $arguments -PassThru `
        -RedirectStandardOutput $out -RedirectStandardError $err
    if (-not $process.WaitForExit(180000)) { $process.Kill(); throw '程式沒有自動關閉' }
    Get-Content $out, $err -Encoding utf8 | Out-Host
    $seconds = $null
    if ((Get-Content $out -Raw) -match 'loaded_at=([\d.]+)') {
        $seconds = [math]::Round([double]$Matches[1] - $started.ToUnixTimeMilliseconds() / 1000, 1)
    }
    @{ Code = $process.ExitCode; Seconds = $seconds }
}

Write-Host '== 安裝檔大小'
$size = [math]::Round((Get-Item $Installer).Length / 1MB, 1)
Assert ($size -le $maxInstallerMB) "安裝檔 $size MB，不超過 $maxInstallerMB MB"

Write-Host '== 沒有 WebView2 的電腦'
$setup = Get-Item 'C:\Program Files (x86)\Microsoft\EdgeWebView\Application\*\Installer\setup.exe'
if ($setup) {
    Start-Process $setup[0].FullName '--uninstall --msedgewebview --system-level --force-uninstall' -Wait
}
Assert (-not (Get-WebView2)) '已移除 WebView2'
Install
Assert (Get-WebView2) "安裝檔補上了 WebView2 $(Get-WebView2)"

Write-Host '== 斷網使用'
$curl = "$work\curl.exe"
Copy-Item "$env:SystemRoot\System32\curl.exe" $curl
Set-NetFirewallProfile -All -Enabled True
$browser = Get-Item 'C:\Program Files (x86)\Microsoft\EdgeWebView\Application\*\msedgewebview2.exe',
    "$env:LOCALAPPDATA\Microsoft\EdgeWebView\Application\*\msedgewebview2.exe" -ErrorAction SilentlyContinue
Assert $browser '找到 WebView2 的執行檔'
foreach ($program in @($curl, "$app\hydro.exe") + $browser.FullName) {
    New-NetFirewallRule -DisplayName "hydro-e2e" -Direction Outbound -Action Block -Program $program | Out-Null
}
& $curl -s -o NUL --max-time 10 https://www.microsoft.com
Assert ($LASTEXITCODE -ne 0) '防火牆確實擋住了網路'
$first = Invoke-App
Assert ($first.Code -eq 0) "離線時能開啟，兩個範例都算得出來（第一次開啟 $($first.Seconds) 秒）"
$second = Invoke-App
Assert ($second.Code -eq 0 -and $second.Seconds -le $maxStartSeconds) `
    "再次開啟 $($second.Seconds) 秒，不超過 $maxStartSeconds 秒"

# 開著正式程式，由 Playwright 從外面操作畫面，把四個情境走一遍
$env:HYDRO_DEBUG_PORT = '9333'
$running = Start-Process "$app\hydro.exe" -PassThru
$env:HYDRO_DEBUG_PORT = $null
$env:HYDRO_CDP = 'http://127.0.0.1:9333'
$ready = $false
for ($i = 0; $i -lt 60 -and -not $ready; $i++) {
    try { Invoke-RestMethod "$env:HYDRO_CDP/json/version" | Out-Null; $ready = $true }
    catch { Start-Sleep 1 }
}
Assert $ready '可以從外面連到正式程式的畫面'
uv run --no-sync pytest "$root/tests/e2e" -m installed -rA --tb=short -q | Out-Host
$scenarios = $LASTEXITCODE
$env:HYDRO_CDP = $null
$running | Stop-Process
$running.WaitForExit()
Assert ($scenarios -eq 0) '離線時四個情境全部按「我不知道」都有結果，兩個範例能改了再算'
Remove-NetFirewallRule -DisplayName 'hydro-e2e'

Write-Host '== 覆蓋安裝'
Set-Content "$app\_internal\old.txt" '舊版留下的檔案'
Install
Assert (-not (Test-Path "$app\_internal\old.txt")) '更新時會清掉舊版的檔案'
Assert ((Invoke-App).Code -eq 0) '更新後能開啟'

Write-Host '== 移除'
Invoke-Installer "$app\unins000.exe" '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART'
# 移除程式會先複製自己再執行，主程式結束後還要一點時間
for ($i = 0; $i -lt 30 -and (Test-Path $app); $i++) { Start-Sleep 1 }
Assert (-not (Test-Path $app)) '程式資料夾已清空'

if ($env:GITHUB_STEP_SUMMARY) {
    "安裝檔 $size MB，第一次開啟 $($first.Seconds) 秒，再次開啟 $($second.Seconds) 秒" |
        Add-Content $env:GITHUB_STEP_SUMMARY
}

# 故意讓 curl 連線失敗過，不明寫的話，GitHub 會拿它的錯誤代碼當作整個測試的結果
exit 0
