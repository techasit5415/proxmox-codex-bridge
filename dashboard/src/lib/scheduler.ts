import fs from 'fs';
import path from 'path';
import { envConfig } from './env';
import { getSharedSqliteDb } from './db';

export interface ScheduledJob {
	id: string;
	name: string;
	prompt: string;
	provider: string;
	workspace: string;
	cronExpr: string;
	enabled: boolean;
	createdAt: number;
	lastRunAt?: number;
	lastRunMinuteKey?: string;
	lastTaskId?: string;
	lastError?: string;
}

function getScheduleFilePath(): string {
	const dir = path.dirname(envConfig.historyFile);
	return path.join(dir, 'schedules.json');
}

function matchField(field: string, value: number, min: number, max: number): boolean {
	const trimmed = field.trim();
	if (!trimmed || trimmed === '*') return true;

	for (const part of trimmed.split(',')) {
		const token = part.trim();
		if (!token) continue;

		// Step syntax: */n or a-b/n
		if (token.includes('/')) {
			const [rangePart, stepStr] = token.split('/');
			const step = parseInt(stepStr, 10);
			if (!Number.isFinite(step) || step <= 0) continue;

			let start = min;
			let end = max;
			if (rangePart && rangePart !== '*') {
				if (rangePart.includes('-')) {
					const [a, b] = rangePart.split('-').map((n) => parseInt(n, 10));
					if (Number.isFinite(a) && Number.isFinite(b)) {
						start = a;
						end = b;
					}
				} else {
					const a = parseInt(rangePart, 10);
					if (Number.isFinite(a)) start = a;
				}
			}
			if (value >= start && value <= end && (value - start) % step === 0) {
				return true;
			}
			continue;
		}

		// Range syntax: a-b
		if (token.includes('-')) {
			const [a, b] = token.split('-').map((n) => parseInt(n, 10));
			if (Number.isFinite(a) && Number.isFinite(b) && value >= a && value <= b) {
				return true;
			}
			continue;
		}

		// Single number
		const num = parseInt(token, 10);
		if (Number.isFinite(num) && num === value) {
			return true;
		}
	}

	return false;
}

/**
 * Validates and evaluates a standard 5-field cron expression:
 * `minute hour day-of-month month day-of-week` (0=Sunday..6=Saturday).
 */
export function isValidCronExpression(expr: string): boolean {
	if (!expr || typeof expr !== 'string') return false;
	const parts = expr.trim().split(/\s+/);
	if (parts.length !== 5) return false;
	const tokenRegex = /^(\*|\d+(-\d+)?)(\/\d+)?(,(\*|\d+(-\d+)?)(\/\d+)?)*$/;
	return parts.every((p) => tokenRegex.test(p));
}

export function matchesCronExpression(expr: string, date: Date): boolean {
	if (!isValidCronExpression(expr)) return false;
	const [minF, hourF, domF, monF, dowF] = expr.trim().split(/\s+/);
	return (
		matchField(minF, date.getMinutes(), 0, 59) &&
		matchField(hourF, date.getHours(), 0, 23) &&
		matchField(domF, date.getDate(), 1, 31) &&
		matchField(monF, date.getMonth() + 1, 1, 12) &&
		matchField(dowF, date.getDay(), 0, 6)
	);
}

function rowToScheduledJob(row: any): ScheduledJob {
	return {
		id: String(row.id),
		name: String(row.name),
		prompt: String(row.prompt),
		provider: String(row.provider),
		workspace: String(row.workspace),
		cronExpr: String(row.cron_expr),
		enabled: Boolean(row.enabled),
		createdAt: Number(row.created_at),
		lastRunAt: row.last_run_at ? Number(row.last_run_at) : undefined,
		lastRunMinuteKey: row.last_run_minute_key || undefined,
		lastTaskId: row.last_task_id || undefined,
		lastError: row.last_error || undefined
	};
}

let migratedSchedulesJson = false;

export function listScheduledJobs(): ScheduledJob[] {
	const db = getSharedSqliteDb();
	if (db) {
		try {
			const rows = db.prepare('SELECT * FROM scheduled_jobs ORDER BY created_at DESC').all();
			if (rows.length === 0 && !migratedSchedulesJson) {
				migratedSchedulesJson = true;
				const legacyFile = getScheduleFilePath();
				if (fs.existsSync(legacyFile)) {
					const parsed = JSON.parse(fs.readFileSync(legacyFile, 'utf8'));
					if (Array.isArray(parsed) && parsed.length > 0) {
						saveScheduledJobs(parsed);
						return parsed;
					}
				}
			}
			return rows.map(rowToScheduledJob);
		} catch {}
	}
	try {
		const file = getScheduleFilePath();
		if (!fs.existsSync(file)) return [];
		const raw = fs.readFileSync(file, 'utf8');
		const parsed = JSON.parse(raw);
		return Array.isArray(parsed) ? parsed : [];
	} catch {
		return [];
	}
}

