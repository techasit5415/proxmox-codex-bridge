import Redis from 'ioredis';
import { building } from '$app/environment';
import fs from 'fs';
import path from 'path';
import type { TaskJobData, TaskJobStatus, TaskRecord, TaskAttachmentInput, TaskAttachmentMeta } from './types';
import { executeTaskPipeline } from './taskRunner';
import { abortRunningTask } from './runner/abortRegistry';
import { getTaskById } from './history';
import { sendTaskNotification } from './notifications';
import { envConfig } from './env';

const REDIS_HOST = process.env.REDIS_HOST || '127.0.0.1';
const REDIS_PORT = Number(process.env.REDIS_PORT) || 6379;

let redisClient: Redis | null = null;
let redisSub: Redis | null = null;
let redisWorker: Redis | null = null;
let isWorkerRunning = false;

// Active lease heartbeats keyed by taskId
const leaseHeartbeats = new Map<string, NodeJS.Timeout>();

export function getRedisClient(): Redis {
	if (!redisClient) {
		redisClient = new Redis({
			host: envConfig.redisHost,
			port: envConfig.redisPort,
			maxRetriesPerRequest: 3,
			lazyConnect: false,
			retryStrategy(times) {
				return Math.min(times * 100, 3000);
			}
		});
		redisClient.on('error', (err) => {
			console.warn('[Redis Client Warning]:', err.message);
		});
	}
	return redisClient;
}

export function getRedisSubscriber(): Redis {
	if (!redisSub) {
		redisSub = new Redis({
			host: envConfig.redisHost,
			port: envConfig.redisPort,
			maxRetriesPerRequest: null,
			lazyConnect: false,
			retryStrategy(times) {
				return Math.min(times * 100, 3000);
			}
		});
		redisSub.on('error', (err) => {
			console.warn('[Redis Subscriber Warning]:', err.message);
		});
	}
	return redisSub;
}

/**
 * Dedicated Redis client for the background worker's blocking BRPOP loop.
 * Prevents blocking connection contention with web API requests and lease checks.
 */
export function getRedisWorkerClient(): Redis {
	if (!redisWorker) {
		redisWorker = new Redis({
			host: envConfig.redisHost,
			port: envConfig.redisPort,
			maxRetriesPerRequest: null,
			lazyConnect: false,
			retryStrategy(times) {
				return Math.min(times * 100, 3000);
			}
		});
		redisWorker.on('error', (err) => {
			console.warn('[Redis Worker Client Warning]:', err.message);
		});
	}
	return redisWorker;
}

export async function isRedisConnected(): Promise<boolean> {
	try {
		const redis = getRedisClient();
		const pong = await redis.ping();
		return pong === 'PONG';
	} catch {
		return false;
	}
}

// Workspace Lease (Concurrency Guard)
export async function acquireWorkspaceLease(workspace: string, taskId: string, ttlSec = 900): Promise<boolean> {
	if (!workspace || workspace === 'all' || workspace === 'auto-temp' || workspace === 'temp') return true;
	try {
		const redis = getRedisClient();
		const key = `workspace:lease:${workspace}`;
		const res = await redis.set(key, taskId, 'EX', ttlSec, 'NX');
		return res === 'OK';
	} catch (e) {
		console.warn('[Workspace Lease Warning]:', e);
		return true;
	}
}

/**
 * Periodically renews the lease TTL in Redis while a task is actively running.
 * Prevents lease expiration during long-running consensus or complex workflows.
 */
export function startLeaseHeartbeat(workspace: string, taskId: string, ttlSec = 900) {
	if (!workspace || workspace === 'all' || workspace === 'auto-temp' || workspace === 'temp') return;
	stopLeaseHeartbeat(taskId);

	const interval = setInterval(async () => {
		try {
			const redis = getRedisClient();
			const key = `workspace:lease:${workspace}`;
			const lua = `
				if redis.call("get", KEYS[1]) == ARGV[1] then
					return redis.call("expire", KEYS[1], ARGV[2])
				else
					return 0
				end
			`;
			await redis.eval(lua, 1, key, taskId, ttlSec);
		} catch (e) {
			console.warn(`[Lease Heartbeat Warning] Failed to renew lease for ${workspace}:`, e);
		}
	}, 30000); // Heartbeat every 30s

	leaseHeartbeats.set(taskId, interval);
}

export function stopLeaseHeartbeat(taskId: string) {
	const timer = leaseHeartbeats.get(taskId);
	if (timer) {
		clearInterval(timer);
		leaseHeartbeats.delete(taskId);
	}
}

