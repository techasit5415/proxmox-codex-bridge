import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { applyLocalCodeEdits } from '../localCodeEngine';
import { renderMarkdownToHtml } from '../markdown';
import { collectWorkspaceImages } from '../taskRunner';
import { isValidCronExpression, matchesCronExpression } from '../scheduler';
import {
	parseCodexRateLimitsFromJsonl,
	extractRateLimitFromHeaders,
	getContextRemainingInfo
} from '../quotaTracker';
import {
	checkPcCommandSafety,
	registerPcAgent,
	pollPcAgentCommands,
	executePcCommand,
	submitPcCommandResult,
	listPendingPcApprovals,
	resolvePcApproval,
	capturePcScreenshot,
	resetPcAgentStateForTests
} from '../pcAgent';
import { resolveSafeWorkspace, getSanitizedEnv, slugifyPrompt } from '../runner/workspace';
import { isSafePublicUrl, sanitizeForApi, extractAutoSearchQuery } from '../runner/web';
import { validateBranchName, extractGitHubRepoUrl } from '../runner/git';
import { resolveModelApiKey, maskApiKeyForClient, saveModels, getModels } from '../models';
import { encryptSecret, decryptSecret, isEncryptedSecret, resetSharedDbForTests } from '../db';
import { parseOpenAICompatibleResponse } from '../openaiCompat';
import { parseExplicitSlashTool, isLikelyPowerShellCommand } from '../slashTools';
import {
	registerTaskAbort,
	abortRunningTask,
	unregisterTaskAbort,
	isTaskAbortRegistered
} from '../runner/abortRegistry';
import {
	saveTaskToHistory,
	getTaskById,
	searchHistory,
	getThreadChain,
	getSessionMessages,
	getUsageAnalytics,
	deleteTaskById,
	resetHistoryDbForTests
} from '../history';

