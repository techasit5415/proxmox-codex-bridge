# 🔌 Direct IDE Integration Guide

You can connect **Proxmox Codex Bridge** directly to any modern IDE (VS Code, Cursor, Antigravity, Windsurf, Zed) using three methods:

---

## 1. OpenAI-Compatible API (`/v1/chat/completions`) — Works with Continue, Cline, Roo Code, Cursor, Zed

The Proxmox Bridge backend exposes standard OpenAI-compatible endpoints:
- `GET http://192.168.5.159:3000/v1/models`
- `POST http://192.168.5.159:3000/v1/chat/completions` (supports `stream: true` and `stream: false`)

Available model IDs:
- `proxmox-deepseek-coder` — Local DeepSeek R1 (14b GPU) optimized for IDE coding
- `proxmox-codex` — OpenAI Codex CLI (`gpt-6.1-sol`)
- `proxmox-consensus` — Dual-Agent Consensus (Codex + DeepSeek R1)

### Continue.dev (`~/.continue/config.yaml`)
```yaml
models:
  - name: Proxmox DeepSeek Coder (Local GPU)
    provider: openai
    model: proxmox-deepseek-coder
    apiBase: http://192.168.5.159:3000/v1
    apiKey: YOUR_BRIDGE_API_KEY

  - name: Proxmox Consensus (Codex + DeepSeek)
    provider: openai
    model: proxmox-consensus
    apiBase: http://192.168.5.159:3000/v1
    apiKey: YOUR_BRIDGE_API_KEY
```

### Cline / Roo Code / Cursor (Custom OpenAI)
- **API Provider:** OpenAI Compatible
- **Base URL:** `http://192.168.5.159:3000/v1`
- **API Key:** Your `BRIDGE_API_KEY` (or `dummy` if auth is disabled on LAN)
- **Model ID:** `proxmox-deepseek-coder` (or `proxmox-codex`, `proxmox-consensus`)

---

## 2. Native VS Code Extension (`vscode-extension/`)

A lightweight VS Code extension (`v1.12.0`) is included in `vscode-extension/`:
- Sidebar Chat top bar → click **`🌐 <host:port>`** to switch between saved server IPs (e.g. OPNsense `http://192.168.1.254:3001` ↔ LAN `http://192.168.5.159:3000`) or enter a custom URL
- Command Palette (`Ctrl+Shift+P`) → **Proxmox Bridge: Switch Server IP / URL** (`proxmoxBridge.switchServer`)
- Right-click any selected code → **Proxmox Bridge: Send Selection to AI**
- Command Palette (`Ctrl+Shift+P`) → **Proxmox Bridge: Ask AI in Workspace**
- Status Bar indicator → click to check live Redis Queue & Server status

### Build, Package & Install (Copy-Paste Commands)
```bash
# 1. Go to the extension folder
cd vscode-extension

# 2. Install dependencies & compile TypeScript
npm install
npm run compile

# 3. Package into a .vsix installer file
npx --yes @vscode/vsce package --allow-missing-repository

# 4. Install permanently into VS Code (replace `code` with `cursor` for Cursor IDE)
code --install-extension ./proxmox-codex-bridge-1.12.0.vsix
```

> **Tip (GUI Install):** You can also open VS Code → `Ctrl+Shift+X` (Extensions) → click `...` (top-right) → **Install from VSIX...** → select `proxmox-codex-bridge-1.12.0.vsix`.

Configure in VS Code Settings (`settings.json`):
```json
{
  "proxmoxBridge.baseUrl": "http://192.168.1.254:3001",
  "proxmoxBridge.savedUrls": [
    { "label": "OPNsense Reverse Proxy", "url": "http://192.168.1.254:3001" },
    { "label": "Proxmox LAN Direct", "url": "http://192.168.5.159:3000" }
  ],
  "proxmoxBridge.apiKey": "YOUR_BRIDGE_API_KEY",
  "proxmoxBridge.defaultWorkspace": "auto-temp",
  "proxmoxBridge.defaultProvider": "smart"
}
```

### Switching Server IP in Antigravity Chat / CLI (`ask_models.py`)
```powershell
# Persist a new default Bridge IP/URL in ~/.gemini/config/bridge_config.json
python "$HOME/.gemini/config/ask_models.py" --set-url http://192.168.1.254:3001

# List active and saved Bridge URLs
python "$HOME/.gemini/config/ask_models.py" --list-urls

# Override URL for a single run only
python "$HOME/.gemini/config/ask_models.py" --url http://192.168.5.159:3000 --codex "สรุปโปรเจกต์นี้"
```

---

## 3. MCP Server (`server.mjs`) — Antigravity, Cursor, Claude Code

Add `proxmox-agent` to your IDE's MCP config to invoke `run_deepseek_task`, `run_codex_task`, `run_dual_task`, and `run_consensus_task` directly as native agent tools.
