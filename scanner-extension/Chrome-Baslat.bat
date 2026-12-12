@echo off
REM Chrome'u, pencere gizli / RDP kapali olsa bile sekmeleri yavaslatmayacak ayarlarla acar.
REM Once acik olan tum Chrome pencerelerini kapatir.
taskkill /F /IM chrome.exe >nul 2>&1
timeout /t 2 /nobreak >nul

set CHROME="%ProgramFiles%\Google\Chrome\Application\chrome.exe"
if not exist %CHROME% set CHROME="%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"
if not exist %CHROME% set CHROME="%LocalAppData%\Google\Chrome\Application\chrome.exe"

start "" %CHROME% ^
  --disable-background-timer-throttling ^
  --disable-backgrounding-occluded-windows ^
  --disable-renderer-backgrounding ^
  --disable-features=CalculateNativeWinOcclusion,IntensiveWakeUpThrottling,HighEfficiencyModeAvailable ^
  https://www.amazon.com
