import fs from 'fs';
import path from 'path';
import { envConfig } from './env';
import { searchHistory } from './history';
import { getSharedSqliteDb } from './db';

export type CloudProviderKey = 'openai' | 'claude' | 'gemini';

export interface QuotaWindowInfo {
	label: string;
	usedPercent: number;
	remainingPercent: number;
	windowMinutes?: number;
	resetsAt?: string;
}

export interface CodexQuotaSnapshot {
	available: boolean;
	source: 'codex_session_jsonl' | 'budget_fallback';
	planType?: string;
	contextWindow?: number;
	primary?: QuotaWindowInfo;
	secondary?: QuotaWindowInfo;
	lastUpdatedAt?: string;
}

export interface ProviderQuotaSnapshot {
	provider: CloudProviderKey;
	label: string;
	source: 'rate_limit_header' | 'codex_session' | 'daily_budget';
	remainingPercent: number;
	remainingTokens?: number;
	limitTokens?: number;
	usedTodayTokens: number;
	dailyBudgetTokens: number;
	resetsAt?: string;
	updatedAt?: number;
}

export interface QuotaSummary {
	codex: CodexQuotaSnapshot;
	providers: Record<CloudProviderKey, ProviderQuotaSnapshot>;
	updatedAt: number;
}

interface StoredHeaderLimit {
	remainingTokens: number;
	limitTokens: number;
	remainingPercent: number;
	resetsAt?: string;
	updatedAt: number;
}

interface PersistedQuotaState {
	budgets: Record<CloudProviderKey, number>;
	headers: Partial<Record<CloudProviderKey, StoredHeaderLimit>>;
}

const DEFAULT_BUDGETS: Record<CloudProviderKey, number> = {
	openai: 1_000_000,
	claude: 500_000,
	gemini: 1_000_000
};

function getQuotaStatePath(): string {
	try {
		return path.join(path.dirname(envConfig.historyFile), 'quota_state.json');
	} catch {
		return path.join(process.cwd(), 'quota_state.json');
	}
}

let migratedQuotaJson = false;

function loadPersistedState(): PersistedQuotaState {
	const db = getSharedSqliteDb();
	if (db) {
		try {
			const budgetRows = db.prepare('SELECT provider, daily_budget_tokens FROM quota_budgets').all();
			const headerRows = db.prepare('SELECT * FROM quota_headers').all();

			if (budgetRows.length === 0 && headerRows.length === 0 && !migratedQuotaJson) {
				migratedQuotaJson = true;
				const legacyFile = getQuotaStatePath();
				if (fs.existsSync(legacyFile)) {
					const parsed = JSON.parse(fs.readFileSync(legacyFile, 'utf8'));
					const migrated: PersistedQuotaState = {
						budgets: { ...DEFAULT_BUDGETS, ...(parsed?.budgets || {}) },
						headers: parsed?.headers || {}
					};
					savePersistedState(migrated);
					return migrated;
				}
			}

			const budgets: Record<CloudProviderKey, number> = { ...DEFAULT_BUDGETS };
			for (const r of budgetRows) {
				const k = r.provider as CloudProviderKey;
				if (k in budgets) budgets[k] = Number(r.daily_budget_tokens);
			}
			const headers: Partial<Record<CloudProviderKey, StoredHeaderLimit>> = {};
			for (const r of headerRows) {
				const k = r.provider as CloudProviderKey;
				headers[k] = {
					remainingTokens: Number(r.remaining_tokens),
					limitTokens: Number(r.limit_tokens),
					remainingPercent: Number(r.remaining_percent),
					resetsAt: r.resets_at || undefined,
					updatedAt: Number(r.updated_at)
				};
			}
			return { budgets, headers };
		} catch {}
	}

	const file = getQuotaStatePath();
	try {
		if (fs.existsSync(file)) {
			const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
			return {
				budgets: { ...DEFAULT_BUDGETS, ...(parsed?.budgets || {}) },
				headers: parsed?.headers || {}
			};
		}
	} catch {}
	return { budgets: { ...DEFAULT_BUDGETS }, headers: {} };
}

