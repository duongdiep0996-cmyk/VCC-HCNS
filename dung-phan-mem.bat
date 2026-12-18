@echo off
chcp 65001 >nul
cd /d "%~dp0"
rem Dừng phần mềm đang chạy nền (vòng tự chạy lại cũng dừng theo).
set "PORT=3200"
for /f "tokens=1,* delims==" %%a in ('findstr /b /c:"PORT=" ".env" 2^>nul') do set "PORT=%%b"
echo.> ".dung-may-chu"
powershell -NoProfile -Command "$c = Get-NetTCPConnection -State Listen -LocalPort %PORT% -ErrorAction SilentlyContinue; if ($c) { $c | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }; 'Da dung phan mem.' } else { 'Phan mem khong chay.' }"
pause
