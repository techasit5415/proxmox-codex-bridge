# Removes the Windows Startup shortcut and stops any running pc-agent node process
$StartupDir = [Environment]::GetFolderPath('Startup')
$ShortcutPath = Join-Path $StartupDir 'ProxmoxCodexBridgeAgent.lnk'

if (Test-Path $ShortcutPath) {
    Remove-Item -Path $ShortcutPath -Force
    Write-Host "Removed Startup shortcut: $ShortcutPath" -ForegroundColor Yellow
} else {
    Write-Host "Startup shortcut not found (already removed)." -ForegroundColor Gray
}

Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object {
    $_.CommandLine -match 'pc-agent[\\/]agent\.mjs'
} | ForEach-Object {
    Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
    Write-Host "Stopped background PC Agent process (PID $($_.ProcessId))" -ForegroundColor Cyan
}
