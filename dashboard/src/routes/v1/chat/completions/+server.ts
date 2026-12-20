import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { callKmitlDeepSeekStream, executeTaskPipeline } from '$lib/taskRunner';

interface OpenAIMessage {
	role: 'system' | 'user' | 'assistant' | string;
	content: string | Array<{ type: string; text?: string }>;
}

function flattenContent(content: OpenAIMessage['content']): string {
	if (typeof content === 'string') return content;
	if (Array.isArray(content)) {
		return content
			.map((part) => (part?.type === 'text' && typeof part.text === 'string' ? part.text : ''))
			.filter(Boolean)
			.join('\n');
	}
	return '';
}

function makeChunk(id: string, model: string, delta: Record<string, any>, finishReason: string | null = null) {
	return `data: ${JSON.stringify({
		id,
		object: 'chat.completion.chunk',
		created: Math.floor(Date.now() / 1000),
		model,
		choices: [
			{
				index: 0,
				delta,
				finish_reason: finishReason
			}
		]
	})}\n\n`;
}

export const POST: RequestHandler = async ({ request }) => {
	try {
		const body = await request.json();
		const model = String(body?.model || 'proxmox-deepseek-coder').trim();
		const stream = Boolean(body?.stream);
		const rawMessages: OpenAIMessage[] = Array.isArray(body?.messages) ? body.messages : [];
		const workspace = typeof body?.workspace === 'string' ? body.workspace.trim() : 'auto-temp';

		if (rawMessages.length === 0) {
			return json({ error: { message: 'messages array is required', type: 'invalid_request_error' } }, { status: 400 });
		}

		const normalizedMessages = rawMessages.map((m) => ({
			role: m.role || 'user',
			content: flattenContent(m.content)
		}));

		const completionId = `chatcmpl-pve-${Date.now()}`;
		const created = Math.floor(Date.now() / 1000);

		let replyText = '';
		let promptTokens = 0;
		let completionTokens = 0;

		if (model === 'proxmox-codex' || model === 'proxmox-consensus') {
			const lastUser = [...normalizedMessages].reverse().find((m) => m.role === 'user')?.content || '';
			const sysMsg = normalizedMessages.find((m) => m.role === 'system')?.content || '';
			const combinedPrompt = sysMsg ? `[System Context]\n${sysMsg}\n\n[User Request]\n${lastUser}` : lastUser;

			const res = await executeTaskPipeline({
				id: completionId,
				workspace,
				prompt: combinedPrompt,
				provider: model === 'proxmox-consensus' ? 'consensus' : 'codex',
				status: 'running',
				createdAt: Date.now()
			});

			replyText = res?.consensus?.finalSolution?.logs || res?.logs || '(No response)';
			promptTokens = res?.tokens?.input_tokens || 0;
			completionTokens = res?.tokens?.output_tokens || 0;
		} else {
			// Default fast path: proxmox-deepseek-coder (Local DeepSeek R1 14b GPU)
			const hasSystem = normalizedMessages.some((m) => m.role === 'system');
			const chatMessages = hasSystem
				? normalizedMessages
				: [
						{
							role: 'system',
							content:
								'You are an expert Senior Software Engineer integrated directly into the user IDE via Proxmox Codex Bridge. ' +
								'Provide accurate, clean, production-ready code without placeholders.'
						},
						...normalizedMessages
					];

			const res = await callKmitlDeepSeekStream(chatMessages, 16384);
			replyText = res.thinking ? `<think>\n${res.thinking}\n</think>\n\n${res.reply}` : res.reply;
			promptTokens = res.promptTokens || 0;
			completionTokens = res.completionTokens || 0;
		}

		if (stream) {
			const encoder = new TextEncoder();
			const readable = new ReadableStream({
				start(controller) {
					controller.enqueue(encoder.encode(makeChunk(completionId, model, { role: 'assistant', content: '' })));
					// Emit in smooth chunks so IDE clients render progressively
					const chunkSize = 180;
					for (let i = 0; i < replyText.length; i += chunkSize) {
						controller.enqueue(
							encoder.encode(makeChunk(completionId, model, { content: replyText.slice(i, i + chunkSize) }))
						);
					}
					controller.enqueue(encoder.encode(makeChunk(completionId, model, {}, 'stop')));
					controller.enqueue(encoder.encode('data: [DONE]\n\n'));
					controller.close();
				}
			});

			return new Response(readable, {
				headers: {
					'Content-Type': 'text/event-stream; charset=utf-8',
					'Cache-Control': 'no-cache, no-transform',
					Connection: 'keep-alive'
				}
			});
		}

		return json({
			id: completionId,
			object: 'chat.completion',
			created,
			model,
			choices: [
				{
					index: 0,
					message: {
						role: 'assistant',
						content: replyText
					},
					finish_reason: 'stop'
				}
			],
			usage: {
				prompt_tokens: promptTokens,
				completion_tokens: completionTokens,
				total_tokens: promptTokens + completionTokens
			}
		});
	} catch (err: any) {
		return json(
			{
				error: {
					message: err?.message || 'Internal server error',
					type: 'server_error'
				}
			},
			{ status: 500 }
		);
	}
};
