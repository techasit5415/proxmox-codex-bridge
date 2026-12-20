import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	scanAndSyncCodexSessions,
	getTaskById,
	getThreadChain,
	searchHistory,
	deleteTaskById
} from '../../../lib/history';

export const GET: RequestHandler = async ({ url }) => {
	try {
		const taskId = url.searchParams.get('id');
		if (taskId) {
			const task = getTaskById(taskId);
			if (!task) {
				return json({ error: 'Task not found' }, { status: 404 });
			}
			const thread = task.parentTaskId ? getThreadChain(task.id, 8) : undefined;
			return json({ success: true, task, thread });
		}

		const query = url.searchParams.get('q') || undefined;
		const workspace = url.searchParams.get('workspace') || undefined;
		const provider = url.searchParams.get('provider') || undefined;
		const mode = url.searchParams.get('mode') || undefined;
		const limit = Number(url.searchParams.get('limit')) || 80;
		const offset = Number(url.searchParams.get('offset')) || 0;
		const summaryOnly = url.searchParams.get('summary') === 'true';
		const syncSessions = url.searchParams.get('sync') === 'true';

		if (syncSessions) {
			scanAndSyncCodexSessions();
		}

		const result = searchHistory({
			query,
			workspace,
			provider,
			mode,
			limit,
			offset,
			summaryOnly
		});

		return json({
			success: true,
			history: result.items,
			total: result.total,
			engine: result.engine
		});
	} catch (err: any) {
		return json({ error: err.message }, { status: 500 });
	}
};

export const DELETE: RequestHandler = async ({ url }) => {
	try {
		const taskId = url.searchParams.get('id');
		if (!taskId) {
			return json({ error: 'id is required' }, { status: 400 });
		}
		const deleted = deleteTaskById(taskId);
		if (!deleted) {
			return json({ error: 'Task not found' }, { status: 404 });
		}
		return json({ success: true, id: taskId });
	} catch (err: any) {
		return json({ error: err.message }, { status: 500 });
	}
};
