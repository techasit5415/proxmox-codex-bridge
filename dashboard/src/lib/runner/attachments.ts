import { exec, spawn } from 'child_process';
import util from 'util';
import path from 'path';
import fs from 'fs';
import type { TaskAttachmentMeta } from '../types';
import { getSanitizedEnv } from './workspace';
import { sanitizeForApi } from './web';

const execAsync = util.promisify(exec);

/**
 * Copies uploaded task attachments into <workspace>/attachments/, extracts full text and
 * per-page files for PDF/DOCX/text documents, collects image paths for Codex Vision (-i),
 * and commits attachments/ so isolated Git worktrees inherit them automatically.
 */
export async function processWorkspaceAttachments(
	target: string,
	attachments?: TaskAttachmentMeta[],
	onEvent?: (event: Record<string, any>) => Promise<void>
): Promise<{
	hasAttachments: boolean;
	attachmentContext: string;
	imageRelPaths: string[];
}> {
	if (!attachments || attachments.length === 0) {
		return { hasAttachments: false, attachmentContext: '', imageRelPaths: [] };
	}

	if (onEvent) {
		await onEvent({
			type: 'stage',
			stage: `Preparing ${attachments.length} attached file(s) for Codex & DeepSeek inspection...`
		});
	}

	const attachDir = path.join(target, 'attachments');
	fs.mkdirSync(attachDir, { recursive: true });

	const sections: string[] = [];
	const imageRelPaths: string[] = [];

	const pyExtractorScript = `
import sys, os, re, subprocess, zipfile
import xml.etree.ElementTree as ET

src_path = sys.argv[1]
pages_dir = sys.argv[2]
extracted_txt_path = sys.argv[3]
ext = os.path.splitext(src_path)[1].lower()
fname = os.path.basename(src_path)

if ext == '.pdf':
    os.makedirs(pages_dir, exist_ok=True)
    pages_text = []
    try:
        from pypdf import PdfReader
        reader = PdfReader(src_path)
        total_pages = len(reader.pages)
    except Exception:
        total_pages = 0

    if total_pages == 0:
        try:
            out = subprocess.check_output(['pdfinfo', src_path], text=True, stderr=subprocess.DEVNULL)
            m = re.search(r'Pages:\\s+(\\d+)', out)
            if m:
                total_pages = int(m.group(1))
        except Exception:
            pass

    for p in range(1, total_pages + 1):
        txt = ""
        try:
            txt = subprocess.check_output(
                ['pdftotext', '-layout', '-f', str(p), '-l', str(p), src_path, '-'],
                text=True,
                stderr=subprocess.DEVNULL
            )
        except Exception:
            pass
        if not txt.strip():
            try:
                from pypdf import PdfReader
                reader = PdfReader(src_path)
                txt = reader.pages[p - 1].extract_text() or ""
            except Exception:
                pass
        txt = txt.replace('\\x0c', '').strip()
        pages_text.append((p, txt))
        page_file = os.path.join(pages_dir, f"page_{p:03d}.txt")
        with open(page_file, 'w', encoding='utf-8') as pf:
            pf.write(f"=== [{fname} — หน้า {p} / {total_pages}] ===\\n{txt}\\n")

    full_blocks = []
    index_lines = []
    caption_re = re.compile(r'(บทที่\\s*\\d+|รูปที่\\s*[\\d.]+|ภาพที่\\s*[\\d.]+|ตารางที่\\s*[\\d.]+|Figure\\s*[\\d.]+|Table\\s*[\\d.]+|^\\s*\\d+\\.\\d+(?:\\.\\d+)?\\s+\\S+)', re.IGNORECASE | re.MULTILINE)

    for p, txt in pages_text:
        full_blocks.append(f"=== [หน้า {p} / {total_pages} (Page {p} of {total_pages})] ===\\n{txt}")
        for line in txt.splitlines():
            s = line.strip()
            if not s:
                continue
            if caption_re.search(s) and len(s) <= 180:
                index_lines.append(f"  - [หน้า {p}] {s}")

    full_text = "\\n\\n".join(full_blocks)
    with open(extracted_txt_path, 'w', encoding='utf-8') as ef:
        ef.write(full_text)

    rel_pages_dir = f"attachments/{os.path.basename(pages_dir)}"
    rel_extracted = f"attachments/{os.path.basename(extracted_txt_path)}"
    print(f"FILE: attachments/{fname} (PDF Document, {total_pages} pages, {len(full_text):,} chars)")
    print(f"FULL EXTRACTED TEXT FILE: {rel_extracted}")
    print(f"PER-PAGE TEXT FILES: {rel_pages_dir}/page_001.txt .. page_{total_pages:03d}.txt")

    if index_lines:
        print(f"\\n--- [INDEX OF HEADINGS, FIGURES & TABLES ACROSS ALL {total_pages} PAGES] ---")
        print("\\n".join(index_lines[:150]))

    if len(full_text) <= 11500:
        print(f"\\n--- [COMPLETE EXTRACTED TEXT OF ALL {total_pages} PAGES] ---")
        print(full_text)
    else:
        print(f"\\n--- [PAGE-BY-PAGE OVERVIEW OF ALL {total_pages} PAGES (Read {rel_pages_dir}/page_XXX.txt or {rel_extracted} for full unabridged page text)] ---")
        per_page_budget = max(220, min(600, 10500 // max(1, total_pages)))
        for p, txt in pages_text:
            clean_lines = [ln.strip() for ln in txt.splitlines() if ln.strip()]
            preview = " | ".join(clean_lines)[:per_page_budget]
            print(f"[หน้า {p}/{total_pages}]: {preview}")

elif ext == '.docx':
    paragraphs = []
    try:
        with zipfile.ZipFile(src_path) as zf:
            xml_content = zf.read('word/document.xml')
        tree = ET.fromstring(xml_content)
        for elem in tree.iter():
            if elem.tag.endswith('}p'):
                texts = [t.text for t in elem.iter() if t.tag.endswith('}t') and t.text]
                if texts:
                    paragraphs.append("".join(texts))
    except Exception as e:
        paragraphs.append(f"[DOCX extraction error: {e}]")
    full_text = "\\n".join(paragraphs)
    with open(extracted_txt_path, 'w', encoding='utf-8') as ef:
        ef.write(full_text)
    print(f"FILE: attachments/{fname} (Word DOCX, {len(full_text):,} chars)")
    print(f"FULL EXTRACTED TEXT FILE: attachments/{os.path.basename(extracted_txt_path)}")
    print(full_text[:11500])
`;

	for (const att of attachments) {
		if (!att.stagedPath || !fs.existsSync(att.stagedPath)) continue;
		const destPath = path.join(attachDir, att.safeName);
		fs.copyFileSync(att.stagedPath, destPath);
		const ext = path.extname(att.safeName).toLowerCase();

		if (ext === '.pdf' || ext === '.docx') {
			const pagesDir = path.join(attachDir, `${att.safeName}_pages`);
			const extractedTxtPath = path.join(attachDir, `${att.safeName}.extracted.txt`);
			const extractedSummary = await new Promise<string>((resolve) => {
				const child = spawn('python3', ['-c', pyExtractorScript, destPath, pagesDir, extractedTxtPath], {
					cwd: target,
					env: getSanitizedEnv(),
					shell: false
				});
				let out = '';
				child.stdout?.on('data', (d) => {
					out += d.toString();
				});
				child.stderr?.on('data', (d) => {
					out += d.toString();
				});
				child.on('close', () => resolve(out.trim()));
				child.on('error', (err) => resolve(`[Extractor error for ${att.safeName}: ${err.message}]`));
			});
			sections.push(extractedSummary);
		} else if (['.png', '.jpg', '.jpeg', '.webp', '.gif'].includes(ext)) {
			const relImg = `attachments/${att.safeName}`;
			imageRelPaths.push(relImg);
			let imgInfo = `${att.safeName} (${Math.round(att.size / 1024)} KB)`;
			try {
				const { stdout } = await execAsync(
					`python3 -c "from PIL import Image; im=Image.open('${destPath.replace(/'/g, "\\'")}'); print(f'{im.format} {im.size[0]}x{im.size[1]} {im.mode}')"`,
					{ cwd: target, env: getSanitizedEnv() }
				);
				if (stdout.trim()) imgInfo += ` [${stdout.trim()}]`;
			} catch {}
			sections.push(`IMAGE ATTACHMENT: ${relImg} — ${imgInfo} (Attached directly to Codex Vision via -i)`);
		} else {
			try {
				const rawText = fs.readFileSync(destPath, 'utf8');
				sections.push(
					`FILE ATTACHMENT: attachments/${att.safeName} (${rawText.length.toLocaleString()} chars)\n` +
						`--- CONTENT OF attachments/${att.safeName} ---\n` +
						sanitizeForApi(rawText, 11500)
				);
			} catch {
				sections.push(`BINARY ATTACHMENT: attachments/${att.safeName} (${Math.round(att.size / 1024)} KB)`);
			}
		}
	}

	try {
		await execAsync(
			'git add attachments && git commit -m "chore: stage uploaded attachments for multi-agent review"',
			{ cwd: target, env: getSanitizedEnv() }
		);
	} catch {}

	return {
		hasAttachments: sections.length > 0 || imageRelPaths.length > 0,
		attachmentContext: sections.join('\n\n========================================\n\n'),
		imageRelPaths
	};
}
