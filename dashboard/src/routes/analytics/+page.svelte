<script lang="ts">
	import AnalyticsModal from '$lib/components/AnalyticsModal.svelte';
	import QuotaModal from '$lib/components/QuotaModal.svelte';
</script>

<svelte:head>
	<title>Analytics & Quota · Codex Bridge</title>
</svelte:head>

<main class="max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
	<div>
		<h1 class="text-xl font-semibold tracking-tight text-slate-900">Analytics, Quota & Notifications</h1>
		<p class="text-xs text-slate-500 mt-0.5">
			สถิติการใช้งานรายวัน ความเร็วเฉลี่ย โควต้า Cloud AI (% คงเหลือ) และทดสอบ Discord Webhook
		</p>
	</div>

	<div class="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
		<section class="xl:col-span-7">
			<AnalyticsModal embedded={true} show={true} />
		</section>

		<section id="quota" class="xl:col-span-5 scroll-mt-20">
			<QuotaModal embedded={true} />
		</section>
	</div>
</main>
