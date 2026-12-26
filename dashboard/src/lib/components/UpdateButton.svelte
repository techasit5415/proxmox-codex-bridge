<script lang="ts">
	import { onMount } from 'svelte';
	import { RefreshCw, ArrowUpCircle, CheckCircle2, AlertTriangle, X } from 'lucide-svelte';
	import { toast } from '../toast.svelte';

	interface UpdateStatus {
		currentCommit: string;
		latestCommit: string;
		behindCount: number;
		hasUpdate: boolean;
		commits: string[];
		updating: boolean;
		lastLog: string;
		lastFailed: boolean;
		checkError?: string;
	}

	const appVersion = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '2.6.1';

	let open = $state(false);
	let checking = $state(false);
	let updating = $state(false);
	let updateState = $state<UpdateStatus | null>(null);
	let pollTimer: ReturnType<typeof setInterval> | null = null;

	async function checkForUpdates(silent = true, fetchRemote = true) {
		checking = true;
		try {
			const res = await fetch(`/api/system/update?fetch=${fetchRemote ? '1' : '0'}`);
			if (res.ok) {
				const d: UpdateStatus = await res.json();
				updateState = d;
				if (d.updating) startRestartWaiter(d.currentCommit);
				if (!silent && !d.hasUpdate && !d.checkError) {
					toast.info('เวอร์ชันล่าสุดแล้ว', `v${appVersion} (${d.currentCommit || 'unknown'})`);
				}
			}
		} catch (e: any) {
			if (!silent) toast.error('เช็กอัปเดตไม่สำเร็จ', e?.message || 'Network error');
		} finally {
			checking = false;
		}
	}

	function stopPoll() {
		if (pollTimer) {
			clearInterval(pollTimer);
			pollTimer = null;
		}
	}

	function startRestartWaiter(prevCommit: string) {
		updating = true;
		stopPoll();
		const startedAt = Date.now();
		let sawRestartOrDown = false;

		pollTimer = setInterval(async () => {
			if (Date.now() - startedAt > 180_000) {
				stopPoll();
				updating = false;
				toast.error('อัปเดตใช้เวลานานเกินไป', 'ลองเปิดดู log ใน logs/self-update.log');
				return;
			}
			try {
				const res = await fetch('/api/system/update?fetch=0', { cache: 'no-store' });
				if (!res.ok) {
					sawRestartOrDown = true;
					return;
				}
				const d: UpdateStatus = await res.json();
				updateState = d;
				if (d.lastFailed && !d.updating) {
					stopPoll();
					updating = false;
					toast.error('อัปเดตไม่สำเร็จ', 'ดูรายละเอียด log ในปุ่มเวอร์ชัน');
					return;
				}
				if (
					(prevCommit && d.currentCommit && d.currentCommit !== prevCommit && !d.updating) ||
					(sawRestartOrDown && !d.updating)
				) {
					stopPoll();
					toast.success('อัปเดตสำเร็จแล้ว', 'กำลังรีเฟรชหน้าเว็บ...');
					setTimeout(() => window.location.reload(), 600);
				}
			} catch {
				// Server is restarting under PM2 — expected
				sawRestartOrDown = true;
			}
		}, 2500);
	}

	async function triggerUpdate() {
		if (updating) return;
		const prevCommit = updateState?.currentCommit || '';
		updating = true;
		try {
			const res = await fetch('/api/system/update', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: '{}'
			});
			const d = await res.json().catch(() => ({}));
			if (!res.ok || !d.ok) {
				updating = false;
				toast.error('เริ่มอัปเดตไม่สำเร็จ', d?.error || `HTTP ${res.status}`);
				return;
			}
			toast.info('กำลังอัปเดตและรีสตาร์ต PM2...', 'หน้าเว็บจะรีเฟรชให้อัตโนมัติเมื่อเสร็จ');
			startRestartWaiter(prevCommit);
		} catch (e: any) {
			updating = false;
			toast.error('เริ่มอัปเดตไม่สำเร็จ', e?.message || 'Network error');
		}
	}

	onMount(() => {
		checkForUpdates(true, false);
		const timer = setInterval(() => checkForUpdates(true, true), 5 * 60_000);
		return () => {
			clearInterval(timer);
			stopPoll();
		};
	});
