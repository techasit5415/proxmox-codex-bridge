<script lang="ts">
	import {
		Brain,
		Search,
		Download,
		ShieldCheck,
		ShieldAlert,
		Send,
		MessageSquarePlus,
		CornerDownRight,
		RotateCcw,
		ArrowDown,
		Copy,
		Check,
		PanelRightOpen,
		PanelRightClose
	} from 'lucide-svelte';
	import type {
		TaskResult,
		WorkspaceDetails,
		ConsensusData,
		TestEvidence,
		TaskRecord,
		AIModelConfig,
		ProviderMode,
		TaskBadgeType,
		ResultsActiveTab
	} from '../types';
	import { extractThoughtAndBody } from '../types';
	import { copyText } from '../utils';
	import { toast } from '../toast.svelte';
	import { SLASH_TOOLS, type SlashToolItem } from '../slashTools';
	import DualCompareView from './DualCompareView.svelte';
	import SingleResultView from './SingleResultView.svelte';
	import ConsensusView from './ConsensusView.svelte';
	import DiffViewer from './DiffViewer.svelte';
	import GitActionsBar from './GitActionsBar.svelte';
	import WorkspaceFilesTab from './WorkspaceFilesTab.svelte';
	import LiveStreamPanel from './LiveStreamPanel.svelte';
	import SessionHistoryBubbles from './SessionHistoryBubbles.svelte';
	import EmptyStarterView from './EmptyStarterView.svelte';
	import TestEvidenceView from './TestEvidenceView.svelte';
	import SidePreviewPanel, { type PreviewFileEntry } from './SidePreviewPanel.svelte';
	import TurnCheckpoints from './TurnCheckpoints.svelte';

	interface Props {
		singleResult: TaskResult | null;
		dualCodex: TaskResult | null;
		dualDeepSeek: TaskResult | null;
		consensusResult?: ConsensusData | null;
		wsDetails: WorkspaceDetails | null;
		activeWs?: string;
		terminalLogs: string;
		taskBadge: string;
		taskBadgeType: TaskBadgeType;
		recentHistory?: TaskRecord[];
		sessionThread?: TaskRecord[];
		isExecuting?: boolean;
		canFollowUp?: boolean;
		liveTaskId?: string | null;
		selectedTaskId?: string | null;
		livePrompt?: string;
		liveProvider?: string;
		provider?: ProviderMode;
		models?: AIModelConfig[];
		thinkingStream?: string;
		contentStream?: string;
		agentStreams?: Record<string, { thinking: string; content: string; lastAt: number }>;
		liveStartedAt?: number | null;
		isCancelling?: boolean;
		onCancelLive?: () => void;
		onApplyStarter?: (starterPrompt: string, starterProvider: ProviderMode) => void;
		onSelectHistoryTask?: (item: TaskRecord) => void;
		onFollowUp?: (message: string) => void;
		onStartFollowUpThread?: () => void;
		onRetry?: () => void;
		onGitUpdated?: () => void;
	}

	let {
		singleResult,
		dualCodex,
		dualDeepSeek,
		consensusResult = null,
		wsDetails,
		activeWs = 'all',
		terminalLogs,
		taskBadge,
		taskBadgeType,
		recentHistory = [],
		sessionThread = [],
		isExecuting = false,
		canFollowUp = false,
		liveTaskId = null,
		selectedTaskId = null,
		livePrompt = '',
		liveProvider = 'codex',
		provider = $bindable<ProviderMode>('codex'),
		models = [],
		thinkingStream = '',
		contentStream = '',
		agentStreams = {},
		liveStartedAt = null,
		isCancelling = false,
		onCancelLive,
		onApplyStarter,
		onSelectHistoryTask,
		onFollowUp,
		onStartFollowUpThread,
		onRetry,
		onGitUpdated
	}: Props = $props();

	let followUpInput = $state<string>('');
	let slashToolIndex = $state<number>(0);
	let dismissSlashMenu = $state<boolean>(false);
	let followUpInputEl = $state<HTMLInputElement | null>(null);
	let activeTab = $state<ResultsActiveTab>('thoughts');
	let customActiveModels = $derived(models.filter((m) => m.active && !m.isBuiltin));

	let slashToolQuery = $derived.by(() => {
		const trimmed = followUpInput.trimStart();
		if (!trimmed.startsWith('/')) return null;
		const firstSpace = trimmed.search(/\s/);
		if (firstSpace !== -1) return null;
		return trimmed.toLowerCase();
	});

	let matchingSlashTools = $derived.by(() => {
		if (slashToolQuery === null || dismissSlashMenu) return [];
		return SLASH_TOOLS.filter((t) => t.command.startsWith(slashToolQuery!));
	});

	function selectSlashTool(item: SlashToolItem) {
		followUpInput = item.needsArg ? `${item.command} ` : item.command;
		slashToolIndex = 0;
		dismissSlashMenu = false;
		followUpInputEl?.focus();
	}
	let activeModelView = $state<'split' | 'codex' | 'deepseek'>('split');
	let searchQuery = $state<string>('');
	let logFilter = $state<'all' | 'thoughts' | 'exec' | 'error'>('all');
	let copied = $state<boolean>(false);
	let showExportMenu = $state<boolean>(false);
	let copiedSession = $state<boolean>(false);
	let copiedHandoff = $state<boolean>(false);
	let copiedId = $state<boolean>(false);
	let liveAnchorEl = $state<HTMLDivElement | null>(null);
	let scrollBodyEl = $state<HTMLDivElement | null>(null);
	let showScrollToBottom = $state<boolean>(false);

	// Side-by-side live preview (HTML / Markdown)
	let previewFiles = $state<PreviewFileEntry[]>([]);
	let selectedPreviewPath = $state<string>('');
	let showSidePreview = $state<boolean>(false);
	let dismissedPreviewWs = $state<string>('');

	async function loadPreviewFiles(ws: string) {
		if (!ws || ws === 'all' || ws === 'auto-temp') {
			previewFiles = [];
			selectedPreviewPath = '';
			showSidePreview = false;
			return;
		}
		try {
			const res = await fetch(`/api/workspaces/${encodeURIComponent(ws)}/files`);
			if (!res.ok) return;
			const data = await res.json();
			const list: PreviewFileEntry[] = (Array.isArray(data?.files) ? data.files : []).filter(
				(f: PreviewFileEntry) => f.isHtml
			);
			previewFiles = list;
			if (!list.length) {
				selectedPreviewPath = '';
				showSidePreview = false;
				return;
			}
			if (!selectedPreviewPath || !list.some((f) => f.path === selectedPreviewPath)) {
				const preferred = list.find((f) => f.isHtml && f.name.toLowerCase() === 'index.html')
					|| list[0];
				selectedPreviewPath = preferred.path;
			}
		} catch {}
	}

	function toggleSidePreview() {
		showSidePreview = !showSidePreview;
	}

	$effect(() => {
		const ws = resolvedWorkspace;
		if (ws) {
			if (ws !== dismissedPreviewWs) {
				showSidePreview = false;
				selectedPreviewPath = '';
				dismissedPreviewWs = ws;
			}
			loadPreviewFiles(ws);
		} else {
			previewFiles = [];
			selectedPreviewPath = '';
			showSidePreview = false;
			dismissedPreviewWs = '';
		}
	});

	function scrollToBottom(smooth = true) {
		if (!scrollBodyEl) return;
		scrollBodyEl.scrollTo({
			top: scrollBodyEl.scrollHeight,
			behavior: smooth ? 'smooth' : 'auto'
		});
	}

	function handleBodyScroll() {
		if (!scrollBodyEl) return;
		const distFromBottom = scrollBodyEl.scrollHeight - scrollBodyEl.scrollTop - scrollBodyEl.clientHeight;
		showScrollToBottom = distFromBottom > 180;
	}

	function jumpToTurn(turnNumber: number) {
		const el = scrollBodyEl?.querySelector(`#turn-checkpoint-${turnNumber}`) as HTMLElement | null;
		if (el) {
			el.scrollIntoView({ behavior: 'smooth', block: 'start' });
		}
	}

	$effect(() => {
		if (isExecuting) {
			activeTab = 'thoughts';
			requestAnimationFrame(() => scrollToBottom(true));
		}
	});

	$effect(() => {
		if (singleResult || dualCodex || consensusResult || sessionThread.length) {
			if (activeTab === 'thoughts') {
				requestAnimationFrame(() => scrollToBottom(true));
			}
		}
	});

	let hasActiveOutput = $derived(Boolean(consensusResult || (dualCodex && dualDeepSeek) || singleResult || terminalLogs));
	let resolvedWorkspace = $derived(
		wsDetails?.name ||
			(activeWs && activeWs !== 'all' && activeWs !== 'auto-temp' ? activeWs : '') ||
			sessionThread[sessionThread.length - 1]?.workspace ||
			''
	);
	let resolvedSessionId = $derived(
		selectedTaskId || sessionThread[sessionThread.length - 1]?.id || liveTaskId || ''
	);
	let showSplitPreview = $derived(
		Boolean(showSidePreview && activeTab === 'thoughts' && hasActiveOutput && resolvedWorkspace && previewFiles.length > 0)
	);

	function buildSessionMarkdown(): string {
		const evidence = getTestEvidence();
		const lines: string[] = [
			`# Proxmox Codex Bridge — Session Report`,
			resolvedSessionId ? `- **Session ID:** \`${resolvedSessionId}\`` : '',
			`- **Date:** ${new Date().toLocaleString()}`,
			resolvedWorkspace ? `- **Workspace:** \`${resolvedWorkspace}\`` : '',
			sessionThread.length > 1 ? `- **Turns:** ${sessionThread.length}` : '',
			''
		].filter(Boolean);

		if (sessionThread.length > 0) {
			sessionThread.forEach((turn, idx) => {
				const parsedTurn = extractThoughtAndBody(turn.logs || '');
				const answer = turn.answer || parsedTurn.body || turn.logs || '';
				lines.push(`## Turn ${idx + 1} — ${turn.provider}`);
				lines.push(`### User\n${turn.prompt}\n`);
				lines.push(`### Assistant\n${answer}\n`);
				if (turn.generatedImages && turn.generatedImages.length > 0) {
					lines.push(`#### Generated Images`);
					for (const img of turn.generatedImages) {
						lines.push(`- ![generated](${img})`);
					}
					lines.push('');
				}
				if (turn.diff && turn.diff !== '(No tracked files modified)' && turn.diff !== '(No files modified)') {
					lines.push(`#### Diff\n\`\`\`diff\n${turn.diff}\n\`\`\`\n`);
				}
			});
		} else if (consensusResult) {
			lines.push(`## Consensus Final Solution\n${consensusResult.finalSolution?.logs || ''}\n`);
			if (consensusResult.finalSolution?.diff) {
				lines.push(`### Diff\n\`\`\`diff\n${consensusResult.finalSolution.diff}\n\`\`\`\n`);
			}
		} else if (singleResult) {
			const parsed = extractThoughtAndBody(singleResult.logs || '');
			lines.push(`## ${singleResult.provider}\n${singleResult.answer || parsed.body || singleResult.logs}\n`);
			if (singleResult.generatedImages?.length) {
				lines.push(`### Generated Images`);
				for (const img of singleResult.generatedImages) lines.push(`- ![generated](${img})`);
				lines.push('');
			}
			if (singleResult.diff) {
				lines.push(`### Diff\n\`\`\`diff\n${singleResult.diff}\n\`\`\`\n`);
			}
		} else if (dualCodex && dualDeepSeek) {
			lines.push(`## Codex\n${dualCodex.logs}\n\n## DeepSeek\n${dualDeepSeek.logs}\n`);
		}

		if (evidence?.ran) {
			lines.push(`## Test Gate (${evidence.passed ? 'PASSED' : 'FAILED'})\n\`\`\`\n${evidence.output}\n\`\`\`\n`);
		}
		return lines.join('\n');
	}

	function copySessionMarkdown() {
		const md = buildSessionMarkdown();
		copyText(md).then((ok) => {
			if (ok) {
				copiedSession = true;
				setTimeout(() => (copiedSession = false), 1800);
			} else {
				toast.error('Copy failed', 'เบราว์เซอร์ไม่อนุญาตให้คัดลอก');
			}
		});
		showExportMenu = false;
	}

	function copySessionId() {
		if (!resolvedSessionId) return;
		copyText(resolvedSessionId).then((ok) => {
			if (ok) {
				copiedId = true;
				setTimeout(() => (copiedId = false), 1600);
			} else {
				toast.error('Copy failed', `ID: ${resolvedSessionId}`);
			}
		});
	}

	function buildGeminiHandoff(): string {
		const lines = [
			`รับช่วงงานต่อจาก Proxmox Codex Bridge`,
			resolvedSessionId ? `- Session ID: ${resolvedSessionId}` : '',
			resolvedWorkspace ? `- Workspace: ${resolvedWorkspace}` : '',
			sessionThread.length > 0 ? `- Turns: ${sessionThread.length}` : '',
			resolvedSessionId
				? `\nดึงรายละเอียด session + diff จริงด้วยคำสั่ง:\n\`\`\`powershell\npython "$HOME/.gemini/config/ask_models.py" --get ${resolvedSessionId}\n\`\`\``
				: ''
		].filter(Boolean);
		return lines.join('\n');
	}

	function copyGeminiHandoff() {
		if (!resolvedSessionId) return;
		copyText(buildGeminiHandoff()).then((ok) => {
			if (ok) {
				copiedHandoff = true;
				setTimeout(() => (copiedHandoff = false), 1800);
			} else {
				toast.error('Copy failed', 'เบราว์เซอร์ไม่อนุญาตให้คัดลอก');
			}
		});
		showExportMenu = false;
	}

	function submitFollowUp() {
		const msg = followUpInput.trim();
		if (!msg || isExecuting || !onFollowUp) return;
		followUpInput = '';
		onFollowUp(msg);
	}

	function getCurrentDiff(): string {
		if (consensusResult) return consensusResult.finalSolution?.diff || '';
		if (dualCodex && dualDeepSeek) {
			return activeTab === 'deepseek_diff' ? dualDeepSeek.diff : dualCodex.diff;
		}
		return singleResult?.diff || '';
	}

	function copyCurrentDiff() {
		const d = getCurrentDiff();
		if (!d) return;
		copyText(d).then((ok) => {
			if (ok) {
				copied = true;
				setTimeout(() => (copied = false), 2000);
			}
		});
	}

	function getActiveRawLogs(): string {
		if (dualCodex && dualDeepSeek) {
			return `=== CODEX LOGS ===\n${dualCodex.logs}\n\n=== DEEPSEEK LOGS ===\n${dualDeepSeek.logs}`;
		}
		return singleResult?.logs || terminalLogs || '';
	}

	function getTestEvidence(): TestEvidence | null {
		if (consensusResult?.testEvidence) return consensusResult.testEvidence;
		if (singleResult?.testEvidence) return singleResult.testEvidence;
		if (dualCodex?.testEvidence) return dualCodex.testEvidence;
		return null;
	}

	function exportReport(format: 'markdown' | 'patch' | 'json') {
		const safeId = resolvedSessionId ? resolvedSessionId.replace(/[^a-zA-Z0-9_-]/g, '') : String(Date.now());
		let filename = `agent-report-${safeId}`;
		let content = '';
		let mime = 'text/plain';

		if (format === 'patch') {
			filename += '.patch';
			content = getCurrentDiff();
		} else if (format === 'json') {
			filename += '.json';
			mime = 'application/json';
			content = JSON.stringify(
				{
					sessionId: resolvedSessionId || null,
					workspace: resolvedWorkspace || null,
					singleResult,
					dualCodex,
					dualDeepSeek,
					consensusResult,
					testEvidence: getTestEvidence(),
					terminalLogs
				},
				null,
				2
			);
		} else {
			filename += '.md';
			mime = 'text/markdown';
			content = buildSessionMarkdown();
		}

		const blob = new Blob([content], { type: mime });
		const url = URL.createObjectURL(blob);
		const a = document.createElement('a');
		a.href = url;
		a.download = filename;
		a.click();
		URL.revokeObjectURL(url);
		showExportMenu = false;
	}

	function getFilteredLogLines(text: string): { line: string; matched: boolean }[] {
		if (!text) return [];
		const lines = text.split('\n');
		const q = searchQuery.toLowerCase().trim();
		return lines
			.map((line) => {
				const lower = line.toLowerCase();
				let matchFilter = true;
				if (logFilter === 'thoughts') {
					matchFilter = lower.includes('think') || lower.includes('plan') || lower.includes('i will');
				} else if (logFilter === 'exec') {
					matchFilter = lower.includes('exec') || lower.includes('$') || lower.includes('/bin/bash');
				} else if (logFilter === 'error') {
					matchFilter = lower.includes('error') || lower.includes('fail');
				}
				return { line, matched: matchFilter && (q ? lower.includes(q) : true) };
			})
			.filter((item) => item.matched);
	}
