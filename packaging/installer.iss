; 由 packaging/build.py 執行，軟體名稱和版本從 app/branding.py 傳進來。

[Setup]
; 改名或改版都不要換 AppId，Windows 靠它認出是同一套軟體
AppId={{8E0C5B6B-4B0D-4E0B-9C39-6B1C7E1F52A4}
AppName={#AppName}
AppVersion={#AppVersion}
AppVerName={#AppName} {#AppVersion}
; 裝在使用者自己的資料夾，不需要系統管理員權限
PrivilegesRequired=lowest
DefaultDirName={autopf}\{#AppFolder}
DisableProgramGroupPage=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.17763
Compression=lzma2/ultra64
SolidCompression=yes
WizardStyle=modern
SetupIconFile=icon.ico
UninstallDisplayIcon={app}\{#AppFolder}.exe
OutputDir=..\dist
OutputBaseFilename={#AppFolder}-setup-{#AppVersion}

[Languages]
Name: "zhtw"; MessagesFile: "ChineseTraditional.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"

[InstallDelete]
; 更新時先清掉舊版的檔案，避免新舊混在一起
Type: filesandordirs; Name: "{app}\_internal"

[Files]
Source: "..\dist\{#AppFolder}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\{#AppName}"; Filename: "{app}\{#AppFolder}.exe"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\{#AppFolder}.exe"; Tasks: desktopicon

[Run]
Filename: "{app}\{#AppFolder}.exe"; Description: "{cm:LaunchProgram,{#AppName}}"; Flags: nowait postinstall skipifsilent

[Code]
const
  { app/webview2.py 也檢查相同位置 }
  WebView2Client = 'Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}';
  WebView2Download = 'https://go.microsoft.com/fwlink/p/?LinkId=2124703';

function WebView2Installed: Boolean;
var
  Version: String;
begin
  Result :=
    (RegQueryStringValue(HKLM32, 'SOFTWARE\' + WebView2Client, 'pv', Version)
      and (Version <> '') and (Version <> '0.0.0.0'))
    or (RegQueryStringValue(HKCU, 'Software\' + WebView2Client, 'pv', Version)
      and (Version <> '') and (Version <> '0.0.0.0'));
end;

{ 只在缺少時才下載，安裝檔不用帶著將近 200 MB 的完整元件 }
procedure InstallWebView2;
var
  Code: Integer;
begin
  WizardForm.StatusLabel.Caption := '正在下載並安裝微軟的 WebView2 元件，可能要幾分鐘…';
  try
    DownloadTemporaryFile(WebView2Download, 'webview2-setup.exe', '', nil);
    if Exec(ExpandConstant('{tmp}\webview2-setup.exe'), '/silent /install', '', SW_HIDE,
      ewWaitUntilTerminated, Code) then
      Log(Format('WebView2 setup exit code: %d', [Code]));
  except
    Log(GetExceptionMessage);
  end;
  if not WebView2Installed then
    SuppressibleMsgBox('{#AppName}已經裝好，但還缺少微軟的 WebView2 元件，暫時打不開。' + #13#10#13#10 +
      '請連上網路後再開啟程式，它會帶你下載。', mbInformation, MB_OK, IDOK);
end;

procedure CurStepChanged(CurStep: TSetupStep);
begin
  if (CurStep = ssPostInstall) and not WebView2Installed then
    InstallWebView2;
end;
