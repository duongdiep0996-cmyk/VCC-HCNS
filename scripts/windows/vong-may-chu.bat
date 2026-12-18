@echo off
chcp 65001 >nul
rem Vòng chạy máy chủ (chạy ẩn qua chay-an.vbs): máy chủ dừng vì lỗi thì 5 giây sau tự chạy lại.
rem Dừng hẳn khi: có tệp .dung-may-chu (dung-phan-mem.bat tạo) hoặc máy chủ thoát mã 2 (cổng bận / lỗi cấu hình).
cd /d "%~dp0..\.."
set "NODE=node"
if exist "tools\node\node.exe" set "NODE=%CD%\tools\node\node.exe"
if not exist "logs" mkdir "logs"
set "LOG=logs\may-chu.log"
if exist ".dung-may-chu" del ".dung-may-chu"

:chay
if exist "%LOG%" for %%F in ("%LOG%") do if %%~zF GTR 5000000 move /y "%LOG%" "%LOG%.cu" >nul
"%NODE%" server\index.js >> "%LOG%" 2>&1
set "MA=%errorlevel%"
if exist ".dung-may-chu" (
  del ".dung-may-chu"
  echo [%date% %time%] Da dung phan mem theo yeu cau. >> "%LOG%"
  exit /b 0
)
if "%MA%"=="2" (
  echo [%date% %time%] May chu khong khoi dong duoc (ma 2^), khong chay lai. >> "%LOG%"
  exit /b 2
)
echo [%date% %time%] May chu dung (ma %MA%^), tu chay lai sau 5 giay. >> "%LOG%"
ping -n 6 127.0.0.1 >nul
goto chay
