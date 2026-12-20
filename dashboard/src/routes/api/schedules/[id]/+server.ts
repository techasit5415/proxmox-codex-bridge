import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { updateScheduledJob, deleteScheduledJob, triggerScheduledJob } from '$lib/scheduler';

export const PATCH: RequestHandler = async ({ params, request }) => {
	try {
		const body = await request.json();
		const updated = updateScheduledJob(params.id, body);
		if (!updated) return json({ error: 'Schedule not found' }, { status: 404 });
		return json({ success: true, job: updated });
	} catch (err: any) {
		return json({ error: err?.message || 'Failed to update schedule' }, { status: 400 });
	}
};

export const POST: RequestHandler = async ({ params }) => {
	try {
		const res = await triggerScheduledJob(params.id);
		return json({ success: true, ...res });
	} catch (err: any) {
		return json({ error: err?.message || 'Failed to run scheduled job' }, { status: 500 });
	}
};

export const DELETE: RequestHandler = async ({ params }) => {
	const ok = deleteScheduledJob(params.id);
	if (!ok) return json({ error: 'Schedule not found' }, { status: 404 });
	return json({ success: true });
};
