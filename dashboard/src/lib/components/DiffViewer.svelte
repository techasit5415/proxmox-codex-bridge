<script lang="ts">
	import { slide } from 'svelte/transition';
	import { Copy, Check, ChevronDown } from 'lucide-svelte';
	import GitActionsBar from './GitActionsBar.svelte';

	interface Props {
		diff: string;
		branch?: string;
		workspace?: string;
		providerColor?: 'emerald' | 'violet' | 'amber' | 'zinc';
		collapsible?: boolean;
		defaultExpanded?: boolean;
		onGitUpdated?: () => void;
	}

	let {
		diff,
		branch = '',
		workspace = '',
		providerColor = 'emerald',
		collapsible = false,
		defaultExpanded = false,
		onGitUpdated
	}: Props = $props();

	let expanded = $state<boolean>(false);
	$effect.pre(() => {
		expanded = defaultExpanded;
	});
	let copied = $state<boolean>(false);

	function copyDiff() {
		if (!diff) return;
		navigator.clipboard.writeText(diff);
		copied = true;
		setTimeout(() => (copied = false), 2000);
	}

	let diffLines = $derived.by(() => (diff ? diff.split('\n') : []));

	function getLineClass(line: string): string {
		if (line.startsWith('diff --git') || line.startsWith('index ')) return 'text-amber-300 font-semibold';
		if (line.startsWith('+++') || line.startsWith('---')) return 'text-zinc-400 font-medium';
		if (line.startsWith('@@')) return 'text-sky-400 bg-sky-950/30';
		if (line.startsWith('+')) return 'text-emerald-300 bg-emerald-950/30';
		if (line.startsWith('-')) return 'text-rose-300 bg-rose-950/30';
		return 'text-zinc-300';
	}

	const colorClasses = {
		emerald: { border: 'border-zinc-800', text: 'text-emerald-400' },
		violet: { border: 'border-violet-900/40', text: 'text-violet-300' },
		amber: { border: 'border-amber-900/40', text: 'text-amber-300' },
		zinc: { border: 'border-zinc-800', text: 'text-zinc-300' }
	};
</script>

{#if workspace && workspace !== 'all' && workspace !== 'auto-temp'}
	<div class="mb-2.5">
		<GitActionsBar {workspace} onUpdated={onGitUpdated} />
	</div>
{/if}

{#if diff && diff !== '(No tracked files modified)' && diff !== '(No files modified)'}
	<div class="rounded-xl border {colorClasses[providerColor].border} bg-zinc-950 p-2.5 font-mono text-xs animate-float-in">
		{#if collapsible}
			<div class="w-full flex items-center justify-between text-xs {colorClasses[providerColor].text}">
				<button
					type="button"
					onclick={() => (expanded = !expanded)}
					class="font-medium hover:opacity-80 flex items-center gap-1 cursor-pointer"
				>
					<span>Git Diff {branch ? `(${branch})` : ''}</span>
					<span class="text-[10px] text-zinc-500">({diffLines.length} lines)</span>
				</button>
				<div class="flex items-center gap-2">
					<button
						type="button"
						onclick={copyDiff}
						class="tactile-btn text-[10px] px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 flex items-center gap-1 cursor-pointer"
					>
						{#if copied}
							<Check class="w-2.5 h-2.5 text-emerald-400" />
							<span>Copied</span>
						{:else}
							<Copy class="w-2.5 h-2.5" />
							<span>Copy</span>
						{/if}
					</button>
					<button
						type="button"
						onclick={() => (expanded = !expanded)}
						class="flex items-center gap-1 text-[11px] hover:opacity-80 cursor-pointer"
					>
						<span>{expanded ? 'Hide' : 'View'}</span>
						<ChevronDown class="w-3.5 h-3.5 {expanded ? 'rotate-180' : ''} transition-transform duration-200" />
					</button>
				</div>
			</div>
			{#if expanded}
				<div
					transition:slide={{ duration: 180 }}
					class="mt-2 text-[11px] overflow-x-auto max-h-72 p-2 bg-zinc-900/70 rounded-lg border border-zinc-800 leading-relaxed"
				>
					{#each diffLines as line}
						<div class="px-1.5 whitespace-pre {getLineClass(line)}">{line || ' '}</div>
					{/each}
				</div>
			{/if}
		{:else}
			<div class="flex items-center justify-between mb-2">
				<span class="font-medium {colorClasses[providerColor].text}">
					Git Diff {branch ? `(${branch})` : ''}
					<span class="text-[10px] text-zinc-500 ml-1">({diffLines.length} lines)</span>
				</span>
				<button
					type="button"
					onclick={copyDiff}
					class="tactile-btn text-[11px] px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 flex items-center gap-1 cursor-pointer"
				>
					{#if copied}
						<Check class="w-3 h-3 text-emerald-400" />
						<span>Copied</span>
					{:else}
						<Copy class="w-3 h-3" />
						<span>Copy Diff</span>
					{/if}
				</button>
			</div>
			<div class="text-[11px] overflow-x-auto max-h-[420px] p-2 bg-zinc-900/60 rounded-lg border border-zinc-800 leading-relaxed">
				{#each diffLines as line}
					<div class="px-1.5 whitespace-pre {getLineClass(line)}">{line || ' '}</div>
				{/each}
			</div>
		{/if}
	</div>
{/if}
