import fs from 'node:fs';
import path from 'node:path';
import { envConfig } from './env';
import type { TaskRecord, TokenUsage } from './types';

type UsageEntry = Pick<TaskRecord, 'id' | 'timestamp' | 'provider' | 'mode' | 'tokens'>;

function usageFile() {
	return path.join(path.dirname(envConfig.historyFile), 'token-usage.jsonl');
}

export function recordTokenMetrics(task: UsageEntry) {
	const { id, timestamp, provider, mode, tokens } = task;
	try {
		fs.appendFileSync(usageFile(), JSON.stringify({ id, timestamp, provider, mode, tokens }) + '\n', { mode: 0o600 });
	} catch (error) {
		console.warn('Could not persist task token metrics', error);
	}
}

function totals(entries: UsageEntry[]) {
	const usage = { input: 0, output: 0, cached: 0, total: 0, measured: 0, partial: 0, unavailable: 0, legacy: 0 };
	let fullyMeasuredTotal = 0;
	for (const { tokens } of entries) {
		const measurement = tokens?.measurement;
		if (!measurement) {
			usage.legacy++;
		} else if (measurement === 'unavailable') {
			usage.unavailable++;
		} else {
			usage[measurement]++;
			usage.input += tokens.input_tokens;
			usage.output += tokens.output_tokens;
			usage.cached += tokens.cached_input_tokens;
			usage.total += tokens.total_tokens;
			if (measurement === 'measured') fullyMeasuredTotal += tokens.total_tokens;
		}
	}
	return { ...usage, average: usage.measured ? Math.round(fullyMeasuredTotal / usage.measured) : null };
}

export interface TokenMetrics {
	days: number;
	totals: ReturnType<typeof totals>;
	providers: Array<ReturnType<typeof totals> & { provider: string }>;
	recent: Array<Omit<UsageEntry, 'tokens'> & { tokens?: TokenUsage }>;
}

export function loadTokenMetrics(history: TaskRecord[], days: number): TokenMetrics {
	const entries = new Map<string, UsageEntry>(history.map(({ id, timestamp, provider, mode, tokens }) => [
		id, { id, timestamp, provider, mode, tokens }
	]));
	try {
		for (const line of fs.readFileSync(usageFile(), 'utf8').split('\n')) {
			if (!line.trim()) continue;
			try {
				const entry: UsageEntry = JSON.parse(line);
				if (typeof entry.id === 'string') entries.set(entry.id, entry);
			} catch {
				// A truncated line does not prevent reading the other tasks.
			}
		}
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== 'ENOENT') console.warn('Could not read token metrics', error);
	}
	const start = Date.now() - days * 24 * 60 * 60 * 1000;
	const recent = [...entries.values()].filter((entry) => entry.timestamp >= start).sort((a, b) => b.timestamp - a.timestamp);
	const byProvider = new Map<string, UsageEntry[]>();
	for (const entry of recent) {
		const provider = entry.provider || 'Unknown';
		const group = byProvider.get(provider) || [];
		group.push(entry);
		byProvider.set(provider, group);
	}
	return {
		days,
		totals: totals(recent),
		providers: [...byProvider].map(([provider, group]) => ({ provider, ...totals(group) }))
			.sort((a, b) => b.total - a.total),
		recent: recent.slice(0, 20)
	};
}
