import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { envConfig } from './env';

export interface PcAgentInfo {
	agentId: string;
	hostname: string;
	platform: string;
	arch: string;
	username: string;
	cwd: string;
	cpus?: number;
	totalMemGb?: number;
	connectedAt: number;
	lastSeenAt: number;
	online: boolean;
}

export interface PcCommandRequest {
	cmdId: string;
	agentId: string;
	type: 'shell' | 'screenshot';
	command: string;
	cwd?: string;
	timeoutMs: number;
	createdAt: number;
}

export interface PcCommandResult {
	cmdId: string;
	agentId: string;
	hostname: string;
	command: string;
	ok: boolean;
	exitCode: number | null;
	stdout: string;
	stderr: string;
	durationMs: number;
	finishedAt: number;
	blockedReason?: string;
	imageBase64?: string;
	screenshotUrl?: string;
	screenshotPath?: string;
}

export interface PcPendingApproval {
	approvalId: string;
	agentId: string;
	hostname: string;
	command: string;
	reason: string;
	requestedBy: string;
	createdAt: number;
	expiresAt: number;
}

export interface PcScreenshotResult {
	filename: string;
	filePath: string;
	url: string;
	sizeBytes: number;
	durationMs: number;
	hostname: string;
	agentId: string;
}

const DESTRUCTIVE_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
	{ pattern: /\bformat-volume\b/i, reason: 'Disk formatting is blocked' },
	{ pattern: /\bformat\s+[a-z]:/i, reason: 'Drive formatting is blocked' },
	{ pattern: /\bdiskpart\b/i, reason: 'diskpart is blocked for system safety' },
	{ pattern: /\bbcdedit\b/i, reason: 'Boot configuration modification is blocked' },
	{ pattern: /\bcipher\s+\/w/i, reason: 'Disk wiping (cipher /w) is blocked' },
	{ pattern: /\brm\s+-[a-z]*r[a-z]*f[a-z]*\s+(\/|~|\*|[a-z]:\\?\s*$)/i, reason: 'Destructive recursive root deletion is blocked' },
	{ pattern: /\b(del|erase|rd|rmdir)\s+.*\/[sq].*[a-z]:\\/i, reason: 'Destructive recursive drive deletion is blocked' },
	{ pattern: /\bremove-item\b.*-recurse.*([a-z]:\\($|\s|windows|users|program))/i, reason: 'Destructive recursive Remove-Item on system path is blocked' },
	{ pattern: /\b(shutdown|restart-computer|stop-computer)\b/i, reason: 'System power/shutdown commands are blocked' },
	{ pattern: /\breg\s+delete\s+(hklm|hkcr|hkey_local_machine)/i, reason: 'Deleting HKLM/HKCR registry keys is blocked' },
	{ pattern: /\bvssadmin\s+delete\s+shadows\b/i, reason: 'Deleting Volume Shadow Copies is blocked' },
	{ pattern: /\bwbadmin\s+delete\b/i, reason: 'Deleting Windows backups is blocked' },
	{ pattern: /\btakeown\s+\/f\s+c:\\windows/i, reason: 'Modifying Windows system directory ownership is blocked' },
	{ pattern: /\bnet\s+user\b.*\/delete/i, reason: 'Deleting OS user accounts is blocked' }
];

const APPROVAL_REQUIRED_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
	{ pattern: /\b(remove-item|del|erase|rd|rmdir|rm)\b/i, reason: 'File/folder deletion requires approval' },
	{ pattern: /\b(stop-process|taskkill)\b/i, reason: 'Terminating processes requires approval' },
	{ pattern: /\b(stop-service|restart-service|net\s+stop|sc\s+delete)\b/i, reason: 'Modifying Windows services requires approval' },
	{ pattern: /\b(set-content|out-file|move-item|rename-item)\b/i, reason: 'Modifying or moving files requires approval' },
	{ pattern: /\breg\s+(add|delete)\b/i, reason: 'Registry changes require approval' },
	{ pattern: /\b(winget\s+uninstall|msiexec|choco\s+uninstall)\b/i, reason: 'Uninstalling software requires approval' },
	{ pattern: /\b(icacls|schtasks\s+\/(create|delete))\b/i, reason: 'Permissions or scheduled task changes require approval' }
];

