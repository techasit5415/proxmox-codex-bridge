import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { registerPcAgent, verifyPcAgentToken } from '$lib/pcAgent';

export const POST: RequestHandler = async ({ request }) => {
	const token = request.headers.get('x-agent-token') || '';
	if (!verifyPcAgentToken(token)) {
		return json({ error: 'Unauthorized: invalid x-agent-token' }, { status: 401 });
	}
	try {
		const body = await request.json();
		const agent = registerPcAgent({
			agentId: body.agentId,
			hostname: body.hostname || 'windows-pc',
			platform: body.platform,
			arch: body.arch,
			username: body.username,
			cwd: body.cwd,
			cpus: body.cpus,
			totalMemGb: body.totalMemGb
		});
		return json({ success: true, agent });
	} catch (err: any) {
		return json({ error: err?.message || 'Registration failed' }, { status: 400 });
	}
};
