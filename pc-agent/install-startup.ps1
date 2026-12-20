# Installs a Windows Startup shortcut for Proxmox Codex Bridge PC Agent (silent background)
param(
    [switch]$StartNow
)

$ErrorActionPreference = 'Stop'
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$VbsPath = Join-Path $ScriptDir 'launch_silent.vbs'
$StartupDir = [Environment]::GetFolderPath('Startup')
$ShortcutPath = Join-Path $StartupDir 'ProxmoxCodexBridgeAgent.lnk'

if (-not (Test-Path $VbsPath)) {
    throw "launch_silent.vbs not found at $VbsPath"
}

$WshShell = New-Object -ComObject WScript.Shell
$Shortcut = $WshShell.CreateShortcut($ShortcutPath)
$Shortcut.TargetPath = 'wscript.exe'
$Shortcut.Arguments = "`"$VbsPath`""
$Shortcut.WorkingDirectory = $ScriptDir
$Shortcut.Description = 'Proxmox Codex Bridge Outbound Windows PC Agent (Silent)'
$Shortcut.Save()

Write-Host "Installed Startup shortcut: $ShortcutPath" -ForegroundColor Green

if ($StartNow) {
    Start-Process -FilePath 'wscript.exe' -ArgumentList "`"$VbsPath`"" -WorkingDirectory $ScriptDir
    Write-Host "Started PC Agent silently in background. Logs: $(Join-Path $ScriptDir 'agent.log')" -ForegroundColor Cyan
}