describe('Workspace Security & Environment Hygiene', () => {
	it('resolves valid workspace names safely inside baseDir', () => {
		const base = path.resolve('test-workspaces');
		const resolved = resolveSafeWorkspace('my-repo', base);
		expect(resolved).toBe(path.resolve(base, 'my-repo'));
	});

	it('rejects directory traversal and separator attacks', () => {
		const base = path.resolve('test-workspaces');
		expect(() => resolveSafeWorkspace('../etc', base)).toThrow(/Forbidden|Invalid/);
		expect(() => resolveSafeWorkspace('foo/bar', base)).toThrow(/Invalid/);
		expect(() => resolveSafeWorkspace('foo\\bar', base)).toThrow(/Invalid/);
		expect(() => resolveSafeWorkspace('.', base)).toThrow(/Invalid/);
		expect(() => resolveSafeWorkspace('..', base)).toThrow(/Invalid/);
		expect(() => resolveSafeWorkspace('', base)).toThrow(/required|Invalid/);
	});

	afterEach(() => vi.unstubAllEnvs());

	it('keeps child processes on UTF-8 when the host uses the C locale', () => {
		vi.stubEnv('LANG', 'C');
		vi.stubEnv('LC_ALL', 'C');
		expect(getSanitizedEnv()).toMatchObject({ LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' });
	});

	it('strips host secrets from getSanitizedEnv()', () => {
		vi.stubEnv('BRIDGE_API_KEY', 'super-secret-bridge-key');
		vi.stubEnv('DISCORD_WEBHOOK_URL', 'https://discord.com/api/webhooks/123/secret');
		vi.stubEnv('KMITL_TOKEN', 'secret-kmitl-token');

		const env = getSanitizedEnv();
		expect(env.BRIDGE_API_KEY).toBeUndefined();
		expect(env.DISCORD_WEBHOOK_URL).toBeUndefined();
		expect(env.KMITL_TOKEN).toBeUndefined();
		expect(env.LANG).toBe('C.UTF-8');
	});

	it('slugifies Thai and English prompts cleanly', () => {
		const slug = slugifyPrompt('ช่วยแก้บั๊ก Login Page!');
		expect(slug).toMatch(/^temp-.+-[a-z0-9]{4}$/);
	});
});

describe('SSRF Guard & Git Safety', () => {
	it('allows public http/https URLs and blocks private/internal hosts', () => {
		expect(isSafePublicUrl('https://github.com/sveltejs/kit')).toBe(true);
		expect(isSafePublicUrl('http://localhost:3000/api')).toBe(false);
		expect(isSafePublicUrl('http://127.0.0.1:6379')).toBe(false);
		expect(isSafePublicUrl('http://192.168.5.159:3000')).toBe(false);
		expect(isSafePublicUrl('http://10.0.0.5/admin')).toBe(false);
		expect(isSafePublicUrl('http://169.254.169.254/latest/meta-data')).toBe(false);
		expect(isSafePublicUrl('file:///etc/passwd')).toBe(false);
	});

	it('validates safe git branch names and blocks injection', () => {
		expect(validateBranchName('feat/sqlite-fts5')).toBe('feat/sqlite-fts5');
		expect(validateBranchName('agent/codex-12345')).toBe('agent/codex-12345');
		expect(() => validateBranchName('-flag')).toThrow(/Unsafe/);
		expect(() => validateBranchName('main; rm -rf /')).toThrow(/Unsafe/);
		expect(() => validateBranchName('a..b')).toThrow(/Unsafe/);
	});

	it('extracts GitHub repo URLs from prompt text', () => {
		const res = extractGitHubRepoUrl('Please audit https://github.com/owner/my-repo.git thanks');
		expect(res).toEqual({
			cloneUrl: 'https://github.com/owner/my-repo.git',
			repoFullName: 'owner/my-repo'
		});
	});

	it('sanitizes ANSI codes and truncates long strings', () => {
		const cleaned = sanitizeForApi('\x1b[31mError\x1b[0m ' + 'a'.repeat(50), 20);
		expect(cleaned).not.toContain('\x1b');
		expect(cleaned).toContain('truncated');
	});
});

describe('Model Secret Hygiene & Abort Registry', () => {
	it('resolves env:VAR_NAME references without storing plaintext', () => {
		process.env.TEST_BRIDGE_SECRET = 'resolved-secret-value';
		expect(resolveModelApiKey('env:TEST_BRIDGE_SECRET')).toBe('resolved-secret-value');
		expect(maskApiKeyForClient('env:TEST_BRIDGE_SECRET')).toBe('env:TEST_BRIDGE_SECRET');
		expect(maskApiKeyForClient('sk-1234567890abcdef')).toBe('sk-...cdef');
		delete process.env.TEST_BRIDGE_SECRET;
	});

	it('registers, aborts, and unregisters active task controllers', () => {
		const ctrl = registerTaskAbort('task_abort_test');
		expect(isTaskAbortRegistered('task_abort_test')).toBe(true);
		expect(ctrl.signal.aborted).toBe(false);

		expect(abortRunningTask('task_abort_test', 'User clicked stop')).toBe(true);
		expect(ctrl.signal.aborted).toBe(true);

		unregisterTaskAbort('task_abort_test');
		expect(isTaskAbortRegistered('task_abort_test')).toBe(false);
		expect(abortRunningTask('task_abort_test')).toBe(false);
	});
});

describe('SQLite FTS5 History Store, Follow-up Threads & Analytics', () => {
	const prevDbPath = process.env.BRIDGE_DB_PATH;

	beforeEach(() => {
		process.env.BRIDGE_DB_PATH = ':memory:';
		resetHistoryDbForTests();
	});

	afterEach(() => {
		resetHistoryDbForTests();
		if (prevDbPath === undefined) delete process.env.BRIDGE_DB_PATH;
		else process.env.BRIDGE_DB_PATH = prevDbPath;
	});

	it('stores, searches via FTS5, links follow-up threads, computes analytics, and deletes tasks', () => {
		const t1 = saveTaskToHistory({
			id: 'task_root_1',
			workspace: 'my-app',
			provider: 'Codex (gpt-6.1-sol)',
			prompt: 'Implement Redis caching layer for user profiles',
			branch: 'agent/codex-1',
			status: 'Clean',
			mode: 'single',
			durationMs: 4200,
			logs: 'Added ioredis client wrapper',
			tokens: { total_tokens: 1500, input_tokens: 1000, cached_input_tokens: 300, output_tokens: 500, net_tokens: 1200 }
		});

		const t2 = saveTaskToHistory({
			id: 'task_child_2',
			workspace: 'my-app',
			provider: 'DeepSeek R1 (14b GPU)',
			prompt: 'Add TTL expiration and unit tests for cache',
			branch: 'agent/deepseek-2',
			status: 'Clean',
			mode: 'single',
			parentTaskId: t1.id,
			durationMs: 6800,
			logs: 'Configured 300s TTL',
			tokens: { total_tokens: 2000, input_tokens: 1200, cached_input_tokens: 0, output_tokens: 800, net_tokens: 2000 }
		});

		expect(getTaskById(t1.id)?.prompt).toContain('Redis caching');

		// FTS5 search
		const searchRes = searchHistory({ query: 'Redis', workspace: 'my-app' });
		expect(searchRes.engine).toBe('sqlite');
		expect(searchRes.total).toBe(1);
		expect(searchRes.items[0].id).toBe(t1.id);

		// Multi-turn follow-up thread chain & unified session messages (from either root or child)
		const chain = getThreadChain(t2.id);
		expect(chain.map((c) => c.id)).toEqual([t1.id, t2.id]);
		expect(getSessionMessages(t1.id).map((c) => c.id)).toEqual([t1.id, t2.id]);
		expect(getSessionMessages(t2.id).map((c) => c.id)).toEqual([t1.id, t2.id]);

		// Analytics aggregation
		const stats = getUsageAnalytics(14);
		expect(stats.storageEngine).toBe('sqlite');
		expect(stats.totalTasks).toBe(2);
		expect(stats.completedTasks).toBe(2);
		expect(stats.totalTokens).toBe(3500);
		expect(stats.netTokens).toBe(3200);
		expect(stats.avgDurationMs).toBe(5500);
		expect(stats.byProvider.length).toBe(2);

		// Deletion
		expect(deleteTaskById(t2.id)).toBe(true);
		expect(getTaskById(t2.id)).toBeNull();
	});
});

describe('Local Code Engine Indentation-Tolerant Patching', () => {
	it('applies surgical patches even when LLM indentation drifts slightly', () => {
		const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-patch-test-'));
		try {
			const filePath = path.join(tmpDir, 'math.ts');
			fs.writeFileSync(filePath, 'export function add(a: number, b: number) {\n\treturn a - b;\n}\n', 'utf8');

			// Model outputs spaces instead of tab in SEARCH block
			const reply = `patch:math.ts\n<<<SEARCH\n  return a - b;\n===\n  return a + b;\n>>>REPLACE`;
			const res = applyLocalCodeEdits(tmpDir, reply);

			expect(res.patchErrors).toEqual([]);
			expect(res.modifiedFiles).toEqual(['math.ts']);
			expect(fs.readFileSync(filePath, 'utf8')).toContain('\treturn a + b;');
		} finally {
			fs.rmSync(tmpDir, { recursive: true, force: true });
		}
	});
});

describe('XSS-Safe Markdown Renderer', () => {
	it('renders bold, inline code, fenced code blocks, lists, and escapes raw HTML', () => {
		const md = [
			'# สรุปผล',
			'ผมคือ **Codex** ใช้ `npm test` และ <script>alert(1)</script>',
			'- ข้อ 1',
			'- ข้อ 2',
			'```ts',
			'const x = 1 < 2;',
			'```'
		].join('\n');

		const html = renderMarkdownToHtml(md);
		expect(html).toContain('<h1');
		expect(html).toContain('<strong');
		expect(html).toContain('Codex</strong>');
		expect(html).toContain('<code');
		expect(html).toContain('<ul');
		expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
		expect(html).not.toContain('<script>');
		expect(html).toContain('data-copy-code="1"');
	});

	it('renders full GFM features (h5/h6, alerts, task lists, nested lists, aligned tables, html preview button)', () => {
		const md = [
			'##### หัวข้อย่อย 5',
			'###### หัวข้อย่อย 6',
			'> [!WARNING]',
			'> ระวัง Production',
			'- [x] เสร็จแล้ว',
			'- [ ] ยังไม่เสร็จ',
			'  - ข้อย่อย',
			'| ซ้าย | กลาง | ขวา |',
			'| :--- | :---: | ---: |',
			'| A | B | C |',
			'```html',
			'<h1>Hello</h1>',
			'```',
			'```svg',
			'<svg viewBox="0 0 10 10"></svg>',
			'```'
		].join('\n');

		const html = renderMarkdownToHtml(md);
		expect(html).toContain('<h5');
		expect(html).toContain('<h6');
		expect(html).toContain('Warning');
		expect(html).toContain('ระวัง Production');
		expect(html).toContain('type="checkbox" disabled checked');
		expect(html).toContain('line-through');
		expect(html).toContain('ข้อย่อย');
		expect(html).toContain('text-center');
		expect(html).toContain('text-right');
		expect(html).toContain('data-preview-html="1" data-preview-lang="html"');
		expect(html).toContain('data-preview-html="1" data-preview-lang="svg"');
		expect(html).not.toContain('<h1>Hello</h1>');
	});
});

describe('Codex Built-in Image Harvesting (collectWorkspaceImages)', () => {
	it('harvests newly generated images from $CODEX_HOME/generated_images into workspace and ignores stale files', () => {
		const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-img-test-'));
		try {
			const wsDir = path.join(tmpRoot, 'ws-space-cat');
			const codexHome = path.join(tmpRoot, 'codex-home');
			const codexGenDir = path.join(codexHome, 'generated_images', '2026');
			fs.mkdirSync(wsDir, { recursive: true });
			fs.mkdirSync(codexGenDir, { recursive: true });

			// Stale image created 10 minutes before task start
			const stalePath = path.join(codexGenDir, 'old_cat.png');
			fs.writeFileSync(stalePath, Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]));
			const oldDate = new Date(Date.now() - 10 * 60 * 1000);
			fs.utimesSync(stalePath, oldDate, oldDate);

			const taskStartMs = Date.now();

			// Fresh image created by Codex built-in image_gen
			const freshPath = path.join(codexGenDir, 'astronaut_cat.png');
			fs.writeFileSync(freshPath, Buffer.from([0x89, 0x50, 0x4e, 0x47, 5, 6, 7, 8, 9]));

			const urls = collectWorkspaceImages(wsDir, 'ws-space-cat', taskStartMs, [codexHome]);

			expect(urls).toEqual([
				'/api/workspaces/ws-space-cat/file?path=generated_images%2Fastronaut_cat.png'
			]);
			expect(fs.existsSync(path.join(wsDir, 'generated_images', 'astronaut_cat.png'))).toBe(true);
			expect(fs.existsSync(path.join(wsDir, 'generated_images', 'old_cat.png'))).toBe(false);
		} finally {
			fs.rmSync(tmpRoot, { recursive: true, force: true });
		}
	});
});

