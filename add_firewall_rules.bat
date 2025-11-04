@echo off
echo ========================================
echo Project Tracker - Firewall Rules Setup
echo ========================================
echo.
echo This will add Windows Firewall rules for ports 3000 and 6510
echo You need Administrator privileges!
echo.
pause
echo.
echo Adding firewall rules...

powershell -Command "Start-Process powershell -Verb RunAs -ArgumentList '-Command', 'New-NetFirewallRule -DisplayName \"Allow Project Tracker Frontend Port 3000\" -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow -Profile Any; New-NetFirewallRule -DisplayName \"Allow Project Tracker Backend Port 6510\" -Direction Inbound -Protocol TCP -LocalPort 6510 -Action Allow -Profile Any; Write-Host \"Firewall rules added successfully!\" -ForegroundColor Green; Write-Host \"Press any key to exit...\"; $null = $Host.UI.RawUI.ReadKey(\"NoEcho,IncludeKeyDown\")'"

echo.
echo Done! Your servers should now be accessible from other devices.
echo.
pause

