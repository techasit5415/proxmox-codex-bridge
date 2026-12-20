<script lang="ts">
	import { fly, slide } from 'svelte/transition';
	import { cubicOut } from 'svelte/easing';
	import { Square, Sparkles, Brain, Terminal, Clock } from 'lucide-svelte';

	interface Props {
		taskId: string | null;
		stage: string;
		provider: string;
		thinkingStream: string;
		contentStream: string;
		startedAt: number | null;
		isCancelling?: boolean;
		onCancel?: () => void;
	}

	let {
		taskId,
		stage,
		provider,
		thinkingStream,
		contentStream,
		startedAt,
		isCancelling = false,
		onCancel
	}: Props = $props();

	let now = $state(Date.now());
	let showThinking = $state(true);
	let thinkingBoxEl = $state<HTMLDivElement | null>(null);
	let contentBoxEl = $state<HTMLPreElement | null>(null);

	$effect(() => {
		const timer = setInterval(() => {
			now = Date.now();
		}, 1000);
		return () => clearInterval(timer);
	});

	$effect(() => {
		if (thinkingStream && thinkingBoxEl) {
			thinkingBoxEl.scrollTop = thinkingBoxEl.scrollHeight;
		}
	});

	$effect(() => {
		if (contentStream && contentBoxEl) {
			contentBoxEl.scrollTop = contentBoxEl.scrollHeight;
		}
	});

	let elapsedText = $derived.by(() => {
		if (!startedAt) return '0s';
		const sec = Math.max(0, Math.floor((now - startedAt) / 1000));
		const min = Math.floor(sec / 60);
		const rem = sec % 60;
		return min > 0 ? `${min}m ${rem.toString().padStart(2, '0')}s` : `${sec}s`;
	});
</script>

<div
	in:fly={{ y: 12, duration: 260, easing: cubicOut }}
	out:slide={{ duration: 200 }}
	class="surface-card rounded-2xl border-amber-200/90 overflow-hidden"
>
	<div class="px-4 py-3 border-b border-slate-100 bg-amber-50/50 flex items-center justify-between gap-3 flex-wrap">
		<div class="flex items-center gap-2.5 min-w-0">
			<span class="relative flex size-2.5 shrink-0">
				<span class="animate-radar absolute inline-flex h-full w-full rounded-full bg-amber-500 opacity-75"></span>
				<span class="relative inline-flex rounded-full size-2.5 bg-amber-500"></span>
			</span>
			<span class="text-xs font-semibold text-slate-800 truncate">{stage || 'กำลังประมวลผล...'}</span>
			<span class="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white border border-slate-200 text-[10px] font-mono text-slate-600">
				<Sparkles class="size-2.5 text-amber-500" />
				{provider}
			</span>
		</div>

		<div class="flex items-center gap-2 shrink-0">
			<span class="inline-flex items-center gap-1 text-[11px] font-mono text-slate-500 tabular-nums px-2 py-0.5 rounded-full bg-white border border-slate-200">
				<Clock class="size-3 text-slate-400" />
				{elapsedText}
			</span>

			{#if onCancel && taskId}
				<button
					type="button"
					disabled={isCancelling}
					onclick={onCancel}
					class="tactile-btn inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 disabled:opacity-50 cursor-pointer"
				>
					<Square class="size-3 fill-current" />
					<span>{isCancelling ? 'Stopping...' : 'Stop'}</span>
				</button>
			{/if}
		</div>
	</div>

	<div class="p-4 space-y-3 max-h-[340px] overflow-y-auto bg-white">
		{#if thinkingStream}
			<div class="rounded-xl border border-violet-200/80 bg-violet-50/50 overflow-hidden">
				<button
					type="button"
					onclick={() => (showThinking = !showThinking)}
					class="w-full px-3.5 py-2 flex items-center justify-between text-xs text-violet-800 hover:bg-violet-100/50 transition-colors cursor-pointer"
				>
					<span class="flex items-center gap-1.5 font-medium">
						<Brain class="size-3.5 text-violet-600" />
						Live Reasoning ({thinkingStream.length.toLocaleString()} chars)
					</span>
					<span class="text-[11px] text-violet-600">{showThinking ? 'Hide' : 'Show'}</span>
				</button>
				{#if showThinking}
					<div
						bind:this={thinkingBoxEl}
						transition:slide={{ duration: 160 }}
						class="px-3.5 pb-3 text-[13px] font-mono text-violet-950/85 whitespace-pre-wrap leading-relaxed max-h-56 overflow-y-auto"
					>
						{thinkingStream.slice(-3600)}<span class="inline-block w-1.5 h-3.5 bg-violet-500 align-middle ml-0.5 animate-cursor-blink"></span>
					</div>
				{/if}
			</div>
		{/if}

		{#if contentStream}
			<div class="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
				<div class="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-emerald-700 mb-1.5 font-semibold">
					<Terminal class="size-3" />
					<span>Live Output</span>
				</div>
				<pre
					bind:this={contentBoxEl}
					class="text-[13.5px] font-mono text-slate-800 whitespace-pre-wrap leading-relaxed break-words max-h-64 overflow-y-auto"
				>{contentStream.slice(-4000)}<span class="inline-block w-1.5 h-3.5 bg-emerald-600 align-middle ml-0.5 animate-cursor-blink"></span></pre>
			</div>
		{:else if !thinkingStream}
			<div class="space-y-2.5 py-2">
				<div class="h-3.5 w-3/4 rounded-md animate-shimmer"></div>
				<div class="h-3.5 w-1/2 rounded-md animate-shimmer"></div>
				<div class="h-3.5 w-5/6 rounded-md animate-shimmer"></div>
			</div>
		{/if}
	</div>
</div>
