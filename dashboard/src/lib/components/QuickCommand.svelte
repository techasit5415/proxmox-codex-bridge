<script lang="ts">
	interface Props {
		activeWs: string;
		onRunCommand: (cmd: string) => Promise<void>;
		isRunning: boolean;
	}

	let { activeWs, onRunCommand, isRunning }: Props = $props();
	let cmd = $state<string>('');

	function handleRun() {
		if (!cmd.trim() || isRunning) return;
		const toRun = cmd;
		cmd = '';
		onRunCommand(toRun);
	}
</script>

<div class="surface-card rounded-2xl p-3.5 flex flex-col gap-2 animate-float-in">
	<div class="flex items-center justify-between text-[11px]">
		<span class="font-semibold text-slate-700">Quick Terminal Command</span>
		<span class="font-mono text-slate-400">{activeWs}</span>
	</div>
	<div class="flex gap-2">
		<input
			type="text"
			bind:value={cmd}
			placeholder="npm test, git status..."
			onkeydown={(e) => e.key === 'Enter' && handleRun()}
			class="w-full px-3 py-1.5 bg-slate-50 focus:bg-white border border-slate-200 focus:border-slate-400 rounded-xl text-xs font-mono text-slate-800 focus:outline-none placeholder:text-slate-400 transition-colors"
		/>
		<button
			type="button"
			onclick={handleRun}
			disabled={isRunning || !cmd.trim()}
			class="tactile-btn px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-400 text-xs rounded-xl font-medium text-white cursor-pointer"
		>
			{isRunning ? '...' : 'Run'}
		</button>
	</div>
</div>
