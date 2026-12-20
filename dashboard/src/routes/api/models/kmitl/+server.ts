import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { envConfig } from '$lib/env';

export interface KmitlModelInfo {
	id: string;
	max_context?: number;
	size_mb?: number;
	description?: string;
}

const EMBEDDING_MODEL_REGEX = /(embed|bge-|rerank)/i;

let cachedModels: KmitlModelInfo[] | null = null;
let cachedAt = 0;
const CACHE_TTL_MS = 60_000;

export const GET: RequestHandler = async ({ url }) => {
	const forceRefresh = url.searchParams.get('refresh') === '1';
	const now = Date.now();

	if (!forceRefresh && cachedModels && now - cachedAt < CACHE_TTL_MS) {
		return json({ success: true, cached: true, models: cachedModels });
	}

	const token = envConfig.kmitlToken;
	try {
		const res = await fetch(envConfig.kmitlModelsUrl, {
			headers: token ? { Authorization: `Bearer ${token}` } : {},
			signal: AbortSignal.timeout(8000)
		});
		if (!res.ok) {
			throw new Error(`KMITL API returned HTTP ${res.status}`);
		}
		const payload: any = await res.json();
		const list: KmitlModelInfo[] = (Array.isArray(payload?.data) ? payload.data : [])
			.filter((m: any) => m?.id && !EMBEDDING_MODEL_REGEX.test(String(m.id)))
			.map((m: any) => ({
				id: String(m.id),
				max_context: typeof m.max_context === 'number' ? m.max_context : undefined,
				size_mb: typeof m.size_mb === 'number' ? m.size_mb : undefined,
				description: typeof m.description === 'string' ? m.description : undefined
			}))
			.sort((a: KmitlModelInfo, b: KmitlModelInfo) => (b.size_mb || 0) - (a.size_mb || 0));

		cachedModels = list;
		cachedAt = now;
		return json({ success: true, cached: false, models: list });
	} catch (err: any) {
		return json(
			{
				success: false,
				error: err?.message || 'Failed to fetch KMITL models',
				models: cachedModels || []
			},
			{ status: cachedModels ? 200 : 502 }
		);
	}
};