export type PcCommandRisk = 'safe' | 'needs_approval' | 'blocked';

export function checkPcCommandSafety(command: string): { safe: boolean; risk: PcCommandRisk; reason?: string } {
	const trimmed = (command || '').trim();
	if (!trimmed) return { safe: false, risk: 'blocked', reason: 'Command is empty' };
	if (trimmed.length > 4000) return { safe: false, risk: 'blocked', reason: 'Command exceeds 4000 characters' };
	for (const rule of DESTRUCTIVE_PATTERNS) {
		if (rule.pattern.test(trimmed)) {
			return { safe: false, risk: 'blocked', reason: rule.reason };
		}
	}
	for (const rule of APPROVAL_REQUIRED_PATTERNS) {
		if (rule.pattern.test(trimmed)) {
			return { safe: true, risk: 'needs_approval', reason: rule.reason };
		}
	}
	return { safe: true, risk: 'safe' };
}

let cachedAutoToken = '';

export function getPcAgentToken(): string {
	const fromEnv = process.env.PC_AGENT_TOKEN?.trim();
	if (fromEnv) return fromEnv;
	if (cachedAutoToken) return cachedAutoToken;

	const tokenFile = path.join(path.dirname(envConfig.historyFile), 'pc-agent-token.txt');
	try {
		if (fs.existsSync(tokenFile)) {
			const existing = fs.readFileSync(tokenFile, 'utf8').trim();
			if (existing.length >= 16) {
				cachedAutoToken = existing;
				return cachedAutoToken;
			}
		}
		fs.mkdirSync(path.dirname(tokenFile), { recursive: true });
		cachedAutoToken = `pca_${crypto.randomBytes(24).toString('hex')}`;
		fs.writeFileSync(tokenFile, cachedAutoToken, { encoding: 'utf8', mode: 0o600 });
		return cachedAutoToken;
	} catch {
		cachedAutoToken = `pca_${crypto.randomBytes(24).toString('hex')}`;
		return cachedAutoToken;
	}
}

export function verifyPcAgentToken(provided: string | null | undefined): boolean {
	const expected = getPcAgentToken();
	if (!provided || !expected) return false;
	const a = Buffer.from(provided.trim());
	const b = Buffer.from(expected);
	if (a.length !== b.length) return false;
	return crypto.timingSafeEqual(a, b);
}

interface AgentSession extends PcAgentInfo {
	pendingQueue: PcCommandRequest[];
	pollWaiter: ((cmds: PcCommandRequest[]) => void) | null;
}

interface PendingApprovalEntry extends PcPendingApproval {
	resolve: (decision: 'approve' | 'reject' | 'timeout') => void;
	timer: ReturnType<typeof setTimeout>;
}

interface PcAgentGlobalState {
	agents: Map<string, AgentSession>;
	pendingResolvers: Map<
		string,
		{
			resolve: (res: PcCommandResult) => void;
			reject: (err: Error) => void;
			timer: ReturnType<typeof setTimeout>;
			meta: { agentId: string; hostname: string; command: string; startedAt: number };
		}
	>;
	pendingApprovals: Map<string, PendingApprovalEntry>;
	commandHistory: PcCommandResult[];
	approvalGateEnabled: boolean;
}

const g = globalThis as unknown as { __pveBridgePcAgentState?: PcAgentGlobalState };
if (!g.__pveBridgePcAgentState) {
	g.__pveBridgePcAgentState = {
		agents: new Map(),
		pendingResolvers: new Map(),
		pendingApprovals: new Map(),
		commandHistory: [],
		approvalGateEnabled: true
	};
}

const state = g.__pveBridgePcAgentState;
const agents = state.agents;
const pendingResolvers = state.pendingResolvers;
const pendingApprovals = state.pendingApprovals;
const commandHistory = state.commandHistory;

const AGENT_OFFLINE_AFTER_MS = 45_000;
const APPROVAL_TIMEOUT_MS = 120_000;

export function isPcAgentRegistered(agentId: string): boolean {
	return agents.has(agentId);
}

export function isPcApprovalGateEnabled(): boolean {
	return state.approvalGateEnabled;
}

export function setPcApprovalGateEnabled(enabled: boolean): boolean {
	state.approvalGateEnabled = Boolean(enabled);
	return state.approvalGateEnabled;
}