describe('Cron Scheduler Expression Matching', () => {
	it('validates and evaluates 5-field cron expressions accurately', () => {
		expect(isValidCronExpression('0 9 * * *')).toBe(true);
		expect(isValidCronExpression('*/15 * * * 1-5')).toBe(true);
		expect(isValidCronExpression('bad cron')).toBe(false);
		expect(isValidCronExpression('0 9 * *')).toBe(false);

		const mon0900 = new Date(2026, 11, 21, 9, 0, 0); // Monday 09:00
		const mon0915 = new Date(2026, 11, 21, 9, 15, 0); // Monday 09:15
		expect(matchesCronExpression('0 9 * * 1', mon0900)).toBe(true);
		expect(matchesCronExpression('0 9 * * 2', mon0900)).toBe(false);
		expect(matchesCronExpression('*/15 9 * * 1-5', mon0915)).toBe(true);
		expect(matchesCronExpression('0 9 * * *', mon0915)).toBe(false);
	});
});

describe('Windows Outbound PC Agent Safety & Long-Poll Roundtrip', () => {
	beforeEach(() => resetPcAgentStateForTests());
	afterEach(() => resetPcAgentStateForTests());

	it('blocks destructive system commands and allows normal developer commands', () => {
		expect(checkPcCommandSafety('Format-Volume -DriveLetter C').safe).toBe(false);
		expect(checkPcCommandSafety('diskpart /s wipe.txt').safe).toBe(false);
		expect(checkPcCommandSafety('shutdown /s /t 0').safe).toBe(false);
		expect(checkPcCommandSafety('reg delete HKLM\\SOFTWARE\\Test /f').safe).toBe(false);
		expect(checkPcCommandSafety('rm -rf /').safe).toBe(false);

		expect(checkPcCommandSafety('nvidia-smi').safe).toBe(true);
		expect(checkPcCommandSafety('Get-Process | Select-Object -First 5').safe).toBe(true);
		expect(checkPcCommandSafety('git status').safe).toBe(true);
	});

	it('dispatches a command to a polling agent and resolves with stdout/exitCode', async () => {
		const agent = registerPcAgent({
			agentId: 'win-test-1',
			hostname: 'DESKTOP-TEST',
			platform: 'win32',
			username: 'techa'
		});
		expect(agent.online).toBe(true);

		const pollPromise = pollPcAgentCommands('win-test-1', 5000);
		const execPromise = executePcCommand('win-test-1', 'echo hello');

		const cmds = await pollPromise;
		expect(cmds.length).toBe(1);
		expect(cmds[0].command).toBe('echo hello');

		const recorded = submitPcCommandResult({
			cmdId: cmds[0].cmdId,
			agentId: 'win-test-1',
			exitCode: 0,
			stdout: 'hello\n',
			stderr: '',
			durationMs: 42
		});
		expect(recorded).toBe(true);

		const result = await execPromise;
		expect(result.ok).toBe(true);
		expect(result.exitCode).toBe(0);
		expect(result.stdout).toBe('hello\n');
	});

	it('classifies medium-risk commands as needs_approval and enforces Approve/Reject in Approval Gate', async () => {
		expect(checkPcCommandSafety('Remove-Item C:\\temp\\foo.txt').risk).toBe('needs_approval');
		expect(checkPcCommandSafety('Stop-Process -Name notepad').risk).toBe('needs_approval');
		expect(checkPcCommandSafety('nvidia-smi').risk).toBe('safe');
		expect(checkPcCommandSafety('diskpart').risk).toBe('blocked');

		registerPcAgent({ agentId: 'win-appr-1', hostname: 'DESKTOP-APPR', platform: 'win32', username: 'techa' });

		// 1. Reject flow: command must NOT be dispatched
		const rejectPromise = executePcCommand('win-appr-1', 'Stop-Process -Name notepad', { approvalTimeoutMs: 5000 });
		await new Promise((r) => setTimeout(r, 10));
		const pending1 = listPendingPcApprovals();
		expect(pending1.length).toBe(1);
		expect(resolvePcApproval(pending1[0].approvalId, 'reject')).toBe(true);
		const rejectedRes = await rejectPromise;
		expect(rejectedRes.ok).toBe(false);
		expect(rejectedRes.blockedReason).toContain('Rejected');

		// 2. Approve flow: command IS dispatched after approval
		const pollPromise = pollPcAgentCommands('win-appr-1', 5000);
		const approvePromise = executePcCommand('win-appr-1', 'Remove-Item C:\\temp\\a.tmp', { approvalTimeoutMs: 5000 });
		await new Promise((r) => setTimeout(r, 10));
		const pending2 = listPendingPcApprovals();
		expect(pending2.length).toBe(1);
		expect(resolvePcApproval(pending2[0].approvalId, 'approve')).toBe(true);

		const cmds = await pollPromise;
		expect(cmds.length).toBe(1);
		submitPcCommandResult({ cmdId: cmds[0].cmdId, agentId: 'win-appr-1', exitCode: 0, stdout: 'removed', stderr: '' });
		const approvedRes = await approvePromise;
		expect(approvedRes.ok).toBe(true);
		expect(approvedRes.stdout).toBe('removed');
	});

	it('captures a screenshot via PC Agent and saves valid PNG file', async () => {
		registerPcAgent({ agentId: 'win-scr-1', hostname: 'DESKTOP-SCR', platform: 'win32', username: 'techa' });
		const pollPromise = pollPcAgentCommands('win-scr-1', 5000);
		const shotPromise = capturePcScreenshot('win-scr-1');

		const cmds = await pollPromise;
		expect(cmds.length).toBe(1);
		expect(cmds[0].type).toBe('screenshot');

		// Minimal valid PNG header + padding (>100 bytes)
		const fakePng = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(120, 1)]);
		submitPcCommandResult({
			cmdId: cmds[0].cmdId,
			agentId: 'win-scr-1',
			exitCode: 0,
			stdout: 'Captured',
			stderr: '',
			imageBase64: fakePng.toString('base64')
		});

		const shot = await shotPromise;
		expect(shot.url).toContain('/api/pc-agent/screenshot?file=');
		expect(fs.existsSync(shot.filePath)).toBe(true);
		try {
			fs.unlinkSync(shot.filePath);
		} catch {}
	});
});

