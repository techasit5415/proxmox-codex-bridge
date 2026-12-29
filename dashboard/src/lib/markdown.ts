/**
 * Lightweight, zero-dependency, XSS-safe Markdown -> HTML renderer
 * tailored for AI responses (Thai/English prose, fenced code blocks with HTML preview hook,
 * GFM tables with alignment, task lists, nested lists, GitHub alerts, h1-h6, links, images).
 */

function escapeHtml(raw: string): string {
	return raw
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;');
}

function renderInline(text: string): string {
	// Preserve inline code spans first so markdown inside backticks isn't transformed
	const codeSpans: string[] = [];
	let out = text.replace(/`([^`\n]+)`/g, (_, code) => {
		const idx = codeSpans.length;
		codeSpans.push(
			`<code class="px-1.5 py-0.5 rounded-md bg-slate-100 border border-slate-200/80 text-[0.88em] font-mono text-indigo-700">${escapeHtml(code)}</code>`
		);
		return `\u0000CODE${idx}\u0000`;
	});

	out = escapeHtml(out);

	// Safe Markdown images ![alt](url) — allow https/http or local workspace /api/workspaces/... URLs
	out = out.replace(
		/!\[([^\]]*)\]\(((?:https?:\/\/|\/api\/workspaces\/)[^\s)]+)\)/g,
		(_, alt, url) => {
			return `<figure class="my-3"><img src="${url}" alt="${alt}" loading="lazy" data-lightbox-img="1" class="max-w-full max-h-[480px] rounded-xl border border-slate-200 shadow-xs bg-slate-50 object-contain cursor-zoom-in hover:opacity-95 transition-opacity" />${alt ? `<figcaption class="text-xs text-slate-400 mt-1">${alt}</figcaption>` : ''}</figure>`;
		}
	);

	// Safe Markdown links [label](https://...)
	out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+|mailto:[^\s)]+)\)/g, (_, label, url) => {
		return `<a href="${url}" target="_blank" rel="noopener noreferrer" class="text-indigo-600 hover:text-indigo-800 underline underline-offset-2 font-medium">${label}</a>`;
	});

	// Bold (**text** or __text__)
	out = out.replace(/\*\*([^*]+)\*\*/g, '<strong class="font-semibold text-slate-900">$1</strong>');
	out = out.replace(/__([^_]+)__/g, '<strong class="font-semibold text-slate-900">$1</strong>');

	// Italic (*text*)
	out = out.replace(/(?<!\*)\*([^*\n]+)\*(?!\*)/g, '<em class="italic text-slate-800">$1</em>');

	// Strikethrough (~~text~~)
	out = out.replace(/~~([^~]+)~~/g, '<del class="line-through text-slate-400">$1</del>');

	// Restore inline code spans
	out = out.replace(/\u0000CODE(\d+)\u0000/g, (_, idx) => codeSpans[Number(idx)] || '');

	return out;
}

const ALERT_STYLES: Record<string, { label: string; cls: string; titleCls: string }> = {
	NOTE: {
		label: 'Note',
		cls: 'border-sky-200 bg-sky-50/50 text-slate-700',
		titleCls: 'text-sky-700'
	},
	TIP: {
		label: 'Tip',
		cls: 'border-emerald-200 bg-emerald-50/50 text-slate-700',
		titleCls: 'text-emerald-700'
	},
	IMPORTANT: {
		label: 'Important',
		cls: 'border-indigo-200 bg-indigo-50/50 text-slate-700',
		titleCls: 'text-indigo-700'
	},
	WARNING: {
		label: 'Warning',
		cls: 'border-amber-200 bg-amber-50/50 text-slate-700',
		titleCls: 'text-amber-800'
	},
	CAUTION: {
		label: 'Caution',
		cls: 'border-rose-200 bg-rose-50/50 text-slate-700',
		titleCls: 'text-rose-700'
	}
};

function isPreviewableLang(lang: string): boolean {
	return /^(html?|htm|svg)$/i.test(lang.trim());
}

function renderListItemContent(raw: string): string {
	const taskMatch = raw.match(/^\[( |x|X)\]\s+(.*)$/);
	if (taskMatch) {
		const checked = taskMatch[1].toLowerCase() === 'x';
		return (
			`<label class="inline-flex items-start gap-2 cursor-default">` +
			`<input type="checkbox" disabled ${checked ? 'checked' : ''} class="mt-1 size-3.5 rounded border-slate-300 accent-indigo-600 shrink-0" />` +
			`<span class="${checked ? 'line-through text-slate-400' : 'text-slate-800'}">${renderInline(taskMatch[2])}</span>` +
			`</label>`
		);
	}
	return renderInline(raw);
}

function parseListBlock(lines: string[], startIndex: number): { html: string; nextIndex: number } {
	interface ListItem {
		indent: number;
		ordered: boolean;
		content: string;
		isTask: boolean;
		children: ListItem[];
	}

	const rawItems: Array<{ indent: number; ordered: boolean; content: string; isTask: boolean }> = [];
	let i = startIndex;
	while (i < lines.length) {
		const match = lines[i].match(/^(\s*)(?:([-*•])|(\d+)\.)\s+(.*)$/);
		if (!match) break;
		const indent = match[1].replace(/\t/g, '  ').length;
		const ordered = Boolean(match[3]);
		const content = match[4];
		const isTask = /^\[( |x|X)\]\s+/.test(content);
		rawItems.push({ indent, ordered, content, isTask });
		i++;
	}

	const rootItems: ListItem[] = [];
	const stack: ListItem[] = [];
	for (const raw of rawItems) {
		const node: ListItem = { ...raw, children: [] };
		while (stack.length > 0 && raw.indent <= stack[stack.length - 1].indent) {
			stack.pop();
		}
		if (stack.length === 0) {
			rootItems.push(node);
		} else {
			stack[stack.length - 1].children.push(node);
		}
		stack.push(node);
	}

	const renderItems = (items: ListItem[], depth: number): string => {
		if (!items.length) return '';
		const ordered = items[0].ordered;
		const allTasks = !ordered && items.every((it) => it.isTask);
		const tag = ordered ? 'ol' : 'ul';
		const listCls = allTasks
			? `${depth === 0 ? 'my-2.5' : 'mt-1'} pl-1 list-none space-y-1.5 text-slate-800`
			: ordered
				? `${depth === 0 ? 'my-2.5' : 'mt-1'} pl-5 list-decimal space-y-1.5 text-slate-800`
				: `${depth === 0 ? 'my-2.5' : 'mt-1'} pl-5 list-disc space-y-1.5 text-slate-800`;
		const body = items
			.map((it) => {
				const childHtml = it.children.length ? renderItems(it.children, depth + 1) : '';
				return `<li class="leading-relaxed">${renderListItemContent(it.content)}${childHtml}</li>`;
			})
			.join('');
		return `<${tag} class="${listCls}">${body}</${tag}>`;
	};

	return { html: renderItems(rootItems, 0), nextIndex: i };
}

export function renderMarkdownToHtml(markdown: string): string {
	if (!markdown) return '';

	const lines = markdown.replace(/\r\n/g, '\n').split('\n');
	const html: string[] = [];

	let i = 0;
	while (i < lines.length) {
		const line = lines[i];

		// 1. Fenced code block ```lang
		const fenceMatch = line.match(/^```([a-zA-Z0-9_+\-.#]*)\s*$/);
		if (fenceMatch) {
			const lang = fenceMatch[1] || 'code';
			const codeLines: string[] = [];
			i++;
			while (i < lines.length && !/^```\s*$/.test(lines[i])) {
				codeLines.push(lines[i]);
				i++;
			}
			i++; // skip closing fence
			const previewBtn = isPreviewableLang(lang)
				? `<button type="button" data-preview-html="1" data-preview-lang="${escapeHtml(lang.toLowerCase())}" class="px-2 py-0.5 rounded-md bg-white hover:bg-indigo-50 border border-slate-200 hover:border-indigo-200 text-[11px] font-sans font-medium text-indigo-700 cursor-pointer transition-colors">Preview</button>`
				: '';
			html.push(
				`<div class="my-3 rounded-xl border border-slate-200 bg-slate-50 overflow-hidden" data-code-block="1">` +
					`<div class="px-3 py-1.5 border-b border-slate-200/80 bg-slate-100/70 flex items-center justify-between gap-2">` +
					`<span class="text-[11px] font-mono font-medium text-slate-500">${escapeHtml(lang)}</span>` +
					`<div class="flex items-center gap-1.5">${previewBtn}` +
					`<button type="button" data-copy-code="1" class="px-2 py-0.5 rounded-md bg-white hover:bg-slate-200/70 border border-slate-200 text-[11px] font-sans font-medium text-slate-600 hover:text-slate-900 cursor-pointer transition-colors">Copy</button>` +
					`</div></div>` +
					`<pre class="p-3.5 overflow-x-auto text-[13px] font-mono text-slate-800 leading-relaxed"><code>${escapeHtml(codeLines.join('\n'))}</code></pre>` +
					`</div>`
			);
			continue;
		}

		// 2. Empty line
		if (!line.trim()) {
			i++;
			continue;
		}

		// 3. Horizontal rule
		if (/^\s*(?:---|\*\*\*|___)\s*$/.test(line)) {
			html.push('<hr class="my-4 border-slate-200" />');
			i++;
			continue;
		}

		// 4. Headings (# .. ######)
		const hMatch = line.match(/^(#{1,6})\s+(.+)$/);
		if (hMatch) {
			const level = hMatch[1].length;
			const cls =
				level === 1
					? 'text-xl font-bold text-slate-900 mt-5 mb-2.5 tracking-tight border-b border-slate-200/80 pb-1.5'
					: level === 2
						? 'text-lg font-semibold text-slate-900 mt-4 mb-2 tracking-tight'
						: level === 3
							? 'text-base font-semibold text-slate-800 mt-3.5 mb-1.5'
							: level === 4
								? 'text-sm font-semibold text-slate-800 mt-3 mb-1'
								: level === 5
									? 'text-xs font-semibold text-slate-700 mt-2.5 mb-1'
									: 'text-xs font-medium text-slate-500 mt-2 mb-1';
			html.push(`<h${level} class="${cls}">${renderInline(hMatch[2].trim())}</h${level}>`);
			i++;
			continue;
		}

		// 5. GFM Table (with alignment support)
		if (line.includes('|') && i + 1 < lines.length && /^\s*\|?[\s:-]+\|[\s|:-]*$/.test(lines[i + 1])) {
			const parseCells = (row: string) =>
				row
					.trim()
					.replace(/^\|/, '')
					.replace(/\|$/, '')
					.split('|')
					.map((c) => c.trim());

			const headers = parseCells(line);
			const alignCells = parseCells(lines[i + 1]);
			const aligns = alignCells.map((cell) => {
				if (/^:-+:$/.test(cell)) return 'text-center';
				if (/^-+:$/.test(cell)) return 'text-right';
				return 'text-left';
			});
			i += 2; // skip header + separator
			const bodyRows: string[][] = [];
			while (i < lines.length && lines[i].includes('|') && lines[i].trim() !== '') {
				bodyRows.push(parseCells(lines[i]));
				i++;
			}

			const thead = `<thead><tr class="bg-slate-50 border-b border-slate-200">${headers
				.map(
					(h, idx) =>
						`<th class="px-3 py-2 ${aligns[idx] || 'text-left'} text-xs font-semibold text-slate-700">${renderInline(h)}</th>`
				)
				.join('')}</tr></thead>`;
			const tbody = `<tbody>${bodyRows
				.map(
					(r) =>
						`<tr class="border-b border-slate-100 last:border-b-0">${r
							.map(
								(c, idx) =>
									`<td class="px-3 py-2 ${aligns[idx] || 'text-left'} text-[13.5px] text-slate-700 align-top">${renderInline(c)}</td>`
							)
							.join('')}</tr>`
				)
				.join('')}</tbody>`;
			html.push(
				`<div class="my-3 overflow-x-auto rounded-xl border border-slate-200"><table class="w-full border-collapse">${thead}${tbody}</table></div>`
			);
			continue;
		}

		// 6. Blockquote / GitHub Alerts (> [!NOTE], > [!TIP], > [!IMPORTANT], > [!WARNING], > [!CAUTION])
		if (/^\s*>\s?/.test(line)) {
			const quoteLines: string[] = [];
			while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
				quoteLines.push(lines[i].replace(/^\s*>\s?/, ''));
				i++;
			}
			const alertMatch = quoteLines[0]?.match(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*(.*)$/i);
			if (alertMatch) {
				const key = alertMatch[1].toUpperCase();
				const style = ALERT_STYLES[key];
				const rest = [alertMatch[2], ...quoteLines.slice(1)].filter((l) => l.trim() !== '');
				html.push(
					`<div class="my-3 rounded-xl border ${style.cls} px-3.5 py-2.5 text-[13.5px] leading-relaxed">` +
						`<div class="text-xs font-semibold mb-1 ${style.titleCls}">${style.label}</div>` +
						(rest.length ? `<div>${rest.map((q) => renderInline(q)).join('<br />')}</div>` : '') +
						`</div>`
				);
			} else {
				html.push(
					`<blockquote class="my-3 pl-3.5 py-1 border-l-3 border-indigo-300 bg-indigo-50/40 rounded-r-lg text-slate-700">${quoteLines
						.map((q) => renderInline(q))
						.join('<br />')}</blockquote>`
				);
			}
			continue;
		}

		// 7. Nested Unordered / Ordered / Task Lists
		if (/^\s*(?:[-*•]|\d+\.)\s+/.test(line)) {
			const list = parseListBlock(lines, i);
			html.push(list.html);
			i = list.nextIndex;
			continue;
		}

		// 8. Paragraph (collect contiguous non-special lines)
		const paraLines: string[] = [];
		while (
			i < lines.length &&
			lines[i].trim() !== '' &&
			!/^```/.test(lines[i]) &&
			!/^#{1,6}\s+/.test(lines[i]) &&
			!/^\s*(?:[-*•]|\d+\.)\s+/.test(lines[i]) &&
			!/^\s*>\s?/.test(lines[i]) &&
			!/^\s*(?:---|\*\*\*|___)\s*$/.test(lines[i])
		) {
			paraLines.push(lines[i]);
			i++;
		}
		html.push(`<p class="my-2 text-slate-800 leading-7">${paraLines.map((p) => renderInline(p)).join('<br />')}</p>`);
	}

	return html.join('\n');
}
