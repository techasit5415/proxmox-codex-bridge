# คู่มือฉบับสมบูรณ์: Windows Outbound PC Agent, Approval Gate, Screen Capture & Two-Way Discord Bot

เอกสารนี้อธิบายสถาปัตยกรรม การตั้งค่า และความปลอดภัยของระบบควบคุมเครื่อง Windows PC และ Discord Bot ใน **Proxmox Codex Bridge v2.6.0**

---

## 1. สถาปัตยกรรมภาพรวม (Architecture)

```mermaid
flowchart LR
    Mobile["Discord App (Mobile/Desktop)"] <-->|"Gateway WS + REST"| Bot["discord-bot/bot.mjs (PM2)"]
    Browser["Web Dashboard (Svelte 5)"] <-->|"HTTP + SSE"| API["Proxmox Bridge API (:3000)"]
    Bot <-->|"Local HTTP :3000"| API
    Codex["OpenAI Codex CLI"] -->|"curl /api/pc-agent/exec & /screenshot"| API
    LocalAI["Local AI (DeepSeek / KMITL GPU)"] -->|"[TOOL:PC_EXEC] ReAct Loop"| API
    API -->|"3-Tier Safety Check + Approval Gate"| Queue["Agent Long-Poll Queue"]
    WinPC["Windows PC (pc-agent/agent.mjs)"] -->|"Outbound HTTP Long-Poll (x-agent-token)"| Queue
    WinPC -->|"PowerShell / GDI Screen Capture"| Result["POST /api/pc-agent/result"]
    Result --> API
```

**ข้อดีของ Outbound Long-Polling:**
- ไม่ต้องเปิดพอร์ตขาเข้า (Inbound Port) หรือตั้ง Port Forwarding บน Windows PC
- ทำงานผ่าน NAT, OPNsense Reverse Proxy (`:3001 → :3000`), หรือ VPN/Tailscale ได้ทันที
- เมื่อ Proxmox restart PM2 ฝั่ง Server จะส่ง HTTP `410 Gone` ให้ Windows Agent ทำการ re-register ใหม่เองอัตโนมัติภายใน 2 วินาที

---

## 2. โมเดลความปลอดภัย 3 ระดับ (3-Tier Command Safety Policy)

ทุกคำสั่งที่ส่งไปรันบน Windows PC (ไม่ว่าจะมาจาก Codex AI, Dashboard Terminal, `/pc`, หรือ Discord Bot) จะผ่านการตรวจด้วย `checkPcCommandSafety()` และ blocklist ซ้ำอีกชั้นบนเครื่อง Windows:

| ระดับความเสี่ยง | พฤติกรรม | ตัวอย่างคำสั่ง |
|---|---|---|
| **1. Safe (รันอัตโนมัติ)** | รันทันทีแล้วคืน stdout/stderr | `Get-PSDrive`, `Get-Process`, `nvidia-smi`, `ipconfig`, `dir`, `git status`, `node -v`, `Screenshot` |
| **2. Needs Approval (ถามยืนยันก่อน)** | หาก **Approval Gate = ON** จะหยุดรอสูงสุด 120 วินาที และเด้งแถบ **Approve / Reject** บน Dashboard + Badge สีส้มที่ปุ่ม **PC** | `Remove-Item`, `del`, `rd`, `Stop-Process`, `taskkill`, `Stop-Service`, `net stop`, `Set-Content`, `Out-File`, `reg add/delete`, `winget uninstall`, `icacls`, `schtasks` |
| **3. Blocked (ห้ามรันเด็ดขาด)** | ปฏิเสธทันทีด้วย HTTP `403` ทั้งฝั่ง Server และฝั่ง Windows Agent | `Format-Volume`, `format c:`, `diskpart`, `bcdedit`, `cipher /w`, `shutdown`, `Restart-Computer`, `Stop-Computer`, `reg delete HKLM/HKCR`, `vssadmin delete shadows`, `rm -rf /`, `net user ... /delete` |

> คุณสามารถเปิด/ปิด **Approval Gate** ได้ตลอดเวลาในหน้าต่าง **PC** บน Dashboard (ปุ่ม `Approval Gate: ON / OFF`) โดย Blocklist ระดับที่ 3 จะทำงานเสมอแม้ปิด Approval Gate

---

## 3. การตั้งค่า Windows PC Agent & Silent Auto-Start

