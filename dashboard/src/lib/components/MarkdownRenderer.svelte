<script lang="ts">
	import { renderMarkdownToHtml } from '../markdown';

	interface Props {
		content: string;
		class?: string;
	}

	let { content, class: className = '' }: Props = $props();

	let renderedHtml = $derived(renderMarkdownToHtml(content || ''));
</script>

<div class="markdown-body select-text text-[15px] leading-7 text-slate-800 {className}">
	{@html renderedHtml}
</div>
