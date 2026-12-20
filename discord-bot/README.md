# Two-Way Discord Bot (Zero-Dependency, Node.js 22+)

สั่งงาน **OpenAI Codex**, **DeepSeek R1**, และ **คุม Windows PC** (รันคำสั่ง + จับภาพหน้าจอ) จากมือถือผ่าน Discord ได้ทุกที่

## 1. สร้าง Bot ใน Discord Developer Portal
1. ไปที่ https://discord.com/developers/applications → กด **New Application** → ตั้งชื่อ (เช่น `Codex Bridge`)
2. ไปแท็บ **Bot** → กด **Reset Token** แล้วคัดลอก Bot Token เก็บไว้
3. ในแท็บ **Bot** เลื่อนลงมาที่ **Privileged Gateway Intents** → เปิด **MESSAGE CONTENT INTENT** → กด Save
4. ไปแท็บ **OAuth2 → URL Generator**:
   - Scopes: ติ๊ก `bot`
   - Bot Permissions: ติ๊ก `Send Messages`, `Read Message History`, `Attach Files`
   - คัดลอก URL ไปเปิดในเบราว์เซอร์เพื่อเชิญ Bot เข้าเซิร์ฟเวอร์ของคุณ
5. หา **Discord User ID** ของคุณ: ใน Discord เปิด `Settings → Advanced → Developer Mode` → คลิกขวาที่ชื่อตัวเอง → **Copy User ID**

## 2. ตั้งค่า `.env` บน Proxmox CT (`/opt/agent-bridge/.env`)
```env
DISCORD_BOT_TOKEN=<วาง_Bot_Token>
DISCORD_ALLOWED_USER_IDS=<วาง_Discord_User_ID_ของคุณ>
```
> **ความปลอดภัย:** Bot ใช้ระบบ **Fail-Closed Allowlist** — จะรับคำสั่งเฉพาะ User ID ที่อยู่ใน `DISCORD_ALLOWED_USER_IDS` เท่านั้น

## 3. รัน Bot ด้วย PM2 บน Proxmox CT
```bash
cd /opt/agent-bridge
pm2 start discord-bot/bot.mjs --name proxmox-discord-bot
pm2 save
```

## 4. คำสั่งใน Discord
| คำสั่ง | การทำงาน |
|---|---|
| `!help` | แสดงรายการคำสั่งทั้งหมด |
| `!status` | เช็คสถานะ Proxmox RAM, Queue, และ Windows PC Online/Offline |
| `!ask <คำถาม>` / `!codex <คำถาม>` | ส่งงานให้ Codex (สามารถสั่งเช็ค/คุม PC ภาษาไทยได้ถ้า PC ออนไลน์) |
| `!ds <คำถาม>` | ส่งงานให้ DeepSeek R1 (Local GPU) |
| `!pc <PowerShell>` | รันคำสั่ง PowerShell บน Windows PC โดยตรง |
| `!screen` | จับภาพหน้าจอ Windows PC แล้วส่งไฟล์ PNG เข้าห้อง Discord |
