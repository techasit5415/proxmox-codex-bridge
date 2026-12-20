import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import fs from 'fs';
import { isWorkspaceLocked } from '$lib/queue';
import {
	resolveSafeWorkspace,
	getWorkspaceGitBranches,
	getWorkspaceLiveDiff,
	commitWorkspaceChanges,
	pushWorkspaceBranch,
	pullWorkspaceBranch,
	discardWorkspaceChanges,
	switchWorkspaceBranch
} from '$lib/taskRunner';

export const GET: RequestHandler = async ({ params }) => {
	try {
		const target = resolveSafeWorkspace(params.name);
		if (!fs.existsSync(target)) {
			return json({ error: 'Workspace not found' }, { status: 404 });
		}
		const [branchInfo, diff, lock] = await Promise.all([
			getWorkspaceGitBranches(target),
			getWorkspaceLiveDiff(target),
			isWorkspaceLocked(params.name)
		]);
		return json({
			success: true,
			workspace: params.name,
			...branchInfo,
			diff,
			isLocked: lock.locked
		});
	} catch (err: any) {
		const status = err.message?.includes('Forbidden') || err.message?.includes('Invalid') ? 400 : 500;
		return json({ error: err.message }, { status });
	}
};

export const POST: RequestHandler = async ({ params, request }) => {
	try {
		const target = resolveSafeWorkspace(params.name);
		if (!fs.existsSync(target)) {
			return json({ error: 'Workspace not found' }, { status: 404 });
		}

		const lock = await isWorkspaceLocked(params.name);
		if (lock.locked) {
			return json(
				{ error: `Workspace '${params.name}' is currently locked by running task ${lock.taskId}` },
				{ status: 409 }
			);
		}

		const body = (await request.json()) as {
			action: 'commit' | 'push' | 'pull' | 'discard' | 'switch' | 'create-branch';
			message?: string;
			branch?: string;
		};

		if (body.action === 'commit') {
			const res = await commitWorkspaceChanges(target, body.message || '');
			return json({ success: true, action: 'commit', output: res.output });
		}
		if (body.action === 'push') {
			const res = await pushWorkspaceBranch(target, body.branch);
			return json({ success: true, action: 'push', output: res.output });
		}
		if (body.action === 'pull') {
			const res = await pullWorkspaceBranch(target);
			return json({ success: true, action: 'pull', output: res.output });
		}
		if (body.action === 'discard') {
			const res = await discardWorkspaceChanges(target);
			return json({ success: true, action: 'discard', output: res.output });
		}
		if (body.action === 'switch' || body.action === 'create-branch') {
			const res = await switchWorkspaceBranch(target, body.branch || '', body.action === 'create-branch');
			return json({ success: true, action: body.action, branch: res.branch, output: res.output });
		}

		return json({ error: `Unknown git action: ${(body as any).action}` }, { status: 400 });
	} catch (err: any) {
		const status =
			err.message?.includes('Forbidden') || err.message?.includes('Invalid') || err.message?.includes('Unsafe')
				? 400
				: 500;
		return json({ error: err.message }, { status });
	}
};
