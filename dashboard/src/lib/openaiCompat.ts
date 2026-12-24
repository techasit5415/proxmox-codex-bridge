export type OpenAICompatParseResult =
	| {
			ok: true;
			content: string;
			thinking: string;
			finishReason?: string;
	  }
	| {
			ok: false;
			error: string;
	  };

/**
 * Validates and extracts text/reasoning from OpenAI-compatible chat completion JSON.
 * Handles providers like MiniMax that return HTTP 200 with `base_resp.status_code !== 0`,
 * standard `{ error }` payloads, and reasoning models that emit `reasoning_content`.
 */
export function parseOpenAICompatibleResponse(data: any): OpenAICompatParseResult {
	if (!data || typeof data !== 'object') {
		return {
			ok: false,
			error: `Invalid JSON response from provider: ${String(data).slice(0, 200)}`
		};
	}

	// MiniMax (and some Chinese OpenAI-compatible gateways) return HTTP 200 with base_resp error
	const baseResp = data.base_resp;
	if (baseResp && typeof baseResp === 'object' && baseResp.status_code !== undefined && Number(baseResp.status_code) !== 0) {
		const code = baseResp.status_code;
		const msg = baseResp.status_msg || 'Unknown provider error';
		return {
			ok: false,
			error: `Provider Error (${code}): ${msg}`
		};
	}

	// Standard error object returned inside HTTP 200
	if (data.error) {
		const errMsg =
			typeof data.error === 'string'
				? data.error
				: data.error.message || JSON.stringify(data.error);
		return {
			ok: false,
			error: `API Error: ${String(errMsg).slice(0, 400)}`
		};
	}

	const choice = Array.isArray(data.choices) ? data.choices[0] : undefined;
	const message = choice?.message;
	const rawContent = message?.content;
	const content =
		typeof rawContent === 'string'
			? rawContent
			: Array.isArray(rawContent)
				? rawContent
						.map((part: any) => (typeof part === 'string' ? part : part?.text || ''))
						.join('')
				: typeof data.reply === 'string'
					? data.reply
					: '';

	const rawThinking = message?.reasoning_content ?? message?.reasoning ?? '';
	const thinking = typeof rawThinking === 'string' ? rawThinking : '';

	if (!content.trim() && !thinking.trim()) {
		return {
			ok: false,
			error: `Empty response from provider (no choices/content). Raw: ${JSON.stringify(data).slice(0, 300)}`
		};
	}

	return {
		ok: true,
		content,
		thinking,
		finishReason: choice?.finish_reason
	};
}
