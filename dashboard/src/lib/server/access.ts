import { timingSafeEqual } from 'node:crypto';

function matches(value: string, expected: string) {
	const actual = Buffer.from(value);
	const secret = Buffer.from(expected);
	return actual.length === secret.length && timingSafeEqual(actual, secret);
}

export function checkAccess(request: Request, origin: string, key: string): Response | undefined {
	if (!key.trim()) return Response.json({ error: 'Bridge authentication unavailable' }, { status: 503 });

	const auth = request.headers.get('authorization') ?? '';
	if (matches(auth, 'Bearer ' + key)) return;

	// Browser credentials are sent automatically, including on EventSource requests.
	if (matches(auth, 'Basic ' + Buffer.from('bridge:' + key).toString('base64'))) {
		const source = request.headers.get('origin');
		if ((source !== null || !['GET', 'HEAD'].includes(request.method)) && source !== origin) {
			return Response.json({ error: 'Forbidden origin' }, { status: 403 });
		}
		return;
	}

	const browser = request.headers.get('accept')?.includes('text/html');
	return Response.json({ error: 'Unauthorized' }, {
		status: 401,
		headers: { 'WWW-Authenticate': browser ? 'Basic realm="Bridge"' : 'Bearer' }
	});
}
