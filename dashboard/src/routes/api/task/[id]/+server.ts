import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getTask, cancelQueuedTask, enqueueTask } from '$lib/queue';
import { loadExistingHistory } from '$lib/history';

export const GET: RequestHandler = async ({ params }) => {
	try {
		const taskId = params.id;
		if (!taskId) {
			return json({ error: 'taskId is required' }, { status: 400 });
		}

		const task = await getTask(taskId);
		if (!task) {
			return json({ error: 'Task not found' }, { status: 404 });
		}

		return json({ success: true, task });
	} catch (err: any) {
		return json({ error: err.message }, { status: 500 });
	}
};

export const POST: RequestHandler = async ({ params }) => {
	try {
		const taskId = params.id;
		if (!taskId) {
			return json({ error: 'taskId is required' }, { status: 400 });
		}

		const redisTask = await getTask(taskId);
		let workspace = redisTask?.workspace;
		let prompt = redisTask?.prompt;
		let provider = redisTask?.provider || 'codex';
		let branch = redisTask?.branch;

		if (!prompt) {
			const history = loadExistingHistory();
			const rec = history.find((h) => h.id === taskId);
			if (!rec) {
				return json({ error: 'Task not found in queue or history' }, { status: 404 });
			}
			workspace = rec.workspace;
			prompt = rec.prompt;
			provider = rec.mode === 'consensus' ? 'consensus' : rec.mode === 'both' ? 'both' : rec.provider.toLowerCase().includes('deepseek') ? 'deepseek' : 'codex';
			branch = undefined;
		}

		const newJob = await enqueueTask({
			workspace: workspace || 'auto-temp',
			prompt,
			provider,
			branch
		});
		return json({ success: true, taskId: newJob.id, job: newJob }, { status: 202 });
	} catch (err: any) {
		return json({ error: err.message }, { status: 500 });
	}
};

export const DELETE: RequestHandler = async ({ params }) => {
	try {
		const taskId = params.id;
		if (!taskId) {
			return json({ error: 'taskId is required' }, { status: 400 });
		}
		const res = await cancelQueuedTask(taskId);
		if (!res.cancelled) {
			return json({ success: false, error: 'ไม่สามารถยกเลิกได้ (งานอาจเสร็จไปแล้วหรือไม่อยู่ในระบบ)' }, { status: 409 });
		}
		return json({ success: true, state: res.state });
	} catch (err: any) {
		return json({ error: err.message }, { status: 500 });
	}
};
