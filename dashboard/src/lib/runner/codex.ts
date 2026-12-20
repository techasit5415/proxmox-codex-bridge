import { exec, spawn } from 'child_process';
import util from 'util';
import path from 'path';
import fs from 'fs';
import { detectTaskType } from '../types';
import type { TaskResult } from '../types';
import { getSanitizedEnv, isScratchWorkspace } from './workspace';

const execAsync = util.promisify(exec);
const MAX_OUTPUT_BYTES = 10 * 1024 * 1024; // 10MB memory buffer limit

export interface CodexExecOptions {
	timeoutMs?: number;
	imagePaths?: string[];
	signal?: AbortSignal;
	onChunk?: (chunk: string) => void;
}

/**
 * Safely executes Codex CLI via direct stdin pipe without shell, with AbortSignal support,
 * process-tree termination, output buffering cap, and throttled live chunk streaming.
 */
export function execCodexWithStdin(
	runDir: string,
	prompt: string,
	timeoutMsOrOpts: number | CodexExecOptions = 15 * 60 * 1000,
	imagePathsArg: string[] = []
): Promise<{ stdout: string; stderr: string }> {
	const opts: CodexExecOptions =
		typeof timeoutMsOrOpts === 'number'
			? { timeoutMs: timeoutMsOrOpts, imagePaths: imagePathsArg }
			: timeoutMsOrOpts;

	const timeoutMs = opts.timeoutMs ?? 15 * 60 * 1000;
	const imagePaths = opts.imagePaths ?? [];
	const signal = opts.signal;
	const onChunk = opts.onChunk;

	return new Promise((resolve, reject) => {
		if (signal?.aborted) {
			return reject(new Error('Task cancelled by user'));
		}

		const args = ['exec', '--dangerously-bypass-approvals-and-sandbox', '-C', runDir];
		for (const imgPath of imagePaths) {
			if (imgPath && fs.existsSync(imgPath)) {
				args.push('-i', imgPath);
			}
		}
		args.push('-');

		const child = spawn('codex', args, {
			cwd: runDir,
			env: getSanitizedEnv(),
			shell: false,
			detached: process.platform !== 'win32'
		});

		let stdout = '';
		let stderr = '';
		let settled = false;
		let stdoutTruncated = false;
		let stderrTruncated = false;

		function killProcessGroup(sig: NodeJS.Signals) {
			if (!child.pid) return;
			try {
				if (process.platform !== 'win32') {
					process.kill(-child.pid, sig);
				} else {
					child.kill(sig);
				}
			} catch {
				try {
					child.kill(sig);
				} catch {}
			}
		}

		const onAbort = () => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			killProcessGroup('SIGTERM');
			setTimeout(() => {
				if (!child.killed) killProcessGroup('SIGKILL');
			}, 2000);
			reject(new Error('Task cancelled by user'));
		};

		if (signal) {
			signal.addEventListener('abort', onAbort, { once: true });
		}

		const cleanupListeners = () => {
			clearTimeout(timer);
			if (signal) signal.removeEventListener('abort', onAbort);
		};

		const timer = setTimeout(() => {
			if (settled) return;
			settled = true;
			cleanupListeners();
			killProcessGroup('SIGTERM');
			setTimeout(() => {
				if (!child.killed) killProcessGroup('SIGKILL');
			}, 3000);
			reject(new Error(`Codex process timed out after ${Math.round(timeoutMs / 1000)}s`));
		}, timeoutMs);

		child.stdout?.on('data', (d) => {
			const text = d.toString();
			if (stdout.length < MAX_OUTPUT_BYTES) {
				stdout += text;
				if (onChunk) onChunk(text);
			} else if (!stdoutTruncated) {
				stdoutTruncated = true;
				stdout += '\n...[stdout truncated: exceeded 10MB limit]';
			}
		});

		child.stderr?.on('data', (d) => {
			const text = d.toString();
			if (stderr.length < MAX_OUTPUT_BYTES) {
				stderr += text;
			} else if (!stderrTruncated) {
				stderrTruncated = true;
				stderr += '\n...[stderr truncated: exceeded 10MB limit]';
			}
		});

		child.on('error', (err) => {
			if (settled) return;
			settled = true;
			cleanupListeners();
			reject(err);
		});

		child.on('close', () => {
			if (settled) return;
			settled = true;
			cleanupListeners();
			resolve({ stdout, stderr });
		});

		if (child.stdin) {
			child.stdin.on('error', () => {});
			child.stdin.write(prompt);
			child.stdin.end();
		}
	});
}

export function getLatestTokenUsage() {
	const baseDir = '/root/.codex/sessions';
	if (!fs.existsSync(baseDir)) return null;

	function getFiles(dir: string): string[] {
		let files: string[] = [];
		try {
			fs.readdirSync(dir, { withFileTypes: true }).forEach((entry) => {
				const fullPath = path.join(dir, entry.name);
				if (entry.isDirectory()) files = files.concat(getFiles(fullPath));
				else if (entry.name.endsWith('.jsonl')) files.push(fullPath);
			});
		} catch {}
		return files;
	}

	const allFiles = getFiles(baseDir);
	if (allFiles.length === 0) return null;
	allFiles.sort((a, b) => {
		try {
			return fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs;
		} catch {
			return 0;
		}
	});
	const latestFile = allFiles[0];

	try {
		const lines = fs.readFileSync(latestFile, 'utf8').split('\n');
		let lastUsage: any = null;
		for (const line of lines) {
			if (!line.trim()) continue;
			try {
				const parsed = JSON.parse(line);
				const payload = parsed.payload;
				if (payload?.info?.total_token_usage) lastUsage = payload.info.total_token_usage;
				else if (payload?.token_usage) lastUsage = payload.token_usage;
			} catch {}
		}
		if (lastUsage) {
			const total = lastUsage.total_tokens || 0;
			const cached = lastUsage.cached_input_tokens || 0;
			lastUsage.net_tokens = Math.max(0, total - cached);
		}
		return lastUsage;
	} catch {
		return null;
	}
}

