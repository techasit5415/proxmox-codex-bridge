import { exec } from 'child_process';
import util from 'util';
import path from 'path';
import fs from 'fs';
import { detectTaskType } from '../types';
import type { AIModelConfig, TaskResult } from '../types';
import { resolveModelApiKey } from '../models';
import { parseOpenAICompatibleResponse } from '../openaiCompat';
import { getSanitizedEnv, safeReadWorkspaceFile, buildWorkspaceSnapshot } from './workspace';
import { fetchWebPageText, searchWebDuckDuckGo } from './web';

const execAsync = util.promisify(exec);
const KMITL_API_URL = 'https://aipass.cskmitl.com/api/chat';
const DEEPSEEK_MODEL = 'deepseek-r1:14b';

export interface DeepSeekStreamOptions {
	numCtx?: number;
	signal?: AbortSignal;
	onToken?: (channel: 'thinking' | 'content', chunk: string) => void;
}

/**
 * Unified Streaming KMITL DeepSeek API Client.
 * Uses stream: true, num_ctx: 16384, AbortSignal support, and throttled live token callbacks.
 */
export async function callKmitlDeepSeekStream(
	messages: Array<{ role: string; content: string }>,
	numCtxOrOpts: number | DeepSeekStreamOptions = 16384
): Promise<{
	thinking: string;
	reply: string;
	promptTokens: number;
	completionTokens: number;
	cachedTokens: number;
}> {
	const opts: DeepSeekStreamOptions =
		typeof numCtxOrOpts === 'number' ? { numCtx: numCtxOrOpts } : numCtxOrOpts;
	const numCtx = opts.numCtx ?? 16384;
	const kmitlToken = process.env.KMITL_TOKEN || '';

	const res = await fetch(KMITL_API_URL, {
		method: 'POST',
		headers: {
			Authorization: `Bearer ${kmitlToken}`,
			'Content-Type': 'application/json'
		},
		body: JSON.stringify({
			model: DEEPSEEK_MODEL,
			messages,
			options: { num_ctx: numCtx },
			stream: true
		}),
		signal: opts.signal
	});

	if (!res.ok) {
		const errText = await res.text().catch(() => '');
		throw new Error(`KMITL API Error (${res.status}): ${errText}`);
	}

	const reader = res.body?.getReader();
	const decoder = new TextDecoder();
	let buffer = '';
	let thinking = '';
	let reply = '';
	let promptTokens = 0;
	let completionTokens = 0;
	let cachedTokens = 0;

	let pendingThinking = '';
	let pendingContent = '';
	let flushTimer: NodeJS.Timeout | null = null;

	const flushTokens = () => {
		if (flushTimer) {
			clearTimeout(flushTimer);
			flushTimer = null;
		}
		if (!opts.onToken) return;
		if (pendingThinking) {
			const c = pendingThinking;
			pendingThinking = '';
			opts.onToken('thinking', c);
		}
		if (pendingContent) {
			const c = pendingContent;
			pendingContent = '';
			opts.onToken('content', c);
		}
	};

	const scheduleFlush = () => {
		if (!opts.onToken || flushTimer) return;
		flushTimer = setTimeout(flushTokens, 100);
	};

	if (reader) {
		try {
			while (true) {
				if (opts.signal?.aborted) {
					await reader.cancel().catch(() => {});
					throw new Error('Task cancelled by user');
				}
				const { done, value } = await reader.read();
				if (done) break;
				buffer += decoder.decode(value, { stream: true });
				const lines = buffer.split('\n');
				buffer = lines.pop() || '';
				for (const line of lines) {
					if (!line.trim()) continue;
					try {
						const json = JSON.parse(line);
						if (json.message?.thinking) {
							thinking += json.message.thinking;
							pendingThinking += json.message.thinking;
							scheduleFlush();
						}
						if (json.message?.content) {
							reply += json.message.content;
							pendingContent += json.message.content;
							scheduleFlush();
						}
						if (json.prompt_eval_count) promptTokens = json.prompt_eval_count;
						if (json.eval_count) completionTokens = json.eval_count;
						if (json.prompt_eval_cached_count) cachedTokens = json.prompt_eval_cached_count;
					} catch {}
				}
			}
		} finally {
			flushTokens();
		}
	}

	return { thinking, reply, promptTokens, completionTokens, cachedTokens };
}

