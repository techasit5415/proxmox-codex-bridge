# Windows Outbound Local PC Agent

เชื่อมต่อคอมพิวเตอร์ Windows ของคุณเข้ากับ **Proxmox Codex Bridge** แบบ **Outbound Long-Polling** (ไม่ต้องเปิดพอร์ตบน Windows และผ่าน NAT / OPNsense ได้ทันที)

## วิธีตั้งค่าและรัน (3 ขั้นตอน)

1. ตั้งค่า Secret Token บน Proxmox CT ใน `/opt/agent-bridge/.env` (แล้ว `pm2 restart proxmox-codex-bridge`):
   ```env
   PC_AGENT_TOKEN=ตั้งรหัสลับยาวๆของคุณเอง
   ```
   *(ถ้าไม่ได้ตั้ง ระบบจะสร้างให้อัตโนมัติที่ `/opt/agent-bridge/dashboard/data/pc-agent-token.txt`)*

2. บนเครื่อง Windows PC สร้างไฟล์ `pc-agent/.env` (ไฟล์นี้ถูก `.gitignore` อัตโนมัติ):
   ```env
   PC_AGENT_URL=http://192.168.1.254:3001
   PC_AGENT_TOKEN=ใส่รหัสลับให้ตรงกับบน Proxmox
   ```

3. หรือตั้งเป็น **Windows User Environment Variable ถาวร** (ใช้ **single quotes `'...'`** เพื่อกันเครื่องหมาย `$` เพี้ยนใน PowerShell):
   ```powershell
   [Environment]::SetEnvironmentVariable('PC_AGENT_URL', 'http://192.168.1.254:3001', 'User')
   [Environment]::SetEnvironmentVariable('PC_AGENT_TOKEN', '<ใส่_TOKEN_ที่ถูกต้องตรงนี้>', 'User')
   $env:PC_AGENT_URL = $null; $env:PC_AGENT_TOKEN = $null
   ```

4. รัน Agent บน Windows:
   ```powershell
   node pc-agent/agent.mjs
   ```
   หรือเพิ่มคำสั่งลัด `bridge` ใน PowerShell `$PROFILE` เพื่อให้พิมพ์แค่ `bridge` จากโฟลเดอร์ไหนก็ได้:
   ```powershell
   function bridge {
       if (-not $env:PC_AGENT_URL) { $env:PC_AGENT_URL = [Environment]::GetEnvironmentVariable('PC_AGENT_URL', 'User') }
       if (-not $env:PC_AGENT_TOKEN) { $env:PC_AGENT_TOKEN = [Environment]::GetEnvironmentVariable('PC_AGENT_TOKEN', 'User') }
       node 'I:\Downloads_from_C\MY_proj\proxmox-codex-bridge\pc-agent\agent.mjs' @args
   }
   ```
   *(หากต้องการแก้ค่า Env ใหม่ภายหลัง ให้รัน 2 บรรทัด `SetEnvironmentVariable` ด้านบนทับ แล้วเคลียร์ `$env:PC_AGENT_URL = $null; $env:PC_AGENT_TOKEN = $null; bridge`)*

## รันเงียบๆ อัตโนมัติตอนเปิดเครื่อง Windows (Silent Auto-Start)
```powershell
# ติดตั้งเข้า Windows Startup และเริ่มรันพื้นหลังทันที (ไม่มีหน้าต่างจอดำ)
.\pc-agent\install-startup.ps1 -StartNow

# ถอดออกจาก Startup และหยุดโปรเซสพื้นหลัง
.\pc-agent\uninstall-startup.ps1
```
*(Log จะถูกบันทึกที่ `pc-agent\agent.log` ซึ่งถูก `.gitignore` อัตโนมัติ)*

## การใช้งานจาก Dashboard & Codex
- กดปุ่ม **PC** ที่แถบ Header ด้านบนเพื่อเปิด **Remote PC Terminal**, กด **Screenshot** จับภาพหน้าจอสดๆ, หรือเปิด/ปิด **Approval Gate**
- พิมพ์ `/pc <คำสั่ง PowerShell>` ในช่องแชทหลัก หรือพิมพ์ภาษาไทยปกติให้ Codex สั่งตรวจเครื่อง/ดูหน้าจอให้ได้เลย

## ความปลอดภัย 3 ระดับ (3-Tier Defense-in-Depth)
- **Token Auth:** ใช้ Shared Secret Token (`x-agent-token`) ยืนยันตัวตนทุกคำขอ
- **Approval Gate (Medium Risk):** คำสั่งลบไฟล์, ปิดโปรเซส, แก้ Service/Registry (`Remove-Item`, `Stop-Process`, `taskkill`, `Set-Content` ฯลฯ) จะหยุดรอให้คุณกด **Approve / Reject** บน Dashboard ก่อนรัน
- **Destructive Blocklist (High Risk):** บล็อกคำสั่งทำลายระบบเด็ดขาดทั้งฝั่ง Server และ Windows (`Format-Volume`, `diskpart`, `shutdown`, `reg delete HKLM`, `rm -rf /` ฯลฯ)

ดูคู่มือฉบับเต็มได้ที่ [docs/PC_AGENT_AND_DISCORD_BOT.md](../docs/PC_AGENT_AND_DISCORD_BOT.md)
