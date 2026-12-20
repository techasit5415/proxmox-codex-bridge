import { exec, execFile } from 'child_process';
import util from 'util';
import path from 'path';
import fs from 'fs';
import type { TestEvidence, GitBranchInfo } from '../types';
import { getSanitizedEnv, isScratchWorkspace } from './workspace';

const execAsync = util.promisify(exec);
const execFileAsync = util.promisify(execFile);

export interface WorktreeContext {
	worktreePath: string;
	branchName: string;
	baseCommit: string;
}

export async function prepareWorktree(repoDir: string, branchName: string, prefix: string): Promise<WorktreeContext> {
	const env = getSanitizedEnv();
	try {
		await execAsync('git rev-parse HEAD', { cwd: repoDir, env });
	} catch {
		await execAsync('git init && git add -A && git commit -m "init workspace" --allow-empty', { cwd: repoDir, env });
	}

	const { stdout: headOut } = await execAsync('git rev-parse HEAD', { cwd: repoDir, env });
	const baseCommit = headOut.trim();

	const excludeFile = path.join(repoDir, '.git', 'info', 'exclude');
	try {
		const excl = fs.existsSync(excludeFile) ? fs.readFileSync(excludeFile, 'utf8') : '';
		if (!excl.includes('.worktrees')) {
			fs.appendFileSync(excludeFile, '\n.worktrees\n.worktrees/**\n');
		}
	} catch {}

	const worktreesBase = path.join(repoDir, '.worktrees');
	if (!fs.existsSync(worktreesBase)) {
		fs.mkdirSync(worktreesBase, { recursive: true });
	}

	const ts = Date.now();
	const rand = Math.random().toString(36).substring(2, 6);
	const worktreePath = path.join(worktreesBase, `${prefix}-${ts}-${rand}`);

	await execFileAsync('git', ['worktree', 'add', '-B', branchName, worktreePath, baseCommit], { cwd: repoDir, env });

	return { worktreePath, branchName, baseCommit };
}

