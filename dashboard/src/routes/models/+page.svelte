<script lang="ts">
	import { onMount } from 'svelte';
	import SettingsModal from '$lib/components/SettingsModal.svelte';
	import type { AIModelConfig } from '$lib/types';

	let models = $state<AIModelConfig[]>([]);

	async function fetchModels() {
		try {
			const res = await fetch('/api/models');
			if (res.ok) {
				const d = await res.json();
				models = Array.isArray(d.models) ? d.models : [];
			}
		} catch {}
	}

	onMount(() => {
		fetchModels();
	});
</script>

<svelte:head>
	<title>AI Models & Keys · Codex Bridge</title>
</svelte:head>

<main class="max-w-5xl w-full mx-auto px-4 sm:px-6 py-6 space-y-4">
	<div>
		<h1 class="text-xl font-semibold tracking-tight text-slate-900">AI Models & Encrypted API Keys</h1>
		<p class="text-xs text-slate-500 mt-0.5">
			จัดการโมเดล OpenAI, Claude, Gemini และ Local KMITL GPU พร้อมเข้ารหัส API Key ด้วย AES-256-GCM ใน SQLite
		</p>
	</div>

	<SettingsModal embedded={true} isOpen={true} {models} onModelsUpdated={fetchModels} />
</main>
