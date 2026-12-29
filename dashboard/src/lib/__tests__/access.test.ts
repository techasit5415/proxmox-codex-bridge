import { expect, it } from 'vitest';
import { checkAccess, keyDigest } from '../server/access';

const site = 'https://bridge.example';
const basic = 'Basic ' + Buffer.from('bridge:test-key').toString('base64');
function check(authorization: string, method = 'GET', origin?: string, key = 'test-key') {
	const headers = new Headers({ authorization });
	if (origin) headers.set('origin', origin);
	return checkAccess(new Request(site, { method, headers }), site, keyDigest(key));
}

it('fails closed without a configured key', () => {
	expect(check('Bearer test-key', 'GET', undefined, '  ')?.status).toBe(503);
});
it('requires valid credentials and challenges browser navigation', () => {
	for (const auth of ['', 'Bearer wrong', 'Basic invalid']) expect(check(auth)?.status).toBe(401);
	const request = new Request(site, { headers: { accept: 'text/html' } });
	expect(checkAccess(request, site, keyDigest('test-key'))?.headers.get('www-authenticate')).toMatch(/^Basic /);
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

it('uses only the configured hash and rejects invalid configuration', () => {
	const hex = '62af8704764faf8ea82fc61ce9c4c3908b6cb97d463a634e9e587d7c885db0ef';
	const verify = (authorization: string, hash = hex) =>
		checkAccess(new Request(site, { headers: { authorization } }), site, keyDigest('old', hash));
	expect(verify(basic)).toBeUndefined();
	expect(verify('Bearer test-key')).toBeUndefined();
	for (const auth of ['Bearer old', 'Bearer ' + hex, 'Basic ' + Buffer.from('other:test-key').toString('base64')]) {
		expect(verify(auth)?.status).toBe(401);
	}
	for (const hash of ['', 'invalid', 'z'.repeat(64)]) expect(verify('Bearer old', hash)?.status).toBe(503);
});
