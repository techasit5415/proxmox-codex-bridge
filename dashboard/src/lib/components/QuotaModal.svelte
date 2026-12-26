<script lang="ts">
	import { X, Gauge, RefreshCw, Save } from 'lucide-svelte';
	import BridgeLogo from './BridgeLogo.svelte';

	interface QuotaWindowInfo {
		label: string;
		usedPercent: number;
		remainingPercent: number;
		windowMinutes?: number;
		resetsAt?: string;
	}

	interface ProviderQuotaSnapshot {
		provider: 'openai' | 'claude' | 'gemini';
		label: string;
		source: 'rate_limit_header' | 'codex_session' | 'daily_budget';
		remainingPercent: number;
		remainingTokens?: number;
		limitTokens?: number;
		usedTodayTokens: number;
		dailyBudgetTokens: number;
		resetsAt?: string;
	}

	interface QuotaSummary {
		codex: {
			available: boolean;
			source: string;
			planType?: string;
			contextWindow?: number;
			primary?: QuotaWindowInfo;
			secondary?: QuotaWindowInfo;
			lastUpdatedAt?: string;
		};
		providers: {
			openai: ProviderQuotaSnapshot;
			claude: ProviderQuotaSnapshot;
			gemini: ProviderQuotaSnapshot;
		};
		updatedAt: number;
	}

	interface Props {
		onClose?: () => void;
		embedded?: boolean;
		onUpdated?: (summary: QuotaSummary) => void;
	}

	let { onClose, embedded = false, onUpdated }: Props = $props();

	let summary = $state<QuotaSummary | null>(null);
	let isLoading = $state<boolean>(false);
	let savingKey = $state<string | null>(null);
	let budgets = $state<{ openai: number; claude: number; gemini: number }>({
		openai: 1000000,
		claude: 500000,
		gemini: 1000000
	});

	function barColor(pct: number): string {
		if (pct >= 50) return 'bg-emerald-500';
		if (pct >= 20) return 'bg-amber-500';
		return 'bg-rose-500';
	}

	function textColor(pct: number): string {
		if (pct >= 50) return 'text-emerald-700';
		if (pct >= 20) return 'text-amber-700';
		return 'text-rose-700';
	}

	function fmtNum(n?: number): string {
		if (!n && n !== 0) return '-';
		if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
		if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
		return String(n);
	}

	function fmtReset(iso?: string): string {
		if (!iso) return '';
		try {
			const d = new Date(iso);
			if (Number.isNaN(d.getTime())) return iso;
			return d.toLocaleString('th-TH', { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' });
		} catch {
			return iso;
		}
	}

	function sourceLabel(src: string): string {
		if (src === 'codex_session') return 'Codex Live Quota';
		if (src === 'rate_limit_header') return 'Live API Header';
		return 'Daily Budget';
	}

	async function loadQuota() {
		isLoading = true;
		try {
			const res = await fetch('/api/quota');
			if (res.ok) {
				const data: QuotaSummary = await res.json();
				summary = data;
				budgets = {
					openai: data.providers.openai.dailyBudgetTokens,
					claude: data.providers.claude.dailyBudgetTokens,
					gemini: data.providers.gemini.dailyBudgetTokens
				};
				onUpdated?.(data);
			}
		} catch {} finally {
			isLoading = false;
		}
	}

	async function saveBudget(provider: 'openai' | 'claude' | 'gemini') {
		savingKey = provider;
		try {
			const res = await fetch('/api/quota', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ provider, dailyBudgetTokens: budgets[provider] })
			});
			if (res.ok) {
				const d = await res.json();
				if (d.summary) {
					summary = d.summary;
					onUpdated?.(d.summary);
				}
			}
		} finally {
			savingKey = null;
		}
	}

	$effect(() => {
		loadQuota();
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
			: 'w-full max-w-2xl max-h-[88vh] bg-white rounded-2xl border border-slate-200 shadow-2xl flex flex-col overflow-hidden'}
	>
		<div class="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
			<div class="flex items-center gap-2.5">
				<div class="size-8 rounded-xl bg-emerald-50 border border-emerald-200/80 text-emerald-700 flex items-center justify-center">
					<Gauge class="size-4" />
				</div>
				<div>
					<h2 class="text-sm font-semibold text-slate-900">Cloud AI Token Quota (% ที่เหลือ)</h2>
					<p class="text-[11px] text-slate-500">เฉพาะ OpenAI / Codex, Claude (Anthropic), และ Gemini (Google)</p>
				</div>
			</div>
			<div class="flex items-center gap-1.5">
				<button
					type="button"
					onclick={loadQuota}
					class="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
					title="รีเฟรชโควต้า"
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

		<div class="p-5 overflow-y-auto space-y-4">
			{#if !summary}
				<div class="p-6 text-center text-xs text-slate-400">กำลังโหลดข้อมูลโควต้า...</div>
			{:else}
				<!-- Codex ChatGPT Plus Live Windows -->
				{#if summary.codex.available}
					<div class="rounded-xl border border-emerald-200/80 bg-emerald-50/40 p-4 space-y-3">
						<div class="flex items-center justify-between gap-2">
							<div class="flex items-center gap-2 text-xs font-semibold text-slate-900">
								<BridgeLogo class="size-3.5 text-slate-800" />
								<span>OpenAI Codex CLI ({summary.codex.planType || 'ChatGPT Plus'})</span>
							</div>
							<span class="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
								Live from Codex Session
							</span>
						</div>

						{#if summary.codex.primary}
							{@const w = summary.codex.primary}
							<div class="space-y-1">
								<div class="flex items-center justify-between text-xs">
									<span class="text-slate-700 font-medium">{w.label}</span>
									<span class="font-mono font-semibold {textColor(w.remainingPercent)}">
										เหลือ {w.remainingPercent}%
										{#if w.resetsAt}
											<span class="text-slate-400 font-normal">· รีเซ็ต {fmtReset(w.resetsAt)}</span>
										{/if}
									</span>
								</div>
								<div class="h-2 rounded-full bg-slate-200 overflow-hidden">
									<div class="h-full rounded-full transition-all {barColor(w.remainingPercent)}" style={`width: ${w.remainingPercent}%`}></div>
								</div>
							</div>
						{/if}

						{#if summary.codex.secondary}
							{@const w = summary.codex.secondary}
							<div class="space-y-1">
								<div class="flex items-center justify-between text-xs">
									<span class="text-slate-700 font-medium">{w.label}</span>
									<span class="font-mono font-semibold {textColor(w.remainingPercent)}">
										เหลือ {w.remainingPercent}%
										{#if w.resetsAt}
											<span class="text-slate-400 font-normal">· รีเซ็ต {fmtReset(w.resetsAt)}</span>
										{/if}
									</span>
								</div>
								<div class="h-2 rounded-full bg-slate-200 overflow-hidden">
									<div class="h-full rounded-full transition-all {barColor(w.remainingPercent)}" style={`width: ${w.remainingPercent}%`}></div>
								</div>
							</div>
						{/if}
					</div>
				{/if}

				<!-- Per-Provider Cards (Only show providers with live API header or actual usage; skip duplicate OpenAI card when Codex Live card is shown) -->
				{@const visibleProviderKeys = (['openai', 'claude', 'gemini'] as const).filter((key) => {
					const p = summary!.providers[key];
					if (key === 'openai' && summary!.codex.available) return false;
					return p.source === 'rate_limit_header' || p.usedTodayTokens > 0;
				})}
				{#if visibleProviderKeys.length > 0}
					<div class="space-y-3">
						{#each visibleProviderKeys as key}
							{@const p = summary.providers[key]}
							<div class="rounded-xl border border-slate-200 bg-white p-4 space-y-2.5">
								<div class="flex items-center justify-between gap-2 flex-wrap">
									<div class="flex items-center gap-2">
										<span class="text-xs font-semibold text-slate-900">{p.label}</span>
										<span class="text-[10px] font-mono px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
											{sourceLabel(p.source)}
										</span>
									</div>
									<span class="font-mono text-sm font-bold {textColor(p.remainingPercent)}">
										เหลือ {p.remainingPercent}%
									</span>
								</div>

								<div class="h-2 rounded-full bg-slate-100 overflow-hidden">
									<div class="h-full rounded-full transition-all {barColor(p.remainingPercent)}" style={`width: ${p.remainingPercent}%`}></div>
								</div>

								<div class="flex items-center justify-between gap-2 text-[11px] text-slate-500 flex-wrap">
									<span>
										ใช้ไป 24 ชม.: <strong class="font-mono text-slate-700">{fmtNum(p.usedTodayTokens)}</strong> net
										{#if p.remainingTokens !== undefined && p.limitTokens}
											· คงเหลือ <strong class="font-mono text-slate-700">{fmtNum(p.remainingTokens)} / {fmtNum(p.limitTokens)}</strong>
										{/if}
									</span>

									<div class="flex items-center gap-1.5">
										<span class="text-[10px] text-slate-400">Daily Budget:</span>
										<input
											type="number"
											min="10000"
											step="100000"
											bind:value={budgets[key]}
											class="w-28 px-2 py-0.5 bg-slate-50 border border-slate-200 rounded-md text-[11px] font-mono text-slate-700 focus:outline-none focus:border-indigo-400"
										/>
										<button
											type="button"
											onclick={() => saveBudget(key)}
											disabled={savingKey === key}
											class="px-2 py-0.5 rounded-md bg-slate-900 hover:bg-slate-800 text-white text-[10px] font-medium flex items-center gap-1 cursor-pointer"
										>
											<Save class="size-3" />
											<span>{savingKey === key ? '...' : 'บันทึก'}</span>
										</button>
									</div>
								</div>
							</div>
						{/each}
					</div>
				{:else if !summary.codex.available}
					<div class="p-6 text-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-xl">
						ยังไม่มีข้อมูลโควต้าจาก OpenAI / Claude / Gemini (จะแสดงอัตโนมัติเมื่อมีการใช้งาน)
					</div>
				{/if}
			{/if}
		</div>
	</div>
</div>
