<script lang="ts">
	import { X, Download, ExternalLink, ChevronLeft, ChevronRight, ZoomIn, ZoomOut } from 'lucide-svelte';

	interface Props {
		images: string[];
		initialIndex?: number;
		onClose: () => void;
	}

	let { images, initialIndex = 0, onClose }: Props = $props();

	let currentIndex = $state<number>(0);
	let zoom = $state<number>(1);

	$effect(() => {
		currentIndex = Math.max(0, Math.min(initialIndex, Math.max(0, images.length - 1)));
		zoom = 1;
	});

	let activeUrl = $derived(images[currentIndex] || '');
	let activeName = $derived.by(() => {
		if (!activeUrl) return 'image';
		try {
			const raw = activeUrl.includes('path=')
				? decodeURIComponent(activeUrl.split('path=')[1].split('&')[0])
				: activeUrl.split('/').pop() || 'image';
			return raw.split('/').pop() || 'image';
		} catch {
			return 'image';
		}
	});

	function prev() {
		if (images.length <= 1) return;
		currentIndex = (currentIndex - 1 + images.length) % images.length;
		zoom = 1;
	}

	function next() {
		if (images.length <= 1) return;
		currentIndex = (currentIndex + 1) % images.length;
		zoom = 1;
	}

	function handleKeydown(e: KeyboardEvent) {
		if (e.key === 'Escape') onClose();
		else if (e.key === 'ArrowLeft') prev();
		else if (e.key === 'ArrowRight') next();
		else if (e.key === '+' || e.key === '=') zoom = Math.min(3, zoom + 0.5);
		else if (e.key === '-') zoom = Math.max(0.5, zoom - 0.5);
	}
</script>

<svelte:window onkeydown={handleKeydown} />

<!-- svelte-ignore a11y_click_events_have_key_events -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
	class="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-md flex flex-col animate-fade-in"
	onclick={(e) => {
		if (e.target === e.currentTarget) onClose();
	}}
>
	<!-- Top Toolbar -->
	<div class="flex items-center justify-between px-4 sm:px-6 py-3 bg-slate-900/70 border-b border-white/10 text-white text-xs">
		<div class="flex items-center gap-2.5 min-w-0">
			<span class="font-mono truncate max-w-[300px] sm:max-w-md text-slate-200">{activeName}</span>
			{#if images.length > 1}
				<span class="px-2 py-0.5 rounded-full bg-white/10 text-slate-300 font-mono text-[11px]">
					{currentIndex + 1} / {images.length}
				</span>
			{/if}
		</div>

		<div class="flex items-center gap-1.5 shrink-0">
			<button
				type="button"
				onclick={() => (zoom = Math.max(0.5, zoom - 0.5))}
				class="p-2 rounded-lg hover:bg-white/10 text-slate-300 hover:text-white cursor-pointer"
				title="Zoom Out (-)"
			>
				<ZoomOut class="size-4" />
			</button>
			<span class="font-mono text-[11px] text-slate-300 w-10 text-center">{Math.round(zoom * 100)}%</span>
			<button
				type="button"
				onclick={() => (zoom = Math.min(3, zoom + 0.5))}
				class="p-2 rounded-lg hover:bg-white/10 text-slate-300 hover:text-white cursor-pointer"
				title="Zoom In (+)"
			>
				<ZoomIn class="size-4" />
			</button>
			<a
				href={activeUrl}
				target="_blank"
				rel="noreferrer"
				data-sveltekit-reload
				class="p-2 rounded-lg hover:bg-white/10 text-slate-300 hover:text-white"
				title="เปิดในแท็บใหม่"
			>
				<ExternalLink class="size-4" />
			</a>
			<a
				href={activeUrl}
				download={activeName}
				data-sveltekit-reload
				class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white text-slate-900 hover:bg-slate-100 font-medium"
			>
				<Download class="size-3.5" />
				<span>ดาวน์โหลด</span>
			</a>
			<button
				type="button"
				onclick={onClose}
				class="p-2 rounded-lg hover:bg-white/10 text-slate-300 hover:text-white cursor-pointer ml-1"
				title="ปิด (Esc)"
			>
				<X class="size-4" />
			</button>
		</div>
	</div>

	<!-- Image Canvas -->
	<div
		class="flex-1 relative flex items-center justify-center overflow-auto p-4 sm:p-8"
		onclick={(e) => {
			if (e.target === e.currentTarget) onClose();
		}}
	>
		{#if images.length > 1}
			<button
				type="button"
				onclick={prev}
				class="fixed left-4 top-1/2 -translate-y-1/2 p-2.5 rounded-full bg-slate-900/70 hover:bg-slate-800 border border-white/15 text-white cursor-pointer z-10"
				title="รูปก่อนหน้า"
			>
				<ChevronLeft class="size-5" />
			</button>
			<button
				type="button"
				onclick={next}
				class="fixed right-4 top-1/2 -translate-y-1/2 p-2.5 rounded-full bg-slate-900/70 hover:bg-slate-800 border border-white/15 text-white cursor-pointer z-10"
				title="รูปถัดไป"
			>
				<ChevronRight class="size-5" />
			</button>
		{/if}

		{#if activeUrl}
			<img
				src={activeUrl}
				alt={activeName}
				style={`transform: scale(${zoom}); transform-origin: center center;`}
				class="max-h-[82vh] max-w-[92vw] rounded-xl shadow-2xl object-contain transition-transform duration-150 bg-white/5"
			/>
		{/if}
	</div>
</div>