export function listPendingPcApprovals(): PcPendingApproval[] {
	const now = Date.now();
	const out: PcPendingApproval[] = [];
	for (const entry of pendingApprovals.values()) {
		if (entry.expiresAt > now) {
			out.push({
				approvalId: entry.approvalId,
				agentId: entry.agentId,
				hostname: entry.hostname,
				command: entry.command,
				reason: entry.reason,
				requestedBy: entry.requestedBy,
				createdAt: entry.createdAt,
				expiresAt: entry.expiresAt
			});
		}
	}
	return out.sort((a, b) => a.createdAt - b.createdAt);
}

export function resolvePcApproval(approvalId: string, decision: 'approve' | 'reject'): boolean {
	const entry = pendingApprovals.get(approvalId);
	if (!entry) return false;
	clearTimeout(entry.timer);
	pendingApprovals.delete(approvalId);
	entry.resolve(decision);
	return true;
}

export function registerPcAgent(payload: {
	agentId?: string;
	hostname: string;
	platform?: string;
	arch?: string;
	username?: string;
	cwd?: string;
	cpus?: number;
	totalMemGb?: number;
}): PcAgentInfo {
	const id = (payload.agentId || payload.hostname || `pc_${Date.now()}`).trim().slice(0, 64);
	const now = Date.now();
	const existing = agents.get(id);
	const session: AgentSession = {
		agentId: id,
		hostname: (payload.hostname || id).trim().slice(0, 100),
		platform: payload.platform || 'win32',
		arch: payload.arch || 'x64',
		username: payload.username || 'unknown',
		cwd: payload.cwd || 'C:\\',
		cpus: payload.cpus,
		totalMemGb: payload.totalMemGb,
		connectedAt: existing?.connectedAt || now,
		lastSeenAt: now,
		online: true,
		pendingQueue: existing?.pendingQueue || [],
		pollWaiter: existing?.pollWaiter || null
	};
	agents.set(id, session);
	return toPublicAgent(session);
}

function toPublicAgent(s: AgentSession): PcAgentInfo {
	return {
		agentId: s.agentId,
		hostname: s.hostname,
		platform: s.platform,
		arch: s.arch,
		username: s.username,
		cwd: s.cwd,
		cpus: s.cpus,
		totalMemGb: s.totalMemGb,
		connectedAt: s.connectedAt,
		lastSeenAt: s.lastSeenAt,
		online: Date.now() - s.lastSeenAt < AGENT_OFFLINE_AFTER_MS
	};
}

export function listPcAgents(): PcAgentInfo[] {
	return Array.from(agents.values())
		.map(toPublicAgent)
		.sort((a, b) => Number(b.online) - Number(a.online) || b.lastSeenAt - a.lastSeenAt);
}

export function getPcCommandHistory(limit = 30): PcCommandResult[] {
	return commandHistory.slice(0, limit);
}

export function pollPcAgentCommands(agentId: string, waitMs = 25_000): Promise<PcCommandRequest[]> {
	const session = agents.get(agentId);
	if (!session) return Promise.resolve([]);
	session.lastSeenAt = Date.now();

	if (session.pendingQueue.length > 0) {
		const batch = session.pendingQueue.splice(0, session.pendingQueue.length);
		return Promise.resolve(batch);
	}

	return new Promise((resolve) => {
		const timer = setTimeout(() => {
			if (session.pollWaiter === finish) {
				session.pollWaiter = null;
			}
			resolve([]);
		}, waitMs);

		const finish = (cmds: PcCommandRequest[]) => {
			clearTimeout(timer);
			if (session.pollWaiter === finish) {
				session.pollWaiter = null;
			}
			resolve(cmds);
		};

		if (session.pollWaiter) {
			session.pollWaiter([]);
		}
		session.pollWaiter = finish;
	});
}

