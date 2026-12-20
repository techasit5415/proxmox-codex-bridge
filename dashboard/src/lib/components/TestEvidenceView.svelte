<script lang="ts">
	import { ShieldCheck, ShieldAlert } from 'lucide-svelte';
	import type { TestEvidence } from '../types';

	interface Props {
		evidence: TestEvidence | null;
	}

	let { evidence }: Props = $props();
</script>

{#if evidence && evidence.ran}
	<div class="space-y-4 animate-float-in">
		<div class="p-4 rounded-xl border flex items-center gap-3 {evidence.passed ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900' : 'bg-rose-50/70 border-rose-200 text-rose-900'}">
			{#if evidence.passed}
				<ShieldCheck class="size-5 text-emerald-600 shrink-0" />
				<div>
					<div class="font-semibold text-sm">
						{evidence.type === 'syntax_check' ? 'Syntax Verification Passed' : 'Test Suite Passed'}
					</div>
					<div class="text-xs opacity-80">Command: <code class="font-mono">{evidence.testCmd}</code></div>
				</div>
			{:else}
				<ShieldAlert class="size-5 text-rose-600 shrink-0" />
				<div>
					<div class="font-semibold text-sm">
						{evidence.type === 'syntax_check' ? 'Syntax Errors Detected' : 'Test Suite Failed'}
					</div>
					<div class="text-xs opacity-80">Command: <code class="font-mono">{evidence.testCmd}</code></div>
				</div>
			{/if}
		</div>
		<pre class="p-4 bg-slate-50 rounded-xl border border-slate-200 text-xs font-mono text-slate-700 whitespace-pre-wrap max-h-96 overflow-y-auto">{evidence.output || '(No output)'}</pre>
	</div>
{:else}
	<div class="text-xs text-slate-400 py-10 text-center">ไม่มีผลรัน Test Gate สำหรับงานนี้</div>
{/if}
