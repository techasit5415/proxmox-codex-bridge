# 🌉 Proxmox Codex Bridge & Multi-Agent Platform

[![Node.js Version](https://img.shields.io/badge/Node.js-v22.23.4-green.svg)](https://nodejs.org/)
[![Redis Version](https://img.shields.io/badge/Redis-7.0-red.svg)](https://redis.io/)
[![Process Manager](https://img.shields.io/badge/Process-PM2-blue.svg)](https://pm2.keymetrics.io/)
[![OpenAI Codex](https://img.shields.io/badge/Engine%201-Codex%20(gpt--6.1--sol)-orange.svg)](https://chatgpt.com/)
[![DeepSeek R1](https://img.shields.io/badge/Engine%202-DeepSeek%20R1%20(14b%20GPU)-purple.svg)](https://aipass.cskmitl.com/)
[![Security Audit](https://img.shields.io/badge/Security-Audit%20Hardened%20(P0%2FP1)-emerald.svg)](#-สถาปัตยกรรมความปลอดภัย-security-architecture--hardening)

ระบบเชื่อมต่อและบริดจ์คำสั่งอัจฉริยะ (Multi-Agent Orchestration Platform) ที่ผสานพลังระหว่าง **Google Antigravity** (บน Windows Host), **OpenAI Codex CLI (`gpt-6.1-sol`)** (บน Proxmox LXC Container) และ **DeepSeek R1 (14b GPU)** (บน CS KMITL AI GPU Cluster) ควบคุมการทำงานด้วย **PM2 Process Manager**, **Redis 7 Job Queue** (`BLMOVE`), ระบบสตรีมมิ่งสด **Server-Sent Events (SSE)**, **Automated Evidence Test Gate**, และ Web Dashboard แบบ Real-time บน Svelte 5

🌐 **Web Dashboard:** [http://192.168.5.159:3000](http://192.168.5.159:3000) *(เข้าถึงผ่านเครือข่ายภายใน)*

---

> [!WARNING]
> **ข้อควรระวังด้านความปลอดภัย:**
> 1. AI Agents และ Test Runner มีความสามารถในการแก้ไขไฟล์และรันคำสั่งภายใต้สิทธิ์ของ Service User บนเซิร์ฟเวอร์
> 2. แนะนำให้รันระบบบน **Unprivileged Proxmox LXC Container (`unprivileged: 1`)** เสมอ เพื่อจำกัดสิทธิ์ไม่ให้กระทบ Proxmox Host
> 3. Git Worktrees ช่วยแยกชุดไฟล์ทดลอง แต่ไม่ใช่ Security Sandbox สำหรับโค้ดที่ไม่น่าไว้วางใจ
> 4. ต้องตั้งค่า `BRIDGE_API_KEY` ทั้งฝั่งเซิร์ฟเวอร์และไคลเอนต์ รวมถึง Discord Bot และ PC Agent

---

## 📑 สารบัญ (Table of Contents)

1. [🧭 เลือกเส้นทางการอ่าน (Choose Your Path)](#1--เลือกเส้นทางการอ่าน-choose-your-path)
2. [🏗️ สถาปัตยกรรมระบบ (System Architecture)](#2-️-สถาปัตยกรรมระบบ-system-architecture)
3. [📋 ความต้องการของระบบและเวอร์ชันที่ทดสอบ (Requirements)](#3--ความต้องการของระบบและเวอร์ชันที่ทดสอบ-requirements)
4. [🚀 เริ่มต้นใช้งานด่วน (Quick Start)](#4--เริ่มต้นใช้งานด่วน-quick-start)
5. [💻 คู่มือการย้ายหรือตั้งค่า Client เครื่องใหม่ (New Client Machine Setup Guide)](#5--คู่มือการย้ายหรือตั้งค่า-client-เครื่องใหม่-new-client-machine-setup-guide)
6. [🛠️ คู่มือการติดตั้งตั้งแต่ศูนย์บน Proxmox (Server Installation Guide)](#6-️-คู่มือการติดตั้งตั้งแต่ศูนย์บน-proxmox-server-installation-guide)
7. [⚙️ การตั้งค่าระบบและสภาพแวดล้อม (Configuration & .env)](#7-️-การตั้งค่าระบบและสภาพแวดล้อม-configuration---env)
8. [🔑 คู่มือการเปลี่ยน Token และจัดการบัญชี (Token Rotation Guide)](#8--คู่มือการเปลี่ยน-token-และจัดการบัญชี-token-rotation-guide)
9. [💻 คู่มือคำสั่ง CLI Runner (ask_models.py)](#9--คู่มือคำสั่ง-cli-runner-ask_modelspy)
10. [📡 สัญญาการทำงานของ API และ SSE Streaming (API Specification)](#10--สัญญาการทำงานของ-api-และ-sse-streaming-api-specification)
11. [🤖 โหมดการทำงานและระบบ Consensus (Execution Modes & Consensus)](#11--โหมดการทำงานและระบบ-consensus-execution-modes--consensus)
12. [⚡ การทำงานของ Redis 7 Job Queue & Lease Guard](#12--การทำงานของ-redis-7-job-queue--lease-guard)
13. [🛡️ ระบบตรวจสอบหลักฐานอัตโนมัติ (Automated Evidence Test Gate)](#13-️-ระบบตรวจสอบหลักฐานอัตโนมัติ-automated-evidence-test-gate)
14. [🔒 สถาปัตยกรรมความปลอดภัย (Security Architecture & Hardening)](#14--สถาปัตยกรรมความปลอดภัย-security-architecture--hardening)
15. [⚙️ การบริหารจัดการด้วย PM2 (PM2 Operations)](#15-️-การบริหารจัดการด้วย-pm2-pm2-operations)
16. [❓ ตารางวิเคราะห์และแก้ปัญหา (Troubleshooting Matrix)](#16--ตารางวิเคราะห์และแก้ปัญหา-troubleshooting-matrix)
17. [✨ ฟีเจอร์ Dashboard ยุคใหม่ & Windows PC Remote Agent (v2.5.0)](#17--ฟีเจอร์-dashboard-ยุคใหม่--windows-pc-remote-agent-v250)
18. [📝 บันทึกประวัติการพัฒนา (Changelog)](#18--บันทึกประวัติการพัฒนา-changelog)

---

## 1. 🧭 เลือกเส้นทางการอ่าน (Choose Your Path)

| กลุ่มผู้ใช้งาน | วัตถุประสงค์ | หัวข้อที่แนะนำให้อ่าน |
|---|---|---|
| **ผู้ใช้งานทั่วไป / นักพัฒนา** | มีระบบติดตั้งอยู่แล้ว ต้องการส่ง Prompt หรือใช้งานผ่าน CLI / Dashboard | [Quick Start](#4--เริ่มต้นใช้งานด่วน-quick-start) → [CLI Runner](#9--คู่มือคำสั่ง-cli-runner-ask_modelspy) → [Troubleshooting](#16--ตารางวิเคราะห์และแก้ปัญหา-troubleshooting-matrix) |
| **ผู้ดูแลระบบ / DevOps** | ติดตั้งระบบใหม่ตั้งแต่ศูนย์ ตั้งค่า Proxmox, Redis, PM2, และเครือข่าย | [Requirements](#3--ความต้องการของระบบและเวอร์ชันที่ทดสอบ-requirements) → [Installation](#6-️-คู่มือการติดตั้งตั้งแต่ศูนย์บน-proxmox-server-installation-guide) → [PM2 Operations](#15-️-การบริหารจัดการด้วย-pm2-pm2-operations) |
| **ความปลอดภัย / Security** | ตรวจสอบมาตรการป้องกัน, Token Isolation, Path Traversal, และ Process Group | [Security Architecture](#14--สถาปัตยกรรมความปลอดภัย-security-architecture--hardening) → [Token Rotation](#8--คู่มือการเปลี่ยน-token-และจัดการบัญชี-token-rotation-guide) |
| **สถาปัตยกรรมซอฟต์แวร์** | ศึกษาระบบ Multi-Agent Consensus, Redis Atomic Queue, และ Real-time SSE | [System Architecture](#2-️-สถาปัตยกรรมระบบ-system-architecture) → [Redis 7 Queue](#12--การทำงานของ-redis-7-job-queue--lease-guard) → [Consensus](#11--โหมดการทำงานและระบบ-consensus-execution-modes--consensus) |

---

## 2. 🏗️ สถาปัตยกรรมระบบ (System Architecture)

```mermaid
flowchart TB
    subgraph Client_Tier["Client Tier (Windows Host)"]
        User["👨‍💻 Developer / User"]
        AG["🛸 Google Antigravity"]
        CLI["⚡ ask_models.py (Permanent CLI Runner)"]
        Browser["🌐 Web Browser (Svelte 5 Dashboard)"]
        User --> AG
        User --> Browser
        AG --> CLI
    end

    subgraph Proxmox_CT["Proxmox LXC Container (192.168.5.159 · Ubuntu 24.04 LTS)"]
        subgraph PM2_Daemon["PM2 Process Manager (proxmox-codex-bridge)"]
            API["⚡ SvelteKit SSR Backend (Port 3000)"]
            Worker["⚙️ Dedicated Background Worker Loop"]
        end

        subgraph Security_Shield["🛡️ Security & Isolation Shield (P0 & P1)"]
            EnvSecrets[("🔒 /opt/agent-bridge/.env (chmod 600)\nZero-Token in Git")]
            AuthHook["🔑 hooks.server.ts (OWASP Bearer Auth)"]
            PathGuard["🚫 resolveSafeWorkspace (Path & Symlink Guard)"]
            EnvSanitizer["🧹 getSanitizedEnv (No Token/SSH Leak)"]
            ProcessGroup["🌲 Process Group Kill (kill -pid)"]
            BufferGuard["🛡️ Anti-OOM 10MB Stream Buffer Cap"]
        end

        subgraph Redis_Layer["Redis 7 Infrastructure"]
            Q_Wait[("📥 tasks:queue (FIFO)")]
            Q_Proc[("⚙️ tasks:processing (In-Flight)")]
            Lease[("🔒 workspace:lease (TTL 15m + Heartbeat 30s)")]
            PubSub[("📡 task:events:taskId (PubSub SSE)")]
        end

        subgraph Workspaces_FS["Filesystem (/opt/agent-bridge/workspaces/)"]
            TargetWS["📁 Target Workspace"]
            WorktreeCodex["🌲 .worktrees/codex (Isolated)"]
            WorktreeDS["🌲 .worktrees/deepseek (Isolated)"]
        end

        TestGate["🛡️ Automated Evidence Test Gate\n(npm test / pytest / syntax check)"]
        HistoryStore[("📜 tasks_history.sqlite\n(Node 22.5+ SQLite FTS5)")]
        CodexCLI["🤖 OpenAI Codex CLI\n(gpt-6.1-sol · Direct Stdin Pipe)"]
    end

    subgraph External_Cloud["External AI Services"]
        KMITL_GPU["🧠 CS KMITL AI GPU Cluster\n(DeepSeek R1 14b · NDJSON Stream)"]
        OpenAI_OAuth["☁️ OpenAI Platform / ChatGPT Plus"]
    end

    %% Client communication
    CLI -->|"POST /api/task (Bearer Auth)"| AuthHook
    Browser -->|"POST /api/task (HTTP 202)"| AuthHook
    AuthHook --> API
    API --> PathGuard
    PathGuard -->|"Enqueue taskId"| Q_Wait
    API -->|"202 Accepted + taskId"| CLI
    API -->|"202 Accepted + taskId"| Browser

    %% Worker Execution
    Q_Wait -->|"BLMOVE RIGHT LEFT 3 (Atomic)"| Q_Proc
    Q_Proc --> Worker
    Worker -->|"Acquire & Heartbeat Renewal"| Lease
    Worker --> EnvSanitizer

    %% Engine Calls
    EnvSanitizer -->|"Direct Stdin Pipe (No Shell)"| CodexCLI
    CodexCLI -.->|"OAuth Session"| OpenAI_OAuth
    CodexCLI --> WorktreeCodex

    Worker -->|"HTTPS NDJSON Stream"| KMITL_GPU
    KMITL_GPU --> WorktreeDS

    %% Verification & Completion
    Worker --> TestGate
    Worker --> HistoryStore
    Worker -->|"Publish Status & Log Chunks"| PubSub
    Worker -->|"Release Atomic Lua"| Lease
    Worker -->|"LREM completed taskId"| Q_Proc

    %% Real-time SSE streaming
    PubSub -->|"GET /api/task/id/events"| Browser
    PubSub -->|"GET /api/task/id/events"| CLI
```

---

## 3. 📋 ความต้องการของระบบและเวอร์ชันที่ทดสอบ (Requirements)

| ส่วนประกอบ | เวอร์ชันที่ทดสอบจริง | หน้าที่ในระบบ |
|---|---|---|
| **OS Host** | Windows 11 Pro | เครื่องพัฒนา ทำงานร่วมกับ Google Antigravity |
| **Virtualization** | Proxmox VE 8.x | โฮสต์ควบคุมระบบ Virtualization |
| **LXC Container** | Ubuntu 24.04 LTS (Unprivileged: 1) | สภาพแวดล้อมรัน Backend, Worker, Redis และ Codex CLI |
| **Node.js** | v22.23.4 (LTS) | รัน SvelteKit Dashboard และ Worker Pipeline |
| **Redis Server** | 7.0.15 (Port 6379) | จัดการ Job Queue (`BLMOVE`), PubSub (SSE), และ Lease Locks |
| **Process Manager** | PM2 v5.4.3 | ควบคุมกระบวนการแบบ Daemon, Auto-restart, Memory Cap |
| **Python** | 3.10+ / 3.12+ | รัน `ask_models.py` CLI Runner ฝั่ง Client |
| **Git** | 2.43+ | จัดการ Version Control และ Git Worktree Isolation |
| **Codex CLI** | v0.166.0 (OpenAI) | เชื่อมต่อ ChatGPT Plus โมเดล `gpt-6.1-sol` |
| **DeepSeek Cluster** | CS KMITL AI GPU Cluster | ให้บริการ `deepseek-r1:14b` ผ่าน NDJSON Streaming |

---

## 4. 🚀 เริ่มต้นใช้งานด่วน (Quick Start)

### กรณีที่ 1: ระบบได้รับการติดตั้งแล้ว (ผู้ใช้งานทั่วไป)

1. **ใช้งานผ่าน Web Dashboard:**
   เปิด Browser ไปที่ [http://192.168.5.159:3000](http://192.168.5.159:3000)
   - เลือก Workspace ที่ต้องการ หรือปล่อยเป็น `Auto Temp`
   - เลือกโมเดลที่ต้องการรัน (`Codex`, `DeepSeek`, `Dual Mode`, หรือ `Consensus`)
   - พิมพ์ข้อความสั่งงาน แล้วกด **Run Task**

2. **ใช้งานผ่าน CLI Runner บนเครื่อง Client (Windows / Mac / Linux):**
   - **บน Windows (PowerShell):**
     ```powershell
     # สอบถามหรือสั่งงาน OpenAI Codex (ChatGPT Plus: gpt-6.1-sol)
     python "$HOME/.gemini/config/ask_models.py" --codex "วิเคราะห์โค้ดในโปรเจกต์นี้"

     # สั่งงาน DeepSeek R1 14b บน GPU Cluster
     python "$HOME/.gemini/config/ask_models.py" --deepseek "เขียนฟังก์ชันคำนวณ Fibonacci แบบ DP"

     # สั่งงานแบบ Consensus (Codex + DeepSeek ทำ Peer Review และ Harmonize ร่วมกัน)
     python "$HOME/.gemini/config/ask_models.py" --consensus "ออกแบบ Database Schema สำหรับระบบ E-commerce"
     ```
   - **บน macOS / Linux (Terminal):**
     ```bash
     python3 ~/.gemini/config/ask_models.py --codex "วิเคราะห์โค้ดในโปรเจกต์นี้"
     python3 ~/.gemini/config/ask_models.py --both "เปรียบเทียบคำตอบ 2 โมเดล"
     python3 ~/.gemini/config/ask_models.py --consensus "ออกแบบ Database Schema"
     ```

---

## 5. 💻 คู่มือการย้ายหรือตั้งค่า Client เครื่องใหม่ (New Client Machine Setup Guide)

เมื่อคุณต้องการย้ายไปทำงานบนคอมพิวเตอร์เครื่องใหม่ (เช่น โน้ตบุ๊กเครื่องใหม่, Mac, Linux หรือให้เพื่อนร่วมทีมในวงเน็ตเวิร์กเดียวกันใช้งาน) เครื่องใหม่นั้นต้องการเพียง **Python 3.8+** เท่านั้น โดยไม่ต้องติดตั้ง Node.js หรือ Redis ใดๆ ที่เครื่อง Client

### สิ่งที่ Client เครื่องใหม่ต้องการ:
1. ไฟล์ **CLI Runner (`ask_models.py`)** ติดตั้งอยู่ที่ `~/.gemini/config/ask_models.py`
2. ไฟล์ **Antigravity Rule (`proxmox-codex-bridge.md`)** ติดตั้งอยู่ที่ `~/.gemini/config/rules/proxmox-codex-bridge.md` เพื่อให้ Antigravity ส่งงานเข้า Bridge แทนการจำลองบทบาทเอง
3. สิทธิ์การเข้าถึง IP ของ Proxmox Container ผ่าน LAN หรือ VPN (Tailscale/WireGuard)

---

### วิธีที่ 1: ติดตั้งอัตโนมัติด้วยคำสั่งเดียว (One-Click Setup) [แนะนำที่สุด ⭐]

โคลน Repository มายังเครื่อง Client ใหม่ แล้วรันสคริปต์ `setup_client.py`:

#### บน Windows (PowerShell):
```powershell
git clone https://github.com/techasit5415/proxmox-codex-bridge.git
python proxmox-codex-bridge\scripts\setup_client.py
```

#### บน macOS / Linux (Terminal):
```bash
git clone https://github.com/techasit5415/proxmox-codex-bridge.git
python3 proxmox-codex-bridge/scripts/setup_client.py
```

สคริปต์จะทำการ:
1. สร้างและบันทึกการตั้งค่าถาวร `~/.gemini/config/bridge_config.json` (จำ IP/URL และ API Key อัตโนมัติ)
2. คัดลอก `ask_models.py` และสร้าง Wrapper บน Windows (`ask.bat` & `ask.ps1`)
3. ติดตั้ง Antigravity Rules ใน `GEMINI.md`, `AGENTS.md`, และ `rules/proxmox-codex-bridge.md`
4. ตั้งค่า **Antigravity MCP Server (`mcp_config.json`)** เพื่อให้ Antigravity เรียกใช้ Tool ของ Proxmox ได้โดยตรง
5. ตรวจสอบการเชื่อมต่อ HTTP API และตรวจสอบสิทธิ์ SSH Passwordless Authentication เพื่อความพร้อมใช้งาน 100%

---

### กรณีเปลี่ยน IP, ใช้ Domain หรือใช้งานนอกบ้านผ่าน VPN / Tailscale:

หากเครื่องใหม่เชื่อมต่อผ่าน IP อื่น หรือใช้ Tailscale IP ให้ใส่ Flag `--url`:
```powershell
# ตัวอย่าง: ต่อผ่าน Tailscale IP หรือ IP ใหม่
python proxmox-codex-bridge\scripts\setup_client.py --url http://100.115.92.12:3000

# ตัวอย่าง: หาก Server บังคับใช้ API Key (Bearer Auth)
python proxmox-codex-bridge\scripts\setup_client.py --url http://192.168.5.159:3000 --api-key your_secret_key
```

---

### การติดตั้ง Project Rules แยกตาม Workspace (`CS-Proj` และ `my_proj`):

นอกเหนือจาก Global Rule (`rules/proxmox-codex-bridge.md` → `~/.gemini/config/GEMINI.md`) ที่ติดตั้งให้อัตโนมัติแล้ว Repository นี้ยังเก็บ **Workspace Project Rules** แยกไว้ใน `rules/projects/` เพื่อไม่ให้กติกาเฉพาะโปรเจกต์ไปปนกับ Global Rule:

| ไฟล์ใน Repo | ปลายทางเมื่อติดตั้ง | ใช้สำหรับ |
|---|---|---|
| `rules/projects/cskmitl-ecosystem.md` | `<CS-Proj>/.agents/rules/cskmitl-ecosystem.md` | มาตรฐาน CS-KMITL (`DESIGN.md`, `Docs/VERSIONING.md`, โลโก้/ฟอนต์, multi-repo safety) |
| `rules/projects/my-proj-workspace.md` | `<my_proj>/.agents/rules/my-proj-workspace.md` | โปรเจกต์ส่วนตัว/R&D (`Microbase`, `pocketbase` read-only, `proxmox-codex-bridge`, `steelseries-oled-hub`) |

#### วิธีติดตั้งแบบอัตโนมัติผ่าน `setup_client.py` (แนะนำ):
```powershell
# Windows (PowerShell)
python proxmox-codex-bridge\scripts\setup_client.py `
  --cs-proj-dir "$HOME\Downloads\CS-Proj" `
  --my-proj-dir "$HOME\Downloads\my_proj"
```
```bash
# macOS / Linux
python3 proxmox-codex-bridge/scripts/setup_client.py \
  --cs-proj-dir "$HOME/Downloads/CS-Proj" \
  --my-proj-dir "$HOME/Downloads/my_proj"
```

#### วิธีติดตั้งแบบคัดลอกไฟล์เอง (Manual):
```powershell
# Windows (PowerShell)
New-Item -ItemType Directory -Force "$HOME\Downloads\CS-Proj\.agents\rules" | Out-Null
Copy-Item "proxmox-codex-bridge\rules\projects\cskmitl-ecosystem.md" "$HOME\Downloads\CS-Proj\.agents\rules\"

New-Item -ItemType Directory -Force "$HOME\Downloads\my_proj\.agents\rules" | Out-Null
Copy-Item "proxmox-codex-bridge\rules\projects\my-proj-workspace.md" "$HOME\Downloads\my_proj\.agents\rules\"
```
```bash
# macOS / Linux
mkdir -p "$HOME/Downloads/CS-Proj/.agents/rules"
cp proxmox-codex-bridge/rules/projects/cskmitl-ecosystem.md "$HOME/Downloads/CS-Proj/.agents/rules/"

mkdir -p "$HOME/Downloads/my_proj/.agents/rules"
cp proxmox-codex-bridge/rules/projects/my-proj-workspace.md "$HOME/Downloads/my_proj/.agents/rules/"
```

*(ไฟล์ Rule เหล่านี้ตั้ง `trigger: always_on` จึงทำงานอัตโนมัติเฉพาะเมื่อเปิด workspace นั้นๆ ใน Antigravity)*

---

### การตั้งค่า Environment Variables ถาวรบน Client (Optional):

หากคุณไม่ต้องการพิมพ์ Flag URL ทุกครั้ง สามารถตั้งค่าไว้ใน Environment ของเครื่อง Client ได้:

#### บน Windows (PowerShell):
```powershell
# ตั้งค่าถาวรสำหรับ User ปัจจุบัน
[System.Environment]::SetEnvironmentVariable('PROXMOX_BRIDGE_URL', 'http://192.168.5.159:3000/api/task', 'User')
[System.Environment]::SetEnvironmentVariable('BRIDGE_API_KEY', 'your_secret_key', 'User')
```

#### บน macOS / Linux (เพิ่มใน `~/.bashrc` หรือ `~/.zshrc`):
```bash
export PROXMOX_BRIDGE_URL="http://192.168.5.159:3000/api/task"
export BRIDGE_API_KEY="your_secret_key"
```

---

### วิธีที่ 2: ตั้งค่าด้วยตนเอง (Manual Copy):

หากไม่ต้องการรันสคริปต์ สามารถคัดลอกไฟล์ด้วยตนเอง:
1. คัดลอก `scripts/ask_models.py` ไปไว้ที่:
   - Windows: `C:\Users\<username>\.gemini\config\ask_models.py`
   - Mac/Linux: `~/.gemini/config/ask_models.py`
2. คัดลอก `rules/proxmox-codex-bridge.md` ไปไว้ที่:
   - Windows: `C:\Users\<username>\.gemini\config\rules\proxmox-codex-bridge.md`
   - Mac/Linux: `~/.gemini/config/rules/proxmox-codex-bridge.md`

---

## 6. 🛠️ คู่มือการติดตั้งตั้งแต่ศูนย์บน Proxmox (Server Installation Guide)

### ขั้นตอนที่ 1: สร้าง Proxmox LXC Container
1. ในหน้า Proxmox VE Web UI กด **Create CT**
2. เลือก Template: `ubuntu-24.04-standard`
3. ตั้งค่าระบบ:
   - **General:** Uncheck `Privileged container` (ใช้ **Unprivileged Container** เพื่อความปลอดภัย)
   - **Cores:** 2 ถึง 4 Cores
   - **Memory:** 2048 MB (2 GB) ขึ้นไป
   - **Disk:** 8 GB ถึง 16 GB
   - **Network:** กำหนด Static IP (เช่น `192.168.5.159/24`, Gateway: `192.168.5.1`)
4. สตาร์ท Container และเปิด Console

### ขั้นตอนที่ 2: ติดตั้ง Node.js, Redis, และเครื่องมือพื้นฐาน
รันคำสั่งบน Proxmox Container:
```bash
apt update && apt upgrade -y
apt install -y curl git build-essential redis-server python3 python3-pip
# Thai and English OCR for images attached to KMITL model requests
apt install -y tesseract-ocr tesseract-ocr-tha tesseract-ocr-eng

# ติดตั้ง Node.js 22.x
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt install -y nodejs

# ติดตั้ง PM2 และ Codex CLI แบบ Global
npm install -g pm2 @openai/codex

# เปิดบริการ Redis Server
systemctl enable --now redis-server
redis-cli ping  # ผลลัพธ์ต้องตอบ PONG
```

### ขั้นตอนที่ 3: ติดตั้งโค้ดโปรเจกต์
```bash
git clone https://github.com/techasit5415/proxmox-codex-bridge.git /opt/agent-bridge
cd /opt/agent-bridge
mkdir -p workspaces logs

# ติดตั้ง Dependencies และ Build Dashboard
cd /opt/agent-bridge/dashboard
npm install
npm run build
```

### ขั้นตอนที่ 4: สร้างไฟล์ Configuration `.env`
สร้างไฟล์ความลับเฉพาะเครื่อง (ห้ามนำเข้า Git):
```bash
cat << 'EOF' > /opt/agent-bridge/.env
PORT=3000
HOST=127.0.0.1
NODE_ENV=production
REDIS_HOST=127.0.0.1
REDIS_PORT=6379
WORKSPACES_DIR=/opt/agent-bridge/workspaces
KMITL_TOKEN=ใส่_token_ของ_cskmitl_ที่นี่
BRIDGE_API_KEY=
EOF

# กำหนดสิทธิ์เข้มงวด เฉพาะ root เท่านั้นที่อ่านได้
chmod 600 /opt/agent-bridge/.env
```

### ขั้นตอนที่ 5: เริ่มต้นระบบด้วย PM2 และตั้งค่า Auto-start ตอนบูต
```bash
cd /opt/agent-bridge
pm2 start ecosystem.config.cjs
pm2 save
pm2 startup systemd  # ทำตามคำสั่งที่ระบบแจ้งเพื่อผูกเข้า systemd boot
```

### ขั้นตอนที่ 6: ล็อกอิน OpenAI Codex CLI
```bash
codex login
# เปิดลิงก์ URL ที่แสดงบนจอใน Browser เพื่อยืนยันสิทธิ์ ChatGPT Plus
codex login status  # ตรวจสอบสถานะว่าแสดง Logged in
```

### ขั้นตอนที่ 7: ตั้งค่า CLI Runner บน Windows Host
คัดลอกไฟล์ `scripts/ask_models.py` มาไว้ที่ `C:\Users\<username>\.gemini\config\ask_models.py` เพื่อให้ Antigravity และคุณเรียกใช้งานได้จากทุกที่

---

## 7. ⚙️ การตั้งค่าระบบและสภาพแวดล้อม (Configuration & .env)

ไฟล์ `.env` จริงจะเก็บไว้ที่ `/opt/agent-bridge/.env` (และถูกละเว้นโดย `.gitignore` 100%):

| ตัวแปร Environment | ค่าเริ่มต้น | ความจำเป็น | คำอธิบาย |
|---|---|---|---|
| `PORT` | `3000` | ตัวเลือก | พอร์ตที่ Web Dashboard ให้บริการ |
| `HOST` | `127.0.0.1` | ตัวเลือก | ไอพีที่รับการเชื่อมต่อ (`0.0.0.0` สำหรับทุกอินเทอร์เฟซ) |
| `NODE_ENV` | `production` | จำเป็น | โหมดการทำงานของ Node.js |
| `REDIS_HOST` | `127.0.0.1` | จำเป็น | ที่อยู่ของ Redis Server |
| `REDIS_PORT` | `6379` | จำเป็น | พอร์ตของ Redis Server |
| `WORKSPACES_DIR` | `/opt/agent-bridge/workspaces` | จำเป็น | ไดเรกทอรีรากสำหรับเก็บไฟล์โค้ดของงานทั้งหมด |
| `KMITL_TOKEN` | - | จำเป็น | Bearer Token สำหรับเข้าถึง CS KMITL AI GPU Cluster |
| `BRIDGE_API_KEY` | *(ว่าง)* | จำเป็น | หากไม่ตั้งค่า Dashboard และ API จะตอบ 503 |

> [!NOTE]
> ไฟล์ `ecosystem.config.cjs` จะอ่านไฟล์ `.env` เข้าหน่วยความจำของ PM2 ตอนเริ่มต้น Service โดยตรง หากมีการแก้ไขไฟล์ `.env` ให้สั่ง `pm2 restart proxmox-codex-bridge --update-env` เสมอ

---

## 8. 🔑 คู่มือการเปลี่ยน Token และจัดการบัญชี (Token Rotation Guide)

### 8.1 วิธีเปลี่ยน `KMITL_TOKEN` (DeepSeek R1 GPU Cluster)
1. SSH เข้าไปยัง Proxmox Container:
   ```bash
   ssh root@192.168.5.159
   ```
2. แก้ไขไฟล์ `.env`:
   ```bash
   nano /opt/agent-bridge/.env
   ```
   เปลี่ยนค่า `KMITL_TOKEN=gpu_token_ใหม่` แล้วกด `Ctrl + O` บันทึก และ `Ctrl + X` ออก
3. สั่งให้ PM2 อัปเดต Environment ทันที:
   ```bash
   pm2 restart proxmox-codex-bridge --update-env
   ```

### 8.2 วิธีเปลี่ยนหรือตั้งค่า `BRIDGE_API_KEY` (API Authentication)

สร้างคีย์ด้วย `openssl rand -hex 32` และใส่ใน .env ของ PM2 โดยไม่ใส่เครื่องหมายคำพูด เบราว์เซอร์ใช้ HTTP Basic ชื่อผู้ใช้ `bridge` และรหัสผ่านเป็นคีย์เดียวกัน ส่วน API ใช้ Bearer ตามเดิม
เมื่อเข้าจากเครื่องอื่น ให้ใช้ HTTPS ผ่าน VPN หรือ reverse proxy ที่ส่งต่อ Authorization และตั้ง `ORIGIN=https://bridge.example.com` ตาม URL จริง ตรวจ HOST ใน .env เดิมด้วย เพราะค่านี้เขียนทับค่าเริ่มต้นของ PM2

ก่อนเพิ่มหรือเปลี่ยนคีย์ ให้สำรองฐานข้อมูลและ bridge-master.key หากไม่ได้ตั้ง BRIDGE_SECRET_KEY หรือ PC_AGENT_TOKEN ระบบอาจเปลี่ยนกุญแจเข้ารหัสตาม BRIDGE_API_KEY ทำให้อ่านข้อมูลลับเดิมไม่ได้ ควรวางแผนย้ายข้อมูลลับก่อนเปลี่ยนค่า

   ```ini
   BRIDGE_API_KEY=รหัสผ่านลับใหม่ที่คุณต้องการ
   ```
2. รีสตาร์ท PM2:
   ```bash
   pm2 restart proxmox-codex-bridge --update-env
   ```
3. บนเครื่อง Windows ตั้งค่า Environment Variable ใน PowerShell เพื่อให้ `ask_models.py` ใช้งานได้:
   ```powershell
   $env:BRIDGE_API_KEY="รหัสผ่านลับใหม่ที่คุณต้องการ"
   ```

### 8.3 วิธี Re-login / เปลี่ยนบัญชี OpenAI Codex (ChatGPT Plus)
```bash
ssh root@192.168.5.159
codex logout
codex login
# ทำตามขั้นตอนบนหน้าจอเพื่อผูกบัญชี ChatGPT Plus ใหม่
codex login status
```

---

## 9. 💻 คู่มือคำสั่ง CLI Runner (ask_models.py)

ไฟล์ `ask_models.py` รองรับการรับคำสั่งทั้งแบบข้อความตรงๆ หรือส่ง Path ของไฟล์ Text:

```bash
python scripts/ask_models.py [MODE] [--workspace NAME] [--sync] "<PROMPT หรือ PATH_TO_FILE>"
```

### สรุปตัวเลือกคำสั่ง (CLI Flags)

| Flag | คำอธิบาย | ตัวอย่างการใช้งาน |
|---|---|---|
| `--codex` | ส่งคำสั่งให้ **OpenAI Codex (`gpt-6.1-sol`)** เท่านั้น | `python ask_models.py --codex "สรุปหลักการ REST API"` |
| `--deepseek` | ส่งคำสั่งให้ **DeepSeek R1 (14b GPU)** เท่านั้น | `python ask_models.py --deepseek "สร้าง Binary Search ใน Python"` |
| `--both` | รันทั้งสองโมเดลพร้อมกันแบบขนาน (แยก Git Worktrees) | `python ask_models.py --both "เปรียบเทียบข้อดีของ Redis vs PostgreSQL"` |
| `--consensus` | รันระบบ Multi-Agent Consensus (Bilateral Review + Harmonize) | `python ask_models.py --consensus "ออกแบบระบบ Notification System"` |
| `--workspace` | กำหนดชื่อ Workspace ปลายทาง (หากไม่ระบุจะใช้ `auto-temp`) | `python ask_models.py --codex --workspace my-project "แก้ bug หน้า login"` |
| `--sync` | รันแบบ Synchronous ตรง ไม่ผ่าน Redis Queue | `python ask_models.py --codex --sync "ทดสอบแบบด่วน"` |

---

## 10. 📡 สัญญาการทำงานของ API และ SSE Streaming (API Specification)

### 10.1 ส่งคำสั่งสร้างงาน (`POST /api/task`)
- **Headers:** `Content-Type: application/json` และ `Authorization: Bearer <BRIDGE_API_KEY>`
- **Request Body:**
  ```json
  {
    "provider": "codex",       // "codex" | "deepseek" | "both" | "consensus"
    "prompt": "เนื้อหาคำสั่งงาน",
    "workspace": "my-project"   // หรือ "auto-temp"
  }
  ```
- **Response (HTTP 202 Accepted):**
  ```json
  {
    "success": true,
    "taskId": "task_1793698546996_4s7iu",
    "status": "queued",
    "message": "Task queued in Redis. Stream live updates at /api/task/task_1793698546996_4s7iu/events"
  }
  ```

### 10.2 สตรีมผลลัพธ์สดเรียลไทม์ (`GET /api/task/[id]/events`)
- **Format:** Server-Sent Events (`text/event-stream`)
- **Event Types:**
  - `status`: การเปลี่ยนสถานะของงาน (`queued` -> `running` -> `completed` / `failed`)
  - `stage`: ขั้นตอนปัจจุบัน (เช่น `Executing Codex...`, `Running Evidence Test Gate...`)
  - `log`: ข้อความ Log chunks แบบสด
  - `done`: งานเสร็จสิ้น ส่งผลลัพธ์และ Test Evidence ทั้งหมด
  - `error`: งานล้มเหลว พร้อมข้อความสาเหตุ

---

## 11. 🤖 โหมดการทำงานและระบบ Consensus (Execution Modes & Consensus)

```mermaid
flowchart LR
    Task["🎯 User Task Prompt"] --> PropA["🤖 1. OpenAI Codex\nInitial Proposal A"]
    Task --> PropB["🧠 2. DeepSeek R1\nInitial Proposal B"]

    PropA --> RevA["🔄 DeepSeek Audits & Reviews\nCodex Proposal A"]
    PropB --> RevB["🔄 Codex Audits & Reviews\nDeepSeek Proposal B"]

    RevA --> Harm["🏆 Consensus Orchestrator\nHarmonizes Final Code"]
    RevB --> Harm

    Harm --> Gate["🛡️ Automated Evidence Test Gate\n(npm test / pytest / syntax)"]
    Gate --> Output["📊 Comprehensive Report & Git Diff"]
```

1. **Phase 1: Dual Proposal Generation** — ทั้งสองโมเดลได้รับโจทย์เดียวกัน และคิดค้นวิธีการแก้ปัญหาอย่างอิสระบน Git Worktree ของตนเอง
2. **Phase 2: Bilateral Cross Peer Review** — DeepSeek R1 ทำหน้าที่ Audit โค้ดของ Codex พร้อมชี้จุดบกพร่อง (ผ่าน NDJSON Streaming `stream: true` ป้องกัน Nginx 504 Timeout) ในขณะที่ Codex ตรวจสอบโค้ดของ DeepSeek เพื่อหาช่องโหว่
3. **Phase 3: Final Harmonization** — นำข้อเสนอแนะและจุดแข็งของทั้งสองฝั่งมาสังเคราะห์เป็นโค้ดสุดท้ายที่สมบูรณ์ที่สุด
4. **Phase 4: Automated Test Gate** — ตรวจสอบความถูกต้องของโค้ดด้วย Test Suite หรือ Syntax Verification อัตโนมัติ

### 11.1 🌐 ระบบ DeepSeek R1 ReAct Web Agent & GitHub Auto Pre-Fetcher (`taskRunner.ts`)
เพื่อให้ **DeepSeek R1 (`14b` บน KMITL GPU)** สามารถเข้าถึงข้อมูลจากอินเทอร์เน็ตและอ่านไฟล์ใน Repository ได้ทัดเทียมกับ OpenAI Codex ระบบจึงมี 2 กลไกอัตโนมัติ:

1. **Auto Pre-Fetcher (ดึงลิงก์ GitHub & เว็บไซต์ก่อนเริ่มงานอัตโนมัติ):**
   - **ตรวจพบลิงก์ GitHub (`https://github.com/<owner>/<repo>`):** หาก Workspace ปัจจุบันเป็น Scratch Workspace (`isScratchWorkspace()`) ระบบจะโคลนแบบตื้น (`git clone --depth 1`) ลงใน `/tmp/bridge-autoclone-*` แล้วคัดลอกไฟล์เข้าสู่ Workspace ให้อัตโนมัติ จากนั้นสร้าง **Workspace Context Snapshot** (`buildWorkspaceSnapshot`) ดึงโครงสร้างไฟล์ (`git ls-files`), `README.md` และไฟล์โค้ดหลักแนบเข้า Prompt ของ DeepSeek โดยตรง ขณะที่ฝั่ง Codex สามารถอ่านไฟล์จริงจาก Working Directory เดียวกันได้ทันทีโดยไม่ต้องสั่งโคลนซ้ำ
   - **ตรวจพบลิงก์เว็บไซต์ทั่วไป (`https://...`):** ระบบจะดึงเนื้อหาหน้าเว็บผ่าน **Jina Reader (`https://r.jina.ai/...`)** พร้อม HTML-to-Text Fallback และแนบเนื้อหาเข้า Prompt ให้ DeepSeek วิเคราะห์ได้ทันที
2. **Multi-Turn ReAct Agent Loop (สูงสุด 3 รอบ):**
   DeepSeek R1 สามารถเรียกใช้เครื่องมือ (Tools) บน Proxmox CT ได้โดยตรงผ่านคำสั่ง:
   - `[TOOL:WEB_SEARCH] <คำค้นหา>` — ค้นหาข้อมูลสดจากอินเทอร์เน็ตผ่าน DuckDuckGo Lite (`https://lite.duckduckgo.com/lite/`)
   - `[TOOL:FETCH_URL] <https://...>` — เปิดอ่านเนื้อหาจาก URL ที่ต้องการ (กรอง URL ภายในด้วย `isSafePublicUrl`)
   - `[TOOL:READ_FILE] <relative/path>` — เปิดอ่านไฟล์โค้ดภายใน Workspace (ตรวจ Path/Symlink Containment ด้วย `safeReadWorkspaceFile`)
   - `[TOOL:LIST_FILES] [relative/dir]` — ดูรายชื่อไฟล์ในโฟลเดอร์ที่ระบุ (หรือรากของ Workspace หากไม่ระบุ สูงสุด 60 รายการ)
3. **ขยาย Context Window 4x (`num_ctx: 16384`) & Always-Stream (`stream: true`):**
   ส่งพารามิเตอร์ `options: { num_ctx: 16384 }` ไปยัง Ollama API ของ KMITL เพื่อขยายความจำจาก 4,096 เป็น 16,384 tokens (ช่วยลดปัญหา HTTP 400 Context Overflow) และบังคับใช้ `stream: true` ในทุกขั้นตอน (ช่วยป้องกัน Nginx ตัดสาย 504 Gateway Time-out ขณะโมเดลคิด `<think>` นานๆ)

### 11.2 📊 ระบบคำนวณ Net Tokens & การลดการกิน Token ของ Codex
- **แยก `Net Tokens` ออกจาก `Cached Tokens`:** OpenAI Codex CLI รายงาน `total_tokens` โดยรวม `cached_input_tokens` ระบบจึงคำนวณยอดหลังหัก Cached Input ด้วยสูตร **`net_tokens = Math.max(0, total_tokens - cached_input_tokens)`** และแสดงผลคู่กันทั้งบน Header (`Net Tok`), แถบ History, และ CLI (`ask_models.py`)
- **แยกประเภทงานวิเคราะห์ด้วย Keyword Heuristic (`detectTaskType` ใน `types.ts`):** คำสั่งประเภทถาม-ตอบ อธิบาย วิเคราะห์ หรือสรุป (`อธิบาย`, `วิเคราะห์`, `สรุป`, `เปรียบเทียบ`) จะถูกจัดเป็นโหมด `general` (Analysis) พร้อมแนบแนวทางใน Prompt ไม่ให้โมเดลรันเชลล์สแกนไฟล์หรือโคลน Repo ซ้ำในรอบ Peer Review / Harmonization ช่วยลดการใช้ Token ลงอย่างมากในงานประเภทปรึกษา/วิเคราะห์

---

## 12. ⚡ การทำงานของ Redis 7 Job Queue & Lease Guard

### 12.1 คำสั่ง Atomic Queue Transition (`BLMOVE`)
ระบบใช้คำสั่งของ Redis 7 ในการส่งต่องานจากคิวรอไปสู่คิวกำลังประมวลผล:
```redis
BLMOVE tasks:queue tasks:processing RIGHT LEFT 3
```
- **ประโยชน์:** ปิดช่องว่างที่งานจะสูญหาย (Zero Crash Window) หาก Worker เกิดแครชระหว่างรับงาน งานจะไม่หลุดออกจากระบบ
- **Crash Recovery (`recoverOrphanedTasks`):** เมื่อ Worker เริ่มทำงานใหม่ จะสแกน `tasks:processing` หากพบงานที่ไม่มี Lease ถือครองอยู่ จะปรับสถานะเป็น `failed` พร้อมระบุสาเหตุ เพื่อให้ระบบตรวจสอบย้อนหลังได้

### 12.2 Workspace Lease Guard & Heartbeat Renewal
- เมื่อเริ่มรันงาน ระบบจะสร้าง Lease Lock ใน Redis: `workspace:lease:<workspace_name>` ด้วยค่า TTL 15 นาที
- **Heartbeat Renewal:** ระหว่างที่งานยังประมวลผลอยู่ Worker จะส่งคำสั่ง Lua Script ต่ออายุ TTL อัตโนมัติทุกๆ 30 วินาที ป้องกัน Lease หมดอายุระหว่างรันงานที่ซับซ้อน
- **Atomic Release:** เมื่อเสร็จสิ้น จะปลดล็อคด้วย Atomic Lua Script ที่เปรียบเทียบ Token ป้องกันการลบ Lock ของผู้อื่น
- **Safe Protection:** ปุ่ม Delete Workspace และ Clean Temp จะถูกบล็อคด้วยรหัส **HTTP 409 Conflict** ทันทีหาก Workspace นั้นมีงานรันอยู่

---

## 13. 🛡️ ระบบตรวจสอบหลักฐานอัตโนมัติ (Automated Evidence Test Gate)

ระบบจะตรวจสอบโค้ดที่โมเดลแก้ไขโดยอัตโนมัติก่อนส่งมอบงาน:

```markdown
| ประเภทการตรวจ | คำสั่งที่ระบบเรียกใช้ | เกณฑ์การประเมิน |
|---|---|---|
| **Automated Test Suite** | `npm test` หรือ `pytest -q` / `python3 -m unittest` | รันชุดทดสอบจริง หาก Test ผ่านจะบันทึกสถานะ Test Gate: PASSED |
| **Automated Syntax Verification** | `node --check <file>` หรือ `python3 -m py_compile <file>` | ตรวจสอบ Syntax และไวยากรณ์ของโค้ดที่ถูกแก้ ไม่แสดงอ้างว่าผ่าน Unit Tests |
| **Not Detected / Clean** | ไม่มีไฟล์ Script ทดสอบใน Workspace | แสดงสถานะ No test suite detected ชัดเจน |
```

- ผลลัพธ์การทดสอบจะถูกแนบเป็นหลักฐาน (Command, Output, Exit Code) ใน Web Dashboard และรายงานส่งออก

---

## 14. 🔒 สถาปัตยกรรมความปลอดภัย (Security Architecture & Hardening)

ระบบได้รับการ Audit ซ้ำ 3 รอบโดย **ChatGPT (`gpt-6.1-sol`)** และได้รับการปรับปรุงความปลอดภัยระดับ Enterprise (P0 & P1 Hardening):

| มาตรการความปลอดภัย | การทำงานในโค้ด | ประโยชน์และการป้องกัน |
|---|---|---|
| **Zero-Token in Git** | แยกความลับลง `/opt/agent-bridge/.env` (chmod 600) | ไม่มี API Token ใดๆ หลุดเข้าไปใน Git Repository 100% |
| **Subprocess Sanitization** | `getSanitizedEnv()` ใน `taskRunner.ts` | ตัด `KMITL_TOKEN`, `BRIDGE_API_KEY`, และ `SSH_AUTH_SOCK` ไม่ให้ Child Process หรือ Test Scripts ขโมยไปได้ |
| **Path Traversal Guard** | `resolveSafeWorkspace()` ด้วย `path.relative` | ป้องกันการใช้ `../` หรือ Directory Sibling Prefix เพื่อหลุดออกนอกโฟลเดอร์ |
| **Canonical Symlink Guard** | ตรวจ `fs.realpathSync(target)` ใน `resolveSafeWorkspace` | สกัดกั้นการสร้าง Symbolic Link ภายใน Workspace ที่ชี้ออกไปยัง `/etc` หรือ Host Root |
| **Direct Stdin Piping** | `spawn` พร้อม `shell: false` และ Stdin Pipe | ขจัดปัญหา Shell Metacharacter Injection (`;`, `&&`, `|`, `` ` ``) สิ้นเชิง และไม่สร้างไฟล์ชั่วคราวใน `/tmp` |
| **Process Group Kill** | `detached: true` และ `process.kill(-child.pid)` | กวาดล้างทั้งโปรเซสแม่และลูกหลาน (Grandchildren) ทั้งหมดเมื่อเกิด Timeout ป้องกัน Zombie Processes |
| **Anti-OOM Buffer Cap** | จำกัด Logs ที่ 10MB (`MAX_OUTPUT_BYTES`) พร้อม Drain Stream | ป้องกัน Node.js หน่วยความจำเต็ม (OOM) เมื่อคำสั่งพ่น Output ปริมาณมหาศาล |
| **OWASP Bearer Auth** | บังคับส่ง Header `Authorization: Bearer <token>` | ตัดการรับ Token ผ่าน URL Query String (`?key=`) ป้องกัน Token รั่วใน Web Logs |
| **SSRF Guard สำหรับ Web Agent** | `isSafePublicUrl()` ใน `taskRunner.ts` | บล็อคการดึง URL ที่ชี้ไปยัง `localhost`, `127.0.0.1`, `10.x`, `172.16-31.x`, `192.168.x`, `169.254.x` และ `.local`/`.internal` ป้องกัน DeepSeek ถูกหลอกให้ยิงหา Internal Network |
| **Safe Workspace File Reader** | `safeReadWorkspaceFile()` ใน `taskRunner.ts` | บังคับตรวจ `path.resolve` และ `fs.realpathSync` ก่อนอนุญาตให้ `[TOOL:READ_FILE]` ของ DeepSeek อ่านไฟล์ภายใน Workspace เท่านั้น |

---

## 15. ⚙️ การบริหารจัดการด้วย PM2 (PM2 Operations)

ระบบ Backend และ Worker ควบคุมการทำงานผ่าน **PM2** ภายใต้ชื่อ `proxmox-codex-bridge`:

```bash
# ตรวจสอบสถานะการทำงาน หน่วยความจำ และ CPU
pm2 status

# ดู Logs สดแบบ Real-time
pm2 logs proxmox-codex-bridge

# ดู Logs ย้อนหลัง 100 บรรทัดล่าสุด (ไม่ Stream)
pm2 logs proxmox-codex-bridge --lines 100 --nostream

# รีสตาร์ท Service พร้อมโหลด Environment (.env) ใหม่
pm2 restart proxmox-codex-bridge --update-env

# บันทึกสถานะ Service ปัจจุบันสำหรับบูตเครื่อง
pm2 save
```

- **Structured Logs:** บันทึกแยกไฟล์ชัดเจนที่ `/opt/agent-bridge/logs/pm2-out.log` และ `/opt/agent-bridge/logs/pm2-error.log`
- **Memory Threshold:** ตั้งค่า `max_memory_restart: '600M'` ใน `ecosystem.config.cjs` หากโปรเซสใช้แรมเกินจะถูก Restart อัตโนมัติ

---

## 16. ❓ ตารางวิเคราะห์และแก้ปัญหา (Troubleshooting Matrix)

| ปัญหาที่พบ | สาเหตุที่เป็นไปได้ | วิธีตรวจสอบอย่างปลอดภัย | วิธีแก้ไข |
|---|---|---|---|
| **API ตอบ 401 Unauthorized** | ไม่ได้ส่ง Bearer Header หรือ Key ใน `.env` ไม่ตรง | ตรวจสอบตัวแปร `BRIDGE_API_KEY` ใน `.env` | ส่ง Header `Authorization: Bearer <key>` ให้ถูกต้อง |
| **ส่งงานแล้วได้ 202 แต่งานไม่เริ่ม** | PM2 Worker หยุดทำงาน หรือ Redis ค้าง | ตรวจ `pm2 status` และ `redis-cli ping` | สั่ง `pm2 restart proxmox-codex-bridge` |
| **ลบ Workspace แล้วตอบ 409 Conflict** | มี Task กำลังประมวลผลและถือ Lease Lock อยู่ | ตรวจสอบหน้า Dashboard แถบ Active Tasks | รองานทำงานเสร็จ หรือรอจนหมดช่วง Lease |
| **DeepSeek แจ้ง Unauthorized (401)** | `KMITL_TOKEN` ใน `.env` หมดอายุหรือไม่ถูกต้อง | ตรวจสอบ Log ใน `/opt/agent-bridge/logs/pm2-error.log` | นำ Token ใหม่มาใส่ใน `.env` แล้วสั่ง `pm2 restart ... --update-env` |
| **Codex CLI แจ้ง Not Logged In** | Session ของ ChatGPT Plus หมดอายุ | รัน `codex login status` บน Container | รัน `codex login` เพื่อยืนยันสิทธิ์ OAuth ใหม่ |
| **SSE สตรีมมิ่งไม่แสดงผลบน Browser** | Reverse Proxy บัฟเฟอร์ข้อความไว้ | ตรวจสอบการตั้งค่า Nginx (ต้องการ `proxy_buffering off;`) | ปิด Buffering บน Reverse Proxy |
| **Output Log มีข้อความ Truncated** | โปรแกรมพ่นข้อมูลออกมาเกิน 10MB | ตรวจสอบขนาด Log ใน Test Evidence | ปรับคำสั่งใน Test ให้เป็นแบบย่อ (Quiet mode เช่น `pytest -q`) |
| **Service ไม่เริ่มทำงานหลัง Reboot Proxmox** | ยังไม่ได้ผูกคำสั่ง systemd startup ของ PM2 | รัน `systemctl status pm2-root` | รัน `pm2 startup systemd` และ `pm2 save` |

---

## 17. ✨ ฟีเจอร์ Dashboard ยุคใหม่ & Windows PC Remote Agent (v2.5.0)

### 1. Editorial Light UI, Unified Multi-Turn Chat & Strict Error Visibility
- หน้า Dashboard ธีมสว่างอ่านง่าย (`IBM Plex Sans Thai`) แยกกลุ่มบทสนทนาที่ต่อเนื่องกันเป็น **Session เดียว** (แสดง badge `N turns` และ chat history bubbles)
- แสดง Error ชัดเจนผ่าน **Sticky Red Toast** (มีปุ่ม Copy) และ Inline Error Banner — ไม่กลืนข้อผิดพลาด

### 2. Markdown Renderer, Code Copy, Clipboard Paste & Image Lightbox
- เรนเดอร์คำตอบแบบ XSS-Safe Markdown (Headings, Tables, Lists, Inline/Fenced Code Blocks พร้อมปุ่ม **Copy** บนทุกบล็อกโค้ด)
- กด **`Ctrl+V`** วางภาพหน้าจอจาก Clipboard ลงช่อง Prompt เป็นไฟล์แนบได้ทันที
- ดึงภาพที่สร้างจาก **Codex built-in `image_gen`** (`$CODEX_HOME/generated_images/...`) เข้ามาแสดงใน Gallery ของแชทอัตโนมัติ พร้อม **Fullscreen Image Lightbox** (ซูม / สลับรูป / ดาวน์โหลด)

### 3. Interactive Workspace File Explorer & Live HTML Preview
- แท็บ **Files** ค้นหาและเปิดอ่านไฟล์โค้ดใน Workspace (รวม scratch `temp-*`) พร้อมปุ่ม **Live Preview** สำหรับไฟล์ `.html` ใน sandboxed `<iframe>` (`sandbox="allow-scripts allow-forms allow-modals"`)

### 4. Slash Commands, Saved Presets & Multi-Turn Session Export
- พิมพ์ `/` ในช่อง Prompt เพื่อเรียกใช้ Built-in Slash Presets (`/review`, `/fix`, `/gen-img`, `/html`, `/explain`, `/test`, `/commit`, `/pc`) หรือเพิ่ม/ลบ Custom Presets ของตัวเองในปุ่ม **Presets**
- เมนู **Export** ส่งออกครบทั้ง Multi-Turn Session เป็นไฟล์ `.md` หรือกด **Copy Session Markdown**

### 5. Scheduled Cron Agent Jobs (→ Discord Webhook)
- กดปุ่ม **Cron** ที่แถบ Header เพื่อสร้างงานตั้งเวลาแบบ 5-field Cron (เช่น `*/15 * * * *`, `0 9 * * *`) ให้ AI รันงานอัตโนมัติและส่งผลสรุปเข้า Discord Webhook (`DISCORD_WEBHOOK_URL`)

### 6. Windows Outbound Local PC Agent (`pc-agent/`), Screen Capture & Approval Gate
- เชื่อมต่อคอมพิวเตอร์ Windows ของคุณเข้ากับ Proxmox Bridge แบบ **Outbound HTTP Long-Polling** (ไม่ต้องเปิดพอร์ตบน Windows ผ่าน NAT / OPNsense ได้ตรงๆ และ re-register อัตโนมัติเมื่อ Server restart)
- **ความปลอดภัย 3 ระดับ:** Token Auth (`PC_AGENT_TOKEN`) + **Approval Gate** (เด้งปุ่ม Approve/Reject บน Dashboard สำหรับคำสั่งลบไฟล์/ปิดโปรเซส/แก้ Service) + **Destructive Command Blocklist** ทั้งฝั่ง Server และ Windows
- **PC Screen Capture & Local AI Support:** กดปุ่ม **Screenshot** ในหน้าต่าง PC หรือสั่ง Codex ภาษาไทย (*"ดูหน้าจอคอมฉันตอนนี้หน่อย"*) เพื่อให้ AI จับภาพหน้าจอ PNG ไปวิเคราะห์ได้ทันที และรองรับ `[TOOL:PC_EXEC]` ให้ **Local AI (`DeepSeek R1` / `KMITL GPU`)** สั่งรัน PowerShell บน Windows PC ได้เองผ่าน Approval Gate + Blocklist เดียวกัน
- **Silent Auto-Start:** รัน `.\pc-agent\install-startup.ps1 -StartNow` เพื่อให้ Agent รันเงียบๆ ในพื้นหลังทุกครั้งที่เปิดเครื่อง Windows (ถอดออกด้วย `uninstall-startup.ps1`)
- **วิธีตั้งค่า Env ถาวรและเปิดใช้งานบน Windows (PowerShell):**
  ```powershell
  # 1) ตั้งค่า User Environment Variable ถาวร (ใช้ single quotes เพื่อกันเครื่องหมาย $ เพี้ยน)
  [Environment]::SetEnvironmentVariable('PC_AGENT_URL', 'http://192.168.1.254:3001', 'User')
  [Environment]::SetEnvironmentVariable('PC_AGENT_TOKEN', '<ใส่_TOKEN_ที่ถูกต้องตรงนี้>', 'User')

  # 2) เคลียร์ค่าเก่าในหน้าต่างปัจจุบันแล้วรัน (หรือพิมพ์ bridge หากตั้ง alias ใน $PROFILE แล้ว)
  $env:PC_AGENT_URL = $null; $env:PC_AGENT_TOKEN = $null; bridge
  ```

### 7. Two-Way Discord Bot (`discord-bot/bot.mjs`)
- สั่งงาน **OpenAI Codex (`!ask`)**, **DeepSeek R1 (`!ds`)**, **คุม Windows PC (`!pc`)**, **จับภาพหน้าจอส่งเข้า Discord (`!screen`)**, และเช็คสถานะ (`!status`) จากมือถือได้ทุกที่ (Zero-dependency ใช้ Node.js 22+ built-in WebSocket + Fail-Closed `DISCORD_ALLOWED_USER_IDS`)
- อ่านคู่มือตั้งค่าฉบับเต็มได้ที่ [docs/PC_AGENT_AND_DISCORD_BOT.md](docs/PC_AGENT_AND_DISCORD_BOT.md) และ [discord-bot/README.md](discord-bot/README.md)

### 8. Cloud AI Token Quota Tracker (`OpenAI / Codex`, `Claude`, `Gemini`)
- แสดง **Quota Pill (`Quota XX%`)** บนแถบ Header และหน้าต่าง [QuotaModal.svelte](dashboard/src/lib/components/QuotaModal.svelte) สำหรับติดตาม **% Token ที่เหลือ** เฉพาะค่าย Cloud AI:
  - **OpenAI Codex CLI (ChatGPT Plus):** อ่าน `rate_limits` จริงจาก `/root/.codex/sessions/*.jsonl` แสดงทั้ง **5h Window** และ **Weekly Window** พร้อมเวลารีเซ็ต
  - **OpenAI API & Claude API:** จับค่าจริงจาก HTTP Rate-Limit Headers (`x-ratelimit-remaining-tokens`, `anthropic-ratelimit-tokens-remaining`)
  - **Gemini & Daily Budget:** คำนวณ `% เหลือ` จากยอดใช้งาน 24 ชม. เทียบกับ Daily Budget ที่ปรับตั้งเองได้ + แสดง **Context Window % ที่เหลือ** (`Ctx เหลือ XX%`) บนทุกคำตอบของ OpenAI / Claude / Gemini
- **Unified SQLite Store (`tasks_history.sqlite`) + AES-256-GCM Secret Encryption:** ยุบรวมประวัติแชท (`tasks`), รายชื่อโมเดล (`ai_models`), งานตั้งเวลา (`scheduled_jobs`), และโควต้า (`quota_budgets`/`quota_headers`) ลงใน SQLite ไฟล์เดียว พร้อมเข้ารหัส API Key ที่เพิ่มผ่านหน้าเว็บด้วย **AES-256-GCM (`enc:v1:...`)** และ auto-migrate จากไฟล์ JSON เดิมอัตโนมัติ

### 9. สลับ Server IP/URL ด่วนใน VS Code Extension (`v1.12.0`) & Antigravity CLI (`ask_models.py`)
- **VS Code Extension:** คลิกปุ่ม **`🌐 <host:port>`** บนหัว Sidebar Chat หรือเรียก Command Palette → **`Proxmox Bridge: Switch Server IP / URL`** เพื่อสลับระหว่าง `OPNsense (192.168.1.254:3001)`, `LAN (192.168.5.159:3000)`, หรือพิมพ์ IP ใหม่ (บันทึกใน `proxmoxBridge.savedUrls` อัตโนมัติ)
- **Antigravity Chat / CLI (`ask_models.py`):**
  ```powershell
  python "$HOME/.gemini/config/ask_models.py" --set-url http://192.168.1.254:3001   # สลับและบันทึกถาวร
  python "$HOME/.gemini/config/ask_models.py" --list-urls                           # ดู IP ปัจจุบันและรายการที่บันทึก
  ```
  ดูรายละเอียดเพิ่มเติมใน [docs/IDE_INTEGRATION.md](docs/IDE_INTEGRATION.md)

---

## 18. 📝 บันทึกประวัติการพัฒนา (Changelog)

### v2.6.1 (Multi-Page SvelteKit Dashboard & Custom SVG Branding)
- **Multi-Page App Architecture**: แยกหน้า Web Dashboard ออกเป็นหลาย Path ผ่าน Shared Navigation Bar ใน `+layout.svelte` (`Header.svelte` + Global `ToastStack`):
  - `/` — **Chat**: Multi-Agent Chat, Workspaces & History แบบโล่งสะอาดตา
  - `/pc` — **PC Control**: ควบคุม Windows PC ระยะไกล, Live Screenshot, Approval Gate และ PowerShell Terminal แบบเต็มหน้า
  - `/cron` — **Cron Jobs**: ตั้งเวลา Scheduled Cron Agent Jobs (`Cron → Discord`)
  - `/analytics` — **Analytics & Quota**: สถิติการใช้งาน, Cloud AI Token Quota (`%` คงเหลือ) และทดสอบ Discord Webhook
  - `/models` — **Models**: จัดการ AI Models และ API Keys ที่เข้ารหัส AES-256-GCM ใน SQLite
  - `/browser-lab` — **Browser Lab**: ปรับธีมเป็น Editorial Light Theme ให้กลมกลืนทั้งแอป
- **Custom Hand-Crafted SVG Branding**: เปลี่ยนไอคอน generic เป็น Custom SVG (`BridgeLogo.svelte`, `dashboard/static/favicon.svg`, `vscode-extension/media/bridge-icon.svg`)
- **One-Click Self-Update Button (`Header.svelte` + `/api/system/update`)**: แสดงป้ายเวอร์ชัน `v2.6.1` (ดึงจาก `package.json`), เช็ก commit ใหม่จาก `origin/main`, กด `Update & Restart` เพื่อรัน `git pull --ff-only && npm run build && pm2 restart` พร้อม auto-reload หน้าเว็บ
- **Slash Tool Picker (`/`) & Auto Web Search**: เมนู `/search`, `/fetch`, `/pc` (รองรับทั้ง PowerShell และภาษาคน/แคปหน้าจอ), `/screen`, `/test`, `/diff`, `/files`, `/read`, `/grep` ใช้ได้ทั้ง DeepSeek R1 และ Custom Models (`MiniMax-M4`, Claude, Gemini, Ollama) พร้อมต่อท้ายลิงก์แหล่งข้อมูลจริงอัตโนมัติ
- **MiniMax / OpenAI-Compatible Parser (`openaiCompat.ts`)**: ดัก HTTP-200 error payloads (`base_resp`), รองรับ `reasoning_content`, และเพิ่ม `max_tokens` ตอนเทสต์การเชื่อมต่อ
- **Chat & UI Polish**: เพิ่ม dropdown เลือกโมเดลในแถบถามต่อด้านล่าง, ซ่อน `TaskInput` ด้านบนระหว่างเปิดแชท, แก้ CSRF 403 ของปุ่ม `Stop` หลัง reverse proxy, และปรับหน้า Analytics/Quota ให้เรียบสะอาดตา (เอา badge `SQLite FTS5` / `(.env)` / `Sparkles` และ gradient จัดๆ ออก)

### v2.6.0 (Windows Silent Auto-Start, PC Screen Capture, 3-Tier Approval Gate & Two-Way Discord Bot)
- **Windows Silent Auto-Start (`pc-agent/`)**: เพิ่ม `launch_silent.vbs`, `install-startup.ps1`, และ `uninstall-startup.ps1` รัน PC Agent เงียบๆ ในพื้นหลังตอนเปิดเครื่อง Windows พร้อม auto-re-register (`410 Gone`) และ `globalThis` shared state
- **PC Screen Capture**: เพิ่ม `POST/GET /api/pc-agent/screenshot`, จับภาพหน้าจอ Windows ด้วย PowerShell GDI+ ใน `agent.mjs`, ปุ่ม **Screenshot** + Lightbox ใน `RemotePcModal.svelte`, และสอน Codex ให้จับภาพหน้าจอไปอ่านด้วย `view_image`
- **3-Tier Approval Gate**: แยกคำสั่ง PC เป็น `safe` / `needs_approval` / `blocked` พร้อม `/api/pc-agent/approvals`, แถบ Approve/Reject บนหน้าหลักและใน Modal, และ Badge แจ้งเตือนบนปุ่ม **PC**
- **Two-Way Discord Bot (`discord-bot/bot.mjs`)**: Bot Zero-Dependency บน Node 22+ รองรับ `!ask`, `!codex`, `!ds`, `!pc`, `!screen`, `!status`, `!help` พร้อม Fail-Closed `DISCORD_ALLOWED_USER_IDS`
- **Inline Bottom Live Stream**: ย้าย `LiveStreamPanel` มาต่อท้ายด้านล่างสุดของแชทพร้อม auto-scroll
- **Comprehensive Docs**: เพิ่ม [docs/PC_AGENT_AND_DISCORD_BOT.md](docs/PC_AGENT_AND_DISCORD_BOT.md) และ [discord-bot/README.md](discord-bot/README.md)

### v2.5.0 (Editorial Light UI, Unified Sessions, Codex Image Harvesting, Live HTML Preview, Cron Scheduler & Windows PC Agent)
- **Editorial Light Theme & Unified Chat Sessions**: รีดีไซน์หน้า Dashboard เป็นธีมสว่างสะอาดตา, รวมแชทหลาย Turn เป็น Session เดียว (`getSessionMessages`), และระบบแจ้งเตือน Error แบบ Sticky Toast + Inline Banner
- **XSS-Safe Markdown + Code Copy + Image Lightbox + Clipboard Paste**: เพิ่ม `MarkdownRenderer.svelte`, ปุ่ม Copy บนทุก code block, `ImageLightbox.svelte`, และ `Ctrl+V` วางรูปลงช่อง Prompt
- **Codex Built-in `image_gen` Harvesting**: ดึงรูปใหม่จาก `$CODEX_HOME/generated_images/...` เข้า Workspace อัตโนมัติและเสิร์ฟผ่าน `/api/workspaces/[name]/file`
- **Interactive File Explorer & Live HTML Preview**: เพิ่ม `WorkspaceFilesTab.svelte` และ `GET /api/workspaces/[name]/files` พร้อม sandboxed iframe preview สำหรับไฟล์ `.html`
- **Slash Commands, Saved Presets & Multi-Turn Session Export**: เพิ่ม `presets.ts` และอัปเกรด Export เป็น Multi-Turn Session Markdown Report + Copy Session
- **Scheduled Cron Agent Jobs**: เพิ่ม `scheduler.ts`, `/api/schedules`, และ `SchedulesModal.svelte` ตั้งเวลาให้ AI รันอัตโนมัติพร้อมส่งเข้า Discord
- **Windows Outbound Local PC Agent**: เพิ่ม `pcAgent.ts`, `/api/pc-agent/*`, `RemotePcModal.svelte`, `/pc <cmd>` ในแชท และ `pc-agent/agent.mjs` พร้อม Token Auth + Destructive Blocklist (17/17 Vitest tests)

### v2.4.0 (Modular Runner, SQLite FTS5, Live Token Streaming, Follow-up Threads, Discord Alerts, Git Actions & Animated UI)
- **Modular Runner Architecture (`dashboard/src/lib/runner/`)**: แตก `taskRunner.ts` (1,960 บรรทัด) ออกเป็นโมดูลแยกหน้าที่ชัดเจน (`workspace.ts`, `git.ts`, `web.ts`, `attachments.ts`, `codex.ts`, `providers.ts`, `abortRegistry.ts`, `discord.ts`) พร้อมย้าย legacy files (`server.mjs`, `web-server.mjs`) ไปยัง `legacy/`
- **SQLite FTS5 History Store (`dashboard/src/lib/history.ts`)**: ย้ายจาก JSON limit 50 ไปใช้ `node:sqlite` (`DatabaseSync` บน Node 22.5+) พร้อม FTS5 Full-Text Search, auto-migration จาก `tasks_history.json`, ลบ task รายตัว, เก็บไม่จำกัด และ JSON fallback
- **Live Token Streaming & Follow-up Threads**: ส่ง token สด (`thinking` / `content`) ผ่าน Redis PubSub → SSE แสดงผลแบบเรียลไทม์บน `LiveStreamPanel.svelte` และรองรับ `parentTaskId` เพื่อถามต่อยอดแบบ Multi-turn Thread
- **Cancel Running Tasks & Retry**: เพิ่ม `abortRegistry.ts` สำหรับหยุดทั้งงานที่รอในคิวและงานที่กำลังรันอยู่ (`kill` process group + `AbortController`) พร้อมปุ่ม Retry
- **Discord Webhook Notifications**: แจ้งเตือน rich embed อัตโนมัติเมื่อ task เสร็จสิ้น / ล้มเหลว / ถูกยกเลิก ผ่าน `DISCORD_WEBHOOK_URL` ใน `.env` พร้อม endpoint ทดสอบ `POST /api/notifications/test`
- **Git Workflow Actions & Usage Analytics**: เพิ่ม `GitActionsBar.svelte` (`GET/POST /api/workspaces/[name]/git`) สำหรับ Switch branch, Commit, Pull, Push, Discard และ `AnalyticsModal.svelte` (`GET /api/analytics`) แสดง KPI, Success Rate, Net Tokens, Avg Latency และกราฟรายวัน
- **Secret Hygiene & Automated Tests**: รองรับ `env:VAR_NAME` ใน `models.ts`, ลบ dependency ซ้ำ `@lucide/svelte`, และเพิ่ม Vitest test suite (`npm test` ใน `dashboard/`)
- **Lively UI Micro-Animations**: เพิ่ม motion utilities (`layout.css`), Svelte transitions (`fly`, `scale`, `slide`, `fade`), `ToastStack.svelte`, syntax-colored `DiffViewer.svelte`, และรองรับ `prefers-reduced-motion`

### v2.3.0 (DeepSeek Web Agent, Auto Pre-Fetcher, Net Token Tracking & Consensus UX Overhaul)
สรุปรายละเอียดการแก้ไขแยกตามไฟล์และส่วนประกอบ (`แก้ไรไปส่วนไหน`):

| ไฟล์ที่แก้ไข | ส่วนประกอบ | รายละเอียดการแก้ไข |
|---|---|---|
| `dashboard/src/lib/taskRunner.ts` | **DeepSeek Engine & Pre-Fetcher** | • สร้าง `callKmitlDeepSeekStream()` ใช้ `stream: true` และ `options: { num_ctx: 16384 }` ทั้งรอบแรกและรอบ Peer Review แก้ปัญหา **504 Gateway Time-out** และ **400 Context Overflow (4096 tokens)**<br>• เพิ่ม `autoCloneGitHubRepoIfNeeded()` และ `buildWorkspaceSnapshot()` โคลนลิงก์ GitHub อัตโนมัติและดึงโครงสร้างโค้ดให้ทั้ง DeepSeek & Codex<br>• เพิ่ม `prefetchPromptWebUrls()`, `fetchWebPageText()`, `searchWebDuckDuckGo()` และ **ReAct Agent Loop** (`[TOOL:WEB_SEARCH]`, `[TOOL:FETCH_URL]`, `[TOOL:READ_FILE]`, `[TOOL:LIST_FILES]`) พร้อม `isSafePublicUrl()` (SSRF Guard) และ `safeReadWorkspaceFile()`<br>• เพิ่มคำสั่งจำกัดการรันเชลล์ซ้ำของ Codex ในรอบ Peer Review / Harmonization และปรับ `runTestGate()` ให้รองรับ `unittest discover -s tests` |
| `dashboard/src/lib/types.ts` | **Token Math & Task Classifier** | • เพิ่มฟิลด์ `net_tokens`, ฟังก์ชัน `getNetTokens()`, `fmtTokenBadge()` แยก Token ที่ประมวลผลจริงออกจาก `cached_input_tokens`<br>• ปรับปรุง `detectTaskType()` ให้แยกงานวิเคราะห์/สรุป (`general`) ออกจากงานเขียน/แก้ไฟล์โค้ด (`code`) อย่างแม่นยำ<br>• เพิ่ม `diskFree`, `diskPercent`, `processingCount` ใน `SystemStatus` |
| `dashboard/src/routes/api/status/+server.ts` | **System Status API (Queue & Disk)** | • วัดพื้นที่ดิสก์คงเหลือ (`diskFree`) และเปอร์เซ็นต์ที่ใช้ (`diskPercent`) จากพาร์ทิชันของ `WORKSPACES_DIR`<br>• อ่านจำนวนคิวรอ (`queueLength` จาก `tasks:queue`) และงาน in-flight (`processingCount` จาก `tasks:processing`) พร้อมกันด้วย Redis `multi()` pipeline (และส่งค่า `null` เมื่อ Redis Offline)<br>• เพิ่ม Cache 10 วินาทีสำหรับ `getSessionTokens()` เพื่อลด I/O ระหว่างการ Polling |
| `dashboard/src/lib/components/Header.svelte` | **Top Status Bar UI** | • อัปเดตสถานะผ่าน Polling ทุก 5 วินาที แสดงป้าย **คิวงาน (`คิว: X รอ · Y รัน` หรือ `Offline`)** และ **พื้นที่ดิสก์คงเหลือ (`พท.เหลือ: XXG`)** พร้อมสีแจ้งเตือนตามระดับการใช้งาน (`<75%` เขียว, `75-89%` เหลือง, `>=90%` แดง) |
| `dashboard/src/routes/+page.svelte` | **Main State & Refresh Fix** | • แก้บั๊ก `onMount` และ `fetchWorkspaces` ที่เคยบังคับเลือก `workspaces[0]` (`Android-Tv`) ทุกครั้งที่ Refresh หน้าเว็บ ให้คงสถานะเริ่มต้นที่ `'all'` (`Auto Temp` / ไม่เลือกโปรเจกต์) เสมอ และไม่บังคับสลับ Workspace หลังรันงานเสร็จ |
| `dashboard/src/lib/components/WorkspaceSidebar.svelte` | **Workspace Navigation UI** | • แยก **โปรเจกต์หลัก** ออกจากโฟลเดอร์ชั่วคราว และยุบรวมโฟลเดอร์ `temp-*` ไว้ใน **Collapsible Accordion** ที่พับเก็บเป็นค่าเริ่มต้น (และกางออกอัตโนมัติหากเลือกโฟลเดอร์ `temp-*`) เพื่อไม่ให้ดันกล่อง `History` ตกขอบจอ |
| `dashboard/src/lib/components/HistorySidebar.svelte` | **History Search & Filter UI** | • เพิ่มช่องค้นหาประวัติ (`ค้นหาประวัติแชท หรือคำสั่ง...`), ตัวกรองตามโปรเจกต์และโหมด AI, ปุ่ม `+ งานใหม่`, แสดง `Net Tokens` และตัดคำนำหน้า `temp-` ให้อ่านง่าย |
| `dashboard/src/lib/components/TaskInput.svelte` | **Prompt Composer UI** | • เพิ่มป้ายแสดง **พื้นที่รันงาน (`Auto Temp` หรือชื่อโปรเจกต์)** พร้อม Dropdown สลับโปรเจกต์ด่วนในกล่อง Prompt, คำอธิบายแต่ละโหมด AI และซ่อนช่อง `Branch: auto` ไว้ในปุ่มย่อ |
| `dashboard/src/lib/components/ResultsViewer.svelte` | **Empty State & Quick Starters** | • เปลี่ยนหน้าว่าง (`Waiting for execution...`) เป็นหน้า **"วันนี้อยากให้ช่วยอะไร?"** พร้อมการ์ดเทมเพลตเริ่มต้นด่วน 4 รูปแบบ และรายการเปิดดูงานล่าสุด 4 งาน |
| `scripts/ask_models.py` | **CLI Bridge Runner** | • แสดงผล `Net Tokens` คู่กับ `Total / Cached / Output Tokens` ใน Terminal |

### v2.2.0 (Security & Architecture Hardening - Post Audit)
- 🛡️ **P0 Hardening:** เพิ่ม Canonical Realpath Symlink Guard ป้องกัน Symlink Escape
- 🧹 **P0 Hardening:** ตัด `SSH_AUTH_SOCK` และ `CODEX_CONFIG_DIR` ออกจากการสืบทอดไปยัง Subprocesses
- 🔒 **P0 Hardening:** ยกเลิกการรับ Key ผ่าน URL (`?key=`) บังคับใช้เฉพาะ Bearer Header ตามมาตรฐาน OWASP
- 🌲 **P0 Hardening:** ปรับใช้ Process Group (`detached: true` + `kill -pid`) กำจัด Grandchildren / Zombie
- ⚡ **P1 Hardening:** เปลี่ยนมาใช้คำสั่ง Redis 7 `BLMOVE` แบบ Atomic Queue-to-Processing
- 🔄 **P1 Hardening:** เพิ่มระบบ `recoverOrphanedTasks` กู้คืนงานที่ค้างตอนบูตระบบอย่างปลอดภัย
- 🛡️ **P1 Hardening:** จำกัดเพดาน Memory Buffer ที่ 10MB พร้อมระบบ Stream Draining ป้องกัน Node.js OOM

### v2.1.0 (Job Queue & PM2 Process Management)
- ⚡ ติดตั้งระบบ Redis 7 Job Queue รองรับงานแบบ Asynchronous (HTTP 202 Accepted + taskId)
- 📡 เพิ่มระบบ Server-Sent Events (SSE) ผ่าน Redis PubSub สตรีมมิ่ง Logs และสถานะแบบสด
- 🔒 สร้างระบบ Workspace Lease Guard พร้อม Heartbeat Renewal และ Atomic Lua Release
- ⚙️ ย้ายการจัดการ Service ทั้งหมดขึ้นควบคุมด้วย PM2 (`ecosystem.config.cjs`) พร้อม Memory Cap 600M
- 🛡️ เพิ่ม Automated Evidence Test Gate แยกประเภท Test Suite และ Syntax Verification

### v2.0.0 (Multi-Agent Consensus Platform)
- 🤝 เปิดตัวระบบ Multi-Agent Consensus Loop (Bilateral Peer Review ระหว่าง Codex และ DeepSeek)
- 🌲 เพิ่มระบบ Git Worktree Isolation สำหรับการทดสอบโค้ดแบบขนาน (Dual Model Compare)
- 🌐 อัปเกรดหน้า Web Dashboard สู่ Svelte 5 Runes พร้อมระบบ Export รายงานแบบ Markdown, Git Patch และ JSON

---

## 📄 ลิขสิทธิ์ (License)

โครงการนี้เผยแพร่ภายใต้ [MIT License](LICENSE) สามารถนำไปใช้งาน ปรับแต่ง และพัฒนาต่อได้อย่างอิสระ
