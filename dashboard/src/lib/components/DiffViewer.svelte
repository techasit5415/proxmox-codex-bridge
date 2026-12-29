<script lang="ts">
	import { slide } from 'svelte/transition';
	import { Copy, Check, ChevronDown, FileCode2 } from 'lucide-svelte';
	import GitActionsBar from './GitActionsBar.svelte';
	import { copyText } from '../utils';

	interface DiffFileSection {
		path: string;
		name: string;
		lines: string[];
		raw: string;
		adds: number;
		dels: number;
	}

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
	let selectedFile = $state<string>('__all__');

	let fileSections = $derived.by((): DiffFileSection[] => {
		if (!diff) return [];
		const allLines = diff.split('\n');
		const sections: DiffFileSection[] = [];
		let current: DiffFileSection | null = null;

		for (const line of allLines) {
			if (line.startsWith('diff --git ')) {
				const match = line.match(/^diff --git a\/.+ b\/(.+)$/);
				const filePath = match ? match[1] : line.replace('diff --git ', '').trim();
				const name = filePath.split('/').pop() || filePath;
				if (current) sections.push(current);
				current = { path: filePath, name, lines: [line], raw: '', adds: 0, dels: 0 };
			} else if (current) {
				current.lines.push(line);
				if (line.startsWith('+') && !line.startsWith('+++')) current.adds += 1;
				else if (line.startsWith('-') && !line.startsWith('---')) current.dels += 1;
			}
		}
		if (current) sections.push(current);

		for (const s of sections) {
			s.raw = s.lines.join('\n');
		}
		return sections;
	});

	$effect(() => {
		if (selectedFile !== '__all__' && !fileSections.some((f) => f.path === selectedFile)) {
			selectedFile = '__all__';
		}
	});

	let activeSection = $derived(
		selectedFile === '__all__' ? null : fileSections.find((f) => f.path === selectedFile) || null
	);
	let visibleLines = $derived(activeSection ? activeSection.lines : diff ? diff.split('\n') : []);
	let activeRawDiff = $derived(activeSection ? activeSection.raw : diff);

	function copyDiff() {
		if (!activeRawDiff) return;
		copyText(activeRawDiff).then((ok) => {
			if (!ok) return;
			copied = true;
			setTimeout(() => (copied = false), 2000);
		});
	}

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
					<span class="text-[10px] text-slate-400 font-normal">
						({fileSections.length > 0 ? `${fileSections.length} files · ` : ''}{visibleLines.length} lines)
					</span>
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
				<div transition:slide={{ duration: 180 }} class="mt-2.5 space-y-2">
					{#if fileSections.length > 1}
						<div class="flex flex-wrap gap-1.5">
							<button
								type="button"
								onclick={() => (selectedFile = '__all__')}
								class="px-2 py-1 rounded-md text-[11px] border cursor-pointer transition-colors {selectedFile === '__all__' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'}"
							>
								All ({fileSections.length})
							</button>
							{#each fileSections as f (f.path)}
								<button
									type="button"
									onclick={() => (selectedFile = f.path)}
									title={f.path}
									class="inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] border cursor-pointer transition-colors {selectedFile === f.path ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'}"
								>
									<span class="truncate max-w-[160px]">{f.name}</span>
									<span class="text-[10px] {selectedFile === f.path ? 'text-emerald-300' : 'text-emerald-700'}">+{f.adds}</span>
									<span class="text-[10px] {selectedFile === f.path ? 'text-rose-300' : 'text-rose-700'}">-{f.dels}</span>
								</button>
							{/each}
						</div>
					{/if}
					<div class="text-[11.5px] overflow-x-auto max-h-72 p-2.5 bg-white rounded-lg border border-slate-200 leading-relaxed">
						{#each visibleLines as line}
							<div class="px-1.5 whitespace-pre {getLineClass(line)}">{line || ' '}</div>
						{/each}
					</div>
				</div>
			{/if}
		{:else}
			<div class="flex items-center justify-between mb-2 gap-2 flex-wrap">
				<span class="font-semibold {colorClasses[providerColor].text}">
					Git Diff {branch ? `(${branch})` : ''}
					<span class="text-[10px] text-slate-400 font-normal ml-1">
						({fileSections.length > 0 ? `${fileSections.length} files · ` : ''}{visibleLines.length} lines)
					</span>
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
						<span>{activeSection ? `Copy ${activeSection.name}` : 'Copy Diff'}</span>
					{/if}
				</button>
			</div>

			{#if fileSections.length > 1}
				<div class="flex flex-wrap gap-1.5 mb-2">
					<button
						type="button"
						onclick={() => (selectedFile = '__all__')}
						class="px-2.5 py-1 rounded-lg text-[11px] border cursor-pointer transition-colors {selectedFile === '__all__' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'}"
					>
						All ({fileSections.length})
					</button>
					{#each fileSections as f (f.path)}
						<button
							type="button"
							onclick={() => (selectedFile = f.path)}
							title={f.path}
							class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] border cursor-pointer transition-colors {selectedFile === f.path ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'}"
						>
							<FileCode2 class="size-3 opacity-60 shrink-0" />
							<span class="truncate max-w-[200px]">{f.name}</span>
							<span class="text-[10px] {selectedFile === f.path ? 'text-emerald-300' : 'text-emerald-700'}">+{f.adds}</span>
							<span class="text-[10px] {selectedFile === f.path ? 'text-rose-300' : 'text-rose-700'}">-{f.dels}</span>
						</button>
					{/each}
				</div>
			{/if}

			{#if activeSection}
				<div class="mb-1.5 text-[10.5px] text-slate-500 px-1 truncate" title={activeSection.path}>
					{activeSection.path}
				</div>
			{/if}

			<div class="text-[11.5px] overflow-x-auto max-h-[440px] p-2.5 bg-white rounded-lg border border-slate-200 leading-relaxed">
				{#each visibleLines as line}
					<div class="px-1.5 whitespace-pre {getLineClass(line)}">{line || ' '}</div>
				{/each}
			</div>
		{/if}
	</div>
{/if}
