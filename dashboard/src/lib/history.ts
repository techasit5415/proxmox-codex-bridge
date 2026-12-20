import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import type { TaskRecord, UsageAnalytics } from './types';
import { envConfig } from './env';
import { recordTokenMetrics } from './tokenMetrics';
export type { TaskRecord };

const require = createRequire(import.meta.url);

function getDefaultBaseDir(): string {
	try {
		return envConfig.bridgeRootDir;
	} catch {
		return fs.existsSync('/opt/agent-bridge') ? '/opt/agent-bridge' : process.cwd();
	}
}

function getHistoryJsonFile(): string {
	try {
		return envConfig.historyFile;
	} catch {
		return path.join(getDefaultBaseDir(), 'tasks_history.json');
	}
}

const DEFAULT_BASE_DIR = getDefaultBaseDir();
const HISTORY_JSON_FILE = getHistoryJsonFile();
const SESSIONS_BASE = '/root/.codex/sessions';

export interface HistoryQueryOptions {
	query?: string;
	workspace?: string;
	provider?: string;
	mode?: string;
	limit?: number;
	offset?: number;
	summaryOnly?: boolean;
}

let dbInstance: any = null;
let dbPathInitialized = '';
let storageEngine: 'sqlite' | 'json' = 'json';

function resolveDbPath(): string {
	if (process.env.BRIDGE_DB_PATH) return process.env.BRIDGE_DB_PATH;
	return path.join(DEFAULT_BASE_DIR, 'tasks_history.sqlite');
}

function initSqliteDb(): any | null {
	const targetPath = resolveDbPath();
	if (dbInstance && dbPathInitialized === targetPath) {
		return dbInstance;
	}

	try {
		const { DatabaseSync } = require('node:sqlite');
		if (targetPath !== ':memory:') {
			fs.mkdirSync(path.dirname(targetPath), { recursive: true });
		}
		const db = new DatabaseSync(targetPath);
		db.exec(`
			PRAGMA journal_mode = WAL;
			PRAGMA synchronous = NORMAL;

			CREATE TABLE IF NOT EXISTS tasks (
				id TEXT PRIMARY KEY,
				timestamp INTEGER NOT NULL,
				date TEXT NOT NULL,
				workspace TEXT NOT NULL,
				provider TEXT NOT NULL,
				prompt TEXT NOT NULL,
				branch TEXT NOT NULL DEFAULT 'main',
				status TEXT NOT NULL DEFAULT 'Clean',
				mode TEXT NOT NULL DEFAULT 'single',
				parent_task_id TEXT,
				duration_ms INTEGER,
				total_tokens INTEGER DEFAULT 0,
				net_tokens INTEGER DEFAULT 0,
				diff TEXT DEFAULT '',
				logs TEXT DEFAULT '',
				payload_json TEXT NOT NULL
			);

			CREATE INDEX IF NOT EXISTS idx_tasks_timestamp ON tasks(timestamp DESC);
			CREATE INDEX IF NOT EXISTS idx_tasks_workspace ON tasks(workspace);
			CREATE INDEX IF NOT EXISTS idx_tasks_provider ON tasks(provider);
			CREATE INDEX IF NOT EXISTS idx_tasks_parent ON tasks(parent_task_id);

			CREATE VIRTUAL TABLE IF NOT EXISTS tasks_fts USING fts5(
				id UNINDEXED,
				prompt,
				workspace,
				provider,
				logs
			);
		`);

		dbInstance = db;
		dbPathInitialized = targetPath;
		storageEngine = 'sqlite';

		// One-time seamless migration from legacy tasks_history.json if DB is empty
		if (targetPath !== ':memory:') {
			const countRow = db.prepare('SELECT COUNT(*) as cnt FROM tasks').get() as { cnt: number };
			if (countRow.cnt === 0 && fs.existsSync(HISTORY_JSON_FILE)) {
				migrateJsonToSqlite(db, HISTORY_JSON_FILE);
			}
		}

		return db;
	} catch (err) {
		console.warn('[History] node:sqlite unavailable, falling back to JSON storage:', (err as Error).message);
		storageEngine = 'json';
		return null;
	}
}

export function resetHistoryDbForTests() {
	if (dbInstance) {
		try {
			dbInstance.close();
		} catch {}
	}
	dbInstance = null;
	dbPathInitialized = '';
}

