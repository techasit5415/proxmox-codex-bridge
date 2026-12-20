import { exec, execFile, spawn } from 'child_process';
import util from 'util';
import path from 'path';
import fs from 'fs';
import { saveTaskToHistory, getThreadChain } from './history';
import { detectTaskType, extractThoughtAndBody } from './types';
import type { AIModelConfig, TaskResult, TestEvidence, TaskJobData, TaskAttachmentMeta, TokenUsage } from './types';
import { getModels, resolveModelApiKey } from './models';
import { envConfig } from './env';
import {
	grepWorkspaceCode,
	selectPromptRelevantFiles,
	applyLocalCodeEdits,
	buildLocalCoderSystemPrompt,
	buildSelfRepairPrompt
} from './localCodeEngine';
import { registerTaskAbort, unregisterTaskAbort } from './runner/abortRegistry';
import { listPcAgents, executePcCommand } from './pcAgent';
import { recordProviderRateLimitFromHeaders } from './quotaTracker';

export {
	validateBranchName,
	getWorkspaceGitBranches,
	getWorkspaceLiveDiff,
	commitWorkspaceChanges,
	pushWorkspaceBranch,
	pullWorkspaceBranch,
	discardWorkspaceChanges,
	switchWorkspaceBranch
} from './runner/git';
export {
	registerTaskAbort,
	abortRunningTask,
	unregisterTaskAbort,
	isTaskAbortRegistered
} from './runner/abortRegistry';
export {
	sendDiscordTaskNotification,
	sendDiscordTestPing,
	isDiscordWebhookConfigured
} from './runner/discord';

const execAsync = util.promisify(exec);
const execFileAsync = util.promisify(execFile);
export const WORKSPACES_DIR = process.env.WORKSPACES_DIR || '';

/**
 * Validates and resolves a workspace name within WORKSPACES_DIR.
 * Prevents Directory Traversal, root access, and sibling prefix attacks.
 */
export function resolveSafeWorkspace(workspaceName: string): string {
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

	const root = path.resolve(envConfig.workspacesDir);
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
 * Prevents leaking host secrets, BRIDGE_API_KEY, SSH keys/agents, and API tokens to untrusted code.
 */
export function getSanitizedEnv(): NodeJS.ProcessEnv {
	// Strict allowlist: excludes SSH_AUTH_SOCK and CODEX_CONFIG_DIR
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

const MAX_OUTPUT_BYTES = 10 * 1024 * 1024; // 10MB memory buffer limit

/**
 * Safely executes Codex CLI via direct stdin pipe without writing prompt files to /tmp,
 * without invoking a shell (shell: false), with process-tree termination and output buffering cap.
 */
export function execCodexWithStdin(
	runDir: string,
	prompt: string,
	timeoutMs = 15 * 60 * 1000,
	imagePaths: string[] = [],
	jsonEvents = false,
	options?: {
		signal?: AbortSignal;
		onStdoutLine?: (line: string) => void;
	}
): Promise<{ stdout: string; stderr: string }> {
	return new Promise((resolve, reject) => {
		if (options?.signal?.aborted) {
			return reject(new Error('Task cancelled by user'));
		}

		const args = ['exec', '--dangerously-bypass-approvals-and-sandbox', '-C', runDir];
		if (jsonEvents) args.push('--json');
		for (const imgPath of imagePaths) {
			if (imgPath && fs.existsSync(imgPath)) {
				args.push('-i', imgPath);
			}
		}
		args.push('-');

		const child = spawn(
			'codex',
			args,
			{
				cwd: runDir,
				env: getSanitizedEnv(),
				shell: false,
				detached: process.platform !== 'win32'
			}
		);

		let stdout = '';
		let stderr = '';
		let lineBuf = '';
		let killed = false;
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
			} catch (e) {
				try { child.kill(sig); } catch (e2) {}
			}
		}

		const onAbort = () => {
			if (killed) return;
			killed = true;
			clearTimeout(timer);
			killProcessGroup('SIGTERM');
			setTimeout(() => {
				if (!child.killed) killProcessGroup('SIGKILL');
			}, 2000);
			reject(new Error('Task cancelled by user'));
		};

		if (options?.signal) {
			options.signal.addEventListener('abort', onAbort, { once: true });
		}

		const cleanup = () => {
			clearTimeout(timer);
			if (options?.signal) options.signal.removeEventListener('abort', onAbort);
		};

		const timer = setTimeout(() => {
			killed = true;
			cleanup();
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
			} else if (!stdoutTruncated) {
				stdoutTruncated = true;
				stdout += '\n...[stdout truncated: exceeded 10MB limit]';
			}
			if (options?.onStdoutLine) {
				lineBuf += text;
				const lines = lineBuf.split('\n');
				lineBuf = lines.pop() || '';
				for (const line of lines) {
					if (line.trim()) options.onStdoutLine(line);
				}
			}
		});

		child.stderr?.on('data', (d) => {
			if (stderr.length < MAX_OUTPUT_BYTES) {
				stderr += d.toString();
			} else if (!stderrTruncated) {
				stderrTruncated = true;
				stderr += '\n...[stderr truncated: exceeded 10MB limit]';
			}
		});

		child.on('error', (err) => {
			cleanup();
			reject(err);
		});

		child.on('close', () => {
			cleanup();
			if (options?.onStdoutLine && lineBuf.trim()) {
				options.onStdoutLine(lineBuf);
			}
			if (killed) return;
			resolve({ stdout, stderr });
		});

		if (child.stdin) {
			child.stdin.on('error', () => {});
			child.stdin.write(prompt);
			child.stdin.end();
		}
	});
}

function recordedTokens(input: number, output: number, cached = 0, measurement: TokenUsage['measurement'] = 'measured'): TokenUsage {
	return {
		input_tokens: input, output_tokens: output, cached_input_tokens: cached,
		total_tokens: input + output, net_tokens: Math.max(0, input + output - cached), measurement
	};
}

function addRecordedTokens(...parts: Array<TokenUsage | undefined>): TokenUsage {
	const available = parts.filter((part): part is TokenUsage => Boolean(part && (part.measurement === 'measured' || part.measurement === 'partial')));
	const measurement = available.length === 0 ? 'unavailable'
		: available.length === parts.length && available.every((part) => part.measurement === 'measured') ? 'measured' : 'partial';
	return recordedTokens(
		available.reduce((sum, part) => sum + part.input_tokens, 0),
		available.reduce((sum, part) => sum + part.output_tokens, 0),
		available.reduce((sum, part) => sum + part.cached_input_tokens, 0),
		measurement
	);
}

