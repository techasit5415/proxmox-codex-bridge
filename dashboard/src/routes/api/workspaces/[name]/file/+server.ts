import type { RequestHandler } from './$types';
import fs from 'fs';
import path from 'path';
import { resolveSafeWorkspace } from '$lib/taskRunner';

const IMAGE_MIME: Record<string, string> = {
	'.png': 'image/png',
	'.jpg': 'image/jpeg',
	'.jpeg': 'image/jpeg',
	'.webp': 'image/webp',
	'.gif': 'image/gif',
	'.svg': 'image/svg+xml'
};

const PREVIEW_MIME: Record<string, string> = {
	...IMAGE_MIME,
	'.html': 'text/html; charset=utf-8',
	'.htm': 'text/html; charset=utf-8',
	'.css': 'text/css; charset=utf-8',
	'.js': 'application/javascript; charset=utf-8',
	'.mjs': 'application/javascript; charset=utf-8',
	'.json': 'application/json; charset=utf-8',
	'.txt': 'text/plain; charset=utf-8',
	'.md': 'text/markdown; charset=utf-8',
	'.woff2': 'font/woff2',
	'.woff': 'font/woff'
};

export const GET: RequestHandler = async ({ params, url }) => {
	try {
		const relPath = (url.searchParams.get('path') || '').trim().replace(/^\/+/, '');
		const mode = (url.searchParams.get('mode') || 'raw').trim().toLowerCase();
		if (!relPath) {
			return new Response('Missing path parameter', { status: 400 });
		}

		const wsRoot = resolveSafeWorkspace(params.name);
		if (!fs.existsSync(wsRoot)) {
			return new Response('Workspace not found', { status: 404 });
		}

		const target = path.resolve(wsRoot, relPath);
		const rel = path.relative(wsRoot, target);
		if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
			return new Response('Forbidden path', { status: 403 });
		}

		if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
			return new Response('File not found', { status: 404 });
		}

		// Canonical realpath symlink guard
		const realRoot = fs.realpathSync(wsRoot);
		const realTarget = fs.realpathSync(target);
		const realRel = path.relative(realRoot, realTarget);
		if (!realRel || realRel.startsWith('..') || path.isAbsolute(realRel)) {
			return new Response('Forbidden symlink escape', { status: 403 });
		}

		const stat = fs.statSync(realTarget);
		const ext = path.extname(realTarget).toLowerCase();

		// Mode 1: Text / Code reader (JSON response for File Explorer)
		if (mode === 'text') {
			if (stat.size > 512 * 1024) {
				return new Response(
					JSON.stringify({
						error: 'File too large for inline viewer (> 512KB)',
						size: stat.size
					}),
					{ status: 413, headers: { 'Content-Type': 'application/json' } }
				);
			}
			const content = fs.readFileSync(realTarget, 'utf8');
			return new Response(
				JSON.stringify({
					path: realRel.replace(/\\/g, '/'),
					size: stat.size,
					mtime: stat.mtimeMs,
					ext,
					content
				}),
				{ status: 200, headers: { 'Content-Type': 'application/json' } }
			);
		}

		// Mode 2: Live Web Preview (HTML/CSS/JS/Assets inside sandboxed iframe)
		if (mode === 'preview') {
			const mime = PREVIEW_MIME[ext];
			if (!mime) {
				return new Response('Unsupported preview file type', { status: 415 });
			}
			if (stat.size > 20 * 1024 * 1024) {
				return new Response('File too large', { status: 413 });
			}
			const bytes = fs.readFileSync(realTarget);
			return new Response(bytes, {
				status: 200,
				headers: {
					'Content-Type': mime,
					'Cache-Control': 'no-cache',
					'X-Frame-Options': 'SAMEORIGIN',
					'X-Content-Type-Options': 'nosniff'
				}
			});
		}

		// Default Mode: Safe image serving
		const mime = IMAGE_MIME[ext];
		if (!mime) {
			return new Response('Unsupported file type (images only)', { status: 415 });
		}

		const bytes = fs.readFileSync(realTarget);
		return new Response(bytes, {
			status: 200,
			headers: {
				'Content-Type': mime,
				'Cache-Control': 'public, max-age=300',
				'X-Content-Type-Options': 'nosniff'
			}
		});
	} catch (err: any) {
		return new Response(err?.message || 'Internal error', { status: 500 });
	}
};
