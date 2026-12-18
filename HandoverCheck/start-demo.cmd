@echo off
setlocal
cd /d "%~dp0"

where node >nul 2>&1
if errorlevel 1 (
  echo Install Node.js 22 LTS, then run this launcher again.
  exit /b 1
)
where python >nul 2>&1
if errorlevel 1 (
  echo Install Python 3.10 or newer, then run this launcher again.
  exit /b 1
)

node -e "require.resolve('ethers'); require.resolve('ganache'); require.resolve('solc')" >nul 2>&1
if errorlevel 1 (
  if exist "..\assignment4\question4\node_modules\ganache\package.json" (
    set "NODE_PATH=%~dp0..\assignment4\question4\node_modules"
  ) else (
    call npm ci
    if errorlevel 1 exit /b 1
  )
)
python -c "import reportlab, PIL" >nul 2>&1
if errorlevel 1 (
  python -m pip install -r requirements.txt
  if errorlevel 1 exit /b 1
)

set "UWS_USE_FALLBACK=1"
echo Open http://127.0.0.1:4173 after the server starts.
call npm run demo

