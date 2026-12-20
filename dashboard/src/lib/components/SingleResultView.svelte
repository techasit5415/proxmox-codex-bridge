<script lang="ts">
	import { ChevronRight } from 'lucide-svelte';
	import type { TaskResult } from '../types';
	import { fmtTokenBadge, extractThoughtAndBody } from '../types';
	import ChainOfThought from './ChainOfThought.svelte';
	import DiffViewer from './DiffViewer.svelte';
	import MarkdownRenderer from './MarkdownRenderer.svelte';

	interface Props {
		result: TaskResult;
		onViewDiffTab: () => void;
	}

	let { result, onViewDiffTab }: Props = $props();

	let parsed = $derived(extractThoughtAndBody(result.logs || ''));
	let isDS = $derived(Boolean(result.provider?.includes('DeepSeek') || result.provider?.includes('KMITL')));
</script>

<div class="flex flex-col gap-4 font-sans animate-float-in">
	<!-- Clean Model Meta Strip -->
	<div class="px-3.5 py-2.5 rounded-xl border {isDS ? 'bg-violet-50/70 border-violet-200/80 text-violet-900' : 'bg-slate-50 border-slate-200/80 text-slate-800'} flex items-center justify-between gap-2 flex-wrap text-xs">
		<div class="flex items-center gap-2 min-w-0">
			<span class="size-2 rounded-full {isDS ? 'bg-violet-500' : 'bg-emerald-500'} shrink-0"></span>
			<span class="font-semibold truncate">{result.provider || 'Codex'}</span>
			{#if result.branch}
				<span class="text-[11px] px-2 py-0.5 rounded-md font-mono truncate max-w-[220px] {isDS ? 'bg-white/80 text-violet-700 border border-violet-200/70' : 'bg-white text-slate-500 border border-slate-200'}">
					{result.branch}
				</span>
			{/if}
		</div>
		{#if result.tokens?.total_tokens}
			<span class="text-[11px] font-mono {isDS ? 'text-violet-700' : 'text-emerald-700'} shrink-0">
				{fmtTokenBadge(result.tokens)}
			</span>
		{/if}
	</div>

	<!-- Model Thinking (Collapsible) -->
	{#if parsed.thoughts}
		<ChainOfThought thoughts={parsed.thoughts} defaultExpanded={false} />
	{/if}

	<!-- Editorial Response Body -->
	<div class="rounded-2xl border border-slate-200/80 bg-white p-5 flex flex-col gap-3 shadow-2xs">
		<div class="flex items-center justify-between text-xs pb-2.5 border-b border-slate-100">
			<span class="font-semibold text-slate-900 flex items-center gap-2">
				<span class="size-2 rounded-full bg-emerald-500"></span>
				<span>คำตอบและการวิเคราะห์</span>
			</span>
			{#if result.diff && result.diff !== '(No tracked files modified)' && result.diff !== '(No files modified)'}
				<button
					type="button"
					onclick={onViewDiffTab}
					class="tactile-btn text-[11px] px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200/80 text-slate-700 flex items-center gap-1 font-medium cursor-pointer"
				>
					<span>View Git Diff</span>
					<ChevronRight class="size-3 text-slate-400" />
				</button>
			{/if}
		</div>

		{#if result.answer || parsed.body}
			<MarkdownRenderer content={result.answer || parsed.body} />
		{:else}
			<div class="text-slate-400 italic py-2 text-xs">No response body recorded.</div>
		{/if}
	</div>

	{#if result.diff}
		<DiffViewer diff={result.diff} branch={result.branch} providerColor={isDS ? 'violet' : 'emerald'} collapsible={true} />
	{/if}
</div>
