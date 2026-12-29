<script lang="ts">
	import type { TaskRecord } from '../types';
	import { fmtTokens, getNetTokens, extractThoughtAndBody } from '../types';
	import MarkdownRenderer from './MarkdownRenderer.svelte';
	import ImageLightbox from './ImageLightbox.svelte';

	interface Props {
		sessionThread: TaskRecord[];
	}

	let { sessionThread }: Props = $props();
	let lightboxUrl = $state<string | null>(null);
</script>

{#if sessionThread.length > 1}
	<div class="mb-5 space-y-3.5 pb-5 border-b border-slate-100">
		<div class="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
			<span>Session History ({sessionThread.length} turns)</span>
		</div>

		{#each sessionThread.slice(0, -1) as turn, idx (turn.id)}
			{@const turnParsed = extractThoughtAndBody(turn.logs || '')}
			<div id={`turn-checkpoint-${idx + 1}`} class="space-y-2 scroll-mt-4 animate-float-in">
				<!-- User Message Bubble -->
				<div class="flex justify-end">
					<div class="max-w-[85%] rounded-2xl rounded-tr-sm bg-indigo-50 border border-indigo-100 px-4 py-2.5 text-[14.5px] text-slate-900 whitespace-pre-wrap">
						<div class="text-[10px] font-mono text-indigo-500 mb-0.5">Turn {idx + 1} · You</div>
						{turn.prompt}
					</div>
				</div>

				<!-- Assistant Reply Bubble -->
				<div class="max-w-[95%] rounded-2xl rounded-tl-sm bg-slate-50/80 border border-slate-200/80 px-4 py-3 text-slate-800">
					<div class="flex items-center justify-between text-[10px] font-mono text-slate-400 mb-1">
						<span>{turn.provider}</span>
						<span>{fmtTokens(getNetTokens(turn.tokens))} net</span>
					</div>
					<MarkdownRenderer content={turn.answer || turnParsed.body || '(No response body)'} class="text-[14.5px]" />

					{#if turn.generatedImages && turn.generatedImages.length > 0}
						<div class="mt-2.5 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
							{#each turn.generatedImages as imgUrl (imgUrl)}
								<button
									type="button"
									onclick={() => (lightboxUrl = imgUrl)}
									class="block rounded-xl border border-slate-200 bg-white p-1.5 hover:border-indigo-300 transition-colors cursor-zoom-in"
								>
									<img src={imgUrl} alt="Generated" loading="lazy" class="max-h-60 w-auto mx-auto rounded-lg object-contain" />
								</button>
							{/each}
						</div>
					{/if}
				</div>
			</div>
		{/each}

		{#if sessionThread.at(-1)?.prompt}
			<div id={`turn-checkpoint-${sessionThread.length}`} class="flex justify-end pt-1 scroll-mt-4">
				<div class="max-w-[85%] rounded-2xl rounded-tr-sm bg-indigo-600 text-white px-4 py-2.5 text-[14.5px] whitespace-pre-wrap shadow-xs">
					<div class="text-[10px] font-mono text-indigo-200 mb-0.5">Turn {sessionThread.length} · You</div>
					{sessionThread.at(-1)?.prompt}
				</div>
			</div>
		{/if}
	</div>
{/if}

{#if lightboxUrl}
	<ImageLightbox images={[lightboxUrl]} onClose={() => (lightboxUrl = null)} />
{/if}
