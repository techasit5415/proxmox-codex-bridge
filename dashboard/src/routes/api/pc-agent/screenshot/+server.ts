import { json } from '@sveltejs/kit';
import fs from 'fs';
import type { RequestHandler } from './$types';
import { capturePcScreenshot, getPcScreenshotFilePath } from '$lib/pcAgent';

export const GET: RequestHandler = async ({ url }) => {
	const file = url.searchParams.get('file') || '';
	const filePath = getPcScreenshotFilePath(file);
	if (!filePath) {
		return new Response('Screenshot not found', { status: 404 });
	}
	const bytes = fs.readFileSync(filePath);
	return new Response(bytes, {
		status: 200,
		headers: {
			'Content-Type': 'image/png',
			'Cache-Control': 'private, max-age=300',
			'X-Content-Type-Options': 'nosniff'
		}
	});
};

export const POST: RequestHandler = async ({ request }) => {
	try {
		let agentId: string | undefined;
		try {
			const body = await request.json();
			if (typeof body?.agentId === 'string' && body.agentId.trim()) {
				agentId = body.agentId.trim();
			}
		} catch {}

		const shot = await capturePcScreenshot(agentId);
		return json({ success: true, screenshot: shot });
	} catch (err: any) {
		return json({ error: err?.message || 'Failed to capture PC screenshot' }, { status: 500 });
	}
};
