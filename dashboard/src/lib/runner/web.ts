/**
 * Web fetching, DuckDuckGo search, SSRF guard, and text sanitization helpers.
 */

export function sanitizeForApi(text: string, maxChars = 4000): string {
	if (!text) return '';
	let clean = text
		.replace(/\x1b\[[0-9;]*[a-zA-Z]/g, '')
		.replace(/[\x00-\x08\x0B-\x0C\x0E-\x1F]/g, '');
	if (clean.length > maxChars) {
		clean = clean.slice(0, maxChars) + '\n...[truncated for token limit]';
	}
	return clean;
}

/**
 * SSRF Guard: validates that a URL is a public http/https URL and does not target
 * loopback, RFC1918 private networks, link-local, or internal metadata endpoints.
 */
export function isSafePublicUrl(urlStr: string): boolean {
	try {
		const u = new URL(urlStr);
		if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
		const host = u.hostname.toLowerCase();
		if (
			host === 'localhost' ||
			host === '127.0.0.1' ||
			host === '0.0.0.0' ||
			host === '::1' ||
			host.endsWith('.local') ||
			host.endsWith('.internal') ||
			host.endsWith('.localhost') ||
			host.startsWith('10.') ||
			host.startsWith('192.168.') ||
			host.startsWith('169.254.') ||
			/^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
		) {
			return false;
		}
		return true;
	} catch {
		return false;
	}
}

/**
 * Fetches clean readable text/markdown from a public web URL.
 * Uses Jina Reader (r.jina.ai) for clean Markdown extraction with direct HTML fallback.
 */
export async function fetchWebPageText(url: string, maxChars = 5500): Promise<string> {
	if (!isSafePublicUrl(url)) {
		return `[Blocked URL: ${url} is not a valid public HTTP/HTTPS address]`;
	}

	try {
		const res = await fetch(`https://r.jina.ai/${url}`, {
			headers: { 'User-Agent': 'ProxmoxCodexBridge/2.4', 'X-Return-Format': 'markdown' },
			signal: AbortSignal.timeout(12000)
		});
		if (res.ok) {
			const text = await res.text();
			if (text && text.trim().length > 80) {
				return sanitizeForApi(text.trim(), maxChars);
			}
		}
	} catch {}

	try {
		const res = await fetch(url, {
			headers: { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) ProxmoxBridge/2.4' },
			signal: AbortSignal.timeout(10000)
		});
		if (!res.ok) {
			return `[HTTP ${res.status} fetching ${url}]`;
		}
		const html = await res.text();
		const stripped = html
			.replace(/<script[\s\S]*?<\/script>/gi, ' ')
			.replace(/<style[\s\S]*?<\/style>/gi, ' ')
			.replace(/<[^>]+>/g, ' ')
			.replace(/\s+/g, ' ')
			.trim();
		return sanitizeForApi(stripped, maxChars);
	} catch (e: any) {
		return `[Error fetching ${url}: ${e.message}]`;
	}
}

/**
 * Performs a live web search via DuckDuckGo Lite and returns top results with titles, URLs, and snippets.
 */
export async function searchWebDuckDuckGo(query: string, maxResults = 6): Promise<string> {
	if (!query || !query.trim()) return '(Empty search query)';
	try {
		const res = await fetch('https://lite.duckduckgo.com/lite/', {
			method: 'POST',
			headers: {
				'Content-Type': 'application/x-www-form-urlencoded',
				'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64; rv:128.0) Gecko/20100101 Firefox/128.0'
			},
			body: 'q=' + encodeURIComponent(query.trim()),
			signal: AbortSignal.timeout(12000)
		});
		if (!res.ok) return `[Web Search Error: HTTP ${res.status}]`;
		const html = await res.text();
		const strip = (s: string) =>
			s
				.replace(/<[^>]+>/g, '')
				.replace(/&amp;/g, '&')
				.replace(/&quot;/g, '"')
				.replace(/&#x27;/g, "'")
				.replace(/&lt;/g, '<')
				.replace(/&gt;/g, '>')
				.replace(/\s+/g, ' ')
				.trim();

		const results: string[] = [];
		const regex =
			/<a[^>]+href=["']([^"']+)["'][^>]+class=['"]result-link['"][^>]*>([\s\S]*?)<\/a>[\s\S]*?<td[^>]+class=['"]result-snippet['"][^>]*>([\s\S]*?)<\/td>/gi;
		let m;
		while ((m = regex.exec(html)) !== null && results.length < maxResults) {
			const href = m[1];
			const title = strip(m[2]);
			const snippet = strip(m[3]);
			if (title && href) {
				results.push(`${results.length + 1}. **${title}**\n   URL: ${href}\n   Snippet: ${snippet}`);
			}
		}
		if (results.length === 0) {
			return `No web search results found for "${query}".`;
		}
		return `Web Search Results for "${query}":\n\n` + results.join('\n\n');
	} catch (e: any) {
		return `[Web Search Error: ${e.message}]`;
	}
}

/**
 * Extracts a clean search query when the user explicitly asks to search the web / look up news or prices.
 * Returns null for regular coding/chat prompts so we don't trigger unnecessary network requests.
 */
export function extractAutoSearchQuery(text: string): string | null {
	const raw = (text || '').trim();
	if (!raw || raw.length > 260) return null;

	const intentRegex =
		/(ค้นหา|หาข้อมูล|เสิร์ช|เสิช|เช็[กค]ข่าว|ข่าวล่าสุด|ข่าววันนี้|ข่าวเกี่ยว(?:กับ)?|ราคาหุ้น|ราคาวันนี้|\b(?:web\s*search|search(?:\s+(?:for|about|online))?|look\s*up|google|latest\s+news(?:\s+(?:about|on|for))?|stock\s+price(?:\s+(?:of|for))?)\b)/i;
	if (!intentRegex.test(raw)) return null;

	let cleaned = raw
		.replace(/^(?:ช่วย|ลอง|ขอ|กรุณา|please|can you|could you)\s*/i, '')
		.replace(intentRegex, ' ')
		.replace(/(?:เกี่ยวกับ|เกี่ยว|เรื่อง|ให้หน่อย|ให้ที|หน่อย|ที|ด้วย|ครับ|ค่ะ|นะ|จ้า|เว็บ|เน็ต|อินเทอร์เน็ต|google|on the web|online|please)/gi, ' ')
		.replace(/\s+/g, ' ')
		.trim();

	if (cleaned.length < 2) return null;
	return cleaned.slice(0, 120);
}

/**
 * Pre-fetches non-cloned web URLs found in the user prompt so DeepSeek can read external pages directly.
 */
export async function prefetchPromptWebUrls(
	prompt: string,
	clonedRepoFullName?: string,
	onEvent?: (event: Record<string, any>) => Promise<void>
): Promise<string> {
	if (!prompt) return '';
	const matches = prompt.match(/https?:\/\/[^\s)>\]"',;]+/gi) || [];
	const uniqueUrls = [...new Set(matches.map(u => u.replace(/[.,;!?]+$/, '')))];

	const toFetch = uniqueUrls
		.filter(u => {
			if (!isSafePublicUrl(u)) return false;
			if (clonedRepoFullName && u.toLowerCase().includes(clonedRepoFullName.toLowerCase())) {
				const afterRepo = u.split(new RegExp(clonedRepoFullName, 'i'))[1] || '';
				if (afterRepo === '' || afterRepo === '/' || afterRepo.toLowerCase() === '.git') {
					return false;
				}
			}
			return true;
		})
		.slice(0, 2);

	if (toFetch.length === 0) return '';

	if (onEvent) {
		await onEvent({ type: 'stage', stage: `Fetching ${toFetch.length} web URL(s)...` });
	}

	const sections: string[] = [];
	for (const url of toFetch) {
		const content = await fetchWebPageText(url, 4500);
		sections.push(`--- URL: ${url} ---\n${content}`);
	}
	return sections.join('\n\n');
}
