<script lang="ts">
	import { fade, scale } from 'svelte/transition';
	import { cubicOut } from 'svelte/easing';
	import { X, BarChart3, Clock, Cpu, Database, CheckCircle2, Bell, Send, RefreshCw } from 'lucide-svelte';
	import type { UsageAnalytics } from '../types';
	import { fmtTokens } from '../types';
	import { toast } from '../toast.svelte';

	interface Props {
		show: boolean;
		onClose: () => void;
	}

	let { show, onClose }: Props = $props();

	let analytics = $state<UsageAnalytics | null>(null);
	let discordConfigured = $state(false);
	let loading = $state(false);
	let testingDiscord = $state(false);
	let days = $state(14);

	async function loadAnalytics() {
		loading = true;
		try {
			const res = await fetch(`/api/analytics?days=${days}`);
			if (res.ok) {
				const d = await res.json();
				analytics = d.analytics;
				discordConfigured = Boolean(d.notifications?.discordConfigured);
			}
		} catch (e: any) {
			toast.error('Failed to load analytics', e.message);
		} finally {
			loading = false;
		}
	}

	async function sendTestDiscord() {
		testingDiscord = true;
		try {
			const res = await fetch('/api/notifications/test', { method: 'POST' });
			const d = await res.json();
			if (res.ok && d.success) {
				toast.success('Discord Ping Sent', 'เช็กห้อง Discord ได้เลยครับ');
			} else {
				toast.error('Discord Ping Failed', d.error || 'Check DISCORD_WEBHOOK_URL in .env');
			}
		} catch (e: any) {
			toast.error('Discord Ping Error', e.message);
		} finally {
			testingDiscord = false;
		}
	}

	$effect(() => {
		if (show) {
			loadAnalytics();
		}
	});

	function formatMs(ms: number): string {
		if (!ms || ms <= 0) return '—';
		if (ms < 1000) return `${ms}ms`;
		const sec = Math.round(ms / 1000);
		if (sec < 60) return `${sec}s`;
		return `${Math.floor(sec / 60)}m ${sec % 60}s`;
	}

	let maxDayCount = $derived.by(() => {
		if (!analytics?.byDay?.length) return 1;
		return Math.max(1, ...analytics.byDay.map((d) => d.count));
	});

	let maxProvCount = $derived.by(() => {
		if (!analytics?.byProvider?.length) return 1;
		return Math.max(1, ...analytics.byProvider.map((p) => p.count));
	});

	let successRate = $derived.by(() => {
		if (!analytics || analytics.totalTasks === 0) return 100;
		return Math.round((analytics.completedTasks / analytics.totalTasks) * 100);
	});
</script>

