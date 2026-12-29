import { expect, it } from 'vitest';
import { checkAccess } from '../server/access';

const site = 'https://bridge.example';
const basic = 'Basic ' + Buffer.from('bridge:test-key').toString('base64');
function check(authorization: string, method = 'GET', origin?: string, key = 'test-key') {
	const headers = new Headers({ authorization });
	if (origin) headers.set('origin', origin);
	return checkAccess(new Request(site, { method, headers }), site, key);
}

it('fails closed without a configured key', () => {
	expect(check('Bearer test-key', 'GET', undefined, '  ')?.status).toBe(503);
});
it('requires valid credentials and challenges browser navigation', () => {
	for (const auth of ['', 'Bearer wrong', 'Basic invalid']) expect(check(auth)?.status).toBe(401);
	const request = new Request(site, { headers: { accept: 'text/html' } });
	expect(checkAccess(request, site, 'test-key')?.headers.get('www-authenticate')).toMatch(/^Basic /);
});
it('supports agent requests and authenticated browser reads', () => {
	expect(check('Bearer test-key', 'POST')).toBeUndefined();
	expect(check(basic)).toBeUndefined();
});
it('requires a matching origin for browser writes', () => {
	expect(check(basic, 'POST', site)).toBeUndefined();
	for (const origin of [undefined, 'null', 'https://other.example']) {
		expect(check(basic, 'POST', origin)?.status).toBe(403);
	}
});
