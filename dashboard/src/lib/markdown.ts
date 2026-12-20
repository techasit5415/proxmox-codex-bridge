/**
 * Lightweight, zero-dependency, XSS-safe Markdown -> HTML renderer
 * tailored for AI responses (Thai/English prose, fenced code blocks, GFM tables, lists, links).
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
			html.push(
				`<div class="my-3 rounded-xl border border-slate-200 bg-slate-50 overflow-hidden" data-code-block="1">` +
					`<div class="px-3 py-1.5 border-b border-slate-200/80 bg-slate-100/70 flex items-center justify-between gap-2">` +
					`<span class="text-[11px] font-mono font-medium text-slate-500">${escapeHtml(lang)}</span>` +
					`<button type="button" data-copy-code="1" class="px-2 py-0.5 rounded-md bg-white hover:bg-slate-200/70 border border-slate-200 text-[11px] font-sans font-medium text-slate-600 hover:text-slate-900 cursor-pointer transition-colors">Copy</button>` +
					`</div>` +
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

		// 4. Headings (# .. ####)
		const hMatch = line.match(/^(#{1,4})\s+(.+)$/);
		if (hMatch) {
			const level = hMatch[1].length;
			const cls =
				level === 1
					? 'text-xl font-bold text-slate-900 mt-5 mb-2.5 tracking-tight'
					: level === 2
						? 'text-lg font-semibold text-slate-900 mt-4 mb-2 tracking-tight'
						: level === 3
							? 'text-base font-semibold text-slate-800 mt-3.5 mb-1.5'
							: 'text-sm font-semibold text-slate-800 mt-3 mb-1';
			html.push(`<h${level} class="${cls}">${renderInline(hMatch[2].trim())}</h${level}>`);
			i++;
			continue;
		}

		// 5. GFM Table
		if (line.includes('|') && i + 1 < lines.length && /^\s*\|?[\s:-]+\|[\s|:-]*$/.test(lines[i + 1])) {
			const parseCells = (row: string) =>
				row
					.trim()
					.replace(/^\|/, '')
					.replace(/\|$/, '')
					.split('|')
					.map((c) => c.trim());

			const headers = parseCells(line);
			i += 2; // skip header + separator
			const bodyRows: string[][] = [];
			while (i < lines.length && lines[i].includes('|') && lines[i].trim() !== '') {
				bodyRows.push(parseCells(lines[i]));
				i++;
			}

			const thead = `<thead><tr class="bg-slate-50 border-b border-slate-200">${headers
				.map((h) => `<th class="px-3 py-2 text-left text-xs font-semibold text-slate-700">${renderInline(h)}</th>`)
				.join('')}</tr></thead>`;
			const tbody = `<tbody>${bodyRows
				.map(
					(r) =>
						`<tr class="border-b border-slate-100 last:border-b-0">${r
							.map((c) => `<td class="px-3 py-2 text-[13.5px] text-slate-700 align-top">${renderInline(c)}</td>`)
							.join('')}</tr>`
				)
				.join('')}</tbody>`;
			html.push(
				`<div class="my-3 overflow-x-auto rounded-xl border border-slate-200"><table class="w-full border-collapse">${thead}${tbody}</table></div>`
			);
			continue;
		}

		// 6. Blockquote
		if (/^\s*>\s?/.test(line)) {
			const quoteLines: string[] = [];
			while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
				quoteLines.push(lines[i].replace(/^\s*>\s?/, ''));
				i++;
			}
			html.push(
				`<blockquote class="my-3 pl-3.5 py-1 border-l-3 border-indigo-300 bg-indigo-50/40 rounded-r-lg text-slate-700">${quoteLines
					.map((q) => renderInline(q))
					.join('<br />')}</blockquote>`
			);
			continue;
		}

		// 7. Unordered list (- or *)
		if (/^\s*[-*•]\s+/.test(line)) {
			const items: string[] = [];
			while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) {
				items.push(lines[i].replace(/^\s*[-*•]\s+/, ''));
				i++;
			}
			html.push(
				`<ul class="my-2.5 pl-5 list-disc space-y-1.5 text-slate-800">${items
					.map((it) => `<li class="leading-relaxed">${renderInline(it)}</li>`)
					.join('')}</ul>`
			);
			continue;
		}

		// 8. Ordered list (1. 2. ...)
		if (/^\s*\d+\.\s+/.test(line)) {
			const items: string[] = [];
			while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
				items.push(lines[i].replace(/^\s*\d+\.\s+/, ''));
				i++;
			}
			html.push(
				`<ol class="my-2.5 pl-5 list-decimal space-y-1.5 text-slate-800">${items
					.map((it) => `<li class="leading-relaxed">${renderInline(it)}</li>`)
					.join('')}</ol>`
			);
			continue;
		}

		// 9. Paragraph (collect contiguous non-special lines)
		const paraLines: string[] = [];
		while (
			i < lines.length &&
			lines[i].trim() !== '' &&
			!/^```/.test(lines[i]) &&
			!/^#{1,4}\s+/.test(lines[i]) &&
			!/^\s*[-*•]\s+/.test(lines[i]) &&
			!/^\s*\d+\.\s+/.test(lines[i]) &&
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
