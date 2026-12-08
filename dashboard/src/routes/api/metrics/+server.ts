import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { loadExistingHistory } from '$lib/history';
import { loadTokenMetrics } from '$lib/tokenMetrics';

export interface ProviderMetric {
	provider: string;
	tasks: number;
	testRan: number;
	testPassed: number;
	passRate: number | null;
	totalTokens: number;
}

export const GET: RequestHandler = async ({ url }) => {
	try {
		const history = loadExistingHistory();
		const totalTasks = history.length;

		let totalTestRan = 0;
		let totalTestPassed = 0;
		let totalTokens = 0;

		const byProvider = new Map<string, ProviderMetric>();

		for (const item of history) {
			const providerKey = item.mode === 'consensus'
				? 'Consensus (Codex + DeepSeek)'
				: item.mode === 'both'
					? 'Dual Compare'
					: item.provider || 'Unknown';

			if (!byProvider.has(providerKey)) {
				byProvider.set(providerKey, {
					provider: providerKey,
					tasks: 0,
					testRan: 0,
					testPassed: 0,
					passRate: null,
					totalTokens: 0
				});
			}

			const m = byProvider.get(providerKey)!;
			m.tasks += 1;

			const ev = item.testEvidence || item.consensus?.testEvidence;
			if (ev?.ran) {
				m.testRan += 1;
				totalTestRan += 1;
				if (ev.passed) {
					m.testPassed += 1;
					totalTestPassed += 1;
				}
			}

			const tok = item.tokens?.total_tokens ??
				((item.codex?.tokens?.total_tokens || 0) + (item.deepseek?.tokens?.total_tokens || 0));
			m.totalTokens += tok;
			totalTokens += tok;
		}

		const providers = Array.from(byProvider.values()).map((p) => ({
			...p,
			passRate: p.testRan > 0 ? Math.round((p.testPassed / p.testRan) * 100) : null
		})).sort((a, b) => b.tasks - a.tasks);

		return json({
			success: true,
			summary: {
				totalTasks,
				totalTestRan,
				totalTestPassed,
				overallPassRate: totalTestRan > 0 ? Math.round((totalTestPassed / totalTestRan) * 100) : null,
				totalTokens
			},
			providers,
			usage: loadTokenMetrics(history, url.searchParams.get('days') === '7' ? 7 : 30)
		});
	} catch (err: any) {
		return json({ error: err.message }, { status: 500 });
	}
};
