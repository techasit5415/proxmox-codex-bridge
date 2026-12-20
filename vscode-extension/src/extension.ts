import * as vscode from 'vscode';

const QWEN_PROVIDER = 'kmitl:qwen2.5-coder:14b';

const IMAGE_TYPES: Readonly<Record<string, string>> = {
	png: 'image/png',
	jpg: 'image/jpeg',
	jpeg: 'image/jpeg',
	webp: 'image/webp',
	gif: 'image/gif'
};

interface ImageAttachment {
	name: string;
	mimeType: string;
	contentBase64: string;
}

interface BridgeConfig {
	baseUrl: string;
	apiKey: string;
	defaultWorkspace: string;
	defaultProvider: string;
}

function getConfig(): BridgeConfig {
	const cfg = vscode.workspace.getConfiguration('proxmoxBridge');
	return {
		baseUrl: (cfg.get<string>('baseUrl') || 'http://192.168.1.254:3001').replace(/\/+$/, ''),
		apiKey: (cfg.get<string>('apiKey') || '').trim(),
		defaultWorkspace: (cfg.get<string>('defaultWorkspace') || 'auto-temp').trim(),
		defaultProvider: (cfg.get<string>('defaultProvider') || 'smart').trim()
	};
}

function formatHostLabel(rawUrl: string): string {
	try {
		const u = new URL(rawUrl);
		return u.host || rawUrl;
	} catch {
		return rawUrl.replace(/^https?:\/\//i, '');
	}
}

async function promptSwitchServerUrl(onSwitched?: (newUrl: string) => void): Promise<string | undefined> {
	const cfg = vscode.workspace.getConfiguration('proxmoxBridge');
	const currentUrl = getConfig().baseUrl;
	const saved = cfg.get<Array<{ label: string; url: string }>>('savedUrls') || [
		{ label: 'OPNsense Reverse Proxy', url: 'http://192.168.1.254:3001' },
		{ label: 'Proxmox LAN Direct', url: 'http://192.168.5.159:3000' }
	];

	const picks: Array<vscode.QuickPickItem & { targetUrl?: string; isCustom?: boolean }> = saved.map((item) => {
		const clean = item.url.replace(/\/+$/, '');
		const active = clean === currentUrl;
		return {
			label: `${active ? '$(check) ' : '$(server) '}${item.label}`,
			description: clean,
			detail: active ? 'Current active server' : undefined,
			targetUrl: clean
		};
	});

	if (!saved.some((s) => s.url.replace(/\/+$/, '') === currentUrl)) {
		picks.unshift({
			label: '$(check) Current Server',
			description: currentUrl,
			targetUrl: currentUrl
		});
	}

	picks.push({
		label: '$(plus) Enter custom IP / URL...',
		description: 'e.g. http://192.168.1.254:3001 or http://100.x.x.x:3000',
		isCustom: true
	});

	const selected = await vscode.window.showQuickPick(picks, {
		placeHolder: `Switch Proxmox Bridge Server (Current: ${currentUrl})`,
		title: 'Proxmox Bridge — Switch Server IP / URL'
	});
	if (!selected) return undefined;

	let nextUrl = selected.targetUrl || '';
	if (selected.isCustom) {
		const input = await vscode.window.showInputBox({
			prompt: 'Enter Proxmox Bridge Server URL (include http:// or https://)',
			value: currentUrl,
			placeHolder: 'http://192.168.1.254:3001',
			validateInput: (val) => {
				const t = val.trim();
				if (!/^https?:\/\/.+/i.test(t)) return 'URL must start with http:// or https://';
				return null;
			}
		});
		if (!input) return undefined;
		nextUrl = input.trim().replace(/\/+$/, '');

		if (!saved.some((s) => s.url.replace(/\/+$/, '') === nextUrl)) {
			const updatedSaved = [...saved, { label: formatHostLabel(nextUrl), url: nextUrl }];
			await cfg.update('savedUrls', updatedSaved, vscode.ConfigurationTarget.Global);
		}
	}

	await cfg.update('baseUrl', nextUrl, vscode.ConfigurationTarget.Global);
	vscode.window.showInformationMessage(`Proxmox Bridge switched to: ${nextUrl}`);
	onSwitched?.(nextUrl);
	return nextUrl;
}

function buildHeaders(apiKey: string): Record<string, string> {
	const headers: Record<string, string> = { 'Content-Type': 'application/json' };
	if (apiKey) {
		headers['Authorization'] = `Bearer ${apiKey}`;
	}
	return headers;
}

async function pollTaskResult(
	baseUrl: string,
	apiKey: string,
	taskId: string,
	onStage?: (stage: string) => void
): Promise<any> {
	const maxPolls = 180;
	for (let i = 0; i < maxPolls; i++) {
		await new Promise((r) => setTimeout(r, 2000));
		const res = await fetch(`${baseUrl}/api/task/${encodeURIComponent(taskId)}`, {
			headers: buildHeaders(apiKey)
		});
		if (!res.ok) continue;
		const data: any = await res.json();
		const task = data?.task;
		if (!task) continue;

		if (task.stage && onStage) {
			onStage(task.stage);
		}
		if (task.status === 'completed') {
			return task.result || task;
		}
		if (task.status === 'failed' || task.status === 'cancelled') {
			throw new Error(task.error || `Task ${task.status}`);
		}
	}
	throw new Error('Timed out waiting for Proxmox Bridge task to complete.');
}

async function submitAndAwaitTask(
	prompt: string,
	provider: string,
	onStage?: (stage: string) => void,
	attachments?: ImageAttachment[]
): Promise<{ reply: string; diff: string; raw: any }> {
	const cfg = getConfig();
	if (onStage) onStage(`Submitting to ${provider}...`);
	const submitRes = await fetch(`${cfg.baseUrl}/api/task`, {
		method: 'POST',
		headers: buildHeaders(cfg.apiKey),
		body: JSON.stringify({
			workspace: cfg.defaultWorkspace,
			prompt,
			provider,
			attachments
		})
	});
	const submitData: any = await submitRes.json();
	if (!submitRes.ok) {
		throw new Error(submitData?.error || `HTTP ${submitRes.status}`);
	}

	const taskId = submitData.taskId || submitData.id;
	const result = taskId
		? await pollTaskResult(cfg.baseUrl, cfg.apiKey, taskId, onStage)
		: submitData;

	const rawLogs = result?.consensus?.finalSolution?.answer || result?.consensus?.finalSolution?.logs || result?.answer || result?.logs || JSON.stringify(result, null, 2);
	const cleanReply = String(rawLogs).replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
	const diff = result?.consensus?.finalSolution?.diff || result?.diff || '';
	return { reply: cleanReply || rawLogs, diff, raw: result };
}

class ProxmoxBridgeSidebarProvider implements vscode.WebviewViewProvider {
	public static readonly viewType = 'proxmoxBridge.chatView';
	private _view?: vscode.WebviewView;
	private _history: Array<{ role: 'user' | 'assistant'; text: string; meta?: string }> = [];

	constructor(private readonly _context: vscode.ExtensionContext) {
		this._history = this._context.globalState.get<Array<{ role: 'user' | 'assistant'; text: string; meta?: string }>>('chatMessages', []);
	}

	public notifyServerChanged(newUrl: string) {
		this._view?.webview.postMessage({ type: 'serverChanged', baseUrl: newUrl });
	}

	public resolveWebviewView(webviewView: vscode.WebviewView) {
		this._view = webviewView;
		webviewView.webview.options = { enableScripts: true };
		webviewView.webview.html = this._getHtml();

		const pushActiveFile = () => {
			const editor = vscode.window.activeTextEditor || vscode.window.visibleTextEditors.find((e) => e.document.uri.scheme === 'file');
			webviewView.webview.postMessage({
				type: 'activeFileChanged',
				file: editor?.document.uri.scheme === 'file' ? { name: vscode.workspace.asRelativePath(editor.document.uri) } : null
			});
		};

		this._context.subscriptions.push(
			vscode.window.onDidChangeActiveTextEditor(() => pushActiveFile())
		);

		webviewView.webview.onDidReceiveMessage(async (msg) => {
			if (msg.type === 'init') {
				const configuredProvider = getConfig().defaultProvider;
				// The old key may contain the previous implicit default. Keep explicit selections on the new key.
				const legacyProvider = this._context.globalState.get<string>('lastProvider');
				const migratedProvider = legacyProvider === QWEN_PROVIDER && configuredProvider === 'smart' ? 'smart' : legacyProvider;
				const savedProvider = this._context.globalState.get<string>('selectedProvider') || migratedProvider || configuredProvider;
				const kmitlModels = await this._fetchKmitlModels();
				webviewView.webview.postMessage({
					type: 'modelsLoaded',
					selectedProvider: savedProvider,
					kmitlModels,
					savedMessages: this._history,
					baseUrl: getConfig().baseUrl
				});
				pushActiveFile();
			} else if (msg.type === 'switchServer') {
				await promptSwitchServerUrl(async (newUrl) => {
					const kmitlModels = await this._fetchKmitlModels();
					webviewView.webview.postMessage({
						type: 'serverChanged',
						baseUrl: newUrl,
						kmitlModels
					});
				});
			} else if (msg.type === 'openHistory') {
				try {
					const cfg = getConfig();
					const res = await fetch(`${cfg.baseUrl}/api/history?summary=true`, {
						headers: buildHeaders(cfg.apiKey)
					});
					const data: any = await res.json();
					const list: any[] = Array.isArray(data?.history) ? data.history : [];
					if (list.length === 0) {
						vscode.window.showInformationMessage('ยังไม่มีประวัติใน Proxmox Bridge');
						return;
					}
					const picked = await vscode.window.showQuickPick(
						list.map((h) => ({
							label: (h.prompt || '(No prompt)').replace(/\s+/g, ' ').slice(0, 75),
							description: `${h.provider || h.mode || ''} · ${h.date || ''}`,
							id: h.id
						})),
						{ placeHolder: 'เลือกประวัติแชทจาก Proxmox Bridge เพื่อเปิดดู' }
					);
					if (!picked) return;
					const detailRes = await fetch(`${cfg.baseUrl}/api/history?id=${encodeURIComponent(picked.id)}`, {
						headers: buildHeaders(cfg.apiKey)
					});
					const detailData: any = await detailRes.json();
					const rec = detailData?.task || detailData?.record || list.find((x) => x.id === picked.id);
					if (!rec) return;
					const rawReply = rec?.consensus?.finalSolution?.logs || rec?.logs || rec?.deepseek?.logs || rec?.codex?.logs || '(No response recorded)';
					const cleanReply = String(rawReply).replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
					this._history = [
						{ role: 'user', text: rec.prompt || '(No prompt)' },
						{ role: 'assistant', text: cleanReply, meta: rec.provider || rec.mode || 'Proxmox Bridge' }
					];
					await this._context.globalState.update('chatMessages', this._history);
					webviewView.webview.postMessage({ type: 'loadMessages', messages: this._history });
				} catch (err: any) {
					vscode.window.showErrorMessage(`โหลดประวัติไม่สำเร็จ: ${err?.message || err}`);
				}
			} else if (msg.type === 'moveRight') {
				await vscode.commands.executeCommand('workbench.action.focusAuxiliaryBar');
				vscode.window.showInformationMessage('ลากไอคอนหุ่นยนต์ Proxmox Bridge ไปวางในแถบฝั่งขวาที่เพิ่งเปิดได้เลยครับ (VS Code จะจำตำแหน่งฝั่งขวาให้ถาวร)');
			} else if (msg.type === 'saveProvider' && typeof msg.provider === 'string') {
				await this._context.globalState.update('selectedProvider', msg.provider);
			} else if (msg.type === 'attachSelection') {
				const editor = vscode.window.activeTextEditor;
				if (!editor || editor.selection.isEmpty) {
					vscode.window.showWarningMessage('กรุณาไฮไลต์โค้ดใน Editor ก่อนครับ');
					return;
				}
				const text = editor.document.getText(editor.selection);
				const file = vscode.workspace.asRelativePath(editor.document.uri);
				const lang = editor.document.languageId;
				webviewView.webview.postMessage({
					type: 'filesAttached',
					files: [{ name: `${file} (selection)`, content: `File: \`${file}\`\n\`\`\`${lang}\n${text}\n\`\`\`` }]
				});
			} else if (msg.type === 'attachFiles') {
				const uris = await vscode.workspace.findFiles(
					'**/*',
					'{**/node_modules/**,**/.git/**,**/dist/**,**/build/**,**/.svelte-kit/**,**/*.pdf,**/*.zip,**/*.lock}',
					200
				);
				if (uris.length === 0) {
					vscode.window.showWarningMessage('ไม่พบไฟล์ใน Workspace ปัจจุบัน');
					return;
				}
				const items = uris
					.map((u) => ({ label: vscode.workspace.asRelativePath(u), uri: u }))
					.sort((a, b) => a.label.localeCompare(b.label));

				const picked = await vscode.window.showQuickPick(items, {
					canPickMany: true,
					placeHolder: 'เลือกไฟล์ที่ต้องการให้ AI อ่าน (เลือกได้หลายไฟล์)'
				});
				if (!picked || picked.length === 0) return;

				const attached: Array<{ name: string; content: string } | ImageAttachment> = [];
				for (const item of picked) {
					try {
						const extension = item.uri.path.split('.').pop()?.toLowerCase() || '';
						const mimeType = IMAGE_TYPES[extension];
						if (typeof mimeType === 'string') {
							const bytes = await vscode.workspace.fs.readFile(item.uri);
							attached.push({ name: item.label, mimeType, contentBase64: Buffer.from(bytes).toString('base64') });
							continue;
						}
						const doc = await vscode.workspace.openTextDocument(item.uri);
						const content = doc.getText().slice(0, 12000);
						attached.push({
							name: item.label,
							content: `File: \`${item.label}\`\n\`\`\`${doc.languageId}\n${content}\n\`\`\``
						});
					} catch {
						void vscode.window.showWarningMessage(`Could not attach ${item.label}.`);
					}
				}
				if (attached.length > 0) {
					webviewView.webview.postMessage({
						type: 'filesAttached',
						files: attached
					});
				}
			} else if (msg.type === 'clearChat') {
				this._history = [];
				await this._context.globalState.update('chatMessages', []);
			} else if (msg.type === 'sendPrompt') {
				const userText = String(msg.prompt || '').trim();
				const selectedProvider = String(msg.provider || getConfig().defaultProvider);
				const includeWorkspace = Boolean(msg.includeWorkspace);
				const attachments = Array.isArray(msg.images) ? (msg.images as ImageAttachment[]).map((image) => ({
					name: image.name.split(/[\\/]/).pop()!.replace(/[^\p{L}\p{N}._ -]/gu, '_'),
					mimeType: image.mimeType,
					contentBase64: image.contentBase64
				})) : undefined;
				if (!userText) return;
				const provider = resolveChatProvider(selectedProvider, Boolean(attachments?.length));

				await this._context.globalState.update('selectedProvider', selectedProvider);
				let workspaceCtx = '';
				if (includeWorkspace && vscode.workspace.workspaceFolders?.length) {
					webviewView.webview.postMessage({ type: 'stage', stage: 'กำลังสแกนโครงสร้างโปรเจกต์...' });
					workspaceCtx = await buildLocalWorkspaceSnapshot();
				}

				// A new image replaces the previous image as the subject of the request.
				const lastTurn = attachments?.length ? [] : this._history.slice(-2);
				const context = [
					lastTurn.length ? `[Previous Turn]\n${lastTurn.map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.text.slice(0, 2400)}`).join('\n')}` : '',
					workspaceCtx,
					typeof msg.activeFile === 'string' ? getActiveEditorContext(msg.activeFile) : '',
					typeof msg.editorContext === 'string' ? msg.editorContext : ''
				].filter(Boolean);
				const contextualPrompt = context.length ? `${context.join('\n\n')}\n\n[Current Request]\n${userText}` : userText;

				this._history.push({ role: 'user', text: userText });
				await this._context.globalState.update('chatMessages', this._history.slice(-30));

				try {
					const { reply, diff } = await submitAndAwaitTask(contextualPrompt, provider, (stage) => {
						webviewView.webview.postMessage({ type: 'stage', stage });
					}, attachments);
					const fullText = diff && !['(No files modified)', '(No tracked files modified)'].includes(diff)
						? `${reply}\n\n--- Git Diff ---\n${diff}`
						: reply;
					this._history.push({ role: 'assistant', text: fullText, meta: provider });
					await this._context.globalState.update('chatMessages', this._history.slice(-30));
					webviewView.webview.postMessage({ type: 'reply', text: fullText, provider });
				} catch (err: any) {
					webviewView.webview.postMessage({
						type: 'error',
						text: err?.message || String(err)
					});
				}
			} else if (msg.type === 'previewDiff' || msg.type === 'applyCode') {
				const rawText = String(msg.text || '');
				const parsed = extractProposedEdit(rawText);
				if (!parsed) {
					vscode.window.showWarningMessage('ไม่พบ code block สำหรับนำไปแก้ไฟล์ในข้อความนี้');
					return;
				}
				const wsFolder = vscode.workspace.workspaceFolders?.[0];
				let targetUri: vscode.Uri | undefined;
				if (parsed.filePath && wsFolder) {
					targetUri = vscode.Uri.joinPath(wsFolder.uri, parsed.filePath.replace(/^\/+/, ''));
				} else if (vscode.window.activeTextEditor) {
					targetUri = vscode.window.activeTextEditor.document.uri;
				}
				if (!targetUri) {
					vscode.window.showWarningMessage('กรุณาเปิดไฟล์หรือ Workspace ที่ต้องการแก้ก่อนครับ');
					return;
				}

				let proposedContent = parsed.content;
				if (parsed.isPatch) {
					try {
						const existingBytes = await vscode.workspace.fs.readFile(targetUri);
						let existingText = Buffer.from(existingBytes).toString('utf8');
						for (const hunk of parsed.hunks || []) {
							if (existingText.includes(hunk.search)) {
								existingText = existingText.replace(hunk.search, hunk.replace);
							}
						}
						proposedContent = existingText;
					} catch {
						vscode.window.showErrorMessage('ไม่สามารถอ่านไฟล์เดิมเพื่อทำ patch ได้');
						return;
					}
				}

				if (msg.type === 'previewDiff') {
					const proposedDoc = await vscode.workspace.openTextDocument({
						content: proposedContent,
						language: vscode.window.activeTextEditor?.document.languageId
					});
					const label = vscode.workspace.asRelativePath(targetUri);
					await vscode.commands.executeCommand(
						'vscode.diff',
						targetUri,
						proposedDoc.uri,
						`Proxmox Bridge Diff: ${label}`
					);
				} else {
					const label = vscode.workspace.asRelativePath(targetUri);
					const confirm = await vscode.window.showInformationMessage(
						`นำโค้ดจาก AI ไปเขียนลงไฟล์ "${label}" เลยไหม?`,
						{ modal: true },
						'Apply'
					);
					if (confirm !== 'Apply') return;
					await vscode.workspace.fs.writeFile(targetUri, Buffer.from(proposedContent, 'utf8'));
					const doc = await vscode.workspace.openTextDocument(targetUri);
					await vscode.window.showTextDocument(doc);
					vscode.window.showInformationMessage(`อัปเดตไฟล์ ${label} เรียบร้อยแล้ว!`);
				}
			}
		});
	}

	private async _fetchKmitlModels(): Promise<Array<{ id: string; size_mb?: number }>> {
		try {
			const cfg = getConfig();
			const res = await fetch(`${cfg.baseUrl}/api/models/kmitl`, {
				headers: buildHeaders(cfg.apiKey)
			});
			if (!res.ok) return [];
			const data: any = await res.json();
			return Array.isArray(data?.models) ? data.models : [];
		} catch {
			return [];
		}
	}

	private _getHtml(): string {
		return `<!DOCTYPE html>
<html lang="th">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<style>
  * { box-sizing: border-box; }
  body {
    margin: 0; padding: 10px 10px 12px 10px;
    font-family: var(--vscode-font-family);
    font-size: 12.5px;
    color: var(--vscode-foreground);
    background: var(--vscode-sideBar-background);
    display: flex; flex-direction: column; height: 100vh; gap: 8px;
  }
  .top-strip {
    display: flex; align-items: center; justify-content: space-between;
    padding: 0 2px 4px 2px;
    border-bottom: 1px solid var(--vscode-panel-border);
  }
  .top-title { font-size: 11px; font-weight: 600; opacity: 0.75; letter-spacing: 0.02em; }
  .top-actions { display: flex; gap: 4px; }
  .ghost-btn {
    background: transparent; color: var(--vscode-descriptionForeground);
    border: none; border-radius: 4px; padding: 3px 6px;
    cursor: pointer; font-size: 11px; display: inline-flex; align-items: center; gap: 4px;
  }
  .ghost-btn:hover { background: var(--vscode-toolbar-hoverBackground); color: var(--vscode-foreground); }
  #messages {
    flex: 1; overflow-y: auto; display: flex; flex-direction: column; gap: 10px;
    padding: 4px 2px;
  }
  .empty-hint {
    margin: auto 0; text-align: center; padding: 20px 12px;
    color: var(--vscode-descriptionForeground); font-size: 12px; line-height: 1.6;
  }
  .msg {
    padding: 8px 10px; border-radius: 8px; white-space: pre-wrap; word-break: break-word;
    line-height: 1.5; font-size: 12.5px;
  }
  .msg.user {
    background: var(--vscode-input-background);
    border: 1px solid var(--vscode-panel-border);
    align-self: flex-end; max-width: 92%;
  }
  .msg.ai {
    background: transparent;
    padding: 4px 2px;
    align-self: stretch;
    white-space: normal;
  }
  .md-body h1, .md-body h2, .md-body h3 { margin: 8px 0 4px 0; font-size: 13px; font-weight: 700; }
  .md-body p { margin: 4px 0; }
  .md-body ul, .md-body ol { margin: 4px 0 4px 18px; padding: 0; }
  .md-body li { margin: 2px 0; }
  .md-body code {
    font-family: var(--vscode-editor-font-family, monospace);
    font-size: 11.5px;
    background: var(--vscode-textCodeBlock-background, rgba(128,128,128,0.18));
    padding: 1px 4px; border-radius: 4px;
  }
  .md-body pre {
    background: var(--vscode-editor-background);
    border: 1px solid var(--vscode-panel-border);
    border-radius: 6px; padding: 8px 10px; overflow-x: auto; margin: 6px 0;
  }
  .md-body pre code { background: transparent; padding: 0; font-size: 11.5px; white-space: pre; }
  .msg.err {
    background: rgba(239, 68, 68, 0.12);
    border: 1px solid rgba(239, 68, 68, 0.35);
    color: #fca5a5;
  }
  .meta { font-size: 10px; color: var(--vscode-descriptionForeground); margin-bottom: 4px; font-family: monospace; }
  #status { font-size: 11px; color: var(--vscode-descriptionForeground); min-height: 14px; padding: 0 4px; }

  /* Copilot-style Unified Composer Card */
  .composer-wrap { position: relative; }
  .composer-card {
    background: var(--vscode-input-background);
    border: 1px solid var(--vscode-input-border, var(--vscode-panel-border));
    border-radius: 10px;
    padding: 8px 10px 7px 10px;
    display: flex; flex-direction: column; gap: 6px;
    transition: border-color 0.15s;
  }
  .composer-card:focus-within {
    border-color: var(--vscode-focusBorder);
  }
  #attachedBar { display: flex; flex-wrap: wrap; gap: 5px; align-items: center; }
  .file-chip {
    display: inline-flex; align-items: center; gap: 4px;
    padding: 2px 7px; border-radius: 5px; font-size: 11px; font-family: monospace;
    background: transparent; color: var(--vscode-foreground);
    border: 1px solid var(--vscode-panel-border);
    max-width: 100%;
  }
  .file-chip.active-auto {
    border-style: dashed;
    color: var(--vscode-descriptionForeground);
  }
  .file-chip.active-auto.on {
    border-color: var(--vscode-textLink-foreground);
    color: var(--vscode-foreground);
  }
  .file-chip span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 165px; }
  .file-chip button {
    background: none; border: none; color: inherit; cursor: pointer; padding: 0 2px; font-size: 12px; opacity: 0.7;
  }
  .file-chip button:hover { opacity: 1; }
  textarea {
    width: 100%; min-height: 44px; max-height: 180px; resize: none;
    background: transparent; color: var(--vscode-input-foreground);
    border: none; outline: none; padding: 2px 0;
    font-family: inherit; font-size: 12.5px; line-height: 1.45;
  }
  textarea::placeholder { color: var(--vscode-input-placeholderForeground); }
  .composer-footer {
    display: flex; align-items: center; justify-content: space-between; gap: 6px;
    padding-top: 2px;
  }
  .footer-left { display: flex; align-items: center; gap: 4px; min-width: 0; flex: 1; }
  select#modelSelect {
    max-width: 175px; min-width: 0;
    background: transparent;
    color: var(--vscode-descriptionForeground);
    border: none; border-radius: 4px; padding: 3px 4px; font-size: 11px;
    cursor: pointer; outline: none;
  }
  select#modelSelect:hover {
    background: var(--vscode-toolbar-hoverBackground);
    color: var(--vscode-foreground);
  }
  select#modelSelect option, select#modelSelect optgroup {
    background: var(--vscode-dropdown-background);
    color: var(--vscode-dropdown-foreground);
  }
  .send-circle {
    width: 26px; height: 26px; border-radius: 6px;
    background: var(--vscode-button-background);
    color: var(--vscode-button-foreground);
    border: none; cursor: pointer;
    display: inline-flex; align-items: center; justify-content: center;
    font-size: 14px; font-weight: 700; flex-shrink: 0;
  }
  .send-circle:hover { background: var(--vscode-button-hoverBackground); }
  .send-circle:disabled { opacity: 0.35; cursor: not-allowed; }
  .icon-btn {
    background: var(--vscode-button-secondaryBackground);
    color: var(--vscode-button-secondaryForeground);
    border: none; border-radius: 5px; padding: 4px 8px;
    cursor: pointer; font-size: 11px;
  }
  .send-btn {
    background: var(--vscode-button-background);
    color: var(--vscode-button-foreground);
    border: none; border-radius: 5px; padding: 4px 10px;
    cursor: pointer; font-weight: 600; font-size: 11px;
  }

  .ghost-btn {
    background: transparent; color: var(--vscode-foreground); opacity: 0.78;
    border: 1px solid transparent; border-radius: 6px; padding: 3px 6px;
    cursor: pointer; font-size: 11px; display: inline-flex; align-items: center; gap: 4px;
  }
  .ghost-btn svg { width: 13px; height: 13px; flex-shrink: 0; }
  .ghost-btn:hover { opacity: 1; background: var(--vscode-toolbar-hoverBackground, rgba(128,128,128,0.16)); }
  .send-circle svg { width: 14px; height: 14px; }
  #slashMenu {
    display: none; position: absolute; bottom: 100%; left: 0; right: 0;
    margin-bottom: 6px;
    background: var(--vscode-menu-background, var(--vscode-editor-background));
    border: 1px solid var(--vscode-panel-border);
    border-radius: 8px; overflow: hidden; z-index: 20;
    box-shadow: 0 6px 18px rgba(0,0,0,0.4);
  }
  .slash-item {
    padding: 7px 10px; cursor: pointer; display: flex; justify-content: space-between; gap: 8px;
    font-size: 11px; border-bottom: 1px solid var(--vscode-panel-border);
  }
  .slash-item:last-child { border-bottom: none; }
  .slash-item:hover { background: var(--vscode-list-hoverBackground); }
  .slash-cmd { font-weight: 600; color: var(--vscode-textLink-foreground); font-family: monospace; }
  .slash-desc { opacity: 0.75; }
