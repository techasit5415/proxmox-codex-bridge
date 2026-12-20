<script lang="ts">
	import { fly, fade } from 'svelte/transition';
	import { cubicOut } from 'svelte/easing';
	import { CheckCircle2, AlertTriangle, Info, XCircle, X, Copy, Check } from 'lucide-svelte';
	import { toast, type ToastKind } from '../toast.svelte';

	let copiedId = $state<string | null>(null);

	function copyError(id: string, title: string, detail?: string) {
		const text = detail ? `${title}\n${detail}` : title;
		navigator.clipboard.writeText(text);
		copiedId = id;
		setTimeout(() => {
			if (copiedId === id) copiedId = null;
		}, 1800);
	}

	const styles: Record<ToastKind, { wrap: string; icon: string; bar: string }> = {
		success: { wrap: 'border-emerald-200 bg-white/95', icon: 'text-emerald-600', bar: 'bg-emerald-500' },
		error: { wrap: 'border-rose-300 border-l-4 border-l-rose-600 bg-rose-50/95', icon: 'text-rose-600', bar: 'bg-rose-600' },
		warning: { wrap: 'border-amber-200 bg-white/95', icon: 'text-amber-600', bar: 'bg-amber-500' },
		info: { wrap: 'border-indigo-200 bg-white/95', icon: 'text-indigo-600', bar: 'bg-indigo-500' }
	};
</script>

<div
	class="fixed bottom-4 right-4 z-[60] flex flex-col gap-2.5 w-[410px] max-w-[calc(100vw-2rem)] pointer-events-none"
	aria-live="assertive"
>
	{#each toast.items as item (item.id)}
		{@const s = styles[item.kind]}
		<div
			in:fly={{ y: 18, duration: 240, easing: cubicOut }}
			out:fade={{ duration: 160 }}
			class="pointer-events-auto relative overflow-hidden rounded-2xl border {s.wrap} shadow-xl shadow-slate-900/15 backdrop-blur-md px-4 py-3 flex items-start gap-2.5"
		>
			<div class="mt-0.5 shrink-0 {s.icon}">
				{#if item.kind === 'success'}
					<CheckCircle2 class="size-4.5" strokeWidth={2} />
				{:else if item.kind === 'error'}
					<XCircle class="size-4.5" strokeWidth={2.25} />
				{:else if item.kind === 'warning'}
					<AlertTriangle class="size-4.5" strokeWidth={2} />
				{:else}
					<Info class="size-4.5" strokeWidth={2} />
				{/if}
			</div>

			<div class="flex-1 min-w-0">
				<div class="text-[13px] font-semibold leading-snug {item.kind === 'error' ? 'text-rose-950' : 'text-slate-900'}">
					{item.title}
				</div>
				{#if item.detail}
					{#if item.kind === 'error'}
						<pre class="mt-1.5 p-2 rounded-lg bg-white/90 border border-rose-200/80 text-[11.5px] font-mono text-rose-900 whitespace-pre-wrap break-words max-h-40 overflow-y-auto select-text leading-relaxed">{item.detail}</pre>
					{:else}
						<div class="text-xs text-slate-600 mt-0.5 leading-snug break-words line-clamp-3">{item.detail}</div>
					{/if}
				{/if}
			</div>

			<div class="flex items-center gap-1 shrink-0">
				{#if item.kind === 'error'}
					<button
						type="button"
						onclick={() => copyError(item.id, item.title, item.detail)}
						class="tactile-btn p-1 rounded-md text-rose-500 hover:text-rose-800 hover:bg-rose-100 cursor-pointer"
						title="Copy full error"
					>
						{#if copiedId === item.id}
							<Check class="size-3.5 text-emerald-600" />
						{:else}
							<Copy class="size-3.5" />
						{/if}
					</button>
				{/if}
				<button
					type="button"
					onclick={() => toast.dismiss(item.id)}
					class="tactile-btn p-1 rounded-md {item.kind === 'error' ? 'text-rose-500 hover:text-rose-800 hover:bg-rose-100' : 'text-slate-400 hover:text-slate-700 hover:bg-slate-100'} cursor-pointer"
					aria-label="Dismiss notification"
				>
					<X class="size-3.5" />
				</button>
			</div>

			{#if item.durationMs > 0}
				<div class="absolute bottom-0 left-0 right-0 h-[2px] bg-slate-100">
					<div class="h-full {s.bar} opacity-80 animate-bar-grow"></div>
				</div>
			{/if}
		</div>
	{/each}
</div>
