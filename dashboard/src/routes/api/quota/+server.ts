import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getQuotaSummary, updateProviderDailyBudget, type CloudProviderKey } from '$lib/quotaTracker';

export const GET: RequestHandler = async () => {
	try {
		return json(getQuotaSummary());
	} catch (err: any) {
		return json({ error: err?.message || 'Failed to read quota summary' }, { status: 500 });
	}
};

export const POST: RequestHandler = async ({ request }) => {
	try {
		const body = await request.json();
		const provider = body?.provider as CloudProviderKey;
		const dailyBudgetTokens = Number(body?.dailyBudgetTokens);
		if (!['openai', 'claude', 'gemini'].includes(provider)) {
			return json({ error: 'Invalid provider (openai | claude | gemini)' }, { status: 400 });
		}
		const budgets = updateProviderDailyBudget(provider, dailyBudgetTokens);
		return json({ success: true, budgets, summary: getQuotaSummary() });
	} catch (err: any) {
		return json({ error: err?.message || 'Failed to update quota budget' }, { status: 400 });
	}
};
