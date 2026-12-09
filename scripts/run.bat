@echo off
chcp 65001 >nul
title LanguageBridge - 首次准备中（可以最小化，关闭会停止服务）
cd /d "%~dp0.."
echo 正在准备 LanguageBridge，第一次启动可能需要几十秒到几分钟...
echo 准备完成后会自动打开页面。这个窗口可以最小化，不要关闭（关闭会停止服务）。
echo 之后的日常启动会在几秒内完成，且不会再看到这个窗口。
echo.
node scripts\server.mjs
if errorlevel 1 (
  echo.
  echo [出错了] 服务没有正常启动，请把上面的报错截图反馈。
  pause
)