export function getStorageEngine(): 'sqlite' | 'json' {
	initSqliteDb();
	return storageEngine;
}

function migrateJsonToSqlite(db: any, jsonPath: string) {
	try {
		const raw = fs.readFileSync(jsonPath, 'utf8');
		if (!raw.trim()) return;
		const parsed = JSON.parse(raw);
		if (!Array.isArray(parsed) || parsed.length === 0) return;

		for (const item of parsed) {
			if (item && item.id) {
				upsertTaskInDb(db, item as TaskRecord);
			}
		}
		console.log(`[History] Migrated ${parsed.length} legacy tasks from JSON to SQLite.`);
	} catch (err) {
		console.error('[History] JSON -> SQLite migration failed:', err);
	}
}

function upsertTaskInDb(db: any, record: TaskRecord) {
	const totalTokens = record.tokens?.total_tokens || 0;
	const cached = record.tokens?.cached_input_tokens || 0;
	const netTokens = record.tokens?.net_tokens ?? Math.max(0, totalTokens - cached);

	const stmt = db.prepare(`
		INSERT INTO tasks (
			id, timestamp, date, workspace, provider, prompt, branch, status, mode,
			parent_task_id, duration_ms, total_tokens, net_tokens, diff, logs, payload_json
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT(id) DO UPDATE SET
			timestamp=excluded.timestamp,
			date=excluded.date,
			workspace=excluded.workspace,
			provider=excluded.provider,
			prompt=excluded.prompt,
			branch=excluded.branch,
			status=excluded.status,
			mode=excluded.mode,
			parent_task_id=excluded.parent_task_id,
			duration_ms=excluded.duration_ms,
			total_tokens=excluded.total_tokens,
			net_tokens=excluded.net_tokens,
			diff=excluded.diff,
			logs=excluded.logs,
			payload_json=excluded.payload_json
	`);

	stmt.run(
		record.id,
		record.timestamp,
		record.date,
		record.workspace || 'auto-temp',
		record.provider || 'Codex',
		record.prompt || '',
		record.branch || 'main',
		record.status || 'Clean',
		record.mode || 'single',
		record.parentTaskId || null,
		record.durationMs ?? null,
		totalTokens,
		netTokens,
		record.diff || '',
		record.logs || '',
		JSON.stringify(record)
	);

	// Sync FTS5 row
	db.prepare('DELETE FROM tasks_fts WHERE id = ?').run(record.id);
	db.prepare('INSERT INTO tasks_fts (id, prompt, workspace, provider, logs) VALUES (?, ?, ?, ?, ?)').run(
		record.id,
		record.prompt || '',
		record.workspace || '',
		record.provider || '',
		(record.logs || '').slice(0, 8000)
	);
}

function rowToRecord(row: any, summaryOnly = false): TaskRecord {
	let parsed: TaskRecord;
	try {
		parsed = JSON.parse(row.payload_json);
	} catch {
		parsed = {
			id: row.id,
			timestamp: row.timestamp,
			date: row.date,
			workspace: row.workspace,
			provider: row.provider,
			prompt: row.prompt,
			branch: row.branch,
			status: row.status,
			mode: row.mode,
			parentTaskId: row.parent_task_id || undefined,
			durationMs: row.duration_ms ?? undefined,
			diff: row.diff || '',
			logs: row.logs || ''
		};
	}

	if (summaryOnly) {
		return {
			id: parsed.id,
			timestamp: parsed.timestamp,
			date: parsed.date,
			workspace: parsed.workspace,
			provider: parsed.provider,
			prompt: parsed.prompt,
			branch: parsed.branch,
			status: parsed.status,
			mode: parsed.mode,
			tokens: parsed.tokens,
			attachments: parsed.attachments,
			parentTaskId: parsed.parentTaskId,
			durationMs: parsed.durationMs,
			jobStatus: parsed.jobStatus,
			diff: '',
			logs: ''
		};
	}
	return parsed;
}

// ==========================================
// JSON Fallback Helpers
// ==========================================

