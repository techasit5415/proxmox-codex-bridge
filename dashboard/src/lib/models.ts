import fs from 'fs';
import type { AIModelConfig } from './types';
import { envConfig } from './env';
import { getSharedSqliteDb, encryptSecret, decryptSecret } from './db';

export function getDefaultModels(): AIModelConfig[] {
	return [
		{
			id: 'codex',
			name: envConfig.codexModelLabel,
			type: 'cli',
			badge: envConfig.codexModelLabel,
			color: 'emerald',
			active: true,
			inConsensus: true,
			isBuiltin: true
		},
		{
			id: 'deepseek',
			name: `Local GPU (${envConfig.defaultLocalModel})`,
			type: 'ollama',
			endpoint: envConfig.kmitlChatUrl,
			apiKey: 'env:KMITL_TOKEN',
			modelId: envConfig.defaultLocalModel,
			badge: envConfig.defaultLocalModel,
			color: 'violet',
			active: true,
			inConsensus: true,
			isBuiltin: true
		}
	];
}

/**
 * Secret Hygiene: supports both `env:VAR_NAME` references and AES-256-GCM `enc:v1:...`
 * encrypted secrets stored in SQLite so raw API keys are never persisted in plaintext.
 */
export function resolveModelApiKey(rawKey?: string): string {
	if (!rawKey) return '';
	const trimmed = rawKey.trim();
	if (trimmed.startsWith('env:')) {
		const varName = trimmed.slice(4).trim();
		if (/^[A-Z0-9_]+$/i.test(varName)) {
			return process.env[varName] || '';
		}
		return '';
	}
	return decryptSecret(trimmed);
}

export function maskApiKeyForClient(rawKey?: string): string {
	if (!rawKey) return '';
	const trimmed = rawKey.trim();
	if (trimmed.startsWith('env:')) {
		return trimmed; // Safe to show env var reference name (not the secret value)
	}
	const plain = decryptSecret(trimmed);
	if (!plain) return '••••••••';
	return plain.length > 8 ? `${plain.slice(0, 3)}...${plain.slice(-4)}` : '••••••••';
}

function rowToModel(row: any): AIModelConfig {
	return {
		id: String(row.id),
		name: String(row.name),
		type: row.type as AIModelConfig['type'],
		endpoint: row.endpoint || undefined,
		apiKey: row.api_key_enc || undefined,
		modelId: row.model_id || undefined,
		badge: row.badge || undefined,
		color: row.color || undefined,
		active: Boolean(row.active),
		inConsensus: Boolean(row.in_consensus),
		isBuiltin: Boolean(row.is_builtin)
	};
}

export function getModels(): AIModelConfig[] {
	const db = getSharedSqliteDb();
	if (db) {
		try {
			const rows = db.prepare('SELECT * FROM ai_models ORDER BY sort_order ASC, updated_at ASC').all();
			if (rows && rows.length > 0) {
				return rows.map(rowToModel);
			}

			// Auto-migrate legacy models.json into SQLite (encrypting any raw API keys)
			const modelsFile = envConfig.modelsFile;
			if (fs.existsSync(modelsFile)) {
				const parsed = JSON.parse(fs.readFileSync(modelsFile, 'utf8'));
				if (Array.isArray(parsed) && parsed.length > 0) {
					saveModels(parsed);
					return getModels();
				}
			}

			const defaults = getDefaultModels();
			saveModels(defaults);
			return defaults;
		} catch (e) {
			console.error('Failed to read models from SQLite:', e);
		}
	}

	// JSON fallback if node:sqlite unavailable
	const modelsFile = envConfig.modelsFile;
	try {
		if (fs.existsSync(modelsFile)) {
			const content = fs.readFileSync(modelsFile, 'utf8');
			return JSON.parse(content);
		}
	} catch (e) {
		console.error('Failed to read models.json:', e);
	}
	const defaults = getDefaultModels();
	saveModels(defaults);
	return defaults;
}

export function saveModels(models: AIModelConfig[]) {
	const sanitized = models.map((m) => {
		let keyVal = m.apiKey || '';
		if (m.id === 'deepseek' && keyVal && process.env.KMITL_TOKEN && keyVal === process.env.KMITL_TOKEN) {
			keyVal = 'env:KMITL_TOKEN';
		} else if (keyVal) {
			keyVal = encryptSecret(keyVal);
		}
		return { ...m, apiKey: keyVal || undefined };
	});

	const db = getSharedSqliteDb();
	if (db) {
		try {
			const now = Date.now();
			db.exec('BEGIN');
			db.exec('DELETE FROM ai_models');
			const stmt = db.prepare(`
				INSERT INTO ai_models
				(id, name, type, endpoint, api_key_enc, model_id, badge, color, active, in_consensus, is_builtin, sort_order, updated_at)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
			`);
			sanitized.forEach((m, idx) => {
				stmt.run(
					m.id,
					m.name,
					m.type,
					m.endpoint || null,
					m.apiKey || null,
					m.modelId || null,
					m.badge || null,
					m.color || null,
					m.active ? 1 : 0,
					m.inConsensus ? 1 : 0,
					m.isBuiltin ? 1 : 0,
					idx,
					now
				);
			});
			db.exec('COMMIT');
			return;
		} catch (e) {
			try {
				db.exec('ROLLBACK');
			} catch {}
			console.error('Failed to save models to SQLite:', e);
		}
	}

	try {
		fs.writeFileSync(envConfig.modelsFile, JSON.stringify(sanitized, null, 2), 'utf8');
	} catch (e) {
		console.error('Failed to save models.json:', e);
	}
}
