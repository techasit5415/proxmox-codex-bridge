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
			apiKey: envConfig.kmitlToken,
			modelId: envConfig.defaultLocalModel,
			badge: envConfig.defaultLocalModel,
			color: 'violet',
			active: true,
			inConsensus: true,
			isBuiltin: true
		}
	];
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
		fs.writeFileSync(envConfig.modelsFile, JSON.stringify(models, null, 2), 'utf8');
	} catch (e) {
		console.error('Failed to save models.json:', e);
	}
}