</script>

<div class="surface-card relative rounded-2xl flex-1 flex flex-col overflow-hidden min-h-[520px] max-h-[calc(100vh-130px)]">
	<!-- Clean Uncluttered Header Tabs -->
	<div class="flex items-center justify-between gap-3 border-b border-slate-100 px-4 bg-white">
		<div class="flex items-center gap-1 overflow-x-auto text-xs">
			<button
				type="button"
				onclick={() => (activeTab = 'thoughts')}
				class="px-3 py-3 font-medium border-b-2 transition-colors whitespace-nowrap flex items-center gap-1.5 cursor-pointer {activeTab === 'thoughts' ? 'border-slate-900 text-slate-900' : 'border-transparent text-slate-500 hover:text-slate-800'}"
			>
				<Brain class="size-3.5 {activeTab === 'thoughts' ? 'text-indigo-600' : 'text-slate-400'}" strokeWidth={1.75} />
				<span>Response</span>
			</button>

			{#if dualCodex && dualDeepSeek}
				<button
					type="button"
					onclick={() => (activeTab = 'diff')}
					class="px-3 py-3 font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer {activeTab === 'diff' ? 'border-slate-900 text-slate-900' : 'border-transparent text-slate-500 hover:text-slate-800'}"
				>
					Codex Diff
				</button>
				<button
					type="button"
					onclick={() => (activeTab = 'deepseek_diff')}
					class="px-3 py-3 font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer {activeTab === 'deepseek_diff' ? 'border-slate-900 text-slate-900' : 'border-transparent text-slate-500 hover:text-slate-800'}"
				>
					Local Diff
				</button>
			{:else}
				<button
					type="button"
					onclick={() => (activeTab = 'diff')}
					class="px-3 py-3 font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer {activeTab === 'diff' ? 'border-slate-900 text-slate-900' : 'border-transparent text-slate-500 hover:text-slate-800'}"
				>
					Git Diff
				</button>
			{/if}

			{#if getTestEvidence()?.ran}
				<button
					type="button"
					onclick={() => (activeTab = 'tests')}
					class="px-3 py-3 font-medium border-b-2 transition-colors whitespace-nowrap flex items-center gap-1.5 cursor-pointer {activeTab === 'tests' ? 'border-emerald-600 text-emerald-700' : 'border-transparent text-slate-500 hover:text-slate-800'}"
				>
					{#if getTestEvidence()?.passed}
						<ShieldCheck class="size-3.5 text-emerald-600" />
						<span>Tests Passed</span>
					{:else}
						<ShieldAlert class="size-3.5 text-rose-500" />
						<span>Tests Failed</span>
					{/if}
				</button>
			{/if}

			<button
				type="button"
				onclick={() => (activeTab = 'logs')}
				class="px-3 py-3 font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer {activeTab === 'logs' ? 'border-slate-900 text-slate-900' : 'border-transparent text-slate-500 hover:text-slate-800'}"
			>
				Logs
			</button>

			<button
				type="button"
				onclick={() => (activeTab = 'files')}
				class="px-3 py-3 font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer {activeTab === 'files' ? 'border-slate-900 text-slate-900' : 'border-transparent text-slate-500 hover:text-slate-800'}"
			>
				Files
			</button>
		</div>

		<!-- Compact Single-Line Actions -->
		<div class="flex items-center gap-1.5 shrink-0">
			{#if hasActiveOutput && previewFiles.length > 0}
				<button
					type="button"
					onclick={toggleSidePreview}
					class="tactile-btn text-[11px] px-2.5 py-1 rounded-lg border flex items-center gap-1 font-medium cursor-pointer whitespace-nowrap {showSidePreview && activeTab === 'thoughts' ? 'bg-slate-900 border-slate-900 text-white' : 'bg-white hover:bg-slate-50 border-slate-200 text-slate-600'}"
					title="แสดง/ซ่อน Live Preview ด้านข้าง"
				>
					{#if showSidePreview && activeTab === 'thoughts'}
						<PanelRightClose class="size-3" />
					{:else}
						<PanelRightOpen class="size-3 text-emerald-600" />
					{/if}
					<span class="hidden sm:inline">Preview</span>
				</button>
			{/if}

			{#if hasActiveOutput && resolvedSessionId}
				<button
					type="button"
					onclick={copySessionId}
					class="hidden sm:inline-flex text-[11px] font-mono px-2 py-1 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 text-slate-600 items-center gap-1 cursor-pointer whitespace-nowrap"
					title="คัดลอก Session ID: {resolvedSessionId}"
				>
					{#if copiedId}
						<Check class="size-3 text-emerald-600" />
						<span class="text-emerald-700">Copied</span>
					{:else}
						<Copy class="size-3 text-slate-400" />
						<span>{resolvedSessionId.length > 14 ? `${resolvedSessionId.slice(0, 12)}…` : resolvedSessionId}</span>
					{/if}
				</button>
			{/if}

			{#if hasActiveOutput && canFollowUp && onStartFollowUpThread}
				<button
					type="button"
					onclick={onStartFollowUpThread}
					class="tactile-btn text-[11px] px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100/80 border border-indigo-200/80 text-indigo-700 flex items-center gap-1 font-medium cursor-pointer whitespace-nowrap"
					title="ถามต่อจากบริบทของงานนี้"
				>
					<CornerDownRight class="size-3" />
					<span class="hidden sm:inline">Follow-up</span>
				</button>
			{/if}

			{#if hasActiveOutput && onRetry}
				<button
					type="button"
					onclick={onRetry}
					class="tactile-btn text-[11px] px-2.5 py-1 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 text-slate-600 flex items-center gap-1 font-medium cursor-pointer whitespace-nowrap"
					title="รันงานนี้ใหม่อีกครั้ง"
				>
					<RotateCcw class="size-3 text-slate-400" />
					<span class="hidden sm:inline">Retry</span>
				</button>
			{/if}

			{#if hasActiveOutput}
				<div class="relative">
					<button
						type="button"
						onclick={() => (showExportMenu = !showExportMenu)}
						class="tactile-btn text-[11px] px-2.5 py-1 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 text-slate-600 flex items-center gap-1 font-medium cursor-pointer whitespace-nowrap"
						title="Export Report"
					>
						<Download class="size-3 text-slate-400" />
						<span class="hidden md:inline">Export</span>
					</button>

					{#if showExportMenu}
						<div class="absolute right-0 top-9 w-56 bg-white border border-slate-200 rounded-xl shadow-lg py-1 z-50 text-xs">
							{#if resolvedSessionId}
								<button
									type="button"
									onclick={copyGeminiHandoff}
									class="w-full text-left px-3 py-1.5 hover:bg-indigo-50 text-indigo-700 cursor-pointer flex items-center justify-between font-medium border-b border-slate-100"
								>
									<span>{copiedHandoff ? 'Copied Handoff!' : 'Copy Handoff for Gemini'}</span>
									<span class="text-indigo-400 text-[10px]">ID</span>
								</button>
							{/if}
							<button
								type="button"
								onclick={() => exportReport('markdown')}
								class="w-full text-left px-3 py-1.5 hover:bg-slate-50 text-slate-700 cursor-pointer flex items-center justify-between"
							>
								<span>Session Markdown (.md)</span>
								<span class="text-slate-400 text-[10px]">Report</span>
							</button>
							<button
								type="button"
								onclick={copySessionMarkdown}
								class="w-full text-left px-3 py-1.5 hover:bg-slate-50 text-slate-700 cursor-pointer flex items-center justify-between"
							>
								<span>{copiedSession ? 'Copied Session!' : 'Copy Session Markdown'}</span>
								<span class="text-slate-400 text-[10px]">Clip</span>
							</button>
							<button
								type="button"
								onclick={() => exportReport('patch')}
								class="w-full text-left px-3 py-1.5 hover:bg-slate-50 text-slate-700 cursor-pointer flex items-center justify-between"
							>
								<span>Git Patch (.patch)</span>
								<span class="text-slate-400 text-[10px]">Diff</span>
							</button>
							<button
								type="button"
								onclick={() => exportReport('json')}
								class="w-full text-left px-3 py-1.5 hover:bg-slate-50 text-slate-700 cursor-pointer flex items-center justify-between"
							>
								<span>Audit JSON (.json)</span>
								<span class="text-slate-400 text-[10px]">Raw</span>
							</button>
						</div>
					{/if}
				</div>
			{/if}

			<span
				class="hidden lg:inline-flex text-[11px] font-medium px-2.5 py-1 rounded-full whitespace-nowrap {taskBadgeType === 'running' ? 'bg-amber-50 text-amber-700 border border-amber-200' : taskBadgeType === 'success' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : taskBadgeType === 'error' ? 'bg-rose-50 text-rose-700 border border-rose-200' : 'bg-slate-100 text-slate-500'}"
			>
				{taskBadge}
			</span>
		</div>
	</div>

	<!-- Log Search & Filter Bar (Only on Raw Logs tab so Response stays clean!) -->
	{#if activeTab === 'logs'}
		<div class="px-4 py-2.5 bg-slate-50/70 border-b border-slate-100 flex items-center justify-between gap-3 text-xs flex-wrap">
			<div class="relative flex-1 min-w-[200px]">
				<Search class="size-3.5 absolute left-3 top-2 text-slate-400" />
				<input
					type="text"
					bind:value={searchQuery}
					placeholder="ค้นหาใน Raw Logs..."
					class="w-full pl-8 pr-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-mono text-slate-800 focus:outline-none focus:border-slate-400 placeholder:text-slate-400"
				/>
			</div>
			<div class="flex items-center gap-1 text-[11px]">
				{#each (['all', 'thoughts', 'exec', 'error'] as const) as f}
					<button
						type="button"
						onclick={() => (logFilter = f)}
						class="px-2.5 py-1 rounded-lg capitalize transition cursor-pointer {logFilter === f ? 'bg-slate-900 text-white font-medium' : 'text-slate-500 hover:bg-slate-200/70'}"
					>
						{f}
					</button>
				{/each}
			</div>
		</div>
	{/if}

	<!-- Body Content (Scrollable Chat Viewport) -->
	<div
		bind:this={scrollBodyEl}
		onscroll={handleBodyScroll}
		class="p-5 sm:p-6 overflow-y-auto overscroll-contain flex-1 text-[14px] leading-relaxed bg-white"
	>
		{#if activeTab === 'thoughts'}
			<div class={showSplitPreview ? 'grid grid-cols-1 lg:grid-cols-12 gap-5 items-start' : ''}>
				<div class={showSplitPreview ? 'lg:col-span-5 min-w-0' : ''}>
					<SessionHistoryBubbles {sessionThread} />

					{#if consensusResult}
						<ConsensusView consensus={consensusResult} />
					{:else if dualCodex && dualDeepSeek}
						<DualCompareView
							codex={dualCodex}
							deepseek={dualDeepSeek}
							workspace={wsDetails?.name || ''}
							{activeModelView}
							onChangeModelView={(v) => (activeModelView = v)}
						/>
					{:else if singleResult}
						<SingleResultView result={singleResult} onViewDiffTab={() => (activeTab = 'diff')} />
					{:else if terminalLogs}
						<pre class="text-xs font-mono text-slate-700 bg-slate-50 border border-slate-200/80 rounded-xl p-4 whitespace-pre-wrap overflow-x-auto">{terminalLogs}</pre>
					{:else if !isExecuting}
						<EmptyStarterView {recentHistory} {onApplyStarter} {onSelectHistoryTask} />
					{/if}

					{#if isExecuting}
						<div bind:this={liveAnchorEl} class="mt-5 pt-5 border-t border-slate-100 space-y-3 animate-float-in">
							{#if livePrompt.trim()}
								<div class="flex justify-end">
									<div class="max-w-[85%] rounded-2xl rounded-tr-sm bg-indigo-600 text-white px-4 py-2.5 text-[14.5px] whitespace-pre-wrap shadow-xs">
										<div class="text-[10px] font-mono text-indigo-200 mb-0.5">
											Turn {sessionThread.length + 1} · You
										</div>
										{livePrompt}
									</div>
								</div>
							{/if}
							<LiveStreamPanel
								taskId={liveTaskId}
								stage={taskBadge}
								provider={liveProvider}
								{thinkingStream}
								{contentStream}
								{agentStreams}
								startedAt={liveStartedAt}
								{isCancelling}
								onCancel={onCancelLive}
							/>
						</div>
					{/if}
				</div>

				{#if showSplitPreview}
					<div class="lg:col-span-7 min-w-0">
						<SidePreviewPanel
							workspace={resolvedWorkspace}
							files={previewFiles}
							selectedPath={selectedPreviewPath}
							onSelectPath={(p) => (selectedPreviewPath = p)}
							onClose={() => (showSidePreview = false)}
							onRefreshList={() => loadPreviewFiles(resolvedWorkspace)}
						/>
					</div>
				{/if}
			</div>

		<!-- DIFF TAB -->
		{:else if activeTab === 'diff' || activeTab === 'deepseek_diff'}
			<DiffViewer
				diff={getCurrentDiff()}
				branch={activeTab === 'deepseek_diff' ? dualDeepSeek?.branch : (consensusResult?.finalSolution?.branch || singleResult?.branch || dualCodex?.branch)}
				workspace={activeWs}
				onGitUpdated={onGitUpdated}
			/>
			{#if !getCurrentDiff() || getCurrentDiff() === '(No tracked files modified)' || getCurrentDiff() === '(No files modified)'}
				<div class="text-xs text-slate-400 py-10 text-center">ไม่มีการแก้ไขไฟล์โค้ดในงานนี้</div>
			{/if}

		<!-- TESTS TAB -->
		{:else if activeTab === 'tests'}
			<TestEvidenceView evidence={getTestEvidence()} />

		<!-- RAW LOGS TAB -->
		{:else if activeTab === 'logs'}
			<div class="flex flex-col gap-0.5 font-mono text-xs bg-slate-50 border border-slate-200/80 rounded-xl p-3.5 max-h-[520px] overflow-y-auto">
				{#each getFilteredLogLines(getActiveRawLogs()) as item}
					<div class="py-0.5 px-1.5 rounded {item.line.includes('exec') ? 'text-indigo-700' : item.line.toLowerCase().includes('error') ? 'text-rose-600' : 'text-slate-700'}">
						{item.line}
					</div>
				{:else}
					<div class="text-slate-400 italic py-6 text-center font-sans">ยังไม่มี Raw Logs สำหรับงานนี้</div>
				{/each}
			</div>

		<!-- FILES & COMMITS TAB -->
		{:else if activeTab === 'files'}
			{#if resolvedWorkspace}
				<div class="flex flex-col gap-4 animate-float-in">
					<GitActionsBar workspace={resolvedWorkspace} onUpdated={onGitUpdated} />
					<WorkspaceFilesTab workspace={resolvedWorkspace} />
					{#if wsDetails?.recentCommits?.length}
						<div>
							<div class="text-slate-500 text-[11px] uppercase tracking-wider mb-1.5 font-semibold">Recent Commits · {wsDetails.name}</div>
							<div class="space-y-1 p-3 bg-slate-50 rounded-xl border border-slate-200/80 font-mono text-xs">
								{#each wsDetails.recentCommits as commit}
									<div class="text-slate-700 truncate">{commit}</div>
								{/each}
							</div>
						</div>
					{/if}
				</div>
			{:else}
				<div class="text-xs text-slate-400 py-10 text-center">
					เลือกโปรเจกต์ทางซ้าย หรือรันงานเพื่อเปิด File Explorer และ Live HTML Preview
				</div>
			{/if}
		{/if}
	</div>

	{#if activeTab === 'thoughts' && !showSplitPreview && sessionThread.length > 1}
		<TurnCheckpoints {sessionThread} onJump={jumpToTurn} />
	{/if}

	{#if showScrollToBottom && activeTab === 'thoughts'}
		<button
			type="button"
			onclick={() => scrollToBottom(true)}
			class="absolute right-5 bottom-16 z-20 px-3 py-1.5 rounded-full bg-slate-900/90 hover:bg-slate-800 text-white text-xs font-medium shadow-lg flex items-center gap-1.5 cursor-pointer animate-fade-in"
			title="เลื่อนลงล่างสุด"
		>
			<ArrowDown class="size-3.5" />
			<span>ล่างสุด</span>
		</button>
	{/if}

	<!-- Clean Follow-up Input Footer -->
	{#if !(isExecuting || taskBadgeType === 'running') && (singleResult || dualCodex || consensusResult) && onFollowUp}
		<div class="relative border-t border-slate-100 bg-slate-50/70 px-4 py-3 flex flex-wrap sm:flex-nowrap items-center gap-2">
			{#if matchingSlashTools.length > 0}
				<div
					class="absolute left-4 right-4 sm:right-auto sm:w-[420px] bottom-full mb-2 z-30 rounded-xl border border-slate-200 bg-white shadow-lg overflow-hidden animate-float-in"
					role="listbox"
					aria-label="เลือกคำสั่ง Tool"
				>
					<div class="px-3 py-1.5 border-b border-slate-100 bg-slate-50/80 text-[10px] font-medium text-slate-500 flex items-center justify-between">
						<span>Slash Tools — เลือกเพื่อให้โมเดลเรียกใช้ทันที</span>
						<span class="font-mono">↑↓ · Enter</span>
					</div>
					<div class="max-h-60 overflow-y-auto divide-y divide-slate-100/80">
						{#each matchingSlashTools as item, i (item.command)}
							<button
								type="button"
								onclick={() => selectSlashTool(item)}
								onmouseenter={() => (slashToolIndex = i)}
								class="w-full px-3 py-2 text-left flex items-center justify-between gap-3 cursor-pointer transition-colors {i === slashToolIndex ? 'bg-indigo-50/90 text-indigo-950' : 'hover:bg-slate-50 text-slate-800'}"
							>
								<div class="min-w-0">
									<div class="flex items-center gap-1.5">
										<code class="text-xs font-mono font-semibold text-indigo-600">{item.command}</code>
										{#if item.argHint}
											<span class="text-[11px] font-mono text-slate-400">{item.argHint}</span>
										{/if}
									</div>
									<p class="text-[11px] text-slate-500 truncate mt-0.5">{item.description}</p>
								</div>
								<span class="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 shrink-0">{item.tool}</span>
							</button>
						{/each}
					</div>
				</div>
			{/if}

			<MessageSquarePlus class="size-4 text-indigo-500 shrink-0 hidden sm:block" strokeWidth={1.75} />
			<select
				bind:value={provider}
				disabled={isExecuting}
				aria-label="เลือกโมเดลสำหรับถามต่อ"
				title="เปลี่ยนโมเดลสำหรับส่งคำถามต่อได้ทันที"
				class="h-9 max-w-[165px] rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 focus:border-indigo-400 focus:outline-none disabled:opacity-50 cursor-pointer shrink-0"
			>
				<option value="codex">Codex (ChatGPT)</option>
				<option value="deepseek">DeepSeek R1</option>
				<option value="both">Dual Compare</option>
				<option value="consensus">Consensus</option>
				{#each customActiveModels as m (m.id)}
					<option value={m.id}>{m.badge || m.name}</option>
				{/each}
			</select>
			<input
				type="text"
				bind:this={followUpInputEl}
				bind:value={followUpInput}
				oninput={() => {
					dismissSlashMenu = false;
					slashToolIndex = 0;
				}}
				onkeydown={(e) => {
					if (matchingSlashTools.length > 0) {
						if (e.key === 'ArrowDown') {
							e.preventDefault();
							slashToolIndex = (slashToolIndex + 1) % matchingSlashTools.length;
							return;
						}
						if (e.key === 'ArrowUp') {
							e.preventDefault();
							slashToolIndex = (slashToolIndex - 1 + matchingSlashTools.length) % matchingSlashTools.length;
							return;
						}
						if (e.key === 'Escape') {
							e.preventDefault();
							dismissSlashMenu = true;
							return;
						}
						if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
							const picked = matchingSlashTools[slashToolIndex] || matchingSlashTools[0];
							if (picked && (e.key === 'Tab' || followUpInput.trim().toLowerCase() !== picked.command || picked.needsArg)) {
								e.preventDefault();
								selectSlashTool(picked);
								return;
							}
						}
					}
					if (e.key === 'Enter' && !e.shiftKey) {
						e.preventDefault();
						submitFollowUp();
					}
				}}
				disabled={isExecuting}
				placeholder="ถามต่อหรือพิมพ์ / เพื่อเลือก Tool... (กด Enter เพื่อส่ง)"
				class="flex-1 min-w-[180px] bg-white border border-slate-200 focus:border-slate-400 focus:ring-2 focus:ring-slate-900/5 rounded-xl px-3.5 py-2 text-[14px] text-slate-800 placeholder:text-slate-400 focus:outline-none disabled:opacity-50 transition-all"
			/>
			<button
				type="button"
				onclick={submitFollowUp}
				disabled={isExecuting || !followUpInput.trim()}
				class="tactile-btn h-9 px-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap"
			>
				<Send class="size-3" strokeWidth={2} />
				<span>ส่งต่อ</span>
			</button>
		</div>
	{/if}
</div>
