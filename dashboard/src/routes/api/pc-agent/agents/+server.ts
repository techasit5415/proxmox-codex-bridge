import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { listPcAgents, getPcCommandHistory, getPcAgentToken } from '$lib/pcAgent';

export const GET: RequestHandler = async () => {
	const token = getPcAgentToken();
	return json({
		agents: listPcAgents(),
		history: getPcCommandHistory(30),
		tokenConfigured: Boolean(process.env.PC_AGENT_TOKEN?.trim()),
		tokenHint: token ? `${token.slice(0, 6)}...${token.slice(-4)}` : ''
	});
};
