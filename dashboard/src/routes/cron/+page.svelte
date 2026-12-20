<script lang="ts">
	import { onMount } from 'svelte';
	import SchedulesModal from '$lib/components/SchedulesModal.svelte';
	import { toast } from '$lib/toast.svelte';

	let workspaces = $state<string[]>([]);

	onMount(async () => {
		try {
			const res = await fetch('/api/workspaces');
			if (res.ok) {
				const d = await res.json();
				workspaces = Array.isArray(d.workspaces) ? d.workspaces : [];
			}
		} catch {}
	});
</script>

<svelte:head>
	<title>Cron Jobs · Codex Bridge</title>
</svelte:head>

<main class="max-w-5xl w-full mx-auto px-4 sm:px-6 py-6 space-y-4">
	<div>
		<h1 class="text-xl font-semibold tracking-tight text-slate-900">Scheduled Cron Agent Jobs</h1>
		<p class="text-xs text-slate-500 mt-0.5">
			ตั้งเวลาให้ AI รันงานอัตโนมัติ (จัดเก็บใน SQLite) และแจ้งเตือนผลสรุปเข้า Discord Webhook
		</p>
	</div>

	<SchedulesModal
		embedded={true}
		{workspaces}
		onToast={(type, title, detail) => {
			if (type === 'error') toast.error(title, detail);
			else if (type === 'success') toast.success(title, detail);
			else toast.info(title, detail);
		}}
	/>
</main>