function savePersistedState(state: PersistedQuotaState): void {
	const db = getSharedSqliteDb();
	if (db) {
		try {
			const now = Date.now();
			db.exec('BEGIN');
			const bStmt = db.prepare(`
				INSERT INTO quota_budgets (provider, daily_budget_tokens, updated_at)
				VALUES (?, ?, ?)
				ON CONFLICT(provider) DO UPDATE SET daily_budget_tokens = excluded.daily_budget_tokens, updated_at = excluded.updated_at
			`);
			for (const [k, v] of Object.entries(state.budgets)) {
				bStmt.run(k, v, now);
			}
			const hStmt = db.prepare(`
				INSERT INTO quota_headers (provider, remaining_tokens, limit_tokens, remaining_percent, resets_at, updated_at)
				VALUES (?, ?, ?, ?, ?, ?)
				ON CONFLICT(provider) DO UPDATE SET
					remaining_tokens = excluded.remaining_tokens,
					limit_tokens = excluded.limit_tokens,
					remaining_percent = excluded.remaining_percent,
					resets_at = excluded.resets_at,
					updated_at = excluded.updated_at
			`);
			for (const [k, h] of Object.entries(state.headers)) {
				if (!h) continue;
				hStmt.run(k, h.remainingTokens, h.limitTokens, h.remainingPercent, h.resetsAt ?? null, h.updatedAt);
			}
			db.exec('COMMIT');
			return;
		} catch {
			try {
				db.exec('ROLLBACK');
			} catch {}
		}
	}

	const file = getQuotaStatePath();
	try {
		fs.mkdirSync(path.dirname(file), { recursive: true });
		const tmp = `${file}.tmp`;
		fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
		fs.renameSync(tmp, file);
	} catch {}
}

export function detectCloudProvider(providerOrModel: string): CloudProviderKey | null {
	const s = (providerOrModel || '').toLowerCase();
	if (s.includes('deepseek') || s.includes('kmitl') || s.includes('ollama') || s.includes('qwen') || s.includes('llama')) {
		return null;
	}
	if (s.includes('claude') || s.includes('anthropic')) return 'claude';
	if (s.includes('gemini') || s.includes('google')) return 'gemini';
	if (s.includes('codex') || s.includes('openai') || s.includes('gpt')) return 'openai';
	return null;
}

export function getContextRemainingInfo(
	providerOrModel: string,
	totalTokens?: number,
	customLimit?: number
): { remainingPercent: number; usedTokens: number; limitTokens: number; provider: CloudProviderKey } | null {
	const cloud = detectCloudProvider(providerOrModel);
	if (!cloud || !totalTokens || totalTokens <= 0) return null;

	const defaultLimit = cloud === 'gemini' ? 1_000_000 : 200_000;
	const limitTokens = customLimit && customLimit > 0 ? customLimit : defaultLimit;
	const usedPct = Math.min(100, (totalTokens / limitTokens) * 100);
	const remainingPercent = Math.max(0, Math.round(100 - usedPct));

	return {
		provider: cloud,
		usedTokens: totalTokens,
		limitTokens,
		remainingPercent
	};
}

function normalizeResetTime(raw: unknown): string | undefined {
	if (typeof raw === 'number' && Number.isFinite(raw)) {
		const ms = raw > 1e12 ? raw : raw * 1000;
		return new Date(ms).toISOString();
	}
	if (typeof raw === 'string' && raw.trim()) {
		return raw.trim();
	}
	return undefined;
}

function parseWindowObj(obj: any, fallbackLabel: string): QuotaWindowInfo | undefined {
	if (!obj || typeof obj !== 'object') return undefined;
	let usedPercent: number | null = null;
	if (typeof obj.used_percent === 'number') usedPercent = obj.used_percent;
	else if (typeof obj.usedPercent === 'number') usedPercent = obj.usedPercent;
	else if (typeof obj.remaining_percent === 'number') usedPercent = 100 - obj.remaining_percent;
	else if (typeof obj.remainingPercent === 'number') usedPercent = 100 - obj.remainingPercent;

	if (usedPercent === null || !Number.isFinite(usedPercent)) return undefined;
	const clampedUsed = Math.max(0, Math.min(100, usedPercent));
	const windowMinutes =
		typeof obj.window_minutes === 'number'
			? obj.window_minutes
			: typeof obj.windowMinutes === 'number'
				? obj.windowMinutes
				: undefined;
	let label = fallbackLabel;
	if (windowMinutes) {
		if (windowMinutes >= 1440) label = `${Math.round(windowMinutes / 1440)}d Window`;
		else if (windowMinutes >= 60) label = `${Math.round(windowMinutes / 60)}h Window`;
		else label = `${windowMinutes}m Window`;
	}

	return {
		label,
		usedPercent: Math.round(clampedUsed * 10) / 10,
		remainingPercent: Math.max(0, Math.round((100 - clampedUsed) * 10) / 10),
		windowMinutes,
		resetsAt: normalizeResetTime(obj.resets_at ?? obj.resetsAt ?? obj.reset_at)
	};
}

