<script lang="ts">
	import { X, BarChart3, CheckCircle2, Cpu, GitPullRequest, ArrowDownToLine, ArrowUpFromLine, Trash2, RefreshCw } from 'lucide-svelte';

	interface Props {
		isOpen: boolean;
		selectedWorkspace: string;
		onClose: () => void;
	}

	let { isOpen, selectedWorkspace, onClose }: Props = $props();

	let loading = $state(false);
	let error = $state('');
	let summary = $state<{
		totalTasks: number;
		totalTestRan: number;
		totalTestPassed: number;
		overallPassRate: number | null;
		totalTokens: number;
	} | null>(null);
	let providers = $state<Array<{
		provider: string;
		tasks: number;
		testRan: number;
		testPassed: number;
		passRate: number | null;
		totalTokens: number;
	}>>([]);

	let gitBusy = $state<string | null>(null);
	let gitMsg = $state<{ ok: boolean; text: string } | null>(null);

	async function loadMetrics() {
		loading = true;
		error = '';
		try {
			const res = await fetch('/api/metrics');
			const data = await res.json();
			if (!res.ok) throw new Error(data.error || 'Failed to load metrics');
			summary = data.summary;
			providers = data.providers || [];
		} catch (e: any) {
			error = e.message;
		} finally {
			loading = false;
		}
	}

	async function runGitAction(action: 'pull' | 'push' | 'clean_worktrees' | 'create_pr') {
		if (!selectedWorkspace) return;
		gitBusy = action;
		gitMsg = null;
		try {
			const res = await fetch(`/api/workspaces/${encodeURIComponent(selectedWorkspace)}/git`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ action })
			});
			const data = await res.json();
			if (!res.ok) throw new Error(data.error || 'Git action failed');
			gitMsg = { ok: true, text: data.output || `${action} succeeded` };
		} catch (e: any) {
			gitMsg = { ok: false, text: e.message };
		} finally {
			gitBusy = null;
		}
	}

	$effect(() => {
		if (isOpen) {
			loadMetrics();
			gitMsg = null;
		}
	});
</script>

