# Proxmox Codex Bridge — Windows Outbound Local PC Agent Launcher
param(
    [string]$Url = $env:PC_AGENT_URL,
    [string]$Token = $env:PC_AGENT_TOKEN
)

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$AgentScript = Join-Path $ScriptDir "agent.mjs"

if (-not $Url) { $Url = "http://192.168.1.254:3001" }

Write-Host "Starting Proxmox Codex Bridge PC Agent -> $Url" -ForegroundColor Cyan
if ($Token) {
    & node $AgentScript --url $Url --token $Token
} else {
    & node $AgentScript --url $Url
}
