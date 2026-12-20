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

	$effect(() => {
		const timer = setInterval(() => {
			now = Date.now();
		}, 1000);
		return () => clearInterval(timer);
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
	class="rounded-xl border border-amber-500/30 bg-zinc-950/95 shadow-lg shadow-amber-950/10 overflow-hidden"
>
	<!-- Top live header -->
	<div class="px-4 py-2.5 border-b border-zinc-800/80 bg-zinc-900/60 flex items-center justify-between gap-3 flex-wrap">
		<div class="flex items-center gap-2.5 min-w-0">
			<span class="relative flex size-2.5 shrink-0">
				<span class="animate-radar absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
				<span class="relative inline-flex rounded-full size-2.5 bg-amber-400"></span>
			</span>
			<span class="text-xs font-medium text-zinc-100 truncate">{stage || 'Processing task...'}</span>
			<span class="hidden sm:inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-zinc-800/90 border border-zinc-700/70 text-[10px] font-mono text-zinc-300">
				<Sparkles class="size-2.5 text-amber-400" />
				{provider}
			</span>
		</div>

		<div class="flex items-center gap-2 shrink-0">
			<span class="inline-flex items-center gap-1 text-[11px] font-mono text-zinc-400 tabular-nums px-2 py-0.5 rounded bg-zinc-900 border border-zinc-800">
				<Clock class="size-3 text-zinc-500" />
				{elapsedText}
			</span>

			{#if onCancel && taskId}
				<button
					type="button"
					disabled={isCancelling}
					onclick={onCancel}
					class="tactile-btn inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium border border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 disabled:opacity-50 cursor-pointer"
					title="หยุดการทำงานของ task นี้ทันที"
				>
					<Square class="size-3 fill-current" />
					<span>{isCancelling ? 'Stopping...' : 'Stop'}</span>
				</button>
			{/if}
		</div>
	</div>

	<!-- Live Streaming Body -->
	<div class="p-3.5 space-y-2.5 max-h-[340px] overflow-y-auto font-mono text-xs">
		{#if thinkingStream}
			<div class="rounded-lg border border-violet-500/20 bg-violet-950/15 overflow-hidden">
				<button
					type="button"
					onclick={() => (showThinking = !showThinking)}
					class="w-full px-3 py-1.5 flex items-center justify-between text-[11px] text-violet-300 hover:bg-violet-500/10 transition-colors cursor-pointer"
				>
					<span class="flex items-center gap-1.5 font-medium">
						<Brain class="size-3.5 text-violet-400" />
						Live Reasoning Stream ({thinkingStream.length.toLocaleString()} chars)
					</span>
					<span class="text-[10px] text-violet-400/80">{showThinking ? 'Hide' : 'Show'}</span>
				</button>
				{#if showThinking}
					<div transition:slide={{ duration: 160 }} class="px-3 pb-2.5 text-[11px] text-violet-200/80 whitespace-pre-wrap leading-relaxed max-h-36 overflow-y-auto">
						{thinkingStream.slice(-1800)}<span class="inline-block w-1.5 h-3.5 bg-violet-400 align-middle ml-0.5 animate-cursor-blink"></span>
					</div>
				{/if}
			</div>
		{/if}

		{#if contentStream}
			<div class="rounded-lg border border-zinc-800/90 bg-zinc-900/50 p-3">
				<div class="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-emerald-400 mb-1.5 font-semibold">
					<Terminal class="size-3" />
					<span>Live Output Stream</span>
				</div>
				<pre class="text-[11px] text-zinc-200 whitespace-pre-wrap leading-relaxed break-words">{contentStream.slice(-2600)}<span class="inline-block w-1.5 h-3.5 bg-emerald-400 align-middle ml-0.5 animate-cursor-blink"></span></pre>
			</div>
		{:else if !thinkingStream}
			<div class="space-y-2 py-2">
				<div class="h-3 w-3/4 rounded animate-shimmer"></div>
				<div class="h-3 w-1/2 rounded animate-shimmer"></div>
				<div class="h-3 w-5/6 rounded animate-shimmer"></div>
			</div>
		{/if}
	</div>
</div>
