<script lang="ts">
	import { slide } from 'svelte/transition';
	import { Plus, GitBranch, Trash2, ChevronDown, ChevronRight, FolderGit2, Folder, FolderOpen, X, Check } from 'lucide-svelte';
	import type { WorkspaceDetails } from '../types';

	interface Props {
		workspaces: string[];
		activeWs: string;
		wsDetails: WorkspaceDetails | null;
		isLoading?: boolean;
		onSelectWorkspace: (ws: string) => void;
		onOpenClone: () => void;
		onDeleteWorkspace?: (ws: string) => void;
		onCleanTempWorkspaces?: () => void;
	}

	let {
		workspaces,
		activeWs,
		wsDetails,
		isLoading = false,
		onSelectWorkspace,
		onOpenClone,
		onDeleteWorkspace,
		onCleanTempWorkspaces
	}: Props = $props();

	let showTempFolders = $state<boolean>(false);

	let projectWorkspaces = $derived(workspaces.filter((w) => !w.startsWith('temp-')));
	let tempWorkspaces = $derived(workspaces.filter((w) => w.startsWith('temp-')));
	let tempCount = $derived(tempWorkspaces.length);

	let isWorkspaceActive = $derived(Boolean(activeWs && activeWs !== 'all' && activeWs !== 'auto-temp'));
	let isTempSelected = $derived(Boolean(activeWs && activeWs.startsWith('temp-')));

	function formatTempName(ws: string): string {
		return ws.replace(/^temp-/, '').replace(/-[a-z0-9]{4}$/i, '');
	}

	function handleToggleWorkspace(ws: string) {
		if (activeWs === ws) {
			onSelectWorkspace('all');
		} else {
			onSelectWorkspace(ws);
		}
	}
</script>