describe('Cloud AI Token Quota Tracker (OpenAI / Claude / Gemini)', () => {
	it('parses Codex CLI session JSONL rate_limits accurately', () => {
		const sampleJsonl = JSON.stringify({
			timestamp: '2026-12-20T16:55:00.000Z',
			type: 'event_msg',
			payload: {
				type: 'token_count',
				info: { model_context_window: 200000 },
				rate_limits: {
					plan_type: 'plus',
					primary: { used_percent: 24, window_minutes: 300, resets_at: 1797800000 },
					secondary: { used_percent: 12.5, window_minutes: 10080, resets_at: 1798300000 }
				}
			}
		});
		const parsed = parseCodexRateLimitsFromJsonl(sampleJsonl);
		expect(parsed?.available).toBe(true);
		expect(parsed?.primary?.remainingPercent).toBe(76);
		expect(parsed?.primary?.label).toBe('5h Window');
		expect(parsed?.secondary?.remainingPercent).toBe(87.5);
		expect(parsed?.secondary?.label).toBe('7d Window');
	});

	it('extracts live remaining % from OpenAI and Claude HTTP rate-limit headers', () => {
		const openaiLimit = extractRateLimitFromHeaders('openai', {
			'x-ratelimit-remaining-tokens': '150000',
			'x-ratelimit-limit-tokens': '200000',
			'x-ratelimit-reset-tokens': '12s'
		});
		expect(openaiLimit?.remainingPercent).toBe(75);

		const claudeLimit = extractRateLimitFromHeaders('claude', {
			'anthropic-ratelimit-tokens-remaining': '320000',
			'anthropic-ratelimit-tokens-limit': '400000'
		});
		expect(claudeLimit?.remainingPercent).toBe(80);
	});

	it('computes context window remaining % only for OpenAI, Claude, and Gemini (not Local AI)', () => {
		expect(getContextRemainingInfo('Codex', 60000)?.remainingPercent).toBe(70);
		expect(getContextRemainingInfo('Claude 3.5 Sonnet', 50000)?.remainingPercent).toBe(75);
		expect(getContextRemainingInfo('Gemini 2.5 Pro', 200000)?.remainingPercent).toBe(80);
		expect(getContextRemainingInfo('DeepSeek R1 (14b GPU)', 60000)).toBeNull();
		expect(getContextRemainingInfo('KMITL GPU (qwen2.5-coder)', 60000)).toBeNull();
	});
});

