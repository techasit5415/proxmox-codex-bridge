import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { isPcAgentRegistered, pollPcAgentCommands, verifyPcAgentToken } from '$lib/pcAgent';

export const GET: RequestHandler = async ({ request, url }) => {
	const token = request.headers.get('x-agent-token') || '';
	if (!verifyPcAgentToken(token)) {
		return json({ error: 'Unauthorized: invalid x-agent-token' }, { status: 401 });
	}
	const agentId = (url.searchParams.get('agentId') || '').trim();
	if (!agentId) {
		return json({ error: 'Missing agentId' }, { status: 400 });
	}
	if (!isPcAgentRegistered(agentId)) {
		return json({ error: 'Agent session expired after server restart; please re-register' }, { status: 410 });
	}
	const commands = await pollPcAgentCommands(agentId, 25_000);
	return json({ commands });
};