{#if show}
	<div
		transition:fade={{ duration: 160 }}
		class="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
		role="dialog"
		aria-modal="true"
		onclick={(e) => {
			if (e.target === e.currentTarget) onClose();
		}}
		onkeydown={(e) => {
			if (e.key === 'Escape') onClose();
		}}
		tabindex="-1"
	>
		<div
			transition:scale={{ start: 0.96, duration: 220, easing: cubicOut }}
			class="w-full max-w-2xl rounded-2xl border border-zinc-800 bg-zinc-950 shadow-2xl overflow-hidden flex flex-col max-h-[88vh]"
		>
			<!-- Header -->
			<div class="px-5 py-3.5 border-b border-zinc-800/80 flex items-center justify-between bg-zinc-900/50">
				<div class="flex items-center gap-2.5">
					<BarChart3 class="size-4 text-emerald-400" />
					<h2 class="text-sm font-semibold text-zinc-100">Usage & Latency Analytics</h2>
					{#if analytics}
						<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono bg-zinc-900 border border-zinc-800 text-zinc-400">
							<Database class="size-2.5 text-emerald-400" />
							{analytics.storageEngine === 'sqlite' ? 'SQLite FTS5' : 'JSON Store'}
						</span>
					{/if}
				</div>
				<div class="flex items-center gap-2">
					<select
						bind:value={days}
						onchange={loadAnalytics}
						class="bg-zinc-900 border border-zinc-800 rounded-md px-2 py-1 text-[11px] font-mono text-zinc-300 cursor-pointer"
					>
						<option value={7}>Last 7d</option>
						<option value={14}>Last 14d</option>
						<option value={30}>Last 30d</option>
					</select>
					<button
						type="button"
						onclick={loadAnalytics}
						class="tactile-btn p-1.5 rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 cursor-pointer"
						title="Refresh"
					>
						<RefreshCw class="size-3.5 {loading ? 'animate-spin' : ''}" />
					</button>
					<button
						type="button"
						onclick={onClose}
						class="tactile-btn p-1.5 rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 cursor-pointer"
					>
						<X class="size-4" />
					</button>
				</div>
			</div>

			<!-- Body -->
			<div class="p-5 overflow-y-auto space-y-5">
				{#if loading && !analytics}
					<div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
						{#each [1, 2, 3, 4] as _}
							<div class="h-20 rounded-xl animate-shimmer"></div>
						{/each}
					</div>
				{:else if analytics}
					<!-- KPI Cards -->
					<div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
						<div class="rounded-xl border border-zinc-800/90 bg-zinc-900/40 p-3.5 animate-float-in">
							<div class="text-[11px] text-zinc-400">Total Tasks</div>
							<div class="text-xl font-semibold font-mono tabular-nums text-zinc-100 mt-1">{analytics.totalTasks}</div>
							<div class="text-[10px] text-emerald-400 mt-0.5 flex items-center gap-1">
								<CheckCircle2 class="size-3" />
								{successRate}% success
							</div>
						</div>

						<div class="rounded-xl border border-zinc-800/90 bg-zinc-900/40 p-3.5 animate-float-in">
							<div class="text-[11px] text-zinc-400">Net Tokens</div>
							<div class="text-xl font-semibold font-mono tabular-nums text-zinc-100 mt-1">{fmtTokens(analytics.netTokens)}</div>
							<div class="text-[10px] text-zinc-500 mt-0.5 font-mono">{fmtTokens(analytics.totalTokens)} gross</div>
						</div>

						<div class="rounded-xl border border-zinc-800/90 bg-zinc-900/40 p-3.5 animate-float-in">
							<div class="text-[11px] text-zinc-400">Avg Latency</div>
							<div class="text-xl font-semibold font-mono tabular-nums text-zinc-100 mt-1">{formatMs(analytics.avgDurationMs)}</div>
							<div class="text-[10px] text-zinc-500 mt-0.5 flex items-center gap-1">
								<Clock class="size-3" />
								per task
							</div>
						</div>

						<div class="rounded-xl border border-zinc-800/90 bg-zinc-900/40 p-3.5 animate-float-in">
							<div class="text-[11px] text-zinc-400">Failed / Cancelled</div>
							<div class="text-xl font-semibold font-mono tabular-nums text-zinc-100 mt-1">
								<span class="text-rose-400">{analytics.failedTasks}</span>
								<span class="text-zinc-600 text-sm mx-0.5">/</span>
								<span class="text-amber-400">{analytics.cancelledTasks}</span>
							</div>
							<div class="text-[10px] text-zinc-500 mt-0.5">tracked in DB</div>
						</div>
					</div>

					<!-- Daily Activity Spark Bars -->
					<div class="rounded-xl border border-zinc-800/90 bg-zinc-900/30 p-4">
						<div class="flex items-center justify-between mb-3">
							<span class="text-xs font-medium text-zinc-200">Daily Task Volume ({days}d)</span>
							<span class="text-[11px] font-mono text-zinc-500">{analytics.byDay.length} active days</span>
						</div>
						{#if analytics.byDay.length === 0}
							<div class="text-xs text-zinc-500 py-6 text-center">No task activity recorded in this window yet.</div>
						{:else}
							<div class="flex items-end gap-1.5 h-28 pt-2">
								{#each analytics.byDay as d (d.day)}
									{@const pct = Math.max(10, Math.round((d.count / maxDayCount) * 100))}
									<div class="flex-1 flex flex-col items-center gap-1 group min-w-[14px]">
										<div class="w-full flex items-end justify-center h-20">
											<div
												style="height: {pct}%"
												class="w-full max-w-[26px] rounded-t-md bg-emerald-500/70 group-hover:bg-emerald-400 transition-all duration-300"
												title="{d.day}: {d.count} task(s), {fmtTokens(d.tokens)} tokens"
											></div>
										</div>
										<span class="text-[9px] font-mono text-zinc-500 truncate w-full text-center">{d.day.slice(5)}</span>
									</div>
								{/each}
							</div>
						{/if}
					</div>

					<!-- Provider Breakdown -->
					<div class="rounded-xl border border-zinc-800/90 bg-zinc-900/30 p-4 space-y-2.5">
						<div class="flex items-center gap-1.5 text-xs font-medium text-zinc-200">
							<Cpu class="size-3.5 text-zinc-400" />
							<span>Breakdown by Provider</span>
						</div>
						{#if analytics.byProvider.length === 0}
							<div class="text-xs text-zinc-500">No provider metrics yet.</div>
						{:else}
							<div class="space-y-2.5">
								{#each analytics.byProvider as p (p.provider)}
									{@const widthPct = Math.max(6, Math.round((p.count / maxProvCount) * 100))}
									<div class="space-y-1">
										<div class="flex items-center justify-between text-[11px]">
											<span class="text-zinc-200 font-medium truncate pr-2">{p.provider}</span>
											<span class="font-mono text-zinc-400 shrink-0">
												{p.count} tasks · {fmtTokens(p.totalTokens)} tok · {formatMs(p.avgDurationMs)}
											</span>
										</div>
										<div class="h-1.5 rounded-full bg-zinc-800 overflow-hidden">
											<div
												style="width: {widthPct}%"
												class="h-full rounded-full bg-gradient-to-r from-emerald-500 to-sky-500 animate-bar-grow"
											></div>
										</div>
									</div>
								{/each}
							</div>
						{/if}
					</div>

					<!-- Discord Webhook Notification Card -->
					<div class="rounded-xl border border-zinc-800/90 bg-zinc-900/40 p-4 flex items-center justify-between gap-3 flex-wrap">
						<div class="flex items-center gap-3">
							<div class="size-9 rounded-lg border border-zinc-800 bg-zinc-950 flex items-center justify-center">
								<Bell class="size-4 {discordConfigured ? 'text-emerald-400' : 'text-zinc-500'}" />
							</div>
							<div>
								<div class="text-xs font-medium text-zinc-100 flex items-center gap-2">
									<span>Discord Webhook Alerts</span>
									<span class="px-1.5 py-0.5 rounded text-[10px] font-mono {discordConfigured ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30' : 'bg-zinc-800 text-zinc-400'}">
										{discordConfigured ? 'Connected (.env)' : 'Not configured'}
									</span>
								</div>
								<div class="text-[11px] text-zinc-400 mt-0.5">
									แจ้งเตือนอัตโนมัติเมื่อ task เสร็จสิ้น, ล้มเหลว หรือถูกยกเลิก (อ่านจาก <code class="text-zinc-300">DISCORD_WEBHOOK_URL</code>)
								</div>
							</div>
						</div>

						<button
							type="button"
							disabled={!discordConfigured || testingDiscord}
							onclick={sendTestDiscord}
							class="tactile-btn inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white cursor-pointer"
						>
							<Send class="size-3.5" />
							<span>{testingDiscord ? 'Sending...' : 'Test Ping'}</span>
						</button>
					</div>
				{/if}
			</div>
		</div>
	</div>
{/if}
