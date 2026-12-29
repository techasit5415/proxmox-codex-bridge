<script lang="ts">
	import { page } from '$app/state';
	import {
		ExternalLink,
		Settings,
		Layers,
		Monitor,
		Activity,
		Clock,
		Laptop,
		Gauge,
		MessageSquare
	} from 'lucide-svelte';
	import type { SystemStatus } from '../types';
	import BridgeLogo from './BridgeLogo.svelte';
	import UpdateButton from './UpdateButton.svelte';

	interface Props {
		status: SystemStatus | null;
		pendingPcApprovals?: number;
		codexRemainingPct?: number | null;
	}

	let {
		status,
		pendingPcApprovals = 0,
		codexRemainingPct = null
	}: Props = $props();

	let pathname = $derived(page.url.pathname);

	let isStatusLoading = $derived(status === null);
	let isRedisOnline = $derived(status?.redisStatus === 'online');
	let queueWait = $derived(status?.queueLength ?? 0);
	let queueRun = $derived(status?.processingCount ?? 0);
	let isBusy = $derived(isRedisOnline && (queueWait > 0 || queueRun > 0));

	let diskPctNum = $derived.by(() => {
		const raw = status?.diskPercent || '';
		const n = parseInt(raw.replace('%', ''), 10);
		return Number.isFinite(n) ? n : 0;
	});

	function isActive(href: string): boolean {
		if (href === '/') return pathname === '/';
		return pathname === href || pathname.startsWith(`${href}/`);
	}

	const navItems = [
		{ href: '/', label: 'Chat', title: 'Multi-Agent Chat & Workspaces', icon: 'chat' },
		{ href: '/pc', label: 'PC', title: 'Remote Windows PC Control', icon: 'pc' },
		{ href: '/cron', label: 'Cron', title: 'Scheduled Cron Agent Jobs', icon: 'cron' },
		{ href: '/analytics', label: 'Analytics', title: 'Usage Analytics, Quota & Discord', icon: 'analytics' },
		{ href: '/models', label: 'Models', title: 'AI Models & Encrypted API Keys', icon: 'models' },
		{ href: '/browser-lab', label: 'Lab', title: 'Browser Lab', icon: 'lab' }
	] as const;
</script>

