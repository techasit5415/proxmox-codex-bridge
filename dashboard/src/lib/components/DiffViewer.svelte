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
		if (line.startsWith('diff --git') || line.startsWith('index ')) return 'text-amber-700 font-semibold bg-amber-50/70';
		if (line.startsWith('+++') || line.startsWith('---')) return 'text-slate-500 font-medium';
		if (line.startsWith('@@')) return 'text-sky-700 bg-sky-50';
		if (line.startsWith('+')) return 'text-emerald-800 bg-emerald-50/90';
		if (line.startsWith('-')) return 'text-rose-800 bg-rose-50/90';
		return 'text-slate-700';
	}

	const colorClasses = {
		emerald: { border: 'border-slate-200', text: 'text-emerald-700' },
		violet: { border: 'border-violet-200', text: 'text-violet-700' },
		amber: { border: 'border-amber-200', text: 'text-amber-700' },
		zinc: { border: 'border-slate-200', text: 'text-slate-700' }
	};
</script>

{#if workspace && workspace !== 'all' && workspace !== 'auto-temp'}
	<div class="mb-3">
		<GitActionsBar {workspace} onUpdated={onGitUpdated} />
	</div>
{/if}

{#if diff && diff !== '(No tracked files modified)' && diff !== '(No files modified)'}
	<div class="rounded-xl border {colorClasses[providerColor].border} bg-slate-50/70 p-3 font-mono text-xs animate-float-in">
		{#if collapsible}
			<div class="w-full flex items-center justify-between text-xs {colorClasses[providerColor].text}">
				<button
					type="button"
					onclick={() => (expanded = !expanded)}
					class="font-semibold hover:opacity-80 flex items-center gap-1.5 cursor-pointer"
				>
					<span>Git Diff {branch ? `(${branch})` : ''}</span>
					<span class="text-[10px] text-slate-400 font-normal">({diffLines.length} lines)</span>
				</button>
				<div class="flex items-center gap-2">
					<button
						type="button"
						onclick={copyDiff}
						class="tactile-btn text-[11px] px-2 py-0.5 rounded-md bg-white border border-slate-200 hover:bg-slate-100 text-slate-600 flex items-center gap-1 cursor-pointer"
					>
						{#if copied}
							<Check class="size-3 text-emerald-600" />
							<span>Copied</span>
						{:else}
							<Copy class="size-3" />
							<span>Copy</span>
						{/if}
					</button>
					<button
						type="button"
						onclick={() => (expanded = !expanded)}
						class="flex items-center gap-1 text-[11px] hover:opacity-80 cursor-pointer"
					>
						<span>{expanded ? 'Hide' : 'View'}</span>
						<ChevronDown class="size-3.5 {expanded ? 'rotate-180' : ''} transition-transform duration-200" />
					</button>
				</div>
			</div>
			{#if expanded}
				<div
					transition:slide={{ duration: 180 }}
					class="mt-2.5 text-[11.5px] overflow-x-auto max-h-72 p-2.5 bg-white rounded-lg border border-slate-200 leading-relaxed"
				>
					{#each diffLines as line}
						<div class="px-1.5 whitespace-pre {getLineClass(line)}">{line || ' '}</div>
					{/each}
				</div>
			{/if}
		{:else}
			<div class="flex items-center justify-between mb-2">
				<span class="font-semibold {colorClasses[providerColor].text}">
					Git Diff {branch ? `(${branch})` : ''}
					<span class="text-[10px] text-slate-400 font-normal ml-1">({diffLines.length} lines)</span>
				</span>
				<button
					type="button"
					onclick={copyDiff}
					class="tactile-btn text-[11px] px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-slate-600 flex items-center gap-1 cursor-pointer"
				>
					{#if copied}
						<Check class="size-3 text-emerald-600" />
						<span>Copied</span>
					{:else}
						<Copy class="size-3" />
						<span>Copy Diff</span>
					{/if}
				</button>
			</div>
			<div class="text-[11.5px] overflow-x-auto max-h-[440px] p-2.5 bg-white rounded-lg border border-slate-200 leading-relaxed">
				{#each diffLines as line}
					<div class="px-1.5 whitespace-pre {getLineClass(line)}">{line || ' '}</div>
				{/each}
			</div>
		{/if}
	</div>
{/if}
