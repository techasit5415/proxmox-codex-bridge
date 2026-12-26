import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { execFile, spawn } from 'child_process';
import util from 'util';
import fs from 'fs';
import path from 'path';

const execFileAsync = util.promisify(execFile);

const g = globalThis as unknown as {
	__bridgeSelfUpdating?: boolean;
	__bridgeSelfUpdateStartedAt?: number;
};

function getRepoRoot(): string {
	const cwd = process.cwd();
	if (path.basename(cwd) === 'dashboard') {
		return path.resolve(cwd, '..');
	}
	return cwd;
}

function getLogPath(repoRoot: string): string {
	const logDir = path.join(repoRoot, 'logs');
	fs.mkdirSync(logDir, { recursive: true });
	return path.join(logDir, 'self-update.log');
}

function readTail(filePath: string, maxChars = 2500): string {
	try {
		if (!fs.existsSync(filePath)) return '';
		const content = fs.readFileSync(filePath, 'utf8');
		return content.length > maxChars ? content.slice(-maxChars) : content;
	} catch {
		return '';
	}
}

export const GET: RequestHandler = async ({ url }) => {
	const repoRoot = getRepoRoot();
	const shouldFetch = url.searchParams.get('fetch') !== '0';
	const logPath = getLogPath(repoRoot);
	const lastLog = readTail(logPath);

	let currentCommit = '';
	let latestCommit = '';
	let behindCount = 0;
	let commits: string[] = [];
	let checkError = '';

	try {
		const { stdout: headOut } = await execFileAsync('git', ['rev-parse', '--short', 'HEAD'], {
			cwd: repoRoot,
			timeout: 5000
		});
		currentCommit = headOut.trim();

		if (shouldFetch) {
			await execFileAsync('git', ['fetch', '--quiet', 'origin', 'main'], {
				cwd: repoRoot,
				timeout: 12000
			});
		}

		const { stdout: remoteOut } = await execFileAsync('git', ['rev-parse', '--short', 'origin/main'], {
			cwd: repoRoot,
			timeout: 5000
		});
		latestCommit = remoteOut.trim();

		const { stdout: countOut } = await execFileAsync('git', ['rev-list', '--count', 'HEAD..origin/main'], {
			cwd: repoRoot,
			timeout: 5000
		});
		behindCount = parseInt(countOut.trim(), 10) || 0;

		if (behindCount > 0) {
			const { stdout: logOut } = await execFileAsync(
				'git',
				['log', '--oneline', '-n', '8', 'HEAD..origin/main'],
				{ cwd: repoRoot, timeout: 5000 }
			);
			commits = logOut
				.trim()
				.split('\n')
				.map((l) => l.trim())
				.filter(Boolean);
		}
	} catch (err: any) {
		checkError = err?.message || 'Failed to check git updates';
	}

	const lastFailedIdx = lastLog.lastIndexOf('=== UPDATE_FAILED ===');
	const lastOkIdx = lastLog.lastIndexOf('=== UPDATE_OK ===');
	const finished = lastFailedIdx >= 0 || lastOkIdx >= 0;
	const lastFailed = lastFailedIdx > lastOkIdx;

	if (g.__bridgeSelfUpdating && finished) {
		g.__bridgeSelfUpdating = false;
	}

	const updating =
		Boolean(g.__bridgeSelfUpdating) &&
		Date.now() - (g.__bridgeSelfUpdateStartedAt || 0) < 180_000;

	return json({
		currentCommit,
		latestCommit,
		behindCount,
		hasUpdate: behindCount > 0,
		commits,
		updating,
		lastLog,
		lastFailed,
		checkError: checkError || undefined
	});
};

export const POST: RequestHandler = async () => {
	if (process.platform === 'win32') {
		return json(
			{ ok: false, error: 'Self-update button is only supported on the Linux Proxmox server (PM2).' },
			{ status: 400 }
		);
	}

	const repoRoot = getRepoRoot();
	const logPath = getLogPath(repoRoot);
	const prevLog = readTail(logPath, 500);
	const prevFinished = prevLog.includes('=== UPDATE_FAILED ===') || prevLog.includes('=== UPDATE_OK ===');

	if (g.__bridgeSelfUpdating && !prevFinished && Date.now() - (g.__bridgeSelfUpdateStartedAt || 0) < 180_000) {
		return json({ ok: false, error: 'An update is already running.' }, { status: 409 });
	}
	const ts = new Date().toISOString();

	try {
		fs.writeFileSync(logPath, `=== UPDATE_STARTED ${ts} ===\n`, 'utf8');
	} catch (err: any) {
		return json({ ok: false, error: `Cannot write update log: ${err?.message || err}` }, { status: 500 });
	}

	g.__bridgeSelfUpdating = true;
	g.__bridgeSelfUpdateStartedAt = Date.now();

	// Hardcoded safe script written to disk (avoids shell-escaping bugs with newlines/quotes).
	// Uses `set -e` so PM2 will NOT restart if git pull or npm run build fails.
	const scriptPath = path.join(repoRoot, 'logs', 'self-update.sh');
	const scriptLines = [
		'#!/usr/bin/env bash',
		'set -e',
		`LOG=${JSON.stringify(logPath)}`,
		'exec >> "$LOG" 2>&1',
		'trap \'rc=$?; if [ "$rc" -ne 0 ]; then echo "EXIT CODE: $rc"; echo "=== UPDATE_FAILED ==="; fi\' EXIT',
		`cd ${JSON.stringify(repoRoot)}`,
		'echo "[1/3] git pull --ff-only origin main"',
		'git pull --ff-only origin main',
		'echo "[2/3] dashboard npm run build"',
		'cd dashboard && npm run build',
		'echo "[3/3] pm2 restart proxmox-codex-bridge --update-env"',
		'echo "=== UPDATE_OK ==="',
		'sleep 1',
		'pm2 restart proxmox-codex-bridge --update-env'
	];

	try {
		fs.writeFileSync(scriptPath, scriptLines.join('\n') + '\n', { encoding: 'utf8', mode: 0o700 });
	} catch (err: any) {
		g.__bridgeSelfUpdating = false;
		return json({ ok: false, error: `Cannot write update script: ${err?.message || err}` }, { status: 500 });
	}

	const logFd = fs.openSync(logPath, 'a');
	const child = spawn('bash', [scriptPath], {
		detached: true,
		stdio: ['ignore', logFd, logFd],
		cwd: repoRoot,
		env: {
			...process.env,
			PATH: `/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:${process.env.PATH || ''}`
		}
	});
	child.unref();
	try {
		fs.closeSync(logFd);
	} catch {}

	return json({ ok: true, started: true, startedAt: ts }, { status: 202 });
};
