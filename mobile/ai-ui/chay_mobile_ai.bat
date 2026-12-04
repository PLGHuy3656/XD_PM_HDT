@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo ============================================================
echo   SwiftletCare Mobile AI UI (React + Vite PWA - INT05)
echo ============================================================

if not exist "node_modules" (
  echo [1/2] Dang cai dat thu vien npm...
  call npm install
  if errorlevel 1 (
    echo [LOI] npm install that bai. Kiem tra Node.js va mang.
    pause
    exit /b 1
  )
)

echo.
echo [2/2] Dang khoi dong Vite Dev Server (cong 54005)...
echo   - Mo tren may tinh : http://localhost:54005
echo   - Mo tren dien thoai cung Wi-Fi: xem dong "Network: http://<IP_LAN>:54005" ben duoi
echo   - Proxy API mac dinh -> http://127.0.0.1:58000 (hoac bien VITE_API_PROXY_TARGET)
echo.

call npm run dev
pause
