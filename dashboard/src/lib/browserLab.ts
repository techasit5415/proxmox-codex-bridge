export type BrowserControl = {
	id: string;
	label: string;
	role: 'textbox' | 'button';
	value?: string;
};

export type BrowserAction =
	| { action: 'click'; target: string }
	| { action: 'type'; target: string; text: string }
	| { action: 'finish'; text: string };

export const BROWSER_LAB_MAX_STEPS = 7;
export const BROWSER_LAB_MODEL = 'qwen2.5-coder:14b';

export function validateBrowserAction(value: unknown, controls: BrowserControl[]): BrowserAction | null {
	if (!value || typeof value !== 'object') return null;
	const { action, target, text } = value as Record<string, unknown>;
	if (action === 'finish' && typeof text === 'string' && text.trim() && text.length <= 1000) return { action, text };
	const control = controls.find((item) => item.id === target);
	if (!control) return null;
	if (action === 'click' && control.role === 'button') return { action, target: control.id };
	if (action === 'type' && control.role === 'textbox' && typeof text === 'string' && text.length <= 80) {
		return { action, target: control.id, text };
	}
	return null;
}
