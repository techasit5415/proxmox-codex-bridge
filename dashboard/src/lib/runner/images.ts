import fs from 'fs';
import path from 'path';

const IMAGE_EXT = /\.(png|jpe?g|webp|gif|svg)$/i;
const SKIP_DIRS = new Set(['.git', '.worktrees', 'node_modules', 'attachments', '.svelte-kit', 'dist', 'build', '__pycache__']);
const CODEX_SKIP_DIRS = new Set(['.git', 'node_modules', 'skills', 'sessions', 'log', 'logs', 'cache']);

/**
 * Extracts base64 images or local image paths referenced inside Codex JSONL events
 * and persists them under `<runDir>/generated_images/`.
 */
export function extractImagesFromCodexEvent(event: any, runDir: string, savedFiles: string[]): void {
	if (!event || typeof event !== 'object') return;
	const outDir = path.join(runDir, 'generated_images');

	const saveBase64 = (b64Raw: string, extHint = 'png') => {
		const cleanB64 = b64Raw.includes(',') ? b64Raw.split(',').pop() || '' : b64Raw;
		if (cleanB64.length < 120) return;
		try {
			const buf = Buffer.from(cleanB64, 'base64');
			if (buf.length < 100) return;
			let ext = extHint;
			if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) ext = 'png';
			else if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) ext = 'jpg';
			else if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') ext = 'webp';
			else if (buf.subarray(0, 3).toString('ascii') === 'GIF') ext = 'gif';
			else return;

			fs.mkdirSync(outDir, { recursive: true });
			const fname = `codex_img_${Date.now()}_${savedFiles.length + 1}.${ext}`;
			fs.writeFileSync(path.join(outDir, fname), buf);
			savedFiles.push(`generated_images/${fname}`);
		} catch {}
	};

	const copyLocalImg = (srcPath: string) => {
		try {
			if (!srcPath || !IMAGE_EXT.test(srcPath)) return;
			if (!fs.existsSync(srcPath) || !fs.statSync(srcPath).isFile()) return;
			fs.mkdirSync(outDir, { recursive: true });
			const base = path.basename(srcPath);
			const dest = path.join(outDir, base);
			if (path.resolve(srcPath) !== path.resolve(dest)) {
				fs.copyFileSync(srcPath, dest);
			}
			savedFiles.push(`generated_images/${base}`);
		} catch {}
	};

	const walkObj = (node: any, parentHint = '', depth = 0) => {
		if (!node || depth > 6) return;
		if (typeof node === 'string') {
			const dataUri = node.match(/^data:image\/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=\s]+)$/i);
			if (dataUri) {
				saveBase64(dataUri[2].replace(/\s+/g, ''), dataUri[1].toLowerCase() === 'jpeg' ? 'jpg' : dataUri[1].toLowerCase());
				return;
			}
			if (
				/image|b64|result|revised|png|jpeg|webp/i.test(parentHint) &&
				node.length > 500 &&
				/^[A-Za-z0-9+/=\r\n]+$/.test(node.slice(0, 200))
			) {
				saveBase64(node.replace(/\s+/g, ''));
				return;
			}
			const absMatches = node.match(/(?:\/[a-zA-Z0-9._\-\/]+?\.(?:png|jpe?g|webp|gif|svg))/gi);
			if (absMatches) {
				for (const m of absMatches.slice(0, 6)) copyLocalImg(m);
			}
			const relMatches = node.match(/(?:^|[\s"'`=])([a-zA-Z0-9._\-\/]+?\.(?:png|jpe?g|webp|gif|svg))/gi);
			if (relMatches) {
				for (const raw of relMatches.slice(0, 6)) {
					const rel = raw.replace(/^[\s"'`=]+/, '');
					if (!rel.startsWith('/')) {
						const candidate = path.resolve(runDir, rel);
						if (candidate.startsWith(path.resolve(runDir))) copyLocalImg(candidate);
					}
				}
			}
			return;
		}
		if (Array.isArray(node)) {
			for (const el of node) walkObj(el, parentHint, depth + 1);
			return;
		}
		if (typeof node === 'object') {
			const nodeType = typeof node.type === 'string' ? node.type : '';
			const nextHint = nodeType ? `${parentHint}:${nodeType}` : parentHint;
			for (const [k, v] of Object.entries(node)) {
				walkObj(v, `${nextHint}.${k}`, depth + 1);
			}
		}
	};

	walkObj(event);
}

/**
 * Harvests newly generated images from both `$CODEX_HOME/generated_images` (built-in Codex image_gen)
 * and the workspace directory, returning safe `/api/workspaces/[name]/file?path=...` serving URLs.
 */
export function collectWorkspaceImages(
	runDir: string,
	workspaceName: string,
	sinceMs: number,
	extraCodexHomes?: string[]
): string[] {
	const found: Array<{ rel: string; mtime: number }> = [];
	const seenRel = new Set<string>();
	const cutoffMs = sinceMs - 2000;

	const addFound = (rel: string, mtime: number) => {
		const norm = rel.replace(/\\/g, '/');
		if (seenRel.has(norm)) return;
		seenRel.add(norm);
		found.push({ rel: norm, mtime });
	};

	const rawCodexHomes = extraCodexHomes ?? [
		process.env.CODEX_HOME || '',
		process.env.HOME ? path.join(process.env.HOME, '.codex') : '',
		process.platform !== 'win32' ? '/root/.codex' : ''
	];
	const codexHomes = Array.from(
		new Set(rawCodexHomes.map((p) => p.trim()).filter(Boolean).map((p) => path.resolve(p)))
	);

	const outDir = path.join(runDir, 'generated_images');
	const copiedSrcPaths = new Set<string>();

	const harvestFromCodexDir = (dir: string, depth = 0, maxDepth = 3) => {
		if (depth > maxDepth || found.length >= 12) return;
		try {
			const entries = fs.readdirSync(dir, { withFileTypes: true });
			for (const entry of entries) {
				if (found.length >= 12) break;
				const full = path.join(dir, entry.name);
				if (entry.isDirectory()) {
					if (!CODEX_SKIP_DIRS.has(entry.name)) {
						harvestFromCodexDir(full, depth + 1, maxDepth);
					}
				} else if (entry.isFile() && IMAGE_EXT.test(entry.name)) {
					const resolvedFull = path.resolve(full);
					if (copiedSrcPaths.has(resolvedFull)) continue;
					const stat = fs.statSync(full);
					if (stat.mtimeMs >= cutoffMs && stat.size > 0 && stat.size <= 20 * 1024 * 1024) {
						copiedSrcPaths.add(resolvedFull);
						fs.mkdirSync(outDir, { recursive: true });
						const safeBase = entry.name.replace(/[^a-zA-Z0-9._-]/g, '_');
						let destName = safeBase;
						let destFull = path.join(outDir, destName);
						if (fs.existsSync(destFull)) {
							const existingStat = fs.statSync(destFull);
							if (existingStat.size !== stat.size) {
								const ext = path.extname(safeBase);
								const stem = path.basename(safeBase, ext);
								destName = `${stem}_${Math.floor(stat.mtimeMs)}${ext}`;
								destFull = path.join(outDir, destName);
							}
						}
						if (path.resolve(full) !== path.resolve(destFull)) {
							fs.copyFileSync(full, destFull);
						}
						addFound(`generated_images/${destName}`, stat.mtimeMs);
					}
				}
			}
		} catch {}
	};

	for (const codexHome of codexHomes) {
		if (!fs.existsSync(codexHome)) continue;
		const genDir = path.join(codexHome, 'generated_images');
		if (fs.existsSync(genDir)) {
			harvestFromCodexDir(genDir, 0, 4);
		}
		harvestFromCodexDir(codexHome, 0, 2);
	}

	const walk = (dir: string, depth = 0) => {
		if (depth > 4 || found.length >= 12) return;
		try {
			const entries = fs.readdirSync(dir, { withFileTypes: true });
			for (const entry of entries) {
				if (found.length >= 12) break;
				if (entry.isDirectory()) {
					if (!SKIP_DIRS.has(entry.name)) walk(path.join(dir, entry.name), depth + 1);
				} else if (entry.isFile() && IMAGE_EXT.test(entry.name)) {
					const full = path.join(dir, entry.name);
					const stat = fs.statSync(full);
					if (stat.mtimeMs >= cutoffMs && stat.size > 0 && stat.size <= 20 * 1024 * 1024) {
						const rel = path.relative(runDir, full).replace(/\\/g, '/');
						addFound(rel, stat.mtimeMs);
					}
				}
			}
		} catch {}
	};

	walk(runDir);
	found.sort((a, b) => b.mtime - a.mtime);
	return found.map(
		(f) => `/api/workspaces/${encodeURIComponent(workspaceName)}/file?path=${encodeURIComponent(f.rel)}`
	);
}
