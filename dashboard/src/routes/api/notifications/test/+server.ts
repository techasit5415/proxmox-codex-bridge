import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { sendDiscordTestPing, isDiscordWebhookConfigured } from '$lib/runner/discord';

export const GET: RequestHandler = async () => {
	return json({ configured: isDiscordWebhookConfigured() });
};

export const POST: RequestHandler = async () => {
	const result = await sendDiscordTestPing();
	if (!result.sent) {
		return json({ success: false, error: result.reason || 'Failed to send test ping' }, { status: 400 });
	}
	return json({ success: true, message: 'Discord test notification sent!' });
};
