<script lang="ts">
	import { tick } from 'svelte';
	import { BROWSER_LAB_MAX_STEPS, BROWSER_LAB_MODEL, validateBrowserAction, type BrowserControl } from '$lib/browserLab';

	const services = [
		{ id: 'worker', name: 'Task Worker', status: 'Online', detail: 'Processes queued jobs.' },
		{ id: 'storage', name: 'Artifact Storage', status: 'Maintenance', detail: 'Uploads resume after maintenance.' },
		{ id: 'index', name: 'Search Index', status: 'Degraded', detail: 'Indexing is running behind schedule.' }
	];
	let goal = $state('พิมพ์ Worker ในช่องค้นหา กดค้นหา เปิดผลลัพธ์ แล้วบอกสถานะที่เห็น');
	let query = $state('');
	let searched = $state<string | null>(null);
	let selected = $state<(typeof services)[number] | null>(null);
	let results = $derived(searched === null ? [] : services.filter((item) => item.name.toLowerCase().includes(searched || '')));
	let demo = $state<HTMLElement>();
	let running = $state(false);
	let trace = $state<string[]>([]);
	let reply = $state('');
	let error = $state('');
	let tokens = $state(0);
	let metered = $state(0);
	let completedSteps = $state(0);
	let controller: AbortController | undefined;

	function search() {
		searched = query.trim().toLowerCase();
		selected = null;
	}

	function observe(region: HTMLElement) {
		const targets = new Map<string, HTMLButtonElement | HTMLInputElement>();
		const controls: BrowserControl[] = [];
		for (const element of region.querySelectorAll<HTMLButtonElement | HTMLInputElement>('[data-control]')) {
			const id = element.dataset.control;
			if (!id || element.disabled || element.hidden) continue;
			const label = element.getAttribute('aria-label') || element.textContent?.trim() || id;
			targets.set(id, element);
			controls.push(element instanceof HTMLInputElement
				? { id, label, role: 'textbox', value: element.value }
				: { id, label, role: 'button' });
		}
		return { page: region.innerText, targets, controls };
	}

	async function run() {
		if (running || !demo || !goal.trim()) return;
		const region = demo;
		const currentRun = new AbortController();
		const requestedGoal = goal.trim();
		controller = currentRun;
		running = true;
		query = '';
		searched = null;
		selected = null;
		trace = [];
		reply = '';
		error = '';
		tokens = metered = completedSteps = 0;
		try {
			for (let step = 0; step < BROWSER_LAB_MAX_STEPS; step++) {
				await tick();
				currentRun.signal.throwIfAborted();
				const snapshot = observe(region);
				const response = await fetch('/api/browser-lab', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({
						goal: requestedGoal, page: snapshot.page, controls: snapshot.controls, lastAction: trace.at(-1)
					}),
					signal: currentRun.signal
				});
				const data = await response.json();
				currentRun.signal.throwIfAborted();
				if (!response.ok) throw new Error(data.error || 'Browser Lab request failed.');
				completedSteps++;
				if (typeof data.tokens === 'number') {
					tokens += data.tokens;
					metered++;
				}
				const action = validateBrowserAction(data.action, snapshot.controls);
				if (!action) throw new Error('Invalid browser action.');
				if (action.action === 'finish') {
					reply = action.text;
					return;
				}
				const target = snapshot.targets.get(action.target);
				if (!target?.isConnected || target.disabled) throw new Error('The page changed before the action could run.');
				if (action.action === 'type' && target instanceof HTMLInputElement) {
					target.focus();
					target.value = action.text;
					target.dispatchEvent(new Event('input', { bubbles: true }));
					trace.push(`Type “${action.text}” in ${action.target}`);
				} else if (action.action === 'click' && target instanceof HTMLButtonElement) {
					target.click();
					trace.push(`Click ${target.textContent?.trim() || action.target}`);
				} else {
					throw new Error('The control changed type before the action could run.');
				}
			}
			error = 'The action limit was reached before Qwen finished.';
		} catch (cause) {
			error = currentRun.signal.aborted ? 'Stopped.' : cause instanceof Error ? cause.message : 'Browser Lab failed.';
		} finally {
			controller = undefined;
			running = false;
		}
	}
