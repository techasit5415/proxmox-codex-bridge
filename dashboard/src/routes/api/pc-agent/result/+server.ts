import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { submitPcCommandResult, verifyPcAgentToken } from '$lib/pcAgent';

export const POST: RequestHandler = async ({ request }) => {
	const token = request.headers.get('x-agent-token') || '';
	if (!verifyPcAgentToken(token)) {
		return json({ error: 'Unauthorized: invalid x-agent-token' }, { status: 401 });
	}
	try {
		const body = await request.json();
		const ok = submitPcCommandResult({
			cmdId: body.cmdId,
			agentId: body.agentId,
			exitCode: body.exitCode ?? null,
			stdout: body.stdout || '',
			stderr: body.stderr || '',
			durationMs: body.durationMs,
			imageBase64: typeof body.imageBase64 === 'string' ? body.imageBase64 : undefined
		});
		return json({ success: ok });
	} catch (err: any) {
		return json({ error: err?.message || 'Failed to record result' }, { status: 400 });
	}
};
