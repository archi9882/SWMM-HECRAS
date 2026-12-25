# 逐一計算測試專案，把結果包成一個 zip。不修改電腦上任何既有檔案，也不需要系統管理員權限。
param(
    [string]$RasExe = '',
    [string]$WorkRoot = '',
    [int]$TimeoutSec = 180,
    [switch]$Quiet
)
$ErrorActionPreference = 'Stop'
$kit = $PSScriptRoot
$manifest = Get-Content -LiteralPath (Join-Path $kit 'manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json

function Find-Ras {
    $found = @()
    foreach ($root in @(${env:ProgramFiles(x86)}, $env:ProgramFiles)) {
        if ($root) {
            $found += @(Get-ChildItem -Path (Join-Path $root 'HEC\HEC-RAS\*\Ras.exe') -ErrorAction SilentlyContinue)
        }
    }
    $exact = @($found | Where-Object { $_.Directory.Name -eq '7.0.2' })
    if ($exact.Count) { return $exact[0].FullName }
    $newer = @($found | Where-Object { $_.Directory.Name -match '^[6-9]\.' } | Sort-Object { $_.Directory.Name })
    if ($newer.Count) { return $newer[-1].FullName }
    return ''
}

function Select-Ras {
    Add-Type -AssemblyName System.Windows.Forms
    $dialog = New-Object System.Windows.Forms.OpenFileDialog
    $dialog.Title = '找不到 HEC-RAS，請選擇 Ras.exe'
    $dialog.Filter = 'HEC-RAS|Ras.exe'
    if ($dialog.ShowDialog() -eq 'OK') { return $dialog.FileName }
    return ''
}

function Get-Tree([int]$RootId, [datetime]$Since) {
    # 只列出由我們啟動的程式，不碰使用者自己開著的 HEC-RAS。
    $all = @(Get-CimInstance Win32_Process | Where-Object { $_.CreationDate -ge $Since })
    $ids = @($RootId)
    do {
        $count = $ids.Count
        $ids += @($all | Where-Object { $ids -contains $_.ParentProcessId -and $ids -notcontains $_.ProcessId } | ForEach-Object { [int]$_.ProcessId })
    } while ($ids.Count -gt $count)
    return $ids
}

if (-not $RasExe) { $RasExe = Find-Ras }
if (-not $RasExe -and -not $Quiet) { $RasExe = Select-Ras }
if (-not $RasExe) {
    Write-Host '找不到 HEC-RAS，測試沒有執行。' -ForegroundColor Red
    exit 2
}

# 用公用資料夾，路徑和結果裡就不會出現使用者名稱。
if (-not $WorkRoot) { $WorkRoot = $env:PUBLIC }
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$work = Join-Path $WorkRoot "hecras-test-$stamp"
New-Item -ItemType Directory -Path $work | Out-Null

Write-Host "使用 $RasExe"
Write-Host "共 $($manifest.cases.Count) 個測試，通常幾分鐘內完成。執行中可能會閃過 HEC-RAS 的視窗，請不要關掉。"
Write-Host '如果 HEC-RAS 跳出使用條款，請自己看過再決定要不要同意。'
Write-Host ''

$results = @()
$timeouts = 0
foreach ($case in $manifest.cases) {
    if ($timeouts -ge 2) {
        $results += [pscustomobject]@{ id = $case.id; state = 'skipped' }
        continue
    }
    Write-Host "[$($case.id)] $($case.question) " -NoNewline
    $folder = Join-Path $work $case.folder
    $record = [ordered]@{ id = $case.id; state = 'error'; exit = $null; seconds = 0; windows = @(); error = $null }
    try {
        Copy-Item -LiteralPath (Join-Path (Join-Path $kit 'cases') $case.id) -Destination $folder -Recurse
        $prj = Join-Path $folder 'river.prj'
        $plan = Join-Path $folder 'river.p01'
        $hdf = Join-Path $folder 'river.p01.hdf'
        $clock = [Diagnostics.Stopwatch]::StartNew()
        $process = Start-Process -FilePath $RasExe -ArgumentList "-c `"$prj`" `"$plan`"" -WorkingDirectory $folder -PassThru
        $null = $process.Handle
        if ($process.WaitForExit($TimeoutSec * 1000)) {
            $record.exit = $process.ExitCode
            $wait = [Diagnostics.Stopwatch]::StartNew()
            while (-not (Test-Path -LiteralPath $hdf) -and $wait.Elapsed.TotalSeconds -lt 15) { Start-Sleep -Milliseconds 300 }
            $record.state = if (Test-Path -LiteralPath $hdf) { 'finished' } else { 'no-result' }
        } else {
            $timeouts++
            $record.state = 'timeout'
            $tree = Get-Tree $process.Id $process.StartTime.AddSeconds(-1)
            $record.windows = @(Get-Process -Id $tree -ErrorAction SilentlyContinue | ForEach-Object { "$($_.ProcessName): $($_.MainWindowTitle)" })
            Get-Process -Id $tree -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
        }
        $record.seconds = [math]::Round($clock.Elapsed.TotalSeconds, 1)
    } catch {
        $record.error = "$_"
    }
    $results += [pscustomobject]$record
    switch ($record.state) {
        'finished' { Write-Host "完成（$($record.seconds) 秒）" -ForegroundColor Green }
        'timeout' { Write-Host '等太久，已停止' -ForegroundColor Yellow }
        default { Write-Host '沒有產生結果' -ForegroundColor Yellow }
    }
}

$com = @()
try {
    $com = @([Microsoft.Win32.Registry]::ClassesRoot.GetSubKeyNames() | Where-Object { $_ -match '^RAS\d*\.HECRASController$' })
} catch { }
$registry = @()
foreach ($path in 'HKLM:\SOFTWARE\HEC\HEC-RAS', 'HKLM:\SOFTWARE\WOW6432Node\HEC\HEC-RAS') {
    if (Test-Path $path) {
        $registry += @(Get-ChildItem $path | ForEach-Object { "$($_.Name) = $($_.GetValueNames() -join ', ')" })
    }
}
$summary = [ordered]@{
    kit = $manifest.kit
    ras_folder = (Split-Path $RasExe)
    ras_file_version = (Get-Item -LiteralPath $RasExe).VersionInfo.FileVersion
    windows = [Environment]::OSVersion.VersionString
    codepage = [Text.Encoding]::Default.WebName
    com = $com
    registry = $registry
    cases = $results
}
$json = $summary | ConvertTo-Json -Depth 5
[IO.File]::WriteAllText((Join-Path $work 'summary.json'), $json, (New-Object Text.UTF8Encoding $false))

$zip = Join-Path (Split-Path $kit) "hecras-result-$stamp.zip"
Add-Type -AssemblyName System.IO.Compression.FileSystem
[IO.Compression.ZipFile]::CreateFromDirectory($work, $zip, [IO.Compression.CompressionLevel]::Optimal, $false, [Text.Encoding]::UTF8)

$ok = @($results | Where-Object { $_.state -eq 'finished' }).Count
Write-Host ''
Write-Host "$ok / $($manifest.cases.Count) 個測試有產生結果。請把這個檔案傳回討論串：" -ForegroundColor Cyan
Write-Host $zip
if (-not $Quiet) { Start-Process explorer.exe "/select,`"$zip`"" }
