<script lang="ts">
	import {
		FileCode2,
		FileText,
		Image as ImageIcon,
		Globe,
		RefreshCw,
		Copy,
		Check,
		ExternalLink,
		Search,
		FolderOpen,
		Eye,
		Code2
	} from 'lucide-svelte';
	import ImageLightbox from './ImageLightbox.svelte';
	import MarkdownRenderer from './MarkdownRenderer.svelte';
	import { copyText } from '../utils';

	interface WorkspaceFileEntry {
		path: string;
		name: string;
		size: number;
		mtime: number;
		isHtml: boolean;
		isMarkdown?: boolean;
		isImage: boolean;
	}

	interface Props {
		workspace: string;
	}

	let { workspace }: Props = $props();

	let files = $state<WorkspaceFileEntry[]>([]);
	let isLoading = $state<boolean>(false);
	let errorMsg = $state<string>('');
	let filterQuery = $state<string>('');
	let selectedFile = $state<WorkspaceFileEntry | null>(null);
	let viewMode = $state<'code' | 'preview'>('code');
	let fileContent = $state<string>('');
	let isLoadingContent = $state<boolean>(false);
	let contentError = $state<string>('');
	let copied = $state<boolean>(false);
	let previewNonce = $state<number>(0);
	let lightboxUrl = $state<string | null>(null);

	let filteredFiles = $derived.by(() => {
		const q = filterQuery.trim().toLowerCase();
		if (!q) return files;
		return files.filter((f) => f.path.toLowerCase().includes(q));
	});

	let previewUrl = $derived.by(() => {
		if (!selectedFile || !workspace) return '';
		const base = `/api/workspaces/${encodeURIComponent(workspace)}/file?path=${encodeURIComponent(selectedFile.path)}`;
		if (selectedFile.isImage) return `${base}&v=${previewNonce}`;
		return `${base}&mode=preview&v=${previewNonce}`;
	});

	function formatSize(bytes: number): string {
		if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
		if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
		return `${bytes} B`;
	}

	async function loadFiles() {
		if (!workspace || workspace === 'all' || workspace === 'auto-temp') {
			files = [];
			selectedFile = null;
			return;
		}
		isLoading = true;
		errorMsg = '';
		try {
			const res = await fetch(`/api/workspaces/${encodeURIComponent(workspace)}/files`);
			const data = await res.json();
			if (!res.ok) {
				errorMsg = data?.error || `HTTP ${res.status}`;
				files = [];
				return;
			}
			files = Array.isArray(data.files) ? data.files : [];
			if (files.length > 0 && (!selectedFile || !files.some((f) => f.path === selectedFile?.path))) {
				const firstPreview = files.find((f) => f.isHtml) || files.find((f) => f.isMarkdown);
				selectFile(firstPreview || files[0]);
			}
		} catch (e: any) {
			errorMsg = e?.message || 'โหลดรายการไฟล์ไม่สำเร็จ';
		} finally {
			isLoading = false;
		}
	}

	async function selectFile(entry: WorkspaceFileEntry) {
		selectedFile = entry;
		contentError = '';
		fileContent = '';
		if (entry.isImage) {
			viewMode = 'preview';
			return;
		}
		viewMode = entry.isHtml || entry.isMarkdown ? 'preview' : 'code';
		await loadFileText(entry);
	}

	async function loadFileText(entry: WorkspaceFileEntry) {
		isLoadingContent = true;
		contentError = '';
		try {
			const url = `/api/workspaces/${encodeURIComponent(workspace)}/file?path=${encodeURIComponent(entry.path)}&mode=text`;
			const res = await fetch(url);
			const data = await res.json();
			if (!res.ok) {
				contentError = data?.error || `HTTP ${res.status}`;
				return;
			}
			fileContent = data.content ?? '';
		} catch (e: any) {
			contentError = e?.message || 'อ่านไฟล์ไม่สำเร็จ';
		} finally {
			isLoadingContent = false;
		}
	}

	function copyCode() {
		if (!fileContent) return;
		copyText(fileContent).then((ok) => {
			if (!ok) return;
			copied = true;
			setTimeout(() => (copied = false), 1800);
		});
	}

	$effect(() => {
		if (workspace) {
			loadFiles();
		}
	});
</script>