export async function cleanupWorktree(repoDir: string, ctx: WorktreeContext, commitMsg?: string) {
	const env = getSanitizedEnv();
	try {
		if (commitMsg && fs.existsSync(ctx.worktreePath)) {
			try {
				await execFileAsync('git', ['add', '-A'], { cwd: ctx.worktreePath, env });
				await execFileAsync('git', ['commit', '-m', commitMsg, '--allow-empty'], { cwd: ctx.worktreePath, env });
			} catch {}
		}
	} catch {}

	try {
		await execFileAsync('git', ['worktree', 'remove', '--force', ctx.worktreePath], { cwd: repoDir, env });
	} catch {
		try {
			if (fs.existsSync(ctx.worktreePath)) {
				fs.rmSync(ctx.worktreePath, { recursive: true, force: true });
			}
		} catch {}
	}

	try {
		await execFileAsync('git', ['worktree', 'prune'], { cwd: repoDir, env });
	} catch {}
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
			} catch (err: any) {
				return {
					ran: true,
					passed: false,
					testCmd: 'npm test',
					type: 'test_suite',
					output: (err.stdout || '') + '\n' + (err.stderr || err.message),
					error: err.message
				};
			}
		}

		// 2. Python pytest or unittest
		const hasPytest =
			fs.existsSync(path.join(targetDir, 'pytest.ini')) ||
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
			const res = await execAsync('git diff --name-only HEAD~1 2>/dev/null || git status -s', {
				cwd: targetDir,
				env: safeEnv
			});
			diffFiles = res.stdout;
		} catch {}

		const files = diffFiles
			.split('\n')
			.map(f => f.trim().replace(/^..\s+/, ''))
			.filter(Boolean);
		const jsTsFiles = files.filter(f => f.endsWith('.js') || f.endsWith('.mjs') || f.endsWith('.cjs'));
		const pyFiles = files.filter(f => f.endsWith('.py'));

		const checkOutputs: string[] = [];
		let checkPassed = true;

		for (const f of jsTsFiles.slice(0, 10)) {
			const absF = path.join(targetDir, f);
			if (fs.existsSync(absF)) {
				try {
					await execFileAsync('node', ['--check', absF], { timeout: 10000, env: safeEnv });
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
					await execFileAsync('python3', ['-m', 'py_compile', absF], { timeout: 10000, env: safeEnv });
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

export function extractGitHubRepoUrl(prompt: string): { cloneUrl: string; repoFullName: string } | null {
	if (!prompt) return null;
	const match = prompt.match(
		/https?:\/\/github\.com\/([a-zA-Z0-9_.-]+)\/([a-zA-Z0-9_.-]+?)(?:\.git|\/|\s|$|[)>\]"',;])/i
	);
	if (!match) return null;
	const owner = match[1];
	const repo = match[2].replace(/\.git$/i, '');
	if (!owner || !repo) return null;
	return {
		cloneUrl: `https://github.com/${owner}/${repo}.git`,
		repoFullName: `${owner}/${repo}`
	};
}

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
		await execFileAsync('git', ['clone', '--depth', '1', gh.cloneUrl, tmpClone], {
			timeout: 60000,
			env: getSanitizedEnv()
		});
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

// ==========================================
// Dashboard Git Workflow Actions (Safe execFile)
// ==========================================

export function validateBranchName(branch: string): string {
	const clean = (branch || '').trim();
	if (!clean || clean.length > 120) {
		throw new Error('Invalid branch name');
	}
	if (!/^[a-zA-Z0-9._/\-]+$/.test(clean) || clean.startsWith('-') || clean.includes('..') || clean.endsWith('.lock')) {
		throw new Error(`Unsafe git branch name: ${clean}`);
	}
	return clean;
}

export async function getWorkspaceGitBranches(targetDir: string): Promise<GitBranchInfo> {
	const env = getSanitizedEnv();
	let current = '';
	let branches: string[] = [];
	let ahead = 0;
	let behind = 0;
	let hasRemote = false;

	try {
		const { stdout } = await execFileAsync('git', ['branch', '--show-current'], { cwd: targetDir, env });
		current = stdout.trim();
	} catch {}

	try {
		const { stdout } = await execFileAsync('git', ['branch', '--format=%(refname:short)'], { cwd: targetDir, env });
		branches = stdout.split('\n').map(b => b.trim()).filter(Boolean);
	} catch {}

	try {
		const { stdout } = await execFileAsync('git', ['remote'], { cwd: targetDir, env });
		hasRemote = Boolean(stdout.trim());
	} catch {}

	if (hasRemote && current) {
		try {
			const { stdout } = await execFileAsync('git', ['rev-list', '--left-right', '--count', `HEAD...@{upstream}`], {
				cwd: targetDir,
				env
			});
			const [a, b] = stdout.trim().split(/\s+/).map(Number);
			ahead = Number.isFinite(a) ? a : 0;
			behind = Number.isFinite(b) ? b : 0;
		} catch {}
	}

	return { current, branches, ahead, behind, hasRemote };
}

export async function getWorkspaceLiveDiff(targetDir: string): Promise<string> {
	const env = getSanitizedEnv();
	try {
		const { stdout } = await execFileAsync('git', ['diff'], { cwd: targetDir, env, maxBuffer: 5 * 1024 * 1024 });
		return stdout.trim();
	} catch {
		return '';
	}
}

export async function commitWorkspaceChanges(targetDir: string, message: string): Promise<{ output: string }> {
	const msg = (message || '').trim();
	if (!msg) throw new Error('Commit message is required');
	const env = getSanitizedEnv();
	await execFileAsync('git', ['add', '-A'], { cwd: targetDir, env });
	const { stdout, stderr } = await execFileAsync('git', ['commit', '-m', msg], { cwd: targetDir, env });
	return { output: (stdout + '\n' + stderr).trim() };
}

export async function pushWorkspaceBranch(targetDir: string, branch?: string): Promise<{ output: string }> {
	const env = getSanitizedEnv();
	const args = ['push', '-u', 'origin'];
	if (branch) {
		args.push(validateBranchName(branch));
	} else {
		args.push('HEAD');
	}
	const { stdout, stderr } = await execFileAsync('git', args, { cwd: targetDir, env, timeout: 60000 });
	return { output: (stdout + '\n' + stderr).trim() || 'Pushed successfully' };
}

export async function pullWorkspaceBranch(targetDir: string): Promise<{ output: string }> {
	const env = getSanitizedEnv();
	const { stdout, stderr } = await execFileAsync('git', ['pull', '--ff-only'], { cwd: targetDir, env, timeout: 60000 });
	return { output: (stdout + '\n' + stderr).trim() || 'Already up to date' };
}

export async function discardWorkspaceChanges(targetDir: string): Promise<{ output: string }> {
	const env = getSanitizedEnv();
	await execFileAsync('git', ['checkout', '--', '.'], { cwd: targetDir, env });
	const { stdout, stderr } = await execFileAsync('git', ['clean', '-fd'], { cwd: targetDir, env });
	return { output: (stdout + '\n' + stderr).trim() || 'Working tree restored to HEAD' };
}

export async function switchWorkspaceBranch(
	targetDir: string,
	branch: string,
	create = false
): Promise<{ output: string; branch: string }> {
	const safeBranch = validateBranchName(branch);
	const env = getSanitizedEnv();
	const args = create ? ['checkout', '-b', safeBranch] : ['checkout', safeBranch];
	const { stdout, stderr } = await execFileAsync('git', args, { cwd: targetDir, env });
	return {
		branch: safeBranch,
		output: (stdout + '\n' + stderr).trim() || `Switched to branch ${safeBranch}`
	};
}