### ขั้นตอนที่ 1: ตั้งค่า Token บน Proxmox CT
```bash
echo "PC_AGENT_TOKEN=pca_$(openssl rand -hex 24)" >> /opt/agent-bridge/.env
grep PC_AGENT_TOKEN /opt/agent-bridge/.env
pm2 restart /opt/agent-bridge/ecosystem.config.cjs --update-env
```

### ขั้นตอนที่ 2: ตั้งค่า User Environment Variable บน Windows PC
เปิด PowerShell แล้วรัน (ใช้ **single quotes `'...'`** เพื่อป้องกัน `$` ถูกแปลงเป็นตัวแปร):
```powershell
[Environment]::SetEnvironmentVariable('PC_AGENT_URL', 'http://192.168.1.254:3001', 'User')
[Environment]::SetEnvironmentVariable('PC_AGENT_TOKEN', '<ค่า_PC_AGENT_TOKEN_จาก_Proxmox>', 'User')
```

### ขั้นตอนที่ 3: เลือกรูปแบบการรัน
- **แบบรันเองผ่านคำสั่งสั้น `bridge`:** เพิ่มฟังก์ชัน `bridge` ใน PowerShell `$PROFILE` แล้วพิมพ์ `bridge`
- **แบบรันเงียบๆ อัตโนมัติตอนเปิดเครื่อง Windows (แนะนำ):**
  ```powershell
  cd I:\Downloads_from_C\MY_proj\proxmox-codex-bridge
  .\pc-agent\install-startup.ps1 -StartNow
  ```
  - สคริปต์จะสร้าง Startup Shortcut เรียก `pc-agent\launch_silent.vbs` (ไม่มีหน้าต่างจอดำกวนสายตา)
  - ดู Log การเชื่อมต่อย้อนหลังได้ที่ `pc-agent\agent.log`
  - หากต้องการหยุดและถอดออกจาก Startup:
    ```powershell
    .\pc-agent\uninstall-startup.ps1
    ```

---

## 4. การใช้งาน PC Screen Capture (ให้ AI ดูหน้าจอคอม)

1. **จาก Dashboard:** กดปุ่ม **PC** → กดปุ่ม **Screenshot** → ภาพหน้าจอ Windows จะถูกจับด้วย PowerShell GDI+ (`System.Drawing`) ส่งขึ้นมาแสดงทันทีและคลิกขยายใน Lightbox ได้
2. **จากแชท Codex (ภาษาธรรมชาติ):** พิมพ์สั่งตรงๆ เช่น *"ช่วยดูหน้าจอคอมฉันตอนนี้หน่อยว่าขึ้น error อะไร"* → Codex จะเรียก `POST /api/pc-agent/screenshot` ได้ path ไฟล์ PNG จริงบน Proxmox (`_pc_screenshots/*.png`) แล้วใช้ `view_image` อ่านหน้าจอและวิเคราะห์ให้ทันที
3. **จากมือถือผ่าน Discord:** พิมพ์ `!screen` → Bot จะจับภาพหน้าจอ Windows แล้วส่งไฟล์ PNG เข้าห้อง Discord โดยตรง

---

## 5. การตั้งค่า Two-Way Discord Bot

ดูขั้นตอนการสร้าง Bot ใน Discord Developer Portal โดยละเอียดที่ [discord-bot/README.md](../discord-bot/README.md)

สรุปคำสั่งติดตั้งบน Proxmox CT:
```bash
# 1. เพิ่มใน /opt/agent-bridge/.env
# DISCORD_BOT_TOKEN=<Bot_Token>
# DISCORD_ALLOWED_USER_IDS=<Your_Discord_User_ID>

# 2. รันด้วย PM2
cd /opt/agent-bridge
pm2 start discord-bot/bot.mjs --name proxmox-discord-bot
pm2 save
```

| คำสั่งใน Discord | การทำงาน |
|---|---|
| `!help` | แสดงรายการคำสั่งทั้งหมด |
| `!status` | ตรวจ Proxmox RAM, Queue และ Windows PC Online/Offline |
| `!ask <คำถาม>` / `!codex <คำถาม>` | ส่งงานให้ OpenAI Codex |
| `!ds <คำถาม>` | ส่งงานให้ DeepSeek R1 (Local GPU) |
| `!pc <PowerShell>` | รันคำสั่งบน Windows PC โดยตรง |
| `!screen` | จับภาพหน้าจอ Windows PC ส่งเข้า Discord |