</script>

<svelte:head><title>Browser Lab · Codex Bridge</title></svelte:head>

<main class="mx-auto w-full max-w-5xl space-y-6 p-5 sm:p-8">
	<header class="space-y-1">
		<a href="/" class="text-sm text-violet-300 hover:underline">← Dashboard</a>
		<h1 class="text-2xl font-semibold">Browser Lab</h1>
		<p class="text-sm text-zinc-400">{BROWSER_LAB_MODEL} reads and operates the demo directory below. Its actions appear as they run.</p>
	</header>

	<div class="grid gap-5 md:grid-cols-2">
		<section class="space-y-4 rounded-xl border border-zinc-800 bg-zinc-900/50 p-5">
			<label for="goal" class="block text-sm font-medium">Task for Qwen</label>
			<textarea id="goal" bind:value={goal} maxlength={400} rows={3} disabled={running}
				class="w-full rounded-lg border border-zinc-700 bg-zinc-950 p-3 text-sm focus:border-violet-400 focus:outline-none"></textarea>
			<div class="flex items-center gap-3">
				<button type="button" onclick={run} disabled={running || !goal.trim()}
					class="rounded-md bg-violet-500 px-4 py-2 text-sm font-semibold text-zinc-950 disabled:opacity-50">
					{running ? 'Running…' : 'Run demo'}
				</button>
				{#if running}<button type="button" onclick={() => controller?.abort()} class="rounded-md border border-zinc-700 px-3 py-2 text-sm">Stop</button>{/if}
			</div>
			<div aria-live="polite" class="space-y-3 text-sm">
				{#if trace.length}
					<ol class="list-decimal space-y-1 pl-5 text-zinc-300">
						{#each trace as action}<li>{action}</li>{/each}
					</ol>
				{/if}
				{#if reply}<p data-lab-result class="rounded-md border border-violet-900 bg-violet-950/40 p-3">{reply}</p>{/if}
				{#if error}<p data-lab-error class="text-rose-300">{error}</p>{/if}
				{#if metered}<p class="text-xs text-zinc-400">{tokens.toLocaleString()} tokens reported across {metered}/{completedSteps} model steps</p>{/if}
			</div>
		</section>

		<section bind:this={demo} class="space-y-4 rounded-xl border border-zinc-800 bg-zinc-900/50 p-5" aria-label="Demo service directory">
			<h2 class="font-semibold">Service Directory</h2>
			<form class="flex gap-2" onsubmit={(event) => { event.preventDefault(); search(); }}>
				<input data-control="query" aria-label="Search services" placeholder="Service name" bind:value={query} maxlength={80}
					class="min-w-0 flex-1 rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm" />
				<button data-control="search" type="submit" class="rounded-md border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm">Search</button>
			</form>
			{#if searched === null}
				<p class="text-sm text-zinc-400">Search for Worker, Storage, or Index to see matching services.</p>
			{:else if results.length}
				<p class="text-xs text-zinc-400">Search results for “{searched || 'all services'}”</p>
				<div class="grid gap-2">
					{#each results as service (service.id)}
						<button type="button" data-control={`open-${service.id}`} onclick={() => selected = service}
							class="rounded-md border border-zinc-700 px-3 py-2 text-left text-sm hover:bg-zinc-800">Open {service.name}</button>
					{/each}
				</div>
			{:else}
				<p class="text-sm text-zinc-400">No services match “{searched}”.</p>
			{/if}
			{#if selected}
				<div class="space-y-1 rounded-md border border-zinc-700 bg-zinc-950 p-3 text-sm" data-lab-detail>
					<h3 class="font-semibold">{selected.name}</h3>
					<p>Status: {selected.status}</p>
					<p class="text-zinc-400">{selected.detail}</p>
				</div>
			{/if}
		</section>
	</div>
</main>
