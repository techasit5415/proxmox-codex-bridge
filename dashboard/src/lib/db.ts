import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { envConfig } from './env';

const require = createRequire(import.meta.url);

let sharedDb: any | null = null;
let sharedDbPath = '';

export function getSharedSqlitePath(): string {
	const base = envConfig.historyFile;
	if (base.endsWith('.json')) {
		return base.replace(/\.json$/i, '.sqlite');
	}
	return `${base}.sqlite`;
}

export function getSharedSqliteDb(): any | null {
	const dbPath = getSharedSqlitePath();
	if (sharedDb && sharedDbPath === dbPath) return sharedDb;

	try {
		const sqliteMod = require('node:sqlite');
		const DatabaseSync = sqliteMod.DatabaseSync;
		if (!DatabaseSync) return null;

		const dir = path.dirname(dbPath);
		if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

		const db = new DatabaseSync(dbPath);
		db.exec('PRAGMA journal_mode = WAL;');
		db.exec('PRAGMA synchronous = NORMAL;');
		db.exec('PRAGMA busy_timeout = 5000;');

		// Unified schema for models, schedules, and cloud quota state
		db.exec(`
			CREATE TABLE IF NOT EXISTS ai_models (
				id TEXT PRIMARY KEY,
				name TEXT NOT NULL,
				type TEXT NOT NULL,
				endpoint TEXT,
				api_key_enc TEXT,
				model_id TEXT,
				badge TEXT,
				color TEXT,
				active INTEGER NOT NULL DEFAULT 1,
				in_consensus INTEGER NOT NULL DEFAULT 0,
				is_builtin INTEGER NOT NULL DEFAULT 0,
				sort_order INTEGER NOT NULL DEFAULT 0,
				updated_at INTEGER NOT NULL
			);

			CREATE TABLE IF NOT EXISTS scheduled_jobs (
				id TEXT PRIMARY KEY,
				name TEXT NOT NULL,
				prompt TEXT NOT NULL,
				provider TEXT NOT NULL,
				workspace TEXT NOT NULL,
				cron_expr TEXT NOT NULL,
				enabled INTEGER NOT NULL DEFAULT 1,
				created_at INTEGER NOT NULL,
				last_run_at INTEGER,
				last_run_minute_key TEXT,
				last_task_id TEXT,
				last_error TEXT
			);

			CREATE TABLE IF NOT EXISTS quota_budgets (
				provider TEXT PRIMARY KEY,
				daily_budget_tokens INTEGER NOT NULL,
				updated_at INTEGER NOT NULL
			);

			CREATE TABLE IF NOT EXISTS quota_headers (
				provider TEXT PRIMARY KEY,
				remaining_tokens INTEGER NOT NULL,
				limit_tokens INTEGER NOT NULL,
				remaining_percent REAL NOT NULL,
				resets_at TEXT,
				updated_at INTEGER NOT NULL
			);
		`);

		sharedDb = db;
		sharedDbPath = dbPath;
		return db;
	} catch {
		return null;
	}
}

export function resetSharedDbForTests(): void {
	if (sharedDb) {
		try {
			sharedDb.close();
		} catch {}
	}
	sharedDb = null;
	sharedDbPath = '';
}

// --- AES-256-GCM Encryption for API Keys stored in SQLite ---

const ENC_PREFIX = 'enc:v1:';
let cachedMasterKey: Buffer | null = null;

function getMasterKey(): Buffer {
	const envSecret =
		process.env.BRIDGE_SECRET_KEY?.trim() ||
		process.env.PC_AGENT_TOKEN?.trim() ||
		process.env.BRIDGE_API_KEY?.trim() ||
		'';
	if (envSecret) {
		return crypto.createHash('sha256').update(`pve-bridge-v1:${envSecret}`).digest();
	}
	if (cachedMasterKey) return cachedMasterKey;

	const keyFile = path.join(path.dirname(getSharedSqlitePath()), 'bridge-master.key');
	try {
		if (fs.existsSync(keyFile)) {
			const hex = fs.readFileSync(keyFile, 'utf8').trim();
			if (/^[0-9a-f]{64}$/i.test(hex)) {
				cachedMasterKey = Buffer.from(hex, 'hex');
				return cachedMasterKey;
			}
		}
		fs.mkdirSync(path.dirname(keyFile), { recursive: true });
		const generated = crypto.randomBytes(32);
		fs.writeFileSync(keyFile, generated.toString('hex'), { encoding: 'utf8', mode: 0o600 });
		cachedMasterKey = generated;
		return generated;
	} catch {
		cachedMasterKey = crypto.createHash('sha256').update('pve-bridge-fallback-key').digest();
		return cachedMasterKey;
	}
}

export function encryptSecret(raw?: string): string {
	if (!raw) return '';
	const trimmed = raw.trim();
	if (!trimmed) return '';
	// Keep env: references and already-encrypted values untouched
	if (trimmed.startsWith('env:') || trimmed.startsWith(ENC_PREFIX)) return trimmed;

	const key = getMasterKey();
	const iv = crypto.randomBytes(12);
	const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
	const encrypted = Buffer.concat([cipher.update(trimmed, 'utf8'), cipher.final()]);
	const tag = cipher.getAuthTag();
	return `${ENC_PREFIX}${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptSecret(stored?: string): string {
	if (!stored) return '';
	const trimmed = stored.trim();
	if (!trimmed) return '';
	if (!trimmed.startsWith(ENC_PREFIX)) return trimmed;

	try {
		const parts = trimmed.slice(ENC_PREFIX.length).split(':');
		if (parts.length !== 3) return '';
		const iv = Buffer.from(parts[0], 'base64');
		const tag = Buffer.from(parts[1], 'base64');
		const ciphertext = Buffer.from(parts[2], 'base64');
		const decipher = crypto.createDecipheriv('aes-256-gcm', getMasterKey(), iv);
		decipher.setAuthTag(tag);
		const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
		return decrypted.toString('utf8');
	} catch {
		return '';
	}
}

export function isEncryptedSecret(value?: string): boolean {
	return Boolean(value && value.trim().startsWith(ENC_PREFIX));
}