describe('Unified SQLite Store & AES-256-GCM API Key Encryption', () => {
	let tmpDir: string;
	let origHist: string | undefined;
	let origModels: string | undefined;

	beforeEach(() => {
		tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-unified-sqlite-'));
		origHist = process.env.HISTORY_FILE;
		origModels = process.env.MODELS_FILE;
		process.env.HISTORY_FILE = path.join(tmpDir, 'tasks_history.json');
		process.env.MODELS_FILE = path.join(tmpDir, 'models.json');
		resetSharedDbForTests();
	});

	afterEach(() => {
		resetSharedDbForTests();
		if (origHist === undefined) delete process.env.HISTORY_FILE;
		else process.env.HISTORY_FILE = origHist;
		if (origModels === undefined) delete process.env.MODELS_FILE;
		else process.env.MODELS_FILE = origModels;
		fs.rmSync(tmpDir, { recursive: true, force: true });
	});

	it('encrypts raw API keys with AES-256-GCM in SQLite while preserving env: references', () => {
		const rawKey = 'sk-ant-api03-super-secret-value-12345';
		const enc = encryptSecret(rawKey);
		expect(isEncryptedSecret(enc)).toBe(true);
		expect(enc).not.toContain(rawKey);
		expect(decryptSecret(enc)).toBe(rawKey);
		expect(encryptSecret('env:ANTHROPIC_API_KEY')).toBe('env:ANTHROPIC_API_KEY');

		saveModels([
			{
				id: 'claude-custom',
				name: 'Claude 3.7 Sonnet',
				type: 'anthropic',
				apiKey: rawKey,
				modelId: 'claude-3-7-sonnet-latest',
				active: true,
				inConsensus: false
			}
		]);

		const loaded = getModels();
		expect(loaded.length).toBe(1);
		expect(isEncryptedSecret(loaded[0].apiKey)).toBe(true);
		expect(loaded[0].apiKey).not.toContain(rawKey);
		expect(resolveModelApiKey(loaded[0].apiKey)).toBe(rawKey);
		expect(maskApiKeyForClient(loaded[0].apiKey)).toBe('sk-...2345');
	});
});

