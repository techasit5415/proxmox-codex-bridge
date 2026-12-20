<script lang="ts">
	import { onMount } from 'svelte';
	import './layout.css';
	import Header from '$lib/components/Header.svelte';
	import ToastStack from '$lib/components/ToastStack.svelte';
	import type { SystemStatus } from '$lib/types';

	let { children } = $props();

	let status = $state<SystemStatus | null>(null);
	let pendingPcApprovals = $state<number>(0);
	let codexRemainingPct = $state<number | null>(null);

	async function fetchTelemetry() {
		try {
			const res = await fetch('/api/status');
			if (res.ok) status = await res.json();
		} catch {}
	}

	async function fetchPendingApprovals() {
		try {
			const res = await fetch('/api/pc-agent/approvals');
			if (res.ok) {
				const d = await res.json();
				pendingPcApprovals = Array.isArray(d.approvals) ? d.approvals.length : 0;
			}
		} catch {}
	}

	async function fetchQuotaPct() {
		try {
			const res = await fetch('/api/quota');
			if (res.ok) {
				const d = await res.json();
				codexRemainingPct =
					d?.codex?.primary?.remainingPercent ??
					d?.providers?.openai?.remainingPercent ??
					null;
			}
		} catch {}
	}

	onMount(() => {
		fetchTelemetry();
		fetchPendingApprovals();
		fetchQuotaPct();

		const statusTimer = setInterval(() => {
			fetchTelemetry();
			fetchPendingApprovals();
		}, 12000);
		const quotaTimer = setInterval(fetchQuotaPct, 60000);

		return () => {
			clearInterval(statusTimer);
			clearInterval(quotaTimer);
		};
	});
</script>

<svelte:head>
	<title>Codex CT Agent Dashboard</title>
	<meta name="description" content="Autonomous Coding Agent Dashboard for Proxmox CT" />
</svelte:head>

<div class="min-h-screen bg-[#F7F8FA] bg-[radial-gradient(ellipse_at_top,_rgba(79,70,229,0.045),_transparent_55%)] text-slate-900 antialiased font-sans flex flex-col selection:bg-indigo-500/15 selection:text-indigo-900">
	<Header {status} {pendingPcApprovals} {codexRemainingPct} />
	<div class="flex-1 flex flex-col">
		{@render children()}
	</div>
	<ToastStack />
</div>