function loadJsonHistory(): TaskRecord[] {
	try {
		if (fs.existsSync(HISTORY_JSON_FILE)) {
			const data = fs.readFileSync(HISTORY_JSON_FILE, 'utf8');
			if (!data.trim()) return [];
			const parsed = JSON.parse(data);
			return Array.isArray(parsed) ? parsed : [];
		}
	} catch (e) {
		console.error('Error reading history file:', e);
	}
	return [];
}

function saveJsonHistory(records: TaskRecord[]) {
	try {
		fs.mkdirSync(path.dirname(HISTORY_JSON_FILE), { recursive: true });
		const tmpFile = `${HISTORY_JSON_FILE}.tmp.${Date.now()}.${Math.random().toString(36).slice(2, 6)}`;
		fs.writeFileSync(tmpFile, JSON.stringify(records, null, 2), 'utf8');
		fs.renameSync(tmpFile, HISTORY_JSON_FILE);
	} catch (e) {
		console.error('Error saving history file:', e);
	}
}

// ==========================================
// Public API
// ==========================================

export function loadExistingHistory(limit = 200): TaskRecord[] {
	const db = initSqliteDb();
	if (db) {
		const rows = db.prepare('SELECT * FROM tasks ORDER BY timestamp DESC LIMIT ?').all(limit);
		return rows.map((r: any) => rowToRecord(r, false));
	}
	return loadJsonHistory().slice(0, limit);
}

export function loadHistorySummaries(limit = 60): TaskRecord[] {
	const db = initSqliteDb();
	if (db) {
		const rows = db.prepare('SELECT * FROM tasks ORDER BY timestamp DESC LIMIT ?').all(limit);
		return rows.map((r: any) => rowToRecord(r, true));
	}
	return loadJsonHistory()
		.slice(0, limit)
		.map((t) => ({
			id: t.id,
			timestamp: t.timestamp,
			date: t.date,
			workspace: t.workspace,
			provider: t.provider,
			prompt: t.prompt,
			branch: t.branch,
			status: t.status,
			mode: t.mode,
			tokens: t.tokens,
			attachments: t.attachments,
			parentTaskId: t.parentTaskId,
			durationMs: t.durationMs,
			jobStatus: t.jobStatus,
			diff: '',
			logs: ''
		}));
}

export function getTaskById(id: string): TaskRecord | null {
	if (!id) return null;
	const db = initSqliteDb();
	if (db) {
		const row = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id);
		return row ? rowToRecord(row, false) : null;
	}
	return loadJsonHistory().find((t) => t.id === id) || null;
}

export function deleteTaskById(id: string): boolean {
	if (!id) return false;
	const db = initSqliteDb();
	if (db) {
		const res = db.prepare('DELETE FROM tasks WHERE id = ?').run(id);
		db.prepare('DELETE FROM tasks_fts WHERE id = ?').run(id);
		return (res?.changes || 0) > 0;
	}
	const list = loadJsonHistory();
	const next = list.filter((t) => t.id !== id);
	if (next.length === list.length) return false;
	saveJsonHistory(next);
	return true;
}

/**
 * Returns chronological ancestor chain (oldest -> newest) for multi-turn follow-up threads.
 */
export function getThreadChain(taskId: string, maxDepth = 12): TaskRecord[] {
	const chain: TaskRecord[] = [];
	const visited = new Set<string>();
	let currentId: string | undefined = taskId;

	while (currentId && chain.length < maxDepth && !visited.has(currentId)) {
		visited.add(currentId);
		const rec = getTaskById(currentId);
		if (!rec) break;
		chain.unshift(rec);
		currentId = rec.parentTaskId;
	}
	return chain;
}

/**
 * Returns the full chronological conversation session containing taskId
 * (walking up to root ancestor and forward through all child follow-ups).
 */
