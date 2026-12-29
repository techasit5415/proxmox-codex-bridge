<script lang="ts">
	import { RefreshCw, ExternalLink, X, Globe, FileText } from 'lucide-svelte';
	import MarkdownRenderer from './MarkdownRenderer.svelte';

	export interface PreviewFileEntry {
		path: string;
		name: string;
		isHtml: boolean;
		isMarkdown?: boolean;
	}

	interface Props {
		workspace: string;
		files: PreviewFileEntry[];
		selectedPath: string;
		onSelectPath: (path: string) => void;
		onClose: () => void;
		onRefreshList: () => void;
	}

	let { workspace, files, selectedPath, onSelectPath, onClose, onRefreshList }: Props = $props();

	let nonce = $state<number>(0);
	let mdContent = $state<string>('');
	let mdLoading = $state<boolean>(false);
	let mdError = $state<string>('');

	let selectedFile = $derived(files.find((f) => f.path === selectedPath) || files[0] || null);
	let previewUrl = $derived.by(() => {
		if (!selectedFile || !workspace) return '';
		return `/api/workspaces/${encodeURIComponent(workspace)}/file?path=${encodeURIComponent(selectedFile.path)}&mode=preview&v=${nonce}`;
	});

	async function loadMarkdown(file: PreviewFileEntry) {
		mdLoading = true;
		mdError = '';
		try {
			const url = `/api/workspaces/${encodeURIComponent(workspace)}/file?path=${encodeURIComponent(file.path)}&mode=text&v=${nonce}`;
			const res = await fetch(url);
			const data = await res.json();
			if (!res.ok) {
				mdError = data?.error || `HTTP ${res.status}`;
				return;
			}
			mdContent = data.content ?? '';
		} catch (e: any) {
			mdError = e?.message || 'โหลดไฟล์ไม่สำเร็จ';
		} finally {
			mdLoading = false;
		}
	}

	$effect(() => {
		if (selectedFile && !selectedFile.isHtml && selectedFile.isMarkdown) {
			// Track nonce so Refresh reloads markdown too
			void nonce;
			loadMarkdown(selectedFile);
		}
	});

	function handleRefresh() {
		nonce += 1;
		onRefreshList();
	}
</script>

<aside class="flex flex-col rounded-2xl border border-slate-200 bg-white overflow-hidden lg:sticky lg:top-0 h-[520px] lg:h-[calc(100vh-250px)] lg:min-h-[460px]">
	<div class="px-3 py-2 border-b border-slate-100 bg-slate-50/80 flex items-center justify-between gap-2 shrink-0">
		<div class="flex items-center gap-1.5 min-w-0 flex-1">
			{#if selectedFile?.isHtml}
				<Globe class="size-3.5 text-emerald-600 shrink-0" />
			{:else}
				<FileText class="size-3.5 text-sky-600 shrink-0" />
			{/if}
			{#if files.length > 1}
				<select
					value={selectedFile?.path || ''}
					onchange={(e) => onSelectPath((e.currentTarget as HTMLSelectElement).value)}
					class="min-w-0 flex-1 bg-white border border-slate-200 rounded-md px-2 py-0.5 text-xs font-mono text-slate-800 focus:outline-none focus:border-slate-400 cursor-pointer"
				>
					{#each files as f (f.path)}
						<option value={f.path}>{f.path}</option>
					{/each}
				</select>
			{:else if selectedFile}
				<span class="font-mono text-xs font-medium text-slate-700 truncate" title={selectedFile.path}>
					{selectedFile.path}
				</span>
			{/if}
		</div>

		<div class="flex items-center gap-1 shrink-0">
			<button
				type="button"
				onclick={handleRefresh}
				class="p-1 rounded-md border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 cursor-pointer"
				title="โหลด Preview ใหม่"
			>
				<RefreshCw class="size-3" />
			</button>
			{#if selectedFile?.isHtml}
				<a
					href={previewUrl}
					target="_blank"
					rel="noreferrer"
					data-sveltekit-reload
					class="p-1 rounded-md border border-slate-200 bg-white hover:bg-slate-100 text-slate-600"
					title="เปิดในแท็บใหม่"
				>
					<ExternalLink class="size-3" />
				</a>
			{/if}
			<button
				type="button"
				onclick={onClose}
				class="p-1 rounded-md border border-slate-200 bg-white hover:bg-slate-100 text-slate-500 hover:text-slate-800 cursor-pointer"
				title="ซ่อน Preview"
			>
				<X class="size-3" />
			</button>
		</div>
	</div>

	<div class="flex-1 min-h-0 bg-white overflow-hidden">
		{#if !selectedFile}
			<div class="h-full flex items-center justify-center text-xs text-slate-400 p-6">
				ไม่มีไฟล์สำหรับ Preview
			</div>
		{:else if selectedFile.isHtml}
			<iframe
				title={`Preview: ${selectedFile.path}`}
				src={previewUrl}
				sandbox="allow-scripts allow-forms allow-modals"
				class="w-full h-full border-0 bg-white block"
			></iframe>
		{:else if mdLoading}
			<div class="p-5 flex flex-col gap-3" aria-label="Loading preview">
				<span class="h-5 w-1/2 rounded bg-slate-200"></span>
				<span class="h-3 w-full rounded bg-slate-100"></span>
				<span class="h-3 w-11/12 rounded bg-slate-100"></span>
				<span class="h-3 w-4/5 rounded bg-slate-100"></span>
			</div>
		{:else if mdError}
			<div class="p-5 text-xs text-rose-700">{mdError}</div>
		{:else}
			<div class="h-full overflow-y-auto p-5 bg-white">
				<MarkdownRenderer content={mdContent} />
			</div>
		{/if}
	</div>
</aside>