export function parseCodexRateLimitsFromJsonl(jsonlText: string): CodexQuotaSnapshot | null {
	if (!jsonlText) return null;
	const lines = jsonlText.split(/\r?\n/);
	for (let i = lines.length - 1; i >= 0; i--) {
		const line = lines[i].trim();
		if (!line || !line.includes('rate_limits')) continue;
		try {
			const obj = JSON.parse(line);
			const rl = obj?.payload?.rate_limits || obj?.rate_limits || obj?.payload?.info?.rate_limits;
			if (!rl || typeof rl !== 'object') continue;
			const primary = parseWindowObj(rl.primary, '5h Window');
			const secondary = parseWindowObj(rl.secondary, 'Weekly Window');
			if (!primary && !secondary) continue;

			const ctxWin = obj?.payload?.info?.model_context_window;
			return {
				available: true,
				source: 'codex_session_jsonl',
				planType: typeof rl.plan_type === 'string' ? rl.plan_type : undefined,
				contextWindow: typeof ctxWin === 'number' && ctxWin > 0 ? ctxWin : undefined,
				primary,
				secondary,
				lastUpdatedAt: typeof obj?.timestamp === 'string' ? obj.timestamp : new Date().toISOString()
			};
		} catch {}
	}
	return null;
}

function findLatestJsonlFiles(sessionsDir: string, maxFiles = 5): string[] {
	const results: Array<{ full: string; mtime: number }> = [];
	const walk = (dir: string, depth = 0) => {
		if (depth > 4) return;
		try {
			const entries = fs.readdirSync(dir, { withFileTypes: true });
			// Sort descending so newest year/month/day folders are visited first
			entries.sort((a, b) => b.name.localeCompare(a.name));
			for (const entry of entries.slice(0, 6)) {
				const full = path.join(dir, entry.name);
				if (entry.isDirectory()) {
					walk(full, depth + 1);
				} else if (entry.isFile() && entry.name.endsWith('.jsonl')) {
					const stat = fs.statSync(full);
					results.push({ full, mtime: stat.mtimeMs });
				}
			}
		} catch {}
	};
	walk(sessionsDir);
	results.sort((a, b) => b.mtime - a.mtime);
	return results.slice(0, maxFiles).map((r) => r.full);
}

let cachedCodexQuota: { at: number; data: CodexQuotaSnapshot } | null = null;

export function readCodexRateLimits(extraCodexHomes?: string[]): CodexQuotaSnapshot {
	if (!extraCodexHomes && cachedCodexQuota && Date.now() - cachedCodexQuota.at < 15_000) {
		return cachedCodexQuota.data;
	}

	const rawHomes = extraCodexHomes ?? [
		process.env.CODEX_HOME || '',
		process.env.HOME ? path.join(process.env.HOME, '.codex') : '',
		process.platform !== 'win32' ? '/root/.codex' : ''
	];
	const homes = Array.from(new Set(rawHomes.map((p) => p.trim()).filter(Boolean).map((p) => path.resolve(p))));

	for (const home of homes) {
		const sessionsDir = path.join(home, 'sessions');
		if (!fs.existsSync(sessionsDir)) continue;
		const files = findLatestJsonlFiles(sessionsDir, 5);
		for (const file of files) {
			try {
				const stat = fs.statSync(file);
				const readBytes = Math.min(stat.size, 128 * 1024);
				const fd = fs.openSync(file, 'r');
				const buf = Buffer.alloc(readBytes);
				fs.readSync(fd, buf, 0, readBytes, Math.max(0, stat.size - readBytes));
				fs.closeSync(fd);

				const parsed = parseCodexRateLimitsFromJsonl(buf.toString('utf8'));
				if (parsed) {
					if (!extraCodexHomes) cachedCodexQuota = { at: Date.now(), data: parsed };
					return parsed;
				}
			} catch {}
		}
	}

	const empty: CodexQuotaSnapshot = { available: false, source: 'budget_fallback' };
	if (!extraCodexHomes) cachedCodexQuota = { at: Date.now(), data: empty };
	return empty;
}

