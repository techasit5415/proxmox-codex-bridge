<script lang="ts">
	import { fade, scale } from 'svelte/transition';
	import { cubicOut } from 'svelte/easing';
	import { Layers, RefreshCw, X, Eye, Trash2, Clock, CheckCircle2, Square } from 'lucide-svelte';
	import type { TaskJobData } from '../types';

	interface Props {
		isOpen: boolean;
		activeJobs: TaskJobData[];
		redisStatus?: string;
		onClose: () => void;
		onRefresh: () => void;
		onWatchJob?: (job: TaskJobData) => void;
		onCancelJob?: (taskId: string) => Promise<void>;
	}

	let {
		isOpen,
		activeJobs = [],
		redisStatus = 'online',
		onClose,
		onRefresh,
		onWatchJob,
		onCancelJob
	}: Props = $props();

	let runningJobs = $derived(activeJobs.filter((j) => j.status === 'running'));
	let queuedJobs = $derived(activeJobs.filter((j) => j.status === 'queued'));

	function getProviderBadge(provider: string) {
		const p = (provider || '').toLowerCase();
		if (p === 'consensus' || p.includes('consensus')) return { label: 'Consensus', class: 'bg-amber-50 text-amber-700 border border-amber-200' };
		if (p === 'both' || p.includes('dual')) return { label: 'Dual', class: 'bg-indigo-50 text-indigo-700 border border-indigo-200' };
		if (p.includes('deepseek') || p.startsWith('kmitl:')) return { label: provider.replace(/^kmitl:/i, ''), class: 'bg-violet-50 text-violet-700 border border-violet-200' };
		return { label: 'Codex', class: 'bg-emerald-50 text-emerald-700 border border-emerald-200' };
	}

	function formatElapsed(startTs?: number): string {
		if (!startTs) return 'just started';
		const sec = Math.max(1, Math.floor((Date.now() - startTs) / 1000));
		if (sec < 60) return `${sec}s`;
		return `${Math.floor(sec / 60)}m ${sec % 60}s`;
	}

	function formatWorkspace(ws?: string): string {
		if (!ws || ws === 'auto-temp' || ws === 'temp' || ws === 'all') return 'Auto Temp';
		if (ws.startsWith('temp-')) return ws.replace(/^temp-/, '').replace(/-[a-z0-9]{4}$/i, '');
		return ws;
	}
</script>

