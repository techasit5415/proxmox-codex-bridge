<script lang="ts">
	import { Sparkles, Layers, MessageSquareCode, CheckCircle2 } from 'lucide-svelte';
	import type { ConsensusData, ConsensusEntry, TaskResult } from '../types';
	import { fmtTokenBadge, extractThoughtAndBody } from '../types';
	import ChainOfThought from './ChainOfThought.svelte';
	import DiffViewer from './DiffViewer.svelte';
	import MarkdownRenderer from './MarkdownRenderer.svelte';

	interface Props {
		consensus: ConsensusData;
	}

	let { consensus }: Props = $props();

	let activeConsensusTab = $state<'solution' | 'reviews' | 'proposals'>('solution');

	function legacyEntry(name: string, value?: TaskResult | string): ConsensusEntry {
		const result =
			typeof value === 'string'
				? { provider: name, status: '', branch: '', diff: '', logs: value }
				: value;
		return {
			id: name.toLowerCase(),
			name,
			result,
			state: !result || /^failed$/i.test(result.status || '') ? 'FAILED' : 'SUCCESS'
		};
	}

	let proposals = $derived(
		consensus.proposals ?? [
			legacyEntry('Codex', consensus.codexProposal),
			legacyEntry('DeepSeek', consensus.deepseekProposal)
		]
	);
	let reviews = $derived(
		consensus.reviews ?? [
			legacyEntry('DeepSeek', consensus.deepseekReviewOfCodex),
			legacyEntry('Codex', consensus.codexReviewOfDeepSeek)
		]
	);
	let finalParsed = $derived(extractThoughtAndBody(consensus.finalSolution?.logs || ''));

	function stateDotClass(state: ConsensusEntry['state']): string {
		if (state === 'SUCCESS') return 'bg-emerald-500';
		if (state === 'TIMED_OUT') return 'bg-amber-500';
		if (state === 'SKIPPED') return 'bg-slate-300';
		return 'bg-rose-500';
	}
</script>

<!-- Consensus Mode Header & Tab Switcher -->
<div class="mb-3.5 flex items-center justify-between gap-3 p-2.5 bg-slate-50 rounded-xl border border-slate-200 text-xs flex-wrap">
	<div class="flex items-center gap-2 flex-wrap">
		<span class="px-2 py-0.5 rounded-full bg-white text-slate-700 border border-slate-200 text-[11px] font-medium flex items-center gap-1">
			<Sparkles class="w-3 h-3 text-amber-500" />
			<span>Multi-Agent Consensus ({proposals.length})</span>
		</span>

		<div class="flex rounded-lg bg-white p-0.5 border border-slate-200 text-[11px]">
			<button
				type="button"
				onclick={() => (activeConsensusTab = 'solution')}
				class="px-2.5 py-1 rounded-md transition flex items-center gap-1.5 cursor-pointer {activeConsensusTab === 'solution' ? 'bg-slate-900 text-white font-medium' : 'text-slate-500 hover:text-slate-900'}"
			>
				<CheckCircle2 class="w-3 h-3" />
				<span>1. Final</span>
			</button>
			<button
				type="button"
				onclick={() => (activeConsensusTab = 'reviews')}
				class="px-2.5 py-1 rounded-md transition flex items-center gap-1.5 cursor-pointer {activeConsensusTab === 'reviews' ? 'bg-slate-900 text-white font-medium' : 'text-slate-500 hover:text-slate-900'}"
			>
				<MessageSquareCode class="w-3 h-3" />
				<span>2. Peer Reviews ({reviews.length})</span>
			</button>
			<button
				type="button"
				onclick={() => (activeConsensusTab = 'proposals')}
				class="px-2.5 py-1 rounded-md transition flex items-center gap-1.5 cursor-pointer {activeConsensusTab === 'proposals' ? 'bg-slate-900 text-white font-medium' : 'text-slate-500 hover:text-slate-900'}"
			>
				<Layers class="w-3 h-3" />
				<span>3. Proposals ({proposals.length})</span>
			</button>
		</div>
	</div>

	<div class="flex items-center gap-2 text-[11px] font-mono text-slate-500">
		<span class="px-2 py-0.5 rounded bg-white border border-slate-200">
			{consensus.finalSolution?.branch || 'consensus'}
		</span>
	</div>
