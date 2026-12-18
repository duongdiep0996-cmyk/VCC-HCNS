@echo off
chcp 65001 >nul
cd /d "%~dp0"
rem Tạo lối tắt trong thư mục Startup của tài khoản Windows: đăng nhập máy là phần mềm tự chạy nền.
rem Gỡ: chạy bo-tu-chay-khi-bat-may.bat
powershell -NoProfile -Command "$s = (New-Object -ComObject WScript.Shell).CreateShortcut([Environment]::GetFolderPath('Startup') + '\VCCONS HCNS.lnk'); $s.TargetPath = 'wscript.exe'; $s.Arguments = [char]34 + '%~dp0scripts\windows\chay-an.vbs' + [char]34; $s.WorkingDirectory = '%~dp0'; $s.Save(); 'Da bat tu chay khi dang nhap Windows.'"
pause
