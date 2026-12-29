import type { Handle } from '@sveltejs/kit/hooks';
import { checkAccess, keyDigest } from '$lib/server/access';
import { startTaskWorker } from '$lib/queue';
import { startScheduler } from '$lib/scheduler';

// Start Redis background task worker & Cron Agent Scheduler
startTaskWorker();
startScheduler();

const digest = keyDigest(process.env.BRIDGE_API_KEY ?? '', process.env.BRIDGE_API_KEY_HASH);

if (!digest) console.error('[Security] Missing or invalid bridge credentials. Dashboard and API disabled.');

export const handle: Handle = ({ event, resolve }) => {
	if (event.url.pathname === '/favicon.ico') return new Response(null, { status: 204 });
	return checkAccess(event.request, event.url.origin, digest) ?? resolve(event);
};

export const handleError = ({ error, event, status, message }: { error: any; event: any; status: number; message: string }) => {
	if (event?.url?.pathname === '/favicon.ico') {
		return { message: 'Not found' };
	}
	console.error(`[SSR Server Error ${status}] on ${event?.url?.pathname}:`, error);
	return {
		message: message || 'Internal Server Error'
	};
};
