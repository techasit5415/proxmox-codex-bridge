<script lang="ts">
	import {
		X,
		Laptop,
		Terminal,
		Play,
		RefreshCw,
		ShieldCheck,
		ShieldAlert,
		Copy,
		Check,
		AlertTriangle,
		Camera,
		CheckCircle2,
		XCircle
	} from 'lucide-svelte';
	import ImageLightbox from './ImageLightbox.svelte';

	interface PcAgentInfo {
		agentId: string;
		hostname: string;
		platform: string;
		arch: string;
		username: string;
		cwd: string;
		cpus?: number;
		totalMemGb?: number;
		lastSeenAt: number;
		online: boolean;
	}

	interface PcCommandResult {
		cmdId: string;
		agentId: string;
		hostname: string;
		command: string;
		ok: boolean;
		exitCode: number | null;
		stdout: string;
		stderr: string;
		durationMs: number;
		finishedAt: number;
		blockedReason?: string;
		screenshotUrl?: string;
	}

	interface PcPendingApproval {
		approvalId: string;
		agentId: string;
		hostname: string;
		command: string;
		reason: string;
		requestedBy: string;
		createdAt: number;
		expiresAt: number;
	}

	interface Props {
		onClose?: () => void;
		embedded?: boolean;
		onToast?: (type: 'success' | 'error' | 'info', title: string, detail?: string) => void;
	}

	let { onClose, embedded = false, onToast }: Props = $props();

	let agents = $state<PcAgentInfo[]>([]);
	let history = $state<PcCommandResult[]>([]);
	let approvals = $state<PcPendingApproval[]>([]);
	let approvalGateEnabled = $state<boolean>(true);
	let selectedAgentId = $state<string>('');
	let command = $state<string>('');
	let cwd = $state<string>('');
	let isLoading = $state<boolean>(false);
	let isRunning = $state<boolean>(false);
	let isCapturing = $state<boolean>(false);
	let latestScreenshotUrl = $state<string | null>(null);
	let lightboxUrl = $state<string | null>(null);
	let tokenConfigured = $state<boolean>(false);
	let tokenHint = $state<string>('');
	let copiedSetup = $state<boolean>(false);

	const quickActions = [
		{ label: 'GPU (nvidia-smi)', cmd: 'nvidia-smi' },
		{
			label: 'Top CPU',
			cmd: 'Get-Process | Sort-Object CPU -Descending | Select-Object -First 10 Name, Id, CPU, WorkingSet | Format-Table -AutoSize'
		},
		{
			label: 'Disk Space',
			cmd: 'Get-PSDrive -PSProvider FileSystem | Format-Table Name, @{N="Used(GB)";E={[math]::Round($_.Used/1GB,1)}}, @{N="Free(GB)";E={[math]::Round($_.Free/1GB,1)}} -AutoSize'
		},
		{ label: 'Network IP', cmd: 'ipconfig' },
		{ label: 'Node / Git Ver', cmd: 'node -v; git --version' }
	];

	let onlineAgents = $derived(agents.filter((a) => a.online));
	let setupSnippet = $derived(
		`node pc-agent/agent.mjs --url '${typeof window !== 'undefined' ? window.location.origin : 'http://192.168.1.254:3001'}' --token '<PC_AGENT_TOKEN>'`
	);

	async function refreshAgents() {
		isLoading = true;
		try {
			const res = await fetch('/api/pc-agent/agents');
			const data = await res.json();
			if (res.ok) {
				agents = Array.isArray(data.agents) ? data.agents : [];
				history = Array.isArray(data.history) ? data.history : [];
				approvals = Array.isArray(data.approvals) ? data.approvals : [];
				approvalGateEnabled = data.approvalGateEnabled !== false;
				tokenConfigured = Boolean(data.tokenConfigured);
				tokenHint = data.tokenHint || '';
				if (!selectedAgentId && onlineAgents.length > 0) {
					selectedAgentId = onlineAgents[0].agentId;
				}
			}
		} catch {} finally {
			isLoading = false;
		}
	}

	async function toggleApprovalGate() {
		try {
			const res = await fetch('/api/pc-agent/approvals', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ enabled: !approvalGateEnabled })
			});
			const data = await res.json();
			if (res.ok) {
				approvalGateEnabled = Boolean(data.approvalGateEnabled);
				onToast?.(
					'info',
					`Approval Gate: ${approvalGateEnabled ? 'เปิดใช้งาน (ปลอดภัย)' : 'ปิด (Auto-exec)'}`,
					approvalGateEnabled
						? 'คำสั่งลบไฟล์/ปิดโปรเซสจะถามยืนยันก่อนรัน'
						: 'คำสั่งระดับกลางจะรันอัตโนมัติ (Blocklist คำสั่งทำลายระบบยังทำงานอยู่)'
				);
			}
		} catch (e: any) {
			onToast?.('error', 'สลับ Approval Gate ไม่สำเร็จ', e?.message);
		}
	}

	async function decideApproval(approvalId: string, decision: 'approve' | 'reject') {
		try {
			const res = await fetch('/api/pc-agent/approvals', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ approvalId, decision })
			});
			const data = await res.json();
			if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
			onToast?.(
				decision === 'approve' ? 'success' : 'info',
				decision === 'approve' ? 'อนุมัติคำสั่งแล้ว' : 'ปฏิเสธคำสั่งแล้ว'
			);
			await refreshAgents();
		} catch (e: any) {
			onToast?.('error', 'ดำเนินการไม่สำเร็จ', e?.message);
		}
	}

	async function captureScreen() {
		if (isCapturing || onlineAgents.length === 0) return;
		isCapturing = true;
		try {
			const res = await fetch('/api/pc-agent/screenshot', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ agentId: selectedAgentId || undefined })
			});
			const data = await res.json();
			if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
			latestScreenshotUrl = data.screenshot?.url || null;
			onToast?.(
				'success',
				'จับภาพหน้าจอ PC สำเร็จ',
				`${data.screenshot?.hostname} (${Math.round((data.screenshot?.sizeBytes || 0) / 1024)} KB)`
			);
			await refreshAgents();
		} catch (e: any) {
			onToast?.('error', 'จับภาพหน้าจอไม่สำเร็จ', e?.message);
		} finally {
			isCapturing = false;
		}
	}

	async function runCommand(cmdOverride?: string) {
		const cmdToRun = (cmdOverride ?? command).trim();
		if (!cmdToRun || isRunning) return;
		isRunning = true;
		try {
			const res = await fetch('/api/pc-agent/exec', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					agentId: selectedAgentId || undefined,
					command: cmdToRun,
					cwd: cwd.trim() || undefined,
					requestedBy: 'Dashboard Terminal'
				})
			});
			const data = await res.json();
			if (!res.ok) {
				const msg = data?.result?.stderr || data?.error || `HTTP ${res.status}`;
				onToast?.('error', 'PC Command Blocked / Rejected', msg);
			} else {
				if (!cmdOverride) command = '';
				onToast?.(
					data.result?.ok ? 'success' : 'error',
					data.result?.ok ? 'รันคำสั่งบน Windows PC สำเร็จ' : `Exit Code ${data.result?.exitCode}`,
					`${cmdToRun.slice(0, 80)} (${data.result?.durationMs ?? 0}ms)`
				);
			}
			await refreshAgents();
		} catch (e: any) {
			onToast?.('error', 'ส่งคำสั่งไป Windows PC ไม่สำเร็จ', e?.message);
		} finally {
			isRunning = false;
		}
	}

	function copySetup() {
		if (!navigator.clipboard) return;
		navigator.clipboard.writeText(setupSnippet).then(() => {
			copiedSetup = true;
			setTimeout(() => (copiedSetup = false), 1800);
		}).catch(() => {});
	}

	$effect(() => {
		refreshAgents();
		const timer = setInterval(refreshAgents, 3000);
		return () => clearInterval(timer);
	});
