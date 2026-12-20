import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { listScheduledJobs, createScheduledJob } from '$lib/scheduler';

export const GET: RequestHandler = async () => {
	try {
		return json({ jobs: listScheduledJobs() });
	} catch (err: any) {
		return json({ error: err?.message || 'Failed to load schedules' }, { status: 500 });
	}
};

export const POST: RequestHandler = async ({ request }) => {
	try {
		const body = await request.json();
		const job = createScheduledJob({
			name: body.name,
			prompt: body.prompt,
			provider: body.provider,
			workspace: body.workspace,
			cronExpr: body.cronExpr,
			enabled: body.enabled
		});
		return json({ success: true, job }, { status: 201 });
	} catch (err: any) {
		return json({ error: err?.message || 'Failed to create schedule' }, { status: 400 });
	}
};
