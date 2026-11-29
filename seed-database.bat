@echo off
setlocal
title FixMyCity - Database Seeder
cd /d "%~dp0backend"

echo ================================================================
echo   FIXMYCITY - SEEDING MUNICIPAL ZONES & DEMO DATA
echo ================================================================
echo.
npm run seed
if errorlevel 1 (
  pause
  exit /b 1
)
echo.
echo ================================================================
echo Done. Use the credentials configured in backend\.env.
echo ================================================================
echo.
pause
