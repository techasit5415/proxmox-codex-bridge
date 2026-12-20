import { exec } from 'child_process';
import util from 'util';
import path from 'path';
import fs from 'fs';
import { sanitizeForApi } from './web';

const execAsync = util.promisify(exec);

export const WORKSPACES_DIR = process.env.WORKSPACES_DIR || '/opt/agent-bridge/workspaces';

/**
 * Validates and resolves a workspace name within WORKSPACES_DIR.
 * Prevents Directory Traversal, root access, and sibling prefix attacks.
 */
export function resolveSafeWorkspace(workspaceName: string, baseDir = WORKSPACES_DIR): string {
	if (!workspaceName || typeof workspaceName !== 'string') {
		throw new Error('Workspace name is required');
	}
	const cleanName = workspaceName.trim();
	if (cleanName === '' || cleanName === '.' || cleanName === '..') {
		throw new Error('Invalid workspace name: cannot be root or dot directory');
	}
	if (cleanName.includes('/') || cleanName.includes('\\')) {
		throw new Error('Invalid workspace name: directory separators are forbidden');
	}

	const root = path.resolve(baseDir);
	const target = path.resolve(root, cleanName);
	const rel = path.relative(root, target);

	if (
		rel === '' ||
		rel === '..' ||
		rel.startsWith(`..${path.sep}`) ||
		rel.startsWith('../') ||
		path.isAbsolute(rel)
	) {
		throw new Error('Forbidden workspace path: directory traversal detected');
	}

	// Symlink containment check: if path exists on disk, ensure canonical realpath is within root
	if (fs.existsSync(target)) {
		try {
			const realRoot = fs.realpathSync(root);
			const realTarget = fs.realpathSync(target);
			const realRel = path.relative(realRoot, realTarget);
			if (
				realRel === '' ||
				realRel === '..' ||
				realRel.startsWith(`..${path.sep}`) ||
				realRel.startsWith('../') ||
				path.isAbsolute(realRel)
			) {
				throw new Error('Forbidden workspace path: symlink escape detected');
			}
		} catch (err: any) {
			if (err.message.includes('Forbidden workspace path')) throw err;
			throw new Error(`Workspace path validation error: ${err.message}`);
		}
	}

	return target;
}

/**
 * Generates a sanitized environment object for child processes (Codex CLI, tests, git).
 * Prevents leaking host secrets, BRIDGE_API_KEY, DISCORD_WEBHOOK_URL, SSH keys/agents, and API tokens.
 */
export function getSanitizedEnv(): NodeJS.ProcessEnv {
	const allowedKeys = [
		'PATH', 'HOME', 'USER', 'LANG', 'LC_ALL', 'TERM', 'SHELL', 'TMPDIR',
		'NODE_PATH', 'PYTHONPATH'
	];
	const safeEnv: NodeJS.ProcessEnv = {
		LANG: 'C.UTF-8',
		LC_ALL: 'C.UTF-8'
	};
	for (const key of allowedKeys) {
		if (process.env[key] !== undefined) {
			safeEnv[key] = process.env[key];
		}
	}
	return safeEnv;
}

/**
 * Checks whether a workspace directory is just an empty or auto-generated scratch workspace.
 */
export function isScratchWorkspace(dir: string): boolean {
	if (!fs.existsSync(dir)) return true;
	try {
		const entries = fs.readdirSync(dir).filter(e => e !== '.git' && e !== '.worktrees');
		if (entries.length === 0) return true;
		if (entries.length === 1 && entries[0] === 'README.md') {
			const content = fs.readFileSync(path.join(dir, 'README.md'), 'utf8');
			if (content.includes('Automated scratch workspace created for prompt')) {
				return true;
			}
		}
		return false;
	} catch {
		return false;
	}
}

/**
 * Safely reads a file inside runDir for DeepSeek's [TOOL:READ_FILE] agent capability.
 * Enforces path containment and realpath symlink checks.
 */