</script>

<!-- svelte-ignore a11y_click_events_have_key_events -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
	class={embedded
		? 'w-full'
		: 'fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4 animate-fade-in'}
	onclick={(e) => {
		if (!embedded && e.target === e.currentTarget) onClose?.();
	}}
>
	<div
		class={embedded
			? 'w-full bg-white rounded-2xl border border-slate-200/90 shadow-xs flex flex-col overflow-hidden'
			: 'w-full max-w-4xl max-h-[90vh] bg-white rounded-2xl border border-slate-200 shadow-2xl flex flex-col overflow-hidden'}
	>
		<!-- Header -->
		<div class="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3 flex-wrap">
			<div class="flex items-center gap-2.5">
				<div class="size-8 rounded-xl bg-slate-900 text-white flex items-center justify-center">
					<Laptop class="size-4" />
				</div>
				<div>
					<h2 class="text-sm font-semibold text-slate-900">Remote Windows PC Control (Outbound Agent)</h2>
					<p class="text-[11px] text-slate-500 flex items-center gap-1.5">
						<ShieldCheck class="size-3 text-emerald-600" />
						<span>Token Auth + Blocklist + Approval Gate + Screen Capture</span>
					</p>
				</div>
			</div>
			<div class="flex items-center gap-2">
				<button
					type="button"
					onclick={toggleApprovalGate}
					class="px-2.5 py-1.5 rounded-lg border text-[11px] font-medium flex items-center gap-1.5 cursor-pointer transition-colors {approvalGateEnabled ? 'bg-amber-50 border-amber-200 text-amber-800 hover:bg-amber-100/70' : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'}"
					title="เปิด/ปิดการถามยืนยันก่อนรันคำสั่งเสี่ยงปานกลาง (ลบไฟล์, ปิดโปรเซส, แก้ service)"
				>
					<ShieldAlert class="size-3.5" />
					<span>Approval Gate: {approvalGateEnabled ? 'ON' : 'OFF'}</span>
				</button>
				<button
					type="button"
					onclick={captureScreen}
					disabled={isCapturing || onlineAgents.length === 0}
					class="px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-200 disabled:text-slate-400 text-white text-[11px] font-medium flex items-center gap-1.5 cursor-pointer"
					title="จับภาพหน้าจอ Windows PC สดๆ"
				>
					<Camera class="size-3.5 {isCapturing ? 'animate-pulse' : ''}" />
					<span>{isCapturing ? 'กำลังจับภาพ...' : 'Screenshot'}</span>
				</button>
				<button
					type="button"
					onclick={refreshAgents}
					class="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
					title="รีเฟรชสถานะเครื่อง"
				>
					<RefreshCw class="size-4 {isLoading ? 'animate-spin' : ''}" />
				</button>
				{#if !embedded && onClose}
					<button
						type="button"
						onclick={onClose}
						class="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
					>
						<X class="size-4" />
					</button>
				{/if}
			</div>
		</div>

		<div class="p-5 overflow-y-auto space-y-5">
			<!-- Pending Approvals Banner -->
			{#if approvals.length > 0}
				<div class="rounded-xl border border-amber-300 bg-amber-50 p-4 space-y-3 animate-float-in">
					<div class="flex items-center gap-2 text-xs font-semibold text-amber-900">
						<ShieldAlert class="size-4 text-amber-600 shrink-0" />
						<span>คำสั่งที่รออนุมัติก่อนรันบน Windows PC ({approvals.length})</span>
					</div>
					<div class="space-y-2">
						{#each approvals as ap (ap.approvalId)}
							<div class="p-3 rounded-xl bg-white border border-amber-200 flex items-center justify-between gap-3 flex-wrap">
								<div class="min-w-0 flex-1 space-y-1">
									<div class="text-[11px] text-amber-800 font-medium">
										{ap.reason} · <span class="font-mono text-slate-500">{ap.hostname}</span> ({ap.requestedBy})
									</div>
									<code class="block text-xs font-mono text-slate-900 bg-slate-50 px-2.5 py-1.5 rounded-lg border border-slate-200 break-all">
										{ap.command}
									</code>
								</div>
								<div class="flex items-center gap-1.5 shrink-0">
									<button
										type="button"
										onclick={() => decideApproval(ap.approvalId, 'approve')}
										class="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium flex items-center gap-1 cursor-pointer"
									>
										<CheckCircle2 class="size-3.5" />
										<span>Approve</span>
									</button>
									<button
										type="button"
										onclick={() => decideApproval(ap.approvalId, 'reject')}
										class="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-medium flex items-center gap-1 cursor-pointer"
									>
										<XCircle class="size-3.5" />
										<span>Reject</span>
									</button>
								</div>
							</div>
						{/each}
					</div>
				</div>
			{/if}

			<!-- Latest Screenshot Preview -->
			{#if latestScreenshotUrl}
				<div class="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2">
					<div class="flex items-center justify-between text-xs">
						<span class="font-semibold text-slate-700 flex items-center gap-1.5">
							<Camera class="size-3.5 text-indigo-600" />
							<span>ภาพหน้าจอ PC ล่าสุด</span>
						</span>
						<button
							type="button"
							onclick={() => (latestScreenshotUrl = null)}
							class="text-[11px] text-slate-400 hover:text-slate-700 cursor-pointer"
						>
							ซ่อน
						</button>
					</div>
					<button
						type="button"
						onclick={() => (lightboxUrl = latestScreenshotUrl)}
						class="block w-full bg-white rounded-lg border border-slate-200 p-1.5 cursor-zoom-in"
					>
						<img
							src={latestScreenshotUrl}
							alt="PC Screenshot"
							class="max-h-72 w-auto mx-auto rounded-md object-contain"
						/>
					</button>
				</div>
			{/if}

			<!-- Connected Agents -->
			<div class="space-y-2">
				<div class="text-xs font-semibold text-slate-700">
					เครื่องที่เชื่อมต่อ ({onlineAgents.length} Online / {agents.length} ทั้งหมด)
				</div>
				{#if agents.length === 0}
					<div class="p-4 rounded-xl border border-amber-200 bg-amber-50/70 space-y-2.5 text-xs">
						<div class="flex items-center gap-2 font-semibold text-amber-900">
							<AlertTriangle class="size-4 text-amber-600 shrink-0" />
							<span>ยังไม่มี Windows PC Agent เชื่อมต่ออยู่</span>
						</div>
						<p class="text-amber-800 leading-relaxed">
							ตั้ง <code class="font-mono bg-white px-1.5 py-0.5 rounded border border-amber-200">PC_AGENT_TOKEN</code> ใน <code class="font-mono">.env</code> บน Proxmox
							{#if tokenHint}
								(Token ปัจจุบัน: <code class="font-mono">{tokenHint}</code> {tokenConfigured ? 'จาก .env' : 'auto-generated'})
							{/if}
							แล้วรันคำสั่งนี้บนเครื่อง Windows ของคุณ:
						</p>
						<div class="flex items-center gap-2 bg-white border border-amber-200 rounded-lg px-3 py-2 font-mono text-[11px] text-slate-800">
							<span class="truncate flex-1">{setupSnippet}</span>
							<button
								type="button"
								onclick={copySetup}
								class="px-2 py-1 rounded-md bg-slate-900 text-white text-[11px] font-sans flex items-center gap-1 cursor-pointer shrink-0"
							>
								{#if copiedSetup}
									<Check class="size-3" />
									<span>Copied</span>
								{:else}
									<Copy class="size-3" />
									<span>Copy</span>
								{/if}
							</button>
						</div>
					</div>
				{:else}
					<div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
						{#each agents as ag (ag.agentId)}
							<button
								type="button"
								onclick={() => (selectedAgentId = ag.agentId)}
								class="p-3 rounded-xl border text-left transition-all cursor-pointer {selectedAgentId === ag.agentId ? 'border-indigo-400 bg-indigo-50/50 ring-2 ring-indigo-500/15' : 'border-slate-200 bg-white hover:bg-slate-50'}"
							>
								<div class="flex items-center justify-between gap-2">
									<div class="flex items-center gap-2 min-w-0">
										<span class="size-2.5 rounded-full {ag.online ? 'bg-emerald-500' : 'bg-slate-300'} shrink-0"></span>
										<span class="text-xs font-semibold text-slate-900 truncate">{ag.hostname}</span>
									</div>
									<span class="text-[10px] font-mono px-1.5 py-0.5 rounded {ag.online ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}">
										{ag.online ? 'ONLINE' : 'OFFLINE'}
									</span>
								</div>
								<div class="mt-1 text-[11px] font-mono text-slate-500 truncate">
									{ag.username} · {ag.platform}/{ag.arch}{ag.totalMemGb ? ` · ${ag.totalMemGb}GB RAM` : ''}
								</div>
							</button>
						{/each}
					</div>
				{/if}
			</div>

			<!-- Command Runner -->
			<div class="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
				<div class="flex items-center justify-between gap-2 flex-wrap">
					<span class="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
						<Terminal class="size-3.5 text-indigo-600" />
						<span>รันคำสั่ง PowerShell บน Windows PC</span>
					</span>
					<div class="flex items-center gap-1.5 flex-wrap">
						{#each quickActions as qa}
							<button
								type="button"
								onclick={() => runCommand(qa.cmd)}
								disabled={isRunning || onlineAgents.length === 0}
								class="px-2 py-1 rounded-lg bg-white hover:bg-indigo-50 border border-slate-200 hover:border-indigo-200 text-[11px] text-slate-700 hover:text-indigo-700 disabled:opacity-40 cursor-pointer"
							>
								{qa.label}
							</button>
						{/each}
					</div>
				</div>

				<div class="flex flex-col sm:flex-row gap-2">
					<input
						type="text"
						bind:value={command}
						onkeydown={(e) => {
							if (e.key === 'Enter') runCommand();
						}}
						placeholder="เช่น Get-Process | Select -First 5 หรือ nvidia-smi หรือ dir C:\Users"
						class="flex-1 px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-mono text-slate-900 focus:outline-none focus:border-indigo-400"
					/>
					<input
						type="text"
						bind:value={cwd}
						placeholder="CWD (optional)"
						class="sm:w-44 px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-mono text-slate-700 focus:outline-none focus:border-indigo-400"
					/>
					<button
						type="button"
						onclick={() => runCommand()}
						disabled={isRunning || !command.trim() || onlineAgents.length === 0}
						class="tactile-btn px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
					>
						{#if isRunning}
							<RefreshCw class="size-3.5 animate-spin" />
							<span>กำลังรัน...</span>
						{:else}
							<Play class="size-3.5 fill-current" />
							<span>Run</span>
						{/if}
					</button>
				</div>
			</div>

			<!-- Execution Output History -->
			<div class="space-y-2.5">
				<div class="text-xs font-semibold text-slate-700">ผลลัพธ์ล่าสุด ({history.length})</div>
				{#if history.length === 0}
					<div class="p-5 text-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-xl">
						ยังไม่มีประวัติคำสั่งที่รันบน Windows PC
					</div>
				{:else}
					<div class="space-y-2.5">
						{#each history as item (item.cmdId)}
							<div class="rounded-xl border {item.ok ? 'border-slate-200 bg-white' : 'border-rose-200 bg-rose-50/30'} overflow-hidden">
								<div class="px-3.5 py-2 bg-slate-50 border-b border-slate-100 flex items-center justify-between gap-2 text-[11px] font-mono">
									<div class="flex items-center gap-2 min-w-0">
										<span class="px-1.5 py-0.5 rounded font-semibold {item.ok ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'}">
											{item.blockedReason ? 'BLOCKED' : `exit ${item.exitCode}`}
										</span>
										<span class="text-slate-500">{item.hostname}</span>
										<span class="text-slate-900 font-medium truncate">$ {item.command}</span>
									</div>
									<span class="text-slate-400 shrink-0">{item.durationMs}ms</span>
								</div>
								{#if item.screenshotUrl}
									<div class="p-3 bg-slate-50/50">
										<button
											type="button"
											onclick={() => (lightboxUrl = item.screenshotUrl || null)}
											class="cursor-zoom-in"
										>
											<img
												src={item.screenshotUrl}
												alt="PC Screenshot"
												class="max-h-48 rounded-lg border border-slate-200 bg-white object-contain"
											/>
										</button>
									</div>
								{/if}
								{#if item.stdout}
									<pre class="p-3 text-xs font-mono text-slate-800 whitespace-pre-wrap overflow-x-auto max-h-60">{item.stdout}</pre>
								{/if}
								{#if item.stderr}
									<pre class="p-3 text-xs font-mono text-rose-700 bg-rose-50/60 border-t border-rose-100 whitespace-pre-wrap overflow-x-auto max-h-40">{item.stderr}</pre>
								{/if}
							</div>
						{/each}
					</div>
				{/if}
			</div>
		</div>
	</div>
</div>

{#if lightboxUrl}
	<ImageLightbox images={[lightboxUrl]} onClose={() => (lightboxUrl = null)} />
{/if}
