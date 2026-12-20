import crypto from 'crypto';
import fs from 'fs';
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

export function checkPcCommandSafety(command: string): { safe: boolean; reason?: string } {
	const trimmed = (command || '').trim();
	if (!trimmed) return { safe: false, reason: 'Command is empty' };
	if (trimmed.length > 4000) return { safe: false, reason: 'Command exceeds 4000 characters' };
	for (const rule of DESTRUCTIVE_PATTERNS) {
		if (rule.pattern.test(trimmed)) {
			return { safe: false, reason: rule.reason };
		}
	}
	return { safe: true };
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
	commandHistory: PcCommandResult[];
}

const g = globalThis as unknown as { __pveBridgePcAgentState?: PcAgentGlobalState };
if (!g.__pveBridgePcAgentState) {
	g.__pveBridgePcAgentState = {
		agents: new Map(),
		pendingResolvers: new Map(),
		commandHistory: []
	};
}

const agents = g.__pveBridgePcAgentState.agents;
const pendingResolvers = g.__pveBridgePcAgentState.pendingResolvers;
const commandHistory = g.__pveBridgePcAgentState.commandHistory;

export function isPcAgentRegistered(agentId: string): boolean {
	return agents.has(agentId);
}

const AGENT_OFFLINE_AFTER_MS = 45_000;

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
		finishedAt: Date.now()
	};

	commandHistory.unshift(result);
	if (commandHistory.length > 50) commandHistory.length = 50;

	waiter.resolve(result);
	return true;
}

export async function executePcCommand(
	agentId: string | undefined,
	command: string,
	options?: { cwd?: string; timeoutMs?: number }
): Promise<PcCommandResult> {
	const safety = checkPcCommandSafety(command);
	if (!safety.safe) {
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

	const all = listPcAgents();
	const targetInfo = agentId ? all.find((a) => a.agentId === agentId) : all.find((a) => a.online);
	if (!targetInfo || !targetInfo.online) {
		throw new Error(
			agentId
				? `PC Agent "${agentId}" is offline or not connected`
				: 'ไม่มี Windows PC Agent เชื่อมต่ออยู่ (รัน node pc-agent/agent.mjs บนเครื่อง Windows ก่อนครับ)'
		);
	}

	const session = agents.get(targetInfo.agentId)!;
	const timeoutMs = Math.min(Math.max(options?.timeoutMs || 60_000, 3_000), 180_000);
	const cmdId = `pccmd_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
	const req: PcCommandRequest = {
		cmdId,
		agentId: session.agentId,
		command: command.trim(),
		cwd: options?.cwd?.trim() || undefined,
		timeoutMs,
		createdAt: Date.now()
	};

	return new Promise<PcCommandResult>((resolve, reject) => {
		const timer = setTimeout(() => {
			pendingResolvers.delete(cmdId);
			reject(new Error(`PC command timed out after ${Math.round(timeoutMs / 1000)}s`));
		}, timeoutMs + 5_000);

		pendingResolvers.set(cmdId, {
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

export function resetPcAgentStateForTests(): void {
	agents.clear();
	for (const waiter of pendingResolvers.values()) clearTimeout(waiter.timer);
	pendingResolvers.clear();
	commandHistory.length = 0;
}
