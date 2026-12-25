@echo off
chcp 65001 >nul
if not exist "%~dp0kit\run.ps1" goto notextracted
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0kit\run.ps1"
goto end
:notextracted
echo Please extract the whole ZIP first, then run this file again.
:end
echo.
pause
