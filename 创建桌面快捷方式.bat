@echo off
chcp 65001 >nul
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\make-shortcut.ps1"
if errorlevel 1 echo.& echo PowerShell 执行失败，把上面的文字截图发给开发者。
echo.
pause
