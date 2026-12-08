<script lang="ts">
	import { Layers, GitMerge, CheckCircle2, AlertCircle } from 'lucide-svelte';
	import type { TaskResult } from '../types';
	import { fmtTokenBadge, extractThoughtAndBody } from '../types';
	import ChainOfThought from './ChainOfThought.svelte';
	import DiffViewer from './DiffViewer.svelte';

	interface Props {
		codex: TaskResult;
		deepseek: TaskResult;
		workspace?: string;
		activeModelView: 'split' | 'codex' | 'deepseek';
		onChangeModelView: (view: 'split' | 'codex' | 'deepseek') => void;
	}

	let { codex, deepseek, workspace = '', activeModelView, onChangeModelView }: Props = $props();

	let codexParsed = $derived(extractThoughtAndBody(codex.logs));
	let deepseekParsed = $derived(extractThoughtAndBody(deepseek.logs));

	let mergingBranch = $state<string | null>(null);
	let mergeFeedback = $state<{ ok: boolean; message: string } | null>(null);

	async function mergeWorktreeBranch(branch: string) {
		if (!workspace || !branch) return;
		mergingBranch = branch;
		mergeFeedback = null;
		try {
			const res = await fetch(`/api/workspaces/${encodeURIComponent(workspace)}/git`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ action: 'merge_branch', branch })
			});
			const data = await res.json();
			if (!res.ok) throw new Error(data.error || 'Merge failed');
			mergeFeedback = { ok: true, message: `Merged ${branch}: ${data.output}` };
		} catch (e: any) {
			mergeFeedback = { ok: false, message: e.message };
		} finally {
			mergingBranch = null;
		}
	}
</script>

<!-- Dual Model Switcher Toolbar -->
<div class="mb-3.5 flex items-center justify-between gap-3 p-2 bg-zinc-900/60 rounded-lg border border-zinc-800 text-xs font-mono flex-wrap">
	<div class="flex items-center gap-2">
		<span class="text-zinc-400 text-[11px] font-sans">Model View:</span>
		<div class="flex rounded-md bg-zinc-950 p-0.5 border border-zinc-800 text-[11px]">
			<button 
				onclick={() => onChangeModelView('split')}
				class="px-2.5 py-1 rounded transition flex items-center gap-1.5 cursor-pointer {activeModelView === 'split' ? 'bg-indigo-600 text-white font-semibold shadow-xs' : 'text-zinc-400 hover:text-zinc-200'}"
			>
				<Layers class="w-3 h-3" />
				<span>Side-by-Side (Compare)</span>
			</button>
			<button 
				onclick={() => onChangeModelView('codex')}
				class="px-2.5 py-1 rounded transition flex items-center gap-1.5 cursor-pointer {activeModelView === 'codex' ? 'bg-zinc-800 text-emerald-300 font-semibold border border-zinc-700 shadow-xs' : 'text-zinc-400 hover:text-zinc-200'}"
			>
				<span class="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>
				<span>Codex</span>
			</button>
			<button 
				onclick={() => onChangeModelView('deepseek')}
				class="px-2.5 py-1 rounded transition flex items-center gap-1.5 cursor-pointer {activeModelView === 'deepseek' ? 'bg-violet-950 text-violet-300 border border-violet-800 font-semibold shadow-xs' : 'text-zinc-400 hover:text-zinc-200'}"
			>
				<span class="w-1.5 h-1.5 rounded-full bg-violet-400"></span>
				<span>DeepSeek R1</span>
			</button>
		</div>
	</div>

	<!-- Quick Tokens Summary -->
	<div class="flex items-center gap-2 text-[11px]">
		<span class="px-2 py-0.5 rounded bg-zinc-950 border border-zinc-800 text-emerald-400">
			Codex: {fmtTokenBadge(codex.tokens)}
		</span>
		<span class="px-2 py-0.5 rounded bg-zinc-950 border border-zinc-800 text-violet-400">
			DeepSeek: {fmtTokenBadge(deepseek.tokens)}
		</span>
	</div>
</div>

