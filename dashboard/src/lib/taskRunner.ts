import { exec } from 'child_process';
import util from 'util';
import path from 'path';
import fs from 'fs';
import { saveTaskToHistory, getThreadChain } from './history';
import { detectTaskType, extractThoughtAndBody } from './types';
import type { TaskJobData } from './types';
import { getModels } from './models';

// Re-export modular runner utilities for 100% backward compatibility
export {
	WORKSPACES_DIR,
	resolveSafeWorkspace,
	getSanitizedEnv,
	isScratchWorkspace,
	safeReadWorkspaceFile,
	buildWorkspaceSnapshot,
	slugifyPrompt
} from './runner/workspace';
export {
	sanitizeForApi,
	isSafePublicUrl,
	fetchWebPageText,
	searchWebDuckDuckGo,
	prefetchPromptWebUrls
} from './runner/web';
export {
	type WorktreeContext,
	prepareWorktree,
	cleanupWorktree,
	runTestGate,
	extractGitHubRepoUrl,
	autoCloneGitHubRepoIfNeeded,
	validateBranchName,
	getWorkspaceGitBranches,
	getWorkspaceLiveDiff,
	commitWorkspaceChanges,
	pushWorkspaceBranch,
	pullWorkspaceBranch,
	discardWorkspaceChanges,
	switchWorkspaceBranch
} from './runner/git';
export { processWorkspaceAttachments } from './runner/attachments';
export { execCodexWithStdin, getLatestTokenUsage, runCodexTask } from './runner/codex';
export { callKmitlDeepSeekStream, runDeepSeekTask, runCustomModelTask } from './runner/providers';
export {
	registerTaskAbort,
	abortRunningTask,
	unregisterTaskAbort,
	isTaskAbortRegistered
} from './runner/abortRegistry';
export {
	sendDiscordTaskNotification,
	sendDiscordTestPing,
	isDiscordWebhookConfigured
} from './runner/discord';

import { resolveSafeWorkspace, getSanitizedEnv, slugifyPrompt } from './runner/workspace';
import { sanitizeForApi, prefetchPromptWebUrls } from './runner/web';
import { prepareWorktree, cleanupWorktree, runTestGate, autoCloneGitHubRepoIfNeeded } from './runner/git';
import { processWorkspaceAttachments } from './runner/attachments';
import { execCodexWithStdin, runCodexTask } from './runner/codex';
import { callKmitlDeepSeekStream, runDeepSeekTask, runCustomModelTask } from './runner/providers';
import { registerTaskAbort, unregisterTaskAbort } from './runner/abortRegistry';
import { sendDiscordTaskNotification } from './runner/discord';

const execAsync = util.promisify(exec);

function buildFollowUpPrompt(prompt: string, parentTaskId?: string): string {
	if (!parentTaskId) return prompt;
	const chain = getThreadChain(parentTaskId, 5);
	if (chain.length === 0) return prompt;

	const historyBlocks = chain.map((rec, idx) => {
		const cleanAnswer = extractThoughtAndBody(rec.logs || '').body || rec.logs || '';
		return `--- Turn ${idx + 1} (${rec.provider}) ---\nUser: ${sanitizeForApi(rec.prompt, 800)}\nAssistant: ${sanitizeForApi(cleanAnswer, 1800)}`;
	});

	return `=== PREVIOUS CONVERSATION CONTEXT (FOLLOW-UP THREAD) ===\n${historyBlocks.join('\n\n')}\n\n=== CURRENT FOLLOW-UP REQUEST ===\n${prompt}`;
}

