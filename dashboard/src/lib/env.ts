/**
 * Central environment configuration loader.
 * No hardcoded URLs, paths, or model names in code — all values come from .env.
 */
function requireEnv(name: string): string {
	const val = process.env[name]?.trim();
	if (!val) {
		throw new Error(`Missing required environment variable: ${name} (configure it in .env)`);
	}
	return val;
}

export const envConfig = {
	get bridgeRootDir(): string {
		return requireEnv('BRIDGE_ROOT_DIR');
	},
	get workspacesDir(): string {
		return requireEnv('WORKSPACES_DIR');
	},
	get historyFile(): string {
		return requireEnv('HISTORY_FILE');
	},
	get modelsFile(): string {
		return requireEnv('MODELS_FILE');
	},
	get uploadsDir(): string {
		return requireEnv('UPLOADS_DIR');
	},
	get kmitlApiBase(): string {
		return requireEnv('KMITL_API_BASE').replace(/\/+$/, '');
	},
	get kmitlChatUrl(): string {
		return `${this.kmitlApiBase}/api/chat`;
	},
	get kmitlModelsUrl(): string {
		return `${this.kmitlApiBase}/v1/models`;
	},
	get kmitlToken(): string {
		return process.env.KMITL_TOKEN?.trim() || '';
	},
	get defaultLocalModel(): string {
		return requireEnv('DEFAULT_LOCAL_MODEL');
	},
	get codexModelLabel(): string {
		return requireEnv('CODEX_MODEL_LABEL');
	},
	get redisHost(): string {
		return requireEnv('REDIS_HOST');
	},
	get redisPort(): number {
		return Number(requireEnv('REDIS_PORT'));
	}
};
