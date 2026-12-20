/**
 * In-memory AbortController registry for actively running tasks.
 * Enables live cancellation of both child processes (Codex CLI) and streaming HTTP requests (DeepSeek/Custom APIs).
 */

const activeControllers = new Map<string, AbortController>();

export function registerTaskAbort(taskId: string): AbortController {
	const existing = activeControllers.get(taskId);
	if (existing) {
		try {
			existing.abort(new Error('Replaced by new execution'));
		} catch {}
	}
	const controller = new AbortController();
	activeControllers.set(taskId, controller);
	return controller;
}

export function getTaskAbortSignal(taskId: string): AbortSignal | undefined {
	return activeControllers.get(taskId)?.signal;
}

export function abortRunningTask(taskId: string, reason = 'Cancelled by user'): boolean {
	const controller = activeControllers.get(taskId);
	if (!controller) return false;
	if (!controller.signal.aborted) {
		controller.abort(new Error(reason));
	}
	return true;
}

export function unregisterTaskAbort(taskId: string): void {
	activeControllers.delete(taskId);
}

export function isTaskAbortRegistered(taskId: string): boolean {
	return activeControllers.has(taskId);
}
