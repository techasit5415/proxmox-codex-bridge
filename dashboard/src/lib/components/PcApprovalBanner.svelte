<script lang="ts">
	export interface PendingPcApprovalItem {
		approvalId: string;
		hostname: string;
		command: string;
		reason: string;
		requestedBy: string;
	}

	interface Props {
		approvals: PendingPcApprovalItem[];
		onDecision: (approvalId: string, decision: 'approve' | 'reject', command: string) => void;
	}

	let { approvals, onDecision }: Props = $props();
</script>

{#if approvals.length > 0}
	<div class="rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 space-y-2.5 animate-float-in shadow-xs">
		<div class="text-xs font-semibold text-amber-900">
			Approval Gate: มีคำสั่งเสี่ยงปานกลางรออนุมัติก่อนรันบน Windows PC ({approvals.length})
		</div>
		{#each approvals as ap (ap.approvalId)}
			<div class="p-2.5 rounded-xl bg-white border border-amber-200 flex items-center justify-between gap-3 flex-wrap">
				<div class="min-w-0 flex-1">
					<div class="text-[11px] text-amber-800">
						{ap.reason} · <span class="font-mono">{ap.hostname}</span> ({ap.requestedBy})
					</div>
					<code class="block mt-1 text-xs font-mono text-slate-900 break-all">{ap.command}</code>
				</div>
				<div class="flex items-center gap-1.5 shrink-0">
					<button
						type="button"
						onclick={() => onDecision(ap.approvalId, 'approve', ap.command)}
						class="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium cursor-pointer"
					>
						Approve
					</button>
					<button
						type="button"
						onclick={() => onDecision(ap.approvalId, 'reject', ap.command)}
						class="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-medium cursor-pointer"
					>
						Reject
					</button>
				</div>
			</div>
		{/each}
	</div>
{/if}
