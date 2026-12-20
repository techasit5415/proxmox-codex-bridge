<script lang="ts">
	interface Props {
		error: { title: string; detail: string } | null;
		onDismiss: () => void;
	}

	let { error, onDismiss }: Props = $props();
	let copied = $state<boolean>(false);

	function copyError() {
		if (!error || !navigator.clipboard) return;
		navigator.clipboard
			.writeText(`${error.title}\n${error.detail}`)
			.then(() => {
				copied = true;
				setTimeout(() => (copied = false), 1500);
			})
			.catch(() => {});
	}
</script>

{#if error}
	<div class="rounded-2xl border border-rose-300 bg-rose-50 px-4 py-3 flex items-start justify-between gap-3 animate-float-in">
		<div class="min-w-0 flex-1">
			<div class="text-xs font-semibold text-rose-900">{error.title}</div>
			<pre class="mt-1 text-xs font-mono text-rose-800 whitespace-pre-wrap break-words max-h-36 overflow-y-auto select-text">{error.detail}</pre>
		</div>
		<div class="flex items-center gap-1.5 shrink-0">
			<button
				type="button"
				onclick={copyError}
				class="text-xs px-2 py-1 rounded-lg bg-white border border-rose-200 text-rose-700 hover:bg-rose-100 cursor-pointer"
			>
				{copied ? 'Copied' : 'Copy'}
			</button>
			<button
				type="button"
				onclick={onDismiss}
				class="text-xs px-2 py-1 rounded-lg bg-white border border-rose-200 text-rose-700 hover:bg-rose-100 cursor-pointer"
			>
				ปิด
			</button>
		</div>
	</div>
{/if}
