' Proxmox Codex Bridge — Silent Background Launcher for Windows PC Agent
' Runs pc-agent\agent.mjs invisibly without a console window (window style = 0).
Set objShell = CreateObject("WScript.Shell")
Set objFSO = CreateObject("Scripting.FileSystemObject")

strDir = objFSO.GetParentFolderName(WScript.ScriptFullName)
strScript = strDir & "\agent.mjs"
strLog = strDir & "\agent.log"

' Run node silently and append stdout/stderr to pc-agent\agent.log
strCmd = "cmd.exe /c node """ & strScript & """ >> """ & strLog & """ 2>&1"
objShell.Run strCmd, 0, False
