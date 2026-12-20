import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { executePcCommand } from '$lib/pcAgent';

export const POST: RequestHandler = async ({ request }) => {
	try {
		const body = await request.json();
		const command = typeof body.command === 'string' ? body.command : '';
		const agentId = typeof body.agentId === 'string' ? body.agentId : undefined;
		const cwd = typeof body.cwd === 'string' ? body.cwd : undefined;
		const timeoutMs = typeof body.timeoutMs === 'number' ? body.timeoutMs : undefined;
		const skipApproval = body.skipApproval === true;
		const requestedBy = typeof body.requestedBy === 'string' ? body.requestedBy : 'AI / API';

		const result = await executePcCommand(agentId, command, { cwd, timeoutMs, skipApproval, requestedBy });
		const status = result.blockedReason ? 403 : 200;
		return json({ success: result.ok, result }, { status });
	} catch (err: any) {
		return json({ error: err?.message || 'Failed to execute PC command' }, { status: 500 });
	}
};