</script>

<div class="relative shrink-0">
	<button
		type="button"
		onclick={() => {
			open = !open;
			if (open && !updating) checkForUpdates(true, true);
		}}
		class="hidden sm:inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[10px] font-mono font-medium whitespace-nowrap cursor-pointer transition-colors {updating
			? 'bg-amber-50 border-amber-200 text-amber-800'
			: updateState?.hasUpdate
				? 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100/70'
				: 'bg-slate-100 border-slate-200/80 text-slate-500 hover:bg-slate-200/70 hover:text-slate-700'}"
		title={updateState?.hasUpdate
			? `มีอัปเดตใหม่ ${updateState.behindCount} commit — คลิกเพื่ออัปเดต`
			: `Dashboard v${appVersion} — คลิกเพื่อเช็กอัปเดต`}
	>
		{#if updating}
			<RefreshCw class="size-2.5 animate-spin" />
			<span>Updating…</span>
		{:else if updateState?.hasUpdate}
			<ArrowUpCircle class="size-2.5 text-emerald-600" />
			<span>Update ({updateState.behindCount})</span>
		{:else}
			<span>v{appVersion}</span>
		{/if}
	</button>

	{#if open}
		<div
			class="absolute left-0 top-full mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-slate-200 bg-white shadow-xl p-3.5 space-y-3 z-50 text-xs"
		>
			<div class="flex items-center justify-between gap-2">
				<div class="min-w-0">
					<div class="font-semibold text-slate-900 flex items-center gap-1.5">
						<span>Dashboard v{appVersion}</span>
						{#if updateState?.currentCommit}
							<code class="px-1.5 py-0.5 rounded bg-slate-100 text-[10px] font-mono text-slate-600">
								{updateState.currentCommit}
							</code>
						{/if}
					</div>
					<div class="text-[11px] text-slate-500 mt-0.5">
						{#if updating}
							กำลังดึงโค้ด, build และ restart PM2…
						{:else if updateState?.hasUpdate}
							มีอัปเดตใหม่ {updateState.behindCount} commit ({updateState.currentCommit} → {updateState.latestCommit})
						{:else if updateState?.checkError}
							เช็ก git ไม่สำเร็จ
						{:else}
							เป็นเวอร์ชันล่าสุดแล้ว
						{/if}
					</div>
				</div>
				<button
					type="button"
					onclick={() => (open = false)}
					class="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
				>
					<X class="size-3.5" />
				</button>
			</div>

			{#if updateState?.checkError}
				<div class="p-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-[11px] flex items-start gap-1.5">
					<AlertTriangle class="size-3.5 shrink-0 mt-0.5" />
					<span class="break-words">{updateState.checkError}</span>
				</div>
			{/if}

			{#if updateState?.commits?.length}
				<div class="rounded-lg border border-slate-200 bg-slate-50 p-2 space-y-1 max-h-36 overflow-y-auto">
					{#each updateState.commits as c (c)}
						<div class="text-[11px] font-mono text-slate-700 truncate" title={c}>{c}</div>
					{/each}
				</div>
			{/if}

			{#if updateState?.lastFailed && updateState?.lastLog}
				<pre class="p-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-[10px] font-mono whitespace-pre-wrap max-h-28 overflow-y-auto">{updateState.lastLog}</pre>
			{/if}

			<div class="flex items-center justify-between gap-2 pt-1 border-t border-slate-100">
				<button
					type="button"
					onclick={() => checkForUpdates(false, true)}
					disabled={checking || updating}
					class="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
				>
					<RefreshCw class="size-3 {checking ? 'animate-spin' : ''}" />
					<span>Check</span>
				</button>

				<button
					type="button"
					onclick={triggerUpdate}
					disabled={updating}
					class="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
				>
					{#if updating}
						<RefreshCw class="size-3 animate-spin" />
						<span>Updating…</span>
					{:else if updateState?.hasUpdate}
						<ArrowUpCircle class="size-3" />
						<span>Update & Restart</span>
					{:else}
						<CheckCircle2 class="size-3" />
						<span>Rebuild & Restart</span>
					{/if}
				</button>
			</div>
		</div>
	{/if}
</div>
