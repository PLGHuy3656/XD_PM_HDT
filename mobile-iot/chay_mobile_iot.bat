@echo off
cd /d "%~dp0"
echo ============================================================
echo   NESTMATE / SWIFTLETCARE - MOBILE IOT UI (PORT 43002)
echo   Mo tren may tinh:  http://localhost:43002
echo   Mo tren dien thoai: http://<IP_LAN_MAY_TINH>:43002
echo ============================================================
if not exist "node_modules" (
  echo [*] Dang cai dat thu vien...
  call npm install
)
call npm run dev
pause
