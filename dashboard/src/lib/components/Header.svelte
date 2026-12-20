<script lang="ts">
	import { ExternalLink, Settings, Layers, BarChart3, Monitor, Activity, Clock, Laptop, Gauge } from 'lucide-svelte';
	import type { SystemStatus, TokenStats } from '../types';
	import { fmtTokens } from '../types';
	import BridgeLogo from './BridgeLogo.svelte';

	interface Props {
		activeWs: string;
		status: SystemStatus | null;
		tokenStats: TokenStats | null;
		onOpenSettings?: () => void;
		onOpenQueue?: () => void;
		onOpenMetrics?: () => void;
		onOpenAnalytics?: () => void;
		onOpenSchedules?: () => void;
		onOpenRemotePc?: () => void;
		onOpenQuota?: () => void;
		pendingPcApprovals?: number;
		codexRemainingPct?: number | null;
	}

	let {
		activeWs,
		status,
		tokenStats,
		onOpenSettings,
		onOpenQueue,
		onOpenMetrics,
		onOpenAnalytics,
		onOpenSchedules,
		onOpenRemotePc,
		onOpenQuota,
		pendingPcApprovals = 0,
		codexRemainingPct = null
	}: Props = $props();

	let isRedisOnline = $derived(status?.redisStatus === 'online');
	let queueWait = $derived(status?.queueLength ?? 0);
	let queueRun = $derived(status?.processingCount ?? 0);
	let isBusy = $derived(isRedisOnline && (queueWait > 0 || queueRun > 0));

	let diskPctNum = $derived.by(() => {
		const raw = status?.diskPercent || '';
		const n = parseInt(raw.replace('%', ''), 10);
		return Number.isFinite(n) ? n : 0;
	});

	let netTok = $derived(
		tokenStats ? (tokenStats.netTokens ?? Math.max(0, (tokenStats.totalTokens || 0) - (tokenStats.cachedTokens || 0))) : 0
	);
</script>

