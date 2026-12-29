<script lang="ts">
	import { Play, RefreshCw, Clock, Plus, GitBranch, Folder, X, Paperclip, FileText, Image as ImageIcon, Terminal, Sparkles, Trash2 } from 'lucide-svelte';
	import { detectTaskType } from '../types';
	import type { AIModelConfig, TaskAttachmentInput } from '../types';
	import { BUILTIN_PRESETS, loadCustomPresets, saveCustomPresets, type PromptPreset } from '../presets';

	interface Props {
		prompt: string;
		branch: string;
		provider: string;
		attachments?: TaskAttachmentInput[];
		activeWs?: string;
		workspaces?: string[];
		models?: AIModelConfig[];
		selectedTaskId: string | null;
		isExecuting: boolean;
		showQuickCommand?: boolean;
		onToggleQuickCommand?: () => void;
		onExecute: () => void;
		onClearSelected: () => void;
		onSelectWorkspace?: (ws: string) => void;
	}

	let {
		prompt = $bindable(),
		branch = $bindable(),
		provider = $bindable(),
		attachments = $bindable([]),
		activeWs = 'all',
		workspaces = [],
		models = [],
		selectedTaskId,
		isExecuting,
		showQuickCommand = false,
		onToggleQuickCommand,
		onExecute,
		onClearSelected,
		onSelectWorkspace
	}: Props = $props();

	let showBranchInput = $state<boolean>(false);
	let isDraggingOver = $state<boolean>(false);
	let fileInputEl = $state<HTMLInputElement | null>(null);
	let kmitlModels = $state<Array<{ id: string; max_context?: number; size_mb?: number }>>([]);
	let restoredSavedProvider = $state<boolean>(false);
	let pasteNotice = $state<string>('');
	let showPresetsMenu = $state<boolean>(false);
	let customPresets = $state<PromptPreset[]>([]);
	let newPresetSlash = $state<string>('');
	let newPresetTitle = $state<string>('');
	let newPresetTemplate = $state<string>('');
	let slashSelectedIndex = $state<number>(0);

	$effect(() => {
		if (!restoredSavedProvider && typeof window !== 'undefined') {
			restoredSavedProvider = true;
			const saved = window.localStorage.getItem('pve_bridge_last_provider');
			if (saved) provider = saved;
			customPresets = loadCustomPresets();
		}
		fetch('/api/models/kmitl')
			.then((r) => r.json())
			.then((data) => {
				if (Array.isArray(data?.models)) {
					kmitlModels = data.models;
				}
			})
			.catch(() => {});
	});

	$effect(() => {
		if (restoredSavedProvider && typeof window !== 'undefined' && provider) {
			window.localStorage.setItem('pve_bridge_last_provider', provider);
		}
	});

	let activeModels = $derived(models.filter((m) => m.active));
	let projectWorkspaces = $derived(workspaces.filter((w) => !w.startsWith('temp-')));
	let isWorkspaceActive = $derived(Boolean(activeWs && activeWs !== 'all' && activeWs !== 'auto-temp'));
	let allPresets = $derived([...BUILTIN_PRESETS, ...customPresets]);

	let slashQuery = $derived.by(() => {
		const trimmed = prompt.trimStart();
		if (!trimmed.startsWith('/')) return null;
		const firstSpace = trimmed.search(/\s/);
		if (firstSpace !== -1) return null;
		return trimmed.toLowerCase();
	});

	let matchingPresets = $derived.by(() => {
		if (slashQuery === null) return [];
		return allPresets.filter(
			(p) =>
				p.slash.toLowerCase().startsWith(slashQuery) ||
				p.title.toLowerCase().includes(slashQuery.slice(1))
		);
	});

	function applyPreset(preset: PromptPreset) {
		prompt = preset.template;
		showPresetsMenu = false;
		slashSelectedIndex = 0;
	}

	function addCustomPreset() {
		const rawSlash = newPresetSlash.trim().replace(/\s+/g, '-');
		const slash = rawSlash.startsWith('/') ? rawSlash : `/${rawSlash}`;
		const title = newPresetTitle.trim();
		const template = newPresetTemplate.trim();
		if (!rawSlash || !title || !template) return;
		const next: PromptPreset[] = [
			...customPresets,
			{ id: `custom_${Date.now()}`, slash, title, description: 'Custom preset', template }
		];
		customPresets = next;
		saveCustomPresets(next);
		newPresetSlash = '';
		newPresetTitle = '';
		newPresetTemplate = '';
	}

	function removeCustomPreset(id: string) {
		const next = customPresets.filter((p) => p.id !== id);
		customPresets = next;
		saveCustomPresets(next);
	}

	function handleKeydown(e: KeyboardEvent) {
		if (matchingPresets.length > 0) {
			if (e.key === 'ArrowDown') {
				e.preventDefault();
				slashSelectedIndex = (slashSelectedIndex + 1) % matchingPresets.length;
				return;
			}
			if (e.key === 'ArrowUp') {
				e.preventDefault();
				slashSelectedIndex = (slashSelectedIndex - 1 + matchingPresets.length) % matchingPresets.length;
				return;
			}
			if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey && !e.metaKey && !e.ctrlKey)) {
				e.preventDefault();
				const picked = matchingPresets[slashSelectedIndex] || matchingPresets[0];
				if (picked) applyPreset(picked);
				return;
			}
			if (e.key === 'Escape') {
				slashSelectedIndex = 0;
				return;
			}
		}
		if (e.isComposing) return;
		if (e.key === 'Enter' && !e.shiftKey) {
			e.preventDefault();
			if (!isExecuting && prompt.trim()) {
				onExecute();
			}
			return;
		}
	}

	async function handlePaste(e: ClipboardEvent) {
		const items = e.clipboardData?.items;
		if (!items || items.length === 0) return;
		const imageFiles: File[] = [];
		for (const item of Array.from(items)) {
			if (item.kind === 'file' && item.type.startsWith('image/')) {
				const file = item.getAsFile();
				if (file) {
					const ext = (file.type.split('/')[1] || 'png').replace('jpeg', 'jpg');
					const renamed = new File([file], `clipboard_${Date.now()}.${ext}`, { type: file.type });
					imageFiles.push(renamed);
				}
			}
		}
		if (imageFiles.length === 0) return;
		e.preventDefault();
		const dt = new DataTransfer();
		for (const f of imageFiles) dt.items.add(f);
		await readFilesAsAttachments(dt.files);
		pasteNotice = `วางรูปจาก Clipboard แล้ว (${imageFiles.length} ไฟล์)`;
		setTimeout(() => {
			pasteNotice = '';
		}, 2600);
	}

	function formatSize(b64: string): string {
		const bytes = Math.round((b64.length * 3) / 4);
		if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
		return `${Math.max(1, Math.round(bytes / 1024))} KB`;
	}

	async function readFilesAsAttachments(fileList: FileList | null) {
		if (!fileList || fileList.length === 0) return;
		const newItems: TaskAttachmentInput[] = [];
		for (const file of Array.from(fileList)) {
			if (file.size > 40 * 1024 * 1024) {
				alert(`ไฟล์ "${file.name}" มีขนาดเกิน 40MB`);
				continue;
			}
			const b64 = await new Promise<string>((resolve, reject) => {
				const reader = new FileReader();
				reader.onload = () => {
					const res = typeof reader.result === 'string' ? reader.result : '';
					const clean = res.includes(',') ? res.split(',').pop() || '' : res;
					resolve(clean);
				};
				reader.onerror = () => reject(reader.error);
				reader.readAsDataURL(file);
			});
			newItems.push({
				name: file.name,
				mimeType: file.type || 'application/octet-stream',
				contentBase64: b64
			});
		}
		attachments = [...attachments, ...newItems].slice(0, 15);
		if (fileInputEl) fileInputEl.value = '';
	}

	function removeAttachment(index: number) {
		attachments = attachments.filter((_, idx) => idx !== index);
	}

	function handleDrop(e: DragEvent) {
		e.preventDefault();
		isDraggingOver = false;
		if (e.dataTransfer?.files?.length) {
			readFilesAsAttachments(e.dataTransfer.files);
		}
	}
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
	ondragover={(e) => {
		e.preventDefault();
		isDraggingOver = true;
	}}
	ondragleave={() => {
		isDraggingOver = false;
	}}
	ondrop={handleDrop}
	class="surface-card rounded-2xl p-3 sm:p-5 flex flex-col gap-3.5 transition-all {isDraggingOver ? 'ring-2 ring-indigo-500 bg-indigo-50/40' : 'focus-within:border-slate-300 focus-within:ring-4 focus-within:ring-slate-900/[0.03]'}"
