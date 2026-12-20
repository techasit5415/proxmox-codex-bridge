<script lang="ts">
	import { fly, fade } from 'svelte/transition';
	import { cubicOut } from 'svelte/easing';
	import { CheckCircle2, AlertTriangle, Info, XCircle, X } from 'lucide-svelte';
	import { toast, type ToastKind } from '../toast.svelte';

	const styles: Record<ToastKind, { border: string; icon: string; bar: string }> = {
		success: { border: 'border-emerald-200 bg-white/95', icon: 'text-emerald-600', bar: 'bg-emerald-500' },
		error: { border: 'border-rose-200 bg-white/95', icon: 'text-rose-600', bar: 'bg-rose-500' },
		warning: { border: 'border-amber-200 bg-white/95', icon: 'text-amber-600', bar: 'bg-amber-500' },
		info: { border: 'border-indigo-200 bg-white/95', icon: 'text-indigo-600', bar: 'bg-indigo-500' }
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
			class="pointer-events-auto relative overflow-hidden rounded-2xl border {s.border} shadow-xl shadow-slate-900/10 backdrop-blur-md px-4 py-3 flex items-start gap-2.5"
		>
			<div class="mt-0.5 shrink-0 {s.icon}">
				{#if item.kind === 'success'}
					<CheckCircle2 class="size-4" strokeWidth={2} />
				{:else if item.kind === 'error'}
					<XCircle class="size-4" strokeWidth={2} />
				{:else if item.kind === 'warning'}
					<AlertTriangle class="size-4" strokeWidth={2} />
				{:else}
					<Info class="size-4" strokeWidth={2} />
				{/if}
			</div>

			<div class="flex-1 min-w-0">
				<div class="text-xs font-semibold text-slate-900 leading-snug">{item.title}</div>
				{#if item.detail}
					<div class="text-[11px] text-slate-500 mt-0.5 leading-snug break-words line-clamp-2">{item.detail}</div>
				{/if}
			</div>

			<button
				type="button"
				onclick={() => toast.dismiss(item.id)}
				class="text-slate-400 hover:text-slate-700 transition-colors cursor-pointer shrink-0 p-0.5"
				aria-label="Dismiss notification"
			>
				<X class="size-3.5" />
			</button>

			<div class="absolute bottom-0 left-0 right-0 h-[2px] bg-slate-100">
				<div class="h-full {s.bar} opacity-80 animate-bar-grow"></div>
			</div>
		</div>
	{/each}
</div>
