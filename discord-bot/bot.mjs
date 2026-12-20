#!/usr/bin/env node
/**
 * Proxmox Codex Bridge — Zero-Dependency Two-Way Discord Bot (Node.js 22+)
 * Control OpenAI Codex, DeepSeek R1, and your Windows PC directly from Discord (mobile/desktop).
 *
 * Required .env variables:
 *   DISCORD_BOT_TOKEN=<Discord Bot Token>
 *   DISCORD_ALLOWED_USER_IDS=<Your Discord User ID, comma-separated>
 * Optional:
 *   BRIDGE_URL=http://127.0.0.1:3000
 *   BRIDGE_API_KEY=<if configured>
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootEnvPath = path.resolve(__dirname, '..', '.env');

// Load .env from repo root if variables are not already present
if (fs.existsSync(rootEnvPath)) {
	for (const line of fs.readFileSync(rootEnvPath, 'utf8').split(/\r?\n/)) {
		const trimmed = line.trim();
		if (!trimmed || trimmed.startsWith('#') || !trimmed.includes('=')) continue;
		const idx = trimmed.indexOf('=');
		const k = trimmed.slice(0, idx).trim();
		const v = trimmed.slice(idx + 1).trim().replace(/^["']|["']$/g, '');
		if (!process.env[k]) process.env[k] = v;
	}
}

const BOT_TOKEN = (process.env.DISCORD_BOT_TOKEN || '').trim();
const ALLOWED_USERS = new Set(
	(process.env.DISCORD_ALLOWED_USER_IDS || '')
		.split(',')
		.map((s) => s.trim())
		.filter(Boolean)
);
const BRIDGE_URL = (process.env.BRIDGE_URL || `http://127.0.0.1:${process.env.PORT || '3000'}`).replace(/\/+$/, '');
const BRIDGE_API_KEY = (process.env.BRIDGE_API_KEY || '').trim();

if (!BOT_TOKEN) {
	console.error('[Discord Bot] ERROR: DISCORD_BOT_TOKEN is not set in .env');
	process.exit(1);
}
if (ALLOWED_USERS.size === 0) {
	console.error('[Discord Bot] ERROR: DISCORD_ALLOWED_USER_IDS is empty (fail-closed for security).');
	console.error('Set DISCORD_ALLOWED_USER_IDS=<your_discord_user_id> in .env');
	process.exit(1);
}

const DISCORD_API = 'https://discord.com/api/v10';
// GUILDS (1) | GUILD_MESSAGES (512) | DIRECT_MESSAGES (4096) | MESSAGE_CONTENT (32768)
const GATEWAY_INTENTS = 1 | 512 | 4096 | 32768;

function bridgeHeaders() {
	const h = { 'Content-Type': 'application/json' };
	if (BRIDGE_API_KEY) h['Authorization'] = `Bearer ${BRIDGE_API_KEY}`;
	return h;
}

async function discordSendMessage(channelId, content, replyToId) {
	const chunks = [];
	const text = String(content || '(empty)');
	for (let i = 0; i < text.length; i += 1900) {
		chunks.push(text.slice(i, i + 1900));
	}
	for (let i = 0; i < Math.min(chunks.length, 4); i++) {
		const payload = { content: chunks[i] };
		if (i === 0 && replyToId) {
			payload.message_reference = { message_id: replyToId };
		}
		await fetch(`${DISCORD_API}/channels/${channelId}/messages`, {
			method: 'POST',
			headers: {
				Authorization: `Bot ${BOT_TOKEN}`,
				'Content-Type': 'application/json'
			},
			body: JSON.stringify(payload)
		});
	}
}

async function discordSendImage(channelId, pngBuffer, filename, caption, replyToId) {
	const form = new FormData();
	const payload = { content: caption || '' };
	if (replyToId) payload.message_reference = { message_id: replyToId };
	form.append('payload_json', JSON.stringify(payload));
	form.append('files[0]', new Blob([pngBuffer], { type: 'image/png' }), filename);

	await fetch(`${DISCORD_API}/channels/${channelId}/messages`, {
		method: 'POST',
		headers: { Authorization: `Bot ${BOT_TOKEN}` },
		body: form
	});
}

async function triggerTyping(channelId) {
	try {
		await fetch(`${DISCORD_API}/channels/${channelId}/typing`, {
			method: 'POST',
			headers: { Authorization: `Bot ${BOT_TOKEN}` }
		});
	} catch {}
}

async function runBridgeTask(prompt, provider = 'codex') {
	const submitRes = await fetch(`${BRIDGE_URL}/api/task`, {
		method: 'POST',
		headers: bridgeHeaders(),
		body: JSON.stringify({ workspace: 'auto-temp', prompt, provider })
	});
	const submitData = await submitRes.json();
	if (!submitRes.ok || !submitData.taskId) {
		throw new Error(submitData?.error || `Submit HTTP ${submitRes.status}`);
	}

	const taskId = submitData.taskId;
	const deadline = Date.now() + 10 * 60 * 1000;
	while (Date.now() < deadline) {
		await new Promise((r) => setTimeout(r, 2500));
		const pollRes = await fetch(`${BRIDGE_URL}/api/task/${encodeURIComponent(taskId)}`, {
			headers: bridgeHeaders()
		});
		if (!pollRes.ok) continue;
		const pollData = await pollRes.json();
		const task = pollData.task;
		if (!task) continue;
		if (task.status === 'completed') {
			const res = task.result || {};
			return res.answer || res.logs || '(Completed with empty output)';
		}
		if (task.status === 'failed' || task.status === 'cancelled') {
			throw new Error(task.error || `Task ${task.status}`);
		}
	}
	throw new Error(`Task ${taskId} timed out waiting for completion`);
}

async function handleCommand(msg) {
	if (!msg || msg.author?.bot) return;
	const userId = msg.author?.id;
	const content = (msg.content || '').trim();
	if (!content.startsWith('!')) return;

	if (!ALLOWED_USERS.has(userId)) {
		return; // Silently ignore unauthorized users
	}

	const channelId = msg.channel_id;
	const msgId = msg.id;
	const [cmdRaw, ...rest] = content.split(/\s+/);
	const cmd = cmdRaw.toLowerCase();
	const arg = rest.join(' ').trim();

	try {
		if (cmd === '!help') {
			await discordSendMessage(
				channelId,
				[
					'**Proxmox Codex Bridge Bot Commands**',
					'- `!ask <คำถาม>` / `!codex <คำถาม>` — สั่งงาน OpenAI Codex (คุม PC อัตโนมัติได้ถ้า PC ออนไลน์)',
					'- `!ds <คำถาม>` — สั่งงาน DeepSeek R1 (Local GPU)',
					'- `!pc <PowerShell>` — รันคำสั่งบน Windows PC โดยตรง',
					'- `!screen` — จับภาพหน้าจอ Windows PC ส่งเข้า Discord',
					'- `!status` — เช็คสถานะ Proxmox RAM, Queue, และ Windows PC'
				].join('\n'),
				msgId
			);
			return;
		}

		if (cmd === '!status') {
			await triggerTyping(channelId);
			const [stRes, pcRes] = await Promise.all([
				fetch(`${BRIDGE_URL}/api/status`, { headers: bridgeHeaders() }),
				fetch(`${BRIDGE_URL}/api/pc-agent/agents`, { headers: bridgeHeaders() })
			]);
			const st = await stRes.json();
			const pc = await pcRes.json();
			const onlinePcs = (pc.agents || []).filter((a) => a.online);
			const pcLines =
				onlinePcs.length > 0
					? onlinePcs.map((a) => `🟢 \`${a.hostname}\` (${a.username} · ${a.platform})`).join('\n')
					: '🔴 ไม่มี Windows PC เชื่อมต่ออยู่';
			await discordSendMessage(
				channelId,
				`**Proxmox Bridge Status**\n- Redis: \`${st.redisStatus || 'unknown'}\` (Wait: ${st.queueLength ?? 0} / Run: ${st.processingCount ?? 0})\n- RAM: \`${st.memoryUsage || 'N/A'}\` · Disk Free: \`${st.diskFree || 'N/A'}\`\n**Windows PC Agents:**\n${pcLines}`,
				msgId
			);
			return;
		}

		if (cmd === '!screen') {
			await triggerTyping(channelId);
			const res = await fetch(`${BRIDGE_URL}/api/pc-agent/screenshot`, {
				method: 'POST',
				headers: bridgeHeaders(),
				body: '{}'
			});
			const data = await res.json();
			if (!res.ok || !data.screenshot?.url) {
				throw new Error(data?.error || `HTTP ${res.status}`);
			}
			const imgRes = await fetch(`${BRIDGE_URL}${data.screenshot.url}`, { headers: bridgeHeaders() });
			const buf = Buffer.from(await imgRes.arrayBuffer());
			await discordSendImage(
				channelId,
				buf,
				data.screenshot.filename || 'screenshot.png',
				`📸 Screenshot from \`${data.screenshot.hostname}\` (${Math.round(buf.length / 1024)} KB)`,
				msgId
			);
			return;
		}

		if (cmd === '!pc') {
			if (!arg) {
				await discordSendMessage(channelId, 'วิธีใช้: `!pc <คำสั่ง PowerShell>` เช่น `!pc nvidia-smi`', msgId);
				return;
			}
			await triggerTyping(channelId);
			const res = await fetch(`${BRIDGE_URL}/api/pc-agent/exec`, {
				method: 'POST',
				headers: bridgeHeaders(),
				body: JSON.stringify({ command: arg, requestedBy: `Discord (${msg.author?.username || userId})` })
			});
			const data = await res.json();
			if (!res.ok) {
				throw new Error(data?.result?.stderr || data?.error || `HTTP ${res.status}`);
			}
			const r = data.result;
			const out = [
				`💻 **${r.hostname}** · \`exit ${r.exitCode}\` (${r.durationMs}ms)`,
				r.stdout ? `\`\`\`\n${r.stdout.trim().slice(0, 1600)}\n\`\`\`` : '',
				r.stderr ? `**stderr:**\n\`\`\`\n${r.stderr.trim().slice(0, 500)}\n\`\`\`` : ''
			]
				.filter(Boolean)
				.join('\n');
			await discordSendMessage(channelId, out, msgId);
			return;
		}

		if (cmd === '!ask' || cmd === '!codex' || cmd === '!ds') {
			if (!arg) {
				await discordSendMessage(channelId, `วิธีใช้: \`${cmd} <คำสั่งหรือคำถาม>\``, msgId);
				return;
			}
			await triggerTyping(channelId);
			const provider = cmd === '!ds' ? 'deepseek' : 'codex';
			const typingTimer = setInterval(() => triggerTyping(channelId), 8000);
			try {
				const answer = await runBridgeTask(arg, provider);
				await discordSendMessage(channelId, answer, msgId);
			} finally {
				clearInterval(typingTimer);
			}
		}
	} catch (err) {
		await discordSendMessage(channelId, `❌ Error: ${err?.message || err}`, msgId);
	}
}

function connectGateway() {
	console.log(`[Discord Bot] Connecting to Discord Gateway (Bridge: ${BRIDGE_URL})...`);
	const ws = new WebSocket('wss://gateway.discord.gg/?v=10&encoding=json');
	let heartbeatTimer = null;
	let lastSeq = null;

	ws.addEventListener('message', (ev) => {
		let payload;
		try {
			payload = JSON.parse(String(ev.data));
		} catch {
			return;
		}
		if (payload.s !== null && payload.s !== undefined) lastSeq = payload.s;

		if (payload.op === 10) {
			const interval = payload.d?.heartbeat_interval || 41250;
			if (heartbeatTimer) clearInterval(heartbeatTimer);
			heartbeatTimer = setInterval(() => {
				if (ws.readyState === WebSocket.OPEN) {
					ws.send(JSON.stringify({ op: 1, d: lastSeq }));
				}
			}, interval);

			ws.send(
				JSON.stringify({
					op: 2,
					d: {
						token: BOT_TOKEN,
						intents: GATEWAY_INTENTS,
						properties: { os: process.platform, browser: 'proxmox-codex-bridge', device: 'proxmox-codex-bridge' }
					}
				})
			);
		} else if (payload.op === 0) {
			if (payload.t === 'READY') {
				console.log(`[Discord Bot] Logged in as ${payload.d?.user?.username} (Allowed users: ${ALLOWED_USERS.size})`);
			} else if (payload.t === 'MESSAGE_CREATE') {
				handleCommand(payload.d);
			}
		}
	});

	ws.addEventListener('close', (ev) => {
		if (heartbeatTimer) clearInterval(heartbeatTimer);
		console.warn(`[Discord Bot] Gateway closed (code=${ev.code}). Reconnecting in 5s...`);
		setTimeout(connectGateway, 5000);
	});

	ws.addEventListener('error', (err) => {
		console.error('[Discord Bot] WebSocket error:', err?.message || err);
	});
}

connectGateway();