</style>
</head>
<body>
  <div class="top-strip">
    <span class="top-title">Chat</span>
    <div class="top-actions">
      <button class="ghost-btn" id="serverBtn" title="สลับ IP / URL ของ Proxmox Bridge">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
          <rect x="3" y="4" width="18" height="6" rx="1.5"/>
          <rect x="3" y="14" width="18" height="6" rx="1.5"/>
          <circle cx="7" cy="7" r="0.8" fill="currentColor"/>
          <circle cx="7" cy="17" r="0.8" fill="currentColor"/>
        </svg>
        <span id="serverBtnLabel">Server</span>
      </button>
      <button class="ghost-btn" id="historyBtn" title="เปิดประวัติแชทจาก Proxmox">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="12" cy="12" r="9"/>
          <path d="M12 7v5l3.5 2"/>
        </svg>
        <span>History</span>
      </button>
      <button class="ghost-btn" id="clearBtn" title="เริ่มแชทใหม่">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M12 5v14M5 12h14"/>
        </svg>
        <span>New</span>
      </button>
    </div>
  </div>

  <div id="messages">
    <div class="empty-hint" id="emptyHint">
      พิมพ์คำถาม หรือพิมพ์ <code>/</code> เพื่อใช้ Tools<br/>
      ไฟล์ที่เปิดอยู่จะถูกแนบให้อัตโนมัติ
    </div>
  </div>

  <div id="status"></div>

  <div class="composer-wrap">
    <div id="slashMenu"></div>
    <div class="composer-card">
      <div id="attachedBar"></div>
      <textarea id="promptInput" placeholder="Chat with Proxmox Bridge..."></textarea>
      <div class="composer-footer">
        <div class="footer-left">
          <button class="ghost-btn" id="attachFileBtn" title="แนบไฟล์จาก Workspace">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M12 5v14M5 12h14"/>
            </svg>
          </button>
          <button class="ghost-btn" id="slashBtn" title="คำสั่ง / Tools">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M15 4L9 20"/>
            </svg>
          </button>
          <button class="ghost-btn" id="attachBtn" title="แนบโค้ดที่ไฮไลต์">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
              <path d="M8 6L3 12l5 6"/>
              <path d="M16 6l5 6-5 6"/>
            </svg>
          </button>
          <select id="modelSelect" title="เลือกโมเดล AI">
            <optgroup label="Core Modes">
              <option value="smart">Smart (Codex / OCR)</option>
              <option value="codex">Codex</option>
              <option value="deepseek">DeepSeek R1</option>
              <option value="both">Dual Compare</option>
              <option value="consensus">Consensus</option>
            </optgroup>
          </select>
        </div>
        <button class="send-circle" id="sendBtn" title="Send (Enter) · New line (Shift+Enter)">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M12 19V5"/>
            <path d="M6 11l6-6 6 6"/>
          </svg>
        </button>
      </div>
    </div>
  </div>

  <script>
    const vscode = acquireVsCodeApi();
    const modelSelect = document.getElementById('modelSelect');
    const messagesEl = document.getElementById('messages');
    const statusEl = document.getElementById('status');
    const promptInput = document.getElementById('promptInput');
    const sendBtn = document.getElementById('sendBtn');
    const attachBtn = document.getElementById('attachBtn');
    const attachFileBtn = document.getElementById('attachFileBtn');
    const slashBtn = document.getElementById('slashBtn');
    const slashMenu = document.getElementById('slashMenu');
    const attachedBar = document.getElementById('attachedBar');
    const serverBtn = document.getElementById('serverBtn');
    const serverBtnLabel = document.getElementById('serverBtnLabel');
    const historyBtn = document.getElementById('historyBtn');
    const clearBtn = document.getElementById('clearBtn');

    function updateServerBtnLabel(url) {
      if (!serverBtn || !url) return;
      const host = String(url).replace(/^https?:\\/\\//i, '').replace(/\\/+$/, '');
      if (serverBtnLabel) serverBtnLabel.textContent = host;
      serverBtn.title = 'Server: ' + url + ' (คลิกเพื่อสลับ IP)';
    }

    serverBtn.addEventListener('click', () => {
      vscode.postMessage({ type: 'switchServer' });
    });

    historyBtn.addEventListener('click', () => {
      vscode.postMessage({ type: 'openHistory' });
    });
    let attachedFiles = [];
    let pastedImageCount = 0;
    let pendingImageReads = 0;
    let activeFile = null;
    let includeActiveFile = true;

    function renderAttachedChips() {
      attachedBar.innerHTML = '';
      if (activeFile) {
        const chip = document.createElement('div');
        chip.className = 'file-chip active-auto' + (includeActiveFile ? ' on' : '');
        chip.style.cursor = 'pointer';
        chip.title = (includeActiveFile ? 'กำลังแนบไฟล์ที่เปิดอยู่อัตโนมัติ (คลิกเพื่อปิด): ' : 'คลิกเพื่อแนบไฟล์ที่เปิดอยู่: ') + activeFile.name;
        const shortName = activeFile.name.split('/').pop() || activeFile.name;
        const label = document.createElement('span');
        label.textContent = (includeActiveFile ? '+ ' : '× ') + shortName;
        chip.addEventListener('click', () => {
          includeActiveFile = !includeActiveFile;
          renderAttachedChips();
        });
        chip.appendChild(label);
        attachedBar.appendChild(chip);
      }
      attachedFiles.forEach((f, idx) => {
        const chip = document.createElement('div');
        chip.className = 'file-chip';
        chip.title = f.name;
        const shortName = f.name.split('/').pop() || f.name;
        const label = document.createElement('span');
        label.textContent = shortName;
        const rm = document.createElement('button');
        rm.textContent = '×';
        rm.title = 'ลบไฟล์แนบ';
        rm.addEventListener('click', () => {
          attachedFiles.splice(idx, 1);
          renderAttachedChips();
        });
        chip.appendChild(label);
        chip.appendChild(rm);
        attachedBar.appendChild(chip);
      });
    }

    const SLASH_COMMANDS = [
      { cmd: '/fix', desc: 'ตรวจหาและแก้บั๊กในโค้ด', expand: 'ช่วยตรวจหาบั๊กและแก้ไขโค้ดนี้ให้ถูกต้องพร้อมอธิบายสาเหตุ: ' },
      { cmd: '/explain', desc: 'อธิบายโค้ดทีละส่วน (ภาษาไทย)', expand: 'ช่วยอธิบายการทำงานของโค้ดนี้ทีละส่วนเป็นภาษาไทยแบบเข้าใจง่าย: ' },
      { cmd: '/refactor', desc: 'ปรับโค้ดให้สะอาดและเร็วขึ้น', expand: 'ช่วย refactor โค้ดนี้ให้อ่านง่าย ปลอดภัย และมีประสิทธิภาพมากขึ้น: ' },
      { cmd: '/test', desc: 'เขียน Unit Test ให้โค้ด', expand: 'ช่วยเขียน Unit Test ที่ครอบคลุม edge cases สำหรับโค้ดนี้: ' },
      { cmd: '/search', desc: 'ค้นหาข้อมูลล่าสุดจากอินเทอร์เน็ต', expand: 'ค้นหาข้อมูลล่าสุดจากอินเทอร์เน็ตด้วย [TOOL:WEB_SEARCH] เกี่ยวกับ: ' },
      { cmd: '/file', desc: 'เปิดหน้าต่างเลือกไฟล์มาแนบ', action: 'attachFiles' },
      { cmd: '/clear', desc: 'ล้างประวัติแชท', action: 'clearChat' }
    ];

    function renderSlashMenu(filterText) {
      const q = (filterText || '').toLowerCase();
      const items = SLASH_COMMANDS.filter((c) => c.cmd.startsWith(q) || c.desc.toLowerCase().includes(q.slice(1)));
      if (items.length === 0) {
        slashMenu.style.display = 'none';
        return;
      }
      slashMenu.innerHTML = '';
      items.forEach((item) => {
        const el = document.createElement('div');
        el.className = 'slash-item';
        el.innerHTML = '<span class="slash-cmd">' + item.cmd + '</span><span class="slash-desc">' + item.desc + '</span>';
        el.addEventListener('click', () => {
          slashMenu.style.display = 'none';
          if (item.action === 'attachFiles') {
            promptInput.value = '';
            vscode.postMessage({ type: 'attachFiles' });
          } else if (item.action === 'clearChat') {
            promptInput.value = '';
            messagesEl.innerHTML = '';
            statusEl.textContent = '';
            vscode.postMessage({ type: 'clearChat' });
          } else {
            promptInput.value = item.cmd + ' ';
            promptInput.focus();
          }
        });
        slashMenu.appendChild(el);
      });
      slashMenu.style.display = 'block';
    }

    promptInput.addEventListener('input', () => {
      const v = promptInput.value;
      if (v.startsWith('/') && !v.includes(' ') && !v.includes('\\n')) {
        renderSlashMenu(v);
      } else {
        slashMenu.style.display = 'none';
      }
    });

    slashBtn.addEventListener('click', () => {
      if (slashMenu.style.display === 'block') {
        slashMenu.style.display = 'none';
      } else {
        renderSlashMenu('/');
      }
    });

    function escapeHtml(s) {
      return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }

    function renderMarkdown(md) {
      try {
        const BT = String.fromCharCode(96);
        const fence = BT + BT + BT;
        const codeBlocks = [];
        const parts = String(md || '').split(fence);
        let text = '';
        for (let i = 0; i < parts.length; i++) {
          if (i % 2 === 1) {
            const firstNl = parts[i].indexOf(String.fromCharCode(10));
            const code = firstNl >= 0 ? parts[i].slice(firstNl + 1) : parts[i];
            const idx = codeBlocks.length;
            codeBlocks.push('<pre><code>' + escapeHtml(code.trimEnd()) + '</code></pre>');
            text += '@@CODEBLOCK_' + idx + '@@';
          } else {
            text += parts[i];
          }
        }
        text = escapeHtml(text);
        text = text.replace(new RegExp(BT + '([^' + BT + ']+)' + BT, 'g'), '<code>$1</code>');
        text = text.replace(new RegExp('[*][*]([^*]+)[*][*]', 'g'), '<strong>$1</strong>');
        text = text.replace(new RegExp('[*]([^*]+)[*]', 'g'), '<em>$1</em>');
        const lines = text.split(String.fromCharCode(10));
        const out = [];
        let inList = false;
        for (const rawLine of lines) {
          const line = rawLine.replace(String.fromCharCode(13), '');
          const trimmed = line.trim();
          if (trimmed.startsWith('@@CODEBLOCK_') && trimmed.endsWith('@@')) {
            if (inList) { out.push('</ul>'); inList = false; }
            out.push(trimmed);
          } else if (trimmed.startsWith('### ')) {
            if (inList) { out.push('</ul>'); inList = false; }
            out.push('<h3>' + trimmed.slice(4) + '</h3>');
          } else if (trimmed.startsWith('## ')) {
            if (inList) { out.push('</ul>'); inList = false; }
            out.push('<h2>' + trimmed.slice(3) + '</h2>');
          } else if (trimmed.startsWith('# ')) {
            if (inList) { out.push('</ul>'); inList = false; }
            out.push('<h1>' + trimmed.slice(2) + '</h1>');
          } else if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
            if (!inList) { out.push('<ul>'); inList = true; }
            out.push('<li>' + trimmed.slice(2) + '</li>');
          } else if (trimmed === '') {
            if (inList) { out.push('</ul>'); inList = false; }
          } else {
            if (inList) { out.push('</ul>'); inList = false; }
            out.push('<p>' + line + '</p>');
          }
        }
        if (inList) out.push('</ul>');
        let html = out.join('');
        codeBlocks.forEach((blk, idx) => {
          html = html.replace('@@CODEBLOCK_' + idx + '@@', blk);
        });
        return html;
      } catch (e) {
        return '<p>' + escapeHtml(String(md || '')) + '</p>';
      }
    }

    function addMsg(cls, text, meta) {
      const hint = document.getElementById('emptyHint');
      if (hint) hint.remove();
      const div = document.createElement('div');
      div.className = 'msg ' + cls;
      if (meta) {
        const m = document.createElement('div');
        m.className = 'meta';
        m.textContent = meta;
        div.appendChild(m);
      }
      const body = document.createElement('div');
      if (cls === 'ai') {
        body.className = 'md-body';
        body.innerHTML = renderMarkdown(text);
      } else {
        body.textContent = text;
      }
      div.appendChild(body);
      if (cls === 'ai' && (text.includes('<<<SEARCH') || /(?:^|\\n)(?:patch|file):[^\\n]+/.test(text))) {
        const bar = document.createElement('div');
        bar.style.cssText = 'display:flex; gap:6px; margin-top:8px; padding-top:6px; border-top:1px solid var(--vscode-panel-border);';
        const diffBtn = document.createElement('button');
        diffBtn.className = 'icon-btn';
        diffBtn.textContent = 'Preview Diff';
        diffBtn.addEventListener('click', () => vscode.postMessage({ type: 'previewDiff', text }));
        const applyBtn = document.createElement('button');
        applyBtn.className = 'send-btn';
        applyBtn.textContent = 'Apply to File';
        applyBtn.addEventListener('click', () => vscode.postMessage({ type: 'applyCode', text }));
        bar.appendChild(diffBtn);
        bar.appendChild(applyBtn);
        div.appendChild(bar);
      }
      messagesEl.appendChild(div);
      messagesEl.scrollTop = messagesEl.scrollHeight;
    }

    function send() {
      let prompt = promptInput.value.trim();
      if (!prompt || sendBtn.disabled) return;
      if (pendingImageReads) {
        statusEl.textContent = 'Wait for the pasted image to finish loading.';
        return;
      }
      slashMenu.style.display = 'none';
      if (prompt === '/clear') {
        promptInput.value = '';
        messagesEl.innerHTML = '';
        statusEl.textContent = '';
        vscode.postMessage({ type: 'clearChat' });
        return;
      }
      if (prompt === '/file') {
        promptInput.value = '';
        vscode.postMessage({ type: 'attachFiles' });
        return;
      }
      const matchedCmd = SLASH_COMMANDS.find((c) => c.expand && (prompt === c.cmd || prompt.startsWith(c.cmd + ' ')));
      const filesToSend = [...attachedFiles];
      if (includeActiveFile && activeFile && !filesToSend.some((f) => f.name === activeFile.name)) {
        filesToSend.unshift(activeFile);
      }
      const includeWorkspace = filesToSend.length === 0;
      const fileNamesLabel = filesToSend.length > 0
        ? '\\n📎 ' + filesToSend.map((f) => f.name).join(', ')
        : '\\n📁 Whole Project Context';
      const displayPrompt = prompt + fileNamesLabel;
      const images = filesToSend.filter((f) => f.contentBase64);
      if (images.length > 15) {
        statusEl.textContent = 'You can send up to 15 images per message.';
        return;
      }
      if (images.reduce((total, image) => total + image.contentBase64.length, 0) > 48 * 1024 * 1024) {
        statusEl.textContent = 'The images are too large to upload together.';
        return;
      }
      if (matchedCmd && matchedCmd.expand) {
        prompt = matchedCmd.expand + prompt.slice(matchedCmd.cmd.length).trim();
      }
      let editorContext = '';
      if (filesToSend.length > 0) {
        const textContext = filesToSend.filter((f) => f.content).map((f) => f.content);
        editorContext = textContext.join('\\n\\n');
        attachedFiles = [];
        renderAttachedChips();
      }
      addMsg('user', displayPrompt);
      promptInput.value = '';
      sendBtn.disabled = true;
      statusEl.textContent = 'กำลังประมวลผล...';
      vscode.postMessage({
        type: 'sendPrompt', prompt, provider: modelSelect.value, includeWorkspace, images, editorContext,
        activeFile: filesToSend.includes(activeFile) ? activeFile.name : undefined
      });
    }

    sendBtn.addEventListener('click', send);
    promptInput.addEventListener('paste', async (e) => {
      const images = Array.from(e.clipboardData?.files || []).filter((file) =>
        ['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type)
      );
      if (!images.length) return;
      e.preventDefault();
      pendingImageReads++;
      try {
        const pasted = await Promise.all(images.map((file) => new Promise((resolve, reject) => {
          const reader = new FileReader();
          const extension = file.type.split('/')[1];
          const name = 'clipboard-' + (++pastedImageCount) + '.' + extension;
          reader.onload = () => resolve({
            name,
            mimeType: file.type,
            contentBase64: reader.result.split(',')[1]
          });
          reader.onerror = () => reject(reader.error);
          reader.readAsDataURL(file);
        })));
        attachedFiles.push(...pasted);
        renderAttachedChips();
      } catch {
        statusEl.textContent = 'Could not read the pasted image.';
      } finally {
        pendingImageReads--;
      }
    });
    promptInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        send();
      }
    });
    modelSelect.addEventListener('change', () => {
      vscode.postMessage({ type: 'saveProvider', provider: modelSelect.value });
    });
    attachBtn.addEventListener('click', () => {
      vscode.postMessage({ type: 'attachSelection' });
    });
    attachFileBtn.addEventListener('click', () => {
      vscode.postMessage({ type: 'attachFiles' });
    });
    clearBtn.addEventListener('click', () => {
      messagesEl.innerHTML = '';
      statusEl.textContent = '';
      vscode.postMessage({ type: 'clearChat' });
    });

    window.addEventListener('message', (event) => {
      const msg = event.data;
      if (msg.type === 'modelsLoaded') {
        if (msg.baseUrl) updateServerBtnLabel(msg.baseUrl);
        if (Array.isArray(msg.kmitlModels) && msg.kmitlModels.length > 0) {
          const grp = document.createElement('optgroup');
          grp.label = 'KMITL AI GPU (Live)';
          msg.kmitlModels.forEach((km) => {
            const opt = document.createElement('option');
            opt.value = 'kmitl:' + km.id;
            opt.textContent = km.id + (km.size_mb ? ' (' + (km.size_mb / 1024).toFixed(1) + 'GB)' : '');
            grp.appendChild(opt);
          });
          modelSelect.appendChild(grp);
        }
        if (msg.selectedProvider) {
          modelSelect.value = msg.selectedProvider;
        }
        if (Array.isArray(msg.savedMessages) && msg.savedMessages.length > 0) {
          messagesEl.innerHTML = '';
          msg.savedMessages.forEach((m) => addMsg(m.role === 'user' ? 'user' : 'ai', m.text, m.meta));
        }
      } else if (msg.type === 'loadMessages' && Array.isArray(msg.messages)) {
        messagesEl.innerHTML = '';
        msg.messages.forEach((m) => addMsg(m.role === 'user' ? 'user' : 'ai', m.text, m.meta));
      } else if (msg.type === 'serverChanged') {
        if (msg.baseUrl) updateServerBtnLabel(msg.baseUrl);
        statusEl.textContent = 'Switched server → ' + (msg.baseUrl || '');
      } else if (msg.type === 'activeFileChanged') {
        activeFile = msg.file || null;
        renderAttachedChips();
      } else if (msg.type === 'filesAttached' && Array.isArray(msg.files)) {
        msg.files.forEach((f) => {
          if (!attachedFiles.some((x) => x.name === f.name)) {
            attachedFiles.push(f);
          }
        });
        renderAttachedChips();
        promptInput.focus();
      } else if (msg.type === 'stage') {
        statusEl.textContent = '⏳ ' + msg.stage;
      } else if (msg.type === 'reply') {
        sendBtn.disabled = false;
        statusEl.textContent = '';
        addMsg('ai', msg.text, msg.provider);
      } else if (msg.type === 'error') {
        sendBtn.disabled = false;
        statusEl.textContent = '';
        addMsg('err', 'Error: ' + msg.text);
      }
    });

    vscode.postMessage({ type: 'init' });
  </script>