<header class="sticky top-0 z-30 border-b border-slate-200/80 bg-white/88 backdrop-blur-md">
	<div class="max-w-7xl mx-auto px-2 sm:px-6 py-2 lg:py-0 lg:h-14 flex flex-wrap lg:flex-nowrap items-center justify-between gap-2 text-xs">
		<!-- Brand & One-Click Update -->
		<div class="flex items-center gap-2 min-w-0 shrink-0">
			<a href="/" class="flex items-center gap-2.5 min-w-0 shrink-0 group">
				<div class="size-7 rounded-lg bg-slate-900 group-hover:bg-slate-800 transition-colors text-white flex items-center justify-center shadow-xs shrink-0">
					<BridgeLogo class="size-4.5" />
				</div>
				<span class="font-semibold text-[15px] tracking-tight text-slate-900 whitespace-nowrap">codex-bridge</span>
			</a>
			<UpdateButton />
		</div>

		<!-- Primary Multi-Page Navigation -->
		<nav aria-label="Main navigation" class="grid grid-cols-6 w-full lg:w-auto lg:flex items-center lg:gap-1 p-1 rounded-xl bg-slate-100/90 border border-slate-200/80 overflow-x-auto">
			{#each navItems as item (item.href)}
				{@const active = isActive(item.href)}
				<a
					href={item.href}
					title={item.title}
					aria-current={active ? 'page' : undefined}
					class="tactile-btn relative flex flex-col lg:flex-row justify-center items-center gap-1 lg:gap-1.5 lg:px-2.5 py-1.5 min-h-12 lg:min-h-0 rounded-lg font-medium whitespace-nowrap transition-all {active
						? 'bg-white text-slate-900 shadow-xs ring-1 ring-slate-200/90'
						: 'text-slate-600 hover:text-slate-900 hover:bg-white/60'} {item.href === '/pc' && pendingPcApprovals > 0 && !active ? 'bg-amber-50 text-amber-800' : ''}"
				>
					{#if item.icon === 'chat'}
						<MessageSquare class="size-3.5 {active ? 'text-indigo-600' : 'text-slate-400'}" strokeWidth={1.8} />
					{:else if item.icon === 'pc'}
						<Laptop class="size-3.5 {pendingPcApprovals > 0 ? 'text-amber-600 animate-pulse' : active ? 'text-indigo-600' : 'text-slate-400'}" strokeWidth={1.8} />
					{:else if item.icon === 'cron'}
						<Clock class="size-3.5 {active ? 'text-amber-600' : 'text-slate-400'}" strokeWidth={1.8} />
					{:else if item.icon === 'analytics'}
						<Activity class="size-3.5 {active ? 'text-emerald-600' : 'text-slate-400'}" strokeWidth={1.8} />
					{:else if item.icon === 'models'}
						<Settings class="size-3.5 {active ? 'text-indigo-600' : 'text-slate-400'}" strokeWidth={1.8} />
					{:else}
						<Monitor class="size-3.5 {active ? 'text-violet-600' : 'text-slate-400'}" strokeWidth={1.8} />
					{/if}
					<span class="text-[10px] sm:text-xs">{item.label}</span>
					{#if item.href === '/pc' && pendingPcApprovals > 0}
						<span class="absolute top-0 right-0 lg:static px-1.5 py-0.2 rounded-full bg-amber-600 text-white text-[10px] font-mono font-bold">
							{pendingPcApprovals}
						</span>
					{/if}
				</a>
			{/each}
		</nav>

		<!-- Right Telemetry Pills -->
		<div class="hidden lg:flex items-center gap-2 text-xs shrink-0">
			<!-- Live Queue Indicator -->
			{#if isStatusLoading}
				<div
					class="flex items-center gap-1.5 px-2.5 py-1.5 rounded-full border border-slate-200 bg-white"
					aria-label="Loading queue status"
				>
					<span class="size-3 rounded bg-slate-200"></span>
					<span class="h-3 w-8 rounded bg-slate-200"></span>
				</div>
			{:else}
				<a
					href="/"
					class="tactile-btn relative flex flex-col lg:flex-row justify-center items-center gap-1 lg:gap-1.5 lg:px-2.5 py-1.5 min-h-12 lg:min-h-0 rounded-full border font-mono whitespace-nowrap {isRedisOnline ? (isBusy ? 'bg-amber-50 hover:bg-amber-100/80 border-amber-200 text-amber-800' : 'bg-white hover:bg-slate-50 border-slate-200 text-slate-600') : 'bg-rose-50 border-rose-200 text-rose-700'}"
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
				</a>
			{/if}

			<!-- Cloud Quota Pill -->
			<a
				href="/analytics#quota"
				class="tactile-btn relative flex flex-col lg:flex-row justify-center items-center gap-1 lg:gap-1.5 lg:px-2.5 py-1.5 min-h-12 lg:min-h-0 rounded-full border font-mono whitespace-nowrap {codexRemainingPct === null ? 'bg-white hover:bg-slate-50 border-slate-200 text-slate-600' : codexRemainingPct >= 50 ? 'bg-emerald-50/70 hover:bg-emerald-50 border-emerald-200 text-emerald-800' : codexRemainingPct >= 20 ? 'bg-amber-50 hover:bg-amber-100/70 border-amber-200 text-amber-800' : 'bg-rose-50 hover:bg-rose-100/70 border-rose-200 text-rose-700'}"
				title="ดู % Token ที่เหลือ (OpenAI / Codex, Claude, Gemini)"
			>
				<Gauge class="size-3.5 shrink-0" strokeWidth={1.75} />
				<span>{codexRemainingPct !== null ? `${codexRemainingPct}%` : 'Quota'}</span>
			</a>

			<!-- Compact System Health Pill -->
			{#if isStatusLoading}
				<div
					class="hidden xl:flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-slate-50 border border-slate-200/80"
					aria-label="Loading system status"
				>
					<span class="size-2 rounded-full bg-slate-200"></span>
					<span class="h-3 w-16 rounded bg-slate-200"></span>
				</div>
			{:else}
				<div
					class="hidden xl:flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-slate-50 border border-slate-200/80 text-slate-600 font-mono cursor-default whitespace-nowrap"
					title={`Engines: ${status?.codexAuth || 'ChatGPT Plus'} + KMITL GPU\nDisk Free: ${status?.diskFree || 'N/A'} (${status?.diskPercent || 'N/A'})\nRAM: ${status?.memoryUsage || 'N/A'}`}
				>
					<span class="size-2 rounded-full {diskPctNum >= 90 ? 'bg-rose-500' : 'bg-emerald-500'}"></span>
					<span>{status?.memoryUsage ? `RAM ${status.memoryUsage}` : 'System OK'}</span>
				</div>
			{/if}

			<a
				href="https://github.com/techasit5415/proxmox-codex-bridge"
				target="_blank"
				rel="noreferrer"
				class="tactile-btn flex items-center p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-400 hover:text-slate-700"
				title="GitHub Repository"
			>
				<ExternalLink class="size-3.5" strokeWidth={1.75} />
			</a>
		</div>
	</div>
</header>