<!-- View: Side-by-Side Split -->
{#if mergeFeedback}
	<div class="mb-3 px-3 py-2 rounded-lg border text-xs font-mono flex items-center gap-2 {mergeFeedback.ok ? 'bg-emerald-950/50 border-emerald-800 text-emerald-300' : 'bg-red-950/50 border-red-800 text-red-300'}">
		{#if mergeFeedback.ok}
			<CheckCircle2 class="w-3.5 h-3.5 shrink-0" />
		{:else}
			<AlertCircle class="w-3.5 h-3.5 shrink-0" />
		{/if}
		<span class="truncate">{mergeFeedback.message}</span>
	</div>
{/if}

{#if activeModelView === 'split'}
	<div class="grid grid-cols-1 lg:grid-cols-2 gap-4 font-sans text-xs">
		<!-- LEFT: Codex Column -->
		<div class="flex flex-col gap-2.5">
			<div class="p-2.5 rounded-t-lg bg-zinc-900 border border-zinc-800 flex items-center justify-between gap-2 font-mono">
				<div class="flex items-center gap-2 min-w-0">
					<span class="w-2 h-2 rounded-full bg-emerald-400 shrink-0"></span>
					<span class="font-bold text-zinc-100 text-xs">Codex (gpt-6.1-sol)</span>
					<span class="text-[10px] px-1.5 py-0.2 rounded bg-zinc-800 text-zinc-400 truncate">{codex.branch}</span>
				</div>
				<div class="flex items-center gap-2 shrink-0">
					<span class="text-[11px] text-emerald-400">{fmtTokenBadge(codex.tokens)}</span>
					{#if workspace && codex.branch}
						<button
							onclick={() => mergeWorktreeBranch(codex.branch)}
							disabled={mergingBranch !== null}
							class="px-2 py-0.5 rounded bg-emerald-600/20 hover:bg-emerald-600/40 border border-emerald-500/40 text-emerald-300 text-[10px] flex items-center gap-1 cursor-pointer disabled:opacity-50"
							title="Merge Codex branch into workspace"
						>
							<GitMerge class="w-3 h-3" />
							<span>{mergingBranch === codex.branch ? 'Merging...' : 'Merge'}</span>
						</button>
					{/if}
				</div>
			</div>

			<div class="rounded-b-lg border-x border-b border-zinc-800 bg-zinc-900/40 p-3.5 flex flex-col gap-2">
				<div class="text-zinc-200 whitespace-pre-wrap leading-relaxed font-mono text-xs select-text">
					{codexParsed.body || codex.logs || '(No output recorded)'}
				</div>
			</div>

			<DiffViewer diff={codex.diff} branch={codex.branch} providerColor="emerald" collapsible={true} />
		</div>

		<!-- RIGHT: DeepSeek R1 Column -->
		<div class="flex flex-col gap-2.5">
			<div class="p-2.5 rounded-t-lg bg-violet-950/60 border border-violet-900/60 flex items-center justify-between gap-2 font-mono">
				<div class="flex items-center gap-2 min-w-0">
					<span class="w-2 h-2 rounded-full bg-violet-400 shrink-0"></span>
					<span class="font-bold text-violet-200 text-xs">DeepSeek R1 (14b GPU)</span>
					<span class="text-[10px] px-1.5 py-0.2 rounded bg-violet-900/60 text-violet-300 truncate">{deepseek.branch}</span>
				</div>
				<div class="flex items-center gap-2 shrink-0">
					<span class="text-[11px] text-violet-300">{fmtTokenBadge(deepseek.tokens)}</span>
					{#if workspace && deepseek.branch}
						<button
							onclick={() => mergeWorktreeBranch(deepseek.branch)}
							disabled={mergingBranch !== null}
							class="px-2 py-0.5 rounded bg-violet-600/20 hover:bg-violet-600/40 border border-violet-500/40 text-violet-200 text-[10px] flex items-center gap-1 cursor-pointer disabled:opacity-50"
							title="Merge DeepSeek branch into workspace"
						>
							<GitMerge class="w-3 h-3" />
							<span>{mergingBranch === deepseek.branch ? 'Merging...' : 'Merge'}</span>
						</button>
					{/if}
				</div>
			</div>

			{#if deepseekParsed.thoughts}
				<ChainOfThought thoughts={deepseekParsed.thoughts} defaultExpanded={false} />
			{/if}

			<div class="rounded-b-lg border-x border-b border-zinc-800 bg-zinc-900/40 p-3.5 flex flex-col gap-2">
				<div class="text-zinc-200 whitespace-pre-wrap leading-relaxed font-mono text-xs select-text">
					{deepseekParsed.body || deepseek.logs || '(No output recorded)'}
				</div>
			</div>

			<DiffViewer diff={deepseek.diff} branch={deepseek.branch} providerColor="violet" collapsible={true} />
		</div>
	</div>

<!-- View: Codex Only -->
{:else if activeModelView === 'codex'}
	<div class="flex flex-col gap-3 font-sans text-xs">
		<div class="p-3 rounded-lg bg-zinc-900 border border-zinc-800 flex items-center justify-between font-mono">
			<div class="flex items-center gap-2">
				<span class="w-2 h-2 rounded-full bg-emerald-400"></span>
				<span class="font-bold text-zinc-100 text-xs">Codex (gpt-6.1-sol)</span>
				<span class="text-[10px] px-1.5 py-0.2 rounded bg-zinc-800 text-zinc-400">{codex.branch}</span>
			</div>
			<span class="text-[11px] text-emerald-400">{fmtTokenBadge(codex.tokens)}</span>
		</div>

		<div class="rounded-lg border border-zinc-800 bg-zinc-900/40 p-4 flex flex-col gap-2.5">
			<div class="text-zinc-200 whitespace-pre-wrap leading-relaxed font-mono text-xs select-text">
				{codexParsed.body || codex.logs}
			</div>
		</div>

		<DiffViewer diff={codex.diff} branch={codex.branch} providerColor="emerald" collapsible={false} />
	</div>

<!-- View: DeepSeek R1 Only -->
{:else if activeModelView === 'deepseek'}
	<div class="flex flex-col gap-3 font-sans text-xs">
		<div class="p-3 rounded-lg bg-violet-950/60 border border-violet-900/60 flex items-center justify-between font-mono">
			<div class="flex items-center gap-2">
				<span class="w-2 h-2 rounded-full bg-violet-400"></span>
				<span class="font-bold text-violet-200 text-xs">DeepSeek R1 (14b GPU)</span>
				<span class="text-[10px] px-1.5 py-0.2 rounded bg-violet-900/60 text-violet-300">{deepseek.branch}</span>
			</div>
			<span class="text-[11px] text-violet-300">{fmtTokenBadge(deepseek.tokens)}</span>
		</div>

		{#if deepseekParsed.thoughts}
			<ChainOfThought thoughts={deepseekParsed.thoughts} defaultExpanded={false} />
		{/if}

		<div class="rounded-lg border border-zinc-800 bg-zinc-900/40 p-4 flex flex-col gap-2.5">
			<div class="text-zinc-200 whitespace-pre-wrap leading-relaxed font-mono text-xs select-text">
				{deepseekParsed.body || deepseek.logs}
			</div>
		</div>

		<DiffViewer diff={deepseek.diff} branch={deepseek.branch} providerColor="violet" collapsible={false} />
	</div>
{/if}
