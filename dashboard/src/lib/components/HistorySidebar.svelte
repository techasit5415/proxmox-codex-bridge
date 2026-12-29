<script lang="ts">
	import { History, RotateCcw, Search, Plus, RefreshCw, Clock, Layers, X, Paperclip, CornerDownRight, Trash2 } from 'lucide-svelte';
	import type { TaskRecord, TaskJobData } from '../types';
	import { fmtTokens, getNetTokens } from '../types';

	interface Props {
		history: TaskRecord[];
		activeJobs?: TaskJobData[];
		selectedTaskId: string | null;
		isLoading: boolean;
		activeWs?: string;
		onSelectTask: (item: TaskRecord) => void;
		onRefresh: () => void;
		onClearWorkspaceFilter?: () => void;
		onNewTask?: () => void;
		onOpenQueue?: () => void;
		onWatchJob?: (job: TaskJobData) => void;
		onServerSearch?: (query: string) => void;
		onDeleteTask?: (taskId: string) => void;
	}

	let {
		history,
		activeJobs = [],
		selectedTaskId,
		isLoading,
		activeWs = 'all',
		onSelectTask,
		onRefresh,
		onClearWorkspaceFilter,
		onNewTask,
		onOpenQueue,
		onWatchJob,
		onServerSearch,
		onDeleteTask
	}: Props = $props();

	let historyFilter = $state<'all' | 'codex' | 'deepseek' | 'both' | 'consensus'>('all');
	let searchQuery = $state<string>('');
	let searchDebounce: ReturnType<typeof setTimeout> | null = null;

	$effect(() => {
		const q = searchQuery;
		if (!onServerSearch) return;
		if (searchDebounce) clearTimeout(searchDebounce);
		searchDebounce = setTimeout(() => {
			onServerSearch(q.trim());
		}, 260);
		return () => {
			if (searchDebounce) clearTimeout(searchDebounce);
		};
	});

	function formatDuration(ms?: number): string {
		if (!ms || ms <= 0) return '';
		if (ms < 1000) return `${ms}ms`;
		const sec = Math.round(ms / 1000);
		if (sec < 60) return `${sec}s`;
		return `${Math.floor(sec / 60)}m${sec % 60}s`;
	}

	let workspaceFilteredHistory = $derived.by(() => {
		if (!activeWs || activeWs === 'all' || activeWs === 'auto-temp') return history;
		return history.filter((h) => h.workspace === activeWs);
	});

	let filteredActiveJobs = $derived.by(() => {
		let jobs = activeJobs;
		if (activeWs && activeWs !== 'all' && activeWs !== 'auto-temp') {
			jobs = jobs.filter((j) => j.workspace === activeWs);
		}
		if (historyFilter !== 'all') {
			jobs = jobs.filter((j) => {
				const p = (j.provider || '').toLowerCase();
				if (historyFilter === 'consensus') return p.includes('consensus');
				if (historyFilter === 'both') return p === 'both' || p.includes('dual');
				if (historyFilter === 'deepseek') return p.includes('deepseek') || p.startsWith('kmitl:');
				if (historyFilter === 'codex') return p.includes('codex');
				return true;
			});
		}
		const q = searchQuery.trim().toLowerCase();
		if (q) {
			jobs = jobs.filter(
				(j) => (j.prompt || '').toLowerCase().includes(q) || (j.workspace || '').toLowerCase().includes(q)
			);
		}
		return jobs;
	});

	let filteredHistory = $derived.by(() => {
		let base = workspaceFilteredHistory;
		if (historyFilter === 'consensus') {
			base = base.filter((h) => h.mode === 'consensus' || h.provider?.includes('Consensus'));
		} else if (historyFilter === 'codex') {
			base = base.filter(
				(h) =>
					h.mode !== 'both' &&
					h.mode !== 'consensus' &&
					!h.provider?.includes('Dual') &&
					!h.provider?.includes('Consensus') &&
					(h.provider?.includes('Codex') || (!h.provider?.includes('DeepSeek') && !h.provider?.includes('KMITL')))
			);
		} else if (historyFilter === 'deepseek') {
			base = base.filter(
				(h) =>
					h.mode !== 'both' &&
					h.mode !== 'consensus' &&
					!h.provider?.includes('Dual') &&
					!h.provider?.includes('Consensus') &&
					(h.provider?.includes('DeepSeek') || h.provider?.includes('KMITL'))
			);
		} else if (historyFilter === 'both') {
			base = base.filter((h) => h.mode === 'both' || h.provider?.includes('Dual'));
		}

		const q = searchQuery.trim().toLowerCase();
		if (q) {
			base = base.filter(
				(h) =>
					(h.prompt || '').toLowerCase().includes(q) ||
					(h.workspace || '').toLowerCase().includes(q) ||
					(h.provider || '').toLowerCase().includes(q)
			);
		}
		return base;
	});

	interface SessionGroup {
		rootId: string;
		latest: TaskRecord;
		rootPrompt: string;
		turnCount: number;
		memberIds: Set<string>;
		totalNetTokens: number;
	}

	let groupedSessions = $derived.by((): SessionGroup[] => {
		const byId = new Map<string, TaskRecord>();
		for (const item of filteredHistory) byId.set(item.id, item);

		const findRootId = (item: TaskRecord): string => {
			let cur: TaskRecord | undefined = item;
			const seen = new Set<string>();
			while (cur?.parentTaskId && byId.has(cur.parentTaskId) && !seen.has(cur.id)) {
				seen.add(cur.id);
				cur = byId.get(cur.parentTaskId);
			}
			return cur?.id || item.id;
		};

		const groups = new Map<string, TaskRecord[]>();
		for (const item of filteredHistory) {
			const rootId = findRootId(item);
			const arr = groups.get(rootId) || [];
			arr.push(item);
			groups.set(rootId, arr);
		}

		const result: SessionGroup[] = [];
		for (const [rootId, items] of groups.entries()) {
			items.sort((a, b) => a.timestamp - b.timestamp);
			const first = items[0];
			const latest = items[items.length - 1];
			const totalNetTokens = items.reduce((sum, it) => sum + getNetTokens(it.tokens), 0);
			result.push({
				rootId,
				latest,
				rootPrompt: first.prompt || latest.prompt || '(No prompt)',
				turnCount: items.length,
				memberIds: new Set(items.map((it) => it.id)),
				totalNetTokens
			});
		}

		result.sort((a, b) => b.latest.timestamp - a.latest.timestamp);
		return result;
	});
	function getBadgeInfo(item: TaskRecord) {
		if (item.mode === 'consensus' || item.provider?.includes('Consensus')) {
			return { label: 'Consensus', class: 'bg-amber-50 text-amber-700 border border-amber-200/80' };
		}
		if (item.mode === 'both' || item.provider?.includes('Dual')) {
			return { label: 'Compare', class: 'bg-indigo-50 text-indigo-700 border border-indigo-200/80' };
		}
		if (item.provider?.includes('KMITL GPU (')) {
			const m = item.provider.match(/KMITL GPU \(([^)]+)\)/);
			const modelLabel = m ? m[1] : 'Local GPU';
			return { label: modelLabel, class: 'bg-violet-50 text-violet-700 border border-violet-200/80' };
		}
		if (item.provider?.includes('DeepSeek')) {
			return { label: 'DeepSeek R1', class: 'bg-violet-50 text-violet-700 border border-violet-200/80' };
		}
		return { label: 'Codex', class: 'bg-emerald-50 text-emerald-700 border border-emerald-200/80' };
	}

	function getActiveJobBadge(provider: string) {
		const raw = (provider || '').trim();
		const p = raw.toLowerCase();
		if (p.includes('consensus')) return 'Consensus';
		if (p === 'both' || p.includes('dual')) return 'Compare';
		if (p.startsWith('kmitl:')) return raw.slice(6);
		if (p.includes('deepseek')) return 'DeepSeek R1';
		return 'Codex';
	}

	function formatWorkspaceLabel(ws?: string): string {
		if (!ws || ws === 'auto-temp' || ws === 'temp' || ws === 'all') return 'Auto Temp';
		if (ws.startsWith('temp-')) {
			return ws.replace(/^temp-/, '').replace(/-[a-z0-9]{4}$/i, '');
		}
		return ws;
	}

	function formatTime(ts: number): string {
		if (!ts) return '';
		const d = new Date(ts);
		const isToday = new Date().toDateString() === d.toDateString();
		const timeStr = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
		if (isToday) return timeStr;
		return `${d.getMonth() + 1}/${d.getDate()} ${timeStr}`;
	}

	const filterPills: Array<{ id: 'all' | 'codex' | 'deepseek' | 'both' | 'consensus'; label: string }> = [
		{ id: 'all', label: 'All' },
		{ id: 'codex', label: 'Codex' },
		{ id: 'deepseek', label: 'Local' },
		{ id: 'both', label: 'Dual' },
		{ id: 'consensus', label: 'Loop' }
	];