export function extractRateLimitFromHeaders(
	provider: CloudProviderKey,
	headers: Headers | Record<string, string | undefined>
): StoredHeaderLimit | null {
	const getH = (name: string): string => {
		if (typeof (headers as Headers).get === 'function') {
			return (headers as Headers).get(name) || '';
		}
		const rec = headers as Record<string, string | undefined>;
		const foundKey = Object.keys(rec).find((k) => k.toLowerCase() === name.toLowerCase());
		return foundKey ? rec[foundKey] || '' : '';
	};

	let remStr = '';
	let limStr = '';
	let resetStr = '';

	if (provider === 'claude') {
		remStr = getH('anthropic-ratelimit-tokens-remaining');
		limStr = getH('anthropic-ratelimit-tokens-limit');
		resetStr = getH('anthropic-ratelimit-tokens-reset');
	} else if (provider === 'openai') {
		remStr = getH('x-ratelimit-remaining-tokens');
		limStr = getH('x-ratelimit-limit-tokens');
		resetStr = getH('x-ratelimit-reset-tokens');
	}

	const rem = parseInt(remStr, 10);
	const lim = parseInt(limStr, 10);
	if (!Number.isFinite(rem) || !Number.isFinite(lim) || lim <= 0) return null;

	const remainingPercent = Math.max(0, Math.min(100, Math.round((rem / lim) * 1000) / 10));
	return {
		remainingTokens: rem,
		limitTokens: lim,
		remainingPercent,
		resetsAt: resetStr || undefined,
		updatedAt: Date.now()
	};
}

export function recordProviderRateLimitFromHeaders(
	providerOrModel: string,
	headers: Headers | Record<string, string | undefined>
): void {
	const cloud = detectCloudProvider(providerOrModel);
	if (!cloud) return;
	const parsed = extractRateLimitFromHeaders(cloud, headers);
	if (!parsed) return;
	const st = loadPersistedState();
	st.headers[cloud] = parsed;
	savePersistedState(st);
}

export function updateProviderDailyBudget(provider: CloudProviderKey, dailyBudgetTokens: number): Record<CloudProviderKey, number> {
	if (!Number.isFinite(dailyBudgetTokens) || dailyBudgetTokens < 10_000) {
		throw new Error('Daily budget must be at least 10,000 tokens');
	}
	const st = loadPersistedState();
	st.budgets[provider] = Math.round(dailyBudgetTokens);
	savePersistedState(st);
	return st.budgets;
}

export function getQuotaSummary(): QuotaSummary {
	const st = loadPersistedState();
	const codex = readCodexRateLimits();

	// Compute 24h net token usage per cloud provider from SQLite/JSON history
	const usedToday: Record<CloudProviderKey, number> = { openai: 0, claude: 0, gemini: 0 };
	try {
		const cutoff = Date.now() - 24 * 60 * 60 * 1000;
		const recent = searchHistory({ limit: 300 }).items;
		for (const item of recent) {
			const ts = item.timestamp ? new Date(item.timestamp).getTime() : 0;
			if (ts < cutoff) continue;
			const cloud = detectCloudProvider(item.provider || '');
			if (!cloud) continue;
			const net =
				item.tokens?.net_tokens ??
				Math.max(0, (item.tokens?.total_tokens || 0) - (item.tokens?.cached_input_tokens || 0));
			usedToday[cloud] += net;
		}
	} catch {}

	const buildProvider = (key: CloudProviderKey, label: string): ProviderQuotaSnapshot => {
		const budget = st.budgets[key] || DEFAULT_BUDGETS[key];
		const header = st.headers[key];
		const headerFresh = header && Date.now() - header.updatedAt < 60 * 60 * 1000;

		if (key === 'openai' && codex.available && codex.primary) {
			return {
				provider: key,
				label,
				source: 'codex_session',
				remainingPercent: codex.primary.remainingPercent,
				usedTodayTokens: usedToday[key],
				dailyBudgetTokens: budget,
				resetsAt: codex.primary.resetsAt,
				updatedAt: Date.now()
			};
		}

		if (headerFresh && header) {
			return {
				provider: key,
				label,
				source: 'rate_limit_header',
				remainingPercent: header.remainingPercent,
				remainingTokens: header.remainingTokens,
				limitTokens: header.limitTokens,
				usedTodayTokens: usedToday[key],
				dailyBudgetTokens: budget,
				resetsAt: header.resetsAt,
				updatedAt: header.updatedAt
			};
		}

		const remTokens = Math.max(0, budget - usedToday[key]);
		const remainingPercent = Math.max(0, Math.min(100, Math.round((remTokens / budget) * 1000) / 10));
		return {
			provider: key,
			label,
			source: 'daily_budget',
			remainingPercent,
			remainingTokens: remTokens,
			limitTokens: budget,
			usedTodayTokens: usedToday[key],
			dailyBudgetTokens: budget,
			updatedAt: Date.now()
		};
	};

	return {
		codex,
		providers: {
			openai: buildProvider('openai', 'OpenAI / Codex'),
			claude: buildProvider('claude', 'Claude (Anthropic)'),
			gemini: buildProvider('gemini', 'Gemini (Google)')
		},
		updatedAt: Date.now()
	};
}
