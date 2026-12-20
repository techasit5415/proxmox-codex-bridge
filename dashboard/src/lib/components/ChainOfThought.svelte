<script lang="ts">
	import { slide } from 'svelte/transition';
	import { Brain, ChevronDown, ChevronRight } from 'lucide-svelte';

	interface Props {
		thoughts: string;
		defaultExpanded?: boolean;
	}

	let { thoughts, defaultExpanded = false }: Props = $props();
	let expanded = $state<boolean>(false);
	$effect.pre(() => {
		expanded = defaultExpanded;
	});
</script>

{#if thoughts}
	<div class="rounded-xl border border-violet-200/80 bg-violet-50/50 p-3 flex flex-col gap-2">
		<button
			type="button"
			onclick={() => (expanded = !expanded)}
			class="flex items-center justify-between text-violet-800 text-xs font-semibold cursor-pointer select-none"
		>
			<div class="flex items-center gap-2">
				<Brain class="size-4 text-violet-600" strokeWidth={1.75} />
				<span>Chain of Thought (กระบวนการคิด)</span>
				<span class="text-[10px] px-2 py-0.5 rounded-full bg-white text-violet-600 border border-violet-200/80 font-mono font-medium">
					{thoughts.length.toLocaleString()} chars
				</span>
			</div>
			<div class="flex items-center gap-1 text-[11px] text-violet-600 font-medium">
				<span>{expanded ? 'ซ่อน' : 'ดูขั้นตอนคิด'}</span>
				{#if expanded}
					<ChevronDown class="size-3.5" />
				{:else}
					<ChevronRight class="size-3.5" />
				{/if}
			</div>
		</button>

		{#if expanded}
			<div
				transition:slide={{ duration: 180 }}
				class="pt-2.5 border-t border-violet-200/60 text-violet-950/80 whitespace-pre-wrap leading-relaxed max-h-72 overflow-y-auto pr-1 font-mono text-[11.5px]"
			>
				{thoughts}
			</div>
		{/if}
	</div>
{/if}