export function getSessionMessages(taskId: string, maxMessages = 30): TaskRecord[] {
	const ancestors = getThreadChain(taskId, maxMessages);
	if (ancestors.length === 0) return [];
	const root = ancestors[0];

	const db = initSqliteDb();
	if (db) {
		const result: TaskRecord[] = [root];
		const visited = new Set<string>([root.id]);
		const queue: string[] = [root.id];

		while (queue.length > 0 && result.length < maxMessages) {
			const pid = queue.shift()!;
			const children = db
				.prepare('SELECT * FROM tasks WHERE parent_task_id = ? ORDER BY timestamp ASC')
				.all(pid) as any[];
			for (const row of children) {
				if (visited.has(row.id) || result.length >= maxMessages) continue;
				visited.add(row.id);
				const rec = rowToRecord(row, false);
				result.push(rec);
				queue.push(rec.id);
			}
		}
		return result.sort((a, b) => a.timestamp - b.timestamp);
	}

	// JSON fallback
	const all = loadJsonHistory();
	const result: TaskRecord[] = [root];
	const visited = new Set<string>([root.id]);
	let added = true;
	while (added && result.length < maxMessages) {
		added = false;
		for (const item of all) {
			if (item.parentTaskId && visited.has(item.parentTaskId) && !visited.has(item.id)) {
				visited.add(item.id);
				result.push(item);
				added = true;
			}
		}
	}
	return result.sort((a, b) => a.timestamp - b.timestamp);
}

