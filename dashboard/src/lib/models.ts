import fs from 'fs';
import type { AIModelConfig } from './types';
import { envConfig } from './env';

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
 * Secret Hygiene: supports `env:VAR_NAME` references in models.json so raw secrets
 * don't need to be persisted in plaintext on disk.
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
	return trimmed;
}

export function maskApiKeyForClient(rawKey?: string): string {
	if (!rawKey) return '';
	const trimmed = rawKey.trim();
	if (trimmed.startsWith('env:')) {
		return trimmed; // Safe to show env var reference name (not the secret value)
	}
	return trimmed.length > 8 ? `${trimmed.slice(0, 3)}...${trimmed.slice(-4)}` : '••••••••';
}

export function getModels(): AIModelConfig[] {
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
	try {
		// Prevent accidentally writing live KMITL_TOKEN back as plaintext for builtin deepseek
		const sanitized = models.map((m) => {
			if (m.id === 'deepseek' && m.apiKey && process.env.KMITL_TOKEN && m.apiKey === process.env.KMITL_TOKEN) {
				return { ...m, apiKey: 'env:KMITL_TOKEN' };
			}
			return m;
		});
		fs.writeFileSync(envConfig.modelsFile, JSON.stringify(sanitized, null, 2), 'utf8');
	} catch (e) {
		console.error('Failed to save models.json:', e);
	}
}
