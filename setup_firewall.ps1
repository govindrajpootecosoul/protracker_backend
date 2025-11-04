# PowerShell script to add Windows Firewall rules for Project Tracker
# Run this script as Administrator

Write-Host "========================================" -ForegroundColor Cyan
Write-Host "Project Tracker - Firewall Setup" -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Cyan
Write-Host ""

# Check if running as Administrator
$isAdmin = ([Security.Principal.WindowsPrincipal] [Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)

if (-not $isAdmin) {
    Write-Host "ERROR: This script must be run as Administrator!" -ForegroundColor Red
    Write-Host "Right-click PowerShell and select 'Run as Administrator'" -ForegroundColor Yellow
    exit 1
}

Write-Host "Adding firewall rules..." -ForegroundColor Yellow
Write-Host ""

# Add inbound rule for frontend port 3000
try {
    $existing = Get-NetFirewallRule -DisplayName "Allow Project Tracker Frontend Port 3000" -ErrorAction SilentlyContinue
    if ($existing) {
        Write-Host "[SKIP] Frontend port 3000 rule already exists" -ForegroundColor Gray
    } else {
        New-NetFirewallRule -DisplayName "Allow Project Tracker Frontend Port 3000" `
            -Direction Inbound `
            -Protocol TCP `
            -LocalPort 3000 `
            -Action Allow `
            -Profile Any `
            -ErrorAction Stop
        Write-Host "[OK] Frontend port 3000 rule added successfully" -ForegroundColor Green
    }
} catch {
    Write-Host "[ERROR] Failed to add frontend rule: $_" -ForegroundColor Red
}

# Add inbound rule for backend port 6510
try {
    $existing = Get-NetFirewallRule -DisplayName "Allow Project Tracker Backend Port 6510" -ErrorAction SilentlyContinue
    if ($existing) {
        Write-Host "[SKIP] Backend port 6510 rule already exists" -ForegroundColor Gray
    } else {
        New-NetFirewallRule -DisplayName "Allow Project Tracker Backend Port 6510" `
            -Direction Inbound `
            -Protocol TCP `
            -LocalPort 6510 `
            -Action Allow `
            -Profile Any `
            -ErrorAction Stop
        Write-Host "[OK] Backend port 6510 rule added successfully" -ForegroundColor Green
    }
} catch {
    Write-Host "[ERROR] Failed to add backend rule: $_" -ForegroundColor Red
}

Write-Host ""
Write-Host "========================================" -ForegroundColor Cyan
Write-Host "Firewall setup complete!" -ForegroundColor Green
Write-Host "========================================" -ForegroundColor Cyan
Write-Host ""
Write-Host "Your servers should now be accessible from other devices:" -ForegroundColor Yellow
Write-Host "  Frontend: http://192.168.50.107:3000" -ForegroundColor Cyan
Write-Host "  Backend:  http://192.168.50.107:6510" -ForegroundColor Cyan
Write-Host ""
Write-Host "Press any key to exit..."
$null = $Host.UI.RawUI.ReadKey("NoEcho,IncludeKeyDown")

