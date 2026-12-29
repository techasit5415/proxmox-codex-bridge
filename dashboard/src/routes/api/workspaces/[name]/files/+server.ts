import type { RequestHandler } from './$types';
import fs from 'fs';
import path from 'path';
import { resolveSafeWorkspace } from '$lib/taskRunner';

const SKIP_DIRS = new Set([
	'.git',
	'.worktrees',
	'node_modules',
	'.svelte-kit',
	'dist',
	'build',
	'__pycache__',
	'.next',
	'target'
]);

const IMAGE_EXT = /\.(png|jpe?g|webp|gif|svg)$/i;
const HTML_EXT = /\.(html?|htm)$/i;
const MARKDOWN_EXT = /\.(md|markdown|mdx)$/i;

export const GET: RequestHandler = async ({ params }) => {
	try {
		const wsRoot = resolveSafeWorkspace(params.name);
		if (!fs.existsSync(wsRoot)) {
			return new Response(JSON.stringify({ error: 'Workspace not found' }), {
				status: 404,
				headers: { 'Content-Type': 'application/json' }
			});
		}

		const files: Array<{
			path: string;
			name: string;
			size: number;
			mtime: number;
			isHtml: boolean;
			isMarkdown: boolean;
			isImage: boolean;
		}> = [];

		const walk = (dir: string, depth = 0) => {
			if (depth > 5 || files.length >= 300) return;
			try {
				const entries = fs.readdirSync(dir, { withFileTypes: true });
				for (const entry of entries) {
					if (files.length >= 300) break;
					const full = path.join(dir, entry.name);
					if (entry.isDirectory()) {
						if (!SKIP_DIRS.has(entry.name)) walk(full, depth + 1);
					} else if (entry.isFile()) {
						const stat = fs.statSync(full);
						const rel = path.relative(wsRoot, full).replace(/\\/g, '/');
						files.push({
							path: rel,
							name: entry.name,
							size: stat.size,
							mtime: stat.mtimeMs,
							isHtml: HTML_EXT.test(entry.name),
							isMarkdown: MARKDOWN_EXT.test(entry.name),
							isImage: IMAGE_EXT.test(entry.name)
						});
					}
				}
			} catch {}
		};

		walk(wsRoot);
		files.sort((a, b) => {
			if (a.isHtml !== b.isHtml) return a.isHtml ? -1 : 1;
			return b.mtime - a.mtime;
		});

		return new Response(JSON.stringify({ workspace: params.name, files }), {
			status: 200,
			headers: { 'Content-Type': 'application/json' }
		});
	} catch (err: any) {
		return new Response(JSON.stringify({ error: err?.message || 'Failed to list files' }), {
			status: 500,
			headers: { 'Content-Type': 'application/json' }
		});
	}
};
