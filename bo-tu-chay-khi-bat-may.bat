@echo off
chcp 65001 >nul
rem Gỡ lối tắt tự chạy do tu-chay-khi-bat-may.bat tạo.
powershell -NoProfile -Command "$p = [Environment]::GetFolderPath('Startup') + '\VCCONS HCNS.lnk'; if (Test-Path $p) { Remove-Item $p; 'Da tat tu chay.' } else { 'Chua bat tu chay.' }"
pause
