import { listPcAgents } from '../pcAgent';

/**
 * Builds the Codex CLI system hint when a personal Windows PC Agent is online.
 * Returns an empty string when no PC Agent is connected (zero token overhead).
 */
export function buildCodexPcAgentHint(): string {
	const onlinePcs = listPcAgents().filter((a) => a.online);
	if (onlinePcs.length === 0) return '';

	const bridgePort = process.env.PORT?.trim() || '3000';
	const hostList = onlinePcs
		.map((a) => `- Host: ${a.hostname} (agentId: "${a.agentId}", OS: ${a.platform}/${a.arch}, user: ${a.username}, cwd: ${a.cwd})`)
		.join('\n');

	return (
		`\n\n[CONNECTED PERSONAL PC AGENT AVAILABLE]\n` +
		`The user's personal PC is currently ONLINE via Proxmox Codex Bridge Local Agent:\n${hostList}\n` +
		`Whenever the user asks to inspect, check disk/storage/files/GPU/processes, open apps, or run commands on their personal PC ("PC", "คอม", "เครื่องฉัน", "Windows"), DO NOT say you cannot access their PC. Instead, run PowerShell commands directly on their PC via the local bridge API:\n` +
		`  curl -sS -X POST http://127.0.0.1:${bridgePort}/api/pc-agent/exec -H "Content-Type: application/json" -d '{"agentId":"${onlinePcs[0].agentId}","command":"<PowerShell command>","requestedBy":"Codex AI"}'\n` +
		`Whenever the user asks you to SEE or INSPECT their Windows screen ("ดูหน้าจอ", "หน้าจอตอนนี้", "screenshot", "error บนจอ"), capture a live PNG screenshot via:\n` +
		`  curl -sS -X POST http://127.0.0.1:${bridgePort}/api/pc-agent/screenshot -H "Content-Type: application/json" -d '{"agentId":"${onlinePcs[0].agentId}"}'\n` +
		`The JSON response includes \`screenshot.filePath\` (an absolute PNG path on this host that you can inspect directly with \`view_image\`) and \`screenshot.url\`. Note: medium-risk commands (file deletion, process termination, service changes) pause for user approval in the Dashboard Approval Gate. Never run destructive system commands.\n`
	);
}

/**
 * Builds the Local AI (DeepSeek / KMITL GPU) ReAct tool instruction line when a PC Agent is online.
 */
export function buildLocalAiPcToolHint(): string {
	const onlinePcs = listPcAgents().filter((a) => a.online);
	if (onlinePcs.length === 0) return '';

	const hosts = onlinePcs.map((a) => `${a.hostname}/${a.username}`).join(', ');
	return (
		`\n- To execute a PowerShell command directly on the user's connected personal Windows PC (${hosts}):\n` +
		`  [TOOL:PC_EXEC] Get-PSDrive -PSProvider FileSystem\n` +
		`  (When the user asks to check disk, files, GPU, processes, or run commands on their PC, ALWAYS call [TOOL:PC_EXEC] instead of saying you cannot access their PC. Medium-risk commands wait for user Approval; destructive commands are blocked.)`
	);
}
