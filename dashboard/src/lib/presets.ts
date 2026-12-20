export interface PromptPreset {
	id: string;
	slash: string;
	title: string;
	description: string;
	template: string;
	isBuiltin?: boolean;
}

export const BUILTIN_PRESETS: PromptPreset[] = [
	{
		id: 'review',
		slash: '/review',
		title: 'Code Review (โหดๆ)',
		description: 'ตรวจ Bug, Security, Performance และ Edge cases ใน Workspace',
		template:
			'ช่วยตรวจโค้ดใน Workspace นี้แบบละเอียด เน้น: 1) Bugs & Logic errors 2) Security vulnerabilities 3) Performance bottlenecks 4) Edge cases พร้อมเสนอวิธีแก้ที่ตรงจุดเป็นข้อๆ: ',
		isBuiltin: true
	},
	{
		id: 'fix',
		slash: '/fix',
		title: 'Debug & Fix Error',
		description: 'หา Root Cause และลงมือแก้บั๊กพร้อมรันเทสยืนยัน',
		template:
			'ช่วยวิเคราะห์ Root Cause ของปัญหานี้ แล้วลงมือแก้โค้ดให้เรียบร้อยพร้อมรัน test / typecheck ยืนยันผล: ',
		isBuiltin: true
	},
	{
		id: 'gen-img',
		slash: '/gen-img',
		title: 'สร้างภาพด้วย AI (image_gen)',
		description: 'สั่ง Codex ใช้ built-in image_gen สร้างภาพคุณภาพสูง',
		template:
			'ใช้ built-in image_gen สร้างภาพคุณภาพสูง รายละเอียดคมชัด ตามโจทย์นี้: ',
		isBuiltin: true
	},
	{
		id: 'html',
		slash: '/html',
		title: 'สร้างเว็บ/เกม HTML พร้อม Preview',
		description: 'สร้างไฟล์ index.html เดียวที่เปิดเล่น/Preview ได้ทันที',
		template:
			'สร้างเว็บแอป/เกมที่ใช้งานได้จริงแบบสมบูรณ์ สวยงาม responsive เป็นไฟล์ index.html ใน workspace นี้ (ใส่ CSS/JS ให้ครบพร้อมเปิด Preview ได้ทันที): ',
		isBuiltin: true
	},
	{
		id: 'explain',
		slash: '/explain',
		title: 'อธิบายสถาปัตยกรรมโค้ด',
		description: 'สรุปโครงสร้างไฟล์และ Data Flow เป็นภาษาไทยเข้าใจง่าย',
		template:
			'ช่วยอธิบายโครงสร้างโปรเจกต์ ไฟล์สำคัญ และ Data Flow ของโค้ดใน Workspace นี้เป็นภาษาไทยแบบเข้าใจง่าย: ',
		isBuiltin: true
	},
	{
		id: 'test',
		slash: '/test',
		title: 'เขียน Unit Tests',
		description: 'เพิ่ม Unit Tests ครอบคลุม Happy path และ Edge cases',
		template:
			'ช่วยเขียน Unit Tests ที่ครอบคลุมทั้ง Happy Path และ Edge Cases สำหรับโมดูลต่อไปนี้ แล้วรันเทสให้ผ่าน: ',
		isBuiltin: true
	},
	{
		id: 'commit',
		slash: '/commit',
		title: 'สรุป Diff & Commit Message',
		description: 'อ่าน git diff แล้วเขียน Conventional Commit Message',
		template:
			'ช่วยดู git diff ล่าสุดใน Workspace นี้ สรุปการเปลี่ยนแปลงเป็นภาษาไทยสั้นๆ และแนะนำ Conventional Commit Message ที่เหมาะสม',
		isBuiltin: true
	},
	{
		id: 'pc',
		slash: '/pc',
		title: 'รันคำสั่งบน Windows PC',
		description: 'ส่งคำสั่ง PowerShell ไปรันบนคอมพิวเตอร์ส่วนตัวผ่าน Local Agent',
		template: '/pc ',
		isBuiltin: true
	}
];

const STORAGE_KEY = 'pve_bridge_custom_presets_v1';

export function loadCustomPresets(): PromptPreset[] {
	if (typeof window === 'undefined') return [];
	try {
		const raw = window.localStorage.getItem(STORAGE_KEY);
		if (!raw) return [];
		const parsed = JSON.parse(raw);
		return Array.isArray(parsed) ? parsed : [];
	} catch {
		return [];
	}
}

export function saveCustomPresets(presets: PromptPreset[]): void {
	if (typeof window === 'undefined') return;
	try {
		window.localStorage.setItem(STORAGE_KEY, JSON.stringify(presets));
	} catch {}
}
