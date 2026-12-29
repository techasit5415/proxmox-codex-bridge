import { describe, it, expect, vi } from 'vitest';
import { selectConsensusModels, runConsensusRounds, extractHttpStatus, formatErrorWithCause } from '../runner/consensus';
import { extractThoughtAndBody } from '../utils';
import type { AIModelConfig, TaskResult } from '../types';

function makeModel(overrides: Partial<AIModelConfig>): AIModelConfig {
	return {
		id: 'codex',
		name: 'Codex',
		type: 'cli',
		modelId: 'gpt-6.1-sol',
		active: true,
		inConsensus: true,
		badge: 'Codex',
		color: 'emerald',
		...overrides
	};
}

function okResult(provider: string, logs: string): TaskResult {
	return { provider, branch: '', status: 'Success', diff: '', logs };
}

describe('Dynamic Multi-Agent Consensus (runner/consensus.ts)', () => {
	it('selects only active & inConsensus models, deduplicating by id and ordering codex/deepseek first', () => {
		const models: AIModelConfig[] = [
			makeModel({ id: 'minimax', name: 'MiniMax M2.5', type: 'openai-compatible', modelId: 'MiniMax-M2.5' }),
			makeModel({ id: 'disabled', name: 'Disabled', active: false, inConsensus: true }),
			makeModel({ id: 'excluded', name: 'Excluded', active: true, inConsensus: false }),
			makeModel({ id: 'deepseek', name: 'DeepSeek R1', type: 'ollama', modelId: 'deepseek-r1:14b' }),
			makeModel({ id: 'codex', name: 'Codex' }),
			makeModel({ id: 'minimax', name: 'MiniMax Duplicate', type: 'openai-compatible' })
		];

		const selected = selectConsensusModels(models);
		expect(selected.map((m) => m.id)).toEqual(['codex', 'deepseek', 'minimax']);
	});

	it('extracts HTTP status codes from API error strings', () => {
		expect(extractHttpStatus(new Error('KMITL API Error (403): BOOKING_REQUIRED'))).toBe(403);
		expect(extractHttpStatus(new Error('HTTP 502 Bad Gateway'))).toBe(502);
		expect(extractHttpStatus(new Error('Network down'))).toBeUndefined();
	});

	it('runs Codex + DeepSeek + MiniMax in parallel, handles 403 and timeout gracefully, and passes only peer proposals to review', async () => {
		const models: AIModelConfig[] = [
			makeModel({ id: 'codex', name: 'Codex' }),
			makeModel({ id: 'deepseek', name: 'DeepSeek R1', type: 'ollama' }),
			makeModel({ id: 'minimax', name: 'MiniMax', type: 'openai-compatible' })
		];

		const reviewStageHook = vi.fn(async () => {});
		const peerIdsByReviewer: Record<string, string[]> = {};

		const { proposals, reviews } = await runConsensusRounds(
			models,
			async (m) => {
				if (m.id === 'deepseek') {
					throw new Error('KMITL API Error (403): BOOKING_REQUIRED');
				}
				return okResult(m.name, `${m.name} proposal`);
			},
			async (m, peers) => {
				peerIdsByReviewer[m.id] = peers.map((p) => p.id);
				if (m.id === 'minimax') {
					const err = new Error('The operation was aborted due to timeout');
					err.name = 'TimeoutError';
					throw err;
				}
				return okResult(m.name, `${m.name} review`);
			},
			undefined,
			reviewStageHook
		);

		expect(reviewStageHook).toHaveBeenCalledTimes(1);
		expect(proposals.map((p) => [p.id, p.state, p.httpStatus])).toEqual([
			['codex', 'SUCCESS', undefined],
			['deepseek', 'FAILED', 403],
			['minimax', 'SUCCESS', undefined]
		]);
		expect(peerIdsByReviewer.codex).toEqual(['deepseek', 'minimax']);
		expect(peerIdsByReviewer.deepseek).toEqual(['codex', 'minimax']);
		expect(peerIdsByReviewer.minimax).toEqual(['codex', 'deepseek']);
		expect(reviews.map((r) => [r.id, r.state])).toEqual([
			['codex', 'SUCCESS'],
			['deepseek', 'SUCCESS'],
			['minimax', 'TIMED_OUT']
		]);
	});

	it('skips peer review when only a single model is in consensus', async () => {
		const { proposals, reviews } = await runConsensusRounds(
			[makeModel({ id: 'codex', name: 'Codex' })],
			async (m) => okResult(m.name, 'solo proposal'),
			async () => okResult('Codex', 'should not run')
		);
		expect(proposals[0].state).toBe('SUCCESS');
		expect(reviews[0].state).toBe('SKIPPED');
	});

	it('strips consensus section dumps and moves [codex:cmd] traces into thoughts', () => {
		const raw = [
			'=== CONSENSUS FINAL HARMONIZATION ===',
			'## ✅ Consensus Summary',
			'แก้ไขเรียบร้อยแล้ว',
			'',
			'[codex:cmd] /bin/bash -lc "git status" => clean',
			'',
			'=== PEER REVIEW: DEEPSEEK ON CODEX ===',
			'Review text here'
		].join('\n');

		const parsed = extractThoughtAndBody(raw);
		expect(parsed.body).toBe('## ✅ Consensus Summary\nแก้ไขเรียบร้อยแล้ว');
		expect(parsed.thoughts).toContain('[codex:cmd]');
		expect(parsed.body).not.toContain('PEER REVIEW');
		expect(parsed.body).not.toContain('[codex:cmd]');
	});

	it('includes nested err.cause details when fetch fails', () => {
		const err = new TypeError('fetch failed', {
			cause: Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' })
		});
		expect(formatErrorWithCause(err)).toBe('fetch failed → [ECONNRESET] socket hang up');
	});
});