describe('OpenAI-Compatible Response Parser (MiniMax / Reasoning / Errors)', () => {
	it('parses standard content and reasoning_content responses', () => {
		const std = parseOpenAICompatibleResponse({
			choices: [{ message: { content: 'Hello!' }, finish_reason: 'stop' }]
		});
		expect(std).toEqual({ ok: true, content: 'Hello!', thinking: '', finishReason: 'stop' });

		const thinkOnly = parseOpenAICompatibleResponse({
			choices: [{ message: { content: null, reasoning_content: 'Let me think...' }, finish_reason: 'length' }]
		});
		expect(thinkOnly).toEqual({ ok: true, content: '', thinking: 'Let me think...', finishReason: 'length' });
	});

	it('catches HTTP-200 MiniMax base_resp errors, error objects, and empty choices', () => {
		const mmErr = parseOpenAICompatibleResponse({
			base_resp: { status_code: 2013, status_msg: 'invalid params: unknown model MiniMax-M4' },
			choices: null
		});
		expect(mmErr.ok).toBe(false);
		if (!mmErr.ok) expect(mmErr.error).toContain('2013');

		const stdErr = parseOpenAICompatibleResponse({
			error: { message: 'Incorrect API key provided' }
		});
		expect(stdErr.ok).toBe(false);
		if (!stdErr.ok) expect(stdErr.error).toContain('Incorrect API key');

		const empty = parseOpenAICompatibleResponse({ choices: [] });
		expect(empty.ok).toBe(false);
		if (!empty.ok) expect(empty.error).toContain('Empty response');
	});
});