export async function executeTaskPipeline(
	job: TaskJobData,
	onEvent?: (event: Record<string, any>) => Promise<void>
): Promise<any> {
	const startedAt = Date.now();
	const abortController = registerTaskAbort(job.id);
	const signal = abortController.signal;

	const rawPrompt = job.prompt;
	const prompt = buildFollowUpPrompt(rawPrompt, job.parentTaskId);
	const { branch, provider = 'codex' } = job;
	let activeWorkspace = job.workspace?.trim();
	let target: string;

	try {
		if (!activeWorkspace || activeWorkspace === 'auto-temp' || activeWorkspace === 'temp') {
			activeWorkspace = slugifyPrompt(rawPrompt);
			job.workspace = activeWorkspace;
			target = resolveSafeWorkspace(activeWorkspace);
			if (!fs.existsSync(target)) {
				fs.mkdirSync(target, { recursive: true });
				const cleanTitle = rawPrompt.replace(/[\r\n]+/g, ' ').slice(0, 100);
				const readme = `# ${cleanTitle}\n\nAutomated scratch workspace created for prompt:\n> ${rawPrompt}\n`;
				fs.writeFileSync(path.join(target, 'README.md'), readme, 'utf8');
				try {
					await execAsync('git init && git add README.md && git commit -m "init: automated scratch workspace"', {
						cwd: target,
						env: getSanitizedEnv()
					});
				} catch {}
			}
		} else {
			target = resolveSafeWorkspace(activeWorkspace);
		}

		if (!fs.existsSync(target)) {
			throw new Error(`Workspace '${activeWorkspace}' not found`);
		}

		const timestamp = Date.now();
		if (onEvent) await onEvent({ type: 'status', status: 'running', workspace: activeWorkspace });

		// Process uploaded files into <target>/attachments/
		const processedAtt = await processWorkspaceAttachments(target, job.attachments, onEvent);
		const attachmentSummaryMeta = job.attachments?.map((a) => ({
			name: a.name,
			size: a.size,
			mimeType: a.mimeType
		}));

		if (signal.aborted) throw new Error('Task cancelled by user');

		// Pre-Fetcher: Auto-clone GitHub repo & pre-fetch web URLs
		const clonedRepo = await autoCloneGitHubRepoIfNeeded(target, rawPrompt, onEvent);
		const preFetchedWebContext =
			provider !== 'codex' ? await prefetchPromptWebUrls(rawPrompt, clonedRepo.repoFullName, onEvent) : '';

		if (signal.aborted) throw new Error('Task cancelled by user');

		// 1. DeepSeek Only
		if (provider === 'deepseek') {
			const taskBranch = branch?.trim() || `agent/deepseek-${timestamp}`;
			if (onEvent) await onEvent({ type: 'stage', stage: 'Executing DeepSeek R1 (14b GPU + ReAct Web/File Agent)...' });
			const result = await runDeepSeekTask(
				target,
				prompt,
				taskBranch,
				undefined,
				preFetchedWebContext,
				onEvent,
				processedAtt.attachmentContext,
				signal
			);

			if (onEvent) await onEvent({ type: 'stage', stage: 'Running Evidence Test Gate...' });
			const testEvidence = await runTestGate(target);
			result.testEvidence = testEvidence;
			const durationMs = Date.now() - startedAt;

			saveTaskToHistory({
				id: job.id,
				workspace: activeWorkspace,
				prompt: rawPrompt,
				provider: result.provider,
				branch: result.branch,
				status: result.status,
				diff: result.diff,
				logs: result.logs,
				tokens: result.tokens,
				mode: 'single',
				testEvidence,
				parentTaskId: job.parentTaskId,
				durationMs,
				attachments: attachmentSummaryMeta
			});

			sendDiscordTaskNotification({
				taskId: job.id,
				status: 'completed',
				workspace: activeWorkspace,
				provider: result.provider,
				prompt: rawPrompt,
				branch: result.branch,
				durationMs,
				tokens: result.tokens,
				testEvidence,
				summary: extractThoughtAndBody(result.logs).body
			}).catch(() => {});

			return {
				success: true,
				id: job.id,
				workspace: activeWorkspace,
				mode: 'single',
				durationMs,
				parentTaskId: job.parentTaskId,
				...result,
				testEvidence,
				attachments: attachmentSummaryMeta
			};
		}

		// 2. Dual Mode (Worktrees)
		if (provider === 'both') {
			const codexBranch = `agent/codex-${timestamp}`;
			const deepseekBranch = `agent/deepseek-${timestamp}`;

			if (onEvent) await onEvent({ type: 'stage', stage: 'Preparing isolated Git worktrees...' });
			const codexWorktree = await prepareWorktree(target, codexBranch, 'codex');
			const deepseekWorktree = await prepareWorktree(target, deepseekBranch, 'deepseek');

			let codexRes: any;
			let deepseekRes: any;

			try {
				if (onEvent) await onEvent({ type: 'stage', stage: 'Running Codex and DeepSeek concurrently...' });
				const deepseekPromise = runDeepSeekTask(
					target,
					prompt,
					deepseekBranch,
					deepseekWorktree.worktreePath,
					preFetchedWebContext,
					onEvent,
					processedAtt.attachmentContext,
					signal
				).catch((err) => ({
					provider: 'DeepSeek R1 (14b GPU)',
					branch: deepseekBranch,
					status: 'Failed',
					diff: '',
					logs: `DeepSeek Error: ${err.message}`,
					tokens: { total_tokens: 0, input_tokens: 0, cached_input_tokens: 0, output_tokens: 0, net_tokens: 0 }
				}));

				codexRes = await runCodexTask(
					target,
					prompt,
					codexBranch,
					codexWorktree.worktreePath,
					clonedRepo.cloned,
					processedAtt.attachmentContext,
					processedAtt.imageRelPaths,
					{ signal, onEvent }
				);
				deepseekRes = await deepseekPromise;
			} finally {
				await cleanupWorktree(target, codexWorktree, `Codex: ${rawPrompt.slice(0, 50)}`);
				await cleanupWorktree(target, deepseekWorktree, `DeepSeek: ${rawPrompt.slice(0, 50)}`);
			}

			if (onEvent) await onEvent({ type: 'stage', stage: 'Running Evidence Test Gate...' });
			const testEvidence = await runTestGate(target);
			const durationMs = Date.now() - startedAt;

			const totalTok = (codexRes.tokens?.total_tokens || 0) + (deepseekRes.tokens?.total_tokens || 0);
			const cachedTok = (codexRes.tokens?.cached_input_tokens || 0) + (deepseekRes.tokens?.cached_input_tokens || 0);
			const combinedTokens = {
				total_tokens: totalTok,
				input_tokens: (codexRes.tokens?.input_tokens || 0) + (deepseekRes.tokens?.input_tokens || 0),
				cached_input_tokens: cachedTok,
				output_tokens: (codexRes.tokens?.output_tokens || 0) + (deepseekRes.tokens?.output_tokens || 0),
				net_tokens: Math.max(0, totalTok - cachedTok)
			};

			saveTaskToHistory({
				id: job.id,
				workspace: activeWorkspace,
				prompt: rawPrompt,
				provider: 'Dual Agents (Codex + DeepSeek)',
				branch: `${codexBranch} & ${deepseekBranch}`,
				status: 'Dual Completed',
				diff: codexRes.diff,
				logs: `=== CODEX LOGS ===\n${codexRes.logs}\n\n=== DEEPSEEK LOGS ===\n${deepseekRes.logs}`,
				tokens: combinedTokens,
				mode: 'both',
				codex: codexRes,
				deepseek: deepseekRes,
				testEvidence,
				parentTaskId: job.parentTaskId,
				durationMs,
				attachments: attachmentSummaryMeta
			});

			sendDiscordTaskNotification({
				taskId: job.id,
				status: 'completed',
				workspace: activeWorkspace,
				provider: 'Dual Agents (Codex + DeepSeek)',
				prompt: rawPrompt,
				branch: `${codexBranch} & ${deepseekBranch}`,
				durationMs,
				tokens: combinedTokens,
				testEvidence
			}).catch(() => {});

			return {
				success: true,
				id: job.id,
				workspace: activeWorkspace,
				mode: 'both',
				durationMs,
				parentTaskId: job.parentTaskId,
				codex: codexRes,
				deepseek: deepseekRes,
				tokens: combinedTokens,
				testEvidence,
				attachments: attachmentSummaryMeta
			};
		}

		// 3. Multi-Agent Consensus Loop
		if (provider === 'consensus') {
			const codexPropBranch = `agent/codex-prop-${timestamp}`;
			const deepseekPropBranch = `agent/deepseek-prop-${timestamp}`;
			const consensusBranch = branch?.trim() || `agent/consensus-${timestamp}`;
			const taskType = detectTaskType(rawPrompt);

			if (onEvent) await onEvent({ type: 'stage', stage: 'Stage 1: Parallel Generation in Worktrees...' });
			const codexWorktree = await prepareWorktree(target, codexPropBranch, 'codex-prop');
			const deepseekWorktree = await prepareWorktree(target, deepseekPropBranch, 'deepseek-prop');

			let codexProp: any;
			let deepseekProp: any;

			try {
				const deepseekPromise = runDeepSeekTask(
					target,
					prompt,
					deepseekPropBranch,
					deepseekWorktree.worktreePath,
					preFetchedWebContext,
					onEvent,
					processedAtt.attachmentContext,
					signal
				).catch((err) => ({
					provider: 'DeepSeek R1 (14b GPU)',
					branch: deepseekPropBranch,
					status: 'Failed',
					diff: '',
					logs: `DeepSeek Error: ${err.message}`,
					tokens: { total_tokens: 0, input_tokens: 0, cached_input_tokens: 0, output_tokens: 0, net_tokens: 0 }
				}));

				codexProp = await runCodexTask(
					target,
					prompt,
					codexPropBranch,
					codexWorktree.worktreePath,
					clonedRepo.cloned,
					processedAtt.attachmentContext,
					processedAtt.imageRelPaths,
					{ signal, onEvent }
				);
				deepseekProp = await deepseekPromise;
			} finally {
				await cleanupWorktree(target, codexWorktree, `Proposal Codex: ${rawPrompt.slice(0, 50)}`);
				await cleanupWorktree(target, deepseekWorktree, `Proposal DeepSeek: ${rawPrompt.slice(0, 50)}`);
			}

			if (signal.aborted) throw new Error('Task cancelled by user');

			if (onEvent) await onEvent({ type: 'stage', stage: 'Stage 2: Bilateral Cross-Review (Streaming)...' });
			const cleanCodexPropBody = extractThoughtAndBody(codexProp.logs || '').body || codexProp.logs || '';
			const cleanDeepseekPropBody = extractThoughtAndBody(deepseekProp.logs || '').body || deepseekProp.logs || '';
			const reviewAttachmentRef = processedAtt.attachmentContext
				? `\n=== ATTACHED DOCUMENT REFERENCE (EXCERPT) ===\n${sanitizeForApi(processedAtt.attachmentContext, 4000)}\n`
				: '';

			const deepseekReviewPrompt = `[TASK TYPE: GENERAL CONSULTATION / PEER REVIEW AUDIT]
You are a Principal Software Architect & Auditor conducting a peer review of a solution proposed by OpenAI Codex for the following task.

=== ORIGINAL TASK ===
${rawPrompt}
${reviewAttachmentRef}
=== OPENAI CODEX PROPOSAL & OUTPUT ===
${sanitizeForApi(cleanCodexPropBody, 4500)}

=== CODEX'S GIT DIFF ===
${sanitizeForApi(codexProp.diff || '(No diff recorded)', 2500)}

Please provide your rigorous peer review in Thai (and English for technical terms):
1. จุดเด่นของแนวทางนี้ (Key Strengths)
2. จุดบกพร่อง ช่องโหว่ หรือ Edge Cases ที่อาจเกิดขึ้น (Flaws, Vulnerabilities & Edge Cases)
3. ข้อเสนอแนะในการปรับปรุงให้สมบูรณ์ยิ่งขึ้น (Actionable Improvements)`;

			const codexReviewPrompt = `[TASK TYPE: GENERAL CONSULTATION / PEER REVIEW AUDIT]
You are a Principal Software Architect & Auditor conducting a peer review of a solution proposed by DeepSeek R1 for the following task.
IMPORTANT TOKEN-SAVING RULE: Do NOT execute any shell commands (no rg, no cat, no find, no git clone) during this peer review. All necessary context is already provided below. Respond directly based on Proposal B's text and diff.

=== ORIGINAL TASK ===
${rawPrompt}
${reviewAttachmentRef}
=== DEEPSEEK R1 PROPOSAL & OUTPUT ===
${sanitizeForApi(cleanDeepseekPropBody, 5000)}

=== DEEPSEEK R1 GIT DIFF ===
${sanitizeForApi(deepseekProp.diff || '(No diff recorded)', 2500)}

Please provide your rigorous peer review in Thai (and English for technical terms):
1. จุดเด่นของแนวทางนี้ (Key Strengths)
2. จุดบกพร่อง ช่องโหว่ หรือ Edge Cases ที่อาจเกิดขึ้น (Flaws, Vulnerabilities & Edge Cases)
3. ข้อเสนอแนะในการปรับปรุงให้สมบูรณ์ยิ่งขึ้น (Actionable Improvements)`;

			let deepseekReviewTokens = { total_tokens: 0, input_tokens: 0, cached_input_tokens: 0, output_tokens: 0 };
			const deepseekReviewPromise = (async () => {
				const revStep = await callKmitlDeepSeekStream(
					[
						{
							role: 'system',
							content: 'You are a Senior Software Architect and Code Auditor providing high-standard constructive peer reviews in Thai.'
						},
						{ role: 'user', content: deepseekReviewPrompt }
					],
					{ numCtx: 16384, signal }
				);
				deepseekReviewTokens = {
					total_tokens: (revStep.promptTokens || 0) + (revStep.completionTokens || 0),
					input_tokens: revStep.promptTokens || 0,
					cached_input_tokens: revStep.cachedTokens || 0,
					output_tokens: revStep.completionTokens || 0
				};
				const think = revStep.thinking ? `<think>\n${revStep.thinking}\n</think>\n\n` : '';
				return (think + revStep.reply).trim();
			})().catch((err) => `DeepSeek Review Error: ${err.message}`);

			const codexReviewPromise = (async () => {
				const res = await execCodexWithStdin(target, codexReviewPrompt, { timeoutMs: 5 * 60 * 1000, signal });
				return (res.stdout + '\n' + res.stderr).trim();
			})().catch((err) => `Codex Review Error: ${err.message}`);

			const [deepseekReviewOfCodex, codexReviewOfDeepSeek] = await Promise.all([
				deepseekReviewPromise,
				codexReviewPromise
			]);

			if (signal.aborted) throw new Error('Task cancelled by user');

			if (onEvent) await onEvent({ type: 'stage', stage: 'Stage 3: Consensus Harmonization...' });
			const mandateRules =
				taskType === 'general'
					? `=== YOUR MANDATE (ANALYSIS / ADVISORY MODE — STRICT TOKEN SAVING) ===
1. IMPORTANT: Do NOT run shell commands (\`rg\`, \`cat\`, \`git clone\`) to re-scan the repository from scratch, and do NOT modify or create any files in the workspace.
2. Synthesize the final authoritative Consensus Response directly from the verified facts in Proposal A, Proposal B, and both Peer Reviews below.
3. Conclude with a clear Consensus Summary in Thai explaining what was harmonized and why this consensus is superior to each individual proposal alone.`
					: `=== YOUR MANDATE ===
1. Synthesize the final agreed solution (Consensus Solution), taking the best parts of both proposals and solving all issues raised in the peer reviews.
2. Apply the final, production-ready code directly into the workspace files without unnecessary re-scanning.
3. Conclude with a clear Consensus Summary explaining what was harmonized and why this consensus is superior to each individual proposal alone.`;

			const cleanDeepseekRevBody = extractThoughtAndBody(deepseekReviewOfCodex || '').body || deepseekReviewOfCodex || '';
			const cleanCodexRevBody = extractThoughtAndBody(codexReviewOfDeepSeek || '').body || codexReviewOfDeepSeek || '';

			const consensusPrompt = `[TASK TYPE: CONSENSUS HARMONIZATION & FINAL IMPLEMENTATION]
You are the Lead Consensus Multi-Agent Orchestrator.
We have executed a multi-agent debate and peer review between OpenAI Codex and DeepSeek R1.

=== ORIGINAL TASK ===
${rawPrompt}
${reviewAttachmentRef}
=== PROPOSAL A (Codex) ===
${cleanCodexPropBody.slice(0, 4500)}
Diff: ${sanitizeForApi(codexProp.diff || 'none', 2500)}

=== PEER REVIEW OF PROPOSAL A (by DeepSeek R1) ===
${cleanDeepseekRevBody.slice(0, 3500)}

=== PROPOSAL B (DeepSeek R1) ===
${cleanDeepseekPropBody.slice(0, 4500)}
Diff: ${sanitizeForApi(deepseekProp.diff || 'none', 2500)}

=== PEER REVIEW OF PROPOSAL B (by Codex) ===
${cleanCodexRevBody.slice(0, 3500)}

${mandateRules}`;

			try {
				await execAsync(`git checkout -b ${consensusBranch}`, { cwd: target, env: getSanitizedEnv() });
			} catch {}

			const finalSolution = await runCodexTask(
				target,
				consensusPrompt,
				consensusBranch,
				undefined,
				clonedRepo.cloned,
				'',
				processedAtt.imageRelPaths,
				{ signal, onEvent }
			);

			if (onEvent) await onEvent({ type: 'stage', stage: 'Stage 4: Automated Evidence Test Gate...' });
			const testEvidence = await runTestGate(target);
			finalSolution.testEvidence = testEvidence;
			const durationMs = Date.now() - startedAt;

			const consensusData = {
				codexProposal: codexProp,
				deepseekProposal: deepseekProp,
				codexReviewOfDeepSeek,
				deepseekReviewOfCodex,
				finalSolution,
				testEvidence
			};

			const totalTokens =
				(codexProp.tokens?.total_tokens || 0) +
				(deepseekProp.tokens?.total_tokens || 0) +
				(deepseekReviewTokens.total_tokens || 0) +
				(finalSolution.tokens?.total_tokens || 0);
			const inputTokens =
				(codexProp.tokens?.input_tokens || 0) +
				(deepseekProp.tokens?.input_tokens || 0) +
				(deepseekReviewTokens.input_tokens || 0) +
				(finalSolution.tokens?.input_tokens || 0);
			const cachedTokens =
				(codexProp.tokens?.cached_input_tokens || 0) +
				(deepseekProp.tokens?.cached_input_tokens || 0) +
				(deepseekReviewTokens.cached_input_tokens || 0) +
				(finalSolution.tokens?.cached_input_tokens || 0);
			const outputTokens =
				(codexProp.tokens?.output_tokens || 0) +
				(deepseekProp.tokens?.output_tokens || 0) +
				(deepseekReviewTokens.output_tokens || 0) +
				(finalSolution.tokens?.output_tokens || 0);
			const netTokens = Math.max(0, totalTokens - cachedTokens);
			const tokensObj = {
				total_tokens: totalTokens,
				input_tokens: inputTokens,
				cached_input_tokens: cachedTokens,
				output_tokens: outputTokens,
				net_tokens: netTokens
			};

			saveTaskToHistory({
				id: job.id,
				workspace: activeWorkspace,
				prompt: rawPrompt,
				provider: 'Multi-Agent Consensus (Codex + DeepSeek)',
				branch: consensusBranch,
				status: 'Consensus Achieved',
				diff: finalSolution.diff,
				logs: `=== CONSENSUS FINAL HARMONIZATION ===\n${finalSolution.logs}\n\n=== PEER REVIEW: DEEPSEEK ON CODEX ===\n${deepseekReviewOfCodex}\n\n=== PEER REVIEW: CODEX ON DEEPSEEK ===\n${codexReviewOfDeepSeek}\n\n=== INITIAL CODEX PROPOSAL ===\n${codexProp.logs}\n\n=== INITIAL DEEPSEEK PROPOSAL ===\n${deepseekProp.logs}`,
				tokens: tokensObj,
				mode: 'consensus',
				consensus: consensusData,
				testEvidence,
				parentTaskId: job.parentTaskId,
				durationMs,
				attachments: attachmentSummaryMeta
			});

			sendDiscordTaskNotification({
				taskId: job.id,
				status: 'completed',
				workspace: activeWorkspace,
				provider: 'Multi-Agent Consensus (Codex + DeepSeek)',
				prompt: rawPrompt,
				branch: consensusBranch,
				durationMs,
				tokens: tokensObj,
				testEvidence,
				summary: extractThoughtAndBody(finalSolution.logs).body
			}).catch(() => {});

			return {
				success: true,
				id: job.id,
				workspace: activeWorkspace,
				mode: 'consensus',
				durationMs,
				parentTaskId: job.parentTaskId,
				consensus: consensusData,
				branch: consensusBranch,
				status: 'Consensus Achieved',
				diff: finalSolution.diff,
				logs: finalSolution.logs,
				testEvidence,
				attachments: attachmentSummaryMeta,
				tokens: tokensObj
			};
		}

		// 4. Custom Registered Models
		const allModels = getModels();
		const matchedModel = allModels.find((m) => m.id === provider);
		if (matchedModel && !matchedModel.isBuiltin) {
			const taskBranch = branch?.trim() || `agent/${matchedModel.id}-${timestamp}`;
			if (onEvent) await onEvent({ type: 'stage', stage: `Executing ${matchedModel.name}...` });
			const customPrompt = processedAtt.attachmentContext
				? `${prompt}\n\n=== ATTACHED FILES ===\n${processedAtt.attachmentContext}`
				: prompt;
			const result = await runCustomModelTask(matchedModel, target, customPrompt, taskBranch, { signal, onEvent });

			if (onEvent) await onEvent({ type: 'stage', stage: 'Running Evidence Test Gate...' });
			const testEvidence = await runTestGate(target);
			result.testEvidence = testEvidence;
			const durationMs = Date.now() - startedAt;

			saveTaskToHistory({
				id: job.id,
				workspace: activeWorkspace,
				prompt: rawPrompt,
				provider: result.provider,
				branch: result.branch,
				status: result.status,
				diff: result.diff,
				logs: result.logs,
				tokens: result.tokens,
				mode: 'single',
				testEvidence,
				parentTaskId: job.parentTaskId,
				durationMs,
				attachments: attachmentSummaryMeta
			});

			sendDiscordTaskNotification({
				taskId: job.id,
				status: 'completed',
				workspace: activeWorkspace,
				provider: result.provider,
				prompt: rawPrompt,
				branch: result.branch,
				durationMs,
				tokens: result.tokens,
				testEvidence,
				summary: extractThoughtAndBody(result.logs).body
			}).catch(() => {});

			return {
				success: true,
				id: job.id,
				workspace: activeWorkspace,
				mode: 'single',
				durationMs,
				parentTaskId: job.parentTaskId,
				...result,
				testEvidence,
				attachments: attachmentSummaryMeta
			};
		}

		// 5. Default: Codex Only
		const taskBranch = branch?.trim() || `agent/codex-${timestamp}`;
		if (onEvent) await onEvent({ type: 'stage', stage: 'Executing OpenAI Codex (gpt-6.1-sol)...' });
		const result = await runCodexTask(
			target,
			prompt,
			taskBranch,
			undefined,
			clonedRepo.cloned,
			processedAtt.attachmentContext,
			processedAtt.imageRelPaths,
			{ signal, onEvent }
		);

		if (onEvent) await onEvent({ type: 'stage', stage: 'Running Evidence Test Gate...' });
		const testEvidence = await runTestGate(target);
		result.testEvidence = testEvidence;
		const durationMs = Date.now() - startedAt;

		saveTaskToHistory({
			id: job.id,
			workspace: activeWorkspace,
			prompt: rawPrompt,
			provider: result.provider,
			branch: result.branch,
			status: result.status,
			diff: result.diff,
			logs: result.logs,
			tokens: result.tokens,
			mode: 'single',
			testEvidence,
			parentTaskId: job.parentTaskId,
			durationMs,
			attachments: attachmentSummaryMeta
		});

		sendDiscordTaskNotification({
			taskId: job.id,
			status: 'completed',
			workspace: activeWorkspace,
			provider: result.provider,
			prompt: rawPrompt,
			branch: result.branch,
			durationMs,
			tokens: result.tokens,
			testEvidence,
			summary: extractThoughtAndBody(result.logs).body
		}).catch(() => {});

		return {
			success: true,
			id: job.id,
			workspace: activeWorkspace,
			mode: 'single',
			durationMs,
			parentTaskId: job.parentTaskId,
			...result,
			testEvidence,
			attachments: attachmentSummaryMeta
		};
	} catch (err: any) {
		const durationMs = Date.now() - startedAt;
		const isCancelled = signal.aborted || /cancelled by user/i.test(err?.message || '');

		sendDiscordTaskNotification({
			taskId: job.id,
			status: isCancelled ? 'cancelled' : 'failed',
			workspace: activeWorkspace || job.workspace || 'auto-temp',
			provider,
			prompt: rawPrompt,
			durationMs,
			error: isCancelled ? undefined : err?.message || 'Unknown execution error'
		}).catch(() => {});

		throw err;
	} finally {
		unregisterTaskAbort(job.id);
	}
}
