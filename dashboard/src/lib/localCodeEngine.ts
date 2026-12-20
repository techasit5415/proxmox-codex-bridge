import fs from 'fs';
import path from 'path';
import { exec } from 'child_process';
import util from 'util';
import type { TestEvidence } from './types';

const execAsync = util.promisify(exec);

const BINARY_OR_IGNORED_EXT = /\.(png|jpe?g|gif|webp|ico|svg|pdf|docx?|xlsx?|zip|tar|gz|woff2?|ttf|eot|mp4|mp3|lock|map|min\.js|min\.css)$/i;
const IGNORED_DIRS = new Set(['node_modules', '.git', '.svelte-kit', 'dist', 'build', '.next', '__pycache__', '.venv', 'venv', 'target', '.worktrees']);

export interface ApplyEditsResult {
	modifiedFiles: string[];
	patchErrors: string[];
}

/**
 * Safely resolves a relative file path inside runDir, blocking path traversal.
 */
function resolveSafeFile(runDir: string, rawPath: string): { absPath: string; relPath: string } | null {
	const cleaned = rawPath.trim().replace(/^["'`]+|["'`]+$/g, '').replace(/^\/+/, '');
	if (!cleaned) return null;
	const root = path.resolve(runDir);
	const absPath = path.resolve(root, cleaned);
	const relPath = path.relative(root, absPath);
	if (!relPath || relPath.startsWith('..') || path.isAbsolute(relPath)) {
		return null;
	}
	return { absPath, relPath: relPath.replace(/\\/g, '/') };
}

/**
 * Searches workspace source files for a literal or regex pattern.
 * Powers [TOOL:GREP_SEARCH] for Local AI coding agents.
 */
export async function grepWorkspaceCode(
	runDir: string,
	rawQuery: string,
	maxMatches = 35
): Promise<string> {
	const query = rawQuery.trim();
	if (!query) return '(Empty search query)';

	let fileList: string[] = [];
	try {
		const { stdout } = await execAsync('git ls-files', { cwd: runDir });
		fileList = stdout.split(/\r?\n/).map(f => f.trim()).filter(Boolean);
	} catch {
		fileList = walkFiles(runDir, runDir, 250);
	}

	let regex: RegExp;
	try {
		regex = new RegExp(query, 'i');
	} catch {
		const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
		regex = new RegExp(escaped, 'i');
	}

	const matches: string[] = [];
	for (const rel of fileList) {
		if (matches.length >= maxMatches) break;
		if (BINARY_OR_IGNORED_EXT.test(rel)) continue;
		const parts = rel.split(/[\\/]/);
		if (parts.some(p => IGNORED_DIRS.has(p))) continue;

		const full = path.join(runDir, rel);
		try {
			const stat = fs.statSync(full);
			if (!stat.isFile() || stat.size > 512 * 1024) continue;
			const content = fs.readFileSync(full, 'utf8');
			const lines = content.split(/\r?\n/);
			for (let i = 0; i < lines.length; i++) {
				if (regex.test(lines[i])) {
					matches.push(`${rel}:${i + 1}: ${lines[i].trim().slice(0, 180)}`);
					if (matches.length >= maxMatches) break;
				}
			}
		} catch {}
	}

	if (matches.length === 0) {
		return `No matches found for "${query}".`;
	}
	return `Found ${matches.length} match(es) for "${query}":\n${matches.join('\n')}`;
}

function walkFiles(rootDir: string, currentDir: string, limit: number, acc: string[] = []): string[] {
	if (acc.length >= limit) return acc;
	try {
		const entries = fs.readdirSync(currentDir, { withFileTypes: true });
		for (const entry of entries) {
			if (acc.length >= limit) break;
			if (IGNORED_DIRS.has(entry.name)) continue;
			const full = path.join(currentDir, entry.name);
			if (entry.isDirectory()) {
				walkFiles(rootDir, full, limit, acc);
			} else if (entry.isFile()) {
				acc.push(path.relative(rootDir, full).replace(/\\/g, '/'));
			}
		}
	} catch {}
	return acc;
}

/**
 * Picks files from fileList that are explicitly referenced or strongly related to the user's prompt.
 */
export function selectPromptRelevantFiles(fileList: string[], prompt: string, maxPick = 6): string[] {
	const lowerPrompt = prompt.toLowerCase();
	const tokens = lowerPrompt
		.replace(/[^a-z0-9_.\-/]+/g, ' ')
		.split(/\s+/)
		.filter(t => t.length >= 3);

	const scored: Array<{ file: string; score: number }> = [];
	for (const file of fileList) {
		if (BINARY_OR_IGNORED_EXT.test(file)) continue;
		const lowerFile = file.toLowerCase();
		const base = path.basename(lowerFile);
		const stem = base.replace(/\.[^.]+$/, '');
		let score = 0;

		if (lowerPrompt.includes(lowerFile)) score += 20;
		else if (lowerPrompt.includes(base)) score += 14;
		else if (stem.length >= 4 && lowerPrompt.includes(stem)) score += 6;

		for (const tok of tokens) {
			if (tok.length >= 4 && lowerFile.includes(tok)) {
				score += 2;
			}
		}

		if (score > 0) {
			scored.push({ file, score });
		}
	}

	scored.sort((a, b) => b.score - a.score);
	return scored.slice(0, maxPick).map(s => s.file);
}

/**
 * Applies both surgical `patch:` (<<<SEARCH ... === ... >>>REPLACE) and full `file:` blocks
 * from Local AI output safely into runDir.
 */
export function applyLocalCodeEdits(runDir: string, replyText: string): ApplyEditsResult {
	const modifiedSet = new Set<string>();
	const patchErrors: string[] = [];

	// 1. Apply surgical patch:path/to/file blocks first
	const patchBlockRegex = /patch:([^\n\r]+)[\r\n]+(?:```[a-zA-Z0-9_\-]*[\r\n]+)?([\s\S]*?>>>REPLACE)(?:[\r\n]+```)?/g;
	let pMatch: RegExpExecArray | null;
	while ((pMatch = patchBlockRegex.exec(replyText)) !== null) {
		const target = resolveSafeFile(runDir, pMatch[1]);
		if (!target) {
			patchErrors.push(`Invalid or unsafe patch path: ${pMatch[1].trim()}`);
			continue;
		}
		if (!fs.existsSync(target.absPath)) {
			patchErrors.push(`Cannot patch non-existent file "${target.relPath}". Use file:${target.relPath} to create a new file.`);
			continue;
		}

		let content = fs.readFileSync(target.absPath, 'utf8');
		const blockBody = pMatch[2];
		const hunkRegex = /<<<SEARCH[\r\n]+([\s\S]*?)[\r\n]+===[\r\n]+([\s\S]*?)[\r\n]+>>>REPLACE/g;
		let hMatch: RegExpExecArray | null;
		let appliedAny = false;

		while ((hMatch = hunkRegex.exec(blockBody)) !== null) {
			const searchStr = hMatch[1];
			const replaceStr = hMatch[2];

			if (content.includes(searchStr)) {
				content = content.replace(searchStr, replaceStr);
				appliedAny = true;
			} else {
				// 2. CRLF-normalized fallback
				const normalizedContent = content.replace(/\r\n/g, '\n');
				const normalizedSearch = searchStr.replace(/\r\n/g, '\n');
				const normalizedReplace = replaceStr.replace(/\r\n/g, '\n');
				if (normalizedContent.includes(normalizedSearch)) {
					content = normalizedContent.replace(normalizedSearch, normalizedReplace);
					appliedAny = true;
				} else {
					// 3. Indentation-tolerant contiguous line matcher (for minor tab/space drift from local LLMs)
					const contentLines = normalizedContent.split('\n');
					const searchLines = normalizedSearch.split('\n');
					while (searchLines.length > 0 && searchLines[searchLines.length - 1].trim() === '') searchLines.pop();
					let matchIdx = -1;
					if (searchLines.length > 0) {
						for (let i = 0; i <= contentLines.length - searchLines.length; i++) {
							let allMatch = true;
							for (let j = 0; j < searchLines.length; j++) {
								if (contentLines[i + j].trim() !== searchLines[j].trim()) {
									allMatch = false;
									break;
								}
							}
							if (allMatch) {
								matchIdx = i;
								break;
							}
						}
					}

					if (matchIdx !== -1) {
						const origIndent = contentLines[matchIdx].match(/^(\s*)/)?.[1] || '';
						const searchIndent = searchLines[0].match(/^(\s*)/)?.[1] || '';
						const replaceLines = normalizedReplace.split('\n').map((line) => {
							if (!line.trim()) return '';
							if (searchIndent && line.startsWith(searchIndent)) {
								return origIndent + line.slice(searchIndent.length);
							}
							return origIndent && !/^\s/.test(line) ? origIndent + line : line;
						});
						contentLines.splice(matchIdx, searchLines.length, ...replaceLines);
						content = contentLines.join('\n');
						appliedAny = true;
					} else {
						patchErrors.push(
							`Patch SEARCH block not found in "${target.relPath}". First line of SEARCH was: "${searchStr.split(/\r?\n/)[0]?.slice(0, 80) || ''}". Read the file again with [TOOL:READ_FILE] ${target.relPath} and match exact lines.`
						);
					}
				}
			}
		}

		if (appliedAny) {
			fs.writeFileSync(target.absPath, content, 'utf8');
			modifiedSet.add(target.relPath);
		}
	}

	// 2. Apply full file:path/to/file blocks (skipping any block that was actually a patch block)
	const fileBlockRegex = /(?:file:([^\n\r]+)[\r\n]+)?```[a-zA-Z0-9_\-]*[\r\n]+([\s\S]*?)```/g;
	let fMatch: RegExpExecArray | null;
	while ((fMatch = fileBlockRegex.exec(replyText)) !== null) {
		const fileContent = fMatch[2];
		// Skip if this fenced block is a patch hunk
		if (fileContent.includes('<<<SEARCH') && fileContent.includes('>>>REPLACE')) {
			continue;
		}

		let filePath = fMatch[1]?.trim();
		if (!filePath) {
			const firstLine = fileContent.trim().split('\n')[0] || '';
			if (firstLine.startsWith('//') || firstLine.startsWith('#')) {
				const candidate = firstLine.replace(/^(\/\/|#)\s*/, '').trim();
				if (candidate.includes('.') && !candidate.includes(' ') && candidate.length < 120) {
					filePath = candidate;
				}
			}
		}

		if (filePath) {
			const target = resolveSafeFile(runDir, filePath);
			if (target) {
				fs.mkdirSync(path.dirname(target.absPath), { recursive: true });
				fs.writeFileSync(target.absPath, fileContent, 'utf8');
				modifiedSet.add(target.relPath);
			}
		}
	}

	return {
		modifiedFiles: Array.from(modifiedSet),
		patchErrors
	};
}

/**
 * Builds an upgraded coding system prompt tailored for Local LLMs (DeepSeek R1 14b, Qwen2.5-Coder, etc.)
 */
export function buildLocalCoderSystemPrompt(toolInstructions: string): string {
	return `You are a Senior Software Engineer running on the Proxmox Multi-Agent Bridge.
Your goal is to produce accurate, minimal, production-ready code changes that pass all tests and syntax checks.

=== CODING WORKFLOW ===
1. Before editing an existing file you haven't seen in full, inspect it with [TOOL:READ_FILE] or locate symbols with [TOOL:GREP_SEARCH].
2. For modifying EXISTING files, prefer surgical patches so you never truncate or lose existing code:

patch:path/to/file.ext
<<<SEARCH
exact existing lines to replace
===
new replacement lines
>>>REPLACE

3. For creating NEW files (or rewriting small files completely), use:

file:path/to/newfile.ext
\`\`\`language
<complete file content here - NEVER use placeholders like // ... rest of code>
\`\`\`

4. After writing code, run [TOOL:RUN_TEST] to verify syntax/typecheck/tests and [TOOL:GIT_DIFF] to inspect your own changes before giving your final answer.
5. Do NOT output raw unified diff markers. Never invent imports, APIs, or file paths that do not exist. Keep edits minimal and idiomatic.
${toolInstructions}`;
}

/**
 * Formats a concise, actionable repair prompt when Patch application or Test Gate fails.
 */
export function buildSelfRepairPrompt(
	round: number,
	maxRounds: number,
	patchErrors: string[],
	testEvidence: TestEvidence | null,
	modifiedFiles: string[]
): string {
	const sections: string[] = [
		`=== SELF-REPAIR ROUND ${round}/${maxRounds} ===`,
		`Your previous code edits (${modifiedFiles.length > 0 ? modifiedFiles.join(', ') : 'none applied'}) failed automated verification.`
	];

	if (patchErrors.length > 0) {
		sections.push(`--- PATCH APPLICATION ERRORS ---\n${patchErrors.join('\n')}`);
	}

	if (testEvidence && testEvidence.ran && !testEvidence.passed) {
		sections.push(
			`--- AUTOMATED TEST GATE FAILURE (${testEvidence.testCmd}) ---\n` +
			`${(testEvidence.error || testEvidence.output || 'Unknown test failure').slice(0, 3500)}`
		);
	}

	sections.push(
		`Fix ONLY the reported errors using \`patch:path/to/file\` (<<<SEARCH ... === ... >>>REPLACE) or \`file:path/to/file\`. ` +
		`If you need to inspect a file first, use [TOOL:READ_FILE] or [TOOL:GREP_SEARCH].`
	);

	return sections.join('\n\n');
}
