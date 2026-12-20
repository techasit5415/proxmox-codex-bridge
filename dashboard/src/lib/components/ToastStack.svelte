<script lang="ts">
	import { fly, fade } from 'svelte/transition';
	import { cubicOut } from 'svelte/easing';
	import { CheckCircle2, AlertTriangle, Info, XCircle, X } from 'lucide-svelte';
	import { toast, type ToastKind } from '../toast.svelte';

	const styles: Record<ToastKind, { border: string; icon: string; bar: string }> = {
		success: { border: 'border-emerald-500/35 bg-zinc-950/95', icon: 'text-emerald-400', bar: 'bg-emerald-500' },
		error: { border: 'border-rose-500/40 bg-zinc-950/95', icon: 'text-rose-400', bar: 'bg-rose-500' },
		warning: { border: 'border-amber-500/40 bg-zinc-950/95', icon: 'text-amber-400', bar: 'bg-amber-500' },
		info: { border: 'border-sky-500/35 bg-zinc-950/95', icon: 'text-sky-400', bar: 'bg-sky-500' }
	};
</script>

<div
	class="fixed bottom-4 right-4 z-[60] flex flex-col gap-2 w-[340px] max-w-[calc(100vw-2rem)] pointer-events-none"
	aria-live="polite"
>
	{#each toast.items as item (item.id)}
		{@const s = styles[item.kind]}
		<div
			in:fly={{ y: 18, duration: 240, easing: cubicOut }}
			out:fade={{ duration: 160 }}
			class="pointer-events-auto relative overflow-hidden rounded-xl border {s.border} shadow-2xl shadow-black/50 backdrop-blur-md px-3.5 py-2.5 flex items-start gap-2.5"
		>
			<div class="mt-0.5 shrink-0 {s.icon}">
				{#if item.kind === 'success'}
					<CheckCircle2 class="size-4" strokeWidth={1.75} />
				{:else if item.kind === 'error'}
					<XCircle class="size-4" strokeWidth={1.75} />
				{:else if item.kind === 'warning'}
					<AlertTriangle class="size-4" strokeWidth={1.75} />
				{:else}
					<Info class="size-4" strokeWidth={1.75} />
				{/if}
			</div>

			<div class="flex-1 min-w-0">
				<div class="text-xs font-medium text-zinc-100 leading-snug">{item.title}</div>
				{#if item.detail}
					<div class="text-[11px] text-zinc-400 mt-0.5 leading-snug break-words line-clamp-2">{item.detail}</div>
				{/if}
			</div>

			<button
				type="button"
				onclick={() => toast.dismiss(item.id)}
				class="text-zinc-500 hover:text-zinc-200 transition-colors cursor-pointer shrink-0 p-0.5"
				aria-label="Dismiss notification"
			>
				<X class="size-3.5" />
			</button>

			<div class="absolute bottom-0 left-0 right-0 h-[2px] bg-zinc-800/70">
				<div class="h-full {s.bar} opacity-75 animate-bar-grow"></div>
			</div>
		</div>
	{/each}
</div>