<div class="rounded-2xl border border-slate-200/90 bg-white overflow-hidden shadow-2xs">
	<!-- Top Bar -->
	<div class="px-4 py-2.5 border-b border-slate-100 bg-slate-50/70 flex items-center justify-between gap-2 flex-wrap">
		<div class="flex items-center gap-2 text-xs">
			<FolderOpen class="size-4 text-indigo-500" />
			<span class="font-semibold text-slate-800">Workspace Files</span>
			<span class="font-mono text-[11px] px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-600">
				{workspace}
			</span>
			<span class="text-[11px] text-slate-400">({files.length} ไฟล์)</span>
		</div>

		<button
			type="button"
			onclick={loadFiles}
			disabled={isLoading}
			class="tactile-btn px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-xs text-slate-600 flex items-center gap-1.5 cursor-pointer"
		>
			<RefreshCw class="size-3.5 {isLoading ? 'animate-spin' : ''}" />
			<span>รีเฟรช</span>
		</button>
	</div>

	{#if errorMsg}
		<div class="p-4 text-xs text-rose-700 bg-rose-50 border-b border-rose-200">{errorMsg}</div>
	{/if}

	<div class="grid grid-cols-1 lg:grid-cols-12 min-h-[420px]">
		<!-- Left: File List -->
		<div class="lg:col-span-4 border-b lg:border-b-0 lg:border-r border-slate-100 flex flex-col">
			<div class="p-2.5 border-b border-slate-100">
				<div class="relative">
					<Search class="size-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
					<input
						type="text"
						bind:value={filterQuery}
						placeholder="ค้นหาไฟล์..."
						class="w-full pl-8 pr-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-indigo-400"
					/>
				</div>
			</div>

			<div class="flex-1 max-h-[460px] overflow-y-auto divide-y divide-slate-100/80">
				{#if isLoading && files.length === 0}
					<div class="p-3 flex flex-col gap-2" aria-label="Loading files">
						{#each [0, 1, 2, 3, 4] as idx (idx)}
							<div class="flex items-center justify-between gap-2">
								<div class="flex items-center gap-2 min-w-0">
									<span class="size-3.5 rounded bg-slate-200 shrink-0"></span>
									<span class="h-3 rounded bg-slate-200 {idx % 2 === 0 ? 'w-32' : 'w-24'}"></span>
								</div>
								<span class="h-2.5 w-8 rounded bg-slate-100 shrink-0"></span>
							</div>
						{/each}
					</div>
				{:else if filteredFiles.length === 0}
					<div class="p-4 text-xs text-slate-400">ไม่พบไฟล์ใน Workspace นี้</div>
				{:else}
					{#each filteredFiles as f (f.path)}
						<button
							type="button"
							onclick={() => selectFile(f)}
							class="w-full px-3 py-2 text-left flex items-center justify-between gap-2 transition-colors cursor-pointer {selectedFile?.path === f.path ? 'bg-indigo-50/80 text-indigo-900' : 'hover:bg-slate-50 text-slate-700'}"
						>
							<div class="flex items-center gap-2 min-w-0">
								{#if f.isHtml}
									<Globe class="size-3.5 text-emerald-600 shrink-0" />
								{:else if f.isMarkdown}
									<FileText class="size-3.5 text-sky-600 shrink-0" />
								{:else if f.isImage}
									<ImageIcon class="size-3.5 text-indigo-500 shrink-0" />
								{:else}
									<FileCode2 class="size-3.5 text-slate-400 shrink-0" />
								{/if}
								<span class="font-mono text-xs truncate" title={f.path}>{f.path}</span>
							</div>
							<span class="text-[10px] font-mono text-slate-400 shrink-0">{formatSize(f.size)}</span>
						</button>
					{/each}
				{/if}
			</div>
		</div>

		<!-- Right: Viewer / Live HTML Preview -->
		<div class="lg:col-span-8 flex flex-col bg-white">
			{#if !selectedFile}
				<div class="flex-1 flex items-center justify-center text-xs text-slate-400 p-8">
					เลือกไฟล์จากรายการด้านซ้ายเพื่อดูโค้ดหรือเปิด Live Preview
				</div>
			{:else}
				<div class="px-3.5 py-2 border-b border-slate-100 bg-slate-50/50 flex items-center justify-between gap-2 flex-wrap">
					<span class="font-mono text-xs font-medium text-slate-700 truncate">{selectedFile.path}</span>

					<div class="flex items-center gap-1.5 shrink-0">
						{#if selectedFile.isHtml || selectedFile.isMarkdown}
							<div class="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-[11px]">
								<button
									type="button"
									onclick={() => (viewMode = 'preview')}
									class="px-2 py-0.5 rounded-md flex items-center gap-1 cursor-pointer {viewMode === 'preview' ? 'bg-slate-900 text-white font-medium' : 'text-slate-600 hover:text-slate-900'}"
								>
									<Eye class="size-3" />
									<span>{selectedFile.isHtml ? 'Live Preview' : 'Preview'}</span>
								</button>
								<button
									type="button"
									onclick={() => (viewMode = 'code')}
									class="px-2 py-0.5 rounded-md flex items-center gap-1 cursor-pointer {viewMode === 'code' ? 'bg-slate-900 text-white font-medium' : 'text-slate-600 hover:text-slate-900'}"
								>
									<Code2 class="size-3" />
									<span>Code</span>
								</button>
							</div>
						{/if}
						{#if selectedFile.isHtml}
							<button
								type="button"
								onclick={() => (previewNonce += 1)}
								class="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 cursor-pointer"
								title="โหลด Preview ใหม่"
							>
								<RefreshCw class="size-3" />
							</button>
							<a
								href={previewUrl}
								target="_blank"
								rel="noreferrer"
								data-sveltekit-reload
								class="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-600"
								title="เปิด Preview ในแท็บใหม่"
							>
								<ExternalLink class="size-3" />
							</a>
						{/if}

						{#if !selectedFile.isImage && fileContent}
							<button
								type="button"
								onclick={copyCode}
								class="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-[11px] text-slate-700 flex items-center gap-1 cursor-pointer"
							>
								{#if copied}
									<Check class="size-3 text-emerald-600" />
									<span class="text-emerald-700">Copied</span>
								{:else}
									<Copy class="size-3" />
									<span>Copy</span>
								{/if}
							</button>
						{/if}
					</div>
				</div>

				{#if selectedFile.isImage}
					<div class="flex-1 p-6 flex items-center justify-center bg-slate-50/50">
						<button
							type="button"
							onclick={() => (lightboxUrl = previewUrl)}
							class="cursor-zoom-in"
							title="คลิกเพื่อขยาย"
						>
							<img
								src={previewUrl}
								alt={selectedFile.name}
								class="max-h-[420px] max-w-full rounded-xl border border-slate-200 shadow-xs bg-white object-contain"
							/>
						</button>
					</div>
				{:else if selectedFile.isHtml && viewMode === 'preview'}
					<div class="flex-1 bg-white">
						<iframe
							title={`Preview: ${selectedFile.path}`}
							src={previewUrl}
							sandbox="allow-scripts allow-forms allow-modals"
							class="w-full h-[460px] border-0 bg-white"
						></iframe>
					</div>
				{:else if selectedFile.isMarkdown && viewMode === 'preview'}
					<div class="flex-1 p-5 overflow-auto max-h-[460px] bg-white">
						<MarkdownRenderer content={fileContent} />
					</div>
				{:else if isLoadingContent}
					<div class="p-5 flex flex-col gap-2.5" aria-label="Loading file content">
						<span class="h-3 w-2/3 rounded bg-slate-200"></span>
						<span class="h-3 w-11/12 rounded bg-slate-100"></span>
						<span class="h-3 w-5/6 rounded bg-slate-100"></span>
						<span class="h-3 w-3/4 rounded bg-slate-100"></span>
						<span class="h-3 w-1/2 rounded bg-slate-200"></span>
					</div>
				{:else if contentError}
					<div class="p-6 text-xs text-rose-700">{contentError}</div>
				{:else}
					<pre class="flex-1 p-4 text-[13px] font-mono text-slate-800 bg-slate-50/40 overflow-auto max-h-[460px] leading-relaxed"><code>{fileContent}</code></pre>
				{/if}
			{/if}
		</div>
	</div>
</div>

{#if lightboxUrl}
	<ImageLightbox images={[lightboxUrl]} onClose={() => (lightboxUrl = null)} />
{/if}