<header class="sticky top-0 z-30 border-b border-slate-200/80 bg-white/85 backdrop-blur-md">
	<div class="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3 text-xs">
		<!-- Brand & Active Workspace -->
		<div class="flex items-center gap-2.5 min-w-0">
			<div class="size-7 rounded-lg bg-slate-900 text-white flex items-center justify-center shadow-xs shrink-0">
				<BridgeLogo class="size-4.5" />
			</div>
			<span class="font-semibold text-[15px] tracking-tight text-slate-900 whitespace-nowrap">codex-bridge</span>
			<span class="text-slate-300">/</span>
			<span class="font-mono text-slate-600 text-xs px-2.5 py-0.5 rounded-full bg-slate-100 border border-slate-200/80 truncate max-w-[160px]">
				{activeWs}
			</span>
		</div>

		<!-- Right Telemetry & Clean Action Bar -->
		<div class="flex items-center gap-2 text-xs shrink-0">
			<!-- Live Queue Pill -->
			<button
				type="button"
				onclick={onOpenQueue}
				class="tactile-btn flex items-center gap-1.5 px-2.5 py-1.5 rounded-full border font-mono cursor-pointer whitespace-nowrap {isRedisOnline ? (isBusy ? 'bg-amber-50 hover:bg-amber-100/80 border-amber-200 text-amber-800' : 'bg-white hover:bg-slate-50 border-slate-200 text-slate-600') : 'bg-rose-50 border-rose-200 text-rose-700'}"
				title={isRedisOnline ? `Redis Queue: ${queueWait} waiting, ${queueRun} running` : 'Redis Queue Offline'}
			>
				{#if queueRun > 0}
					<span class="relative flex size-2">
						<span class="animate-radar absolute inline-flex h-full w-full rounded-full bg-emerald-500 opacity-75"></span>
						<span class="relative inline-flex rounded-full size-2 bg-emerald-500"></span>
					</span>
				{:else}
					<Layers class="size-3 text-slate-400" strokeWidth={1.75} />
				{/if}
				{#if isRedisOnline}
					<strong class="tabular-nums {queueWait > 0 ? 'text-amber-700' : 'text-slate-700'}">{queueWait}</strong>
					<span class="text-slate-300">/</span>
					<strong class="tabular-nums {queueRun > 0 ? 'text-emerald-600' : 'text-slate-400'}">{queueRun}</strong>
				{:else}
					<strong class="text-rose-600">Offline</strong>
				{/if}
			</button>

			<!-- Cloud Quota Pill (OpenAI / Claude / Gemini) -->
			{#if onOpenQuota}
				<button
					type="button"
					onclick={onOpenQuota}
					class="tactile-btn flex items-center gap-1.5 px-2.5 py-1.5 rounded-full border font-mono cursor-pointer whitespace-nowrap {codexRemainingPct === null ? 'bg-white hover:bg-slate-50 border-slate-200 text-slate-600' : codexRemainingPct >= 50 ? 'bg-emerald-50/70 hover:bg-emerald-50 border-emerald-200 text-emerald-800' : codexRemainingPct >= 20 ? 'bg-amber-50 hover:bg-amber-100/70 border-amber-200 text-amber-800' : 'bg-rose-50 hover:bg-rose-100/70 border-rose-200 text-rose-700'}"
					title="ดู % Token ที่เหลือ (OpenAI / Codex, Claude, Gemini)"
				>
					<Gauge class="size-3.5 shrink-0" strokeWidth={1.75} />
					<span>{codexRemainingPct !== null ? `Quota ${codexRemainingPct}%` : 'Quota'}</span>
				</button>
			{/if}

			<!-- Compact System Health Pill -->
			<div
				class="hidden lg:flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-slate-50 border border-slate-200/80 text-slate-600 font-mono cursor-default whitespace-nowrap"
				title={`Engines: ${status?.codexAuth || 'ChatGPT Plus'} + KMITL GPU\nDisk Free: ${status?.diskFree || 'N/A'} (${status?.diskPercent || 'N/A'})\nRAM: ${status?.memoryUsage || 'N/A'}\nNet Tokens: ${fmtTokens(netTok)}`}
			>
				<span class="size-2 rounded-full {diskPctNum >= 90 ? 'bg-rose-500' : 'bg-emerald-500'}"></span>
				<span>{status?.memoryUsage ? `RAM ${status.memoryUsage}` : 'System OK'}</span>
			</div>

			<!-- Grouped Navigation & Tools -->
			<div class="flex items-center rounded-xl bg-white border border-slate-200/90 shadow-2xs divide-x divide-slate-100 overflow-hidden">
				<a
					href="/browser-lab"
					title="Browser Lab"
					class="tactile-btn flex items-center gap-1.5 px-2.5 py-1.5 hover:bg-slate-50 text-slate-600 hover:text-slate-900 whitespace-nowrap"
				>
					<Monitor class="size-3.5 text-indigo-500" strokeWidth={1.75} />
					<span class="hidden md:inline font-medium">Lab</span>
				</a>

				{#if onOpenMetrics}
					<button
						type="button"
						onclick={onOpenMetrics}
						class="tactile-btn flex items-center gap-1.5 px-2.5 py-1.5 hover:bg-slate-50 text-slate-600 hover:text-slate-900 cursor-pointer whitespace-nowrap"
						title="Metrics & Workspace Git Ops"
					>
						<BarChart3 class="size-3.5 text-indigo-500" strokeWidth={1.75} />
						<span class="hidden sm:inline font-medium">Metrics</span>
					</button>
				{/if}

				{#if onOpenAnalytics}
					<button
						type="button"
						onclick={onOpenAnalytics}
						class="tactile-btn flex items-center gap-1.5 px-2.5 py-1.5 hover:bg-slate-50 text-slate-600 hover:text-slate-900 cursor-pointer whitespace-nowrap"
						title="SQLite Analytics & Discord Alerts"
					>
						<Activity class="size-3.5 text-emerald-600" strokeWidth={1.75} />
						<span class="hidden sm:inline font-medium">Stats</span>
					</button>
				{/if}

				{#if onOpenSchedules}
					<button
						type="button"
						onclick={onOpenSchedules}
						class="tactile-btn flex items-center gap-1.5 px-2.5 py-1.5 hover:bg-slate-50 text-slate-600 hover:text-slate-900 cursor-pointer whitespace-nowrap"
						title="Scheduled Cron Agent Jobs (→ Discord)"
					>
						<Clock class="size-3.5 text-amber-600" strokeWidth={1.75} />
						<span class="hidden lg:inline font-medium">Cron</span>
					</button>
				{/if}

				{#if onOpenRemotePc}
					<button
						type="button"
						onclick={onOpenRemotePc}
						class="tactile-btn flex items-center gap-1.5 px-2.5 py-1.5 hover:bg-slate-50 text-slate-600 hover:text-slate-900 cursor-pointer whitespace-nowrap {pendingPcApprovals > 0 ? 'bg-amber-50 text-amber-800' : ''}"
						title="Remote Windows PC Control (Outbound Local Agent)"
					>
						<Laptop class="size-3.5 {pendingPcApprovals > 0 ? 'text-amber-600 animate-pulse' : 'text-indigo-600'}" strokeWidth={1.75} />
						<span class="hidden sm:inline font-medium">PC</span>
						{#if pendingPcApprovals > 0}
							<span class="px-1.5 py-0.2 rounded-full bg-amber-600 text-white text-[10px] font-mono font-bold">
								{pendingPcApprovals}
							</span>
						{/if}
					</button>
				{/if}

				{#if onOpenSettings}
					<button
						type="button"
						onclick={onOpenSettings}
						class="tactile-btn flex items-center gap-1.5 px-2.5 py-1.5 hover:bg-slate-50 text-slate-600 hover:text-slate-900 cursor-pointer whitespace-nowrap"
						title="ตั้งค่า AI Models"
					>
						<Settings class="size-3.5 text-slate-500" strokeWidth={1.75} />
						<span class="hidden sm:inline font-medium">Models</span>
					</button>
				{/if}

				<a
					href="https://github.com/techasit5415/proxmox-codex-bridge"
					target="_blank"
					rel="noreferrer"
					class="tactile-btn flex items-center px-2.5 py-1.5 hover:bg-slate-50 text-slate-400 hover:text-slate-700"
					title="GitHub Repository"
				>
					<ExternalLink class="size-3.5" strokeWidth={1.75} />
				</a>
			</div>
		</div>
	</div>
</header>
