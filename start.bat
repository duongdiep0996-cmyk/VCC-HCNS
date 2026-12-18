@echo off
chcp 65001 >nul
title VCCONS HCNS - Hanh chinh nhan su noi bo
cd /d "%~dp0"
rem Khởi động phần mềm CHẠY NỀN (không cần giữ cửa sổ nào), tự chạy lại nếu máy chủ dừng.
rem Nhật ký: logs\may-chu.log. Dừng phần mềm: dung-phan-mem.bat. Tự chạy khi bật máy: tu-chay-khi-bat-may.bat

rem Dùng Node.js đi kèm (thư mục tools\node) nếu có, nếu không dùng Node.js cài trên máy
set "NODE=node"
if exist "%~dp0tools\node\node.exe" set "NODE=%~dp0tools\node\node.exe"
if exist "%~dp0tools\node\node.exe" set "PATH=%~dp0tools\node;%PATH%"

"%NODE%" --version >nul 2>&1
if errorlevel 1 (
  echo Chua co Node.js. Hay chep thu muc tools tu VCCONS HR sang, hoac cai Node.js LTS tu https://nodejs.org roi chay lai.
  pause
  exit /b 1
)

if not exist ".env" copy ".env.example" ".env" >nul
if not exist "node_modules" (
  echo Dang cai dat thu vien lan dau...
  call npm install --omit=dev
)
set "PORT=3200"
for /f "tokens=1,* delims==" %%a in ('findstr /b /c:"PORT=" ".env" 2^>nul') do set "PORT=%%b"

call :dangchay
if not errorlevel 1 goto mo

echo Dang khoi dong may chu (chay nen)...
wscript "%~dp0scripts\windows\chay-an.vbs"
set /a N=0
:cho
ping -n 2 127.0.0.1 >nul
call :dangchay
if not errorlevel 1 goto mo
set /a N+=1
if %N% LSS 30 goto cho
echo Khong khoi dong duoc may chu. Xem nhat ky: logs\may-chu.log
pause
exit /b 1

:mo
start "" http://localhost:%PORT%
echo.
echo Phan mem dang chay nen tai http://localhost:%PORT%
echo Co the dong cua so nay - phan mem van chay. Dung phan mem: dung-phan-mem.bat
ping -n 6 127.0.0.1 >nul
exit /b 0

:dangchay
powershell -NoProfile -Command "if (Get-NetTCPConnection -State Listen -LocalPort %PORT% -ErrorAction SilentlyContinue) { exit 0 } else { exit 1 }"
exit /b %errorlevel%