export async function runCodexTask(
	target: string,
	prompt: string,
	branchName: string,
	cwdOverride?: string,
	hasClonedRepo = false,
	attachmentContext = '',
	imageRelPaths: string[] = [],
	options?: {
		signal?: AbortSignal;
		onEvent?: (event: Record<string, any>) => Promise<void>;
	}
): Promise<TaskResult> {
	const runDir = cwdOverride || target;
	if (!cwdOverride) {
		try {
			await execAsync(`git checkout -b ${branchName}`, { cwd: target, env: getSanitizedEnv() });
		} catch {}
	}

	const taskType = detectTaskType(prompt);
	const hasAttachedFiles = Boolean(attachmentContext || imageRelPaths.length > 0);
	const repoAvailable = hasClonedRepo || hasAttachedFiles || !isScratchWorkspace(runDir);

	const attachmentBlock = attachmentContext
		? `\n\n=== REAL UPLOADED FILES & EXTRACTED DOCUMENT CONTENT (IN ${runDir}/attachments/) ===
Note: The user uploaded real file(s) for you to inspect. The extracted content and index are shown below, and the full unabridged files (including per-page text files \`attachments/*_pages/page_XXX.txt\` and \`attachments/*.extracted.txt\`) are right here in \`${runDir}/attachments/\`. You may read specific page files in \`attachments/\` if you need deeper page-level detail.
${attachmentContext}\n`
		: '';

	let effectivePrompt = prompt;
	if (taskType === 'general') {
		if (repoAvailable) {
			effectivePrompt = `[TASK TYPE: DOCUMENT & REPOSITORY ANALYSIS / ADVISORY CONSULTATION]
Note: The target files and/or uploaded attachments are ALREADY present directly in your current working directory (${runDir}).
TOKEN-SAVING RULES:
1. Do NOT run \`git clone\` into /tmp — the files are already right here in ${runDir}.
2. If uploaded attachments are provided below (or in \`attachments/\`), base your review and analysis directly on the real uploaded files and extracted pages.
3. Do NOT modify or create any files unless the user explicitly asked to edit files. Respond comprehensively in the requested language (e.g. Thai).
${attachmentBlock}
User Question:
${prompt}`;
		} else {
			effectivePrompt = `[TASK TYPE: GENERAL CONSULTATION / ADVISORY / PLANNING]
Note: This is a general query, planning, or advisory question (NOT a file-editing code task).
Please respond directly, thoroughly, and comprehensively to the user's question in the requested language (e.g. Thai).
Do NOT attempt to search workspace files with rg/find or edit files unless explicitly instructed.

User Question:
${prompt}`;
		}
	} else if (repoAvailable) {
		effectivePrompt = `[Workspace Note: The target repository files and any uploaded attachments (\`attachments/\`) are already present in your working directory (${runDir}). Do NOT clone into /tmp.]${attachmentBlock}\n\n${prompt}`;
	}

	const absImagePaths = imageRelPaths.map(rel => path.join(runDir, rel));

	// Throttled token streaming to SSE
	let pendingChunk = '';
	let flushTimer: NodeJS.Timeout | null = null;
	const flushStream = () => {
		if (flushTimer) {
			clearTimeout(flushTimer);
			flushTimer = null;
		}
		if (pendingChunk && options?.onEvent) {
			const chunk = pendingChunk;
			pendingChunk = '';
			options.onEvent({ type: 'token', provider: 'codex', channel: 'content', chunk }).catch(() => {});
		}
	};

	const res = await execCodexWithStdin(runDir, effectivePrompt, {
		timeoutMs: 15 * 60 * 1000,
		imagePaths: absImagePaths,
		signal: options?.signal,
		onChunk: options?.onEvent
			? (text) => {
					pendingChunk += text;
					if (!flushTimer) {
						flushTimer = setTimeout(flushStream, 120);
					}
				}
			: undefined
	});
	flushStream();

	const { stdout: diff } = await execAsync('git diff', { cwd: runDir, env: getSanitizedEnv() });
	const { stdout: status } = await execAsync('git status -s', { cwd: runDir, env: getSanitizedEnv() });
	const tokens = getLatestTokenUsage();

	return {
		provider: 'Codex (gpt-6.1-sol)',
		branch: branchName,
		status: status.trim() || 'Clean',
		diff: diff.trim() || '(No tracked files modified)',
		logs: (res.stdout + '\n' + res.stderr).trim(),
		tokens: tokens || { total_tokens: 0, input_tokens: 0, cached_input_tokens: 0, output_tokens: 0, net_tokens: 0 }
	};
}
