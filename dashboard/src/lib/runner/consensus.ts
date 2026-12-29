import type { AIModelConfig, ConsensusEntry, TaskResult } from '../types';

export function selectConsensusModels(models: AIModelConfig[]): AIModelConfig[] {
	const seen = new Set<string>();
	const selected: AIModelConfig[] = [];
	for (const model of models || []) {
		if (!model?.id || !model.active || !model.inConsensus) continue;
		if (seen.has(model.id)) continue;
		seen.add(model.id);
		selected.push(model);
	}
	selected.sort((a, b) => {
		if (a.id === 'codex') return -1;
		if (b.id === 'codex') return 1;
		if (a.id === 'deepseek') return -1;
		if (b.id === 'deepseek') return 1;
		return a.name.localeCompare(b.name);
	});
	return selected;
}

export function extractHttpStatus(err: unknown): number | undefined {
	const msg = err instanceof Error ? err.message : String(err || '');
	const match = msg.match(/(?:HTTP|Error)\s*\(?(\d{3})\)?/i) || msg.match(/\((\d{3})\)/);
	if (!match) return undefined;
	const code = Number(match[1]);
	return code >= 400 && code <= 599 ? code : undefined;
}

export function formatErrorWithCause(err: unknown): string {
	if (!(err instanceof Error)) return String(err || 'Unknown error');
	const parts: string[] = [err.message || err.name || 'Error'];
	let current: any = (err as any).cause;
	let depth = 0;
	while (current && depth < 3) {
		const code = current.code ? `[${current.code}] ` : '';
		const msg = current.message || (typeof current === 'string' ? current : '');
		const detail = `${code}${msg}`.trim();
		if (detail && !parts.includes(detail)) parts.push(detail);
		current = current.cause;
		depth += 1;
	}
	return parts.join(' → ');
}

export function classifyConsensusError(err: unknown): { state: 'FAILED' | 'TIMED_OUT'; httpStatus?: number; message: string } {
	const message = formatErrorWithCause(err);
	const name = err instanceof Error ? err.name : '';
	const isTimeout =
		name === 'TimeoutError' ||
		name === 'AbortError' ||
		/timed?\s*out|aborted/i.test(message);
	return {
		state: isTimeout ? 'TIMED_OUT' : 'FAILED',
		httpStatus: extractHttpStatus(err),
		message
	};
}

export function describeEntry(entry: ConsensusEntry): string {
	const statusPart = entry.httpStatus ? ` HTTP ${entry.httpStatus}` : '';
	return `[${entry.name}] ${entry.state}${statusPart}`;
}

export async function runConsensusRounds(
	models: AIModelConfig[],
	propose: (model: AIModelConfig) => Promise<TaskResult>,
	review: (model: AIModelConfig, peers: ConsensusEntry[]) => Promise<TaskResult>,
	signal?: AbortSignal,
	onReviewStart?: () => Promise<void>
): Promise<{ proposals: ConsensusEntry[]; reviews: ConsensusEntry[] }> {
	const active = selectConsensusModels(models);
	if (active.length === 0) {
		return { proposals: [], reviews: [] };
	}

	signal?.throwIfAborted();

	const proposalOutcomes = await Promise.all(
		active.map(async (model): Promise<ConsensusEntry> => {
			try {
				const result = await propose(model);
				const failed = /^failed$/i.test(result.status || '');
				return {
					id: model.id,
					name: model.name,
					state: failed ? 'FAILED' : 'SUCCESS',
					httpStatus: failed ? extractHttpStatus(result.logs) : undefined,
					result
				};
			} catch (err) {
				const info = classifyConsensusError(err);
				return {
					id: model.id,
					name: model.name,
					state: info.state,
					httpStatus: info.httpStatus,
					result: {
						provider: model.name,
						branch: '',
						status: 'Failed',
						diff: '',
						logs: `${model.name} Error: ${info.message}`
					}
				};
			}
		})
	);

	signal?.throwIfAborted();
	if (onReviewStart) {
		await onReviewStart();
	}

	const reviewOutcomes = await Promise.all(
		active.map(async (model): Promise<ConsensusEntry> => {
			const peers = proposalOutcomes.filter((p) => p.id !== model.id);
			if (peers.length === 0) {
				return {
					id: model.id,
					name: model.name,
					state: 'SKIPPED',
					result: {
						provider: model.name,
						branch: '',
						status: 'Skipped',
						diff: '',
						logs: 'No peer proposals available to review.'
					}
				};
			}
			try {
				const result = await review(model, peers);
				const failed = /^failed$/i.test(result.status || '');
				return {
					id: model.id,
					name: model.name,
					state: failed ? 'FAILED' : 'SUCCESS',
					httpStatus: failed ? extractHttpStatus(result.logs) : undefined,
					result
				};
			} catch (err) {
				const info = classifyConsensusError(err);
				return {
					id: model.id,
					name: model.name,
					state: info.state,
					httpStatus: info.httpStatus,
					result: {
						provider: model.name,
						branch: '',
						status: 'Failed',
						diff: '',
						logs: `${model.name} Review Error: ${info.message}`
					}
				};
			}
		})
	);

	return {
		proposals: proposalOutcomes,
		reviews: reviewOutcomes
	};
}