export function safeReadWorkspaceFile(runDir: string, relFilePath: string, maxChars = 4500): string {
	const rawInput = typeof relFilePath === 'string' ? relFilePath : '';
	const cleanRel = rawInput.trim().replace(/^['"`]+|['"`]+$/g, '').replace(/^\/+/, '') || '.';
	const root = path.resolve(runDir);
	const target = path.resolve(root, cleanRel);
	const rel = path.relative(root, target);

	if (rel === '..' || rel.startsWith(`..${path.sep}`) || rel.startsWith('../') || path.isAbsolute(rel)) {
		return `[Error: Access denied — path '${cleanRel}' is outside workspace]`;
	}
	if (!fs.existsSync(target)) {
		return `[Error: File '${cleanRel}' does not exist in workspace]`;
	}
	try {
		const realRoot = fs.realpathSync(root);
		const realTarget = fs.realpathSync(target);
		const realRel = path.relative(realRoot, realTarget);
		if (realRel === '..' || realRel.startsWith(`..${path.sep}`) || realRel.startsWith('../') || path.isAbsolute(realRel)) {
			return `[Error: Access denied — symlink escape detected for '${cleanRel}']`;
		}
		const stat = fs.statSync(realTarget);
		if (stat.isDirectory()) {
			const entries = fs.readdirSync(realTarget).filter(e => e !== '.git' && e !== '.worktrees').slice(0, 60);
			return `Directory '${cleanRel}' contents:\n` + entries.join('\n');
		}
		const content = fs.readFileSync(realTarget, 'utf8');
		return sanitizeForApi(content, maxChars);
	} catch (e: any) {
		return `[Error reading '${cleanRel}': ${e.message}]`;
	}
}

/**
 * Builds a rich Workspace Context Snapshot (file tree + README.md + key manifest & code files)
 * so DeepSeek R1 immediately sees real repository contents without guessing.
 */
export async function buildWorkspaceSnapshot(runDir: string, maxTotalChars = 10000): Promise<string> {
	let fileList: string[] = [];
	try {
		const { stdout } = await execAsync('git ls-files', { cwd: runDir, env: getSanitizedEnv() });
		fileList = stdout.split('\n').map(f => f.trim()).filter(Boolean);
	} catch {
		try {
			fileList = fs.readdirSync(runDir).filter(f => !f.startsWith('.'));
		} catch {}
	}

	if (fileList.length === 0) return '(Empty workspace)';

	const parts: string[] = [];
	parts.push(`=== WORKSPACE FILE TREE (${fileList.length} files) ===\n${fileList.slice(0, 100).join('\n')}`);
	let usedChars = parts[0].length;

	const priorityNames = [
		'README.md', 'readme.md', 'README.txt',
		'package.json', 'requirements.txt', 'pyproject.toml', 'Cargo.toml', 'go.mod',
		'Dockerfile', 'docker-compose.yml', 'config.py', 'app.py', 'main.py',
		'src/index.ts', 'src/main.ts', 'src/app.ts', 'server.ts', 'server.mjs'
	];

	const selectedFiles: string[] = [];
	for (const pName of priorityNames) {
		if (fileList.includes(pName) && !selectedFiles.includes(pName)) {
			selectedFiles.push(pName);
		}
	}

	for (const f of fileList) {
		if (selectedFiles.length >= 9) break;
		if (selectedFiles.includes(f)) continue;
		if (
			/\.(py|ts|js|svelte|go|rs|java|kt)$/i.test(f) &&
			!f.includes('test') &&
			!f.includes('node_modules') &&
			!f.endsWith('.min.js')
		) {
			selectedFiles.push(f);
		}
	}

	for (const relPath of selectedFiles) {
		if (usedChars >= maxTotalChars) break;
		const fullPath = path.join(runDir, relPath);
		try {
			if (!fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) continue;
			const raw = fs.readFileSync(fullPath, 'utf8');
			if (relPath.toLowerCase() === 'readme.md' && raw.includes('Automated scratch workspace created for prompt:')) {
				continue;
			}
			const budget = Math.min(3000, maxTotalChars - usedChars);
			if (budget < 200) break;
			const snippet = sanitizeForApi(raw, budget);
			const block = `\n--- FILE: ${relPath} ---\n${snippet}`;
			parts.push(block);
			usedChars += block.length;
		} catch {}
	}

	return parts.join('\n');
}

export function slugifyPrompt(prompt: string): string {
	const clean = (prompt || '')
		.trim()
		.toLowerCase()
		.replace(/[^\p{L}\p{M}\p{N}]+/gu, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, 35);
	const id = Math.random().toString(36).substring(2, 6);
	return `temp-${clean || 'scratch'}-${id}`;
}
