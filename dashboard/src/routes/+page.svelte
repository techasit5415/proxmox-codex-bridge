<script lang="ts">
	import { onMount } from 'svelte';
	import type { PageData } from './$types';
	import type { 
		SystemStatus, 
		WorkspaceDetails, 
		TaskRecord, 
		TaskResult, 
		ConsensusData,
		TokenStats,
		AIModelConfig,
		TaskJobData,
		TaskAttachmentInput,
		ProviderMode,
		TaskBadgeType
	} from '../lib/types';

	import Header from '../lib/components/Header.svelte';
	import WorkspaceSidebar from '../lib/components/WorkspaceSidebar.svelte';
	import HistorySidebar from '../lib/components/HistorySidebar.svelte';
	import QuickCommand from '../lib/components/QuickCommand.svelte';
	import TaskInput from '../lib/components/TaskInput.svelte';
	import ResultsViewer from '../lib/components/ResultsViewer.svelte';
	import CloneModal from '../lib/components/CloneModal.svelte';
	import SettingsModal from '../lib/components/SettingsModal.svelte';
	import QueueModal from '../lib/components/QueueModal.svelte';
	import AnalyticsModal from '../lib/components/AnalyticsModal.svelte';
	import FollowUpBanner from '../lib/components/FollowUpBanner.svelte';
	import ToastStack from '../lib/components/ToastStack.svelte';
	import MetricsModal from '../lib/components/MetricsModal.svelte';
	import SchedulesModal from '../lib/components/SchedulesModal.svelte';
	import RemotePcModal from '../lib/components/RemotePcModal.svelte';
	import QuotaModal from '../lib/components/QuotaModal.svelte';
	import { toast } from '../lib/toast.svelte';

	let { data }: { data: PageData } = $props();

	// State: Default to 'all' (Unselected / Auto-Temp mode) — NEVER auto-select first workspace on refresh!
	let status = $state<SystemStatus | null>(null);
	let workspaces = $state<string[]>(data.workspaces || []);
	let activeWs = $state<string>('all');
	let wsDetails = $state<WorkspaceDetails | null>(null);
	let models = $state<AIModelConfig[]>([]);
	let showSettingsModal = $state<boolean>(false);
	let showQueueModal = $state<boolean>(false);
	let showAnalyticsModal = $state<boolean>(false);
	let showMetricsModal = $state<boolean>(false);
	let showSchedulesModal = $state<boolean>(false);
	let showRemotePcModal = $state<boolean>(false);
	let showQuotaModal = $state<boolean>(false);
	let codexRemainingPct = $state<number | null>(null);
	let showQuickCommand = $state<boolean>(false);
	let pendingPcApprovals = $state<
		Array<{
			approvalId: string;
			hostname: string;
			command: string;
			reason: string;
			requestedBy: string;
		}>
	>([]);
	let currentEventSource: EventSource | null = null;

	// Live streaming & follow-up state
	let activeTaskId = $state<string | null>(null);
	let activeStartedAt = $state<number | null>(null);
	let isCancelling = $state<boolean>(false);
	let thinkingStream = $state<string>('');
	let contentStream = $state<string>('');
	let followUpParent = $state<{ id: string; prompt: string } | null>(null);
	let sessionThread = $state<TaskRecord[]>([]);
	let serverSearchQuery = $state<string>('');
	let lastError = $state<{ title: string; detail: string } | null>(null);

	async function parseJsonSafe(res: Response): Promise<any> {
		const text = await res.text();
		if (!text) return {};
		try {
			return JSON.parse(text);
		} catch {
			return { error: `HTTP ${res.status}: ${text.slice(0, 400)}` };
		}
	}

	function reportError(title: string, detail: string) {
		const msg = detail || 'Unknown error';
		lastError = { title, detail: msg };
		toast.error(title, msg);
	}

	// History state
	let history = $state<TaskRecord[]>(data.history || []);
	let selectedTaskId = $state<string | null>(null);
	let isLoadingHistory = $state<boolean>(false);

	let prompt = $state<string>('');
	let branch = $state<string>('');
	let provider = $state<ProviderMode>('codex');
	let attachments = $state<TaskAttachmentInput[]>([]);
	let isExecuting = $state<boolean>(false);
	let taskBadge = $state<string>('Ready');
	let taskBadgeType = $state<TaskBadgeType>('idle');

	// Execution outputs
	let singleResult = $state<TaskResult | null>(null);
	let dualCodex = $state<TaskResult | null>(null);
	let dualDeepSeek = $state<TaskResult | null>(null);
	let consensusResult = $state<ConsensusData | null>(null);
	let tokenStats = $state<TokenStats | null>(null);

	// Modal
	let showCloneModal = $state<boolean>(false);
	let isCloning = $state<boolean>(false);

	// Terminal
	let isRunningCmd = $state<boolean>(false);
	let terminalLogs = $state<string>('');

	async function fetchStatus() {
		try {
			const res = await fetch('/api/status');
			if (res.ok) {
				status = await res.json();
				if (status?.tokens && !selectedTaskId) tokenStats = status.tokens;
			}
		} catch (e) {
			console.error(e);
		}
	}

	async function fetchWorkspaces() {
		try {
			const res = await fetch('/api/workspaces');
			if (res.ok) {
				const d = await res.json();
				workspaces = d.workspaces || [];
				// Only reset to 'all' if a specific workspace was selected and later deleted;
				// NEVER force workspaces[0] ('Android-Tv') when activeWs is 'all' or 'auto-temp'!
				if (activeWs !== 'all' && activeWs !== 'auto-temp' && !workspaces.includes(activeWs)) {
					activeWs = 'all';
					wsDetails = null;
				} else if (activeWs && activeWs !== 'all' && activeWs !== 'auto-temp') {
					fetchWorkspaceDetails(activeWs);
				}
			}
		} catch (e) {
			console.error(e);
		}
	}

	async function fetchWorkspaceDetails(name: string) {
		if (!name || name === 'all' || name === 'auto-temp') {
			wsDetails = null;
			return;
		}
		try {
			const res = await fetch(`/api/workspaces/${encodeURIComponent(name)}`);
			if (res.ok) wsDetails = await res.json();
		} catch (e) {
			console.error(e);
		}
	}

	async function fetchModels() {
		try {
			const res = await fetch('/api/models');
			if (res.ok) {
				const d = await res.json();
				models = d.models || [];
			}
		} catch (e) {
			console.error('Failed to fetch models:', e);
		}
	}

	function selectWorkspace(ws: string) {
		// Toggle: clicking the active workspace again deselects it back to 'all'
		if (activeWs === ws && ws !== 'all') {
			activeWs = 'all';
			wsDetails = null;
			return;
		}

		activeWs = ws;
		if (ws && ws !== 'all' && ws !== 'auto-temp') {
			fetchWorkspaceDetails(ws);
		} else {
			wsDetails = null;
		}
	}

	function handleApplyStarter(starterPrompt: string, starterProvider: ProviderMode) {
		selectedTaskId = null;
		prompt = starterPrompt;
		provider = starterProvider;
	}

	async function handleFollowUp(followUpMessage: string) {
		const msg = followUpMessage.trim();
		if (!msg || isExecuting) return;

		const parentId = selectedTaskId || sessionThread.at(-1)?.id || undefined;
		if (parentId) {
			followUpParent = { id: parentId, prompt: sessionThread.at(-1)?.prompt || prompt || parentId };
		}

		// Keep prompt clean (NO ugly [Previous Turn] injection!) — backend threads context via parentTaskId
		prompt = msg;
		await executeTask(parentId);
	}

	async function fetchHistory(autoSelectLatest = false, searchOverride?: string) {
		isLoadingHistory = true;
		try {
			const q = searchOverride !== undefined ? searchOverride : serverSearchQuery;
			const params = new URLSearchParams({ summary: 'true', limit: '80' });
			if (q.trim()) params.set('q', q.trim());
			const res = await fetch(`/api/history?${params.toString()}`);
			if (res.ok) {
				const d = await res.json();
				history = d.history || [];
				if (autoSelectLatest && history.length > 0 && !singleResult && !dualCodex && !isExecuting) {
					selectHistoryTask(history[0]);
				}
			}
		} catch (e) {
			console.error('Error fetching history:', e);
		} finally {
			isLoadingHistory = false;
		}
	}

	async function handleServerSearch(q: string) {
		serverSearchQuery = q;
		await fetchHistory(false, q);
	}

	async function handleDeleteHistoryTask(taskId: string) {
		try {
			const res = await fetch(`/api/history?id=${encodeURIComponent(taskId)}`, { method: 'DELETE' });
			if (res.ok) {
				history = history.filter((h) => h.id !== taskId);
				if (selectedTaskId === taskId) {
					clearSelectedTask();
				}
				toast.info('Removed from history');
			} else {
				const d = await res.json().catch(() => ({}));
				toast.error('Delete failed', d.error || 'Could not remove task');
			}
		} catch (e: any) {
			toast.error('Delete error', e.message);
		}
	}

	function handleStartFollowUp() {
		if (!selectedTaskId) return;
		const item = history.find((h) => h.id === selectedTaskId);
		followUpParent = {
			id: selectedTaskId,
			prompt: item?.prompt || prompt || selectedTaskId
		};
		prompt = '';
		toast.info('Follow-up thread ready', 'พิมพ์คำถามต่อยอดได้เลย ระบบจะส่งบริบทก่อนหน้าให้ด้วย');
	}

	function handleRetryCurrentTask() {
		if (!prompt.trim() || isExecuting) return;
		followUpParent = null;
		executeTask();
	}

	async function selectHistoryTask(item: TaskRecord) {
		selectedTaskId = item.id;
		prompt = item.prompt || '';
		branch = item.branch || '';
		
		if (item.workspace && workspaces.includes(item.workspace) && !item.workspace.startsWith('temp-')) {
			fetchWorkspaceDetails(item.workspace);
		}

		let fullItem = item;
		// Always load full task + full unified session thread from SQLite
		try {
			const res = await fetch(`/api/history?id=${encodeURIComponent(item.id)}`);
			if (res.ok) {
				const d = await res.json();
				if (d.task) {
					fullItem = d.task;
					const idx = history.findIndex((h) => h.id === item.id);
					if (idx !== -1) history[idx] = fullItem;
				}
				sessionThread = Array.isArray(d.thread) && d.thread.length > 0 ? d.thread : [fullItem];
			} else {
				sessionThread = [fullItem];
			}
		} catch (e) {
			console.error('Failed to load task details:', e);
			sessionThread = [fullItem];
		}

		if (fullItem.mode === 'consensus' && fullItem.consensus) {
			consensusResult = fullItem.consensus;
			dualCodex = null;
			dualDeepSeek = null;
			singleResult = null;
			provider = 'consensus';
		} else if (fullItem.mode === 'both' && fullItem.codex && fullItem.deepseek) {
			dualCodex = fullItem.codex;
			dualDeepSeek = fullItem.deepseek;
			consensusResult = null;
			singleResult = null;
			provider = 'both';
		} else {
			singleResult = {
				provider: fullItem.provider,
				branch: fullItem.branch,
				status: fullItem.status,
				diff: fullItem.diff || '',
				logs: fullItem.logs || '',
				answer: fullItem.answer,
				tokens: fullItem.tokens,
				generatedImages: fullItem.generatedImages
			};
			dualCodex = null;
			dualDeepSeek = null;
			consensusResult = null;
			if (fullItem.provider?.includes('DeepSeek')) {
				provider = 'deepseek';
			} else {
				provider = 'codex';
			}
		}

		taskBadge = 'Loaded from History';
		taskBadgeType = 'idle';

		if (fullItem.tokens) {
			const tot = fullItem.tokens.total_tokens || 0;
			const cached = fullItem.tokens.cached_input_tokens || 0;
			tokenStats = {
				totalTokens: tot,
				netTokens: fullItem.tokens.net_tokens ?? Math.max(0, tot - cached),
				inputTokens: fullItem.tokens.input_tokens || 0,
				cachedTokens: cached,
				outputTokens: fullItem.tokens.output_tokens || 0,
				sessionCount: history.length,
				latest: fullItem.tokens
			};
		}
	}

	function clearSelectedTask() {
		selectedTaskId = null;
		followUpParent = null;
		sessionThread = [];
		prompt = '';
		branch = '';
		attachments = [];
		singleResult = null;
		dualCodex = null;
		dualDeepSeek = null;
		consensusResult = null;
		terminalLogs = '';
		taskBadge = 'Ready';
		taskBadgeType = 'idle';
		fetchStatus();
	}

	function attachLiveJobStream(taskId: string, initialBadge = 'Queued in Redis Job Queue...') {
		if (currentEventSource) {
			currentEventSource.close();
			currentEventSource = null;
		}
		isExecuting = true;
		isCancelling = false;
		activeTaskId = taskId;
		activeStartedAt = Date.now();
		thinkingStream = '';
		contentStream = '';
		taskBadge = initialBadge;
		taskBadgeType = 'running';

		const eventSource = new EventSource('/api/task/' + taskId + '/events');
		currentEventSource = eventSource;

		eventSource.onmessage = async (e) => {
			try {
				const event = JSON.parse(e.data);
				if (event.type === 'status') {
					taskBadge = event.status === 'queued' ? 'Queued in Redis...' : 'Running on Proxmox...';
					fetchStatus();
				} else if (event.type === 'stage') {
					taskBadge = event.stage;
					fetchStatus();
				} else if (event.type === 'token') {
					if (event.channel === 'thinking') {
						thinkingStream += event.chunk || '';
					} else {
						contentStream += event.chunk || '';
					}
				} else if (event.type === 'done') {
					eventSource.close();
					if (currentEventSource === eventSource) currentEventSource = null;
					taskBadge = 'Completed';
					taskBadgeType = 'success';
					isExecuting = false;
					isCancelling = false;
					activeTaskId = null;

					const result = event.result || {};
					if (result.id) {
						selectedTaskId = result.id;
						try {
							const tr = await fetch(`/api/history?id=${encodeURIComponent(result.id)}`);
							if (tr.ok) {
								const td = await tr.json();
								if (Array.isArray(td.thread) && td.thread.length > 0) {
									sessionThread = td.thread;
								}
							}
						} catch {}
					}
					await fetchWorkspaces();

					if (result.mode === 'consensus') {
						consensusResult = result.consensus;
						dualCodex = null;
						dualDeepSeek = null;
						singleResult = null;
					} else if (result.mode === 'both') {
						dualCodex = result.codex;
						dualDeepSeek = result.deepseek;
						consensusResult = null;
						singleResult = null;
					} else {
						singleResult = result;
						dualCodex = null;
						dualDeepSeek = null;
						consensusResult = null;
					}

					if (activeWs && activeWs !== 'all' && activeWs !== 'auto-temp') {
						fetchWorkspaceDetails(activeWs);
					}
					fetchStatus();
					await fetchHistory(false);
					toast.success('Task completed', `${result.provider || provider} finished`);
				} else if (event.type === 'error') {
					eventSource.close();
					if (currentEventSource === eventSource) currentEventSource = null;
					const isCancelled = event.status === 'cancelled';
					taskBadge = isCancelled ? 'Cancelled' : 'Failed: ' + (event.error || 'Execution error');
					taskBadgeType = 'error';
					isExecuting = false;
					isCancelling = false;
					activeTaskId = null;
					fetchStatus();
					if (isCancelled) {
						toast.warning('Task cancelled', 'หยุดการทำงานเรียบร้อยแล้ว');
					} else {
						reportError('Task Failed', event.error || 'Execution error');
					}
				}
			} catch (parseErr: any) {
				console.error('SSE Parse Error:', parseErr);
				reportError('Stream Parse Error', parseErr?.message || 'Invalid SSE payload');
			}
		};

		eventSource.onerror = () => {
			eventSource.close();
			if (currentEventSource === eventSource) currentEventSource = null;
			setTimeout(async () => {
				try {
					const checkRes = await fetch(`/api/task/${encodeURIComponent(taskId)}`);
					const checkData = await parseJsonSafe(checkRes);
					const t = checkData.task;
					if (t?.status === 'failed') {
						taskBadge = 'Failed';
						taskBadgeType = 'error';
						reportError('Task Failed', t.error || 'Execution failed on server');
					} else if (t?.status === 'cancelled') {
						taskBadge = 'Cancelled';
						taskBadgeType = 'error';
						toast.warning('Task cancelled', t.error || 'Cancelled');
					} else if (t?.status === 'completed') {
						taskBadge = 'Completed';
						taskBadgeType = 'success';
						await fetchHistory(true);
					} else {
						taskBadge = 'Stream Disconnected';
						taskBadgeType = 'error';
						reportError('SSE Stream Disconnected', `การเชื่อมต่อสตรีมหลุดระหว่างรัน task ${taskId} (สถานะล่าสุด: ${t?.status || 'unknown'})`);
					}
				} catch (err: any) {
					taskBadge = 'Connection Error';
					taskBadgeType = 'error';
					reportError('Stream Connection Lost', err?.message || 'Cannot reach bridge server');
				} finally {
					fetchStatus();
					isExecuting = false;
					isCancelling = false;
					activeTaskId = null;
				}
			}, 1200);
		};
	}

	function handleWatchJob(job: TaskJobData) {
		selectedTaskId = null;
		prompt = job.prompt || '';
		const p = (job.provider || '').toLowerCase();
		if (p.includes('consensus')) provider = 'consensus';
		else if (p === 'both' || p.includes('dual')) provider = 'both';
		else if (p.includes('deepseek')) provider = 'deepseek';
		else provider = 'codex';

		attachLiveJobStream(job.id, job.stage || 'กำลังประมวลผลบน Proxmox...');
	}

	async function handleCancelQueueJob(taskId: string) {
		if (taskId === activeTaskId) isCancelling = true;
		try {
			const res = await fetch(`/api/task/${encodeURIComponent(taskId)}`, { method: 'DELETE' });
			const d = await res.json();
			if (!d.success) {
				toast.error('Cancel failed', d.error || 'ไม่สามารถยกเลิกงานได้');
				if (taskId === activeTaskId) isCancelling = false;
			} else {
				toast.warning('Cancellation sent', d.state === 'running' ? 'กำลังหยุดโปรเซสที่รันอยู่...' : 'นำออกจากคิวแล้ว');
			}
			await fetchStatus();
		} catch (e: any) {
			toast.error('Cancel error', e.message);
			if (taskId === activeTaskId) isCancelling = false;
		}
	}

	async function executeTask(explicitParentId?: string) {
		if (!prompt.trim() || isExecuting) return;

		// Direct /pc <command> shortcut -> execute on connected Windows PC Local Agent
		const trimmedPrompt = prompt.trim();
		if (/^\/pc(\s|$)/i.test(trimmedPrompt)) {
			const pcCmd = trimmedPrompt.replace(/^\/pc\s*/i, '').trim();
			if (!pcCmd) {
				showRemotePcModal = true;
				return;
			}
			isExecuting = true;
			lastError = null;
			taskBadge = 'Running on Windows PC...';
			taskBadgeType = 'running';
			try {
				const res = await fetch('/api/pc-agent/exec', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ command: pcCmd })
				});
				const data = await parseJsonSafe(res);
				if (!res.ok) {
					const errText = data?.result?.stderr || data?.error || `HTTP ${res.status}`;
					taskBadge = 'PC Command Failed';
					taskBadgeType = 'error';
					reportError('Remote PC Command Failed', errText);
				} else {
					const r = data.result;
					const mdParts = [
						`### Windows PC (\`${r.hostname}\`) — \`${r.command}\``,
						`- **Exit Code:** \`${r.exitCode}\` · **Duration:** \`${r.durationMs}ms\``,
						r.stdout ? `\n\`\`\`powershell\n${r.stdout.trim()}\n\`\`\`` : '',
						r.stderr ? `\n**stderr:**\n\`\`\`\n${r.stderr.trim()}\n\`\`\`` : ''
					].filter(Boolean);
					singleResult = {
						provider: `Windows PC (${r.hostname})`,
						branch: r.ok ? 'exit 0' : `exit ${r.exitCode}`,
						status: r.ok ? 'Completed' : 'Failed',
						diff: '',
						logs: mdParts.join('\n'),
						answer: mdParts.join('\n')
					};
					dualCodex = null;
					dualDeepSeek = null;
					consensusResult = null;
					taskBadge = r.ok ? 'PC Command Completed' : `PC Exit ${r.exitCode}`;
					taskBadgeType = r.ok ? 'success' : 'error';
					if (r.ok) toast.success('PC Command สำเร็จ', `${r.hostname} (${r.durationMs}ms)`);
					else reportError(`PC Command Exit ${r.exitCode}`, r.stderr || r.stdout || 'Command returned non-zero exit code');
				}
			} catch (e: any) {
				taskBadge = 'PC Agent Error';
				taskBadgeType = 'error';
				reportError('PC Agent Error', e?.message || 'Failed to reach PC Agent API');
			} finally {
				isExecuting = false;
			}
			return;
		}

		isExecuting = true;
		lastError = null;
		const safeExplicitParent = typeof explicitParentId === 'string' && explicitParentId.trim() ? explicitParentId.trim() : undefined;
		const parentId = safeExplicitParent || followUpParent?.id;
		if (!parentId) {
			selectedTaskId = null;
			sessionThread = [];
		}
		taskBadge = provider === 'consensus'
			? 'Running Multi-Agent Consensus Loop...'
			: (provider === 'both' ? 'Running Dual Agents (Worktrees)...' : 'Executing...');
		taskBadgeType = 'running';

		try {
			const sessionWs = parentId ? sessionThread.at(-1)?.workspace : undefined;
			const targetWs = sessionWs || ((activeWs === 'all' || !activeWs) ? 'auto-temp' : activeWs);
			const payloadAttachments = attachments.length > 0 ? attachments : undefined;
			const res = await fetch('/api/task', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					workspace: targetWs,
					prompt,
					branch,
					provider,
					parentTaskId: parentId,
					attachments: payloadAttachments
				})
			});
			const d = await parseJsonSafe(res);
			attachments = [];
			followUpParent = null;

			if (!res.ok) {
				taskBadge = `Error (${res.status})`;
				taskBadgeType = 'error';
				reportError(`Submit Task Failed (HTTP ${res.status})`, d.error || res.statusText || 'Server rejected request');
				isExecuting = false;
				return;
			}

			if (res.status === 202 && d.taskId) {
				fetchStatus();
				attachLiveJobStream(d.taskId, 'Queued in Redis Job Queue...');
				return;
			}

			if (d.success) {
				taskBadge = 'Completed';
				taskBadgeType = 'success';
				await fetchWorkspaces();

				if (d.mode === 'consensus') {
					consensusResult = d.consensus;
					dualCodex = null;
					dualDeepSeek = null;
					singleResult = null;
				} else if (d.mode === 'both') {
					dualCodex = d.codex;
					dualDeepSeek = d.deepseek;
					consensusResult = null;
					singleResult = null;
				} else {
					singleResult = d;
					dualCodex = null;
					dualDeepSeek = null;
					consensusResult = null;
				}

				if (activeWs && activeWs !== 'all' && activeWs !== 'auto-temp') {
					fetchWorkspaceDetails(activeWs);
				}
				fetchStatus();
				await fetchHistory(false);
			} else {
				taskBadge = 'Failed';
				taskBadgeType = 'error';
				reportError('Task Execution Failed', d.error || 'Unknown error returned by server');
			}
		} catch (err: any) {
			taskBadge = 'Error';
			taskBadgeType = 'error';
			reportError('Request Error', err?.message || String(err));
		} finally {
			if (!activeTaskId) isExecuting = false;
		}
	}

	async function runTerminalCommand(quickCmd: string) {
		if (!quickCmd.trim()) return;
		isRunningCmd = true;
		const targetWs = (activeWs === 'all' || activeWs === 'auto-temp' || !activeWs)
			? (workspaces.find(w => !w.startsWith('temp-')) || 'demo-project')
			: activeWs;
		terminalLogs = `$ ${quickCmd}\nRunning in ${targetWs}...\n`;

		try {
			const res = await fetch('/api/terminal', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ workspace: targetWs, command: quickCmd })
			});
			const d = await parseJsonSafe(res);
			terminalLogs = `$ ${quickCmd} (in ${targetWs})\n\n` + (d.output || d.error || '(no output)');
			if (!res.ok || d.error) {
				reportError(`Terminal Error (${res.status})`, d.error || d.output || 'Command failed');
			}
			if (activeWs && activeWs !== 'all' && activeWs !== 'auto-temp') {
				fetchWorkspaceDetails(activeWs);
			}
		} catch (err: any) {
			terminalLogs += `\nError: ${err.message}`;
			reportError('Terminal Request Error', err?.message || String(err));
		} finally {
			isRunningCmd = false;
		}
	}

	async function handleClone(cloneUrl: string, cloneFolder: string) {
		if (!cloneUrl.trim()) return;
		isCloning = true;

		try {
			const res = await fetch('/api/workspaces', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ repoUrl: cloneUrl, folderName: cloneFolder })
			});
			const d = await parseJsonSafe(res);
			if (res.ok && d.success) {
				showCloneModal = false;
				toast.success('Repository cloned', cloneFolder || cloneUrl);
				fetchWorkspaces();
			} else {
				reportError(`Clone Failed (${res.status})`, d.error || 'Could not clone repository');
			}
		} catch (err: any) {
			reportError('Clone Error', err?.message || String(err));
		} finally {
			isCloning = false;
		}
	}

	async function handleDeleteWorkspace(ws: string) {
		if (!confirm(`คุณต้องการลบ Workspace '${ws}' ใช่หรือไม่?`)) {
			return;
		}
		try {
			const res = await fetch(`/api/workspaces/${encodeURIComponent(ws)}`, {
				method: 'DELETE',
				headers: { 'Content-Type': 'application/json' }
			});
			const d = await parseJsonSafe(res);
			if (res.ok && d.success) {
				if (activeWs === ws) {
					activeWs = 'all';
					wsDetails = null;
				}
				toast.success('Workspace deleted', ws);
				await fetchWorkspaces();
			} else {
				reportError(`Delete Workspace Failed (${res.status})`, d.error || 'ลบ workspace ไม่สำเร็จ');
			}
		} catch (e: any) {
			reportError('Delete Workspace Error', e?.message || String(e));
		}
	}

	async function handleCleanTempWorkspaces() {
		if (!confirm('คุณต้องการลบ Temp Workspaces ทั้งหมดใช่หรือไม่?')) {
			return;
		}
		try {
			const res = await fetch('/api/workspaces?tempOnly=true', {
				method: 'DELETE',
				headers: { 'Content-Type': 'application/json' }
			});
			const d = await parseJsonSafe(res);
			if (res.ok && d.success) {
				if (activeWs.startsWith('temp-')) {
					activeWs = 'all';
					wsDetails = null;
				}
				toast.success('Temp workspaces cleaned');
				await fetchWorkspaces();
			} else {
				reportError(`Clean Temp Failed (${res.status})`, d.error || 'ลบ temp workspaces ไม่สำเร็จ');
			}
		} catch (e: any) {
			reportError('Clean Temp Error', e?.message || String(e));
		}
	}

	onMount(() => {
		if (data.workspaces && data.workspaces.length > 0) {
			workspaces = data.workspaces;
			// Keep activeWs = 'all' (Unselected / Auto-Temp) on page load & refresh!
		}
		if (data.history && data.history.length > 0) {
			history = data.history;
			if (data.history[0]?.tokens) {
				const tot = data.history[0].tokens.total_tokens || 0;
				const cached = data.history[0].tokens.cached_input_tokens || 0;
				tokenStats = {
					totalTokens: tot,
					netTokens: data.history[0].tokens.net_tokens ?? Math.max(0, tot - cached),
					inputTokens: data.history[0].tokens.input_tokens || 0,
					cachedTokens: cached,
					outputTokens: data.history[0].tokens.output_tokens || 0,
					sessionCount: data.history.length,
					latest: data.history[0].tokens
				};
			}
		}

		fetchStatus();
		fetchWorkspaces();
		fetchModels();

		const fetchPcApprovals = async () => {
			try {
				const res = await fetch('/api/pc-agent/approvals');
				if (res.ok) {
					const d = await res.json();
					pendingPcApprovals = Array.isArray(d.approvals) ? d.approvals : [];
				}
			} catch {}
		};
		const fetchQuotaSummary = async () => {
			try {
				const res = await fetch('/api/quota');
				if (res.ok) {
					const d = await res.json();
					codexRemainingPct = d?.codex?.primary?.remainingPercent ?? d?.providers?.openai?.remainingPercent ?? null;
				}
			} catch {}
		};
		fetchPcApprovals();
		fetchQuotaSummary();

		const quotaInterval = setInterval(fetchQuotaSummary, 20000);

		const statusInterval = setInterval(() => {
			fetchStatus();
			fetchPcApprovals();
		}, 2500);

		const historyInterval = setInterval(async () => {
			try {
				const params = new URLSearchParams({ summary: 'true', limit: '80' });
				if (serverSearchQuery.trim()) params.set('q', serverSearchQuery.trim());
				const res = await fetch(`/api/history?${params.toString()}`);
				if (res.ok) {
					const d = await res.json();
					history = d.history || [];
				}
			} catch (e) {}
		}, 3500);

		return () => {
			clearInterval(statusInterval);
			clearInterval(historyInterval);
			clearInterval(quotaInterval);
			if (currentEventSource) currentEventSource.close();
		};
	});
