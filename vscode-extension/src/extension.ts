import * as vscode from 'vscode';

interface BridgeConfig {
	baseUrl: string;
	apiKey: string;
	defaultWorkspace: string;
	defaultProvider: string;
}

function getConfig(): BridgeConfig {
	const cfg = vscode.workspace.getConfiguration('proxmoxBridge');
	return {
		baseUrl: (cfg.get<string>('baseUrl') || 'http://192.168.5.159:3000').replace(/\/+$/, ''),
		apiKey: (cfg.get<string>('apiKey') || '').trim(),
		defaultWorkspace: (cfg.get<string>('defaultWorkspace') || 'auto-temp').trim(),
		defaultProvider: (cfg.get<string>('defaultProvider') || 'deepseek').trim()
	};
}

function buildHeaders(apiKey: string): Record<string, string> {
	const headers: Record<string, string> = { 'Content-Type': 'application/json' };
	if (apiKey) {
		headers['Authorization'] = `Bearer ${apiKey}`;
	}
	return headers;
}

async function pollTaskResult(baseUrl: string, apiKey: string, taskId: string, progress: vscode.Progress<{ message?: string }>): Promise<any> {
	const maxPolls = 180; // up to 6 minutes
	for (let i = 0; i < maxPolls; i++) {
		await new Promise((r) => setTimeout(r, 2000));
		const res = await fetch(`${baseUrl}/api/task/${encodeURIComponent(taskId)}`, {
			headers: buildHeaders(apiKey)
		});
		if (!res.ok) continue;
		const data: any = await res.json();
		const task = data?.task;
		if (!task) continue;

		if (task.stage) {
			progress.report({ message: task.stage });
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

async function openResultDocument(title: string, result: any) {
	const logs = result?.consensus?.finalSolution?.logs || result?.logs || JSON.stringify(result, null, 2);
	const diff = result?.consensus?.finalSolution?.diff || result?.diff || '';
	const testEv = result?.testEvidence || result?.consensus?.testEvidence;

	const mdParts: string[] = [
		`# ${title}`,
		`- **Workspace:** \`${result?.workspace || 'N/A'}\``,
		`- **Provider:** \`${result?.provider || result?.mode || 'N/A'}\``,
		testEv?.ran ? `- **Test Gate:** ${testEv.passed ? '✅ PASSED' : '❌ FAILED'} (\`${testEv.testCmd}\`)` : '',
		'',
		'## AI Response',
		logs
	];

	if (diff && diff !== '(No files modified)') {
		mdParts.push('', '## Git Diff', '```diff', diff, '```');
	}

	const doc = await vscode.workspace.openTextDocument({
		content: mdParts.filter((x) => x !== undefined).join('\n'),
		language: 'markdown'
	});
	await vscode.window.showTextDocument(doc, vscode.ViewColumn.Beside);
}

async function runBridgeTask(prompt: string, providerOverride?: string, statusBar?: vscode.StatusBarItem) {
	const cfg = getConfig();
	const provider = providerOverride || cfg.defaultProvider;

	if (statusBar) {
		statusBar.text = `$(sync~spin) Proxmox Bridge: Running (${provider})...`;
	}

	try {
		await vscode.window.withProgress(
			{
				location: vscode.ProgressLocation.Notification,
				title: `Proxmox Bridge (${provider})`,
				cancellable: false
			},
			async (progress) => {
				progress.report({ message: 'Submitting task to Redis queue...' });
				const submitRes = await fetch(`${cfg.baseUrl}/api/task`, {
					method: 'POST',
					headers: buildHeaders(cfg.apiKey),
					body: JSON.stringify({
						workspace: cfg.defaultWorkspace,
						prompt,
						provider
					})
				});
				const submitData: any = await submitRes.json();
				if (!submitRes.ok) {
					throw new Error(submitData?.error || `HTTP ${submitRes.status}`);
				}

				const taskId = submitData.taskId || submitData.id;
				if (!taskId) {
					await openResultDocument(`Proxmox Bridge (${provider})`, submitData);
					return;
				}

				progress.report({ message: `Queued (${taskId})...` });
				const result = await pollTaskResult(cfg.baseUrl, cfg.apiKey, taskId, progress);
				await openResultDocument(`Proxmox Bridge (${provider})`, result);
			}
		);
	} catch (err: any) {
		vscode.window.showErrorMessage(`Proxmox Bridge Error: ${err?.message || err}`);
	} finally {
		if (statusBar) {
			statusBar.text = '$(plug) Proxmox Bridge';
		}
	}
}

export function activate(context: vscode.ExtensionContext) {
	const statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
	statusBar.text = '$(plug) Proxmox Bridge';
	statusBar.tooltip = 'Click to check Proxmox Codex Bridge status';
	statusBar.command = 'proxmoxBridge.checkStatus';
	statusBar.show();
	context.subscriptions.push(statusBar);

	const sendSelectionCmd = vscode.commands.registerCommand('proxmoxBridge.sendSelection', async () => {
		const editor = vscode.window.activeTextEditor;
		if (!editor) {
			vscode.window.showWarningMessage('No active editor found.');
			return;
		}
		const selectedText = editor.document.getText(editor.selection).trim();
		if (!selectedText) {
			vscode.window.showWarningMessage('Please select some code first.');
			return;
		}

		const instruction = await vscode.window.showInputBox({
			prompt: 'What should Proxmox Bridge AI do with the selected code?',
			placeHolder: 'e.g. Refactor for performance, fix bug, add unit tests...'
		});
		if (!instruction) return;

		const pickedProvider = await vscode.window.showQuickPick(
			[
				{ label: 'deepseek', description: 'Local DeepSeek R1 (14b GPU + Self-Repair)' },
				{ label: 'codex', description: 'OpenAI Codex CLI (gpt-6.1-sol)' },
				{ label: 'both', description: 'Dual Compare (Codex + DeepSeek)' },
				{ label: 'consensus', description: 'Multi-Agent Consensus' }
			],
			{ placeHolder: 'Choose AI Engine' }
		);
		if (!pickedProvider) return;

		const fileName = vscode.workspace.asRelativePath(editor.document.uri);
		const lang = editor.document.languageId;
		const fullPrompt = `${instruction}\n\nFile: \`${fileName}\`\n\`\`\`${lang}\n${selectedText}\n\`\`\``;
		await runBridgeTask(fullPrompt, pickedProvider.label, statusBar);
	});

	const askWorkspaceCmd = vscode.commands.registerCommand('proxmoxBridge.askWorkspace', async () => {
		const instruction = await vscode.window.showInputBox({
			prompt: 'Enter your task or coding prompt for Proxmox Bridge',
			placeHolder: 'e.g. Add rate limiting middleware to /api/task'
		});
		if (!instruction) return;
		await runBridgeTask(instruction, undefined, statusBar);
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

	context.subscriptions.push(sendSelectionCmd, askWorkspaceCmd, checkStatusCmd);
}

export function deactivate() {}
