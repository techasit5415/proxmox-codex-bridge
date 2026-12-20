import fs from 'fs';
import path from 'path';
import type { AIModelConfig } from './types';

const MODELS_FILE = fs.existsSync('/opt/agent-bridge')
	? '/opt/agent-bridge/models.json'
	: path.resolve('models.json');

export const DEFAULT_MODELS: AIModelConfig[] = [
	{
		id: 'codex',
		name: 'OpenAI Codex (ChatGPT)',
		type: 'cli',
		badge: 'Codex (ChatGPT)',
		color: 'emerald',
		active: true,
		inConsensus: true,
		isBuiltin: true
	},
	{
		id: 'deepseek',
		name: 'DeepSeek R1 (14b GPU)',
		type: 'ollama',
		endpoint: 'https://aipass.cskmitl.com/api/chat',
		apiKey: 'env:KMITL_TOKEN',
		modelId: 'deepseek-r1:14b',
		badge: 'DeepSeek R1',
		color: 'violet',
		active: true,
		inConsensus: true,
		isBuiltin: true
	}
];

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
	try {
		if (fs.existsSync(MODELS_FILE)) {
			const content = fs.readFileSync(MODELS_FILE, 'utf8');
			return JSON.parse(content);
		}
	} catch (e) {
		console.error('Failed to read models.json:', e);
	}
	saveModels(DEFAULT_MODELS);
	return DEFAULT_MODELS;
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
		fs.writeFileSync(MODELS_FILE, JSON.stringify(sanitized, null, 2), 'utf8');
	} catch (e) {
		console.error('Failed to save models.json:', e);
	}
}
