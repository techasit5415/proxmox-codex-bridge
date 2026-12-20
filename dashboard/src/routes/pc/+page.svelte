<script lang="ts">
	import RemotePcModal from '$lib/components/RemotePcModal.svelte';
	import { toast } from '$lib/toast.svelte';
</script>

<svelte:head>
	<title>PC Control · Codex Bridge</title>
</svelte:head>

<main class="max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 space-y-4">
	<div class="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
		<div>
			<h1 class="text-xl font-semibold tracking-tight text-slate-900">Remote Windows PC Control</h1>
			<p class="text-xs text-slate-500 mt-0.5">
				สั่งงาน PowerShell ระยะไกล จับภาพหน้าจอ และอนุมัติคำสั่งผ่าน Outbound PC Agent
			</p>
		</div>
	</div>

	<RemotePcModal
		embedded={true}
		onToast={(type, title, detail) => {
			if (type === 'error') toast.error(title, detail);
			else if (type === 'success') toast.success(title, detail);
			else toast.info(title, detail);
		}}
	/>
</main>
