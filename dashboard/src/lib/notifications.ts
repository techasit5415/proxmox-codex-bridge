import type { TaskJobData } from './types';

export interface NotificationPayload {
	taskId: string;
	workspace: string;
	provider: string;
	prompt: string;
	status: 'completed' | 'failed' | 'cancelled';
	durationSec?: number;
	testPassed?: boolean | null;
	error?: string;
}

/**
 * Sends non-blocking task completion/failure notifications to configured webhooks
 * (Discord, Telegram, and/or Generic Webhook URL via .env).
 */
export async function sendTaskNotification(job: TaskJobData, status: 'completed' | 'failed' | 'cancelled', error?: string) {
	const discordUrl = process.env.DISCORD_WEBHOOK_URL?.trim();
	const tgToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
	const tgChatId = process.env.TELEGRAM_CHAT_ID?.trim();
	const genericUrl = process.env.GENERIC_WEBHOOK_URL?.trim();

	if (!discordUrl && !(tgToken && tgChatId) && !genericUrl) {
		return;
	}

	const durationSec = job.startedAt
		? Math.max(1, Math.round(((job.completedAt || Date.now()) - job.startedAt) / 1000))
		: undefined;

	const testEvidence = job.testEvidence || job.result?.testEvidence;
	const testPassed = testEvidence?.ran ? Boolean(testEvidence.passed) : null;

	const payload: NotificationPayload = {
		taskId: job.id,
		workspace: job.workspace,
		provider: job.provider,
		prompt: job.prompt.slice(0, 200),
		status,
		durationSec,
		testPassed,
		error: error?.slice(0, 300)
	};

	const emoji = status === 'completed' ? '✅' : status === 'failed' ? '❌' : '🚫';
	const testBadge = testPassed === true ? ' | Test Gate: ✅ PASS' : testPassed === false ? ' | Test Gate: ❌ FAIL' : '';
	const timeStr = durationSec ? ` (${durationSec}s)` : '';

	const tasks: Promise<any>[] = [];

	// 1. Discord Webhook
	if (discordUrl) {
		const color = status === 'completed' ? 0x10b981 : status === 'failed' ? 0xef4444 : 0x64748b;
		tasks.push(
			fetch(discordUrl, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					embeds: [
						{
							title: `${emoji} Task ${status.toUpperCase()}${timeStr}`,
							description: `**Prompt:** ${payload.prompt}`,
							color,
							fields: [
								{ name: 'Workspace', value: `\`${payload.workspace}\``, inline: true },
								{ name: 'Provider', value: `\`${payload.provider}\``, inline: true },
								{ name: 'Test Gate', value: testPassed === true ? '✅ Passed' : testPassed === false ? '❌ Failed' : '➖ N/A', inline: true },
								...(payload.error ? [{ name: 'Error', value: `\`\`\`${payload.error}\`\`\`` }] : [])
							],
							footer: { text: `Proxmox Codex Bridge • ${payload.taskId}` },
							timestamp: new Date().toISOString()
						}
					]
				}),
				signal: AbortSignal.timeout(5000)
			}).catch((e) => console.warn('[Discord Webhook Warning]:', e.message))
		);
	}

	// 2. Telegram Bot API
	if (tgToken && tgChatId) {
		const text =
			`${emoji} *Proxmox Bridge — Task ${status.toUpperCase()}*${timeStr}\n` +
			`• *Workspace:* \`${payload.workspace}\`\n` +
			`• *Provider:* \`${payload.provider}\`${testBadge}\n` +
			`• *Prompt:* ${payload.prompt}` +
			(payload.error ? `\n• *Error:* ${payload.error}` : '');

		tasks.push(
			fetch(`https://api.telegram.org/bot${tgToken}/sendMessage`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					chat_id: tgChatId,
					text,
					parse_mode: 'Markdown'
				}),
				signal: AbortSignal.timeout(5000)
			}).catch((e) => console.warn('[Telegram Webhook Warning]:', e.message))
		);
	}

	// 3. Generic JSON Webhook
	if (genericUrl) {
		tasks.push(
			fetch(genericUrl, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ event: `task.${status}`, ...payload }),
				signal: AbortSignal.timeout(5000)
			}).catch((e) => console.warn('[Generic Webhook Warning]:', e.message))
		);
	}

	await Promise.allSettled(tasks);
}