</div>

<!-- TAB 1: FINAL HARMONIZED SOLUTION -->
{#if activeConsensusTab === 'solution'}
	<div class="flex flex-col gap-3 text-xs">
		<div class="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2 flex-wrap">
			<div class="flex items-center gap-2">
				<span class="size-2 rounded-full bg-emerald-500"></span>
				<span class="font-medium text-slate-900">Consensus Master Harmonization</span>
			</div>
			<div class="flex items-center gap-3 text-[11px] font-mono text-slate-500">
				<span>Status: <strong class="text-slate-800">{consensus.finalSolution?.status || 'Clean'}</strong></span>
				<span class="text-emerald-700">{fmtTokenBadge(consensus.finalSolution?.tokens)}</span>
			</div>
		</div>

		<!-- Participant status summary -->
		<div class="flex flex-wrap gap-x-4 gap-y-1.5 px-1 text-[11px] text-slate-600">
			{#each proposals as entry (entry.id)}
				{@const rev = reviews.find((r) => r.id === entry.id)}
				<div class="inline-flex items-center gap-1.5">
					<span class="size-1.5 rounded-full {stateDotClass(entry.state)}"></span>
					<span class="font-medium text-slate-800">{entry.name}</span>
					<span class="font-mono text-slate-400">
						Proposal {entry.state}{entry.httpStatus ? ` (${entry.httpStatus})` : ''} · Review {rev?.state || '—'}
					</span>
				</div>
			{/each}
		</div>

		{#if finalParsed.thoughts}
			<ChainOfThought thoughts={finalParsed.thoughts} defaultExpanded={false} />
		{/if}

		<div class="rounded-xl border border-slate-200 bg-white p-4">
			<MarkdownRenderer content={consensus.finalSolution?.answer || finalParsed.body || consensus.finalSolution?.logs || '(No output recorded)'} />
		</div>

		<DiffViewer
			diff={consensus.finalSolution?.diff || ''}
			branch={consensus.finalSolution?.branch || 'consensus'}
			providerColor="amber"
			collapsible={false}
		/>
	</div>

<!-- TAB 2 & 3: DYNAMIC PEER REVIEWS / INITIAL PROPOSALS -->
{:else}
	{@const entries = activeConsensusTab === 'reviews' ? reviews : proposals}
	<div class="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
		{#each entries as entry (entry.id)}
			{@const parsed = extractThoughtAndBody(entry.result?.logs || '')}
			<section class="min-w-0 rounded-xl border border-slate-200 bg-white overflow-hidden flex flex-col">
				<header class="px-3 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
					<div class="flex items-center gap-2 min-w-0">
						<span class="size-2 rounded-full shrink-0 {stateDotClass(entry.state)}"></span>
						<span class="font-medium text-slate-900 truncate">{entry.name}</span>
						<span class="text-[10px] font-mono text-slate-500 shrink-0">
							{entry.state}{entry.httpStatus ? ` HTTP ${entry.httpStatus}` : ''}
						</span>
					</div>
					<span class="text-[11px] font-mono text-slate-500 shrink-0">
						{fmtTokenBadge(entry.result?.tokens)}
					</span>
				</header>

				<div class="p-3 flex flex-col gap-2 max-h-96 overflow-y-auto">
					{#if parsed.thoughts}
						<ChainOfThought thoughts={parsed.thoughts} defaultExpanded={false} />
					{/if}
					<MarkdownRenderer content={entry.result?.answer || parsed.body || entry.result?.logs || '(No output recorded)'} />
				</div>

				{#if entry.result?.diff}
					<div class="border-t border-slate-100 p-2 bg-slate-50/50">
						<DiffViewer diff={entry.result.diff} branch={entry.result.branch} providerColor="violet" collapsible={true} />
					</div>
				{/if}
			</section>
		{/each}
	</div>
{/if}