{#if isOpen}
	<div class="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4">
		<div class="w-full max-w-2xl rounded-xl border border-zinc-800 bg-zinc-950 shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
			<!-- Header -->
			<div class="px-5 py-3.5 border-b border-zinc-800 flex items-center justify-between bg-zinc-900/60">
				<div class="flex items-center gap-2.5">
					<BarChart3 class="w-4 h-4 text-indigo-400" />
					<h2 class="text-sm font-semibold text-zinc-100">Analytics & Workspace Git Ops</h2>
				</div>
				<div class="flex items-center gap-2">
					<button onclick={loadMetrics} class="p-1.5 rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 cursor-pointer" title="Refresh">
						<RefreshCw class="w-3.5 h-3.5 {loading ? 'animate-spin' : ''}" />
					</button>
					<button onclick={onClose} class="p-1.5 rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 cursor-pointer">
						<X class="w-4 h-4" />
					</button>
				</div>
			</div>

			<div class="p-5 overflow-y-auto space-y-5 text-xs">
				{#if error}
					<div class="p-3 rounded-lg bg-red-950/50 border border-red-800 text-red-300 font-mono">{error}</div>
				{/if}

				{#if summary}
					<!-- KPI Cards -->
					<div class="grid grid-cols-3 gap-3">
						<div class="p-3.5 rounded-lg bg-zinc-900/70 border border-zinc-800">
							<div class="text-zinc-400 text-[11px]">Total Tasks</div>
							<div class="text-xl font-bold text-zinc-100 font-mono mt-1">{summary.totalTasks}</div>
						</div>
						<div class="p-3.5 rounded-lg bg-zinc-900/70 border border-zinc-800">
							<div class="text-zinc-400 text-[11px] flex items-center gap-1">
								<CheckCircle2 class="w-3 h-3 text-emerald-400" />
								<span>Test Gate Pass Rate</span>
							</div>
							<div class="text-xl font-bold text-emerald-400 font-mono mt-1">
								{summary.overallPassRate !== null ? `${summary.overallPassRate}%` : 'N/A'}
							</div>
							<div class="text-[10px] text-zinc-500 font-mono">{summary.totalTestPassed}/{summary.totalTestRan} passed</div>
						</div>
						<div class="p-3.5 rounded-lg bg-zinc-900/70 border border-zinc-800">
							<div class="text-zinc-400 text-[11px] flex items-center gap-1">
								<Cpu class="w-3 h-3 text-violet-400" />
								<span>Total Tokens</span>
							</div>
							<div class="text-xl font-bold text-violet-300 font-mono mt-1">
								{summary.totalTokens.toLocaleString()}
							</div>
						</div>
					</div>

					<!-- Provider Breakdown -->
					<div class="rounded-lg border border-zinc-800 overflow-hidden">
						<div class="px-3.5 py-2 bg-zinc-900/80 border-b border-zinc-800 text-[11px] font-semibold text-zinc-300">
							Model / Mode Performance
						</div>
						<table class="w-full text-left font-mono text-[11px]">
							<thead class="bg-zinc-900/40 text-zinc-400 border-b border-zinc-800">
								<tr>
									<th class="px-3.5 py-2">Provider</th>
									<th class="px-3 py-2 text-right">Tasks</th>
									<th class="px-3 py-2 text-right">Test Pass</th>
									<th class="px-3.5 py-2 text-right">Tokens</th>
								</tr>
							</thead>
							<tbody class="divide-y divide-zinc-800/60">
								{#each providers as p}
									<tr class="hover:bg-zinc-900/40">
										<td class="px-3.5 py-2 text-zinc-200">{p.provider}</td>
										<td class="px-3 py-2 text-right text-zinc-300">{p.tasks}</td>
										<td class="px-3 py-2 text-right {p.passRate !== null && p.passRate >= 80 ? 'text-emerald-400' : 'text-zinc-400'}">
											{p.passRate !== null ? `${p.passRate}% (${p.testPassed}/${p.testRan})` : '—'}
										</td>
										<td class="px-3.5 py-2 text-right text-violet-300">{p.totalTokens.toLocaleString()}</td>
									</tr>
								{/each}
							</tbody>
						</table>
					</div>
				{/if}

				<!-- Workspace Git Ops -->
				<div class="rounded-lg border border-zinc-800 bg-zinc-900/40 p-3.5 space-y-2.5">
					<div class="flex items-center justify-between">
						<span class="text-[11px] font-semibold text-zinc-300">Workspace Git Operations</span>
						<span class="text-[10px] font-mono px-2 py-0.5 rounded bg-zinc-800 text-zinc-300">
							{selectedWorkspace || 'No workspace selected'}
						</span>
					</div>
					<div class="flex flex-wrap gap-2">
						<button
							onclick={() => runGitAction('pull')}
							disabled={!selectedWorkspace || gitBusy !== null}
							class="px-2.5 py-1.5 rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[11px] flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
						>
							<ArrowDownToLine class="w-3.5 h-3.5 text-sky-400" />
							<span>{gitBusy === 'pull' ? 'Pulling...' : 'Git Pull'}</span>
						</button>
						<button
							onclick={() => runGitAction('push')}
							disabled={!selectedWorkspace || gitBusy !== null}
							class="px-2.5 py-1.5 rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[11px] flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
						>
							<ArrowUpFromLine class="w-3.5 h-3.5 text-emerald-400" />
							<span>{gitBusy === 'push' ? 'Pushing...' : 'Git Push'}</span>
						</button>
						<button
							onclick={() => runGitAction('clean_worktrees')}
							disabled={!selectedWorkspace || gitBusy !== null}
							class="px-2.5 py-1.5 rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[11px] flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
						>
							<Trash2 class="w-3.5 h-3.5 text-amber-400" />
							<span>{gitBusy === 'clean_worktrees' ? 'Cleaning...' : 'Clean Worktrees'}</span>
						</button>
						<button
							onclick={() => runGitAction('create_pr')}
							disabled={!selectedWorkspace || gitBusy !== null}
							class="px-2.5 py-1.5 rounded-md bg-indigo-600/25 hover:bg-indigo-600/40 border border-indigo-500/40 text-indigo-200 text-[11px] flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
						>
							<GitPullRequest class="w-3.5 h-3.5 text-indigo-300" />
							<span>{gitBusy === 'create_pr' ? 'Creating PR...' : 'Create GitHub PR'}</span>
						</button>
					</div>
					{#if gitMsg}
						<div class="p-2.5 rounded-md border font-mono text-[11px] whitespace-pre-wrap {gitMsg.ok ? 'bg-emerald-950/40 border-emerald-800 text-emerald-300' : 'bg-red-950/40 border-red-800 text-red-300'}">
							{gitMsg.text}
						</div>
					{/if}
				</div>
			</div>
		</div>
	</div>
{/if}