export async function releaseWorkspaceLease(workspace: string, taskId?: string): Promise<void> {
	if (!workspace || workspace === 'all' || workspace === 'auto-temp' || workspace === 'temp') return;
	try {
		const redis = getRedisClient();
		const key = `workspace:lease:${workspace}`;
		if (!taskId) {
			await redis.del(key);
			return;
		}
		const lua = `
			if redis.call("get", KEYS[1]) == ARGV[1] then
				return redis.call("del", KEYS[1])
			else
				return 0
			end
		`;
		await redis.eval(lua, 1, key, taskId);
	} catch (e) {
		console.warn('[Release Lease Warning]:', e);
	}
}

export async function isWorkspaceLocked(workspace: string): Promise<{ locked: boolean; taskId?: string }> {
	if (!workspace || workspace === 'all' || workspace === 'auto-temp' || workspace === 'temp') {
		return { locked: false };
	}
	try {
		const redis = getRedisClient();
		const key = `workspace:lease:${workspace}`;
		const holder = await redis.get(key);
		if (holder) {
			return { locked: true, taskId: holder };
		}
		return { locked: false };
	} catch {
		return { locked: false };
	}
}

// SSE Real-time Event Publishing
export async function publishTaskEvent(taskId: string, event: Record<string, any>): Promise<void> {
	try {
		const redis = getRedisClient();
		const channel = `task:events:${taskId}`;
		const payload = JSON.stringify({ taskId, timestamp: Date.now(), ...event });
		await redis.publish(channel, payload);
	} catch (e) {
		console.warn('[Publish Event Warning]:', e);
	}
}

const UPLOADS_BASE_DIR = fs.existsSync('/opt/agent-bridge')
	? '/opt/agent-bridge/uploads'
	: path.resolve('uploads');