function buildSafeFtsQuery(raw: string): string {
	const tokens = raw
		.trim()
		.replace(/["'*^(){}[\]:]/g, ' ')
		.split(/\s+/)
		.filter((t) => t.length >= 1)
		.slice(0, 8);
	if (tokens.length === 0) return '';
	return tokens.map((t) => `"${t}"*`).join(' AND ');
}

export function searchHistory(opts: HistoryQueryOptions = {}): { items: TaskRecord[]; total: number; engine: 'sqlite' | 'json' } {
	const limit = Math.min(Math.max(opts.limit || 60, 1), 200);
	const offset = Math.max(opts.offset || 0, 0);
	const summaryOnly = opts.summaryOnly ?? true;
	const db = initSqliteDb();

	if (db) {
		const whereClauses: string[] = [];
		const params: any[] = [];
		const ftsQuery = opts.query ? buildSafeFtsQuery(opts.query) : '';

		if (opts.workspace && opts.workspace !== 'all') {
			whereClauses.push('t.workspace = ?');
			params.push(opts.workspace);
		}
		if (opts.provider && opts.provider !== 'all') {
			whereClauses.push('LOWER(t.provider) LIKE ?');
			params.push(`%${opts.provider.toLowerCase()}%`);
		}
		if (opts.mode && opts.mode !== 'all') {
			whereClauses.push('t.mode = ?');
			params.push(opts.mode);
		}

		let sqlFrom = 'FROM tasks t';
		if (ftsQuery) {
			sqlFrom = 'FROM tasks t INNER JOIN tasks_fts f ON f.id = t.id';
			whereClauses.push('tasks_fts MATCH ?');
			params.push(ftsQuery);
		}

		const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';
		try {
			const totalRow = db.prepare(`SELECT COUNT(*) as cnt ${sqlFrom} ${whereSql}`).get(...params) as { cnt: number };
			const rows = db
				.prepare(`SELECT t.* ${sqlFrom} ${whereSql} ORDER BY t.timestamp DESC LIMIT ? OFFSET ?`)
				.all(...params, limit, offset);
			return {
				items: rows.map((r: any) => rowToRecord(r, summaryOnly)),
				total: totalRow?.cnt || 0,
				engine: 'sqlite'
			};
		} catch {
			// Fallback to LIKE if FTS5 syntax fails on unusual characters
			const likeWhere: string[] = [];
			const likeParams: any[] = [];
			if (opts.query?.trim()) {
				const q = `%${opts.query.trim().toLowerCase()}%`;
				likeWhere.push('(LOWER(prompt) LIKE ? OR LOWER(workspace) LIKE ? OR LOWER(provider) LIKE ? OR LOWER(logs) LIKE ?)');
				likeParams.push(q, q, q, q);
			}
			if (opts.workspace && opts.workspace !== 'all') {
				likeWhere.push('workspace = ?');
				likeParams.push(opts.workspace);
			}
			if (opts.mode && opts.mode !== 'all') {
				likeWhere.push('mode = ?');
				likeParams.push(opts.mode);
			}
			const w = likeWhere.length > 0 ? `WHERE ${likeWhere.join(' AND ')}` : '';
			const totalRow = db.prepare(`SELECT COUNT(*) as cnt FROM tasks ${w}`).get(...likeParams) as { cnt: number };
			const rows = db
				.prepare(`SELECT * FROM tasks ${w} ORDER BY timestamp DESC LIMIT ? OFFSET ?`)
				.all(...likeParams, limit, offset);
			return {
				items: rows.map((r: any) => rowToRecord(r, summaryOnly)),
				total: totalRow?.cnt || 0,
				engine: 'sqlite'
			};
		}
	}

	// JSON fallback
	let items = loadJsonHistory();
	if (opts.workspace && opts.workspace !== 'all') {
		items = items.filter((h) => h.workspace === opts.workspace);
	}
	if (opts.provider && opts.provider !== 'all') {
		const p = opts.provider.toLowerCase();
		items = items.filter((h) => (h.provider || '').toLowerCase().includes(p));
	}
	if (opts.mode && opts.mode !== 'all') {
		items = items.filter((h) => h.mode === opts.mode);
	}
	if (opts.query?.trim()) {
		const q = opts.query.trim().toLowerCase();
		items = items.filter(
			(h) =>
				(h.prompt || '').toLowerCase().includes(q) ||
				(h.workspace || '').toLowerCase().includes(q) ||
				(h.provider || '').toLowerCase().includes(q) ||
				(h.logs || '').toLowerCase().includes(q)
		);
	}
	const total = items.length;
	const sliced = items.slice(offset, offset + limit);
	return {
		items: summaryOnly ? sliced.map((t) => ({ ...t, diff: '', logs: '' })) : sliced,
		total,
		engine: 'json'
	};
}

export function getUsageAnalytics(days = 14): UsageAnalytics {
	const db = initSqliteDb();
	const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;

	if (db) {
		const totals = db
			.prepare(
				`SELECT
					COUNT(*) as totalTasks,
					SUM(CASE WHEN LOWER(status) LIKE '%fail%' OR LOWER(status) LIKE '%error%' THEN 1 ELSE 0 END) as failedTasks,
					SUM(CASE WHEN LOWER(status) LIKE '%cancel%' THEN 1 ELSE 0 END) as cancelledTasks,
					COALESCE(SUM(total_tokens), 0) as totalTokens,
					COALESCE(SUM(net_tokens), 0) as netTokens,
					COALESCE(AVG(CASE WHEN duration_ms IS NOT NULL AND duration_ms > 0 THEN duration_ms END), 0) as avgDurationMs
				FROM tasks`
			)
			.get() as any;

		const byProviderRows = db
			.prepare(
				`SELECT
					provider,
					COUNT(*) as count,
					COALESCE(SUM(total_tokens), 0) as totalTokens,
					COALESCE(AVG(CASE WHEN duration_ms IS NOT NULL AND duration_ms > 0 THEN duration_ms END), 0) as avgDurationMs
				FROM tasks
				GROUP BY provider
				ORDER BY count DESC
				LIMIT 10`
			)
			.all() as any[];

		const byDayRows = db
			.prepare(
				`SELECT
					SUBSTR(date, 1, 10) as day,
					COUNT(*) as count,
					COALESCE(SUM(total_tokens), 0) as tokens
				FROM tasks
				WHERE timestamp >= ?
				GROUP BY SUBSTR(date, 1, 10)
				ORDER BY day ASC`
			)
			.all(cutoff) as any[];

		const totalTasks = Number(totals?.totalTasks || 0);
		const failedTasks = Number(totals?.failedTasks || 0);
		const cancelledTasks = Number(totals?.cancelledTasks || 0);

		return {
			totalTasks,
			completedTasks: Math.max(0, totalTasks - failedTasks - cancelledTasks),
			failedTasks,
			cancelledTasks,
			totalTokens: Number(totals?.totalTokens || 0),
			netTokens: Number(totals?.netTokens || 0),
			avgDurationMs: Math.round(Number(totals?.avgDurationMs || 0)),
			byProvider: byProviderRows.map((r) => ({
				provider: r.provider,
				count: Number(r.count || 0),
				totalTokens: Number(r.totalTokens || 0),
				avgDurationMs: Math.round(Number(r.avgDurationMs || 0))
			})),
			byDay: byDayRows.map((r) => ({
				day: r.day,
				count: Number(r.count || 0),
				tokens: Number(r.tokens || 0)
			})),
			storageEngine: 'sqlite'
		};
	}

	// JSON fallback analytics
	const all = loadJsonHistory();
	let failedTasks = 0;
	let cancelledTasks = 0;
	let totalTokens = 0;
	let netTokens = 0;
	let durSum = 0;
	let durCount = 0;
	const provMap = new Map<string, { count: number; totalTokens: number; durSum: number; durCount: number }>();
	const dayMap = new Map<string, { count: number; tokens: number }>();

	for (const t of all) {
		const st = (t.status || '').toLowerCase();
		if (st.includes('fail') || st.includes('error')) failedTasks++;
		else if (st.includes('cancel')) cancelledTasks++;

		const tok = t.tokens?.total_tokens || 0;
		const net = t.tokens?.net_tokens ?? Math.max(0, tok - (t.tokens?.cached_input_tokens || 0));
		totalTokens += tok;
		netTokens += net;
		if (t.durationMs && t.durationMs > 0) {
			durSum += t.durationMs;
			durCount++;
		}

		const p = provMap.get(t.provider) || { count: 0, totalTokens: 0, durSum: 0, durCount: 0 };
		p.count++;
		p.totalTokens += tok;
		if (t.durationMs && t.durationMs > 0) {
			p.durSum += t.durationMs;
			p.durCount++;
		}
		provMap.set(t.provider, p);

		if (t.timestamp >= cutoff) {
			const day = (t.date || new Date(t.timestamp).toISOString()).slice(0, 10);
			const d = dayMap.get(day) || { count: 0, tokens: 0 };
			d.count++;
			d.tokens += tok;
			dayMap.set(day, d);
		}
	}

	return {
		totalTasks: all.length,
		completedTasks: Math.max(0, all.length - failedTasks - cancelledTasks),
		failedTasks,
		cancelledTasks,
		totalTokens,
		netTokens,
		avgDurationMs: durCount > 0 ? Math.round(durSum / durCount) : 0,
		byProvider: [...provMap.entries()].map(([provider, v]) => ({
			provider,
			count: v.count,
			totalTokens: v.totalTokens,
			avgDurationMs: v.durCount > 0 ? Math.round(v.durSum / v.durCount) : 0
		})),
		byDay: [...dayMap.entries()]
			.sort((a, b) => a[0].localeCompare(b[0]))
			.map(([day, v]) => ({ day, count: v.count, tokens: v.tokens })),
		storageEngine: 'json'
	};
}

export function saveHistory(records: TaskRecord[]) {
	const db = initSqliteDb();
	if (db) {
		for (const rec of records) {
			if (rec && rec.id) upsertTaskInDb(db, rec);
		}
		return;
	}
	saveJsonHistory(records);
}

export function saveTaskToHistory(
	task: Omit<TaskRecord, 'id' | 'timestamp' | 'date'> & { id?: string; timestamp?: number; date?: string }
): TaskRecord {
	const now = Date.now();
	const record: TaskRecord = {
		id: task.id || `task_${now}_${Math.random().toString(36).substring(2, 7)}`,
		timestamp: task.timestamp || now,
		date: task.date || new Date(now).toISOString(),
		workspace: task.workspace || 'auto-temp',
		provider: task.provider || 'Codex (gpt-6.1-sol)',
		prompt: task.prompt || '',
		branch: task.branch || 'main',
		status: task.status || 'Clean',
		diff: task.diff || '',
		logs: task.logs || '',
		answer: task.answer,
		tokens: task.tokens,
		mode: task.mode || 'single',
		codex: task.codex,
		deepseek: task.deepseek,
		consensus: task.consensus,
		testEvidence: task.testEvidence,
		parentTaskId: task.parentTaskId,
		durationMs: task.durationMs,
		jobStatus: task.jobStatus,
		generatedImages: task.generatedImages,
		attachments: task.attachments
	};

	const db = initSqliteDb();
	if (db) {
		upsertTaskInDb(db, record);
		if (process.env.BRIDGE_DB_PATH !== ':memory:') {
			try { recordTokenMetrics(record); } catch {}
		}
		return record;
	}

	const history = loadJsonHistory();
	history.unshift(record);
	if (history.length > 500) history.length = 500;
	saveJsonHistory(history);
	if (process.env.BRIDGE_DB_PATH !== ':memory:') {
		try { recordTokenMetrics(record); } catch {}
	}
	return record;
}

function getCodexSessionFiles(dir: string): string[] {
	let files: string[] = [];
	try {
		if (!fs.existsSync(dir)) return files;
		const entries = fs.readdirSync(dir, { withFileTypes: true });
		for (const entry of entries) {
			const full = path.join(dir, entry.name);
			if (entry.isDirectory()) {
				files = files.concat(getCodexSessionFiles(full));
			} else if (entry.name.endsWith('.jsonl')) {
				files.push(full);
			}
		}
	} catch {}
	return files;
}

export function scanAndSyncCodexSessions(): TaskRecord[] {
	const sessionFiles = getCodexSessionFiles(SESSIONS_BASE);
	sessionFiles.sort((a, b) => {
		try {
			return fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs;
		} catch {
			return 0;
		}
	});

	for (const file of sessionFiles.slice(0, 80)) {
		const basename = path.basename(file, '.jsonl');
		const fileId = `codex_${basename}`;

		const existing = getTaskById(fileId);
		if (existing) {
			const isDummy =
				!existing.prompt ||
				existing.prompt.startsWith('Session ') ||
				!existing.logs ||
				existing.logs.startsWith('Session file:');
			if (!isDummy) continue;
		}

		try {
			const stat = fs.statSync(file);
			const lines = fs.readFileSync(file, 'utf8').split('\n');

			let cwd = envConfig.workspacesDir;
			let prompt = '';
			let reply = '';
			let tokens = { total_tokens: 0, input_tokens: 0, cached_input_tokens: 0, output_tokens: 0 };
			const thoughtLines: string[] = [];
			let fileTimestamp = stat.mtimeMs;

			for (const line of lines) {
				if (!line.trim()) continue;
				try {
					const obj = JSON.parse(line);
					if (obj.timestamp) {
						const ts = new Date(obj.timestamp).getTime();
						if (!isNaN(ts)) fileTimestamp = ts;
					}
					if (obj.type === 'session_meta' && obj.payload?.cwd) {
						cwd = obj.payload.cwd;
					}
					if (cwd && cwd.includes('.worktrees')) {
						prompt = '';
						break;
					}
					if (
						obj.type === 'event_msg' &&
						obj.payload?.type === 'item_completed' &&
						obj.payload?.item?.type === 'UserMessage'
					) {
						const contents = obj.payload.item.content || [];
						prompt = contents.map((c: any) => c.text || '').join(' ').trim();
					}
					if (
						obj.type === 'event_msg' &&
						obj.payload?.type === 'item_completed' &&
						obj.payload?.item?.type === 'AgentMessage'
					) {
						const contents = obj.payload.item.content || [];
						const txt = contents.map((c: any) => c.text || '').join(' ').trim();
						if (txt) thoughtLines.push(txt);
					}
					if (obj.type === 'event_msg' && obj.payload?.type === 'task_complete') {
						reply = obj.payload.last_agent_message || '';
					}
					if (obj.payload?.info?.total_token_usage) {
						tokens = obj.payload.info.total_token_usage;
					} else if (obj.payload?.usage) {
						tokens = obj.payload.usage;
					}
				} catch {}
			}

			if (cwd && cwd.includes('.worktrees')) continue;
			if (!prompt) prompt = `Session ${basename.substring(0, 19)}`;

			const wsName = path.basename(cwd) || 'Android-Tv';
			let logsText = '';
			if (reply) {
				logsText = thoughtLines.length > 0 ? `${thoughtLines.join('\n\n')}\n\n${reply}` : reply;
			} else if (thoughtLines.length > 0) {
				logsText = thoughtLines.join('\n\n');
			} else {
				logsText = `Session file: ${path.basename(file)}`;
			}

			saveTaskToHistory({
				id: fileId,
				timestamp: fileTimestamp,
				date: new Date(fileTimestamp).toISOString(),
				workspace: wsName,
				provider: (() => { try { return envConfig.codexModelLabel; } catch { return 'Codex (gpt-6.1-sol)'; } })(),
				prompt,
				branch: 'main',
				status: reply ? 'Completed' : 'Archived session',
				diff: reply ? `// Last Agent Response:\n${reply}` : '(No diff recorded for past CLI session)',
				logs: logsText,
				tokens,
				mode: 'single'
			});
		} catch (e) {
			console.error(`Error parsing session file ${file}:`, e);
		}
	}

	return loadExistingHistory(100);
}