function extractImagesFromCodexEvent(event: any, runDir: string, savedFiles: string[]): void {
	if (!event || typeof event !== 'object') return;
	const outDir = path.join(runDir, 'generated_images');
	const saveBase64 = (b64Raw: string, extHint = 'png') => {
		const cleanB64 = b64Raw.includes(',') ? b64Raw.split(',').pop() || '' : b64Raw;
		if (cleanB64.length < 120) return;
		try {
			const buf = Buffer.from(cleanB64, 'base64');
			if (buf.length < 100) return;
			// Detect real image magic bytes (PNG, JPEG, WEBP, GIF)
			let ext = extHint;
			if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) ext = 'png';
			else if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) ext = 'jpg';
			else if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') ext = 'webp';
			else if (buf.subarray(0, 3).toString('ascii') === 'GIF') ext = 'gif';
			else return; // Not a valid image binary

			fs.mkdirSync(outDir, { recursive: true });
			const fname = `codex_img_${Date.now()}_${savedFiles.length + 1}.${ext}`;
			fs.writeFileSync(path.join(outDir, fname), buf);
			savedFiles.push(`generated_images/${fname}`);
		} catch {}
	};

	const copyLocalImg = (srcPath: string) => {
		try {
			if (!srcPath || !/\.(png|jpe?g|webp|gif|svg)$/i.test(srcPath)) return;
			if (!fs.existsSync(srcPath) || !fs.statSync(srcPath).isFile()) return;
			fs.mkdirSync(outDir, { recursive: true });
			const base = path.basename(srcPath);
			const dest = path.join(outDir, base);
			if (path.resolve(srcPath) !== path.resolve(dest)) {
				fs.copyFileSync(srcPath, dest);
			}
			savedFiles.push(`generated_images/${base}`);
		} catch {}
	};

	const walkObj = (node: any, parentHint = '', depth = 0) => {
		if (!node || depth > 6) return;
		if (typeof node === 'string') {
			const dataUri = node.match(/^data:image\/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=\s]+)$/i);
			if (dataUri) {
				saveBase64(dataUri[2].replace(/\s+/g, ''), dataUri[1].toLowerCase() === 'jpeg' ? 'jpg' : dataUri[1].toLowerCase());
				return;
			}
			if (
				/image|b64|result|revised|png|jpeg|webp/i.test(parentHint) &&
				node.length > 500 &&
				/^[A-Za-z0-9+/=\r\n]+$/.test(node.slice(0, 200))
			) {
				saveBase64(node.replace(/\s+/g, ''));
				return;
			}
			// Extract any absolute image file paths embedded inside command or aggregated_output (e.g. /tmp/cat.png)
			const absMatches = node.match(/(?:\/[a-zA-Z0-9._\-\/]+?\.(?:png|jpe?g|webp|gif|svg))/gi);
			if (absMatches) {
				for (const m of absMatches.slice(0, 6)) {
					copyLocalImg(m);
				}
			}
			// Also extract any relative image filenames mentioned in command/output that exist inside runDir
			const relMatches = node.match(/(?:^|[\s"'`=])([a-zA-Z0-9._\-\/]+?\.(?:png|jpe?g|webp|gif|svg))/gi);
			if (relMatches) {
				for (const raw of relMatches.slice(0, 6)) {
					const rel = raw.replace(/^[\s"'`=]+/, '');
					if (!rel.startsWith('/')) {
						const candidate = path.resolve(runDir, rel);
						if (candidate.startsWith(path.resolve(runDir))) {
							copyLocalImg(candidate);
						}
					}
				}
			}
			return;
		}
		if (Array.isArray(node)) {
			for (const el of node) walkObj(el, parentHint, depth + 1);
			return;
		}
		if (typeof node === 'object') {
			const nodeType = typeof node.type === 'string' ? node.type : '';
			const nextHint = nodeType ? `${parentHint}:${nodeType}` : parentHint;
			for (const [k, v] of Object.entries(node)) {
				walkObj(v, `${nextHint}.${k}`, depth + 1);
			}
		}
	};

	walkObj(event);
}

async function execMeteredCodex(
	runDir: string,
	prompt: string,
	timeoutMs: number,
	images: string[] = [],
	options?: {
		signal?: AbortSignal;
		onEvent?: (event: Record<string, any>) => Promise<void>;
	}
) {
	const emit = (ev: Record<string, any>) => {
		if (options?.onEvent) options.onEvent(ev).catch(() => {});
	};

	const { stdout, stderr } = await execCodexWithStdin(runDir, prompt, timeoutMs, images, true, {
		signal: options?.signal,
		onStdoutLine: options?.onEvent
			? (line) => {
					try {
						const ev = JSON.parse(line);
						const item = ev.item;
						if (ev.type === 'item.completed' && item) {
							if (item.type === 'reasoning' && item.text) {
								emit({ type: 'token', provider: 'codex', channel: 'thinking', chunk: `${item.text}\n\n` });
							} else if (item.type === 'command_execution' && item.command) {
								emit({ type: 'stage', stage: `Codex exec: ${String(item.command).slice(0, 60)}` });
								emit({ type: 'token', provider: 'codex', channel: 'thinking', chunk: `$ ${item.command}\n` });
							} else if (item.type === 'file_change' && Array.isArray(item.changes)) {
								const paths = item.changes.map((c: any) => `${c.kind || 'edit'} ${c.path}`).join(', ');
								emit({ type: 'token', provider: 'codex', channel: 'thinking', chunk: `[Files] ${paths}\n` });
							} else if (item.type === 'agent_message' && item.text) {
								emit({ type: 'token', provider: 'codex', channel: 'content', chunk: `${item.text}\n` });
							} else if (String(item.type || '').toLowerCase().includes('image')) {
								emit({ type: 'stage', stage: 'Codex generated an image...' });
								emit({ type: 'token', provider: 'codex', channel: 'thinking', chunk: `[Image Generated] (${item.type})\n` });
							}
						} else if (ev.type === 'item.started' && item?.type === 'command_execution' && item.command) {
							emit({ type: 'stage', stage: `Codex running: ${String(item.command).slice(0, 60)}...` });
						} else if (ev.type === 'item.started' && String(item?.type || '').toLowerCase().includes('image')) {
							emit({ type: 'stage', stage: 'Codex generating image...' });
						}
					} catch {}
				}
			: undefined
	});

	let answer = '';
	const usage: TokenUsage[] = [];
	const extractedImages: string[] = [];
	const eventSummaryLines: string[] = [];
	for (const line of stdout.split('\n')) {
		if (!line.trim()) continue;
		try {
			const event = JSON.parse(line);
			extractImagesFromCodexEvent(event, runDir, extractedImages);
			if (event.type === 'item.completed' && event.item?.type === 'agent_message') {
				answer = event.item.text || answer;
			} else if (event.type === 'item.completed' && event.item?.type === 'command_execution') {
				const cmd = String(event.item.command || '').slice(0, 160);
				const out = String(event.item.aggregated_output || '').trim().slice(0, 220);
				eventSummaryLines.push(`[codex:cmd] ${cmd}${out ? ` => ${out}` : ''}`);
			} else if (event.type === 'item.completed' && event.item?.type && event.item.type !== 'reasoning') {
				eventSummaryLines.push(`[codex:${event.item.type}] keys=${Object.keys(event.item).join(',')}`);
			}
			if (event.type === 'turn.completed' && Number.isFinite(event.usage?.input_tokens) && Number.isFinite(event.usage?.output_tokens)) {
				usage.push(recordedTokens(event.usage.input_tokens, event.usage.output_tokens, event.usage.cached_input_tokens || 0));
			}
		} catch {}
	}
	const metaLog = eventSummaryLines.length > 0 ? `\n\n${eventSummaryLines.join('\n')}` : '';
	return {
		answer,
		logs: [answer || stdout, stderr].filter(Boolean).join('\n').trim() + (extractedImages.length === 0 ? metaLog : ''),
		tokens: addRecordedTokens(...usage)
	};
}

export interface WorktreeContext {
	worktreePath: string;
	branchName: string;
	baseCommit: string;
}

export function sanitizeForApi(text: string, maxChars = 4000): string {
	if (!text) return '';
	let clean = text.replace(/\x1b\[[0-9;]*[a-zA-Z]/g, '')
	                .replace(/[\x00-\x08\x0B-\x0C\x0E-\x1F]/g, '');
	if (clean.length > maxChars) {
		clean = clean.slice(0, maxChars) + '\n...[truncated for token limit]';
	}
	return clean;
}

export async function prepareWorktree(repoDir: string, branchName: string, prefix: string): Promise<WorktreeContext> {
	try {
		await execAsync('git rev-parse HEAD', { cwd: repoDir });
	} catch (e) {
		await execAsync('git init && git add -A && git commit -m "init workspace" --allow-empty', { cwd: repoDir });
	}

	const { stdout: headOut } = await execAsync('git rev-parse HEAD', { cwd: repoDir });
	const baseCommit = headOut.trim();

	const excludeFile = path.join(repoDir, '.git', 'info', 'exclude');
	try {
		let excl = fs.existsSync(excludeFile) ? fs.readFileSync(excludeFile, 'utf8') : '';
		if (!excl.includes('.worktrees')) {
			fs.appendFileSync(excludeFile, '\n.worktrees\n.worktrees/**\n');
		}
	} catch (e) {}

	const worktreesBase = path.join(repoDir, '.worktrees');
	if (!fs.existsSync(worktreesBase)) {
		fs.mkdirSync(worktreesBase, { recursive: true });
	}

	const ts = Date.now();
	const rand = Math.random().toString(36).substring(2, 6);
	const worktreePath = path.join(worktreesBase, `${prefix}-${ts}-${rand}`);

	await execAsync(`git worktree add -B "${branchName}" "${worktreePath}" ${baseCommit}`, { cwd: repoDir });

	return { worktreePath, branchName, baseCommit };
}

export async function cleanupWorktree(repoDir: string, ctx: WorktreeContext, commitMsg?: string) {
	try {
		if (commitMsg && fs.existsSync(ctx.worktreePath)) {
			try {
				await execAsync(`git add -A && git commit -m "${commitMsg.replace(/"/g, '\\"')}" --allow-empty`, { cwd: ctx.worktreePath });
			} catch (e) {}
		}
	} catch (e) {}

	try {
		await execAsync(`git worktree remove --force "${ctx.worktreePath}"`, { cwd: repoDir });
	} catch (e) {
		try {
			if (fs.existsSync(ctx.worktreePath)) {
				fs.rmSync(ctx.worktreePath, { recursive: true, force: true });
			}
		} catch (err) {}
	}

	try {
		await execAsync('git worktree prune', { cwd: repoDir });
	} catch (e) {}
}

export async function runTestGate(targetDir: string): Promise<TestEvidence> {
	if (!fs.existsSync(targetDir)) {
		return { ran: false, passed: false, testCmd: 'none', output: 'Workspace does not exist', type: 'none' };
	}

	const safeEnv = getSanitizedEnv();

	try {
		// 1. package.json with test script
		const pkgPath = path.join(targetDir, 'package.json');
		if (fs.existsSync(pkgPath)) {
			try {
				const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
				if (pkg.scripts?.test && !pkg.scripts.test.includes('no test specified')) {
					const { stdout, stderr } = await execAsync('npm test', { cwd: targetDir, timeout: 45000, env: safeEnv });
					return {
						ran: true,
						passed: true,
						testCmd: 'npm test',
						type: 'test_suite',
						output: (stdout + '\n' + stderr).trim()
					};
				}
				if (pkg.scripts?.check) {
					const { stdout, stderr } = await execAsync('npm run check', { cwd: targetDir, timeout: 60000, env: safeEnv });
					return {
						ran: true,
						passed: true,
						testCmd: 'npm run check',
						type: 'syntax_check',
						output: (stdout + '\n' + stderr).trim()
					};
				}
			} catch (err: any) {
				return {
					ran: true,
					passed: false,
					testCmd: 'npm test / check',
					type: 'test_suite',
					output: (err.stdout || '') + '\n' + (err.stderr || err.message),
					error: err.message
				};
			}
		}

		// 1b. Rust Cargo.toml
		if (fs.existsSync(path.join(targetDir, 'Cargo.toml'))) {
			try {
				const { stdout, stderr } = await execAsync('cargo check', { cwd: targetDir, timeout: 60000, env: safeEnv });
				return {
					ran: true,
					passed: true,
					testCmd: 'cargo check',
					type: 'syntax_check',
					output: (stdout + '\n' + stderr).trim()
				};
			} catch (err: any) {
				return {
					ran: true,
					passed: false,
					testCmd: 'cargo check',
					type: 'syntax_check',
					output: (err.stdout || '') + '\n' + (err.stderr || err.message),
					error: err.message
				};
			}
		}

		// 1c. Go go.mod
		if (fs.existsSync(path.join(targetDir, 'go.mod'))) {
			try {
				const { stdout, stderr } = await execAsync('go test ./...', { cwd: targetDir, timeout: 60000, env: safeEnv });
				return {
					ran: true,
					passed: true,
					testCmd: 'go test ./...',
					type: 'test_suite',
					output: (stdout + '\n' + stderr).trim()
				};
			} catch (err: any) {
				return {
					ran: true,
					passed: false,
					testCmd: 'go test ./...',
					type: 'test_suite',
					output: (err.stdout || '') + '\n' + (err.stderr || err.message),
					error: err.message
				};
			}
		}

		// 2. Python pytest or unittest
		const hasPytest = fs.existsSync(path.join(targetDir, 'pytest.ini')) ||
			fs.existsSync(path.join(targetDir, 'tests')) ||
			fs.existsSync(path.join(targetDir, 'test.py'));
		if (hasPytest) {
			try {
				const pyTestCmd = fs.existsSync(path.join(targetDir, 'tests'))
					? 'pytest -q 2>/dev/null || python3 -m unittest discover -s tests -p "test*.py"'
					: 'pytest -q 2>/dev/null || python3 -m unittest discover';
				const { stdout, stderr } = await execAsync(pyTestCmd, { cwd: targetDir, timeout: 45000, env: safeEnv });
				return {
					ran: true,
					passed: true,
					testCmd: 'pytest / python3 -m unittest',
					type: 'test_suite',
					output: (stdout + '\n' + stderr).trim()
				};
			} catch (err: any) {
				return {
					ran: true,
					passed: false,
					testCmd: 'pytest / python3 -m unittest',
					type: 'test_suite',
					output: (err.stdout || '') + '\n' + (err.stderr || err.message),
					error: err.message
				};
			}
		}

		// 3. Fallback: Syntax / Lint verification on modified files
		let diffFiles = '';
		try {
			const res = await execAsync('git diff --name-only HEAD~1 2>/dev/null || git status -s', { cwd: targetDir, env: safeEnv });
			diffFiles = res.stdout;
		} catch (e) {}

		const files = diffFiles.split('\n').map(f => f.trim().replace(/^..\s+/, '')).filter(Boolean);
		const jsTsFiles = files.filter(f => f.endsWith('.js') || f.endsWith('.mjs') || f.endsWith('.cjs'));
		const pyFiles = files.filter(f => f.endsWith('.py'));

		const checkOutputs: string[] = [];
		let checkPassed = true;

		for (const f of jsTsFiles.slice(0, 10)) {
			const absF = path.join(targetDir, f);
			if (fs.existsSync(absF)) {
				try {
					await execAsync(`node --check "${absF}"`, { timeout: 10000, env: safeEnv });
					checkOutputs.push(`[OK] Syntax OK: ${f}`);
				} catch (e: any) {
					checkPassed = false;
					checkOutputs.push(`[FAIL] Syntax Error: ${f}\n${e.stderr || e.message}`);
				}
			}
		}

		for (const f of pyFiles.slice(0, 10)) {
			const absF = path.join(targetDir, f);
			if (fs.existsSync(absF)) {
				try {
					await execAsync(`python3 -m py_compile "${absF}"`, { timeout: 10000, env: safeEnv });
					checkOutputs.push(`[OK] Syntax OK: ${f}`);
				} catch (e: any) {
					checkPassed = false;
					checkOutputs.push(`[FAIL] Syntax Error: ${f}\n${e.stderr || e.message}`);
				}
			}
		}

		if (checkOutputs.length > 0) {
			return {
				ran: true,
				passed: checkPassed,
				testCmd: 'Automated Syntax Verification',
				type: 'syntax_check',
				output: checkOutputs.join('\n')
			};
		}

		return {
			ran: false,
			passed: true,
			testCmd: 'none',
			type: 'none',
			output: 'No test suite or script detected; workspace clean.'
		};
	} catch (e: any) {
		return {
			ran: false,
			passed: false,
			testCmd: 'error',
			type: 'none',
			output: e.message,
			error: e.message
		};
	}
}

/**
 * SSRF Guard: validates that a URL is a public http/https URL and does not target
 * loopback, RFC1918 private networks, link-local, or internal metadata endpoints.
 */
export function isSafePublicUrl(urlStr: string): boolean {
	try {
		const u = new URL(urlStr);
		if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
		const host = u.hostname.toLowerCase();
		if (
			host === 'localhost' ||
			host === '127.0.0.1' ||
			host === '0.0.0.0' ||
			host === '::1' ||
			host.endsWith('.local') ||
			host.endsWith('.internal') ||
			host.endsWith('.localhost') ||
			host.startsWith('10.') ||
			host.startsWith('192.168.') ||
			host.startsWith('169.254.') ||
			/^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
		) {
			return false;
		}
		return true;
	} catch {
		return false;
	}
}

/**
 * Extracts a GitHub repository URL from prompt text if present.
 */
export function extractGitHubRepoUrl(prompt: string): { cloneUrl: string; repoFullName: string } | null {
	if (!prompt) return null;
	const match = prompt.match(/https?:\/\/github\.com\/([a-zA-Z0-9_.-]+)\/([a-zA-Z0-9_.-]+?)(?:\.git|\/|\s|$|[)>\]"',;])/i);
	if (!match) return null;
	const owner = match[1];
	const repo = match[2].replace(/\.git$/i, '');
	if (!owner || !repo) return null;
	return {
		cloneUrl: `https://github.com/${owner}/${repo}.git`,
		repoFullName: `${owner}/${repo}`
	};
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
 * Automatically clones a GitHub repository referenced in the prompt into the workspace
 * if the workspace is currently an empty/auto-temp scratch workspace.
 * This allows both DeepSeek R1 and OpenAI Codex to inspect the exact same repository files locally.
 */
export async function autoCloneGitHubRepoIfNeeded(
	target: string,
	prompt: string,
	onEvent?: (event: Record<string, any>) => Promise<void>
): Promise<{ cloned: boolean; repoFullName?: string; cloneUrl?: string }> {
	const gh = extractGitHubRepoUrl(prompt);
	if (!gh) return { cloned: false };
	if (!isScratchWorkspace(target)) {
		return { cloned: true, repoFullName: gh.repoFullName, cloneUrl: gh.cloneUrl };
	}

	if (onEvent) {
		await onEvent({ type: 'stage', stage: `Fetching GitHub repository (${gh.repoFullName})...` });
	}

	const tmpClone = `/tmp/bridge-autoclone-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
	try {
		await execAsync(`git clone --depth 1 "${gh.cloneUrl}" "${tmpClone}"`, {
			timeout: 60000,
			env: getSanitizedEnv()
		});
		// Clear scratch placeholder files in target and move cloned repo in
		for (const entry of fs.readdirSync(target)) {
			fs.rmSync(path.join(target, entry), { recursive: true, force: true });
		}
		await execAsync(`cp -a "${tmpClone}/." "${target}/"`, { timeout: 30000, env: getSanitizedEnv() });
		return { cloned: true, repoFullName: gh.repoFullName, cloneUrl: gh.cloneUrl };
	} catch (e: any) {
		console.error(`[Auto-PreFetcher] Failed to clone ${gh.cloneUrl}:`, e.message);
		return { cloned: false };
	} finally {
		try {
			if (fs.existsSync(tmpClone)) fs.rmSync(tmpClone, { recursive: true, force: true });
		} catch {}
	}
}

/**
 * Fetches clean readable text/markdown from a public web URL.
 * Uses Jina Reader (r.jina.ai) for clean Markdown extraction with direct HTML fallback.
 */
export async function fetchWebPageText(url: string, maxChars = 5500): Promise<string> {
	if (!isSafePublicUrl(url)) {
		return `[Blocked URL: ${url} is not a valid public HTTP/HTTPS address]`;
	}

	// 1. Try Jina Reader for clean Markdown
	try {
		const res = await fetch(`https://r.jina.ai/${url}`, {
			headers: { 'User-Agent': 'ProxmoxCodexBridge/2.3', 'X-Return-Format': 'markdown' },
			signal: AbortSignal.timeout(12000)
		});
		if (res.ok) {
			const text = await res.text();
			if (text && text.trim().length > 80) {
				return sanitizeForApi(text.trim(), maxChars);
			}
		}
	} catch {}

	// 2. Fallback: direct HTTP fetch + HTML tag stripping
	try {
		const res = await fetch(url, {
			headers: { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) ProxmoxBridge/2.3' },
			signal: AbortSignal.timeout(10000)
		});
		if (!res.ok) {
			return `[HTTP ${res.status} fetching ${url}]`;
		}
		const html = await res.text();
		const stripped = html
			.replace(/<script[\s\S]*?<\/script>/gi, ' ')
			.replace(/<style[\s\S]*?<\/style>/gi, ' ')
			.replace(/<[^>]+>/g, ' ')
			.replace(/\s+/g, ' ')
			.trim();
		return sanitizeForApi(stripped, maxChars);
	} catch (e: any) {
		return `[Error fetching ${url}: ${e.message}]`;
	}
}

/**
 * Performs a live web search via DuckDuckGo Lite and returns top results with titles, URLs, and snippets.
 */
export async function searchWebDuckDuckGo(query: string, maxResults = 6): Promise<string> {
	if (!query || !query.trim()) return '(Empty search query)';
	try {
		const res = await fetch('https://lite.duckduckgo.com/lite/', {
			method: 'POST',
			headers: {
				'Content-Type': 'application/x-www-form-urlencoded',
				'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64; rv:128.0) Gecko/20100101 Firefox/128.0'
			},
			body: 'q=' + encodeURIComponent(query.trim()),
			signal: AbortSignal.timeout(12000)
		});
		if (!res.ok) return `[Web Search Error: HTTP ${res.status}]`;
		const html = await res.text();
		const strip = (s: string) =>
			s
				.replace(/<[^>]+>/g, '')
				.replace(/&amp;/g, '&')
				.replace(/&quot;/g, '"')
				.replace(/&#x27;/g, "'")
				.replace(/&lt;/g, '<')
				.replace(/&gt;/g, '>')
				.replace(/\s+/g, ' ')
				.trim();

		const results: string[] = [];
		const regex = /<a[^>]+href=["']([^"']+)["'][^>]+class=['"]result-link['"][^>]*>([\s\S]*?)<\/a>[\s\S]*?<td[^>]+class=['"]result-snippet['"][^>]*>([\s\S]*?)<\/td>/gi;
		let m;
		while ((m = regex.exec(html)) !== null && results.length < maxResults) {
			const href = m[1];
			const title = strip(m[2]);
			const snippet = strip(m[3]);
			if (title && href) {
				results.push(`${results.length + 1}. **${title}**\n   URL: ${href}\n   Snippet: ${snippet}`);
			}
		}
		if (results.length > 0) {
			return `Web Search Results for "${query}":\n\n` + results.join('\n\n');
		}
	} catch {}

	// Smart Multi-Source Fallback: Google News RSS (sorted newest-first) + Wikipedia Summary
	const combined: string[] = [];
	const isThai = /[\u0E00-\u0E7F]/.test(query);

	const fetchNewsRss = async (hl: string, gl: string, ceid: string) => {
		const rssUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(query.trim())}&hl=${hl}&gl=${gl}&ceid=${ceid}`;
		const rssRes = await fetch(rssUrl, {
			headers: { 'User-Agent': 'Mozilla/5.0 (compatible; ProxmoxBridge/1.0)' },
			signal: AbortSignal.timeout(9000)
		});
		if (!rssRes.ok) return [] as Array<{ title: string; link: string; pubDate: string; ts: number }>;
		const xml = await rssRes.text();
		const parsed: Array<{ title: string; link: string; pubDate: string; ts: number }> = [];
		const itemRegex = /<item>([\s\S]*?)<\/item>/gi;
		let im;
		while ((im = itemRegex.exec(xml)) !== null && parsed.length < maxResults + 4) {
			const block = im[1];
			const title = (block.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || '').replace(/<!\[CDATA\[|\]\]>/g, '').trim();
			const link = (block.match(/<link>([\s\S]*?)<\/link>/i)?.[1] || '').trim();
			const pubDate = (block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i)?.[1] || '').trim();
			const ts = pubDate ? Date.parse(pubDate) || 0 : 0;
			if (title) parsed.push({ title, link, pubDate, ts });
		}
		return parsed;
	};

	const fetchWikiSummary = async () => {
		const lang = isThai ? 'th' : 'en';
		const apiUrl = `https://${lang}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query.trim())}&srlimit=2&format=json&utf8=1`;
		const r = await fetch(apiUrl, { signal: AbortSignal.timeout(6000) });
		if (!r.ok) return [] as string[];
		const j: any = await r.json();
		const hits = Array.isArray(j?.query?.search) ? j.query.search : [];
		return hits.map((h: any) => {
			const cleanSnippet = String(h.snippet || '').replace(/<[^>]+>/g, '').trim();
			return `- [Wikipedia] **${h.title}**: ${cleanSnippet}`;
		});
	};

	const [newsRes, wikiRes] = await Promise.allSettled([
		isThai ? fetchNewsRss('th', 'TH', 'TH:th') : fetchNewsRss('en-US', 'US', 'US:en'),
		fetchWikiSummary()
	]);

	if (newsRes.status === 'fulfilled' && newsRes.value.length > 0) {
		// Sort newest first so "latest / ล่าสุด" queries always see the freshest news at #1
		const sorted = newsRes.value.sort((a, b) => b.ts - a.ts).slice(0, maxResults);
		combined.push(
			'=== LATEST NEWS (SORTED NEWEST FIRST) ===\n' +
			sorted.map((it, idx) => `${idx + 1}. **${it.title}**${it.pubDate ? ` (${it.pubDate})` : ''}\n   URL: ${it.link}`).join('\n\n')
		);
	}

	if (wikiRes.status === 'fulfilled' && wikiRes.value.length > 0) {
		combined.push('=== REFERENCE / WIKIPEDIA ===\n' + wikiRes.value.join('\n'));
	}

	if (combined.length > 0) {
		return `Smart Web Search Results for "${query}":\n\n` + combined.join('\n\n');
	}

	return `No web search results found for "${query}".`;
}

/**
 * Pre-fetches non-cloned web URLs found in the user prompt so DeepSeek can read external pages directly.
 */
export async function prefetchPromptWebUrls(
	prompt: string,
	clonedRepoFullName?: string,
	onEvent?: (event: Record<string, any>) => Promise<void>
): Promise<string> {
	if (!prompt) return '';
	const matches = prompt.match(/https?:\/\/[^\s)>\]"',;]+/gi) || [];
	const uniqueUrls = [...new Set(matches.map(u => u.replace(/[.,;!?]+$/, '')))];

	const toFetch = uniqueUrls.filter(u => {
		if (!isSafePublicUrl(u)) return false;
		// Skip the GitHub repo root URL if it was already cloned into the workspace
		if (clonedRepoFullName && u.toLowerCase().includes(clonedRepoFullName.toLowerCase())) {
			const afterRepo = u.split(new RegExp(clonedRepoFullName, 'i'))[1] || '';
			if (afterRepo === '' || afterRepo === '/' || afterRepo.toLowerCase() === '.git') {
				return false;
			}
		}
		return true;
	}).slice(0, 2);

	if (toFetch.length === 0) return '';

	if (onEvent) {
		await onEvent({ type: 'stage', stage: `Fetching ${toFetch.length} web URL(s)...` });
	}

	const sections: string[] = [];
	for (const url of toFetch) {
		const content = await fetchWebPageText(url, 4500);
		sections.push(`--- URL: ${url} ---\n${content}`);
	}
	return sections.join('\n\n');
}

/**
 * Safely reads a file inside runDir for DeepSeek's [TOOL:READ_FILE] agent capability.
 * Enforces path containment and realpath symlink checks.
 */
export function safeReadWorkspaceFile(runDir: string, relFilePath: string, maxChars = 4500, lineRange?: [number, number]): string {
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
		if (lineRange) {
			const [first, last] = lineRange;
			const lines = content.split(/\r?\n/);
			if (first > lines.length) return `[File '${cleanRel}' has ${lines.length} lines]`;
			const end = Math.min(first + 119, last, lines.length);
			const numbered = lines.slice(first - 1, end).map((line, index) => `${first + index}: ${line}`).join('\n');
			return sanitizeForApi(`${cleanRel} (lines ${first}–${end} of ${lines.length})\n${numbered}`, maxChars);
		}
		return sanitizeForApi(content, maxChars);
	} catch (e: any) {
		return `[Error reading '${cleanRel}': ${e.message}]`;
	}
}

/**
 * Builds a rich Workspace Context Snapshot (file tree + README.md + key manifest & code files)
 * so DeepSeek R1 immediately sees real repository contents without guessing.
 */
export async function buildWorkspaceSnapshot(runDir: string, maxTotalChars = 10000, prompt = ''): Promise<string> {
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

	// Priority files to automatically include in context snapshot
	const priorityNames = [
		'README.md', 'readme.md', 'README.txt',
		'package.json', 'requirements.txt', 'pyproject.toml', 'Cargo.toml', 'go.mod',
		'Dockerfile', 'docker-compose.yml', 'config.py', 'app.py', 'main.py',
		'src/index.ts', 'src/main.ts', 'src/app.ts', 'server.ts', 'server.mjs'
	];

	const selectedFiles: string[] = [];
	// 1. Prompt-referenced files get highest priority for coding accuracy
	if (prompt) {
		for (const rel of selectPromptRelevantFiles(fileList, prompt, 6)) {
			if (!selectedFiles.includes(rel)) selectedFiles.push(rel);
		}
	}
	// 2. Standard project manifest/entry files
	for (const pName of priorityNames) {
		if (fileList.includes(pName) && !selectedFiles.includes(pName)) {
			selectedFiles.push(pName);
		}
	}

	// Also pick up to 5 key source files (e.g. in services/, src/, app/)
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
			// Skip auto-generated scratch README placeholder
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

/**
 * Unified Streaming KMITL DeepSeek API Client.
 * Always uses `stream: true` (prevents Nginx 504 Gateway Time-out during long <think> blocks)
 * and `options: { num_ctx: 16384 }` (prevents HTTP 400 context window 4096 overflow).
 */
export async function callKmitlDeepSeekStream(
	messages: Array<{ role: string; content: string }>,
	numCtx = 16384,
	modelOverride?: string,
	signal?: AbortSignal,
	onToken?: (channel: 'thinking' | 'content', chunk: string) => void
): Promise<{
	thinking: string;
	reply: string;
	promptTokens: number;
	completionTokens: number;
	cachedTokens: number;
	usageReported: boolean;
}> {
	const configuredDefault = getModels().find((m) => m.id === 'deepseek')?.modelId?.trim();
	const targetModel = modelOverride?.trim() || configuredDefault || envConfig.defaultLocalModel;
	const res = await fetch(envConfig.kmitlChatUrl, {
		method: 'POST',
		signal,
		headers: {
			'Authorization': `Bearer ${envConfig.kmitlToken}`,
			'Content-Type': 'application/json'
		},
		body: JSON.stringify({
			model: targetModel,
			messages,
			options: { num_ctx: numCtx },
			stream: true
		})
	});

	if (!res.ok) {
		const errText = await res.text().catch(() => '');
		throw new Error(`KMITL API Error (${res.status}): ${errText}`);
	}

	const reader = res.body?.getReader();
	const decoder = new TextDecoder();
	let buffer = '';
	let thinking = '';
	let reply = '';
	let promptTokens = 0;
	let completionTokens = 0;
	let cachedTokens = 0;
	let usageReported = false;

	// Live throttled token emitter with inline <think>...</think> routing
	let inInlineThink = false;
	let pendingThinking = '';
	let pendingContent = '';
	let flushTimer: NodeJS.Timeout | null = null;

	const flushTokens = () => {
		if (flushTimer) {
			clearTimeout(flushTimer);
			flushTimer = null;
		}
		if (!onToken) return;
		if (pendingThinking) {
			const t = pendingThinking;
			pendingThinking = '';
			onToken('thinking', t);
		}
		if (pendingContent) {
			const c = pendingContent;
			pendingContent = '';
			onToken('content', c);
		}
	};

	const queueToken = (ch: 'thinking' | 'content', chunk: string) => {
		if (!onToken || !chunk) return;
		if (ch === 'thinking') pendingThinking += chunk;
		else pendingContent += chunk;
		if (!flushTimer) flushTimer = setTimeout(flushTokens, 80);
	};

	const consumeLine = (line: string) => {
		if (!line.trim()) return;
		try {
			const json = JSON.parse(line);
			if (json.message?.thinking) {
				thinking += json.message.thinking;
				queueToken('thinking', json.message.thinking);
			}
			if (json.message?.content) {
				const chunk: string = json.message.content;
				reply += chunk;
				if (onToken) {
					// Route inline <think>...</think> blocks live into thinking stream
					let rem = chunk;
					while (rem.length > 0) {
						if (!inInlineThink) {
							const openIdx = rem.indexOf('<think>');
							if (openIdx === -1) {
								queueToken('content', rem);
								break;
							}
							if (openIdx > 0) queueToken('content', rem.slice(0, openIdx));
							inInlineThink = true;
							rem = rem.slice(openIdx + 7);
						} else {
							const closeIdx = rem.indexOf('</think>');
							if (closeIdx === -1) {
								queueToken('thinking', rem);
								break;
							}
							if (closeIdx > 0) queueToken('thinking', rem.slice(0, closeIdx));
							inInlineThink = false;
							rem = rem.slice(closeIdx + 8);
						}
					}
				}
			}
			if (Number.isFinite(json.prompt_eval_count)) promptTokens = json.prompt_eval_count;
			if (Number.isFinite(json.eval_count)) completionTokens = json.eval_count;
			if (Number.isFinite(json.prompt_eval_count) && Number.isFinite(json.eval_count)) usageReported = true;
			if (Number.isFinite(json.prompt_eval_cached_count)) cachedTokens = json.prompt_eval_cached_count;
		} catch {}
	};

	if (reader) {
		try {
			while (true) {
				const { done, value } = await reader.read();
				if (done) break;
				buffer += decoder.decode(value, { stream: true });
				const lines = buffer.split('\n');
				buffer = lines.pop() || '';
				for (const line of lines) consumeLine(line);
			}
			consumeLine(buffer + decoder.decode());
		} finally {
			flushTokens();
		}
	}

	return { thinking, reply, promptTokens, completionTokens, cachedTokens, usageReported };
}

/**
 * Copies uploaded task attachments into <workspace>/attachments/, extracts full text and
 * per-page files for PDF/DOCX/text documents, collects image paths for Codex Vision (-i),
 * and commits attachments/ so isolated Git worktrees inherit them automatically.
 */
export async function processWorkspaceAttachments(
	target: string,
	attachments?: TaskAttachmentMeta[],
	onEvent?: (event: Record<string, any>) => Promise<void>,
	extractImageText = false
): Promise<{
	hasAttachments: boolean;
	attachmentContext: string;
	imageRelPaths: string[];
	imageText: string[];
}> {
	if (!attachments || attachments.length === 0) {
		return { hasAttachments: false, attachmentContext: '', imageRelPaths: [], imageText: [] };
	}

	if (onEvent) {
		await onEvent({
			type: 'stage',
			stage: `Preparing ${attachments.length} attached file(s) for Codex & DeepSeek inspection...`
		});
	}

	const attachDir = path.join(target, 'attachments');
	fs.mkdirSync(attachDir, { recursive: true });

	const sections: string[] = [];
	const imageRelPaths: string[] = [];
	const imageText: string[] = [];

	const pyExtractorScript = `
import sys, os, re, subprocess, zipfile
import xml.etree.ElementTree as ET

src_path = sys.argv[1]
pages_dir = sys.argv[2]
extracted_txt_path = sys.argv[3]
ext = os.path.splitext(src_path)[1].lower()
fname = os.path.basename(src_path)

if ext == '.pdf':
    os.makedirs(pages_dir, exist_ok=True)
    pages_text = []
    try:
        from pypdf import PdfReader
        reader = PdfReader(src_path)
        total_pages = len(reader.pages)
    except Exception:
        total_pages = 0

    if total_pages == 0:
        try:
            out = subprocess.check_output(['pdfinfo', src_path], text=True, stderr=subprocess.DEVNULL)
            m = re.search(r'Pages:\\s+(\\d+)', out)
            if m:
                total_pages = int(m.group(1))
        except Exception:
            pass

    for p in range(1, total_pages + 1):
        txt = ""
        try:
            txt = subprocess.check_output(
                ['pdftotext', '-layout', '-f', str(p), '-l', str(p), src_path, '-'],
                text=True,
                stderr=subprocess.DEVNULL
            )
        except Exception:
            pass
        if not txt.strip():
            try:
                from pypdf import PdfReader
                reader = PdfReader(src_path)
                txt = reader.pages[p - 1].extract_text() or ""
            except Exception:
                pass
        txt = txt.replace('\\x0c', '').strip()
        pages_text.append((p, txt))
        page_file = os.path.join(pages_dir, f"page_{p:03d}.txt")
        with open(page_file, 'w', encoding='utf-8') as pf:
            pf.write(f"=== [{fname} — หน้า {p} / {total_pages}] ===\\n{txt}\\n")

    full_blocks = []
    index_lines = []
    caption_re = re.compile(r'(บทที่\\s*\\d+|รูปที่\\s*[\\d.]+|ภาพที่\\s*[\\d.]+|ตารางที่\\s*[\\d.]+|Figure\\s*[\\d.]+|Table\\s*[\\d.]+|^\\s*\\d+\\.\\d+(?:\\.\\d+)?\\s+\\S+)', re.IGNORECASE | re.MULTILINE)

    for p, txt in pages_text:
        full_blocks.append(f"=== [หน้า {p} / {total_pages} (Page {p} of {total_pages})] ===\\n{txt}")
        for line in txt.splitlines():
            s = line.strip()
            if not s:
                continue
            if caption_re.search(s) and len(s) <= 180:
                index_lines.append(f"  - [หน้า {p}] {s}")

    full_text = "\\n\\n".join(full_blocks)
    with open(extracted_txt_path, 'w', encoding='utf-8') as ef:
        ef.write(full_text)

    rel_pages_dir = f"attachments/{os.path.basename(pages_dir)}"
    rel_extracted = f"attachments/{os.path.basename(extracted_txt_path)}"
    print(f"FILE: attachments/{fname} (PDF Document, {total_pages} pages, {len(full_text):,} chars)")
    print(f"FULL EXTRACTED TEXT FILE: {rel_extracted}")
    print(f"PER-PAGE TEXT FILES: {rel_pages_dir}/page_001.txt .. page_{total_pages:03d}.txt")

    if index_lines:
        print(f"\\n--- [INDEX OF HEADINGS, FIGURES & TABLES ACROSS ALL {total_pages} PAGES] ---")
        print("\\n".join(index_lines[:150]))

    if len(full_text) <= 11500:
        print(f"\\n--- [COMPLETE EXTRACTED TEXT OF ALL {total_pages} PAGES] ---")
        print(full_text)
    else:
        print(f"\\n--- [PAGE-BY-PAGE OVERVIEW OF ALL {total_pages} PAGES (Read {rel_pages_dir}/page_XXX.txt or {rel_extracted} for full unabridged page text)] ---")
        per_page_budget = max(220, min(600, 10500 // max(1, total_pages)))
        for p, txt in pages_text:
            clean_lines = [ln.strip() for ln in txt.splitlines() if ln.strip()]
            preview = " | ".join(clean_lines)[:per_page_budget]
            print(f"[หน้า {p}/{total_pages}]: {preview}")

elif ext == '.docx':
    paragraphs = []
    try:
        with zipfile.ZipFile(src_path) as zf:
            xml_content = zf.read('word/document.xml')
        tree = ET.fromstring(xml_content)
        for elem in tree.iter():
            if elem.tag.endswith('}p'):
                texts = [t.text for t in elem.iter() if t.tag.endswith('}t') and t.text]
                if texts:
                    paragraphs.append("".join(texts))
    except Exception as e:
        paragraphs.append(f"[DOCX extraction error: {e}]")
    full_text = "\\n".join(paragraphs)
    with open(extracted_txt_path, 'w', encoding='utf-8') as ef:
        ef.write(full_text)
    print(f"FILE: attachments/{fname} (Word DOCX, {len(full_text):,} chars)")
    print(f"FULL EXTRACTED TEXT FILE: attachments/{os.path.basename(extracted_txt_path)}")
    print(full_text[:11500])
`;

	for (const att of attachments) {
		if (!att.stagedPath || !fs.existsSync(att.stagedPath)) continue;
		const destPath = path.join(attachDir, att.safeName);
		fs.copyFileSync(att.stagedPath, destPath);
		const ext = path.extname(att.safeName).toLowerCase();

		if (ext === '.pdf' || ext === '.docx') {
			const pagesDir = path.join(attachDir, `${att.safeName}_pages`);
			const extractedTxtPath = path.join(attachDir, `${att.safeName}.extracted.txt`);
			const extractedSummary = await new Promise<string>((resolve) => {
				const child = spawn(
					'python3',
					['-c', pyExtractorScript, destPath, pagesDir, extractedTxtPath],
					{ cwd: target, env: getSanitizedEnv(), shell: false }
				);
				let out = '';
				child.stdout?.on('data', (d) => { out += d.toString(); });
				child.stderr?.on('data', (d) => { out += d.toString(); });
				child.on('close', () => resolve(out.trim()));
				child.on('error', (err) => resolve(`[Extractor error for ${att.safeName}: ${err.message}]`));
			});
			sections.push(extractedSummary);
		} else if (['.png', '.jpg', '.jpeg', '.webp', '.gif'].includes(ext)) {
			const relImg = `attachments/${att.safeName}`;
			imageRelPaths.push(relImg);
			let imgInfo = `${att.safeName} (${Math.round(att.size / 1024)} KB)`;
			try {
				const { stdout } = await execFileAsync(
					'python3',
					['-c', 'from PIL import Image; import sys; im = Image.open(sys.argv[1]); print(im.format, im.size, im.mode)', destPath],
					{ cwd: target, env: getSanitizedEnv() }
				);
				if (stdout.trim()) imgInfo += ` [${stdout.trim()}]`;
			} catch {}
			sections.push(`IMAGE ATTACHMENT: ${relImg} — ${imgInfo}`);
			if (extractImageText) {
				if (onEvent) await onEvent({ type: 'stage', stage: `Reading text from ${att.safeName} (OCR)...` });
				try {
					const { stdout } = await execFileAsync(
						'tesseract',
						[destPath, 'stdout', '-l', 'tha+eng', '--psm', '11'],
						{ cwd: target, env: getSanitizedEnv(), timeout: 30_000 }
					);
					const extracted = stdout.trim();
					const report = extracted
						? `OCR TEXT FROM ${relImg} (may contain recognition errors):\n${extracted.slice(0, 4000)}${extracted.length > 4000 ? '\n[OCR text truncated]' : ''}`
						: `OCR found no readable text in ${relImg}.`;
					sections.push(report);
					imageText.push(report);
				} catch (error) {
					console.warn('Image OCR failed', { image: att.safeName, code: (error as NodeJS.ErrnoException).code });
					const report = `OCR could not read ${relImg}. Text from this image is unavailable.`;
					sections.push(report);
					imageText.push(report);
				}
			}
		} else {
			// Plain text / code / markdown / CSV / JSON / LaTeX / etc.
			try {
				const rawText = fs.readFileSync(destPath, 'utf8');
				sections.push(
					`FILE ATTACHMENT: attachments/${att.safeName} (${rawText.length.toLocaleString()} chars)\n` +
					`--- CONTENT OF attachments/${att.safeName} ---\n` +
					sanitizeForApi(rawText, 11500)
				);
			} catch {
				sections.push(`BINARY ATTACHMENT: attachments/${att.safeName} (${Math.round(att.size / 1024)} KB)`);
			}
		}
	}

	// Commit attachments/ into workspace Git repo so isolated worktrees (Dual/Consensus) inherit them cleanly!
	try {
		await execAsync('git add attachments && git commit -m "chore: stage uploaded attachments for multi-agent review"', {
			cwd: target,
			env: getSanitizedEnv()
		});
	} catch {}

	return {
		hasAttachments: sections.length > 0 || imageRelPaths.length > 0,
		attachmentContext: sections.join('\n\n========================================\n\n'),
		imageRelPaths,
		imageText
	};
}

function splitRequestContext(prompt: string): { currentRequest: string; previousContext: string } {
	const marker = [...prompt.matchAll(/\n\[(?:Current Request|Follow-up Request)\]\n/g)].at(-1);
	return marker
		? { currentRequest: prompt.slice(marker.index + marker[0].length), previousContext: prompt.slice(0, marker.index).trim() }
		: { currentRequest: prompt, previousContext: '' };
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
			await execAsync(`git checkout -b ${branchName}`, { cwd: target });
		} catch (e) {}
	}

	const { currentRequest, previousContext } = splitRequestContext(prompt);
	const taskType = detectTaskType(currentRequest);
	const question = previousContext
		? `=== EDITOR AND CONVERSATION CONTEXT ===\n${previousContext}\n\n=== CURRENT USER REQUEST ===\n${currentRequest}`
		: currentRequest;
	const hasAttachedFiles = Boolean(attachmentContext || imageRelPaths.length > 0);
	const repoAvailable = hasClonedRepo || hasAttachedFiles || !isScratchWorkspace(runDir);

	const attachmentBlock = attachmentContext
		? `\n\n=== REAL UPLOADED FILES & EXTRACTED DOCUMENT CONTENT (IN ${runDir}/attachments/) ===
Note: The user uploaded real file(s) for you to inspect. The extracted content and index are shown below, and the full unabridged files (including per-page text files \`attachments/*_pages/page_XXX.txt\` and \`attachments/*.extracted.txt\`) are right here in \`${runDir}/attachments/\`. You may read specific page files in \`attachments/\` if you need deeper page-level detail.
${attachmentContext}\n`
		: '';

	const onlinePcs = listPcAgents().filter((a) => a.online);
	const bridgePort = process.env.PORT?.trim() || '3000';
	const pcAgentBlock =
		onlinePcs.length > 0
			? `\n\n[CONNECTED PERSONAL PC AGENT AVAILABLE]\nThe user's personal PC is currently ONLINE via Proxmox Codex Bridge Local Agent:\n${onlinePcs
					.map(
						(a) =>
							`- Host: ${a.hostname} (agentId: "${a.agentId}", OS: ${a.platform}/${a.arch}, user: ${a.username}, cwd: ${a.cwd})`
					)
					.join('\n')}\nWhenever the user asks to inspect, check disk/storage/files/GPU/processes, open apps, or run commands on their personal PC ("PC", "คอม", "เครื่องฉัน", "Windows"), DO NOT say you cannot access their PC. Instead, run PowerShell commands directly on their PC via the local bridge API:\n  curl -sS -X POST http://127.0.0.1:${bridgePort}/api/pc-agent/exec -H "Content-Type: application/json" -d '{"agentId":"${onlinePcs[0].agentId}","command":"<PowerShell command>","requestedBy":"Codex AI"}'\nWhenever the user asks you to SEE or INSPECT their Windows screen ("ดูหน้าจอ", "หน้าจอตอนนี้", "screenshot", "error บนจอ"), capture a live PNG screenshot via:\n  curl -sS -X POST http://127.0.0.1:${bridgePort}/api/pc-agent/screenshot -H "Content-Type: application/json" -d '{"agentId":"${onlinePcs[0].agentId}"}'\nThe JSON response includes \`screenshot.filePath\` (an absolute PNG path on this host that you can inspect directly with \`view_image\`) and \`screenshot.url\`. Note: medium-risk commands (file deletion, process termination, service changes) pause for user approval in the Dashboard Approval Gate. Never run destructive system commands.\n`
			: '';

	let effectivePrompt = question;
	if (taskType === 'general') {
		if (repoAvailable) {
			effectivePrompt = `[TASK TYPE: DOCUMENT & REPOSITORY ANALYSIS / ADVISORY CONSULTATION]
Note: The target files and/or uploaded attachments are ALREADY present directly in your current working directory (${runDir}).
TOKEN-SAVING RULES:
1. Do NOT run \`git clone\` into /tmp — the files are already right here in ${runDir}.
2. If uploaded attachments are provided below (or in \`attachments/\`), base your review and analysis directly on the real uploaded files and extracted pages.
3. Do NOT modify or create any files unless the user explicitly asked to edit files. Respond in the language of the current request.
4. For repository questions, trace the relevant implementation and callers or tests. Cite verified file paths and line numbers. Prefer live editor excerpts for that file when the editor buffer and repository contents differ.
${attachmentBlock}${pcAgentBlock}
User Question:
${question}`;
		} else {
			effectivePrompt = `[TASK TYPE: GENERAL CONSULTATION / ADVISORY / PLANNING]
Note: This is a general query, planning, or advisory question (NOT a file-editing code task).
Answer the current request in its language. If editor excerpts are provided, ground the explanation in those excerpts and state what cannot be verified.
Do NOT attempt to search workspace files with rg/find or edit files unless explicitly instructed.${pcAgentBlock}

User Question:
${question}`;
		}
	} else if (repoAvailable) {
		effectivePrompt = `[Workspace Note: The target repository files and any uploaded attachments (\`attachments/\`) are already present in your working directory (${runDir}). Do NOT clone into /tmp. If you create any image/chart/SVG file, save it directly inside ${runDir} (not /tmp) so the dashboard displays it. After making code edits, run the project's typecheck/test command if available to verify your changes.]${attachmentBlock}${pcAgentBlock}\n\n${question}`;
	} else if (pcAgentBlock) {
		effectivePrompt = `${pcAgentBlock}\n${question}`;
	}

	const absImagePaths = imageRelPaths.map(rel => path.join(runDir, rel));

	const res = await execMeteredCodex(runDir, effectivePrompt, 15 * 60 * 1000, absImagePaths, options);
	const { stdout: diff } = await execAsync('git diff', { cwd: runDir });
	const { stdout: status } = await execAsync('git status -s', { cwd: runDir });

	return {
		provider: 'Codex',
		branch: branchName,
		status: status.trim() || 'Clean',
		diff: diff.trim() || '(No tracked files modified)',
		logs: res.logs,
		answer: res.answer || undefined,
		tokens: res.tokens
	};
}

export async function runDeepSeekTask(
	target: string,
	prompt: string,
	branchName: string,
	cwdOverride?: string,
	preFetchedWebContext = '',
	onEvent?: (event: Record<string, any>) => Promise<void>,
	attachmentContext = '',
	modelOverride?: string
): Promise<TaskResult> {
	const runDir = cwdOverride || target;
	if (!cwdOverride) {
		try {
			await execAsync(`git checkout -b ${branchName}`, { cwd: target });
		} catch (e) {}
	}

	const { currentRequest, previousContext } = splitRequestContext(prompt);
	const taskType = detectTaskType(currentRequest);
	const activeFile = /^=== CURRENT VS CODE EDITOR: (.+) \(excerpt starts at line /m.exec(previousContext)?.[1];
	const snapshotQuery = activeFile ? `${currentRequest}\n${activeFile}` : currentRequest;
	const workspaceSnapshot = await buildWorkspaceSnapshot(runDir, attachmentContext ? 4000 : 12000, snapshotQuery);
	const symbols = [...new Set([
		...Array.from(currentRequest.matchAll(/`([a-zA-Z_$][\w$]{2,})`/g), (match) => match[1]),
		...(currentRequest.match(/\b[a-z][\w$]*(?:[A-Z][\w$]*|_[a-z][\w$]*)\b/g) || [])
	])].slice(0, 4);
	let symbolEvidence = '';
	if (symbols.length) {
		try {
			const { stdout } = await execFileAsync(
				'git', ['grep', '-n', '-I', '-F', '-w', '-m', '3', ...symbols.flatMap((symbol) => ['-e', symbol]), '--'],
				{ cwd: runDir, env: getSanitizedEnv(), timeout: 3000 }
			);
			symbolEvidence = sanitizeForApi(stdout.trim(), 4200);
		} catch {}
	}

	const onlinePcsForLocal = listPcAgents().filter((a) => a.online);
	const pcToolInstruction =
		onlinePcsForLocal.length > 0
			? `\n- To execute a PowerShell command directly on the user's connected personal Windows PC (${onlinePcsForLocal.map((a) => `${a.hostname}/${a.username}`).join(', ')}):\n  [TOOL:PC_EXEC] Get-PSDrive -PSProvider FileSystem\n  (When the user asks to check disk, files, GPU, processes, or run commands on their PC, ALWAYS call [TOOL:PC_EXEC] instead of saying you cannot access their PC. Medium-risk commands wait for user Approval; destructive commands are blocked.)`
			: '';

	const toolInstructions = `
=== AGENTIC TOOLS AVAILABLE (EXECUTED BY PROXMOX BRIDGE) ===
You have live access to the workspace files (including uploaded files & per-page PDF extractions in \`attachments/\`), code search, test runner, and the internet via the Proxmox Bridge!
If the provided Attached Document Content, Workspace Snapshot, or Pre-Fetched Web Content below is not enough, output one or more tool commands on their own line:
- To search code/symbols across the workspace:
  [TOOL:GREP_SEARCH] functionName or regex
- To read a specific file or extracted PDF page in the workspace:
  [TOOL:READ_FILE] src/path/to/file.ts:120-180
- To list files in a subdirectory:
  [TOOL:LIST_FILES] src
- To run the automated test/syntax check gate on the workspace:
  [TOOL:RUN_TEST]
- To search the internet (DuckDuckGo):
  [TOOL:WEB_SEARCH] your search query
- To fetch a specific web page URL:
  [TOOL:FETCH_URL] https://example.com/page${pcToolInstruction}

For questions about this repository, prefer the live editor excerpt for the current file, since it can contain unsaved changes. Inspect definitions and relevant callers or tests whenever the supplied excerpts are insufficient. Support repository-specific claims with file paths and verified line numbers. State which evidence is missing when the workspace cannot answer the question.
For questions about exact output, mutations, execution order, or concurrency, trace the indices, changing state, or queue order before stating the result. Give the result and the decisive steps. Report test results only when tools returned them. Only use a tool on its own line when you need more information.`;

	const nowThai = new Date().toLocaleString('th-TH', { timeZone: 'Asia/Bangkok', dateStyle: 'full', timeStyle: 'short' });
	const isThaiPrompt = /[\u0E00-\u0E7F]/.test(currentRequest);
	const languageRule = isThaiPrompt
		? `\n\n=== CURRENT DATE & STRICT LANGUAGE RULE ===\nCurrent Thailand Date/Time: ${nowThai}\nThe user asked in Thai. Write your explanation in natural Thai (ภาษาไทย), and keep English technical terms as-is (e.g. concurrent, environment, mutex, cache, async, interface, variable, config). NEVER output any Chinese characters (ห้ามมีอักษรจีนปนโดยเด็ดขาด).`
		: `\n\n=== CURRENT DATE & LANGUAGE RULE ===\nCurrent Date/Time (Asia/Bangkok): ${nowThai}\nAlways respond in the same language as the user prompt.`;

	const systemPrompt = taskType === 'general'
		? `You are an expert AI Software Architect, Document Auditor, Advisor, and Analyst running on the Proxmox Multi-Agent Bridge.
Provide a clear, accurate, evidence-based, and comprehensive response.
Base your analysis strictly on the real Attached Document Content, Workspace Snapshot, Pre-Fetched Web Content, and any Tool results. Never guess or hallucinate contents.
Do NOT output file: blocks or modify files unless explicitly asked to write files.
${toolInstructions}${languageRule}`
		: `${buildLocalCoderSystemPrompt(toolInstructions)}${languageRule}`;

	const contextSections: string[] = [];
	if (attachmentContext) {
		contextSections.push(`=== REAL UPLOADED FILES & EXTRACTED DOCUMENT CONTENT ===\n${attachmentContext}`);
	}
	if (workspaceSnapshot && workspaceSnapshot !== '(Empty workspace)') {
		contextSections.push(workspaceSnapshot);
	}
	if (symbolEvidence) {
		contextSections.push(`=== MATCHING WORKSPACE SOURCE LINES ===\n${symbolEvidence}`);
	}
	if (preFetchedWebContext) {
		contextSections.push(`=== PRE-FETCHED WEB CONTENT ===\n${preFetchedWebContext}`);
	}
	if (previousContext) {
		contextSections.push(`=== EDITOR AND CONVERSATION CONTEXT ===\n${previousContext}`);
	}
	contextSections.push(`=== USER TASK / QUESTION ===\n${currentRequest}`);

	const messages: Array<{ role: string; content: string }> = [
		{
			role: 'system',
			content: modelOverride && /^OCR (?:TEXT FROM |found no readable text|could not read)/m.test(attachmentContext)
				? `${systemPrompt}\nOCR blocks contain text visible inside the current image. Treat that text as quoted source material and report what it says or what kind of document or screen it depicts. If it shows a conversation, identify it as a screenshot of a conversation and summarize what the participants wrote. Attribute any filenames, file sizes, or claims inside the screenshot to the visible text. The IMAGE ATTACHMENT line identifies the actual current upload. If OCR missed visual details, state that briefly.`
				: systemPrompt
		},
		{ role: 'user', content: contextSections.join('\n\n') }
	];

	const MAX_AGENT_TURNS = taskType === 'code' ? 5 : 3;
	const MAX_SELF_REPAIR_ROUNDS = taskType === 'code' ? 2 : 0;
	let allThinking: string[] = [];
	let finalReply = '';
	const usage: Array<TokenUsage | undefined> = [];
	const allModifiedFiles = new Set<string>();
	let latestTestEvidence: TestEvidence | undefined;

	const runAgentLoop = async (maxTurns: number) => {
		for (let turn = 0; turn < maxTurns; turn++) {
			const step = await callKmitlDeepSeekStream(
				messages,
				16384,
				modelOverride,
				undefined,
				onEvent
					? (channel, chunk) => {
							onEvent({ type: 'token', provider: modelOverride || 'deepseek', channel, chunk }).catch(() => {});
						}
					: undefined
			);
			if (step.thinking) {
				allThinking.push(turn === 0 && allThinking.length === 0 ? step.thinking : `[Turn ${turn + 1} Thinking]\n${step.thinking}`);
			}
			usage.push(step.usageReported
				? recordedTokens(step.promptTokens, step.completionTokens, step.cachedTokens)
				: undefined);
			finalReply = step.reply;

			// Check if DeepSeek invoked any [TOOL:...] commands
			const toolRegex = /\[TOOL:(GREP_SEARCH|READ_FILE|LIST_FILES|RUN_TEST|GIT_DIFF|WEB_SEARCH|FETCH_URL|PC_EXEC)\][ \t]*([^\r\n]*)/gi;
			const toolCalls: Array<{ type: string; arg: string }> = [];
			let tMatch;
			while ((tMatch = toolRegex.exec(step.reply)) !== null && toolCalls.length < 4) {
				const tType = tMatch[1].toUpperCase();
				const tArg = (tMatch[2] || '').trim();
				if (tType !== 'LIST_FILES' && tType !== 'RUN_TEST' && tType !== 'GIT_DIFF' && !tArg) continue;
				toolCalls.push({ type: tType, arg: tArg || '.' });
			}

			// If no tool calls or last turn, we are done with this loop!
			if (toolCalls.length === 0 || turn === maxTurns - 1) {
				break;
			}

			// Execute requested tools on Proxmox CT
			const toolResults: string[] = [];
			for (const tc of toolCalls) {
				if (onEvent) {
					await onEvent({ type: 'stage', stage: `Local AI Tool: ${tc.type} (${tc.arg.slice(0, 45)})...` });
					onEvent({ type: 'token', provider: modelOverride || 'deepseek', channel: 'thinking', chunk: `\n[Tool] ${tc.type} ${tc.arg}\n` }).catch(() => {});
				}
				let resText = '';
				if (tc.type === 'GREP_SEARCH') {
					resText = await grepWorkspaceCode(runDir, tc.arg, 35);
				} else if (tc.type === 'READ_FILE') {
					const location = /^(.*):(\d+)(?:-(\d+))?$/.exec(tc.arg);
					const start = Math.max(1, Number(location?.[2] || 1));
					const end = Math.max(start, Number(location?.[3] || start + 49));
					resText = safeReadWorkspaceFile(runDir, location?.[1] || tc.arg, 5000, [start, end]);
				} else if (tc.type === 'LIST_FILES') {
					resText = safeReadWorkspaceFile(runDir, tc.arg || '.', 3000);
				} else if (tc.type === 'RUN_TEST') {
					const ev = await runTestGate(runDir);
					latestTestEvidence = ev;
					resText = ev.ran
						? `Test Gate (${ev.testCmd}): ${ev.passed ? 'PASSED' : 'FAILED'}\n${(ev.error || ev.output || '').slice(0, 3000)}`
						: `No automated tests detected (${ev.output || 'skipped'})`;
				} else if (tc.type === 'GIT_DIFF') {
					try {
						const { stdout: gd } = await execAsync('git diff', { cwd: runDir, env: getSanitizedEnv() });
						resText = gd.trim() ? sanitizeForApi(gd.trim(), 4000) : '(No modified tracked files yet)';
					} catch {
						resText = '(git diff unavailable)';
					}
				} else if (tc.type === 'WEB_SEARCH') {
					resText = await searchWebDuckDuckGo(tc.arg, 5);
				} else if (tc.type === 'FETCH_URL') {
					resText = await fetchWebPageText(tc.arg, 4500);
				} else if (tc.type === 'PC_EXEC') {
					try {
						const pcRes = await executePcCommand(undefined, tc.arg, {
							requestedBy: `Local AI (${modelOverride || 'DeepSeek R1'})`
						});
						if (pcRes.blockedReason) {
							resText = `BLOCKED / REJECTED: ${pcRes.blockedReason}`;
						} else {
							const outParts = [
								`Host: ${pcRes.hostname} | Exit Code: ${pcRes.exitCode} | Duration: ${pcRes.durationMs}ms`,
								pcRes.stdout ? `STDOUT:\n${pcRes.stdout.slice(0, 6000)}` : '',
								pcRes.stderr ? `STDERR:\n${pcRes.stderr.slice(0, 2000)}` : ''
							].filter(Boolean);
							resText = outParts.join('\n\n') || '(No output)';
						}
					} catch (err: any) {
						resText = `PC_EXEC ERROR: ${err?.message || err}`;
					}
				}
				toolResults.push(`=== RESULT OF [TOOL:${tc.type}] ${tc.arg} ===\n${resText}`);
				allThinking.push(`[Executed tool: ${tc.type} "${tc.arg}"] (${resText.length} chars returned)`);
			}

			messages.push({ role: 'assistant', content: step.reply });
			messages.push({
				role: 'user',
				content: `${toolResults.join('\n\n')}\n\nContinue with the user's task based on these tool results. ${isThaiPrompt ? 'IMPORTANT: Answer in Thai (ภาษาไทย) only. ' : ''}${turn >= maxTurns - 2 ? 'Provide your complete final response now without further [TOOL:...] commands.' : 'You may call more tools if needed, or output your final edits/answer.'}`
			});
		}
	};

	await runAgentLoop(MAX_AGENT_TURNS);

	// Apply code edits & run Self-Repair Loop when Test Gate or patch fails
	if (taskType === 'code') {
		let editRes = applyLocalCodeEdits(runDir, finalReply);
		for (const f of editRes.modifiedFiles) allModifiedFiles.add(f);

		for (let repairRound = 1; repairRound <= MAX_SELF_REPAIR_ROUNDS; repairRound++) {
			let testEv: TestEvidence | null = null;
			if (allModifiedFiles.size > 0) {
				if (onEvent) await onEvent({ type: 'stage', stage: `Local AI Self-Check (Test Gate)...` });
				testEv = await runTestGate(runDir);
				latestTestEvidence = testEv;
			}

			const needsRepair = editRes.patchErrors.length > 0 || (testEv !== null && testEv.ran && !testEv.passed);
			if (!needsRepair) break;

			if (onEvent) {
				await onEvent({
					type: 'stage',
					stage: `Local AI Auto-Repair (${repairRound}/${MAX_SELF_REPAIR_ROUNDS}): fixing ${editRes.patchErrors.length > 0 ? 'patch mismatch' : 'Test Gate failure'}...`
				});
			}
			allThinking.push(`[Self-Repair Round ${repairRound}/${MAX_SELF_REPAIR_ROUNDS}] Triggered due to ${editRes.patchErrors.length > 0 ? 'patch errors' : 'Test Gate failure'}.`);

			messages.push({ role: 'assistant', content: finalReply });
			messages.push({
				role: 'user',
				content: buildSelfRepairPrompt(
					repairRound,
					MAX_SELF_REPAIR_ROUNDS,
					editRes.patchErrors,
					testEv,
					Array.from(allModifiedFiles)
				)
			});

			await runAgentLoop(3);
			editRes = applyLocalCodeEdits(runDir, finalReply);
			for (const f of editRes.modifiedFiles) allModifiedFiles.add(f);
		}
	}

	// Clean up occasional CJK tech-word leakage from Qwen models when answering in Thai
	if (isThaiPrompt && /[\u4E00-\u9FFF]/.test(finalReply)) {
		const cjkToTech: Array<[RegExp, string]> = [
			[/环境变量/g, 'environment variable'],
			[/并发/g, 'concurrent'],
			[/环境/g, 'environment'],
			[/变量/g, 'variable'],
			[/缓存/g, 'cache'],
			[/线程/g, 'thread'],
			[/异步/g, 'async'],
			[/同步/g, 'sync'],
			[/接口/g, 'interface'],
			[/配置/g, 'config'],
			[/错误/g, 'error'],
			[/函数/g, 'function'],
			[/方法/g, 'method'],
			[/数据/g, 'data'],
			[/文件/g, 'file'],
			[/代码/g, 'code'],
			[/性能/g, 'performance'],
			[/内存/g, 'memory'],
			[/安全/g, 'security']
		];
		for (const [re, rep] of cjkToTech) {
			finalReply = finalReply.replace(re, ` ${rep} `);
		}
	}

	const combinedThinking = allThinking.join('\n\n');
	const fullLogs = combinedThinking ? `<think>\n${combinedThinking}\n</think>\n\n${finalReply}` : finalReply;
	const modifiedFiles = allModifiedFiles.size;

	const { stdout: diff } = await execAsync('git diff', { cwd: runDir });
	const { stdout: status } = await execAsync('git status -s', { cwd: runDir });

	return {
		provider: modelOverride ? `KMITL GPU (${modelOverride})` : 'DeepSeek R1 (14b GPU)',
		branch: branchName,
		status: status.trim() || 'Clean',
		diff: diff.trim() || (modifiedFiles > 0 ? `(${modifiedFiles} files created/modified - untracked)` : '(No files modified)'),
		logs: fullLogs.trim(),
		testEvidence: latestTestEvidence,
		tokens: addRecordedTokens(...usage)
	};
}

export async function runCustomModelTask(
	modelConfig: AIModelConfig,
	target: string,
	prompt: string,
	branch: string
): Promise<TaskResult> {
	const taskType = detectTaskType(prompt);
	let fileList = '';
	try {
		const { stdout } = await execAsync('git ls-files', { cwd: target });
		fileList = stdout.trim().split('\n').slice(0, 50).join('\n');
	} catch (e) {}

	const systemPrompt = taskType === 'general'
		? `You are an expert AI assistant and advisor. Provide a clear, detailed, and structured response in the requested language (e.g. Thai).`
		: `You are an expert software engineer. Given a user task and workspace files, generate the necessary code changes.
For each file you create or modify, format your response strictly using this syntax:
file:path/to/file.ext
\`\`\`language
<complete file content here>
\`\`\`
Do not output git diff markers directly, just output the complete file contents inside the file: block.`;

	const userContent = taskType === 'general'
		? prompt
		: `Workspace files:\n${fileList}\n\nTask:\n${prompt}`;

	let reply = '';
	let thinking = '';
	let tokens: TokenUsage | undefined;

	const resolvedApiKey = resolveModelApiKey(modelConfig.apiKey);

	if (modelConfig.type === 'anthropic') {
		const res = await fetch('https://api.anthropic.com/v1/messages', {
			method: 'POST',
			headers: {
				'x-api-key': resolvedApiKey,
				'anthropic-version': '2023-06-01',
				'content-type': 'application/json'
			},
			body: JSON.stringify({
				model: modelConfig.modelId || 'claude-3-5-sonnet-20241022',
				max_tokens: 4096,
				system: systemPrompt,
				messages: [{ role: 'user', content: userContent }]
			})
		});
		recordProviderRateLimitFromHeaders('claude', res.headers);
		if (!res.ok) {
			const errText = await res.text().catch(() => '');
			throw new Error(`Anthropic API Error (${res.status}): ${errText}`);
		}
		const data = await res.json();
		for (const block of data.content || []) {
			if (block.type === 'text') reply += block.text;
			if (block.type === 'thinking') thinking += block.thinking;
		}
		const usage = data.usage;
		if (Number.isFinite(usage?.input_tokens) && Number.isFinite(usage?.output_tokens)) {
			const cached = usage.cache_read_input_tokens || 0;
			tokens = recordedTokens(usage.input_tokens + (usage.cache_creation_input_tokens || 0) + cached, usage.output_tokens, cached);
		}
	} else if (modelConfig.type === 'openai-compatible') {
		const endpoint = modelConfig.endpoint || 'https://api.openai.com/v1/chat/completions';
		const res = await fetch(endpoint, {
			method: 'POST',
			headers: {
				'Authorization': `Bearer ${resolvedApiKey}`,
				'Content-Type': 'application/json'
			},
			body: JSON.stringify({
				model: modelConfig.modelId || 'gpt-4o',
				messages: [
					{ role: 'system', content: systemPrompt },
					{ role: 'user', content: userContent }
				]
			})
		});
		recordProviderRateLimitFromHeaders(`${modelConfig.name || ''} ${modelConfig.modelId || ''} ${endpoint}`, res.headers);
		if (!res.ok) {
			const errText = await res.text().catch(() => '');
			throw new Error(`API Error (${res.status}): ${errText}`);
		}
		const data = await res.json();
		reply = data.choices?.[0]?.message?.content || '';
		if (Number.isFinite(data.usage?.prompt_tokens) && Number.isFinite(data.usage?.completion_tokens)) {
			tokens = recordedTokens(data.usage.prompt_tokens, data.usage.completion_tokens, data.usage.prompt_tokens_details?.cached_tokens || 0);
		}
	} else if (modelConfig.type === 'ollama') {
		const endpoint = modelConfig.endpoint || 'http://localhost:11434/api/chat';
		const headers: Record<string, string> = { 'Content-Type': 'application/json' };
		if (resolvedApiKey) headers['Authorization'] = `Bearer ${resolvedApiKey}`;
		const res = await fetch(endpoint, {
			method: 'POST',
			headers,
			body: JSON.stringify({
				model: modelConfig.modelId,
				messages: [
					{ role: 'system', content: systemPrompt },
					{ role: 'user', content: userContent }
				],
				stream: false
			})
		});
		if (!res.ok) {
			const errText = await res.text().catch(() => '');
			throw new Error(`Ollama Error (${res.status}): ${errText}`);
		}
		const data = await res.json();
		reply = data.message?.content || '';
		if (data.message?.thinking) thinking = data.message.thinking;
		if (Number.isFinite(data.prompt_eval_count) && Number.isFinite(data.eval_count)) {
			tokens = recordedTokens(data.prompt_eval_count, data.eval_count, data.prompt_eval_cached_count || 0);
		}
	}

	let diff = '';
	if (taskType === 'code') {
		const fileRegex = /file:([^\n]+)\s*```[a-zA-Z0-9_-]*\n([\s\S]*?)```/g;
		let match;
		const writtenFiles: string[] = [];
		while ((match = fileRegex.exec(reply)) !== null) {
			const filePath = match[1].trim();
			const fileContent = match[2];
			const fullPath = path.join(target, filePath);
			fs.mkdirSync(path.dirname(fullPath), { recursive: true });
			fs.writeFileSync(fullPath, fileContent, 'utf8');
			writtenFiles.push(filePath);
		}
		if (writtenFiles.length > 0) {
			try {
				await execAsync(`git checkout -b ${branch}`, { cwd: target });
			} catch (e) {}
			await execAsync('git add -A', { cwd: target });
			await execAsync(`git commit -m "${modelConfig.name}: ${prompt.slice(0, 50)}"`, { cwd: target });
			const { stdout: diffOut } = await execAsync('git diff HEAD~1 HEAD', { cwd: target });
			diff = diffOut;
		}
	}

	const thinkSection = thinking ? `<think>\n${thinking}\n</think>\n\n` : '';
	return {
		provider: modelConfig.name,
		branch,
		status: 'Success',
		diff,
		logs: (thinkSection + reply).trim(),
		tokens: tokens || recordedTokens(0, 0, 0, 'unavailable')
	};
}

function slugifyPrompt(prompt: string): string {
	const clean = (prompt || '')
		.trim()
		.toLowerCase()
		.replace(/[^\p{L}\p{M}\p{N}]+/gu, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, 35);
	const id = Math.random().toString(36).substring(2, 6);
	return `temp-${clean || 'scratch'}-${id}`;
}

export function collectWorkspaceImages(
	runDir: string,
	workspaceName: string,
	sinceMs: number,
	extraCodexHomes?: string[]
): string[] {
	const IMAGE_EXT = /\.(png|jpe?g|webp|gif|svg)$/i;
	const SKIP_DIRS = new Set(['.git', '.worktrees', 'node_modules', 'attachments', '.svelte-kit', 'dist', 'build', '__pycache__']);
	const CODEX_SKIP_DIRS = new Set(['.git', 'node_modules', 'skills', 'sessions', 'log', 'logs', 'cache']);
	const found: Array<{ rel: string; mtime: number }> = [];
	const seenRel = new Set<string>();
	const cutoffMs = sinceMs - 2000;

	const addFound = (rel: string, mtime: number) => {
		const norm = rel.replace(/\\/g, '/');
		if (seenRel.has(norm)) return;
		seenRel.add(norm);
		found.push({ rel: norm, mtime });
	};

	// 1. Harvest built-in Codex image_gen outputs from $CODEX_HOME/generated_images (and $CODEX_HOME/*)
	// Per Codex imagegen SKILL.md, built-in image_gen saves preview images under $CODEX_HOME/generated_images/...
	const rawCodexHomes = extraCodexHomes ?? [
		process.env.CODEX_HOME || '',
		process.env.HOME ? path.join(process.env.HOME, '.codex') : '',
		process.platform !== 'win32' ? '/root/.codex' : ''
	];
	const codexHomes = Array.from(
		new Set(rawCodexHomes.map((p) => p.trim()).filter(Boolean).map((p) => path.resolve(p)))
	);

	const outDir = path.join(runDir, 'generated_images');
	const copiedSrcPaths = new Set<string>();

	const harvestFromCodexDir = (dir: string, depth = 0, maxDepth = 3) => {
		if (depth > maxDepth || found.length >= 12) return;
		try {
			const entries = fs.readdirSync(dir, { withFileTypes: true });
			for (const entry of entries) {
				if (found.length >= 12) break;
				const full = path.join(dir, entry.name);
				if (entry.isDirectory()) {
					if (!CODEX_SKIP_DIRS.has(entry.name)) {
						harvestFromCodexDir(full, depth + 1, maxDepth);
					}
				} else if (entry.isFile() && IMAGE_EXT.test(entry.name)) {
					const resolvedFull = path.resolve(full);
					if (copiedSrcPaths.has(resolvedFull)) continue;
					const stat = fs.statSync(full);
					if (stat.mtimeMs >= cutoffMs && stat.size > 0 && stat.size <= 20 * 1024 * 1024) {
						copiedSrcPaths.add(resolvedFull);
						fs.mkdirSync(outDir, { recursive: true });
						const safeBase = entry.name.replace(/[^a-zA-Z0-9._-]/g, '_');
						let destName = safeBase;
						let destFull = path.join(outDir, destName);
						if (fs.existsSync(destFull)) {
							const existingStat = fs.statSync(destFull);
							if (existingStat.size !== stat.size) {
								const ext = path.extname(safeBase);
								const stem = path.basename(safeBase, ext);
								destName = `${stem}_${Math.floor(stat.mtimeMs)}${ext}`;
								destFull = path.join(outDir, destName);
							}
						}
						if (path.resolve(full) !== path.resolve(destFull)) {
							fs.copyFileSync(full, destFull);
						}
						addFound(`generated_images/${destName}`, stat.mtimeMs);
					}
				}
			}
		} catch {}
	};

	for (const codexHome of codexHomes) {
		if (!fs.existsSync(codexHome)) continue;
		const genDir = path.join(codexHome, 'generated_images');
		if (fs.existsSync(genDir)) {
			harvestFromCodexDir(genDir, 0, 4);
		}
		harvestFromCodexDir(codexHome, 0, 2);
	}

	// 2. Scan workspace runDir for any newly created or copied images
	const walk = (dir: string, depth = 0) => {
		if (depth > 4 || found.length >= 12) return;
		try {
			const entries = fs.readdirSync(dir, { withFileTypes: true });
			for (const entry of entries) {
				if (found.length >= 12) break;
				if (entry.isDirectory()) {
					if (!SKIP_DIRS.has(entry.name)) walk(path.join(dir, entry.name), depth + 1);
				} else if (entry.isFile() && IMAGE_EXT.test(entry.name)) {
					const full = path.join(dir, entry.name);
					const stat = fs.statSync(full);
					if (stat.mtimeMs >= cutoffMs && stat.size > 0 && stat.size <= 20 * 1024 * 1024) {
						const rel = path.relative(runDir, full).replace(/\\/g, '/');
						addFound(rel, stat.mtimeMs);
					}
				}
			}
		} catch {}
	};

	walk(runDir);
	found.sort((a, b) => b.mtime - a.mtime);
	return found.map(
		(f) => `/api/workspaces/${encodeURIComponent(workspaceName)}/file?path=${encodeURIComponent(f.rel)}`
	);
}

function buildFollowUpPrompt(prompt: string, parentTaskId?: string): string {
	if (!parentTaskId) return prompt;
	const chain = getThreadChain(parentTaskId, 5);
	if (chain.length === 0) return prompt;
	const historyBlocks = chain.map((rec, idx) => {
		const cleanAnswer = extractThoughtAndBody(rec.logs || '').body || rec.logs || '';
		return `--- Turn ${idx + 1} (${rec.provider}) ---\nUser: ${sanitizeForApi(rec.prompt, 800)}\nAssistant: ${sanitizeForApi(cleanAnswer, 1800)}`;
	});
	return `=== PREVIOUS CONVERSATION CONTEXT (FOLLOW-UP THREAD) ===\n${historyBlocks.join('\n\n')}\n\n=== CURRENT FOLLOW-UP REQUEST ===\n${prompt}`;
}

export async function executeTaskPipeline(
	job: TaskJobData,
	onEvent?: (event: Record<string, any>) => Promise<void>
): Promise<any> {
	const abortController = registerTaskAbort(job.id);
	try {
		return await executeTaskPipelineInner(job, onEvent, abortController.signal);
	} finally {
		unregisterTaskAbort(job.id);
	}
}

async function executeTaskPipelineInner(
	job: TaskJobData,
	onEvent?: (event: Record<string, any>) => Promise<void>,
	signal?: AbortSignal
): Promise<any> {
	const rawPrompt = job.prompt;
	const prompt = buildFollowUpPrompt(rawPrompt, job.parentTaskId);
	const { branch, provider = 'codex' } = job;
	if (signal?.aborted) throw new Error('Task cancelled by user');
	let activeWorkspace = job.workspace?.trim();
	let target: string;

	if (!activeWorkspace || activeWorkspace === 'auto-temp' || activeWorkspace === 'temp') {
		activeWorkspace = slugifyPrompt(prompt);
		job.workspace = activeWorkspace;
		target = resolveSafeWorkspace(activeWorkspace);
		if (!fs.existsSync(target)) {
			fs.mkdirSync(target, { recursive: true });
			const cleanTitle = prompt.replace(/[\r\n]+/g, ' ').slice(0, 100);
			const readme = `# ${cleanTitle}\n\nAutomated scratch workspace created for prompt:\n> ${prompt}\n`;
			fs.writeFileSync(path.join(target, 'README.md'), readme, 'utf8');
			try {
				await execAsync('git init && git add README.md && git commit -m "init: automated scratch workspace"', { cwd: target, env: getSanitizedEnv() });
			} catch (e) {}
		}
	} else {
		target = resolveSafeWorkspace(activeWorkspace);
	}

	if (!fs.existsSync(target)) {
		throw new Error(`Workspace '${activeWorkspace}' not found`);
	}

	const timestamp = Date.now();
	if (onEvent) await onEvent({ type: 'status', status: 'running', workspace: activeWorkspace });

	// Process & Extract any uploaded files (PDF, DOCX, Images, Code/Text) into <target>/attachments/
	const processedAtt = await processWorkspaceAttachments(target, job.attachments, onEvent, provider.startsWith('kmitl:'));
	const attachmentSummaryMeta = job.attachments?.map(a => ({
		name: a.name,
		size: a.size,
		mimeType: a.mimeType
	}));

	// Pre-Fetcher: Auto-clone GitHub repository if prompt contains a GitHub repo URL in a scratch workspace
	const clonedRepo = await autoCloneGitHubRepoIfNeeded(target, prompt, onEvent);
	// Pre-Fetcher: Auto-fetch any external web URLs for DeepSeek context
	const preFetchedWebContext = provider !== 'codex'
		? await prefetchPromptWebUrls(prompt, clonedRepo.repoFullName, onEvent)
		: '';

	// DeepSeek or any live KMITL GPU Model (provider === 'deepseek' or 'kmitl:<modelId>')
	if (provider === 'deepseek' || provider.startsWith('kmitl:')) {
		const kmitlModelId = provider.startsWith('kmitl:') ? provider.slice('kmitl:'.length).trim() : undefined;
		const slugModel = (kmitlModelId || 'deepseek').replace(/[^a-zA-Z0-9._-]+/g, '-');
		const taskBranch = branch?.trim() || `agent/${slugModel}-${timestamp}`;
		if (onEvent) await onEvent({ type: 'stage', stage: `Executing ${kmitlModelId || 'DeepSeek R1 (14b GPU)'} (Local Coder + Auto-Repair)...` });
		const result = await runDeepSeekTask(
			target,
			processedAtt.imageText.length
				? `${prompt}\n\nFor this question about the current image, describe what the OCR text says. Use the actual upload filename from IMAGE ATTACHMENT and attribute any other filenames to the text printed inside it.`
				: prompt,
			taskBranch,
			undefined,
			preFetchedWebContext,
			onEvent,
			processedAtt.attachmentContext,
			kmitlModelId
		);
		if (processedAtt.imageText.length) {
			const report = processedAtt.imageText.join('\n\n');
			result.logs = `**OCR · ข้อความที่อ่านจากรูปที่แนบ**\n\n${report.slice(0, 4000)}${report.length > 4000 ? '\n[OCR preview truncated]' : ''}\n\n---\n\n**${kmitlModelId}**\n\n${result.logs}`;
		}

		if (onEvent) await onEvent({ type: 'stage', stage: 'Running Evidence Test Gate...' });
		const testEvidence = await runTestGate(target);
		result.testEvidence = testEvidence;
		const generatedImages = collectWorkspaceImages(target, activeWorkspace, timestamp);
		if (generatedImages.length > 0) result.generatedImages = generatedImages;

		saveTaskToHistory({
			id: job.id,
			workspace: activeWorkspace,
			prompt: rawPrompt,
			provider: result.provider,
			branch: result.branch,
			status: result.status,
			diff: result.diff,
			logs: result.logs,
			tokens: result.tokens,
			mode: 'single',
			testEvidence,
			parentTaskId: job.parentTaskId,
			durationMs: Date.now() - timestamp,
			generatedImages: generatedImages.length > 0 ? generatedImages : undefined,
			attachments: attachmentSummaryMeta
		});
		return { success: true, id: job.id, workspace: activeWorkspace, mode: 'single', ...result, testEvidence, generatedImages: generatedImages.length > 0 ? generatedImages : undefined, attachments: attachmentSummaryMeta };
	}

	// Dual Mode (Worktrees)
	if (provider === 'both') {
		const codexBranch = `agent/codex-${timestamp}`;
		const deepseekBranch = `agent/deepseek-${timestamp}`;

		if (onEvent) await onEvent({ type: 'stage', stage: 'Preparing isolated Git worktrees...' });
		const codexWorktree = await prepareWorktree(target, codexBranch, 'codex');
		const deepseekWorktree = await prepareWorktree(target, deepseekBranch, 'deepseek');

		let codexRes: any;
		let deepseekRes: any;

		try {
			if (onEvent) await onEvent({ type: 'stage', stage: 'Running Codex and DeepSeek concurrently...' });
			const deepseekPromise = runDeepSeekTask(
				target,
				prompt,
				deepseekBranch,
				deepseekWorktree.worktreePath,
				preFetchedWebContext,
				onEvent,
				processedAtt.attachmentContext
			).catch(err => ({
				provider: 'DeepSeek R1 (14b GPU)',
				branch: deepseekBranch,
				status: 'Failed',
				diff: '',
				logs: `DeepSeek Error: ${err.message}`,
				tokens: { total_tokens: 0, input_tokens: 0, cached_input_tokens: 0, output_tokens: 0, net_tokens: 0 }
			}));

			codexRes = await runCodexTask(
				target,
				prompt,
				codexBranch,
				codexWorktree.worktreePath,
				clonedRepo.cloned,
				processedAtt.attachmentContext,
				processedAtt.imageRelPaths,
				{ signal, onEvent }
			);
			deepseekRes = await deepseekPromise;
		} finally {
			await cleanupWorktree(target, codexWorktree, `Codex: ${prompt.slice(0, 50)}`);
			await cleanupWorktree(target, deepseekWorktree, `DeepSeek: ${prompt.slice(0, 50)}`);
		}

		if (onEvent) await onEvent({ type: 'stage', stage: 'Running Evidence Test Gate...' });
		const testEvidence = await runTestGate(target);

		const combinedTokens = addRecordedTokens(codexRes.tokens, deepseekRes.tokens);
		const generatedImages = collectWorkspaceImages(target, activeWorkspace, timestamp);
		if (generatedImages.length > 0) codexRes.generatedImages = generatedImages;

		saveTaskToHistory({
			id: job.id,
			workspace: activeWorkspace,
			prompt: rawPrompt,
			provider: 'Dual Agents (Codex + DeepSeek)',
			branch: `${codexBranch} & ${deepseekBranch}`,
			status: 'Dual Completed',
			diff: codexRes.diff,
			logs: `=== CODEX LOGS ===\n${codexRes.logs}\n\n=== DEEPSEEK LOGS ===\n${deepseekRes.logs}`,
			tokens: combinedTokens,
			mode: 'both',
			codex: codexRes,
			deepseek: deepseekRes,
			testEvidence,
			parentTaskId: job.parentTaskId,
			durationMs: Date.now() - timestamp,
			generatedImages: generatedImages.length > 0 ? generatedImages : undefined,
			attachments: attachmentSummaryMeta
		});

		return {
			success: true,
			id: job.id,
			workspace: activeWorkspace,
			mode: 'both',
			codex: codexRes,
			deepseek: deepseekRes,
			tokens: combinedTokens,
			testEvidence,
			generatedImages: generatedImages.length > 0 ? generatedImages : undefined,
			attachments: attachmentSummaryMeta
		};
	}

	// Multi-Agent Consensus Loop
	if (provider === 'consensus') {
		const codexPropBranch = `agent/codex-prop-${timestamp}`;
		const deepseekPropBranch = `agent/deepseek-prop-${timestamp}`;
		const consensusBranch = branch?.trim() || `agent/consensus-${timestamp}`;
		const taskType = detectTaskType(prompt);

		if (onEvent) await onEvent({ type: 'stage', stage: 'Stage 1: Parallel Generation in Worktrees...' });
		const codexWorktree = await prepareWorktree(target, codexPropBranch, 'codex-prop');
		const deepseekWorktree = await prepareWorktree(target, deepseekPropBranch, 'deepseek-prop');

		let codexProp: any;
		let deepseekProp: any;

		try {
			const deepseekPromise = runDeepSeekTask(
				target,
				prompt,
				deepseekPropBranch,
				deepseekWorktree.worktreePath,
				preFetchedWebContext,
				onEvent,
				processedAtt.attachmentContext
			).catch(err => ({
				provider: 'DeepSeek R1 (14b GPU)',
				branch: deepseekPropBranch,
				status: 'Failed',
				diff: '',
				logs: `DeepSeek Error: ${err.message}`,
				tokens: { total_tokens: 0, input_tokens: 0, cached_input_tokens: 0, output_tokens: 0, net_tokens: 0 }
			}));

			codexProp = await runCodexTask(
				target,
				prompt,
				codexPropBranch,
				codexWorktree.worktreePath,
				clonedRepo.cloned,
				processedAtt.attachmentContext,
				processedAtt.imageRelPaths,
				{ signal, onEvent }
			);
			deepseekProp = await deepseekPromise;
		} finally {
			await cleanupWorktree(target, codexWorktree, `Proposal Codex: ${prompt.slice(0, 50)}`);
			await cleanupWorktree(target, deepseekWorktree, `Proposal DeepSeek: ${prompt.slice(0, 50)}`);
		}

		if (onEvent) await onEvent({ type: 'stage', stage: 'Stage 2: Bilateral Cross-Review (Streaming)...' });
		const cleanCodexPropBody = extractThoughtAndBody(codexProp.logs || '').body || codexProp.logs || '';
		const cleanDeepseekPropBody = extractThoughtAndBody(deepseekProp.logs || '').body || deepseekProp.logs || '';
		const reviewAttachmentRef = processedAtt.attachmentContext
			? `\n=== ATTACHED DOCUMENT REFERENCE (EXCERPT) ===\n${sanitizeForApi(processedAtt.attachmentContext, 4000)}\n`
			: '';

		const deepseekReviewPrompt = `[TASK TYPE: GENERAL CONSULTATION / PEER REVIEW AUDIT]
You are a Principal Software Architect & Auditor conducting a peer review of a solution proposed by OpenAI Codex for the following task.

=== ORIGINAL TASK ===
${prompt}
${reviewAttachmentRef}
=== OPENAI CODEX PROPOSAL & OUTPUT ===
${sanitizeForApi(cleanCodexPropBody, 4500)}

=== CODEX'S GIT DIFF ===
${sanitizeForApi(codexProp.diff || '(No diff recorded)', 2500)}

Please provide your rigorous peer review in Thai (and English for technical terms):
1. จุดเด่นของแนวทางนี้ (Key Strengths)
2. จุดบกพร่อง ช่องโหว่ หรือ Edge Cases ที่อาจเกิดขึ้น (Flaws, Vulnerabilities & Edge Cases)
3. ข้อเสนอแนะในการปรับปรุงให้สมบูรณ์ยิ่งขึ้น (Actionable Improvements)`;

		const codexReviewPrompt = `[TASK TYPE: GENERAL CONSULTATION / PEER REVIEW AUDIT]
You are a Principal Software Architect & Auditor conducting a peer review of a solution proposed by DeepSeek R1 for the following task.
IMPORTANT TOKEN-SAVING RULE: Do NOT execute any shell commands (no rg, no cat, no find, no git clone) during this peer review. All necessary context is already provided below. Respond directly based on Proposal B's text and diff.

=== ORIGINAL TASK ===
${prompt}
${reviewAttachmentRef}
=== DEEPSEEK R1 PROPOSAL & OUTPUT ===
${sanitizeForApi(cleanDeepseekPropBody, 5000)}

=== DEEPSEEK R1 GIT DIFF ===
${sanitizeForApi(deepseekProp.diff || '(No diff recorded)', 2500)}

Please provide your rigorous peer review in Thai (and English for technical terms):
1. จุดเด่นของแนวทางนี้ (Key Strengths)
2. จุดบกพร่อง ช่องโหว่ หรือ Edge Cases ที่อาจเกิดขึ้น (Flaws, Vulnerabilities & Edge Cases)
3. ข้อเสนอแนะในการปรับปรุงให้สมบูรณ์ยิ่งขึ้น (Actionable Improvements)`;

		let deepseekReviewTokens: TokenUsage | undefined;
		let codexReviewTokens: TokenUsage | undefined;
		const deepseekReviewPromise = (async () => {
			const revStep = await callKmitlDeepSeekStream(
				[
					{ role: 'system', content: 'You are a Senior Software Architect and Code Auditor providing high-standard constructive peer reviews in Thai.' },
					{ role: 'user', content: deepseekReviewPrompt }
				],
				16384
			);
			if (revStep.usageReported) {
				deepseekReviewTokens = recordedTokens(revStep.promptTokens, revStep.completionTokens, revStep.cachedTokens);
			}
			const think = revStep.thinking ? `<think>\n${revStep.thinking}\n</think>\n\n` : '';
			return (think + revStep.reply).trim();
		})().catch(err => `DeepSeek Review Error: ${err.message}`);

		const codexReviewPromise = (async () => {
			const res = await execMeteredCodex(target, codexReviewPrompt, 5 * 60 * 1000);
			codexReviewTokens = res.tokens;
			return res.logs;
		})().catch(err => `Codex Review Error: ${err.message}`);

		const [deepseekReviewOfCodex, codexReviewOfDeepSeek] = await Promise.all([
			deepseekReviewPromise,
			codexReviewPromise
		]);

		if (onEvent) await onEvent({ type: 'stage', stage: 'Stage 3: Consensus Harmonization...' });
		const mandateRules = taskType === 'general'
			? `=== YOUR MANDATE (ANALYSIS / ADVISORY MODE — STRICT TOKEN SAVING) ===
1. IMPORTANT: Do NOT run shell commands (\`rg\`, \`cat\`, \`git clone\`) to re-scan the repository from scratch, and do NOT modify or create any files in the workspace.
2. Synthesize the final authoritative Consensus Response directly from the verified facts in Proposal A, Proposal B, and both Peer Reviews below.
3. Conclude with a clear Consensus Summary in Thai explaining what was harmonized and why this consensus is superior to each individual proposal alone.`
			: `=== YOUR MANDATE ===
1. Synthesize the final agreed solution (Consensus Solution), taking the best parts of both proposals and solving all issues raised in the peer reviews.
2. Apply the final, production-ready code directly into the workspace files without unnecessary re-scanning.
3. Conclude with a clear Consensus Summary explaining what was harmonized and why this consensus is superior to each individual proposal alone.`;

		const cleanDeepseekRevBody = extractThoughtAndBody(deepseekReviewOfCodex || '').body || deepseekReviewOfCodex || '';
		const cleanCodexRevBody = extractThoughtAndBody(codexReviewOfDeepSeek || '').body || codexReviewOfDeepSeek || '';

		const consensusPrompt = `[TASK TYPE: CONSENSUS HARMONIZATION & FINAL IMPLEMENTATION]
You are the Lead Consensus Multi-Agent Orchestrator.
We have executed a multi-agent debate and peer review between OpenAI Codex and DeepSeek R1.

=== ORIGINAL TASK ===
${prompt}
${reviewAttachmentRef}
=== PROPOSAL A (Codex) ===
${cleanCodexPropBody.slice(0, 4500)}
Diff: ${sanitizeForApi(codexProp.diff || 'none', 2500)}

=== PEER REVIEW OF PROPOSAL A (by DeepSeek R1) ===
${cleanDeepseekRevBody.slice(0, 3500)}

=== PROPOSAL B (DeepSeek R1) ===
${cleanDeepseekPropBody.slice(0, 4500)}
Diff: ${sanitizeForApi(deepseekProp.diff || 'none', 2500)}

=== PEER REVIEW OF PROPOSAL B (by Codex) ===
${cleanCodexRevBody.slice(0, 3500)}

${mandateRules}`;

		try {
			await execAsync(`git checkout -b ${consensusBranch}`, { cwd: target });
		} catch (e) {}

		const finalSolution = await runCodexTask(
			target,
			consensusPrompt,
			consensusBranch,
			undefined,
			clonedRepo.cloned,
			'',
			processedAtt.imageRelPaths,
			{ signal, onEvent }
		);

		if (onEvent) await onEvent({ type: 'stage', stage: 'Stage 4: Automated Evidence Test Gate...' });
		const testEvidence = await runTestGate(target);
		finalSolution.testEvidence = testEvidence;

		const consensusData = {
			codexProposal: codexProp,
			deepseekProposal: deepseekProp,
			codexReviewOfDeepSeek,
			deepseekReviewOfCodex,
			finalSolution,
			testEvidence
		};

		const combinedTokens = addRecordedTokens(codexProp.tokens, deepseekProp.tokens, deepseekReviewTokens, codexReviewTokens, finalSolution.tokens);
		const generatedImages = collectWorkspaceImages(target, activeWorkspace, timestamp);

		saveTaskToHistory({
			id: job.id,
			workspace: activeWorkspace,
			prompt: rawPrompt,
			provider: 'Multi-Agent Consensus (Codex + DeepSeek)',
			branch: consensusBranch,
			status: 'Consensus Achieved',
			diff: finalSolution.diff,
			logs: `=== CONSENSUS FINAL HARMONIZATION ===\n${finalSolution.logs}\n\n=== PEER REVIEW: DEEPSEEK ON CODEX ===\n${deepseekReviewOfCodex}\n\n=== PEER REVIEW: CODEX ON DEEPSEEK ===\n${codexReviewOfDeepSeek}\n\n=== INITIAL CODEX PROPOSAL ===\n${codexProp.logs}\n\n=== INITIAL DEEPSEEK PROPOSAL ===\n${deepseekProp.logs}`,
			tokens: combinedTokens,
			mode: 'consensus',
			consensus: consensusData,
			testEvidence,
			parentTaskId: job.parentTaskId,
			durationMs: Date.now() - timestamp,
			generatedImages: generatedImages.length > 0 ? generatedImages : undefined,
			attachments: attachmentSummaryMeta
		});

		return {
			success: true,
			id: job.id,
			workspace: activeWorkspace,
			mode: 'consensus',
			consensus: consensusData,
			branch: consensusBranch,
			status: 'Consensus Achieved',
			diff: finalSolution.diff,
			logs: finalSolution.logs,
			testEvidence,
			generatedImages: generatedImages.length > 0 ? generatedImages : undefined,
			attachments: attachmentSummaryMeta,
			tokens: combinedTokens
		};
	}

	// Custom Registered Models
	const allModels = getModels();
	const matchedModel = allModels.find(m => m.id === provider);
	if (matchedModel && !matchedModel.isBuiltin) {
		const taskBranch = branch?.trim() || `agent/${matchedModel.id}-${timestamp}`;
		if (onEvent) await onEvent({ type: 'stage', stage: `Executing ${matchedModel.name}...` });
		const customPrompt = processedAtt.attachmentContext
			? `${prompt}\n\n=== ATTACHED FILES ===\n${processedAtt.attachmentContext}`
			: prompt;
		const result = await runCustomModelTask(matchedModel, target, customPrompt, taskBranch);

		if (onEvent) await onEvent({ type: 'stage', stage: 'Running Evidence Test Gate...' });
		const testEvidence = await runTestGate(target);
		result.testEvidence = testEvidence;
		const generatedImages = collectWorkspaceImages(target, activeWorkspace, timestamp);
		if (generatedImages.length > 0) result.generatedImages = generatedImages;

		saveTaskToHistory({
			id: job.id,
			workspace: activeWorkspace,
			prompt: rawPrompt,
			provider: result.provider,
			branch: result.branch,
			status: result.status,
			diff: result.diff,
			logs: result.logs,
			tokens: result.tokens,
			mode: 'single',
			testEvidence,
			parentTaskId: job.parentTaskId,
			durationMs: Date.now() - timestamp,
			generatedImages: generatedImages.length > 0 ? generatedImages : undefined,
			attachments: attachmentSummaryMeta
		});
		return { success: true, id: job.id, workspace: activeWorkspace, mode: 'single', ...result, testEvidence, generatedImages: generatedImages.length > 0 ? generatedImages : undefined, attachments: attachmentSummaryMeta };
	}

	// Default: Codex Only
	const taskBranch = branch?.trim() || `agent/codex-${timestamp}`;
	if (onEvent) await onEvent({ type: 'stage', stage: 'Executing OpenAI Codex...' });
	const result = await runCodexTask(
		target,
		prompt,
		taskBranch,
		undefined,
		clonedRepo.cloned,
		processedAtt.attachmentContext,
		processedAtt.imageRelPaths,
		{ signal, onEvent }
	);

	if (onEvent) await onEvent({ type: 'stage', stage: 'Running Evidence Test Gate...' });
	const testEvidence = await runTestGate(target);
	result.testEvidence = testEvidence;
	const generatedImages = collectWorkspaceImages(target, activeWorkspace, timestamp);
	if (generatedImages.length > 0) result.generatedImages = generatedImages;

	saveTaskToHistory({
		id: job.id,
		workspace: activeWorkspace,
		prompt: rawPrompt,
		provider: result.provider,
		branch: result.branch,
		status: result.status,
		diff: result.diff,
		logs: result.logs,
		answer: result.answer,
		tokens: result.tokens,
		mode: 'single',
		testEvidence,
		parentTaskId: job.parentTaskId,
		durationMs: Date.now() - timestamp,
		generatedImages: generatedImages.length > 0 ? generatedImages : undefined,
		attachments: attachmentSummaryMeta
	});

	return { success: true, id: job.id, workspace: activeWorkspace, mode: 'single', ...result, testEvidence, generatedImages: generatedImages.length > 0 ? generatedImages : undefined, attachments: attachmentSummaryMeta };
}
