<script lang="ts">
	import { fade, scale } from 'svelte/transition';
	import { cubicOut } from 'svelte/easing';

	interface Props {
		open: boolean;
		onClose: () => void;
		onClone: (repoUrl: string, folderName: string) => Promise<void>;
		isCloning: boolean;
	}

	let { open, onClose, onClone, isCloning }: Props = $props();

	let cloneUrl = $state<string>('');
	let cloneFolder = $state<string>('');

	function handleFormSubmit() {
		if (!cloneUrl.trim() || isCloning) return;
		onClone(cloneUrl.trim(), cloneFolder.trim());
	}
</script>

{#if open}
	<div
		transition:fade={{ duration: 150 }}
		class="fixed inset-0 bg-slate-900/35 backdrop-blur-xs z-50 flex items-center justify-center p-4"
	>
		<div
			transition:scale={{ start: 0.96, duration: 200, easing: cubicOut }}
			class="bg-white border border-slate-200 rounded-2xl max-w-sm w-full p-5 flex flex-col gap-4 shadow-2xl text-xs"
		>
			<div class="flex items-center justify-between">
				<span class="font-semibold text-sm text-slate-900">Clone Repository</span>
				<button type="button" onclick={onClose} class="text-slate-400 hover:text-slate-700 text-base cursor-pointer">&times;</button>
			</div>

			<div class="flex flex-col gap-3">
				<div>
					<label for="clone-url-field" class="text-slate-600 font-medium block mb-1 text-[11px]">Git URL</label>
					<input
						id="clone-url-field"
						type="text"
						bind:value={cloneUrl}
						placeholder="https://github.com/..."
						class="w-full px-3 py-2 bg-slate-50 focus:bg-white border border-slate-200 focus:border-slate-400 rounded-xl text-xs font-mono text-slate-800 focus:outline-none"
					/>
				</div>
				<div>
					<label for="clone-target-folder" class="text-slate-600 font-medium block mb-1 text-[11px]">Folder (optional)</label>
					<input
						id="clone-target-folder"
						type="text"
						bind:value={cloneFolder}
						placeholder="folder-name"
						class="w-full px-3 py-2 bg-slate-50 focus:bg-white border border-slate-200 focus:border-slate-400 rounded-xl text-xs font-mono text-slate-800 focus:outline-none"
					/>
				</div>
			</div>

			<div class="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
				<button
					type="button"
					onclick={onClose}
					class="tactile-btn px-3 py-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 cursor-pointer"
				>
					Cancel
				</button>
				<button
					type="button"
					onclick={handleFormSubmit}
					disabled={isCloning || !cloneUrl.trim()}
					class="tactile-btn px-4 py-1.5 bg-slate-900 hover:bg-slate-800 text-white font-medium rounded-xl cursor-pointer disabled:opacity-40"
				>
					{isCloning ? 'Cloning...' : 'Clone'}
				</button>
			</div>
		</div>
	</div>
{/if}