describe('Auto Web Search Query Extractor', () => {
	it('extracts clean queries from Thai/English search requests and skips non-search prompts', () => {
		expect(extractAutoSearchQuery('ค้นหาเกี่ยว nvda')).toBe('nvda');
		expect(extractAutoSearchQuery('ช่วยหาข้อมูลเกี่ยวกับ SvelteKit 5 ให้หน่อยครับ')).toBe('SvelteKit 5');
		expect(extractAutoSearchQuery('search for latest NVDA stock news')).toBe('latest NVDA stock news');
		expect(extractAutoSearchQuery('refactor this function to use async/await')).toBeNull();
		expect(extractAutoSearchQuery('กรุงเทพใช้เขตเวลาอะไร')).toBeNull();
	});
});

describe('Explicit Slash Tool Parser', () => {
	it('parses valid /tool commands and rejects missing required args or unknown commands', () => {
		expect(parseExplicitSlashTool('/search nvda news')).toEqual({
			command: '/search',
			tool: 'WEB_SEARCH',
			arg: 'nvda news'
		});
		expect(parseExplicitSlashTool('/screen')).toEqual({
			command: '/screen',
			tool: 'PC_SCREENSHOT',
			arg: ''
		});
		expect(parseExplicitSlashTool('/pc Get-Process')).toEqual({
			command: '/pc',
			tool: 'PC_EXEC',
			arg: 'Get-Process'
		});
		expect(parseExplicitSlashTool('/search')).toBeNull();
		expect(parseExplicitSlashTool('/unknown foo')).toBeNull();
		expect(parseExplicitSlashTool('hello world')).toBeNull();
	});

	it('distinguishes direct PowerShell commands from natural-language /pc requests', () => {
		expect(isLikelyPowerShellCommand('nvidia-smi')).toBe(true);
		expect(isLikelyPowerShellCommand('Get-Process | Sort-Object CPU -Descending')).toBe(true);
		expect(isLikelyPowerShellCommand('ipconfig')).toBe(true);
		expect(isLikelyPowerShellCommand('git status')).toBe(true);
		expect(isLikelyPowerShellCommand('ดูว่าเครื่องกินแรมเท่าไหร่')).toBe(false);
		expect(isLikelyPowerShellCommand('check how much disk space is free')).toBe(false);
	});
});