export function submitPcCommandResult(payload: {
	cmdId: string;
	agentId: string;
	exitCode: number | null;
	stdout: string;
	stderr: string;
	durationMs?: number;
	imageBase64?: string;
}): boolean {
	const session = agents.get(payload.agentId);
	if (session) session.lastSeenAt = Date.now();

	const waiter = pendingResolvers.get(payload.cmdId);
	if (!waiter) return false;
	clearTimeout(waiter.timer);
	pendingResolvers.delete(payload.cmdId);

	const result: PcCommandResult = {
		cmdId: payload.cmdId,
		agentId: payload.agentId,
		hostname: waiter.meta.hostname,
		command: waiter.meta.command,
		ok: payload.exitCode === 0,
		exitCode: payload.exitCode,
		stdout: (payload.stdout || '').slice(0, 200_000),
		stderr: (payload.stderr || '').slice(0, 50_000),
		durationMs: payload.durationMs ?? Date.now() - waiter.meta.startedAt,
		finishedAt: Date.now(),
		imageBase64: payload.imageBase64
	};

	// Keep history lean (do not store huge base64 strings in memory history)
	const historyCopy: PcCommandResult = { ...result, imageBase64: undefined };
	commandHistory.unshift(historyCopy);
	if (commandHistory.length > 50) commandHistory.length = 50;

	waiter.resolve(result);
	return true;
}

function resolveOnlineTarget(agentId?: string): AgentSession {
	const all = listPcAgents();
	const targetInfo = agentId ? all.find((a) => a.agentId === agentId) : all.find((a) => a.online);
	if (!targetInfo || !targetInfo.online) {
		throw new Error(
			agentId
				? `PC Agent "${agentId}" is offline or not connected`
				: 'ไม่มี Windows PC Agent เชื่อมต่ออยู่ (รัน bridge หรือ node pc-agent/agent.mjs บนเครื่อง Windows ก่อนครับ)'
		);
	}
	return agents.get(targetInfo.agentId)!;
}

function dispatchToAgent(session: AgentSession, req: PcCommandRequest): Promise<PcCommandResult> {
	return new Promise<PcCommandResult>((resolve, reject) => {
		const timer = setTimeout(() => {
			pendingResolvers.delete(req.cmdId);
			reject(new Error(`PC command timed out after ${Math.round(req.timeoutMs / 1000)}s`));
		}, req.timeoutMs + 5_000);

		pendingResolvers.set(req.cmdId, {
			resolve,
			reject,
			timer,
			meta: {
				agentId: session.agentId,
				hostname: session.hostname,
				command: req.command,
				startedAt: Date.now()
			}
		});

		if (session.pollWaiter) {
			const w = session.pollWaiter;
			session.pollWaiter = null;
			w([req]);
		} else {
			session.pendingQueue.push(req);
		}
	});
}

export async function executePcCommand(
	agentId: string | undefined,
	command: string,
	options?: {
		cwd?: string;
		timeoutMs?: number;
		skipApproval?: boolean;
		requestedBy?: string;
		approvalTimeoutMs?: number;
	}
): Promise<PcCommandResult> {
	const safety = checkPcCommandSafety(command);
	if (safety.risk === 'blocked') {
		const blocked: PcCommandResult = {
			cmdId: `blocked_${Date.now()}`,
			agentId: agentId || 'none',
			hostname: agentId || 'none',
			command,
			ok: false,
			exitCode: -1,
			stdout: '',
			stderr: `Blocked by Safety Policy: ${safety.reason}`,
			durationMs: 0,
			finishedAt: Date.now(),
			blockedReason: safety.reason
		};
		commandHistory.unshift(blocked);
		if (commandHistory.length > 50) commandHistory.length = 50;
		return blocked;
	}

	const session = resolveOnlineTarget(agentId);

	// Approval Gate for medium-risk commands (file delete, process kill, service changes, etc.)
	if (safety.risk === 'needs_approval' && state.approvalGateEnabled && !options?.skipApproval) {
		const approvalId = `appr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
		const waitMs = options?.approvalTimeoutMs ?? APPROVAL_TIMEOUT_MS;
		const decision = await new Promise<'approve' | 'reject' | 'timeout'>((resolve) => {
			const timer = setTimeout(() => {
				pendingApprovals.delete(approvalId);
				resolve('timeout');
			}, waitMs);

			pendingApprovals.set(approvalId, {
				approvalId,
				agentId: session.agentId,
				hostname: session.hostname,
				command: command.trim(),
				reason: safety.reason || 'Medium-risk command requires user approval',
				requestedBy: options?.requestedBy || 'AI / Dashboard',
				createdAt: Date.now(),
				expiresAt: Date.now() + waitMs,
				resolve,
				timer
			});
		});

		if (decision !== 'approve') {
			const reason =
				decision === 'timeout'
					? `Approval timed out (${Math.round(waitMs / 1000)}s) — command not executed`
					: 'Rejected by user in Approval Gate';
			const rejected: PcCommandResult = {
				cmdId: `rejected_${Date.now()}`,
				agentId: session.agentId,
				hostname: session.hostname,
				command: command.trim(),
				ok: false,
				exitCode: -2,
				stdout: '',
				stderr: reason,
				durationMs: 0,
				finishedAt: Date.now(),
				blockedReason: reason
			};
			commandHistory.unshift(rejected);
			if (commandHistory.length > 50) commandHistory.length = 50;
			return rejected;
		}
	}

	const timeoutMs = Math.min(Math.max(options?.timeoutMs || 60_000, 3_000), 180_000);
	const req: PcCommandRequest = {
		cmdId: `pccmd_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
		agentId: session.agentId,
		type: 'shell',
		command: command.trim(),
		cwd: options?.cwd?.trim() || undefined,
		timeoutMs,
		createdAt: Date.now()
	};

	return dispatchToAgent(session, req);
}

