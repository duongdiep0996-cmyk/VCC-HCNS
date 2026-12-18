@echo off
chcp 65001 >nul
title VCCONS HCNS - Hanh chinh nhan su noi bo
cd /d "%~dp0"

rem Dùng Node.js đi kèm (thư mục tools\node) nếu có, nếu không dùng Node.js cài trên máy
set "NODE=node"
if exist "%~dp0tools\node\node.exe" set "NODE=%~dp0tools\node\node.exe"
if exist "%~dp0tools\node\node.exe" set "PATH=%~dp0tools\node;%PATH%"

"%NODE%" --version >nul 2>&1
if errorlevel 1 (
  echo Chua co Node.js. Hay cai Node.js LTS tu https://nodejs.org roi chay lai.
  pause
  exit /b 1
)

if not exist ".env" copy ".env.example" ".env" >nul
if not exist "node_modules" (
  echo Dang cai dat thu vien lan dau...
  call npm install --omit=dev
)

echo Dang khoi dong may chu... Mo trinh duyet tai http://localhost:3200
start "" http://localhost:3200
"%NODE%" server\index.js
pause
