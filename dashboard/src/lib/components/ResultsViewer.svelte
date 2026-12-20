<script lang="ts">
	import {
		Brain,
		Search,
		Copy,
		Check,
		FileCode,
		Download,
		ShieldCheck,
		ShieldAlert,
		Sparkles,
		Clock,
		ArrowRight,
		Send,
		MessageSquarePlus,
		CornerDownRight,
		RotateCcw,
		ArrowDown
	} from 'lucide-svelte';
	import type {
		TaskResult,
		WorkspaceDetails,
		ConsensusData,
		TestEvidence,
		TaskRecord,
		ProviderMode,
		TaskBadgeType,
		ResultsActiveTab
	} from '../types';
	import { fmtTokens, getNetTokens, extractThoughtAndBody } from '../types';
	import DualCompareView from './DualCompareView.svelte';
	import SingleResultView from './SingleResultView.svelte';
	import ConsensusView from './ConsensusView.svelte';
	import DiffViewer from './DiffViewer.svelte';
	import GitActionsBar from './GitActionsBar.svelte';
	import MarkdownRenderer from './MarkdownRenderer.svelte';
	import WorkspaceFilesTab from './WorkspaceFilesTab.svelte';
	import LiveStreamPanel from './LiveStreamPanel.svelte';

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
		livePrompt?: string;
		liveProvider?: string;
		thinkingStream?: string;
		contentStream?: string;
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
		livePrompt = '',
		liveProvider = 'codex',
		thinkingStream = '',
		contentStream = '',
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
	let activeTab = $state<ResultsActiveTab>('thoughts');
	let activeModelView = $state<'split' | 'codex' | 'deepseek'>('split');
	let searchQuery = $state<string>('');
	let logFilter = $state<'all' | 'thoughts' | 'exec' | 'error'>('all');
	let copied = $state<boolean>(false);
	let showExportMenu = $state<boolean>(false);
	let copiedSession = $state<boolean>(false);
	let liveAnchorEl = $state<HTMLDivElement | null>(null);
	let scrollBodyEl = $state<HTMLDivElement | null>(null);
	let showScrollToBottom = $state<boolean>(false);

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

	function buildSessionMarkdown(): string {
		const evidence = getTestEvidence();
		const lines: string[] = [
			`# Proxmox Codex Bridge — Session Report`,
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
		if (navigator.clipboard) {
			navigator.clipboard.writeText(md).then(() => {
				copiedSession = true;
				setTimeout(() => (copiedSession = false), 1800);
			}).catch(() => {});
		}
		showExportMenu = false;
	}

	function submitFollowUp() {
		const msg = followUpInput.trim();
		if (!msg || isExecuting || !onFollowUp) return;
		followUpInput = '';
		onFollowUp(msg);
	}

	const quickStarters: Array<{
		title: string;
		desc: string;
		badge: string;
		provider: ProviderMode;
		prompt: string;
	}> = [
		{
			title: 'วิเคราะห์ร่วม 3 โมเดล (Consensus)',
			desc: 'Codex และ Local GPU เสนอแนวทาง สลับกันตรวจแล้วสังเคราะห์ทางออกที่ดีที่สุด',
			badge: 'Consensus',
			provider: 'consensus',
			prompt: 'ช่วยออกแบบสถาปัตยกรรมและแนวทางปรับปรุงระบบสำหรับ: '
		},
		{
			title: 'วิเคราะห์คลังโค้ด GitHub อัตโนมัติ',
			desc: 'ระบุลิงก์ GitHub เพื่อให้ระบบโคลนโค้ดและดึงโครงสร้างไฟล์ให้โมเดลตรวจสอบ',
			badge: 'GitHub',
			provider: 'deepseek',
			prompt: 'ช่วยวิเคราะห์โครงสร้างโปรเจกต์ จุดเด่น และสิ่งที่ควรปรับปรุงของ https://github.com/'
		},
		{
			title: 'สืบค้นข้อมูลจากเว็บสด',
			desc: 'ค้นหาข้อมูลล่าสุดจากอินเทอร์เน็ตและสรุปวิเคราะห์เป็นภาษาไทยที่อ่านง่าย',
			badge: 'Web Search',
			provider: 'deepseek',
			prompt: 'ค้นหาข้อมูลล่าสุดจากอินเทอร์เน็ตเกี่ยวกับ: '
		},
		{
			title: 'ตรวจโค้ดและบั๊กแบบ Dual Compare',
			desc: 'รัน Codex และ DeepSeek พร้อมกันใน Git Worktree แยกกันเพื่อเทียบผลลัพธ์',
			badge: 'Dual',
			provider: 'both',
			prompt: 'ช่วยตรวจสอบโค้ดในโปรเจกต์นี้ หาช่องโหว่หรือบั๊ก และเสนอแนวทางแก้ไข'
		}
	];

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
		navigator.clipboard.writeText(d);
		copied = true;
		setTimeout(() => (copied = false), 2000);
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
		let filename = `agent-report-${Date.now()}`;
		let content = '';
		let mime = 'text/plain';

		if (format === 'patch') {
			filename += '.patch';
			content = getCurrentDiff();
		} else if (format === 'json') {
			filename += '.json';
			mime = 'application/json';
			content = JSON.stringify(
				{ singleResult, dualCodex, dualDeepSeek, consensusResult, testEvidence: getTestEvidence(), terminalLogs },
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
						<div class="absolute right-0 top-9 w-52 bg-white border border-slate-200 rounded-xl shadow-lg py-1 z-50 text-xs">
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
			{#if sessionThread.length > 1}
				<div class="mb-5 space-y-3.5 pb-5 border-b border-slate-100">
					<div class="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
						<span>Session History ({sessionThread.length} turns)</span>
					</div>
					{#each sessionThread.slice(0, -1) as turn, idx (turn.id)}
						{@const turnParsed = extractThoughtAndBody(turn.logs || '')}
						<div class="space-y-2 animate-float-in">
							<!-- User Message Bubble -->
							<div class="flex justify-end">
								<div class="max-w-[85%] rounded-2xl rounded-tr-sm bg-indigo-50 border border-indigo-100 px-4 py-2.5 text-[14.5px] text-slate-900 whitespace-pre-wrap">
									<div class="text-[10px] font-mono text-indigo-500 mb-0.5">Turn {idx + 1} · You</div>
									{turn.prompt}
								</div>
							</div>
							<!-- Assistant Reply Bubble -->
							<div class="max-w-[95%] rounded-2xl rounded-tl-sm bg-slate-50/80 border border-slate-200/80 px-4 py-3 text-slate-800">
								<div class="flex items-center justify-between text-[10px] font-mono text-slate-400 mb-1">
									<span>{turn.provider}</span>
									<span>{fmtTokens(getNetTokens(turn.tokens))} net</span>
								</div>
								<MarkdownRenderer content={turn.answer || turnParsed.body || '(No response body)'} class="text-[14.5px]" />
								{#if turn.generatedImages && turn.generatedImages.length > 0}
									<div class="mt-2.5 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
										{#each turn.generatedImages as imgUrl (imgUrl)}
											<a href={imgUrl} target="_blank" rel="noreferrer" class="block rounded-xl border border-slate-200 bg-white p-1.5 hover:border-indigo-300 transition-colors">
												<img src={imgUrl} alt="Generated" loading="lazy" class="max-h-60 w-auto mx-auto rounded-lg object-contain" />
											</a>
										{/each}
									</div>
								{/if}
							</div>
						</div>
					{/each}
					{#if sessionThread.at(-1)?.prompt}
						<div class="flex justify-end pt-1">
							<div class="max-w-[85%] rounded-2xl rounded-tr-sm bg-indigo-600 text-white px-4 py-2.5 text-[14.5px] whitespace-pre-wrap shadow-xs">
								<div class="text-[10px] font-mono text-indigo-200 mb-0.5">Turn {sessionThread.length} · You</div>
								{sessionThread.at(-1)?.prompt}
							</div>
						</div>
					{/if}
				</div>
			{/if}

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
				<!-- Clean Executive Empty State -->
				<div class="max-w-2xl mx-auto py-8 flex flex-col gap-7 animate-float-in">
					<div class="text-center space-y-2">
						<div class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-indigo-50 text-indigo-700 text-[11px] font-medium border border-indigo-100">
							<Sparkles class="size-3" />
							<span>Multi-Agent Workspace</span>
						</div>
						<h2 class="text-xl font-semibold text-slate-900 tracking-tight">วันนี้อยากให้ช่วยอะไรครับ?</h2>
						<p class="text-xs text-slate-500">เลือกเทมเพลตด้านล่าง หรือพิมพ์คำสั่งในช่อง Prompt ด้านบนได้เลย</p>
					</div>

					<div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
						{#each quickStarters as s (s.title)}
							<button
								type="button"
								onclick={() => onApplyStarter?.(s.prompt, s.provider)}
								class="tactile-btn group text-left p-4 rounded-2xl border border-slate-200/90 bg-white hover:border-indigo-300 hover:shadow-md hover:shadow-indigo-950/[0.04] transition-all cursor-pointer flex flex-col gap-2"
							>
								<div class="flex items-center justify-between">
									<span class="text-[10px] font-mono font-medium px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 group-hover:bg-indigo-50 group-hover:text-indigo-700 transition-colors">
										{s.badge}
									</span>
									<ArrowRight class="size-3.5 text-slate-300 group-hover:text-indigo-500 group-hover:translate-x-0.5 transition-all" />
								</div>
								<div class="text-[13px] font-semibold text-slate-800">{s.title}</div>
								<div class="text-xs text-slate-500 leading-relaxed">{s.desc}</div>
							</button>
						{/each}
					</div>

					{#if recentHistory.length > 0 && onSelectHistoryTask}
						<div class="space-y-2.5">
							<div class="flex items-center gap-1.5 text-xs font-medium text-slate-500">
								<Clock class="size-3.5" />
								<span>งานล่าสุด</span>
							</div>
							<div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
								{#each recentHistory.slice(0, 4) as item (item.id)}
									<button
										type="button"
										onclick={() => onSelectHistoryTask(item)}
										class="tactile-btn text-left p-3 rounded-xl border border-slate-200/80 bg-slate-50/50 hover:bg-white hover:border-slate-300 transition-all cursor-pointer flex flex-col gap-1"
									>
										<div class="text-xs font-medium text-slate-800 line-clamp-1">{item.prompt}</div>
										<div class="text-[10px] font-mono text-slate-400 flex items-center justify-between">
											<span>{item.provider}</span>
											<span>{fmtTokens(getNetTokens(item.tokens))} net</span>
										</div>
									</button>
								{/each}
							</div>
						</div>
					{/if}
				</div>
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
						startedAt={liveStartedAt}
						{isCancelling}
						onCancel={onCancelLive}
					/>
				</div>
			{/if}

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
			{@const evidence = getTestEvidence()}
			{#if evidence?.ran}
				<div class="space-y-4">
					<div class="p-4 rounded-2xl border flex items-center gap-3 {evidence.passed ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900' : 'bg-rose-50/70 border-rose-200 text-rose-900'}">
						{#if evidence.passed}
							<ShieldCheck class="size-5 text-emerald-600 shrink-0" />
							<div>
								<div class="font-semibold text-sm">
									{evidence.type === 'syntax_check' ? 'Syntax Verification Passed' : 'Test Suite Passed'}
								</div>
								<div class="text-xs opacity-80">Command: <code class="font-mono">{evidence.testCmd}</code></div>
							</div>
						{:else}
							<ShieldAlert class="size-5 text-rose-600 shrink-0" />
							<div>
								<div class="font-semibold text-sm">
									{evidence.type === 'syntax_check' ? 'Syntax Errors Detected' : 'Test Suite Failed'}
								</div>
								<div class="text-xs opacity-80">Command: <code class="font-mono">{evidence.testCmd}</code></div>
							</div>
						{/if}
					</div>
					<pre class="p-4 bg-slate-50 rounded-xl border border-slate-200 text-xs font-mono text-slate-700 whitespace-pre-wrap max-h-96 overflow-y-auto">{evidence.output || '(No output)'}</pre>
				</div>
			{:else}
				<div class="text-xs text-slate-400 py-10 text-center">ไม่มีผลรัน Test Gate สำหรับงานนี้</div>
			{/if}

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
		<div class="border-t border-slate-100 bg-slate-50/70 px-4 py-3 flex items-center gap-2.5">
			<MessageSquarePlus class="size-4 text-indigo-500 shrink-0" strokeWidth={1.75} />
			<input
				type="text"
				bind:value={followUpInput}
				onkeydown={(e) => {
					if (e.key === 'Enter' && !e.shiftKey) {
						e.preventDefault();
						submitFollowUp();
					}
				}}
				disabled={isExecuting}
				placeholder="ถามต่อหรือสั่งแก้เพิ่มจากผลลัพธ์นี้... (กด Enter เพื่อส่ง)"
				class="flex-1 bg-white border border-slate-200 focus:border-slate-400 focus:ring-2 focus:ring-slate-900/5 rounded-xl px-3.5 py-2 text-[14px] text-slate-800 placeholder:text-slate-400 focus:outline-none disabled:opacity-50 transition-all"
			/>
			<button
				type="button"
				onclick={submitFollowUp}
				disabled={isExecuting || !followUpInput.trim()}
				class="tactile-btn h-8 px-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap"
			>
				<Send class="size-3" strokeWidth={2} />
				<span>ส่งต่อ</span>
			</button>
		</div>
	{/if}
</div>
