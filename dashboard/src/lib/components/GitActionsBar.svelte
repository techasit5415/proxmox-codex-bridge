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
				if (action === 'discard') {
					confirmDiscard = false;
				}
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
	<div class="rounded-lg border border-zinc-800/90 bg-zinc-900/50 px-3 py-2 space-y-2">
		<div class="flex items-center justify-between gap-2 flex-wrap text-[11px]">
			<!-- Branch Selector -->
			<div class="flex items-center gap-2">
				<GitBranch class="size-3.5 text-emerald-400 shrink-0" />
				<select
					value={gitInfo.current}
					disabled={busyAction !== null}
					onchange={(e) => {
						const next = (e.currentTarget as HTMLSelectElement).value;
						if (next && next !== gitInfo?.current) runGitAction('switch', { branch: next });
					}}
					class="bg-zinc-950 border border-zinc-800 rounded-md px-2 py-1 text-[11px] font-mono text-zinc-200 focus:outline-none focus:border-emerald-500/50 cursor-pointer"
				>
					{#each gitInfo.branches as br (br)}
						<option value={br}>{br}</option>
					{/each}
				</select>
				{#if gitInfo.ahead > 0 || gitInfo.behind > 0}
					<span class="font-mono text-[10px] text-zinc-400">
						{#if gitInfo.ahead > 0}<span class="text-emerald-400">↑{gitInfo.ahead}</span>{/if}
						{#if gitInfo.behind > 0}<span class="text-amber-400 ml-1">↓{gitInfo.behind}</span>{/if}
					</span>
				{/if}
			</div>

			<!-- Action Buttons -->
			<div class="flex items-center gap-1.5 flex-wrap">
				<button
					type="button"
					disabled={busyAction !== null}
					onclick={() => (showCommitBox = !showCommitBox)}
					class="tactile-btn inline-flex items-center gap-1 px-2 py-1 rounded-md border border-zinc-700/80 bg-zinc-900 hover:bg-zinc-800 text-zinc-200 cursor-pointer disabled:opacity-50"
				>
					<GitCommitHorizontal class="size-3 text-emerald-400" />
					<span>Commit</span>
				</button>

				{#if gitInfo.hasRemote}
					<button
						type="button"
						disabled={busyAction !== null}
						onclick={() => runGitAction('pull')}
						class="tactile-btn inline-flex items-center gap-1 px-2 py-1 rounded-md border border-zinc-700/80 bg-zinc-900 hover:bg-zinc-800 text-zinc-200 cursor-pointer disabled:opacity-50"
					>
						<Download class="size-3 text-sky-400" />
						<span>{busyAction === 'pull' ? 'Pulling...' : 'Pull'}</span>
					</button>

					<button
						type="button"
						disabled={busyAction !== null}
						onclick={() => runGitAction('push')}
						class="tactile-btn inline-flex items-center gap-1 px-2 py-1 rounded-md border border-zinc-700/80 bg-zinc-900 hover:bg-zinc-800 text-zinc-200 cursor-pointer disabled:opacity-50"
					>
						<Upload class="size-3 text-violet-400" />
						<span>{busyAction === 'push' ? 'Pushing...' : 'Push'}</span>
					</button>
				{/if}

				{#if !confirmDiscard}
					<button
						type="button"
						disabled={busyAction !== null}
						onclick={() => (confirmDiscard = true)}
						class="tactile-btn inline-flex items-center gap-1 px-2 py-1 rounded-md border border-rose-500/25 bg-rose-950/20 hover:bg-rose-950/40 text-rose-300 cursor-pointer disabled:opacity-50"
						title="ล้างการแก้ไขทั้งหมดใน workspace กลับไปที่ HEAD"
					>
						<RotateCcw class="size-3" />
						<span>Discard</span>
					</button>
				{:else}
					<button
						type="button"
						disabled={busyAction !== null}
						onclick={() => runGitAction('discard')}
						class="tactile-btn inline-flex items-center gap-1 px-2 py-1 rounded-md border border-rose-500 bg-rose-600 hover:bg-rose-500 text-white font-medium cursor-pointer"
					>
						<Check class="size-3" />
						<span>Confirm Discard?</span>
					</button>
					<button
						type="button"
						onclick={() => (confirmDiscard = false)}
						class="px-1.5 py-1 text-zinc-400 hover:text-zinc-200 cursor-pointer"
					>
						Cancel
					</button>
				{/if}

				<button
					type="button"
					onclick={loadGitInfo}
					class="tactile-btn p-1 rounded-md text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800 cursor-pointer"
					title="Refresh Git status"
				>
					<RefreshCw class="size-3 {busyAction ? 'animate-spin' : ''}" />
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
				class="flex items-center gap-2 pt-1.5 border-t border-zinc-800/80"
			>
				<input
					type="text"
					bind:value={commitMsg}
					placeholder="Commit message (e.g. feat: apply agent patch)"
					class="flex-1 bg-zinc-950 border border-zinc-800 focus:border-emerald-500/50 rounded-md px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none"
				/>
				<button
					type="submit"
					disabled={!commitMsg.trim() || busyAction !== null}
					class="tactile-btn px-3 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-medium cursor-pointer"
				>
					{busyAction === 'commit' ? 'Committing...' : 'Commit All'}
				</button>
			</form>
		{/if}
	</div>
{/if}