</body>
</html>`;
	}
}

export function activate(context: vscode.ExtensionContext) {
	const sidebarProvider = new ProxmoxBridgeSidebarProvider(context);
	context.subscriptions.push(
		vscode.window.registerWebviewViewProvider(ProxmoxBridgeSidebarProvider.viewType, sidebarProvider, {
			webviewOptions: { retainContextWhenHidden: true }
		})
	);

	const statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
	statusBar.text = '$(plug) Proxmox Bridge';
	statusBar.tooltip = 'Click to open Proxmox Codex Bridge Sidebar Chat';
	statusBar.command = 'proxmoxBridge.openSidebar';
	statusBar.show();
	context.subscriptions.push(statusBar);

	const openSidebarCmd = vscode.commands.registerCommand('proxmoxBridge.openSidebar', async () => {
		await vscode.commands.executeCommand('workbench.view.extension.proxmox-bridge-sidebar');
	});

	const sendSelectionCmd = vscode.commands.registerCommand('proxmoxBridge.sendSelection', async () => {
		const editor = vscode.window.activeTextEditor;
		if (!editor || editor.selection.isEmpty) {
			vscode.window.showWarningMessage('Please select some code first.');
			return;
		}
		await vscode.commands.executeCommand('workbench.view.extension.proxmox-bridge-sidebar');
	});

	const askWorkspaceCmd = vscode.commands.registerCommand('proxmoxBridge.askWorkspace', async () => {
		await vscode.commands.executeCommand('workbench.view.extension.proxmox-bridge-sidebar');
	});

	const checkStatusCmd = vscode.commands.registerCommand('proxmoxBridge.checkStatus', async () => {
		const cfg = getConfig();
		try {
			const res = await fetch(`${cfg.baseUrl}/api/status`, {
				headers: buildHeaders(cfg.apiKey)
			});
			const data: any = await res.json();
			if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
			vscode.window.showInformationMessage(
				`Proxmox Bridge Online | Redis: ${data.redisStatus || 'N/A'} | Queue: ${data.queueLength ?? 0} wait, ${data.processingCount ?? 0} run | Disk Free: ${data.diskFree || 'N/A'}`
			);
		} catch (err: any) {
			vscode.window.showErrorMessage(`Cannot reach Proxmox Bridge at ${cfg.baseUrl}: ${err?.message || err}`);
		}
	});

	const switchServerCmd = vscode.commands.registerCommand('proxmoxBridge.switchServer', async () => {
		await promptSwitchServerUrl((newUrl) => {
			sidebarProvider.notifyServerChanged(newUrl);
		});
	});

	context.subscriptions.push(openSidebarCmd, sendSelectionCmd, askWorkspaceCmd, checkStatusCmd, switchServerCmd);
}

export function deactivate() {}

function resolveChatProvider(selectedProvider: string, hasImage: boolean): string {
	if (selectedProvider !== 'smart') return selectedProvider;
	return hasImage ? QWEN_PROVIDER : 'codex';
}

function getActiveEditorContext(fileName: string): string {
	const editor = vscode.window.visibleTextEditors.find(({ document }) =>
		document.uri.scheme === 'file' && vscode.workspace.asRelativePath(document.uri) === fileName
	);
	if (!editor) return '';

	const { document, selection } = editor;
	const lastLine = document.lineCount - 1;
	const startLine = Math.max(0, selection.start.line - 35);
	const endLine = Math.min(lastLine, startLine + 119, Math.max(startLine + 95, selection.end.line + 15));
	const range = new vscode.Range(startLine, 0, endLine, document.lineAt(endLine).text.length);
	const content = document.getText(range);
	const excerpt = content.length > 12000 ? `${content.slice(0, 12000)}\n[Excerpt truncated]` : content;
	return `=== CURRENT VS CODE EDITOR: ${fileName} (excerpt starts at line ${startLine + 1}, cursor at line ${selection.active.line + 1}) ===\n\`\`\`${document.languageId}\n${excerpt}\n\`\`\``;
}