export function getPcScreenshotsDir(): string {
	const base = process.env.WORKSPACES_DIR?.trim() || os.tmpdir();
	const dir = path.join(base, '_pc_screenshots');
	fs.mkdirSync(dir, { recursive: true });
	return dir;
}

export function getPcScreenshotFilePath(filename: string): string | null {
	const clean = path.basename((filename || '').trim());
	if (!clean || clean !== filename.trim() || !/^[a-zA-Z0-9._-]+\.png$/i.test(clean)) {
		return null;
	}
	const dir = getPcScreenshotsDir();
	const target = path.join(dir, clean);
	if (!fs.existsSync(target) || !fs.statSync(target).isFile()) return null;
	return target;
}

export async function capturePcScreenshot(agentId?: string): Promise<PcScreenshotResult> {
	const session = resolveOnlineTarget(agentId);
	const req: PcCommandRequest = {
		cmdId: `pcscr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
		agentId: session.agentId,
		type: 'screenshot',
		command: '[SCREENSHOT]',
		timeoutMs: 30_000,
		createdAt: Date.now()
	};

	const res = await dispatchToAgent(session, req);
	if (!res.ok || !res.imageBase64) {
		throw new Error(res.stderr || 'PC Agent did not return screenshot image data');
	}

	const buf = Buffer.from(res.imageBase64, 'base64');
	if (buf.length < 100 || buf[0] !== 0x89 || buf[1] !== 0x50 || buf[2] !== 0x4e || buf[3] !== 0x47) {
		throw new Error('Invalid PNG binary returned from PC Agent');
	}

	const safeHost = session.hostname.replace(/[^a-zA-Z0-9._-]/g, '_');
	const filename = `${safeHost}_${Date.now()}.png`;
	const dir = getPcScreenshotsDir();
	const filePath = path.join(dir, filename);
	fs.writeFileSync(filePath, buf);

	// Prune old screenshots (keep latest 30)
	try {
		const files = fs
			.readdirSync(dir)
			.filter((f) => f.endsWith('.png'))
			.map((f) => ({ f, m: fs.statSync(path.join(dir, f)).mtimeMs }))
			.sort((a, b) => b.m - a.m);
		for (const stale of files.slice(30)) {
			fs.unlinkSync(path.join(dir, stale.f));
		}
	} catch {}

	const url = `/api/pc-agent/screenshot?file=${encodeURIComponent(filename)}`;
	if (commandHistory[0]?.cmdId === req.cmdId) {
		commandHistory[0].screenshotUrl = url;
		commandHistory[0].screenshotPath = filePath;
	}

	return {
		filename,
		filePath,
		url,
		sizeBytes: buf.length,
		durationMs: res.durationMs,
		hostname: session.hostname,
		agentId: session.agentId
	};
}

export function resetPcAgentStateForTests(): void {
	agents.clear();
	for (const waiter of pendingResolvers.values()) clearTimeout(waiter.timer);
	pendingResolvers.clear();
	for (const appr of pendingApprovals.values()) clearTimeout(appr.timer);
	pendingApprovals.clear();
	commandHistory.length = 0;
	state.approvalGateEnabled = true;
}
