@echo off
cd /d "%~dp0"
echo ============================================================
echo   NESTMATE / SWIFTLETCARE INT05 - MOBILE IOT UI (PORT 54002)
echo   Mo tren may tinh:   http://localhost:54002
echo   Mo tren dien thoai: http://^<IP_LAN_MAY_TINH^>:54002
echo   API Gateway INT05:  http://localhost:58000
echo ============================================================
if not exist "node_modules" (
  echo [*] Dang cai dat thu vien...
  call npm install
)
call npm run dev
pause
