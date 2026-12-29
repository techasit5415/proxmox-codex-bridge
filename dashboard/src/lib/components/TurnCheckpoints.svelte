<script lang="ts">
	import type { TaskRecord } from '../types';
	import { fmtTokens, getNetTokens } from '../types';

	interface Props {
		sessionThread: TaskRecord[];
		onJump: (turnNumber: number) => void;
	}

	let { sessionThread, onJump }: Props = $props();

	function summarizePrompt(text: string): string {
		const clean = (text || '').replace(/\s+/g, ' ').trim();
		if (!clean) return '(ไม่มีข้อความ)';
		return clean.length > 140 ? `${clean.slice(0, 140)}…` : clean;
	}
</script>

{#if sessionThread.length > 1}
	<nav
		aria-label="Turn checkpoints"
		class="hidden sm:flex flex-col items-center gap-1.5 absolute right-3 top-1/2 -translate-y-1/2 z-20 p-1 rounded-full bg-white/95 border border-slate-200 shadow-xs backdrop-blur-xs"
	>
		{#each sessionThread as turn, idx (turn.id)}
			{@const turnNum = idx + 1}
			<div class="group relative flex items-center">
				<button
					type="button"
					onclick={() => onJump(turnNum)}
					class="size-5 rounded-full text-[10px] font-mono font-medium flex items-center justify-center border transition-colors cursor-pointer {turnNum === sessionThread.length
						? 'bg-slate-900 text-white border-slate-900'
						: 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-900 hover:text-white hover:border-slate-900'}"
					aria-label={`Jump to turn ${turnNum}`}
				>
					{turnNum}
				</button>

				<!-- Hover / Focus Overlay showing what this checkpoint asked -->
				<div
					role="tooltip"
					class="pointer-events-none opacity-0 invisible group-hover:opacity-100 group-hover:visible group-focus-within:opacity-100 group-focus-within:visible transition-opacity duration-150 absolute right-full mr-2.5 top-1/2 -translate-y-1/2 w-64 rounded-xl border border-slate-200 bg-white shadow-lg p-2.5 text-left"
				>
					<div class="flex items-center justify-between gap-2 text-[10px] font-mono text-slate-400 mb-1">
						<span class="font-medium text-slate-700">Checkpoint {turnNum}</span>
						<span class="truncate">{turn.provider || 'Agent'}</span>
					</div>
					<p class="text-xs text-slate-800 leading-snug line-clamp-3 break-words">
						{summarizePrompt(turn.prompt)}
					</p>
					<div class="mt-1.5 pt-1 border-t border-slate-100 flex items-center justify-between text-[10px] font-mono text-slate-400">
						<span>คลิกเพื่อกระโดดไปคำถามนี้</span>
						<span>{fmtTokens(getNetTokens(turn.tokens))} net</span>
					</div>
				</div>
			</div>
		{/each}
	</nav>
{/if}