</script>

<div class="min-h-screen bg-[#F7F8FA] bg-[radial-gradient(ellipse_at_top,_rgba(79,70,229,0.045),_transparent_55%)] text-slate-900 antialiased font-sans flex flex-col selection:bg-indigo-500/15 selection:text-indigo-900">
	<!-- Top Navbar -->
	<Header 
		activeWs={activeWs === 'all' || activeWs === 'auto-temp' ? 'global' : activeWs} 
		{status} 
		{tokenStats} 
		onOpenSettings={() => (showSettingsModal = true)}
		onOpenQueue={() => (showQueueModal = true)}
		onOpenAnalytics={() => (showAnalyticsModal = true)}
		onOpenMetrics={() => (showMetricsModal = true)}
		onOpenSchedules={() => (showSchedulesModal = true)}
		onOpenRemotePc={() => (showRemotePcModal = true)}
		onOpenQuota={() => (showQuotaModal = true)}
		pendingPcApprovals={pendingPcApprovals.length}
		{codexRemainingPct}
	/>

	<!-- Main Workspace Grid -->
	<div class="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6 flex flex-col lg:flex-row gap-6">
		<!-- Left Sidebar (locked 272px for wider workspace) -->
		<aside class="w-full lg:w-[272px] flex flex-col gap-4 shrink-0">
			<WorkspaceSidebar 
				{workspaces} 
				{activeWs} 
				{wsDetails} 
				onSelectWorkspace={selectWorkspace} 
				onOpenClone={() => (showCloneModal = true)} 
				onDeleteWorkspace={handleDeleteWorkspace}
				onCleanTempWorkspaces={handleCleanTempWorkspaces}
			/>

			<HistorySidebar 
				{history} 
				activeJobs={status?.activeJobs || []}
				{selectedTaskId} 
				isLoading={isLoadingHistory} 
				{activeWs}
				onSelectTask={selectHistoryTask} 
				onRefresh={() => { fetchHistory(false); fetchStatus(); }} 
				onClearWorkspaceFilter={() => selectWorkspace('all')}
				onNewTask={clearSelectedTask}
				onOpenQueue={() => (showQueueModal = true)}
				onWatchJob={handleWatchJob}
				onServerSearch={handleServerSearch}
				onDeleteTask={handleDeleteHistoryTask}
			/>
		</aside>

		<!-- Main Content Area -->
		<main class="flex-1 flex flex-col gap-5 min-w-0">
			{#if followUpParent}
				<FollowUpBanner
					parentTaskId={followUpParent.id}
					parentPrompt={followUpParent.prompt}
					onClear={() => (followUpParent = null)}
				/>
			{/if}
			<TaskInput 
				bind:prompt 
				bind:branch 
				bind:provider 
				bind:attachments
				{activeWs}
				{workspaces}
				{models}
				{selectedTaskId} 
				{isExecuting} 
				{showQuickCommand}
				onToggleQuickCommand={() => (showQuickCommand = !showQuickCommand)}
				onExecute={() => executeTask()}
				onClearSelected={clearSelectedTask}
				onSelectWorkspace={selectWorkspace}
			/>

			{#if showQuickCommand}
				<QuickCommand
					activeWs={activeWs === 'all' || activeWs === 'auto-temp' ? (workspaces.find(w => !w.startsWith('temp-')) || 'demo-project') : activeWs}
					onRunCommand={runTerminalCommand}
					isRunning={isRunningCmd}
				/>
			{/if}

			{#if pendingPcApprovals.length > 0}
				<div class="rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 space-y-2.5 animate-float-in shadow-xs">
					<div class="text-xs font-semibold text-amber-900">
						Approval Gate: มีคำสั่งเสี่ยงปานกลางรออนุมัติก่อนรันบน Windows PC ({pendingPcApprovals.length})
					</div>
					{#each pendingPcApprovals as ap (ap.approvalId)}
						<div class="p-2.5 rounded-xl bg-white border border-amber-200 flex items-center justify-between gap-3 flex-wrap">
							<div class="min-w-0 flex-1">
								<div class="text-[11px] text-amber-800">{ap.reason} · <span class="font-mono">{ap.hostname}</span> ({ap.requestedBy})</div>
								<code class="block mt-1 text-xs font-mono text-slate-900 break-all">{ap.command}</code>
							</div>
							<div class="flex items-center gap-1.5 shrink-0">
								<button
									type="button"
									onclick={async () => {
										const r = await fetch('/api/pc-agent/approvals', {
											method: 'POST',
											headers: { 'Content-Type': 'application/json' },
											body: JSON.stringify({ approvalId: ap.approvalId, decision: 'approve' })
										});
										if (r.ok) {
											toast.success('อนุมัติคำสั่ง PC แล้ว', ap.command.slice(0, 80));
											pendingPcApprovals = pendingPcApprovals.filter((x) => x.approvalId !== ap.approvalId);
										}
									}}
									class="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium cursor-pointer"
								>
									Approve
								</button>
								<button
									type="button"
									onclick={async () => {
										const r = await fetch('/api/pc-agent/approvals', {
											method: 'POST',
											headers: { 'Content-Type': 'application/json' },
											body: JSON.stringify({ approvalId: ap.approvalId, decision: 'reject' })
										});
										if (r.ok) {
											toast.info('ปฏิเสธคำสั่ง PC แล้ว', ap.command.slice(0, 80));
											pendingPcApprovals = pendingPcApprovals.filter((x) => x.approvalId !== ap.approvalId);
										}
									}}
									class="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-medium cursor-pointer"
								>
									Reject
								</button>
							</div>
						</div>
					{/each}
				</div>
			{/if}

			{#if lastError}
				<div class="rounded-2xl border border-rose-300 bg-rose-50 px-4 py-3 flex items-start justify-between gap-3 animate-float-in">
					<div class="min-w-0 flex-1">
						<div class="text-xs font-semibold text-rose-900">{lastError.title}</div>
						<pre class="mt-1 text-xs font-mono text-rose-800 whitespace-pre-wrap break-words max-h-36 overflow-y-auto select-text">{lastError.detail}</pre>
					</div>
					<button
						type="button"
						onclick={() => (lastError = null)}
						class="text-xs px-2 py-1 rounded-lg bg-white border border-rose-200 text-rose-700 hover:bg-rose-100 cursor-pointer shrink-0"
					>
						ปิด
					</button>
				</div>
			{/if}

			<ResultsViewer 
				{singleResult} 
				{dualCodex} 
				{dualDeepSeek} 
				{consensusResult}
				{wsDetails} 
				{terminalLogs} 
				{taskBadge} 
				{taskBadgeType}
				recentHistory={history}
				{sessionThread}
				{activeWs}
				{isExecuting}
				liveTaskId={activeTaskId}
				livePrompt={prompt}
				liveProvider={provider}
				{thinkingStream}
				{contentStream}
				liveStartedAt={activeStartedAt}
				{isCancelling}
				onCancelLive={() => activeTaskId && handleCancelQueueJob(activeTaskId)}
				canFollowUp={Boolean(selectedTaskId)}
				onApplyStarter={handleApplyStarter}
				onSelectHistoryTask={selectHistoryTask}
				onFollowUp={handleFollowUp}
				onStartFollowUpThread={handleStartFollowUp}
				onRetry={handleRetryCurrentTask}
				onGitUpdated={() => activeWs && activeWs !== 'all' && activeWs !== 'auto-temp' && fetchWorkspaceDetails(activeWs)}
			/>
		</main>
	</div>

	<!-- Clone Repository Modal -->
	<CloneModal 
		open={showCloneModal} 
		onClose={() => (showCloneModal = false)} 
		onClone={handleClone} 
		{isCloning} 
	/>

	<!-- AI Models & API Settings Modal -->
	<SettingsModal 
		isOpen={showSettingsModal} 
		{models} 
		onClose={() => (showSettingsModal = false)} 
		onModelsUpdated={fetchModels} 
	/>

	<!-- Live Queue Inspector Modal -->
	<QueueModal
		isOpen={showQueueModal}
		activeJobs={status?.activeJobs || []}
		redisStatus={status?.redisStatus}
		onClose={() => (showQueueModal = false)}
		onRefresh={fetchStatus}
		onWatchJob={handleWatchJob}
		onCancelJob={handleCancelQueueJob}
	/>

	<!-- Usage & Latency Analytics Modal -->
	<AnalyticsModal
		show={showAnalyticsModal}
		onClose={() => (showAnalyticsModal = false)}
	/>

	<!-- Analytics & Workspace Git Ops Modal -->
	<MetricsModal
		isOpen={showMetricsModal}
		selectedWorkspace={activeWs === 'all' || activeWs === 'auto-temp' ? '' : activeWs}
		onClose={() => (showMetricsModal = false)}
	/>

	<!-- Scheduled Cron Agent Jobs Modal -->
	{#if showSchedulesModal}
		<SchedulesModal
			{workspaces}
			onClose={() => (showSchedulesModal = false)}
			onToast={(type, title, detail) => {
				if (type === 'error') reportError(title, detail || '');
				else if (type === 'success') toast.success(title, detail);
				else toast.info(title, detail);
			}}
		/>
	{/if}

	<!-- Remote Windows PC Control Modal -->
	{#if showRemotePcModal}
		<RemotePcModal
			onClose={() => (showRemotePcModal = false)}
			onToast={(type, title, detail) => {
				if (type === 'error') reportError(title, detail || '');
				else if (type === 'success') toast.success(title, detail);
				else toast.info(title, detail);
			}}
		/>
	{/if}

	<!-- Cloud AI Quota Modal (OpenAI / Claude / Gemini) -->
	{#if showQuotaModal}
		<QuotaModal
			onClose={() => (showQuotaModal = false)}
			onUpdated={(s) => {
				codexRemainingPct = s?.codex?.primary?.remainingPercent ?? s?.providers?.openai?.remainingPercent ?? null;
			}}
		/>
	{/if}

	<!-- Tactile Toast Notification Stack -->
	<ToastStack />
</div>