export async function runDeepSeekTask(
	target: string,
	prompt: string,
	branchName: string,
	cwdOverride?: string,
	preFetchedWebContext = '',
	onEvent?: (event: Record<string, any>) => Promise<void>,
	attachmentContext = '',
	signal?: AbortSignal
): Promise<TaskResult> {
	const runDir = cwdOverride || target;
	if (!cwdOverride) {
		try {
			await execAsync(`git checkout -b ${branchName}`, { cwd: target, env: getSanitizedEnv() });
		} catch {}
	}

	const taskType = detectTaskType(prompt);
	const workspaceSnapshot = await buildWorkspaceSnapshot(runDir, attachmentContext ? 4000 : 10000);

	const toolInstructions = `
=== AGENTIC TOOLS AVAILABLE (EXECUTED BY PROXMOX BRIDGE) ===
You have live access to the workspace files (including uploaded files & per-page PDF extractions in \`attachments/\`) and the internet via the Proxmox Bridge!
If the provided Attached Document Content, Workspace Snapshot, or Pre-Fetched Web Content below is not enough and you need to inspect specific pages (e.g. \`attachments/<filename>_pages/page_018.txt\`) or search the internet before answering, output one or more tool commands on their own line:
- To read a specific file or extracted PDF page in the workspace:
  [TOOL:READ_FILE] attachments/example.pdf_pages/page_001.txt
- To list files in a subdirectory:
  [TOOL:LIST_FILES] attachments
- To search the internet (DuckDuckGo):
  [TOOL:WEB_SEARCH] your search query
- To fetch a specific web page URL:
  [TOOL:FETCH_URL] https://example.com/page

If you already have enough information in the Attached Document Content, Workspace Snapshot, and Pre-Fetched Web Content below, answer the user's request directly and thoroughly without outputting [TOOL:...] lines.`;

	const systemPrompt =
		taskType === 'general'
			? `You are an expert AI Software Architect, Document Auditor, Advisor, and Analyst running on the Proxmox Multi-Agent Bridge.
Provide a clear, accurate, evidence-based, and comprehensive response in the requested language (e.g. Thai).
Base your analysis strictly on the real Attached Document Content, Workspace Snapshot, Pre-Fetched Web Content, and any Tool results. Never guess or hallucinate contents.
Do NOT output file: blocks or modify files unless explicitly asked to write files.
${toolInstructions}`
			: `You are an expert software engineer running on the Proxmox Multi-Agent Bridge. Given a user task and workspace files, generate the necessary code changes.
For each file you create or modify, format your response strictly using this syntax:

file:path/to/file.ext
\`\`\`language
<complete file content here>
\`\`\`

Do not output git diff markers directly, just output the complete file contents inside the file: block.
${toolInstructions}`;

	const contextSections: string[] = [];
	if (attachmentContext) {
		contextSections.push(`=== REAL UPLOADED FILES & EXTRACTED DOCUMENT CONTENT ===\n${attachmentContext}`);
	}
	if (workspaceSnapshot && workspaceSnapshot !== '(Empty workspace)') {
		contextSections.push(workspaceSnapshot);
	}
	if (preFetchedWebContext) {
		contextSections.push(`=== PRE-FETCHED WEB CONTENT ===\n${preFetchedWebContext}`);
	}
	contextSections.push(`=== USER TASK / QUESTION ===\n${prompt}`);

	const messages: Array<{ role: string; content: string }> = [
		{ role: 'system', content: systemPrompt },
		{ role: 'user', content: contextSections.join('\n\n') }
	];

	const MAX_AGENT_TURNS = 3;
	const allThinking: string[] = [];
	let finalReply = '';
	let totalPromptTokens = 0;
	let totalCompletionTokens = 0;
	let totalCachedTokens = 0;

	for (let turn = 0; turn < MAX_AGENT_TURNS; turn++) {
		if (signal?.aborted) throw new Error('Task cancelled by user');

		const step = await callKmitlDeepSeekStream(messages, {
			numCtx: 16384,
			signal,
			onToken: onEvent
				? (channel, chunk) => {
						onEvent({ type: 'token', provider: 'deepseek', channel, chunk }).catch(() => {});
					}
				: undefined
		});

		if (step.thinking) {
			allThinking.push(turn === 0 ? step.thinking : `[Turn ${turn + 1} Thinking]\n${step.thinking}`);
		}
		totalPromptTokens += step.promptTokens || 35;
		totalCompletionTokens += step.completionTokens || 0;
		totalCachedTokens += step.cachedTokens || 0;
		finalReply = step.reply;

		const toolRegex = /\[TOOL:(READ_FILE|LIST_FILES|WEB_SEARCH|FETCH_URL)\][ \t]*([^\r\n]*)/gi;
		const toolCalls: Array<{ type: string; arg: string }> = [];
		let tMatch;
		while ((tMatch = toolRegex.exec(step.reply)) !== null && toolCalls.length < 4) {
			const tType = tMatch[1].toUpperCase();
			const tArg = (tMatch[2] || '').trim();
			if (tType !== 'LIST_FILES' && !tArg) continue;
			toolCalls.push({ type: tType, arg: tArg || '.' });
		}

		if (toolCalls.length === 0 || turn === MAX_AGENT_TURNS - 1) {
			break;
		}

		const toolResults: string[] = [];
		for (const tc of toolCalls) {
			if (signal?.aborted) throw new Error('Task cancelled by user');
			if (onEvent) {
				await onEvent({ type: 'stage', stage: `Running tool: ${tc.type} (${tc.arg.slice(0, 45)})...` });
			}
			let resText = '';
			if (tc.type === 'READ_FILE') {
				resText = safeReadWorkspaceFile(runDir, tc.arg, 4500);
			} else if (tc.type === 'LIST_FILES') {
				resText = safeReadWorkspaceFile(runDir, tc.arg || '.', 3000);
			} else if (tc.type === 'WEB_SEARCH') {
				resText = await searchWebDuckDuckGo(tc.arg, 5);
			} else if (tc.type === 'FETCH_URL') {
				resText = await fetchWebPageText(tc.arg, 4500);
			}
			toolResults.push(`=== RESULT OF [TOOL:${tc.type}] ${tc.arg} ===\n${resText}`);
			allThinking.push(`[Executed tool: ${tc.type} "${tc.arg}"] (${resText.length} chars returned)`);
		}

		messages.push({ role: 'assistant', content: step.reply });
		messages.push({
			role: 'user',
			content: `${toolResults.join('\n\n')}\n\nNow provide your complete, final response to the user's original task in the requested language (e.g. Thai) based on all gathered evidence. Do NOT output further [TOOL:...] commands.`
		});
	}

	const combinedThinking = allThinking.join('\n\n');
	const fullLogs = combinedThinking ? `<think>\n${combinedThinking}\n</think>\n\n${finalReply}` : finalReply;
	const totalTokens = totalPromptTokens + totalCompletionTokens;
	const netTokens = Math.max(0, totalTokens - totalCachedTokens);

	let modifiedFiles = 0;
	if (taskType === 'code') {
		const regex = /(?:file:([^\n\r]+)[\r\n]+)?```[a-zA-Z0-9_\-]*[\r\n]+([\s\S]*?)```/g;
		let match;
		while ((match = regex.exec(finalReply)) !== null) {
			let filePath = match[1]?.trim();
			const fileContent = match[2];

			if (!filePath) {
				const firstLine = fileContent.trim().split('\n')[0];
				if (firstLine.startsWith('//') || firstLine.startsWith('#')) {
					const candidate = firstLine.replace(/^(\/\/|#)\s*/, '').trim();
					if (candidate.includes('.') && !candidate.includes(' ')) {
						filePath = candidate;
					}
				}
			}

			if (filePath) {
				const root = path.resolve(runDir);
				const absPath = path.resolve(root, filePath.replace(/^\/+/, ''));
				const rel = path.relative(root, absPath);
				if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) {
					fs.mkdirSync(path.dirname(absPath), { recursive: true });
					fs.writeFileSync(absPath, fileContent, 'utf8');
					modifiedFiles++;
				}
			}
		}
	}

	const { stdout: diff } = await execAsync('git diff', { cwd: runDir, env: getSanitizedEnv() });
	const { stdout: status } = await execAsync('git status -s', { cwd: runDir, env: getSanitizedEnv() });

	return {
		provider: 'DeepSeek R1 (14b GPU)',
		branch: branchName,
		status: status.trim() || 'Clean',
		diff: diff.trim() || (modifiedFiles > 0 ? `(${modifiedFiles} files created/modified - untracked)` : '(No files modified)'),
		logs: fullLogs.trim(),
		tokens: {
			total_tokens: totalTokens,
			input_tokens: totalPromptTokens,
			cached_input_tokens: totalCachedTokens,
			output_tokens: totalCompletionTokens,
			net_tokens: netTokens
		}
	};
}

export async function runCustomModelTask(
	modelConfig: AIModelConfig,
	target: string,
	prompt: string,
	branch: string,
	options?: {
		signal?: AbortSignal;
		onEvent?: (event: Record<string, any>) => Promise<void>;
	}
): Promise<TaskResult> {
	const taskType = detectTaskType(prompt);
	let fileList = '';
	try {
		const { stdout } = await execAsync('git ls-files', { cwd: target, env: getSanitizedEnv() });
		fileList = stdout.trim().split('\n').slice(0, 50).join('\n');
	} catch {}

	const systemPrompt =
		taskType === 'general'
			? `You are an expert AI assistant and advisor. Provide a clear, detailed, and structured response in the requested language (e.g. Thai).`
			: `You are an expert software engineer. Given a user task and workspace files, generate the necessary code changes.
For each file you create or modify, format your response strictly using this syntax:
file:path/to/file.ext
\`\`\`language
<complete file content here>
\`\`\`
Do not output git diff markers directly, just output the complete file contents inside the file: block.`;

	const userContent = taskType === 'general' ? prompt : `Workspace files:\n${fileList}\n\nTask:\n${prompt}`;
	const resolvedKey = resolveModelApiKey(modelConfig.apiKey);

	let reply = '';
	let thinking = '';
	let totalTokens = 0;

	if (modelConfig.type === 'anthropic') {
		const res = await fetch('https://api.anthropic.com/v1/messages', {
			method: 'POST',
			headers: {
				'x-api-key': resolvedKey,
				'anthropic-version': '2023-06-01',
				'content-type': 'application/json'
			},
			body: JSON.stringify({
				model: modelConfig.modelId || 'claude-3-5-sonnet-20241022',
				max_tokens: 4096,
				system: systemPrompt,
				messages: [{ role: 'user', content: userContent }]
			}),
			signal: options?.signal
		});
		if (!res.ok) {
			const errText = await res.text().catch(() => '');
			throw new Error(`Anthropic API Error (${res.status}): ${errText}`);
		}
		const data = await res.json();
		for (const block of data.content || []) {
			if (block.type === 'text') reply += block.text;
			if (block.type === 'thinking') thinking += block.thinking;
		}
		totalTokens = (data.usage?.input_tokens || 0) + (data.usage?.output_tokens || 0);
	} else if (modelConfig.type === 'openai-compatible') {
		const endpoint = modelConfig.endpoint || 'https://api.openai.com/v1/chat/completions';
		const res = await fetch(endpoint, {
			method: 'POST',
			headers: {
				Authorization: `Bearer ${resolvedKey}`,
				'Content-Type': 'application/json'
			},
			body: JSON.stringify({
				model: modelConfig.modelId || 'gpt-4o',
				messages: [
					{ role: 'system', content: systemPrompt },
					{ role: 'user', content: userContent }
				]
			}),
			signal: options?.signal
		});
		if (!res.ok) {
			const errText = await res.text().catch(() => '');
			throw new Error(`API Error (${res.status}): ${errText}`);
		}
		const data = await res.json();
		const parsed = parseOpenAICompatibleResponse(data);
		if (!parsed.ok) {
			throw new Error(parsed.error);
		}
		reply = parsed.content;
		thinking = parsed.thinking;
		totalTokens = data.usage?.total_tokens || 0;
	} else if (modelConfig.type === 'ollama') {
		const endpoint = modelConfig.endpoint || 'http://localhost:11434/api/chat';
		const headers: Record<string, string> = { 'Content-Type': 'application/json' };
		if (resolvedKey) headers['Authorization'] = `Bearer ${resolvedKey}`;
		const res = await fetch(endpoint, {
			method: 'POST',
			headers,
			body: JSON.stringify({
				model: modelConfig.modelId,
				messages: [
					{ role: 'system', content: systemPrompt },
					{ role: 'user', content: userContent }
				],
				stream: false
			}),
			signal: options?.signal
		});
		if (!res.ok) {
			const errText = await res.text().catch(() => '');
			throw new Error(`Ollama Error (${res.status}): ${errText}`);
		}
		const data = await res.json();
		reply = data.message?.content || '';
		if (data.message?.thinking) thinking = data.message.thinking;
		totalTokens = (data.prompt_eval_count || 0) + (data.eval_count || 0);
	}

	if (reply && options?.onEvent) {
		options.onEvent({ type: 'token', provider: modelConfig.id, channel: 'content', chunk: reply }).catch(() => {});
	}

	let diff = '';
	if (taskType === 'code') {
		const fileRegex = /file:([^\n]+)\s*```[a-zA-Z0-9_-]*\n([\s\S]*?)```/g;
		let match;
		const writtenFiles: string[] = [];
		while ((match = fileRegex.exec(reply)) !== null) {
			const filePath = match[1].trim();
			const fileContent = match[2];
			const root = path.resolve(target);
			const fullPath = path.resolve(root, filePath.replace(/^\/+/, ''));
			const rel = path.relative(root, fullPath);
			if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) {
				fs.mkdirSync(path.dirname(fullPath), { recursive: true });
				fs.writeFileSync(fullPath, fileContent, 'utf8');
				writtenFiles.push(filePath);
			}
		}
		if (writtenFiles.length > 0) {
			try {
				await execAsync(`git checkout -b ${branch}`, { cwd: target, env: getSanitizedEnv() });
			} catch {}
			await execAsync('git add -A', { cwd: target, env: getSanitizedEnv() });
			await execAsync(`git commit -m "${modelConfig.name}: ${prompt.slice(0, 50).replace(/"/g, '\\"')}"`, {
				cwd: target,
				env: getSanitizedEnv()
			});
			const { stdout: diffOut } = await execAsync('git diff HEAD~1 HEAD', { cwd: target, env: getSanitizedEnv() });
			diff = diffOut;
		}
	}

	const thinkSection = thinking ? `<think>\n${thinking}\n</think>\n\n` : '';
	return {
		provider: modelConfig.name,
		branch,
		status: 'Success',
		diff,
		logs: (thinkSection + reply).trim(),
		tokens: {
			total_tokens: totalTokens,
			input_tokens: 0,
			cached_input_tokens: 0,
			output_tokens: totalTokens,
			net_tokens: totalTokens
		}
	};
}
