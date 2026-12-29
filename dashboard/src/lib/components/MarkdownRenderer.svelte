<script lang="ts">
	import { renderMarkdownToHtml } from '../markdown';
	import { copyText } from '../utils';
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

		const previewBtn = target.closest('[data-preview-html]') as HTMLButtonElement | null;
		if (previewBtn) {
			const block = previewBtn.closest('[data-code-block]');
			const preEl = block?.querySelector('pre') as HTMLElement | null;
			const codeEl = block?.querySelector('pre code');
			if (!block || !preEl || !codeEl) return;

			const existing = block.querySelector('[data-html-preview-frame]');
			if (existing) {
				existing.remove();
				preEl.classList.remove('hidden');
				previewBtn.textContent = 'Preview';
				previewBtn.classList.remove('bg-indigo-600', 'text-white', 'border-indigo-600');
				previewBtn.classList.add('bg-white', 'text-indigo-700', 'border-slate-200');
				return;
			}

			const raw = codeEl.textContent || '';
			const lang = previewBtn.dataset.previewLang || 'html';
			const srcdoc =
				lang === 'svg'
					? `<!doctype html><html><body style="margin:0;padding:12px;display:flex;align-items:center;justify-content:center;background:#fff;">${raw}</body></html>`
					: raw;

			const frame = document.createElement('iframe');
			frame.setAttribute('data-html-preview-frame', '1');
			frame.setAttribute('title', `Preview (${lang})`);
			frame.setAttribute('sandbox', 'allow-scripts allow-forms allow-modals');
			frame.srcdoc = srcdoc;
			frame.className = 'w-full h-[360px] border-0 bg-white block';

			preEl.classList.add('hidden');
			block.appendChild(frame);
			previewBtn.textContent = 'Code';
			previewBtn.classList.remove('bg-white', 'text-indigo-700', 'border-slate-200');
			previewBtn.classList.add('bg-indigo-600', 'text-white', 'border-indigo-600');
			return;
		}

		const copyBtn = target.closest('[data-copy-code]') as HTMLButtonElement | null;
		if (copyBtn) {
			const block = copyBtn.closest('[data-code-block]');
			const codeEl = block?.querySelector('pre code');
			const text = codeEl?.textContent || '';
			if (text) {
				copyText(text).then((ok) => {
					if (!ok) return;
					const orig = copyBtn.textContent || 'Copy';
					copyBtn.textContent = 'Copied!';
					copyBtn.classList.add('text-emerald-700', 'border-emerald-300', 'bg-emerald-50');
					setTimeout(() => {
						copyBtn.textContent = orig;
						copyBtn.classList.remove('text-emerald-700', 'border-emerald-300', 'bg-emerald-50');
					}, 1800);
				});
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
