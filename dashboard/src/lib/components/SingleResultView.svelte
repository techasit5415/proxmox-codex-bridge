<script lang="ts">
	import { ChevronRight, Download, ExternalLink, Image as ImageIcon } from 'lucide-svelte';
	import type { TaskResult } from '../types';
	import { fmtTokenBadge, extractThoughtAndBody } from '../types';
	import ChainOfThought from './ChainOfThought.svelte';
	import DiffViewer from './DiffViewer.svelte';
	import MarkdownRenderer from './MarkdownRenderer.svelte';
	import ImageLightbox from './ImageLightbox.svelte';

	interface Props {
		result: TaskResult;
		onViewDiffTab: () => void;
	}

	let { result, onViewDiffTab }: Props = $props();

	let parsed = $derived(extractThoughtAndBody(result.logs || ''));
	let isDS = $derived(Boolean(result.provider?.includes('DeepSeek') || result.provider?.includes('KMITL')));
	let lightboxIndex = $state<number | null>(null);
	let ctxRemainingPct = $derived.by(() => {
		const p = (result.provider || '').toLowerCase();
		if (isDS || p.includes('ollama') || p.includes('qwen') || p.includes('llama') || p.includes('windows pc')) return null;
		const total = result.tokens?.total_tokens || 0;
		if (total <= 0) return null;
		const limit = p.includes('gemini') ? 1_000_000 : 200_000;
		return Math.max(0, Math.round(100 - Math.min(100, (total / limit) * 100)));
	});
</script>

<div class="flex flex-col gap-4 font-sans animate-float-in">
	<!-- Clean Model Meta Strip -->
	<div class="px-3.5 py-2.5 rounded-xl border {isDS ? 'bg-violet-50/70 border-violet-200/80 text-violet-900' : 'bg-slate-50 border-slate-200/80 text-slate-800'} flex items-center justify-between gap-2 flex-wrap text-xs">
		<div class="flex items-center gap-2 min-w-0">
			<span class="size-2 rounded-full {isDS ? 'bg-violet-500' : 'bg-emerald-500'} shrink-0"></span>
			<span class="font-semibold truncate">{result.provider || 'Codex'}</span>
			{#if result.branch}
				<span class="text-[11px] px-2 py-0.5 rounded-md font-mono truncate max-w-[220px] {isDS ? 'bg-white/80 text-violet-700 border border-violet-200/70' : 'bg-white text-slate-500 border border-slate-200'}">
					{result.branch}
				</span>
			{/if}
		</div>
		{#if result.tokens?.total_tokens}
			<span class="text-[11px] font-mono {isDS ? 'text-violet-700' : 'text-emerald-700'} shrink-0 flex items-center gap-1.5">
				<span>{fmtTokenBadge(result.tokens)}</span>
				{#if ctxRemainingPct !== null}
					<span class="px-1.5 py-0.5 rounded-md border text-[10px] font-semibold {ctxRemainingPct >= 50 ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : ctxRemainingPct >= 20 ? 'bg-amber-50 border-amber-200 text-amber-700' : 'bg-rose-50 border-rose-200 text-rose-700'}">
						Ctx เหลือ {ctxRemainingPct}%
					</span>
				{/if}
			</span>
		{/if}
	</div>

	<!-- Model Thinking (Collapsible) -->
	{#if parsed.thoughts}
		<ChainOfThought thoughts={parsed.thoughts} defaultExpanded={false} />
	{/if}

	<!-- Editorial Response Body -->
	<div class="rounded-2xl border border-slate-200/80 bg-white p-5 flex flex-col gap-3 shadow-2xs">
		<div class="flex items-center justify-between text-xs pb-2.5 border-b border-slate-100">
			<span class="font-semibold text-slate-900 flex items-center gap-2">
				<span class="size-2 rounded-full bg-emerald-500"></span>
				<span>คำตอบและการวิเคราะห์</span>
			</span>
			{#if result.diff && result.diff !== '(No tracked files modified)' && result.diff !== '(No files modified)'}
				<button
					type="button"
					onclick={onViewDiffTab}
					class="tactile-btn text-[11px] px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200/80 text-slate-700 flex items-center gap-1 font-medium cursor-pointer"
				>
					<span>View Git Diff</span>
					<ChevronRight class="size-3 text-slate-400" />
				</button>
			{/if}
		</div>

		{#if result.answer || parsed.body}
			<MarkdownRenderer content={result.answer || parsed.body} />
		{:else}
			<div class="text-slate-400 italic py-2 text-xs">No response body recorded.</div>
		{/if}

		{#if result.generatedImages && result.generatedImages.length > 0}
			<div class="mt-3 pt-3.5 border-t border-slate-100 space-y-2.5">
				<div class="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
					<ImageIcon class="size-3.5 text-indigo-600" />
					<span>ภาพที่สร้างขึ้น ({result.generatedImages.length})</span>
				</div>
				<div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
					{#each result.generatedImages as imgUrl, idx (imgUrl)}
						{@const fileName = decodeURIComponent((imgUrl.split('path=')[1] || imgUrl.split('/').pop() || 'image')).split('/').pop()}
						<div class="rounded-xl border border-slate-200 bg-slate-50/70 overflow-hidden flex flex-col">
							<button
								type="button"
								onclick={() => (lightboxIndex = idx)}
								class="block w-full bg-white p-2 flex items-center justify-center cursor-zoom-in hover:opacity-95 transition-opacity"
								title="คลิกเพื่อขยายดูเต็มจอ"
							>
								<img
									src={imgUrl}
									alt={fileName}
									loading="lazy"
									class="max-h-72 w-auto rounded-lg object-contain"
								/>
							</button>
							<div class="px-3 py-2 border-t border-slate-200/70 flex items-center justify-between gap-2 text-[11px]">
								<span class="font-mono text-slate-600 truncate" title={fileName}>{fileName}</span>
								<div class="flex items-center gap-1.5 shrink-0">
									<a
										href={imgUrl}
										target="_blank"
										rel="noreferrer"
										data-sveltekit-reload
										class="p-1 rounded-md hover:bg-slate-200/70 text-slate-500 hover:text-slate-800"
										title="เปิดภาพเต็ม"
									>
										<ExternalLink class="size-3" />
									</a>
									<a
										href={imgUrl}
										download={fileName}
										data-sveltekit-reload
										class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-900 hover:bg-slate-800 text-white font-medium"
									>
										<Download class="size-3" />
										<span>โหลด</span>
									</a>
								</div>
							</div>
						</div>
					{/each}
				</div>
				{#if lightboxIndex !== null}
					<ImageLightbox
						images={result.generatedImages}
						initialIndex={lightboxIndex}
						onClose={() => (lightboxIndex = null)}
					/>
				{/if}
			</div>
		{/if}
	</div>

	{#if result.diff}
		<DiffViewer diff={result.diff} branch={result.branch} providerColor={isDS ? 'violet' : 'emerald'} collapsible={true} />
	{/if}
</div>
