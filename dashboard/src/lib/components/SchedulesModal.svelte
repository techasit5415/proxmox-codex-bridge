<script lang="ts">
	import { X, Clock, Plus, Play, Trash2, Power, RefreshCw, Bell } from 'lucide-svelte';

	interface ScheduledJob {
		id: string;
		name: string;
		prompt: string;
		provider: string;
		workspace: string;
		cronExpr: string;
		enabled: boolean;
		createdAt: number;
		lastRunAt?: number;
		lastTaskId?: string;
		lastError?: string;
	}

	interface Props {
		workspaces: string[];
		onClose?: () => void;
		embedded?: boolean;
		onToast?: (type: 'success' | 'error' | 'info', title: string, detail?: string) => void;
	}

	let { workspaces = [], onClose, embedded = false, onToast }: Props = $props();

	let jobs = $state<ScheduledJob[]>([]);
	let isLoading = $state<boolean>(false);
	let errorMsg = $state<string>('');

	let name = $state<string>('');
	let cronExpr = $state<string>('0 9 * * *');
	let provider = $state<string>('codex');
	let workspace = $state<string>('auto-temp');
	let prompt = $state<string>('');
	let isSubmitting = $state<boolean>(false);

	const cronPresets = [
		{ label: 'ทุก 15 นาที', expr: '*/15 * * * *' },
		{ label: 'ทุกชั่วโมง', expr: '0 * * * *' },
		{ label: 'ทุกเช้า 09:00', expr: '0 9 * * *' },
		{ label: 'ทุกวัน 20:00', expr: '0 20 * * *' },
		{ label: 'ทุกจันทร์ 09:00', expr: '0 9 * * 1' }
	];

	let projectWorkspaces = $derived(workspaces.filter((w) => !w.startsWith('temp-')));

	async function loadJobs() {
		isLoading = true;
		errorMsg = '';
		try {
			const res = await fetch('/api/schedules');
			const data = await res.json();
			if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
			jobs = Array.isArray(data.jobs) ? data.jobs : [];
		} catch (e: any) {
			errorMsg = e?.message || 'โหลดรายการตั้งเวลาไม่สำเร็จ';
		} finally {
			isLoading = false;
		}
	}

	async function createJob() {
		if (!name.trim() || !prompt.trim() || !cronExpr.trim()) return;
		isSubmitting = true;
		errorMsg = '';
		try {
			const res = await fetch('/api/schedules', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ name, prompt, provider, workspace, cronExpr })
			});
			const data = await res.json();
			if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
			name = '';
			prompt = '';
			onToast?.('success', 'สร้าง Cron Job สำเร็จ', `${data.job.name} (${data.job.cronExpr})`);
			await loadJobs();
		} catch (e: any) {
			errorMsg = e?.message || 'สร้าง Cron Job ไม่สำเร็จ';
			onToast?.('error', 'สร้าง Cron Job ไม่สำเร็จ', errorMsg);
		} finally {
			isSubmitting = false;
		}
	}

	async function toggleJob(job: ScheduledJob) {
		try {
			const res = await fetch(`/api/schedules/${encodeURIComponent(job.id)}`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ enabled: !job.enabled })
			});
			const data = await res.json();
			if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
			await loadJobs();
		} catch (e: any) {
			onToast?.('error', 'อัปเดตสถานะไม่สำเร็จ', e?.message);
		}
	}

	async function runNow(job: ScheduledJob) {
		try {
			const res = await fetch(`/api/schedules/${encodeURIComponent(job.id)}`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: '{}'
			});
			const data = await res.json();
			if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
			onToast?.('success', `สั่งรัน "${job.name}" แล้ว`, `Task ID: ${data.taskId} (ส่งเข้า Discord อัตโนมัติเมื่อเสร็จ)`);
			await loadJobs();
		} catch (e: any) {
			onToast?.('error', `รัน "${job.name}" ไม่สำเร็จ`, e?.message);
		}
	}

	async function deleteJob(job: ScheduledJob) {
		try {
			const res = await fetch(`/api/schedules/${encodeURIComponent(job.id)}`, {
				method: 'DELETE'
			});
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			onToast?.('info', `ลบ Cron Job "${job.name}" แล้ว`);
			await loadJobs();
		} catch (e: any) {
			onToast?.('error', 'ลบไม่สำเร็จ', e?.message);
		}
	}

	$effect(() => {
		loadJobs();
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
			: 'w-full max-w-3xl max-h-[88vh] bg-white rounded-2xl border border-slate-200 shadow-2xl flex flex-col overflow-hidden'}
	>
		<!-- Header -->
		<div class="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
			<div class="flex items-center gap-2.5">
				<div class="size-8 rounded-xl bg-indigo-50 border border-indigo-200/80 text-indigo-600 flex items-center justify-center">
					<Clock class="size-4" />
				</div>
				<div>
					<h2 class="text-sm font-semibold text-slate-900">Scheduled Agent Jobs (Cron → Discord)</h2>
					<p class="text-[11px] text-slate-500">ตั้งเวลาให้ AI รันงานอัตโนมัติและส่งผลสรุปเข้า Discord Webhook</p>
				</div>
			</div>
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

		<div class="p-5 overflow-y-auto space-y-5">
			{#if errorMsg}
				<div class="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs">{errorMsg}</div>
			{/if}

			<!-- Create Form -->
			<div class="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
				<div class="flex items-center justify-between">
					<span class="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
						<Plus class="size-3.5 text-indigo-600" />
						<span>สร้างงานตั้งเวลาใหม่</span>
					</span>
					<span class="text-[11px] text-slate-500 flex items-center gap-1">
						<Bell class="size-3 text-emerald-600" />
						<span>แจ้งเตือน Discord อัตโนมัติเมื่อเสร็จ</span>
					</span>
				</div>

				<div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
					<input
						type="text"
						bind:value={name}
						placeholder="ชื่องาน เช่น สรุปข่าว AI ตอนเช้า"
						class="px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:border-indigo-400"
					/>
					<input
						type="text"
						bind:value={cronExpr}
						placeholder="Cron 5 ช่อง เช่น 0 9 * * *"
						class="px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-mono text-slate-900 focus:outline-none focus:border-indigo-400"
					/>
				</div>

				<div class="flex items-center gap-1.5 flex-wrap">
					{#each cronPresets as preset}
						<button
							type="button"
							onclick={() => (cronExpr = preset.expr)}
							class="px-2 py-1 rounded-lg text-[11px] border transition-colors cursor-pointer {cronExpr === preset.expr ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'}"
						>
							{preset.label} <span class="font-mono opacity-70">({preset.expr})</span>
						</button>
					{/each}
				</div>

				<div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
					<select
						bind:value={provider}
						class="px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:border-indigo-400"
					>
						<option value="codex">Codex (ChatGPT)</option>
						<option value="deepseek">DeepSeek R1 (Local GPU)</option>
						<option value="both">Dual Compare</option>
						<option value="consensus">Consensus Loop</option>
					</select>
					<select
						bind:value={workspace}
						class="px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-mono text-slate-800 focus:outline-none focus:border-indigo-400"
					>
						<option value="auto-temp">Workspace: Auto Scratch</option>
						{#each projectWorkspaces as ws (ws)}
							<option value={ws}>{ws}</option>
						{/each}
					</select>
				</div>

				<textarea
					bind:value={prompt}
					rows="2"
					placeholder="คำสั่งที่จะให้ Agent รันตามเวลาที่ตั้งไว้..."
					class="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:border-indigo-400 resize-y"
				></textarea>

				<div class="flex justify-end">
					<button
						type="button"
						onclick={createJob}
						disabled={isSubmitting || !name.trim() || !prompt.trim() || !cronExpr.trim()}
						class="tactile-btn px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-medium cursor-pointer flex items-center gap-1.5"
					>
						<Plus class="size-3.5" />
						<span>{isSubmitting ? 'กำลังบันทึก...' : 'เพิ่ม Cron Job'}</span>
					</button>
				</div>
			</div>

			<!-- Jobs List -->
			<div class="space-y-2.5">
				<div class="flex items-center justify-between">
					<span class="text-xs font-semibold text-slate-700">รายการที่ตั้งเวลาไว้ ({jobs.length})</span>
					<button
						type="button"
						onclick={loadJobs}
						class="text-xs text-slate-500 hover:text-slate-800 flex items-center gap-1 cursor-pointer"
					>
						<RefreshCw class="size-3 {isLoading ? 'animate-spin' : ''}" />
						<span>รีเฟรช</span>
					</button>
				</div>

				{#if jobs.length === 0}
					<div class="p-6 text-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-xl">
						ยังไม่มีงานตั้งเวลา สร้างด้านบนได้เลยครับ
					</div>
				{:else}
					{#each jobs as job (job.id)}
						<div class="p-3.5 rounded-xl border {job.enabled ? 'border-slate-200 bg-white' : 'border-slate-200/70 bg-slate-50/60 opacity-75'} flex items-start justify-between gap-3">
							<div class="min-w-0 space-y-1">
								<div class="flex items-center gap-2 flex-wrap">
									<span class="size-2 rounded-full {job.enabled ? 'bg-emerald-500' : 'bg-slate-300'}"></span>
									<span class="text-xs font-semibold text-slate-900">{job.name}</span>
									<span class="font-mono text-[11px] px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200/70">
										{job.cronExpr}
									</span>
									<span class="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">{job.provider}</span>
									<span class="font-mono text-[10px] text-slate-400">{job.workspace}</span>
								</div>
								<p class="text-xs text-slate-600 line-clamp-2">{job.prompt}</p>
								{#if job.lastRunAt}
									<div class="text-[11px] text-slate-400">
										รันล่าสุด: {new Date(job.lastRunAt).toLocaleString()}
										{#if job.lastError}
											<span class="text-rose-600 ml-2">Error: {job.lastError}</span>
										{/if}
									</div>
								{/if}
							</div>

							<div class="flex items-center gap-1.5 shrink-0">
								<button
									type="button"
									onclick={() => runNow(job)}
									class="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-emerald-50 hover:border-emerald-200 text-emerald-700 cursor-pointer"
									title="รันทันที (Run Now)"
								>
									<Play class="size-3.5" />
								</button>
								<button
									type="button"
									onclick={() => toggleJob(job)}
									class="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 {job.enabled ? 'text-indigo-600' : 'text-slate-400'} cursor-pointer"
									title={job.enabled ? 'ปิดชั่วคราว' : 'เปิดใช้งาน'}
								>
									<Power class="size-3.5" />
								</button>
								<button
									type="button"
									onclick={() => deleteJob(job)}
									class="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-rose-50 hover:border-rose-200 text-rose-600 cursor-pointer"
									title="ลบ"
								>
									<Trash2 class="size-3.5" />
								</button>
							</div>
						</div>
					{/each}
				{/if}
			</div>
		</div>
	</div>
</div>
