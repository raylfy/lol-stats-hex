@echo off
chcp 65001 >nul
setlocal
set "PATH=C:\Program Files\nodejs;%USERPROFILE%\.cargo\bin;%PATH%"
set "CARGO_TARGET_DIR=%LOCALAPPDATA%\lol-stats-cargo-target"
cd /d "%~dp0"
echo 正在启动 lol-stats 免封包实时测试模式（含离线存档 + 插件化深度统计）...
echo 如需停止，直接关闭窗口即可。
call npm.cmd run tauri dev
pause
