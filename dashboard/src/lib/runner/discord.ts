import fs from 'fs';
import path from 'path';
import type { TokenUsage, TestEvidence } from '../types';

export interface DiscordTaskNotification {
	taskId: string;
	status: 'completed' | 'failed' | 'cancelled';
	workspace: string;
	provider: string;
	prompt: string;
	branch?: string;
	durationMs?: number;
	tokens?: TokenUsage;
	testEvidence?: TestEvidence;
	error?: string;
	summary?: string;
}

/**
 * Resolves DISCORD_WEBHOOK_URL from process.env or local .env files without ever logging the secret URL.
 */
export function getDiscordWebhookUrl(): string {
	if (process.env.DISCORD_WEBHOOK_URL?.trim()) {
		return process.env.DISCORD_WEBHOOK_URL.trim();
	}
	const candidates = [
		'/opt/agent-bridge/.env',
		path.resolve(process.cwd(), '../.env'),
		path.resolve(process.cwd(), '.env')
	];
	for (const envPath of candidates) {
		try {
			if (!fs.existsSync(envPath)) continue;
			const lines = fs.readFileSync(envPath, 'utf8').split('\n');
			for (const line of lines) {
				const trimmed = line.trim();
				if (trimmed.startsWith('DISCORD_WEBHOOK_URL=')) {
					const val = trimmed.slice('DISCORD_WEBHOOK_URL='.length).trim().replace(/^["']|["']$/g, '');
					if (val && !val.includes('your_webhook_id')) {
						return val;
					}
				}
			}
		} catch {}
	}
	return '';
}

export function isDiscordWebhookConfigured(): boolean {
	const url = getDiscordWebhookUrl();
	return Boolean(url && /^https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/webhooks\//i.test(url));
}

function formatDuration(ms?: number): string {
	if (!ms || ms < 0) return '—';
	if (ms < 1000) return `${ms}ms`;
	const sec = Math.floor(ms / 1000);
	if (sec < 60) return `${sec}s`;
	const min = Math.floor(sec / 60);
	const rem = sec % 60;
	return `${min}m ${rem}s`;
}

function truncate(text: string, max: number): string {
	if (!text) return '';
	const clean = text.trim();
	return clean.length > max ? clean.slice(0, max - 1) + '…' : clean;
}

export async function sendDiscordTaskNotification(payload: DiscordTaskNotification): Promise<{ sent: boolean; reason?: string }> {
	const webhookUrl = getDiscordWebhookUrl();
	if (!webhookUrl) {
		return { sent: false, reason: 'DISCORD_WEBHOOK_URL not configured' };
	}

	const colorMap = {
		completed: 0x10b981, // emerald-500
		failed: 0xf43f5e,    // rose-500
		cancelled: 0xf59e0b  // amber-500
	};
	const titleMap = {
		completed: 'Task Completed',
		failed: 'Task Failed',
		cancelled: 'Task Cancelled'
	};

	const fields: Array<{ name: string; value: string; inline?: boolean }> = [
		{ name: 'Workspace', value: `\`${payload.workspace || 'auto-temp'}\``, inline: true },
		{ name: 'Provider', value: payload.provider || 'codex', inline: true },
		{ name: 'Duration', value: formatDuration(payload.durationMs), inline: true }
	];

	if (payload.branch) {
		fields.push({ name: 'Branch', value: `\`${truncate(payload.branch, 64)}\``, inline: true });
	}

	if (payload.tokens && payload.tokens.total_tokens > 0) {
		const net = payload.tokens.net_tokens ?? Math.max(0, payload.tokens.total_tokens - (payload.tokens.cached_input_tokens || 0));
		fields.push({
			name: 'Tokens',
			value: `${payload.tokens.total_tokens.toLocaleString()} total (${net.toLocaleString()} net)`,
			inline: true
		});
	}

	if (payload.testEvidence?.ran) {
		fields.push({
			name: 'Test Gate',
			value: payload.testEvidence.passed ? `Passed (\`${payload.testEvidence.testCmd}\`)` : `Failed (\`${payload.testEvidence.testCmd}\`)`,
			inline: true
		});
	}

	if (payload.error) {
		fields.push({
			name: 'Error',
			value: `\`\`\`\n${truncate(payload.error, 450)}\n\`\`\``,
			inline: false
		});
	} else if (payload.summary) {
		fields.push({
			name: 'Summary',
			value: truncate(payload.summary, 450),
			inline: false
		});
	}

	const body = {
		username: 'Proxmox Agent Bridge',
		embeds: [
			{
				title: `${titleMap[payload.status]} — ${truncate(payload.taskId, 32)}`,
				description: `**Prompt:**\n> ${truncate(payload.prompt.replace(/\r?\n/g, ' '), 280)}`,
				color: colorMap[payload.status],
				fields,
				timestamp: new Date().toISOString(),
				footer: {
					text: 'Proxmox Codex Bridge v2.4'
				}
			}
		]
	};

	try {
		const res = await fetch(webhookUrl, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(body),
			signal: AbortSignal.timeout(8000)
		});
		if (!res.ok) {
			return { sent: false, reason: `Discord HTTP ${res.status}` };
		}
		return { sent: true };
	} catch (err: any) {
		return { sent: false, reason: err?.message || 'Discord fetch error' };
	}
}

export async function sendDiscordTestPing(): Promise<{ sent: boolean; reason?: string }> {
	const webhookUrl = getDiscordWebhookUrl();
	if (!webhookUrl) {
		return { sent: false, reason: 'DISCORD_WEBHOOK_URL is not configured in .env' };
	}

	try {
		const res = await fetch(webhookUrl, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({
				username: 'Proxmox Agent Bridge',
				embeds: [
					{
						title: 'Webhook Connected',
						description: 'Proxmox Codex Bridge notification channel is active and ready to report task completions and errors.',
						color: 0x3b82f6,
						timestamp: new Date().toISOString(),
						footer: { text: 'Proxmox Codex Bridge' }
					}
				]
			}),
			signal: AbortSignal.timeout(8000)
		});
		if (!res.ok) return { sent: false, reason: `Discord HTTP ${res.status}` };
		return { sent: true };
	} catch (err: any) {
		return { sent: false, reason: err?.message || 'Network error' };
	}
}
