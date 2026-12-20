<script lang="ts">
	import { renderMarkdownToHtml } from '../markdown';
	import ImageLightbox from './ImageLightbox.svelte';

	interface Props {
		content: string;
		class?: string;
	}

	let { content, class: className = '' }: Props = $props();

	let renderedHtml = $derived(renderMarkdownToHtml(content || ''));
	let lightboxUrl = $state<string | null>(null);

	function handleClick(e: MouseEvent) {
		const target = e.target as HTMLElement | null;
		if (!target) return;

		const copyBtn = target.closest('[data-copy-code]') as HTMLButtonElement | null;
		if (copyBtn) {
			const block = copyBtn.closest('[data-code-block]');
			const codeEl = block?.querySelector('pre code');
			const text = codeEl?.textContent || '';
			if (text && navigator.clipboard) {
				navigator.clipboard.writeText(text).then(() => {
					const orig = copyBtn.textContent || 'Copy';
					copyBtn.textContent = 'Copied!';
					copyBtn.classList.add('text-emerald-700', 'border-emerald-300', 'bg-emerald-50');
					setTimeout(() => {
						copyBtn.textContent = orig;
						copyBtn.classList.remove('text-emerald-700', 'border-emerald-300', 'bg-emerald-50');
					}, 1800);
				}).catch(() => {});
			}
			return;
		}

		const imgEl = target.closest('img[data-lightbox-img]') as HTMLImageElement | null;
		if (imgEl && imgEl.src) {
			lightboxUrl = imgEl.getAttribute('src') || imgEl.src;
		}
	}
</script>

<!-- svelte-ignore a11y_click_events_have_key_events -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
	onclick={handleClick}
	class="markdown-body select-text text-[15px] leading-7 text-slate-800 {className}"
>
	{@html renderedHtml}
</div>

{#if lightboxUrl}
	<ImageLightbox images={[lightboxUrl]} onClose={() => (lightboxUrl = null)} />
{/if}
