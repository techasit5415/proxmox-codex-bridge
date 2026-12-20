import type { RequestHandler } from './$types';
import fs from 'fs';
import path from 'path';
import { resolveSafeWorkspace } from '$lib/taskRunner';

const MIME_MAP: Record<string, string> = {
	'.png': 'image/png',
	'.jpg': 'image/jpeg',
	'.jpeg': 'image/jpeg',
	'.webp': 'image/webp',
	'.gif': 'image/gif',
	'.svg': 'image/svg+xml'
};

export const GET: RequestHandler = async ({ params, url }) => {
	try {
		const relPath = (url.searchParams.get('path') || '').trim().replace(/^\/+/, '');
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

		const ext = path.extname(realTarget).toLowerCase();
		const mime = MIME_MAP[ext];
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
