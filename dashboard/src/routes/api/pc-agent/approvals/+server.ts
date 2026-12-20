import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	listPendingPcApprovals,
	resolvePcApproval,
	isPcApprovalGateEnabled,
	setPcApprovalGateEnabled
} from '$lib/pcAgent';

export const GET: RequestHandler = async () => {
	return json({
		approvalGateEnabled: isPcApprovalGateEnabled(),
		approvals: listPendingPcApprovals()
	});
};

export const POST: RequestHandler = async ({ request }) => {
	try {
		const body = await request.json();

		if (typeof body.enabled === 'boolean') {
			const enabled = setPcApprovalGateEnabled(body.enabled);
			return json({ success: true, approvalGateEnabled: enabled });
		}

		const approvalId = typeof body.approvalId === 'string' ? body.approvalId.trim() : '';
		const decision = body.decision === 'approve' ? 'approve' : body.decision === 'reject' ? 'reject' : null;
		if (!approvalId || !decision) {
			return json({ error: 'Invalid approvalId or decision (approve | reject)' }, { status: 400 });
		}

		const ok = resolvePcApproval(approvalId, decision);
		if (!ok) {
			return json({ error: 'Approval request not found or already expired' }, { status: 404 });
		}
		return json({ success: true, approvalId, decision });
	} catch (err: any) {
		return json({ error: err?.message || 'Approval update failed' }, { status: 500 });
	}
};
