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
	class="flex items-center justify-between gap-2 px-3.5 py-2 rounded-xl border border-indigo-200 bg-indigo-50/80 text-xs shadow-2xs"
>
	<div class="flex items-center gap-2 min-w-0">
		<CornerDownRight class="size-3.5 text-indigo-600 shrink-0" />
		<span class="text-indigo-700 font-semibold shrink-0">Follow-up:</span>
		<span class="text-slate-700 truncate">{parentPrompt}</span>
		<span class="hidden sm:inline font-mono text-[10px] text-indigo-400 shrink-0">({parentTaskId.slice(0, 14)})</span>
	</div>
	<button
		type="button"
		onclick={onClear}
		class="tactile-btn p-1 rounded-md text-indigo-400 hover:text-indigo-700 hover:bg-indigo-100 cursor-pointer shrink-0"
		title="ยกเลิกโหมด Follow-up"
	>
		<X class="size-3.5" />
	</button>
</div>