{#if isOpen}
	<div
		transition:fade={{ duration: 150 }}
		class="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 backdrop-blur-xs p-4"
	>
		<div
			transition:scale={{ start: 0.96, duration: 200, easing: cubicOut }}
			class="w-full max-w-2xl rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden flex flex-col max-h-[85vh]"
		>
			<div class="px-5 py-4 border-b border-slate-100 bg-slate-50/70 flex items-center justify-between">
				<div class="flex items-center gap-2.5">
					<div class="size-8 rounded-xl bg-white border border-slate-200 flex items-center justify-center shadow-2xs">
						<Layers class="size-4 text-slate-700" strokeWidth={1.75} />
					</div>
					<div>
						<h3 class="text-sm font-semibold text-slate-900 flex items-center gap-2">
							<span>Job Queue</span>
							<span class="text-[10px] px-2 py-0.5 rounded-full font-mono {redisStatus === 'online' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-rose-50 text-rose-700 border border-rose-200'}">
								Redis: {redisStatus}
							</span>
						</h3>
						<p class="text-[11px] text-slate-500">Active worker tasks & queue status</p>
					</div>
				</div>

				<div class="flex items-center gap-1.5">
					<button onclick={onRefresh} class="tactile-btn p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer" title="Refresh">
						<RefreshCw class="size-3.5" />
					</button>
					<button onclick={onClose} class="tactile-btn p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer" title="Close">
						<X class="size-4" />
					</button>
				</div>
			</div>

			<div class="px-5 py-2.5 bg-slate-50/40 border-b border-slate-100 flex items-center justify-between text-xs font-mono">
				<div class="flex items-center gap-4">
					<span class="flex items-center gap-1.5">
						<span class="size-2 rounded-full {runningJobs.length > 0 ? 'bg-emerald-500' : 'bg-slate-300'}"></span>
						<span class="text-slate-500">Processing:</span>
						<strong class="text-emerald-700">{runningJobs.length}</strong>
					</span>
					<span class="text-slate-300">|</span>
					<span class="flex items-center gap-1.5">
						<Clock class="size-3.5 text-slate-400" />
						<span class="text-slate-500">Queued:</span>
						<strong class="text-slate-800">{queuedJobs.length}</strong>
					</span>
				</div>
				<span class="text-[10px] text-slate-400 font-sans">Auto-refreshed</span>
			</div>

			<div class="p-5 overflow-y-auto flex-1 flex flex-col gap-5 bg-white">
				{#if runningJobs.length === 0 && queuedJobs.length === 0}
					<div class="py-12 text-center flex flex-col items-center justify-center gap-2.5">
						<div class="size-10 rounded-full bg-slate-100 flex items-center justify-center">
							<CheckCircle2 class="size-5 text-emerald-600" strokeWidth={1.75} />
						</div>
						<div class="text-xs font-semibold text-slate-800">ไม่มีงานค้างในคิว</div>
						<p class="text-[11px] text-slate-400">Bridge worker พร้อมรับคำสั่งใหม่แล้วครับ</p>
					</div>
				{:else}
					{#if runningJobs.length > 0}
						<div class="flex flex-col gap-2">
							<div class="text-xs font-semibold text-slate-700">Running ({runningJobs.length})</div>
							{#each runningJobs as job (job.id)}
								{@const badge = getProviderBadge(job.provider)}
								<div class="p-3.5 rounded-xl border border-emerald-200/80 bg-emerald-50/30 flex flex-col gap-2">
									<div class="flex items-center justify-between gap-2 flex-wrap text-xs font-mono">
										<div class="flex items-center gap-2 flex-wrap">
											<span class="px-2 py-0.5 rounded-md font-medium text-[11px] {badge.class}">{badge.label}</span>
											<span class="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-600 text-[11px]">{formatWorkspace(job.workspace)}</span>
										</div>
										<span class="text-[11px] text-slate-500 font-sans">Elapsed: {formatElapsed(job.startedAt || job.createdAt)}</span>
									</div>

									<div class="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs text-slate-700 font-mono flex items-center justify-between gap-2">
										<div class="flex items-center gap-2 truncate">
											<RefreshCw class="size-3 animate-spin text-emerald-600 shrink-0" />
											<span class="truncate">{job.stage || 'Executing task...'}</span>
										</div>
										<div class="flex items-center gap-1.5 shrink-0">
											{#if onWatchJob}
												<button
													onclick={() => { onWatchJob(job); onClose(); }}
													class="tactile-btn px-2 py-0.5 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-sans font-medium flex items-center gap-1 cursor-pointer"
												>
													<Eye class="size-3" />
													<span>Watch</span>
												</button>
											{/if}
											{#if onCancelJob}
												<button
													onclick={() => onCancelJob(job.id)}
													class="tactile-btn px-2 py-0.5 rounded-md bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-[11px] font-sans font-medium flex items-center gap-1 cursor-pointer"
												>
													<Square class="size-2.5 fill-current" />
													<span>Stop</span>
												</button>
											{/if}
										</div>
									</div>

									<div class="text-xs text-slate-700 bg-white p-2.5 rounded-lg border border-slate-200/80 whitespace-pre-wrap max-h-24 overflow-y-auto">
										{job.prompt}
									</div>
								</div>
							{/each}
						</div>
					{/if}

					{#if queuedJobs.length > 0}
						<div class="flex flex-col gap-2">
							<div class="text-xs font-semibold text-slate-700">Queued ({queuedJobs.length})</div>
							{#each queuedJobs as job, idx (job.id)}
								{@const badge = getProviderBadge(job.provider)}
								<div class="p-3.5 rounded-xl border border-slate-200 bg-slate-50/60 flex flex-col gap-2">
									<div class="flex items-center justify-between gap-2 flex-wrap text-xs font-mono">
										<div class="flex items-center gap-2 flex-wrap">
											<span class="px-2 py-0.5 rounded-md bg-white text-slate-700 border border-slate-200 text-[11px] font-semibold">#{idx + 1}</span>
											<span class="px-2 py-0.5 rounded-md font-medium text-[11px] {badge.class}">{badge.label}</span>
											<span class="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-600 text-[11px]">{formatWorkspace(job.workspace)}</span>
										</div>
										<div class="flex items-center gap-2">
											<span class="text-[11px] text-slate-400 font-sans">Waiting: {formatElapsed(job.createdAt)}</span>
											{#if onCancelJob}
												<button
													onclick={() => onCancelJob(job.id)}
													class="tactile-btn px-2 py-0.5 rounded-md bg-white hover:bg-rose-50 text-slate-500 hover:text-rose-700 border border-slate-200 hover:border-rose-200 text-[11px] font-sans flex items-center gap-1 cursor-pointer"
												>
													<Trash2 class="size-3" />
													<span>Cancel</span>
												</button>
											{/if}
										</div>
									</div>
									<div class="text-xs text-slate-700 bg-white p-2.5 rounded-lg border border-slate-200/80 whitespace-pre-wrap max-h-24 overflow-y-auto">
										{job.prompt}
									</div>
								</div>
							{/each}
						</div>
					{/if}
				{/if}
			</div>

			<div class="px-5 py-3 border-t border-slate-100 bg-slate-50/70 flex items-center justify-end">
				<button
					onclick={onClose}
					class="tactile-btn px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium cursor-pointer"
				>
					Close
				</button>
			</div>
		</div>
	</div>
{/if}