function saveScheduledJobs(jobs: ScheduledJob[]): void {
	const db = getSharedSqliteDb();
	if (db) {
		try {
			db.exec('BEGIN');
			db.exec('DELETE FROM scheduled_jobs');
			const stmt = db.prepare(`
				INSERT INTO scheduled_jobs
				(id, name, prompt, provider, workspace, cron_expr, enabled, created_at, last_run_at, last_run_minute_key, last_task_id, last_error)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
			`);
			for (const j of jobs) {
				stmt.run(
					j.id,
					j.name,
					j.prompt,
					j.provider,
					j.workspace,
					j.cronExpr,
					j.enabled ? 1 : 0,
					j.createdAt,
					j.lastRunAt ?? null,
					j.lastRunMinuteKey ?? null,
					j.lastTaskId ?? null,
					j.lastError ?? null
				);
			}
			db.exec('COMMIT');
			return;
		} catch {
			try {
				db.exec('ROLLBACK');
			} catch {}
		}
	}
	const file = getScheduleFilePath();
	fs.mkdirSync(path.dirname(file), { recursive: true });
	const tmp = `${file}.tmp`;
	fs.writeFileSync(tmp, JSON.stringify(jobs, null, 2), 'utf8');
	fs.renameSync(tmp, file);
}

export function createScheduledJob(input: {
	name: string;
	prompt: string;
	provider?: string;
	workspace?: string;
	cronExpr: string;
	enabled?: boolean;
}): ScheduledJob {
	if (!input.name?.trim()) throw new Error('Schedule name is required');
	if (!input.prompt?.trim()) throw new Error('Prompt is required');
	if (!isValidCronExpression(input.cronExpr)) {
		throw new Error('Invalid 5-field cron expression (e.g. "0 9 * * *" or "*/30 * * * *")');
	}

	const jobs = listScheduledJobs();
	const job: ScheduledJob = {
		id: `sched_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
		name: input.name.trim(),
		prompt: input.prompt.trim(),
		provider: (input.provider || 'codex').trim(),
		workspace: (input.workspace || 'auto-temp').trim() || 'auto-temp',
		cronExpr: input.cronExpr.trim(),
		enabled: input.enabled !== false,
		createdAt: Date.now()
	};
	jobs.unshift(job);
	saveScheduledJobs(jobs);
	return job;
}

export function updateScheduledJob(
	id: string,
	patch: Partial<Pick<ScheduledJob, 'name' | 'prompt' | 'provider' | 'workspace' | 'cronExpr' | 'enabled'>>
): ScheduledJob | null {
	const jobs = listScheduledJobs();
	const idx = jobs.findIndex((j) => j.id === id);
	if (idx === -1) return null;

	if (patch.cronExpr !== undefined && !isValidCronExpression(patch.cronExpr)) {
		throw new Error('Invalid 5-field cron expression');
	}

	jobs[idx] = {
		...jobs[idx],
		...patch
	};
	saveScheduledJobs(jobs);
	return jobs[idx];
}

export function deleteScheduledJob(id: string): boolean {
	const jobs = listScheduledJobs();
	const next = jobs.filter((j) => j.id !== id);
	if (next.length === jobs.length) return false;
	saveScheduledJobs(next);
	return true;
}

export async function triggerScheduledJob(id: string): Promise<{ job: ScheduledJob; taskId: string }> {
	const jobs = listScheduledJobs();
	const idx = jobs.findIndex((j) => j.id === id);
	if (idx === -1) throw new Error('Scheduled job not found');

	const target = jobs[idx];
	const now = new Date();
	const minuteKey = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}-${now.getHours()}-${now.getMinutes()}`;

	try {
		const { enqueueTask } = await import('./queue');
		const queued = await enqueueTask({
			workspace: target.workspace || 'auto-temp',
			prompt: target.prompt,
			provider: target.provider || 'codex'
		});
		jobs[idx] = {
			...target,
			lastRunAt: Date.now(),
			lastRunMinuteKey: minuteKey,
			lastTaskId: queued.id,
			lastError: undefined
		};
		saveScheduledJobs(jobs);
		return { job: jobs[idx], taskId: queued.id };
	} catch (err: any) {
		jobs[idx] = {
			...target,
			lastRunAt: Date.now(),
			lastRunMinuteKey: minuteKey,
			lastError: err?.message || String(err)
		};
		saveScheduledJobs(jobs);
		throw err;
	}
}

let schedulerTimer: ReturnType<typeof setInterval> | null = null;

export function startScheduler(): void {
	if (schedulerTimer) return;
	schedulerTimer = setInterval(async () => {
		const now = new Date();
		const minuteKey = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}-${now.getHours()}-${now.getMinutes()}`;
		const jobs = listScheduledJobs();
		for (const job of jobs) {
			if (!job.enabled) continue;
			if (job.lastRunMinuteKey === minuteKey) continue;
			if (matchesCronExpression(job.cronExpr, now)) {
				try {
					console.log(`[Scheduler] Triggering job "${job.name}" (${job.cronExpr})`);
					await triggerScheduledJob(job.id);
				} catch (err: any) {
					console.error(`[Scheduler] Failed job "${job.name}":`, err?.message || err);
				}
			}
		}
	}, 30_000);
	schedulerTimer.unref?.();
	console.log('[Scheduler] Cron Agent Scheduler started (30s tick).');
}
