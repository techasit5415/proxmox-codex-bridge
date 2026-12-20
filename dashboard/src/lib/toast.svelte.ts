export type ToastKind = 'success' | 'error' | 'info' | 'warning';

export interface ToastItem {
	id: string;
	kind: ToastKind;
	title: string;
	detail?: string;
	durationMs: number;
}

class ToastStore {
	items = $state<ToastItem[]>([]);

	push(kind: ToastKind, title: string, detail?: string, durationMs = 3600) {
		const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
		this.items = [...this.items.slice(-4), { id, kind, title, detail, durationMs }];
		if (durationMs > 0) {
			setTimeout(() => this.dismiss(id), durationMs);
		}
		return id;
	}

	success(title: string, detail?: string) {
		return this.push('success', title, detail, 3400);
	}

	error(title: string, detail?: string) {
		return this.push('error', title, detail, 5200);
	}

	info(title: string, detail?: string) {
		return this.push('info', title, detail, 3200);
	}

	warning(title: string, detail?: string) {
		return this.push('warning', title, detail, 4200);
	}

	dismiss(id: string) {
		this.items = this.items.filter((t) => t.id !== id);
	}
}

export const toast = new ToastStore();