<div class="surface-card rounded-2xl p-3.5 flex flex-col gap-2.5">
	<!-- Section Header -->
	<div class="flex items-center justify-between text-xs px-0.5">
		<div class="flex items-center gap-1.5">
			<FolderGit2 class="size-3.5 text-slate-400" strokeWidth={1.75} />
			<span class="font-semibold text-slate-800">Workspaces</span>
			<span class="text-[11px] font-mono text-slate-400">{projectWorkspaces.length}</span>
		</div>

		<div class="flex items-center gap-1.5">
			{#if isWorkspaceActive}
				<button
					type="button"
					onclick={() => onSelectWorkspace('all')}
					class="tactile-btn text-[11px] px-1.5 py-0.5 rounded-md text-slate-500 hover:text-slate-800 hover:bg-slate-100 cursor-pointer flex items-center gap-0.5"
					title="Untick current workspace"
				>
					<X class="size-3" strokeWidth={1.75} />
					<span>Clear</span>
				</button>
			{/if}
			<button
				type="button"
				onclick={onOpenClone}
				class="tactile-btn text-[11px] px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white shadow-2xs flex items-center gap-1 cursor-pointer font-medium"
				title="Clone repository from GitHub"
			>
				<Plus class="size-3" strokeWidth={2} />
				<span>Clone</span>
			</button>
		</div>
	</div>

	<!-- Workspaces List -->
	<div class="flex flex-col gap-1">
		{#each projectWorkspaces as ws (ws)}
			{@const isActive = ws === activeWs}
			<div class="group relative flex items-center">
				<button
					type="button"
					onclick={() => handleToggleWorkspace(ws)}
					class="tactile-btn w-full text-left px-2.5 py-2 rounded-xl text-xs font-mono flex items-center justify-between cursor-pointer pr-8 {isActive ? 'bg-indigo-50/90 text-indigo-700 border border-indigo-200/80 font-medium shadow-2xs' : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 border border-transparent'}"
					title={isActive ? 'Click to untick' : `Click to select ${ws}`}
				>
					<span class="truncate flex items-center gap-2">
						<Folder class="size-3.5 {isActive ? 'text-indigo-500' : 'text-slate-400'} shrink-0" strokeWidth={1.75} />
						<span class="truncate">{ws}</span>
					</span>

					{#if isActive}
						<Check class="size-3.5 text-indigo-600 shrink-0" strokeWidth={2.25} />
					{/if}
				</button>

				<div class="absolute right-1.5 flex items-center gap-0.5">
					{#if onDeleteWorkspace && ws === 'demo-project'}
						<button
							type="button"
							onclick={(e) => {
								e.stopPropagation();
								onDeleteWorkspace(ws);
							}}
							title="Delete workspace"
							class="opacity-0 group-hover:opacity-100 p-1 rounded-md hover:bg-rose-50 text-slate-400 hover:text-rose-600 transition-colors cursor-pointer"
						>
							<Trash2 class="size-3" strokeWidth={1.75} />
						</button>
					{/if}
				</div>
			</div>
		{:else}
			{#if isLoading}
				<div class="flex flex-col gap-1.5 py-1" aria-label="Loading workspaces">
					{#each [0, 1, 2] as idx (idx)}
						<div class="px-2.5 py-2 rounded-xl flex items-center gap-2 border border-transparent">
							<span class="size-3.5 rounded bg-slate-200 shrink-0"></span>
							<span class="h-3 rounded bg-slate-200 {idx === 0 ? 'w-28' : idx === 1 ? 'w-36' : 'w-24'}"></span>
						</div>
					{/each}
				</div>
			{:else}
				<div class="text-[11px] text-slate-400 py-3 text-center">No workspaces found</div>
			{/if}
		{/each}
	</div>

	<!-- Collapsible Temp Workspaces -->
	{#if tempCount > 0}
		<div class="border-t border-slate-100 pt-2.5 flex flex-col gap-1.5">
			<div class="flex items-center justify-between text-xs px-0.5">
				<button
					type="button"
					onclick={() => (showTempFolders = !showTempFolders)}
					class="flex items-center gap-1.5 text-[11px] text-slate-500 hover:text-slate-800 transition-colors cursor-pointer font-medium"
				>
					{#if showTempFolders || isTempSelected}
						<ChevronDown class="size-3 text-slate-400" strokeWidth={1.75} />
					{:else}
						<ChevronRight class="size-3 text-slate-400" strokeWidth={1.75} />
					{/if}
					<span>Temporary runs</span>
					<span class="text-[10px] px-1.5 py-0.2 rounded-full bg-slate-100 text-slate-500 font-mono">
						{tempCount}
					</span>
				</button>

				{#if onCleanTempWorkspaces}
					<button
						type="button"
						onclick={onCleanTempWorkspaces}
						title="Clean all temporary workspaces"
						class="p-1 rounded-md hover:bg-rose-50 text-slate-400 hover:text-rose-600 cursor-pointer transition-colors"
					>
						<Trash2 class="size-3" strokeWidth={1.75} />
					</button>
				{/if}
			</div>

			{#if showTempFolders || isTempSelected}
				<div
					transition:slide={{ duration: 160 }}
					class="flex flex-col gap-0.5 max-h-36 overflow-y-auto pr-1 pl-2 border-l-2 border-slate-100"
				>
					{#each tempWorkspaces as ws (ws)}
						{@const isTempActive = ws === activeWs}
						<div class="group relative flex items-center">
							<button
								type="button"
								onclick={() => handleToggleWorkspace(ws)}
								title={isTempActive ? 'Click to untick' : ws}
								class="w-full text-left px-2 py-1 rounded-lg text-[11px] font-mono transition-colors flex items-center justify-between cursor-pointer pr-6 {isTempActive ? 'bg-indigo-50 text-indigo-700 font-medium' : 'text-slate-500 hover:bg-slate-50 hover:text-slate-800'}"
							>
								<span class="truncate flex items-center gap-1.5">
									<FolderOpen class="size-3 text-slate-400 shrink-0" strokeWidth={1.5} />
									<span class="truncate">{formatTempName(ws)}</span>
								</span>
							</button>

							{#if onDeleteWorkspace}
								<button
									type="button"
									onclick={(e) => {
										e.stopPropagation();
										onDeleteWorkspace(ws);
									}}
									title="Delete temp workspace"
									class="absolute right-1 opacity-0 group-hover:opacity-100 p-0.5 rounded hover:bg-rose-50 text-slate-400 hover:text-rose-600 transition-colors cursor-pointer"
								>
									<Trash2 class="size-2.5" strokeWidth={1.75} />
								</button>
							{/if}
						</div>
					{/each}
				</div>
			{/if}
		</div>
	{/if}

	<!-- Active Project Git Status Footer -->
	{#if wsDetails && isWorkspaceActive}
		<div class="pt-2.5 border-t border-slate-100 flex items-center justify-between text-[11px] font-mono text-slate-500">
			<div class="flex items-center gap-1.5 truncate">
				<GitBranch class="size-3 text-emerald-600 shrink-0" strokeWidth={1.75} />
				<span class="text-slate-700 font-medium truncate">{wsDetails.branch}</span>
				<span class="text-slate-300">·</span>
				<span>{wsDetails.files.length} files</span>
			</div>
			<span class="text-[10px] px-1.5 py-0.5 rounded-md border border-slate-200 bg-slate-50 text-slate-600">
				{wsDetails.statusSummary}
			</span>
		</div>
	{/if}
</div>
