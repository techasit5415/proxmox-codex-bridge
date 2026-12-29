import { createHash, timingSafeEqual } from 'node:crypto';

export function keyDigest(key: string, configuredHash?: string): Buffer | null {
	if (configuredHash !== undefined) {
		const hex = configuredHash.trim();
		return /^[a-f0-9]{64}$/i.test(hex) ? Buffer.from(hex, 'hex') : null;
	}
	return key.trim() ? createHash('sha256').update(key.trim()).digest() : null;
}

export function checkAccess(request: Request, origin: string, digest: Buffer | null): Response | undefined {
	if (!digest) return Response.json({ error: 'Bridge authentication unavailable' }, { status: 503 });

	const auth = request.headers.get('authorization') ?? '';
	const basic = auth.startsWith('Basic ');
	let candidate: Buffer | undefined;
	if (auth.startsWith('Bearer ')) {
		candidate = Buffer.from(auth.slice(7));
	} else if (basic) {
		const encoded = auth.slice(6);
		const decoded = Buffer.from(encoded, 'base64');
		const prefix = Buffer.from('bridge:');
		if (decoded.toString('base64') === encoded && decoded.subarray(0, prefix.length).equals(prefix)) {
			candidate = decoded.subarray(prefix.length);
		}
	}

	if (candidate?.length && timingSafeEqual(createHash('sha256').update(candidate).digest(), digest)) {
		if (!basic) return;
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
