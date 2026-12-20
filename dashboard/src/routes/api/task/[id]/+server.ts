import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getTask, cancelQueuedTask } from '$lib/queue';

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