</script>

<div class="surface-card rounded-2xl p-3.5 flex flex-col gap-3 flex-1 min-h-0">
	<!-- Header -->
	<div class="flex items-center justify-between text-xs px-0.5">
		<div class="flex items-center gap-1.5 text-slate-800 font-semibold overflow-hidden">
			<History class="size-3.5 text-slate-400 shrink-0" strokeWidth={1.75} />
			<span class="shrink-0">History</span>
			{#if activeWs && activeWs !== 'all' && activeWs !== 'auto-temp'}
				<div class="flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 font-mono truncate max-w-[95px]">
					<span class="truncate">{activeWs}</span>
					{#if onClearWorkspaceFilter}
						<button
							type="button"
							onclick={onClearWorkspaceFilter}
							title="Clear workspace filter"
							class="text-indigo-400 hover:text-indigo-700 cursor-pointer shrink-0"
						>
							<X class="size-2.5" />
						</button>
					{/if}
				</div>
			{/if}
			<span class="text-[10px] px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-500 font-mono shrink-0">
				{filteredHistory.length + filteredActiveJobs.length}
			</span>
		</div>

		<div class="flex items-center gap-1">
			{#if activeJobs.length > 0 && onOpenQueue}
				<button
					type="button"
					onclick={onOpenQueue}
					class="tactile-btn text-[10px] px-2 py-0.5 rounded-full bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 flex items-center gap-1 cursor-pointer font-mono"
					title="View active job queue"
				>
					<Layers class="size-2.5 text-amber-600" strokeWidth={1.75} />
					<span>{activeJobs.length}</span>
				</button>
			{/if}
			{#if selectedTaskId && onNewTask}
				<button
					type="button"
					onclick={onNewTask}
					class="tactile-btn text-[11px] px-2 py-0.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white flex items-center gap-1 cursor-pointer font-medium"
					title="Start a new task"
				>
					<Plus class="size-3" strokeWidth={2} />
					<span>New</span>
				</button>
			{/if}
			<button
				type="button"
				onclick={onRefresh}
				title="Refresh history"
				class="tactile-btn p-1 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-slate-700 cursor-pointer"
			>
				<RotateCcw class="size-3.5 {isLoading ? 'animate-spin' : ''}" strokeWidth={1.75} />
			</button>
		</div>
	</div>

	<!-- Clean Search Input -->
	<div class="relative">
		<Search class="size-3.5 absolute left-3 top-2 text-slate-400" strokeWidth={1.75} />
		<input
			type="text"
			bind:value={searchQuery}
			placeholder="ค้นหาประวัติ..."
			class="w-full pl-8 pr-7 py-1.5 bg-slate-50 border border-slate-200/90 focus:bg-white focus:border-slate-400 focus:ring-2 focus:ring-slate-900/5 rounded-xl text-xs text-slate-800 focus:outline-none placeholder:text-slate-400 transition-all"
		/>
		{#if searchQuery}
			<button
				type="button"
				onclick={() => (searchQuery = '')}
				class="absolute right-2.5 top-1.5 text-slate-400 hover:text-slate-700 text-xs cursor-pointer"
			>&times;</button>
		{/if}
	</div>

	<!-- Single-Line Crisp Filter Pills -->
	<div class="flex items-center gap-1 p-1 bg-slate-100/80 rounded-xl text-[11px]">
		{#each filterPills as pill (pill.id)}
			<button
				type="button"
				onclick={() => (historyFilter = pill.id)}
				class="flex-1 py-1 rounded-lg text-center transition-all cursor-pointer whitespace-nowrap {historyFilter === pill.id ? 'bg-white text-slate-900 font-semibold shadow-2xs' : 'text-slate-500 hover:text-slate-800'}"
			>
				{pill.label}
			</button>
		{/each}
	</div>

	<!-- History Items List -->
	<div class="flex flex-col gap-1.5 max-h-[420px] overflow-y-auto pr-0.5">
		{#each filteredActiveJobs as job (job.id)}
			<button
				type="button"
				onclick={() => (job.status === 'running' && onWatchJob ? onWatchJob(job) : onOpenQueue && onOpenQueue())}
				class="tactile-btn w-full text-left p-2.5 rounded-xl text-xs border flex flex-col gap-1 cursor-pointer {job.status === 'running' ? 'bg-emerald-50/70 border-emerald-200 text-slate-900' : 'bg-amber-50/70 border-amber-200 text-slate-900'}"
			>
				<div class="flex items-center justify-between font-mono text-[10px]">
					<span class="px-1.5 py-0.5 rounded-md font-medium flex items-center gap-1 {job.status === 'running' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}">
						{#if job.status === 'running'}
							<RefreshCw class="size-2.5 animate-spin" strokeWidth={2} />
							<span>Running · {getActiveJobBadge(job.provider)}</span>
						{:else}
							<Clock class="size-2.5" strokeWidth={2} />
							<span>Queued · {getActiveJobBadge(job.provider)}</span>
						{/if}
					</span>
					<span class="text-[10px] font-semibold text-emerald-600">LIVE</span>
				</div>
				<div class="text-xs line-clamp-2 text-slate-800 leading-snug font-medium">
					{job.prompt || '(No prompt)'}
				</div>
				{#if job.stage}
					<div class="text-[10px] text-slate-500 font-mono truncate">{job.stage}</div>
				{/if}
			</button>
		{/each}

		{#each groupedSessions as session (session.rootId)}
			{@const item = session.latest}
			{@const badge = getBadgeInfo(item)}
			{@const isSelected = Boolean(selectedTaskId && session.memberIds.has(selectedTaskId))}
			<div
				class="group relative w-full text-left p-2.5 rounded-xl text-xs transition-all duration-150 border flex flex-col gap-1.5 cursor-pointer {isSelected ? 'bg-indigo-50/70 border-indigo-200 text-slate-900 shadow-2xs' : 'bg-white border-slate-200/70 text-slate-700 hover:bg-slate-50/90 hover:border-slate-300/80'}"
				role="button"
				tabindex="0"
				onclick={() => onSelectTask(item)}
				onkeydown={(e) => {
					if (e.key === 'Enter' || e.key === ' ') {
						e.preventDefault();
						onSelectTask(item);
					}
				}}
				title={`Workspace: ${formatWorkspaceLabel(item.workspace)} | ${session.turnCount} turn(s) | Tokens: ${fmtTokens(session.totalNetTokens)} net\n${session.rootPrompt}`}
			>
				<div class="flex items-center justify-between gap-1.5 font-mono text-[10px]">
					<div class="flex items-center gap-1 min-w-0">
						<span class="px-1.5 py-0.5 rounded-md font-medium truncate max-w-[110px] {badge.class}">
							{badge.label}
						</span>
						{#if session.turnCount > 1}
							<span class="px-1.5 py-0.5 rounded-md bg-sky-50 text-sky-700 border border-sky-200 font-semibold shrink-0" title="Unified multi-turn session">
								{session.turnCount} turns
							</span>
						{:else if item.parentTaskId}
							<span class="px-1 py-0.5 rounded-md bg-sky-50 text-sky-600 border border-sky-200" title="Follow-up thread">
								<CornerDownRight class="size-2.5" />
							</span>
						{/if}
						{#if item.attachments && item.attachments.length > 0}
							<span
								class="px-1 py-0.5 rounded-md bg-slate-100 text-slate-600 flex items-center gap-0.5 shrink-0"
								title={item.attachments.map((a) => a.name).join(', ')}
							>
								<Paperclip class="size-2.5" strokeWidth={1.75} />
								<span>{item.attachments.length}</span>
							</span>
						{/if}
					</div>
					<div class="flex items-center gap-1 shrink-0">
						<span class="text-slate-400">{formatTime(item.timestamp)}</span>
						{#if onDeleteTask}
							<button
								type="button"
								onclick={(e) => {
									e.stopPropagation();
									onDeleteTask(item.id);
								}}
								class="opacity-0 group-hover:opacity-100 p-0.5 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-all cursor-pointer"
								title="ลบออกจากประวัติ"
							>
								<Trash2 class="size-2.5" />
							</button>
						{/if}
					</div>
				</div>

				<div class="text-[13px] line-clamp-2 text-slate-800 leading-snug font-medium">
					{session.rootPrompt}
				</div>

				<div class="flex items-center justify-between font-mono text-[11px] text-slate-400">
					<span class="truncate max-w-[115px]">{formatWorkspaceLabel(item.workspace)}</span>
					<div class="flex items-center gap-1.5">
						{#if item.durationMs}
							<span>{formatDuration(item.durationMs)}</span>
						{/if}
						<span class="text-slate-500">{fmtTokens(session.totalNetTokens)} net</span>
					</div>
				</div>
			</div>
		{:else}
			{#if isLoading && filteredActiveJobs.length === 0}
				<div class="flex flex-col gap-2 py-1" aria-label="Loading history">
					{#each [0, 1, 2, 3] as idx (idx)}
						<div class="p-2.5 rounded-xl border border-slate-200/70 bg-white flex flex-col gap-2">
							<div class="flex items-center justify-between gap-2">
								<span class="h-3.5 w-16 rounded bg-slate-200"></span>
								<span class="h-3 w-10 rounded bg-slate-100"></span>
							</div>
							<span class="h-3.5 rounded bg-slate-200 {idx % 2 === 0 ? 'w-11/12' : 'w-3/4'}"></span>
							<div class="flex items-center justify-between gap-2">
								<span class="h-2.5 w-20 rounded bg-slate-100"></span>
								<span class="h-2.5 w-12 rounded bg-slate-100"></span>
							</div>
						</div>
					{/each}
				</div>
			{:else if filteredActiveJobs.length === 0}
				<div class="text-xs text-slate-400 py-8 text-center flex flex-col items-center gap-2">
					<span>
						{#if searchQuery}
							ไม่พบประวัติที่ตรงกับ "{searchQuery}"
						{:else if activeWs && activeWs !== 'all' && activeWs !== 'auto-temp'}
							ยังไม่มีประวัติใน {activeWs}
						{:else}
							ยังไม่มีประวัติการใช้งาน
						{/if}
					</span>
					{#if activeWs && activeWs !== 'all' && activeWs !== 'auto-temp' && onClearWorkspaceFilter}
						<button
							type="button"
							onclick={onClearWorkspaceFilter}
							class="text-[11px] px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 cursor-pointer transition-colors"
						>
							ดูประวัติทั้งหมด
						</button>
					{/if}
				</div>
			{/if}
		{/each}
	</div>
</div>
