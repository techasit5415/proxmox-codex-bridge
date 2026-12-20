<script lang="ts">
	interface Props {
		class?: string;
	}

	let { class: className = 'size-4' }: Props = $props();
</script>

<!-- Custom hand-crafted SVG brand mark for codex-bridge: geometric bridge arch linking 3 agent nodes -->
<svg
	viewBox="0 0 24 24"
	fill="none"
	xmlns="http://www.w3.org/2000/svg"
	class={className}
	aria-hidden="true"
>
	<path
		d="M4.5 16.5V12.5C4.5 9.2 7.8 7 12 7C16.2 7 19.5 9.2 19.5 12.5V16.5"
		stroke="currentColor"
		stroke-width="1.9"
		stroke-linecap="round"
	/>
	<path
		d="M7.5 16.5H16.5"
		stroke="currentColor"
		stroke-width="1.7"
		stroke-linecap="round"
		opacity="0.65"
	/>
	<path
		d="M12 7V16.5"
		stroke="currentColor"
		stroke-width="1.6"
		stroke-linecap="round"
		opacity="0.55"
	/>
	<circle cx="4.5" cy="17.5" r="2.2" fill="currentColor" />
	<circle cx="19.5" cy="17.5" r="2.2" fill="currentColor" />
	<circle cx="12" cy="6.2" r="2.4" fill="currentColor" />
</svg>
