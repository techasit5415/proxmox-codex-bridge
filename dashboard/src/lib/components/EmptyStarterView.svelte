<script lang="ts">
	import { ArrowRight, Clock } from 'lucide-svelte';
	import type { TaskRecord, ProviderMode } from '../types';
	import { fmtTokens, getNetTokens } from '../types';
	import BridgeLogo from './BridgeLogo.svelte';

	interface Props {
		recentHistory?: TaskRecord[];
		onApplyStarter?: (starterPrompt: string, starterProvider: ProviderMode) => void;
		onSelectHistoryTask?: (item: TaskRecord) => void;
	}

	let { recentHistory = [], onApplyStarter, onSelectHistoryTask }: Props = $props();

	const quickStarters: Array<{
		title: string;
		desc: string;
		badge: string;
		provider: ProviderMode;
		prompt: string;
	}> = [
		{
			title: 'วิเคราะห์ร่วม 3 โมเดล (Consensus)',
			desc: 'Codex และ Local GPU เสนอแนวทาง สลับกันตรวจแล้วสังเคราะห์ทางออกที่ดีที่สุด',
			badge: 'Consensus',
			provider: 'consensus',
			prompt: 'ช่วยออกแบบสถาปัตยกรรมและแนวทางปรับปรุงระบบสำหรับ: '
		},
		{
			title: 'วิเคราะห์คลังโค้ด GitHub อัตโนมัติ',
			desc: 'ระบุลิงก์ GitHub เพื่อให้ระบบโคลนโค้ดและดึงโครงสร้างไฟล์ให้โมเดลตรวจสอบ',
			badge: 'GitHub',
			provider: 'deepseek',
			prompt: 'ช่วยวิเคราะห์โครงสร้างโปรเจกต์ จุดเด่น และสิ่งที่ควรปรับปรุงของ https://github.com/'
		},
		{
			title: 'สืบค้นข้อมูลจากเว็บสด',
			desc: 'ค้นหาข้อมูลล่าสุดจากอินเทอร์เน็ตและสรุปวิเคราะห์เป็นภาษาไทยที่อ่านง่าย',
			badge: 'Web Search',
			provider: 'deepseek',
			prompt: 'ช่วยค้นหาข้อมูลล่าสุดจากอินเทอร์เน็ตและสรุปประเด็นสำคัญเกี่ยวกับ: '
		},
		{
			title: 'ตรวจโค้ดและบั๊กแบบ Dual Compare',
			desc: 'รัน Codex และ DeepSeek พร้อมกันใน Git Worktree แยกกันเพื่อเทียบผลลัพธ์',
			badge: 'Dual',
			provider: 'both',
			prompt: 'ช่วยตรวจสอบหาบั๊ก ช่องโหว่ความปลอดภัย และแนวทางปรับปรุงโค้ดในโปรเจกต์นี้'
		}
	];
</script>

<div class="max-w-2xl mx-auto py-8 flex flex-col gap-7 animate-float-in">
	<div class="text-center space-y-2">
		<div class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-indigo-50 text-indigo-700 text-[11px] font-medium border border-indigo-100">
			<BridgeLogo class="size-3.5" />
			<span>Multi-Agent Workspace</span>
		</div>
		<h2 class="text-xl font-semibold text-slate-900 tracking-tight">วันนี้อยากให้ช่วยอะไรครับ?</h2>
		<p class="text-xs text-slate-500">เลือกเทมเพลตด้านล่าง หรือพิมพ์คำสั่งในช่อง Prompt ด้านบนได้เลย</p>
	</div>

	<div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
		{#each quickStarters as s (s.title)}
			<button
				type="button"
				onclick={() => onApplyStarter?.(s.prompt, s.provider)}
				class="tactile-btn group text-left p-4 rounded-2xl border border-slate-200/90 bg-white hover:border-indigo-300 hover:shadow-md hover:shadow-indigo-950/[0.04] transition-all cursor-pointer flex flex-col gap-2"
			>
				<div class="flex items-center justify-between">
					<span class="text-[10px] font-mono font-medium px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 group-hover:bg-indigo-50 group-hover:text-indigo-700 transition-colors">
						{s.badge}
					</span>
					<ArrowRight class="size-3.5 text-slate-300 group-hover:text-indigo-500 group-hover:translate-x-0.5 transition-all" />
				</div>
				<div class="text-[13px] font-semibold text-slate-800">{s.title}</div>
				<div class="text-xs text-slate-500 leading-relaxed">{s.desc}</div>
			</button>
		{/each}
	</div>

	{#if recentHistory.length > 0 && onSelectHistoryTask}
		<div class="space-y-2.5">
			<div class="flex items-center gap-1.5 text-xs font-medium text-slate-500">
				<Clock class="size-3.5" />
				<span>งานล่าสุด</span>
			</div>
			<div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
				{#each recentHistory.slice(0, 4) as item (item.id)}
					<button
						type="button"
						onclick={() => onSelectHistoryTask(item)}
						class="tactile-btn text-left p-3 rounded-xl border border-slate-200/80 bg-slate-50/50 hover:bg-white hover:border-slate-300 transition-all cursor-pointer flex flex-col gap-1"
					>
						<div class="text-xs font-medium text-slate-800 line-clamp-1">{item.prompt}</div>
						<div class="text-[10px] font-mono text-slate-400 flex items-center justify-between">
							<span>{item.provider}</span>
							<span>{fmtTokens(getNetTokens(item.tokens))} net</span>
						</div>
					</button>
				{/each}
			</div>
		</div>
	{/if}
</div>
