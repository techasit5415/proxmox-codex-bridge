import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getUsageAnalytics } from '$lib/history';
import { isDiscordWebhookConfigured } from '$lib/runner/discord';

export const GET: RequestHandler = async ({ url }) => {
	try {
		const days = Math.min(Math.max(Number(url.searchParams.get('days')) || 14, 1), 90);
		const analytics = getUsageAnalytics(days);
		return json({
			success: true,
			analytics,
			notifications: {
				discordConfigured: isDiscordWebhookConfigured()
			}
		});
	} catch (err: any) {
		return json({ error: err.message }, { status: 500 });
	}
};