async function buildLocalWorkspaceSnapshot(maxChars = 12000): Promise<string> {
	const uris = await vscode.workspace.findFiles(
		'**/*',
		'{**/node_modules/**,**/.git/**,**/dist/**,**/build/**,**/.svelte-kit/**,**/*.png,**/*.jpg,**/*.pdf,**/*.zip,**/*.lock}',
		200
	);
	if (uris.length === 0) return '';
	const rels = uris.map((u) => vscode.workspace.asRelativePath(u)).sort();
	const parts: string[] = [`=== LOCAL VS CODE PROJECT TREE (${rels.length} files) ===\n${rels.slice(0, 120).join('\n')}`];
	let used = parts[0].length;

	const priority = ['README.md', 'go.mod', 'package.json', 'docker-compose.yml', 'pyproject.toml', 'main.go', 'cmd/server/main.go', 'src/index.ts'];
	const chosen = uris.filter((u) => priority.includes(vscode.workspace.asRelativePath(u)));
	for (const u of chosen) {
		if (used >= maxChars) break;
		try {
			const doc = await vscode.workspace.openTextDocument(u);
			const rel = vscode.workspace.asRelativePath(u);
			const snippet = doc.getText().slice(0, Math.min(2500, maxChars - used));
			const block = `\n--- FILE: ${rel} ---\n${snippet}`;
			parts.push(block);
			used += block.length;
		} catch {}
	}
	return parts.join('\n');
}

