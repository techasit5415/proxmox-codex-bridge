<script lang="ts">
	import { slide } from 'svelte/transition';
	import { GitBranch, GitCommitHorizontal, Upload, Download, RotateCcw, RefreshCw, Check } from 'lucide-svelte';
	import type { GitBranchInfo } from '../types';
	import { toast } from '../toast.svelte';

	interface Props {
		workspace: string;
		onUpdated?: () => void;
	}

	let { workspace, onUpdated }: Props = $props();

	let gitInfo = $state<GitBranchInfo | null>(null);
	let busyAction = $state<string | null>(null);
	let showCommitBox = $state(false);
	let commitMsg = $state('');
	let confirmDiscard = $state(false);

	async function loadGitInfo() {
		if (!workspace || workspace === 'all' || workspace === 'auto-temp') {
			gitInfo = null;
			return;
		}
		try {
			const res = await fetch(`/api/workspaces/${encodeURIComponent(workspace)}/git`);
			if (res.ok) {
				const d = await res.json();
				gitInfo = {
					current: d.current || '',
					branches: d.branches || [],
					ahead: d.ahead || 0,
					behind: d.behind || 0,
					hasRemote: Boolean(d.hasRemote)
				};
			}
		} catch {}
	}

	$effect(() => {
		if (workspace && workspace !== 'all' && workspace !== 'auto-temp') {
			loadGitInfo();
		} else {
			gitInfo = null;
		}
	});

	async function runGitAction(
		action: 'commit' | 'push' | 'pull' | 'discard' | 'switch',
		payload: Record<string, any> = {}
	) {
		if (!workspace || busyAction) return;
		busyAction = action;
		try {
			const res = await fetch(`/api/workspaces/${encodeURIComponent(workspace)}/git`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ action, ...payload })
			});
			const data = await res.json();
			if (!res.ok || !data.success) {
				toast.error(`Git ${action} failed`, data.error || 'Unknown error');
			} else {
				toast.success(`Git ${action} completed`, data.output?.slice(0, 140));
				if (action === 'commit') {
					commitMsg = '';
					showCommitBox = false;
				}
				if (action === 'discard') confirmDiscard = false;
				await loadGitInfo();
				onUpdated?.();
			}
		} catch (err: any) {
			toast.error(`Git ${action} error`, err.message);
		} finally {
			busyAction = null;
		}
	}
</script>

{#if workspace && workspace !== 'all' && workspace !== 'auto-temp' && gitInfo}
	<div class="rounded-xl border border-slate-200/90 bg-slate-50/70 px-3.5 py-2.5 space-y-2.5">
		<div class="flex items-center justify-between gap-2 flex-wrap text-xs">
			<div class="flex items-center gap-2">
				<GitBranch class="size-3.5 text-emerald-600 shrink-0" />
				<select
					value={gitInfo.current}
					disabled={busyAction !== null}
					onchange={(e) => {
						const next = (e.currentTarget as HTMLSelectElement).value;
						if (next && next !== gitInfo?.current) runGitAction('switch', { branch: next });
					}}
					class="bg-white border border-slate-200 rounded-lg px-2.5 py-1 text-[11px] font-mono text-slate-800 focus:outline-none focus:border-slate-400 cursor-pointer"
				>
					{#each gitInfo.branches as br (br)}
						<option value={br}>{br}</option>
					{/each}
				</select>
				{#if gitInfo.ahead > 0 || gitInfo.behind > 0}
					<span class="font-mono text-[10px] text-slate-500">
						{#if gitInfo.ahead > 0}<span class="text-emerald-600">↑{gitInfo.ahead}</span>{/if}
						{#if gitInfo.behind > 0}<span class="text-amber-600 ml-1">↓{gitInfo.behind}</span>{/if}
					</span>
				{/if}
			</div>

			<div class="flex items-center gap-1.5 flex-wrap">
				<button
					type="button"
					disabled={busyAction !== null}
					onclick={() => (showCommitBox = !showCommitBox)}
					class="tactile-btn inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 cursor-pointer disabled:opacity-50 text-[11px] font-medium"
				>
					<GitCommitHorizontal class="size-3.5 text-emerald-600" />
					<span>Commit</span>
				</button>

				{#if gitInfo.hasRemote}
					<button
						type="button"
						disabled={busyAction !== null}
						onclick={() => runGitAction('pull')}
						class="tactile-btn inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 cursor-pointer disabled:opacity-50 text-[11px] font-medium"
					>
						<Download class="size-3.5 text-sky-600" />
						<span>{busyAction === 'pull' ? 'Pulling...' : 'Pull'}</span>
					</button>

					<button
						type="button"
						disabled={busyAction !== null}
						onclick={() => runGitAction('push')}
						class="tactile-btn inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 cursor-pointer disabled:opacity-50 text-[11px] font-medium"
					>
						<Upload class="size-3.5 text-indigo-600" />
						<span>{busyAction === 'push' ? 'Pushing...' : 'Push'}</span>
					</button>
				{/if}

				{#if !confirmDiscard}
					<button
						type="button"
						disabled={busyAction !== null}
						onclick={() => (confirmDiscard = true)}
						class="tactile-btn inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 cursor-pointer disabled:opacity-50 text-[11px] font-medium"
					>
						<RotateCcw class="size-3" />
						<span>Discard</span>
					</button>
				{:else}
					<button
						type="button"
						disabled={busyAction !== null}
						onclick={() => runGitAction('discard')}
						class="tactile-btn inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-medium cursor-pointer text-[11px]"
					>
						<Check class="size-3" />
						<span>Confirm?</span>
					</button>
					<button
						type="button"
						onclick={() => (confirmDiscard = false)}
						class="px-1.5 py-1 text-slate-500 hover:text-slate-800 cursor-pointer text-[11px]"
					>
						Cancel
					</button>
				{/if}

				<button
					type="button"
					onclick={loadGitInfo}
					class="tactile-btn p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-white cursor-pointer"
					title="Refresh Git status"
				>
					<RefreshCw class="size-3.5 {busyAction ? 'animate-spin' : ''}" />
				</button>
			</div>
		</div>

		{#if showCommitBox}
			<form
				transition:slide={{ duration: 160 }}
				onsubmit={(e) => {
					e.preventDefault();
					if (commitMsg.trim()) runGitAction('commit', { message: commitMsg.trim() });
				}}
				class="flex items-center gap-2 pt-2 border-t border-slate-200/80"
			>
				<input
					type="text"
					bind:value={commitMsg}
					placeholder="Commit message (e.g. feat: apply agent patch)"
					class="flex-1 bg-white border border-slate-200 focus:border-slate-400 rounded-lg px-3 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none"
				/>
				<button
					type="submit"
					disabled={!commitMsg.trim() || busyAction !== null}
					class="tactile-btn px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white text-xs font-medium cursor-pointer"
				>
					{busyAction === 'commit' ? 'Committing...' : 'Commit All'}
				</button>
			</form>
		{/if}
	</div>
{/if}