export function stageUploadedAttachments(
	taskId: string,
	attachments?: TaskAttachmentInput[]
): TaskAttachmentMeta[] {
	if (!attachments || !Array.isArray(attachments) || attachments.length === 0) {
		return [];
	}

	const taskUploadDir = path.join(UPLOADS_BASE_DIR, taskId);
	fs.mkdirSync(taskUploadDir, { recursive: true });

	const staged: TaskAttachmentMeta[] = [];
	const usedNames = new Set<string>();

	for (const item of attachments.slice(0, 15)) {
		if (!item || !item.name || !item.contentBase64) continue;
		const rawBase = path.basename(item.name).replace(/[\x00-\x1f/\\:*?"<>|]+/g, '_').trim() || 'attachment.bin';
		let safeName = rawBase;
		let counter = 1;
		while (usedNames.has(safeName)) {
			const ext = path.extname(rawBase);
			const stem = path.basename(rawBase, ext);
			safeName = `${stem}_${counter}${ext}`;
			counter++;
		}
		usedNames.add(safeName);

		// Strip optional data URI prefix e.g. "data:application/pdf;base64,"
		const cleanB64 = item.contentBase64.includes(',')
			? item.contentBase64.split(',').pop() || ''
			: item.contentBase64;
		const buf = Buffer.from(cleanB64, 'base64');
		const stagedPath = path.join(taskUploadDir, safeName);
		fs.writeFileSync(stagedPath, buf);

		staged.push({
			name: item.name,
			safeName,
			mimeType: item.mimeType || '',
			size: buf.length,
			stagedPath
		});
	}

	return staged;
}

// Enqueue Task into Redis
export async function enqueueTask(data: {
	workspace: string;
	prompt: string;
	provider: string;
	branch?: string;
	parentTaskId?: string;
	attachments?: TaskAttachmentInput[];
}): Promise<TaskJobData> {
	const id = `task_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
	const stagedAttachments = stageUploadedAttachments(id, data.attachments);
	const jobData: TaskJobData = {
		id,
		workspace: data.workspace,
		prompt: data.prompt,
		provider: data.provider,
		branch: data.branch,
		parentTaskId: data.parentTaskId,
		attachments: stagedAttachments.length > 0 ? stagedAttachments : undefined,
		status: 'queued',
		createdAt: Date.now()
	};

	try {
		const redis = getRedisClient();
		await redis.hset(`task:${id}`, {
			id,
			data: JSON.stringify(jobData),
			status: 'queued',
			createdAt: jobData.createdAt.toString()
		});
		await redis.expire(`task:${id}`, 86400); // 24hr TTL

		// Push to list queue
		await redis.lpush('tasks:queue', id);
		await publishTaskEvent(id, { type: 'status', status: 'queued', message: 'Task queued in Redis' });
	} catch (e) {
		console.warn('[Redis Queue Fallback Warning]:', e);
	}

	return jobData;
}

// Retrieve Task Status & Details
export async function getTask(taskId: string): Promise<TaskJobData | null> {
	try {
		const redis = getRedisClient();
		const raw = await redis.hget(`task:${taskId}`, 'data');
		if (raw) {
			return JSON.parse(raw);
		}
	} catch (e) {}

	// Fallback to SQLite / JSON History Store
	try {
		const found = getTaskById(taskId);
		if (found) {
			return {
				id: found.id,
				workspace: found.workspace,
				prompt: found.prompt,
				provider: found.provider,
				branch: found.branch,
				parentTaskId: found.parentTaskId,
				durationMs: found.durationMs,
				status: (found.jobStatus || 'completed') as TaskJobStatus,
				result: found,
				testEvidence: found.testEvidence,
				createdAt: found.timestamp
			};
		}
	} catch (e) {}

	return null;
}

/**
 * Retrieves an atomic snapshot of currently running (in-flight) and waiting (queued) jobs
 * along with their full TaskJobData metadata (prompt, provider, workspace, stage, timestamps).
 */
export async function getActiveQueueJobs(): Promise<{
	queueLength: number;
	processingCount: number;
	activeJobs: TaskJobData[];
}> {
	try {
		const redis = getRedisClient();
		const listRes = await redis
			.multi()
			.lrange('tasks:processing', 0, -1)
			.lrange('tasks:queue', 0, -1)
			.exec();

		const processingIds: string[] = Array.isArray(listRes?.[0]?.[1]) ? (listRes[0][1] as string[]) : [];
		// tasks:queue has newest at left (LPUSH) and oldest popped from right (BLMOVE RIGHT LEFT)
		// Reverse queueIds so #1 in queue is the next to run!
		const rawQueueIds: string[] = Array.isArray(listRes?.[1]?.[1]) ? (listRes[1][1] as string[]) : [];
		const queueIds = [...rawQueueIds].reverse();

		const allIds = [...processingIds, ...queueIds];
		if (allIds.length === 0) {
			return { queueLength: 0, processingCount: 0, activeJobs: [] };
		}

		const pipe = redis.multi();
		for (const id of allIds) {
			pipe.hget(`task:${id}`, 'data');
		}
		const dataRes = await pipe.exec();

		const activeJobs: TaskJobData[] = [];
		const seen = new Set<string>();
		allIds.forEach((id, idx) => {
			if (seen.has(id)) return;
			seen.add(id);
			const raw = dataRes?.[idx]?.[1];
			if (typeof raw === 'string' && raw) {
				try {
					const parsed: TaskJobData = JSON.parse(raw);
					if (processingIds.includes(id)) {
						parsed.status = 'running';
					} else {
						parsed.status = 'queued';
					}
					activeJobs.push(parsed);
				} catch {}
			}
		});

		return {
			queueLength: queueIds.length,
			processingCount: processingIds.length,
			activeJobs
		};
	} catch (e) {
		return { queueLength: 0, processingCount: 0, activeJobs: [] };
	}
}

/**
 * Cancels a task that is either waiting in tasks:queue OR actively running in the worker.
 */
export async function cancelQueuedTask(taskId: string): Promise<{ cancelled: boolean; state?: 'queued' | 'running' }> {
	try {
		const redis = getRedisClient();
		const removed = await redis.lrem('tasks:queue', 0, taskId);
		if (removed > 0) {
			const raw = await redis.hget(`task:${taskId}`, 'data');
			if (raw) {
				const job: TaskJobData = JSON.parse(raw);
				job.status = 'cancelled';
				job.completedAt = Date.now();
				await redis.hset(`task:${taskId}`, {
					status: 'cancelled',
					data: JSON.stringify(job)
				});
			}
			await publishTaskEvent(taskId, { type: 'error', status: 'cancelled', error: 'Task cancelled from queue by user' });
			return { cancelled: true, state: 'queued' };
		}

		// Try aborting an actively running task in-process
		const aborted = abortRunningTask(taskId, 'Cancelled by user');
		if (aborted) {
			await publishTaskEvent(taskId, { type: 'stage', stage: 'Cancelling running task...' });
			return { cancelled: true, state: 'running' };
		}

		return { cancelled: false };
	} catch {
		return { cancelled: false };
	}
}

/**
 * Scans tasks:processing for tasks left behind by an unexpected crash or container reboot.
 * Reconciles their status to 'failed' and clears them from tasks:processing.
 */
export async function recoverOrphanedTasks() {
	try {
		const redis = getRedisClient();
		const processingTasks = await redis.lrange('tasks:processing', 0, -1);
		if (processingTasks && processingTasks.length > 0) {
			console.log(`[Redis Job Queue] Found ${processingTasks.length} in-flight tasks from prior session. Cleaning up...`);
			for (const taskId of processingTasks) {
				const raw = await redis.hget(`task:${taskId}`, 'data');
				if (raw) {
					try {
						const job: TaskJobData = JSON.parse(raw);
						// Safety check: if task's workspace lease is still actively held, do not reap it
						const lock = await isWorkspaceLocked(job.workspace);
						if (lock.locked && lock.taskId === taskId) {
							console.log(`[Redis Job Queue] Task ${taskId} still holds active lease on ${job.workspace}, skipping recovery.`);
							continue;
						}

						if (job.status === 'running' || job.status === 'queued') {
							job.status = 'failed';
							job.error = 'Task interrupted by bridge restart or container reboot';
							job.completedAt = Date.now();
							await redis.hset(`task:${taskId}`, {
								status: 'failed',
								data: JSON.stringify(job)
							});
						}
					} catch (e) {}
				}
				await redis.lrem('tasks:processing', 1, taskId);
			}
			console.log('[Redis Job Queue] In-flight task recovery complete.');
		}
	} catch (e) {
		console.warn('[Redis Recovery Warning]:', e);
	}
}

// Redis Job Queue Background Worker
export function startTaskWorker() {
	if (building || isWorkerRunning) return;
	isWorkerRunning = true;
	console.log('[Redis Job Queue] Dedicated Worker started. Monitoring tasks:queue...');

	(async () => {
		// Reconcile and recover any tasks left in tasks:processing from prior session
		await recoverOrphanedTasks();

		const workerClient = getRedisWorkerClient();
		const redis = getRedisClient();

		while (isWorkerRunning) {
			try {
				// Atomic queue transition: BLMOVE (Redis 7) safely moves taskId from queue to processing list
				const taskId = await (workerClient as any).blmove('tasks:queue', 'tasks:processing', 'RIGHT', 'LEFT', 3);
				if (!taskId) continue;

				const rawData = await redis.hget(`task:${taskId}`, 'data');
				if (!rawData) {
					await redis.lrem('tasks:processing', 1, taskId);
					continue;
				}

				const job: TaskJobData = JSON.parse(rawData);
				console.log(`[Redis Job Queue] Worker picked up task ${taskId} (workspace: ${job.workspace}, provider: ${job.provider})`);

				job.status = 'running';
				job.startedAt = Date.now();
				await redis.hset(`task:${taskId}`, {
					status: 'running',
					data: JSON.stringify(job)
				});
				await publishTaskEvent(taskId, { type: 'status', status: 'running', message: 'Worker started processing' });

				// Acquire Workspace Lease and start Heartbeat renewal
				await acquireWorkspaceLease(job.workspace, taskId, 900);
				startLeaseHeartbeat(job.workspace, taskId, 900);

				try {
					// Run Pipeline with Event Streaming
					const result = await executeTaskPipeline(job, async (event) => {
						if (event.type === 'stage') {
							job.stage = event.stage;
							await redis.hset(`task:${taskId}`, {
								status: 'running',
								data: JSON.stringify(job)
							}).catch(() => {});
						}
						await publishTaskEvent(taskId, event);
					});

					job.status = 'completed';
					job.completedAt = Date.now();
					job.durationMs = result.durationMs ?? (job.startedAt ? job.completedAt - job.startedAt : undefined);
					job.result = result;
					job.testEvidence = result.testEvidence;

					await redis.hset(`task:${taskId}`, {
						status: 'completed',
						data: JSON.stringify(job)
					});

					await publishTaskEvent(taskId, {
						type: 'done',
						status: 'completed',
						result,
						testEvidence: result.testEvidence
					});
					sendTaskNotification(job, 'completed').catch(() => {});
					console.log(`[Redis Job Queue] Task ${taskId} successfully completed.`);
				} catch (taskErr: any) {
					const isCancelled = /cancelled by user/i.test(taskErr?.message || '');
					const finalStatus: TaskJobStatus = isCancelled ? 'cancelled' : 'failed';
					console.error(`[Redis Job Queue] Task ${taskId} ${finalStatus}:`, taskErr.message);
					job.status = finalStatus;
					job.error = taskErr.message;
					job.completedAt = Date.now();
					job.durationMs = job.startedAt ? job.completedAt - job.startedAt : undefined;

					await redis.hset(`task:${taskId}`, {
						status: finalStatus,
						data: JSON.stringify(job)
					});

					await publishTaskEvent(taskId, {
						type: 'error',
						status: finalStatus,
						error: taskErr.message
					});
					sendTaskNotification(job, 'failed', taskErr.message).catch(() => {});
				} finally {
					// Stop Heartbeat renewal and release Workspace Lease
					stopLeaseHeartbeat(taskId);
					await releaseWorkspaceLease(job.workspace, taskId);
					await redis.lrem('tasks:processing', 1, taskId);
				}
			} catch (err: any) {
				// Prevent tight error loop if Redis disconnects
				await new Promise(r => setTimeout(r, 2000));
			}
		}
	})();
}
