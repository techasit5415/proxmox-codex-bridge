<script lang="ts">
	import { fly, slide } from 'svelte/transition';
	import { cubicOut } from 'svelte/easing';
	import { Square, Sparkles, Brain, Terminal, Clock } from 'lucide-svelte';

	interface AgentStreamState {
		thinking: string;
		content: string;
		lastAt: number;
	}

	interface Props {
		taskId: string | null;
		stage: string;
		provider: string;
		thinkingStream: string;
		contentStream: string;
		agentStreams?: Record<string, AgentStreamState>;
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
		agentStreams = {},
		startedAt,
		isCancelling = false,
		onCancel
	}: Props = $props();

	let now = $state(Date.now());
	let showThinking = $state(true);
	let selectedAgent = $state<string>('all');
	let thinkingBoxEl = $state<HTMLDivElement | null>(null);
	let contentBoxEl = $state<HTMLPreElement | null>(null);
	let stickThinking = $state(true);
	let stickContent = $state(true);

	let agentIds = $derived(Object.keys(agentStreams));
	let visibleThinking = $derived(
		selectedAgent !== 'all' && agentStreams[selectedAgent]
			? agentStreams[selectedAgent].thinking
			: thinkingStream
	);
	let visibleContent = $derived(
		selectedAgent !== 'all' && agentStreams[selectedAgent]
			? agentStreams[selectedAgent].content
			: contentStream
	);

	function formatAgentLabel(id: string): string {
		const lower = id.toLowerCase();
		if (lower === 'codex') return 'Codex';
		if (lower.includes('deepseek')) return 'DeepSeek';
		if (lower.includes('minimax')) return 'MiniMax';
		return id.split(/[:/]/).pop() || id;
	}

	function handleThinkingScroll() {
		if (!thinkingBoxEl) return;
		stickThinking = thinkingBoxEl.scrollHeight - thinkingBoxEl.scrollTop - thinkingBoxEl.clientHeight < 48;
	}

	function handleContentScroll() {
		if (!contentBoxEl) return;
		stickContent = contentBoxEl.scrollHeight - contentBoxEl.scrollTop - contentBoxEl.clientHeight < 48;
	}

	$effect(() => {
		const timer = setInterval(() => {
			now = Date.now();
		}, 1000);
		return () => clearInterval(timer);
	});

	$effect(() => {
		if (visibleThinking && thinkingBoxEl && stickThinking) {
			thinkingBoxEl.scrollTop = thinkingBoxEl.scrollHeight;
		}
	});

	$effect(() => {
		if (visibleContent && contentBoxEl && stickContent) {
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

	<div class="p-4 space-y-3 bg-white">
		{#if agentIds.length > 1}
			<div class="flex items-center gap-1.5 flex-wrap pb-2 border-b border-slate-100">
				<button
					type="button"
					onclick={() => (selectedAgent = 'all')}
					class="px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer {selectedAgent === 'all' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}"
				>
					All ({agentIds.length})
				</button>
				{#each agentIds as id (id)}
					{@const s = agentStreams[id]}
					{@const isRecent = now - (s?.lastAt || 0) < 4000}
					{@const totalChars = (s?.thinking.length || 0) + (s?.content.length || 0)}
					<button
						type="button"
						onclick={() => (selectedAgent = id)}
						class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer {selectedAgent === id ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}"
					>
						<span class="size-1.5 rounded-full {isRecent ? 'bg-emerald-500' : 'bg-slate-300'}"></span>
						<span>{formatAgentLabel(id)}</span>
						<span class="font-mono text-[10px] opacity-70">{totalChars.toLocaleString()}</span>
					</button>
				{/each}
			</div>
		{/if}

		{#if visibleThinking}
			<div class="rounded-xl border border-violet-200/80 bg-violet-50/50 overflow-hidden">
				<button
					type="button"
					onclick={() => (showThinking = !showThinking)}
					class="w-full px-3.5 py-2 flex items-center justify-between text-xs text-violet-800 hover:bg-violet-100/50 transition-colors cursor-pointer"
				>
					<span class="flex items-center gap-1.5 font-medium">
						<Brain class="size-3.5 text-violet-600" />
						Live Reasoning ({visibleThinking.length.toLocaleString()} chars)
					</span>
					<span class="text-[11px] text-violet-600">{showThinking ? 'Hide' : 'Show'}</span>
				</button>
				{#if showThinking}
					<div
						bind:this={thinkingBoxEl}
						onscroll={handleThinkingScroll}
						transition:slide={{ duration: 160 }}
						class="px-3.5 pb-3 text-[13px] font-mono text-violet-950/85 whitespace-pre-wrap leading-relaxed max-h-64 overflow-y-auto overscroll-contain"
					>
						{visibleThinking.slice(-3600)}<span class="inline-block w-1.5 h-3.5 bg-violet-500 align-middle ml-0.5 animate-cursor-blink"></span>
					</div>
				{/if}
			</div>
		{/if}

		{#if visibleContent}
			<div class="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
				<div class="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-emerald-700 mb-1.5 font-semibold">
					<Terminal class="size-3" />
					<span>Live Output{selectedAgent !== 'all' ? ` · ${formatAgentLabel(selectedAgent)}` : ''}</span>
				</div>
				<pre
					bind:this={contentBoxEl}
					onscroll={handleContentScroll}
					class="text-[13.5px] font-mono text-slate-800 whitespace-pre-wrap leading-relaxed break-words max-h-72 overflow-y-auto overscroll-contain"
				>{visibleContent.slice(-4000)}<span class="inline-block w-1.5 h-3.5 bg-emerald-600 align-middle ml-0.5 animate-cursor-blink"></span></pre>
			</div>
		{:else if !visibleThinking}
			<div class="space-y-2.5 py-2">
				<div class="h-3.5 w-3/4 rounded-md animate-shimmer"></div>
				<div class="h-3.5 w-1/2 rounded-md animate-shimmer"></div>
				<div class="h-3.5 w-5/6 rounded-md animate-shimmer"></div>
			</div>
		{/if}
	</div>
</div>