>
	{#if selectedTaskId}
		<div class="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-50 border border-slate-200/80 text-xs">
			<div class="flex items-center gap-2 text-slate-600">
				<Clock class="size-3.5 text-slate-400 shrink-0" strokeWidth={1.75} />
				<span>กำลังดูงานจากประวัติ</span>
			</div>
			<button
				type="button"
				onclick={onClearSelected}
				class="tactile-btn px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 text-[11px] font-medium flex items-center gap-1 cursor-pointer shrink-0 shadow-2xs"
			>
				<Plus class="size-3" strokeWidth={2} />
				<span>เริ่มงานใหม่</span>
			</button>
		</div>
	{/if}

	<!-- Top Row: Workspace & Model Picker -->
	<div class="flex items-center justify-between text-xs flex-wrap gap-2">
		<div class="flex items-center gap-2 flex-wrap">
			<span class="font-semibold text-slate-800 text-[13px]">Prompt</span>

			{#if isWorkspaceActive}
				<div class="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200/80 text-[11px] font-mono">
					<Folder class="size-3 text-indigo-500 shrink-0" strokeWidth={1.75} />
					<span>{activeWs}</span>
					{#if onSelectWorkspace}
						<button
							type="button"
							onclick={() => onSelectWorkspace('all')}
							title="Untick workspace"
							class="text-indigo-400 hover:text-indigo-700 transition-colors ml-0.5 cursor-pointer"
						>
							<X class="size-3" strokeWidth={2} />
						</button>
					{/if}
				</div>
			{:else if onSelectWorkspace && projectWorkspaces.length > 0}
				<select
					value={activeWs}
					onchange={(e) => onSelectWorkspace((e.currentTarget as HTMLSelectElement).value)}
					class="bg-slate-50 hover:bg-slate-100/80 text-slate-600 hover:text-slate-900 border border-slate-200 rounded-lg px-2.5 py-1 text-[11px] font-mono focus:outline-none cursor-pointer transition-colors"
					title="Target workspace"
				>
					<option value="all">Workspace: Auto</option>
					{#each projectWorkspaces as ws (ws)}
						<option value={ws}>{ws}</option>
					{/each}
				</select>
			{/if}

			{#if prompt.trim()}
				{@const taskType = detectTaskType(prompt)}
				<span class="text-[10px] px-2 py-0.5 rounded-full font-medium {taskType === 'code' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/80' : 'bg-slate-100 text-slate-600'}">
					{taskType === 'code' ? 'Code' : 'Analysis'}
				</span>
			{/if}
		</div>

		<!-- Model Selector -->
		<div class="flex w-full sm:w-auto items-center gap-2">
			<select
				bind:value={provider}
				class="bg-white hover:bg-slate-50 text-slate-800 border border-slate-200 hover:border-slate-300 rounded-xl px-3 py-1.5 text-xs font-medium focus:outline-none focus:border-slate-400 cursor-pointer transition-colors w-full sm:w-auto sm:max-w-[240px] shadow-2xs"
				title="เลือกโมเดล / โหมดการทำงาน"
			>
				<optgroup label="Core Engines & Modes">
					{#if activeModels.length > 0}
						{#each activeModels as m (m.id)}
							<option value={m.id}>{m.badge || m.name}</option>
						{/each}
					{:else}
						<option value="codex">Codex</option>
						<option value="deepseek">DeepSeek R1</option>
					{/if}
					<option value="both">Dual Compare</option>
					<option value="consensus">Consensus Loop</option>
				</optgroup>
				{#if kmitlModels.length > 0}
					<optgroup label="KMITL AI GPU (Live)">
						{#each kmitlModels as km (km.id)}
							<option value={`kmitl:${km.id}`}>
								{km.id}{km.size_mb ? ` (${(km.size_mb / 1024).toFixed(1)}GB)` : ''}
							</option>
						{/each}
					</optgroup>
				{/if}
			</select>
		</div>
	</div>

	<!-- Prompt Textarea + Slash Command Popover -->
	<div class="relative">
		<textarea
			bind:value={prompt}
			onkeydown={handleKeydown}
			onpaste={handlePaste}
			rows="3"
			placeholder="พิมพ์คำถาม, พิมพ์ / เพื่อใช้ Slash Presets, กด Ctrl+V วางรูป หรือลากไฟล์มาวางที่นี่... (⌘Enter เพื่อรัน)"
			class="w-full p-3.5 bg-slate-50/70 focus:bg-white border border-slate-200/90 focus:border-slate-300 rounded-xl text-base sm:text-[15px] text-slate-900 focus:outline-none resize-y font-sans placeholder:text-slate-400 leading-relaxed transition-colors"
		></textarea>

		{#if pasteNotice}
			<div class="mt-1.5 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-medium animate-fade-in">
				<ImageIcon class="size-3.5" />
				<span>{pasteNotice}</span>
			</div>
		{/if}

		{#if matchingPresets.length > 0}
			<div class="absolute left-0 right-0 top-full mt-1.5 z-30 bg-white border border-slate-200 rounded-xl shadow-lg overflow-hidden animate-fade-in">
				<div class="px-3 py-1.5 bg-slate-50 border-b border-slate-100 text-[11px] text-slate-500 flex items-center justify-between">
					<span class="font-medium">Slash Commands</span>
					<span class="font-mono text-[10px]">↑↓ เลือก · Tab/Enter ใช้งาน</span>
				</div>
				<div class="max-h-56 overflow-y-auto divide-y divide-slate-100">
					{#each matchingPresets as preset, idx (preset.id)}
						<button
							type="button"
							onclick={() => applyPreset(preset)}
							class="w-full px-3.5 py-2 text-left flex items-center justify-between gap-3 transition-colors cursor-pointer {idx === slashSelectedIndex ? 'bg-indigo-50/80' : 'hover:bg-slate-50'}"
						>
							<div class="min-w-0">
								<div class="flex items-center gap-2">
									<span class="font-mono text-xs font-semibold text-indigo-700">{preset.slash}</span>
									<span class="text-xs font-medium text-slate-800 truncate">{preset.title}</span>
								</div>
								<p class="text-[11px] text-slate-500 truncate mt-0.5">{preset.description}</p>
							</div>
						</button>
					{/each}
				</div>
			</div>
		{/if}
	</div>

	<!-- Attached Files Pills -->
	{#if attachments.length > 0}
		<div class="flex items-center gap-1.5 flex-wrap">
			<span class="text-[11px] text-indigo-700 font-medium mr-1">ไฟล์แนบ ({attachments.length}):</span>
			{#each attachments as att, idx (att.name + idx)}
				{@const isImg = /\.(png|jpe?g|webp|gif)$/i.test(att.name)}
				<div class="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-50 border border-indigo-200/80 text-indigo-800 text-[11px] font-mono">
					{#if isImg}
						<ImageIcon class="size-3 text-indigo-500 shrink-0" strokeWidth={1.75} />
					{:else}
						<FileText class="size-3 text-indigo-500 shrink-0" strokeWidth={1.75} />
					{/if}
					<span class="max-w-[200px] truncate" title={att.name}>{att.name}</span>
					<span class="text-[10px] text-indigo-500">({formatSize(att.contentBase64)})</span>
					<button
						type="button"
						onclick={() => removeAttachment(idx)}
						class="text-indigo-400 hover:text-rose-600 transition-colors ml-0.5 cursor-pointer"
						title="ลบไฟล์แนบ"
					>
						<X class="size-3" strokeWidth={2} />
					</button>
				</div>
			{/each}
		</div>
	{/if}

	<!-- Bottom Action Bar -->
	<div class="flex items-center justify-between gap-3 pt-0.5 flex-wrap">
		<div class="flex items-center gap-2 flex-wrap">
			<input
				bind:this={fileInputEl}
				type="file"
				multiple
				accept=".pdf,.docx,.txt,.md,.csv,.json,.py,.ts,.js,.svelte,.html,.css,.tex,.log,.png,.jpg,.jpeg,.webp,.gif"
				onchange={(e) => readFilesAsAttachments((e.currentTarget as HTMLInputElement).files)}
				class="hidden"
			/>
			<button
				type="button"
				onclick={() => fileInputEl?.click()}
				class="tactile-btn text-xs px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 hover:border-indigo-300 hover:bg-indigo-50/40 text-slate-600 hover:text-indigo-700 flex items-center gap-1.5 cursor-pointer"
				title="แนบไฟล์จริง (PDF, DOCX, รูปภาพ, โค้ด)"
			>
				<Paperclip class="size-3.5 text-indigo-500" strokeWidth={1.75} />
				<span>แนบไฟล์</span>
			</button>

			<button
				type="button"
				onclick={() => (showPresetsMenu = !showPresetsMenu)}
				class="tactile-btn text-xs px-2.5 py-1.5 rounded-lg border flex items-center gap-1.5 cursor-pointer {showPresetsMenu ? 'bg-indigo-50 border-indigo-300 text-indigo-700' : 'bg-white border-slate-200 hover:border-indigo-300 hover:bg-indigo-50/40 text-slate-600 hover:text-indigo-700'}"
				title="Slash Commands & Saved Prompt Presets"
			>
				<Sparkles class="size-3.5 text-indigo-500" strokeWidth={1.75} />
				<span>Presets</span>
			</button>

			<button
				type="button"
				onclick={() => (showBranchInput = !showBranchInput)}
				class="tactile-btn text-xs px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 hover:border-slate-300 hover:bg-slate-50 text-slate-600 flex items-center gap-1.5 cursor-pointer font-mono max-w-[240px]"
				title={branch || 'Auto branch'}
			>
				<GitBranch class="size-3.5 text-slate-400 shrink-0" strokeWidth={1.75} />
				<span class="truncate">{branch ? branch : 'Branch: auto'}</span>
			</button>

			{#if showBranchInput}
				<input
					type="text"
					bind:value={branch}
					placeholder={provider === 'both' ? 'agent/codex-* & deepseek-*' : 'git branch name'}
					class="px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-mono text-slate-800 focus:outline-none focus:border-slate-500 placeholder:text-slate-400 w-52"
				/>
			{/if}
		</div>

		<div class="flex w-full sm:w-auto items-center gap-2 shrink-0">
			{#if onToggleQuickCommand}
				<button
					type="button"
					onclick={onToggleQuickCommand}
					class="tactile-btn h-12 sm:h-9 px-2.5 rounded-xl border text-xs flex items-center gap-1.5 cursor-pointer {showQuickCommand ? 'bg-slate-900 border-slate-900 text-white' : 'bg-white border-slate-200 text-slate-500 hover:text-slate-900 hover:bg-slate-50'}"
					title="Toggle Quick Terminal Command"
				>
					<Terminal class="size-3.5" strokeWidth={1.75} />
				</button>
			{/if}

			<button
				type="button"
				onclick={onExecute}
				disabled={isExecuting || !prompt.trim()}
				title="Enter เพื่อส่ง · Shift+Enter เพื่อขึ้นบรรทัดใหม่"
				class="tactile-btn flex-1 sm:flex-none justify-center h-12 sm:h-9 px-5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-400 text-white font-medium text-[13px] shadow-sm flex items-center gap-2 cursor-pointer shrink-0 whitespace-nowrap"
			>
				{#if isExecuting}
					<RefreshCw class="size-3.5 animate-spin" strokeWidth={2} />
					<span>กำลังรัน...</span>
				{:else}
					<Play class="size-3 fill-current" strokeWidth={2} />
					<span>Run</span>
					<kbd class="text-[10px] opacity-60 font-mono">↵</kbd>
				{/if}
			</button>
		</div>
	</div>

	{#if showPresetsMenu}
		<div class="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 space-y-3 animate-fade-in">
			<div class="flex items-center justify-between">
				<span class="text-xs font-semibold text-slate-800">Prompt Presets & Slash Commands</span>
				<button
					type="button"
					onclick={() => (showPresetsMenu = false)}
					class="text-slate-400 hover:text-slate-700 cursor-pointer"
				>
					<X class="size-3.5" />
				</button>
			</div>

			<div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
				{#each allPresets as preset (preset.id)}
					<div class="flex items-start justify-between gap-2 p-2.5 rounded-lg bg-white border border-slate-200/80 hover:border-indigo-300 transition-colors">
						<button
							type="button"
							onclick={() => applyPreset(preset)}
							class="text-left min-w-0 flex-1 cursor-pointer"
						>
							<div class="flex items-center gap-1.5">
								<span class="font-mono text-[11px] font-semibold text-indigo-600">{preset.slash}</span>
								<span class="text-xs font-medium text-slate-800 truncate">{preset.title}</span>
							</div>
							<p class="text-[11px] text-slate-500 truncate mt-0.5">{preset.description}</p>
						</button>
						{#if !preset.isBuiltin}
							<button
								type="button"
								onclick={() => removeCustomPreset(preset.id)}
								class="p-1 text-slate-400 hover:text-rose-600 cursor-pointer shrink-0"
								title="ลบ Preset"
							>
								<Trash2 class="size-3.5" />
							</button>
						{/if}
					</div>
				{/each}
			</div>

			<div class="pt-2.5 border-t border-slate-200/80 flex flex-col gap-2">
				<span class="text-[11px] font-medium text-slate-600">เพิ่ม Custom Preset ใหม่</span>
				<div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
					<input
						type="text"
						bind:value={newPresetSlash}
						placeholder="/my-cmd"
						class="px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-mono text-slate-800 focus:outline-none focus:border-indigo-400"
					/>
					<input
						type="text"
						bind:value={newPresetTitle}
						placeholder="ชื่อ Preset"
						class="sm:col-span-2 px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-800 focus:outline-none focus:border-indigo-400"
					/>
				</div>
				<div class="flex gap-2">
					<input
						type="text"
						bind:value={newPresetTemplate}
						placeholder="ข้อความ Prompt Template..."
						class="flex-1 px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-800 focus:outline-none focus:border-indigo-400"
					/>
					<button
						type="button"
						onclick={addCustomPreset}
						disabled={!newPresetSlash.trim() || !newPresetTitle.trim() || !newPresetTemplate.trim()}
						class="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-medium cursor-pointer shrink-0"
					>
						บันทึก
					</button>
				</div>
			</div>
		</div>
	{/if}
</div>

<style>
	@media (max-width: 639px) {
		select { min-height: 44px; max-width: 100%; font-size: 16px; }
		.tactile-btn { min-height: 44px; }
		textarea { min-height: 9rem; }
	}
</style>
