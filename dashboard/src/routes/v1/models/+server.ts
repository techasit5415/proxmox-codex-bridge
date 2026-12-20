import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async () => {
	const created = Math.floor(Date.now() / 1000);
	return json({
		object: 'list',
		data: [
			{
				id: 'proxmox-deepseek-coder',
				object: 'model',
				created,
				owned_by: 'proxmox-codex-bridge',
				description: 'Local DeepSeek R1 (14b GPU) optimized for IDE coding & refactoring'
			},
			{
				id: 'proxmox-codex',
				object: 'model',
				created,
				owned_by: 'proxmox-codex-bridge',
				description: 'OpenAI Codex CLI (gpt-6.1-sol) via Proxmox Bridge'
			},
			{
				id: 'proxmox-consensus',
				object: 'model',
				created,
				owned_by: 'proxmox-codex-bridge',
				description: 'Dual-Agent Consensus (Codex + DeepSeek R1)'
			}
		]
	});
};
