<script lang="ts">
	import { ExternalLink, Settings, Layers, BarChart3, Monitor, Activity } from 'lucide-svelte';
	import type { SystemStatus, TokenStats } from '../types';
	import { fmtTokens } from '../types';

	interface Props {
		activeWs: string;
		status: SystemStatus | null;
		tokenStats: TokenStats | null;
		onOpenSettings?: () => void;
		onOpenQueue?: () => void;
		onOpenMetrics?: () => void;
		onOpenAnalytics?: () => void;
	}

	let {
		activeWs,
		status,
		tokenStats,
		onOpenSettings,
		onOpenQueue,
		onOpenMetrics,
		onOpenAnalytics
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

<header class="border-b border-zinc-800/80 bg-zinc-950 px-4 sm:px-6 h-14 flex items-center justify-between gap-3 text-xs">
	<div class="flex items-center gap-2.5">
		<span class="font-semibold text-sm tracking-tight text-zinc-100">codex-bridge</span>
		<span class="text-zinc-700">/</span>
		<span class="font-mono text-zinc-300 text-[11px] px-2 py-0.5 rounded-md bg-zinc-900 border border-zinc-800/80">
			{activeWs}
		</span>
	</div>

	<!-- System Badges & Grouped Right Menu -->
	<div class="flex items-center gap-2 font-mono text-[11px] text-zinc-400">
		<!-- Compact Live Queue Pill with Radar Pulse -->
		<button
			type="button"
			onclick={onOpenQueue}
			class="tactile-btn flex items-center gap-1.5 px-2.5 py-1 rounded-md border transition-colors cursor-pointer {isRedisOnline ? (isBusy ? 'bg-zinc-900 hover:bg-zinc-800 border-amber-500/50 text-amber-200' : 'bg-zinc-900 hover:bg-zinc-800 border-zinc-800 text-zinc-300') : 'bg-rose-950/20 border-rose-900/40 text-rose-300'}"
			title={isRedisOnline ? `Redis Queue: ${queueWait} waiting, ${queueRun} running` : 'Redis Queue Offline'}
		>
			{#if queueRun > 0}
				<span class="relative flex size-2">
					<span class="animate-radar absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
					<span class="relative inline-flex rounded-full size-2 bg-emerald-400"></span>
				</span>
			{:else}
				<Layers class="size-3 text-zinc-500" strokeWidth={1.5} />
			{/if}
			{#if isRedisOnline}
				<strong class="tabular-nums {queueWait > 0 ? 'text-amber-300' : 'text-zinc-300'}">{queueWait}</strong>
				<span class="text-zinc-600">/</span>
				<strong class="tabular-nums {queueRun > 0 ? 'text-emerald-400' : 'text-zinc-400'}">{queueRun}</strong>
			{:else}
				<strong class="text-rose-400">Offline</strong>
			{/if}
		</button>

		<!-- Combined System Metrics Pill -->
		<div
			class="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-zinc-900/80 border border-zinc-800 text-zinc-400 cursor-default"
			title={`Engines: ${status?.codexAuth || 'ChatGPT Plus'} + KMITL GPU (14b)\nDisk Free: ${status?.diskFree || 'N/A'} (${status?.diskPercent || 'N/A'})\nRAM: ${status?.memoryUsage || 'N/A'}\nNet Tokens: ${fmtTokens(netTok)}`}
		>
			<span class="size-1.5 rounded-full {diskPctNum >= 90 ? 'bg-rose-500' : 'bg-emerald-500'}"></span>
			<span class="text-zinc-300">{status?.memoryUsage ? `RAM ${status.memoryUsage}` : 'System: OK'}</span>
		</div>

		<!-- Grouped Right Actions: Browser Lab | Analytics | Stats | Models | Repo -->
		<div class="flex items-center rounded-md bg-zinc-900/90 border border-zinc-800 divide-x divide-zinc-800 overflow-hidden font-sans">
			<a
				href="/browser-lab"
				aria-label="Browser Lab"
				title="Browser Lab"
				class="tactile-btn flex items-center gap-1.5 px-2.5 py-1 hover:bg-zinc-800 text-zinc-300 hover:text-zinc-100"
			>
				<Monitor class="size-3 text-indigo-400" strokeWidth={1.5} />
				<span class="hidden md:inline font-medium">Browser Lab</span>
			</a>

			{#if onOpenMetrics}
				<button
					type="button"
					onclick={onOpenMetrics}
					class="tactile-btn flex items-center gap-1.5 px-2.5 py-1 hover:bg-zinc-800 text-zinc-300 hover:text-zinc-100 cursor-pointer"
					title="Metrics & Workspace Git Ops"
				>
					<BarChart3 class="size-3 text-indigo-400" strokeWidth={1.5} />
					<span class="hidden md:inline font-medium">Metrics</span>
				</button>
			{/if}

			{#if onOpenAnalytics}
				<button
					type="button"
					onclick={onOpenAnalytics}
					class="tactile-btn flex items-center gap-1.5 px-2.5 py-1 hover:bg-zinc-800 text-zinc-300 hover:text-zinc-100 cursor-pointer"
					title="SQLite Analytics, Latency & Discord Alerts"
				>
					<Activity class="size-3 text-emerald-400" strokeWidth={1.75} />
					<span class="hidden lg:inline font-medium">Stats</span>
				</button>
			{/if}

			{#if onOpenSettings}
				<button
					type="button"
					onclick={onOpenSettings}
					class="tactile-btn flex items-center gap-1.5 px-2.5 py-1 hover:bg-zinc-800 text-zinc-300 hover:text-zinc-100 cursor-pointer"
					title="ตั้งค่า AI Models"
				>
					<Settings class="size-3 text-zinc-400" strokeWidth={1.5} />
					<span class="hidden md:inline font-medium">Models</span>
				</button>
			{/if}

			<a
				href="https://github.com/techasit5415/proxmox-codex-bridge"
				target="_blank"
				rel="noreferrer"
				class="tactile-btn flex items-center gap-1 px-2.5 py-1 hover:bg-zinc-800 text-zinc-400 hover:text-zinc-100"
				title="GitHub Repository"
			>
				<ExternalLink class="size-3 text-zinc-500" strokeWidth={1.5} />
				<span class="hidden lg:inline">Repo</span>
			</a>
		</div>
	</div>
</header>
