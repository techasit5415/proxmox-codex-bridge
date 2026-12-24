export type SlashToolName =
	| 'WEB_SEARCH'
	| 'FETCH_URL'
	| 'PC_EXEC'
	| 'PC_SCREENSHOT'
	| 'RUN_TEST'
	| 'GIT_DIFF'
	| 'LIST_FILES'
	| 'READ_FILE'
	| 'GREP_SEARCH';

export interface SlashToolItem {
	command: string;
	tool: SlashToolName;
	argHint: string;
	description: string;
	needsArg: boolean;
}

export const SLASH_TOOLS: SlashToolItem[] = [
	{
		command: '/search',
		tool: 'WEB_SEARCH',
		argHint: '<คำค้น>',
		description: 'ค้นหาเว็บจริง (DuckDuckGo + ข่าว/Wikipedia fallback) พร้อมลิงก์',
		needsArg: true
	},
	{
		command: '/fetch',
		tool: 'FETCH_URL',
		argHint: '<url>',
		description: 'ดึงเนื้อหาหน้าเว็บจริงมาให้โมเดลอ่าน',
		needsArg: true
	},
	{
		command: '/pc',
		tool: 'PC_EXEC',
		argHint: '<powershell>',
		description: 'รันคำสั่ง PowerShell บน Windows PC (ผ่าน Approval Gate)',
		needsArg: true
	},
	{
		command: '/screen',
		tool: 'PC_SCREENSHOT',
		argHint: '[คำถามเพิ่ม]',
		description: 'แคปภาพหน้าจอ Windows PC สด (ใช้คู่ Codex เพื่อดูภาพด้วย AI)',
		needsArg: false
	},
	{
		command: '/test',
		tool: 'RUN_TEST',
		argHint: '',
		description: 'รัน Automated Test Gate ใน workspace',
		needsArg: false
	},
	{
		command: '/diff',
		tool: 'GIT_DIFF',
		argHint: '',
		description: 'ดู git diff ล่าสุดใน workspace',
		needsArg: false
	},
	{
		command: '/files',
		tool: 'LIST_FILES',
		argHint: '[path]',
		description: 'ดูรายชื่อไฟล์ในโฟลเดอร์ workspace',
		needsArg: false
	},
	{
		command: '/read',
		tool: 'READ_FILE',
		argHint: '<path:start-end>',
		description: 'อ่านเนื้อหาไฟล์ตามช่วงบรรทัด',
		needsArg: true
	},
	{
		command: '/grep',
		tool: 'GREP_SEARCH',
		argHint: '<keyword>',
		description: 'ค้นหาโค้ด/symbol ใน workspace',
		needsArg: true
	}
];

export interface ParsedSlashTool {
	command: string;
	tool: SlashToolName;
	arg: string;
}

/**
 * Returns true if the argument after `/pc` looks like a direct PowerShell/CLI command.
 * Natural-language prompts (e.g. Thai text or English sentences) return false so the AI
 * can translate them into a PowerShell `[TOOL:PC_EXEC]` command and summarize the result.
 */
export function isLikelyPowerShellCommand(arg: string): boolean {
	const raw = (arg || '').trim();
	if (!raw) return false;
	if (/[\u0E00-\u0E7F]/.test(raw)) return false;

	if (
		/^(?:[A-Z][a-z]+-[A-Z][a-zA-Z0-9]*|dir|ls|cd|pwd|cat|type|echo|ipconfig|nvidia-smi|whoami|hostname|tasklist|systeminfo|netstat|ping|tracert|nslookup|curl|wget|git|node|npm|npx|python3?|pip|powershell|pwsh|cmd|wmic|docker|pm2|sc|reg|net|\$[\w:]+)/i.test(
			raw
		)
	) {
		return true;
	}
	if (/[|;]|\$\(|&&/.test(raw)) return true;
	return false;
}

/**
 * Parses an explicit leading `/tool [arg]` command written by the user in chat.
 * Returns null when the message is a normal prompt or an unknown slash command.
 */
export function parseExplicitSlashTool(text: string): ParsedSlashTool | null {
	const raw = (text || '').trim();
	if (!raw.startsWith('/')) return null;

	const m = /^(\/[a-z]+)(?:\s+([\s\S]*))?$/i.exec(raw);
	if (!m) return null;

	const cmd = m[1].toLowerCase();
	const arg = (m[2] || '').trim();
	const found = SLASH_TOOLS.find((t) => t.command === cmd);
	if (!found) return null;
	if (found.needsArg && !arg) return null;

	return {
		command: found.command,
		tool: found.tool,
		arg
	};
}
