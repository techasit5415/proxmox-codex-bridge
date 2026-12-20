<script lang="ts">
	import { slide } from 'svelte/transition';
	import { CornerDownRight, X } from 'lucide-svelte';

	interface Props {
		parentTaskId: string;
		parentPrompt: string;
		onClear: () => void;
	}

	let { parentTaskId, parentPrompt, onClear }: Props = $props();
</script>

<div
	transition:slide={{ duration: 180 }}
	class="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg border border-sky-500/30 bg-sky-950/20 text-xs"
>
	<div class="flex items-center gap-2 min-w-0">
		<CornerDownRight class="size-3.5 text-sky-400 shrink-0" />
		<span class="text-sky-300 font-medium shrink-0">Follow-up thread:</span>
		<span class="text-zinc-300 truncate">{parentPrompt}</span>
		<span class="hidden sm:inline font-mono text-[10px] text-zinc-500 shrink-0">({parentTaskId.slice(0, 16)})</span>
	</div>
	<button
		type="button"
		onclick={onClear}
		class="tactile-btn p-1 rounded text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 cursor-pointer shrink-0"
		title="ยกเลิกโหมด Follow-up"
	>
		<X class="size-3.5" />
	</button>
</div>