function extractProposedEdit(text: string): {
	filePath?: string;
	content: string;
	isPatch: boolean;
	hunks?: Array<{ search: string; replace: string }>;
} | null {
	const patchMatch = /patch:([^\n\r]+)[\r\n]+(?:```[a-zA-Z0-9_\-]*[\r\n]+)?([\s\S]*?>>>REPLACE)/.exec(text);
	if (patchMatch) {
		const hunks: Array<{ search: string; replace: string }> = [];
		const hunkRegex = /<<<SEARCH[\r\n]+([\s\S]*?)[\r\n]+===[\r\n]+([\s\S]*?)[\r\n]+>>>REPLACE/g;
		let hm;
		while ((hm = hunkRegex.exec(patchMatch[2])) !== null) {
			hunks.push({ search: hm[1], replace: hm[2] });
		}
		if (hunks.length > 0) {
			return { filePath: patchMatch[1].trim(), content: '', isPatch: true, hunks };
		}
	}

	const fileMatch = /file:([^\n\r]+)[\r\n]+```[a-zA-Z0-9_\-]*[\r\n]+([\s\S]*?)```/.exec(text);
	if (fileMatch) {
		return { filePath: fileMatch[1].trim(), content: fileMatch[2], isPatch: false };
	}

	return null;
}
