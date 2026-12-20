#!/usr/bin/env node
/**
 * Proxmox Codex Bridge — Outbound Windows/Local PC Agent
 * Zero-dependency Node.js 20+ script. Connects outbound to Proxmox Bridge via HTTP long-polling
 * (works cleanly behind NAT/OPNsense without opening any inbound ports on your PC).
 *
 * Usage:
 *   set PC_AGENT_URL=http://192.168.1.254:3001
 *   set PC_AGENT_TOKEN=<your-secret-token>
 *   node pc-agent/agent.mjs
 */

import { spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Load optional local .env inside pc-agent/.env
const localEnvPath = path.join(__dirname, '.env');
if (fs.existsSync(localEnvPath)) {
	for (const line of fs.readFileSync(localEnvPath, 'utf8').split(/\r?\n/)) {
		const trimmed = line.trim();
		if (!trimmed || trimmed.startsWith('#') || !trimmed.includes('=')) continue;
		const idx = trimmed.indexOf('=');
		const k = trimmed.slice(0, idx).trim();
		const v = trimmed.slice(idx + 1).trim().replace(/^["']|["']$/g, '');
		if (!process.env[k]) process.env[k] = v;
	}
}

function getArg(flag) {
	const idx = process.argv.indexOf(flag);
	return idx !== -1 && process.argv[idx + 1] ? process.argv[idx + 1] : '';
}

const BRIDGE_URL = (getArg('--url') || process.env.PC_AGENT_URL || 'http://192.168.1.254:3001').replace(/\/+$/, '');
const AGENT_TOKEN = (getArg('--token') || process.env.PC_AGENT_TOKEN || '').trim();
const BRIDGE_API_KEY = (process.env.BRIDGE_API_KEY || '').trim();
const AGENT_ID = (getArg('--id') || process.env.PC_AGENT_ID || `${os.hostname()}-${os.userInfo().username}`).replace(/[^a-zA-Z0-9._-]/g, '_');

if (!AGENT_TOKEN) {
	console.error('[PC Agent] ERROR: Missing PC_AGENT_TOKEN.');
	console.error('Set PC_AGENT_TOKEN in environment or pc-agent/.env, or pass --token <token>.');
	process.exit(1);
}

// Defense-in-depth destructive command blocklist (mirrors server policy)
const DESTRUCTIVE_PATTERNS = [
	/\bformat-volume\b/i,
	/\bformat\s+[a-z]:/i,
	/\bdiskpart\b/i,
	/\bbcdedit\b/i,
	/\bcipher\s+\/w/i,
	/\brm\s+-[a-z]*r[a-z]*f[a-z]*\s+(\/|~|\*|[a-z]:\\?\s*$)/i,
	/\b(del|erase|rd|rmdir)\s+.*\/[sq].*[a-z]:\\/i,
	/\bremove-item\b.*-recurse.*([a-z]:\\($|\s|windows|users|program))/i,
	/\b(shutdown|restart-computer|stop-computer)\b/i,
	/\breg\s+delete\s+(hklm|hkcr|hkey_local_machine)/i,
	/\bvssadmin\s+delete\s+shadows\b/i,
	/\bwbadmin\s+delete\b/i,
	/\btakeown\s+\/f\s+c:\\windows/i,
	/\bnet\s+user\b.*\/delete/i
];

function isBlockedLocally(command) {
	return DESTRUCTIVE_PATTERNS.some((re) => re.test(command));
}

function authHeaders() {
	const h = {
		'Content-Type': 'application/json',
		'x-agent-token': AGENT_TOKEN
	};
	if (BRIDGE_API_KEY) {
		h['Authorization'] = `Bearer ${BRIDGE_API_KEY}`;
	}
	return h;
}

function runShellCommand(command, cwd, timeoutMs = 60_000) {
	return new Promise((resolve) => {
		const startedAt = Date.now();
		if (isBlockedLocally(command)) {
			return resolve({
				exitCode: -1,
				stdout: '',
				stderr: 'Blocked by local PC Agent safety policy.',
				durationMs: 0
			});
		}

		const isWin = process.platform === 'win32';
		const shellExe = isWin ? 'powershell.exe' : '/bin/bash';
		const args = isWin
			? ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; ${command}`]
			: ['-lc', command];

		const execCwd = cwd && fs.existsSync(cwd) ? cwd : process.cwd();
		const child = spawn(shellExe, args, { cwd: execCwd, windowsHide: true });

		let stdout = '';
		let stderr = '';
		const MAX_BYTES = 200_000;
		let timedOut = false;

		const timer = setTimeout(() => {
			timedOut = true;
			try {
				child.kill('SIGTERM');
			} catch {}
		}, Math.min(Math.max(timeoutMs, 3_000), 180_000));

		child.stdout?.on('data', (chunk) => {
			if (stdout.length < MAX_BYTES) stdout += chunk.toString('utf8');
		});
		child.stderr?.on('data', (chunk) => {
			if (stderr.length < 50_000) stderr += chunk.toString('utf8');
		});

		child.on('error', (err) => {
			clearTimeout(timer);
			resolve({
				exitCode: 1,
				stdout,
				stderr: stderr || err.message,
				durationMs: Date.now() - startedAt
			});
		});

		child.on('close', (code) => {
			clearTimeout(timer);
			resolve({
				exitCode: timedOut ? 124 : code,
				stdout,
				stderr: timedOut ? `${stderr}\n[Timed out after ${Math.round(timeoutMs / 1000)}s]`.trim() : stderr,
				durationMs: Date.now() - startedAt
			});
		});
	});
}

function captureScreenshot() {
	return new Promise((resolve) => {
		const startedAt = Date.now();
		if (process.platform !== 'win32') {
			return resolve({
				exitCode: 1,
				stdout: '',
				stderr: 'Screen capture is currently supported on Windows agents only.',
				durationMs: Date.now() - startedAt
			});
		}

		const tmpFile = path.join(os.tmpdir(), `pve_bridge_screen_${Date.now()}.png`);
		const psScript = [
			'Add-Type -AssemblyName System.Windows.Forms',
			'Add-Type -AssemblyName System.Drawing',
			'$bounds = [System.Windows.Forms.SystemInformation]::VirtualScreen',
			'if ($bounds.Width -le 0 -or $bounds.Height -le 0) { $bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds }',
			'$bmp = New-Object System.Drawing.Bitmap($bounds.Width, $bounds.Height)',
			'$gfx = [System.Drawing.Graphics]::FromImage($bmp)',
			'$gfx.CopyFromScreen($bounds.Left, $bounds.Top, 0, 0, $bmp.Size)',
			`$bmp.Save('${tmpFile.replace(/'/g, "''")}', [System.Drawing.Imaging.ImageFormat]::Png)`,
			'$gfx.Dispose()',
			'$bmp.Dispose()'
		].join('; ');

		const child = spawn(
			'powershell.exe',
			['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', psScript],
			{ windowsHide: true }
		);

		let stderr = '';
		const timer = setTimeout(() => {
			try {
				child.kill('SIGTERM');
			} catch {}
		}, 20_000);

		child.stderr?.on('data', (d) => {
			if (stderr.length < 10_000) stderr += d.toString('utf8');
		});

		child.on('close', (code) => {
			clearTimeout(timer);
			try {
				if (code === 0 && fs.existsSync(tmpFile)) {
					const buf = fs.readFileSync(tmpFile);
					fs.unlinkSync(tmpFile);
					return resolve({
						exitCode: 0,
						stdout: `Captured screenshot (${Math.round(buf.length / 1024)} KB)`,
						stderr: '',
						durationMs: Date.now() - startedAt,
						imageBase64: buf.toString('base64')
					});
				}
			} catch (err) {
				stderr = stderr || err?.message || String(err);
			}
			try {
				if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
			} catch {}
			resolve({
				exitCode: code || 1,
				stdout: '',
				stderr: stderr || 'Failed to capture Windows screenshot',
				durationMs: Date.now() - startedAt
			});
		});
	});
}

async function register() {
	const payload = {
		agentId: AGENT_ID,
		hostname: os.hostname(),
		platform: process.platform,
		arch: process.arch,
		username: os.userInfo().username,
		cwd: process.cwd(),
		cpus: os.cpus().length,
		totalMemGb: Math.round((os.totalmem() / 1024 ** 3) * 10) / 10
	};
	const res = await fetch(`${BRIDGE_URL}/api/pc-agent/register`, {
		method: 'POST',
		headers: authHeaders(),
		body: JSON.stringify(payload)
	});
	if (!res.ok) {
		const txt = await res.text();
		throw new Error(`Register failed (HTTP ${res.status}): ${txt}`);
	}
	return res.json();
}

async function mainLoop() {
	let backoffMs = 2000;
	console.log(`[PC Agent] Starting "${AGENT_ID}" -> ${BRIDGE_URL}`);

	while (true) {
		try {
			await register();
			backoffMs = 2000;
			console.log(`[PC Agent] Connected & listening for commands...`);

			while (true) {
				const pollRes = await fetch(
					`${BRIDGE_URL}/api/pc-agent/poll?agentId=${encodeURIComponent(AGENT_ID)}`,
					{ headers: authHeaders() }
				);
				if (pollRes.status === 401) {
					throw new Error('Unauthorized (401) — check PC_AGENT_TOKEN');
				}
				if (pollRes.status === 410) {
					console.log('[PC Agent] Server restarted — re-registering immediately...');
					break;
				}
				if (!pollRes.ok) {
					throw new Error(`Poll HTTP ${pollRes.status}`);
				}
				const data = await pollRes.json();
				const commands = Array.isArray(data.commands) ? data.commands : [];
				for (const cmd of commands) {
					console.log(`[PC Agent] Exec (${cmd.cmdId}) [${cmd.type || 'shell'}]: ${cmd.command}`);
					const result =
						cmd.type === 'screenshot'
							? await captureScreenshot()
							: await runShellCommand(cmd.command, cmd.cwd, cmd.timeoutMs);
					await fetch(`${BRIDGE_URL}/api/pc-agent/result`, {
						method: 'POST',
						headers: authHeaders(),
						body: JSON.stringify({
							cmdId: cmd.cmdId,
							agentId: AGENT_ID,
							...result
						})
					});
					console.log(`[PC Agent] Done (${cmd.cmdId}) exit=${result.exitCode} in ${result.durationMs}ms`);
				}
			}
		} catch (err) {
			console.error(`[PC Agent] Connection error: ${err?.message || err}. Retrying in ${backoffMs / 1000}s...`);
			await new Promise((r) => setTimeout(r, backoffMs));
			backoffMs = Math.min(backoffMs * 2, 30_000);
		}
	}
}

mainLoop();
