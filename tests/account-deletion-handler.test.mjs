import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createDeletionHandler, recentAuthentication, resolveDeletionOrigins, ACCOUNT_DELETION_CONFIRMATION } from '../supabase/functions/delete-scyl-account/handler.mjs';
import { ACCOUNT_DELETION_CONFIRMATION as CLIENT_CONFIRMATION } from '../lib/shared-account.mjs';

const A = '00000000-0000-4000-8000-000000000001', B = '00000000-0000-4000-8000-000000000002';
const origin = 'https://scyl.example.test', token = 'synthetic-token-not-a-credential', now = 1_800_000_000_000;
function fixture(overrides = {}) {
  const erased = [], authenticated = [];
  const handler = createDeletionHandler({ configured: true, origins: [origin], now: () => now,
    authenticate: async value => { authenticated.push(value); return { id: A, authenticatedAt: now / 1000 - 10 }; },
    erase: async id => { erased.push(id); }, ...overrides });
  const request = ({ method = 'POST', headers = {}, body = { confirmation: ACCOUNT_DELETION_CONFIRMATION, expectedUserId: A }, raw } = {}) => handler(new Request(origin + '/delete', {
    method, headers: { origin, authorization: 'Bearer ' + token, 'content-type': 'application/json', ...headers },
    ...(['GET', 'OPTIONS'].includes(method) ? {} : { body: raw ?? JSON.stringify(body) }),
  }));
  return { request, erased, authenticated };
}

test('명시 확인한 본인 계정만 서버 인증 ID로 삭제한다', async () => {
  assert.equal(CLIENT_CONFIRMATION, ACCOUNT_DELETION_CONFIRMATION);
  const f = fixture(), response = await f.request();
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { code: 'ACCOUNT_DELETED', deleted: true, scope: 'meow-and-scyl' });
  assert.deepEqual(f.erased, [A]); assert.deepEqual(f.authenticated, [token]);
  assert.equal(response.headers.get('cache-control'), 'no-store');
});

test('다른 ID, 임의 관리자 ID, 확인문구 누락·다른 범위는 삭제하지 않는다', async () => {
  for (const [body, status] of [
    [{ confirmation: ACCOUNT_DELETION_CONFIRMATION, expectedUserId: B }, 403],
    [{ expectedUserId: A }, 400],
    [{ confirmation: 'DELETE_MY_MEOW_DATA', expectedUserId: A }, 400],
    [{ confirmation: ACCOUNT_DELETION_CONFIRMATION, expectedUserId: A, userId: B }, 400],
    [{ confirmation: ACCOUNT_DELETION_CONFIRMATION, expectedUserId: null }, 400],
    [[], 400], [null, 400],
  ]) {
    const f = fixture(), response = await f.request({ body });
    assert.equal(response.status, status); assert.deepEqual(f.erased, []);
  }
});

test('서버가 인증하지 못한 Bearer는 사용자 존재 정보를 노출하지 않는다', async () => {
  for (const actor of [null, { id: 'forged', authenticatedAt: now / 1000 }]) {
    const f = fixture({ authenticate: async () => actor }), response = await f.request();
    assert.equal(response.status, 401); assert.deepEqual(await response.json(), { code: 'AUTH_REQUIRED' }); assert.deepEqual(f.erased, []);
  }
  const f = fixture(); assert.equal((await f.request({ headers: { authorization: '' } })).status, 401);
  assert.deepEqual(f.authenticated, []);
});

test('최근 본인 확인 10분 한계와 미래·없는·비정상 AMR은 서버에서 판정한다', async () => {
  for (const authenticatedAt of [null, undefined, NaN, Infinity, now / 1000 - 601, now / 1000 + 31]) {
    const f = fixture({ authenticate: async () => ({ id: A, authenticatedAt }) }), response = await f.request();
    assert.equal(response.status, 403); assert.equal((await response.json()).code, 'REAUTH_REQUIRED'); assert.deepEqual(f.erased, []);
  }
  const boundary = fixture({ authenticate: async () => ({ id: A, authenticatedAt: now / 1000 - 600 }) });
  assert.equal((await boundary.request()).status, 200);
  assert.equal(recentAuthentication({ iat: now / 1000 }), null);
  assert.equal(recentAuthentication({ amr: [{ method: 'token_refresh', timestamp: now / 1000 }] }), null);
  assert.equal(recentAuthentication({ amr: [null, { method: 'otp', timestamp: 20 }, { method: 'password', timestamp: 10 }] }), 20);
  assert.equal(recentAuthentication({ amr: [{ method: 'password', timestamp: '20' }] }), null);
});

test('설정 누락·허용하지 않은 Origin·메서드·본문 크기는 삭제 전 차단한다', async () => {
  const off = fixture({ configured: false });
  assert.equal((await off.request()).status, 503); assert.deepEqual(off.authenticated, []);
  const options = await off.request({ method: 'OPTIONS' });
  assert.equal(options.status, 204); assert.equal(options.headers.get('x-scyl-deletion-configured'), 'false');
  const on = fixture(); assert.equal((await on.request({ method: 'OPTIONS' })).headers.get('x-scyl-deletion-configured'), 'true');
  for (const options of [
    { headers: { origin: 'https://attacker.test' } }, { headers: { origin: 'null' } }, { headers: { origin: '' } },
    { method: 'GET' }, { headers: { 'content-type': 'text/plain' } }, { headers: { 'content-type': 'application/json-evil' } },
    { raw: 'a'.repeat(513) }, { headers: { 'content-length': '999' } }, { raw: '{' },
  ]) {
    const f = fixture(), response = await f.request(options);
    assert.ok(response.status >= 400); assert.deepEqual(f.erased, []);
  }
});

test('허용 Origin은 정확한 HTTPS origin 및 명시적으로 활성화한 네이티브만 받는다', () => {
  const values = { SCYL_ACCOUNT_DELETION_ORIGINS: 'https://app.test,https://app.test/,http://app.test,*,https://name:secret@app.test,https://app.test' };
  assert.deepEqual(resolveDeletionOrigins(name => values[name]), ['https://app.test']);
  values.SCYL_ACCOUNT_DELETION_NATIVE_ENABLED = 'true';
  assert.deepEqual(resolveDeletionOrigins(name => values[name]), ['https://app.test', 'capacitor://com.scyl.app', 'https://com.scyl.app']);
  assert.deepEqual(resolveDeletionOrigins(() => undefined), []);
});

test('현재 Capacitor 설정의 iOS·Android Origin으로 설치 앱 삭제 요청을 허용한다', async () => {
  const config = JSON.parse(await readFile(new URL('../capacitor.config.json', import.meta.url), 'utf8'));
  const origins = resolveDeletionOrigins(name => name === 'SCYL_ACCOUNT_DELETION_NATIVE_ENABLED' ? 'true' : undefined);
  for (const scheme of [config.server.iosScheme, config.server.androidScheme]) {
    const nativeOrigin = `${scheme}://${config.server.hostname}`;
    const f = fixture({ origins }), response = await f.request({ headers: { origin: nativeOrigin } });
    assert.equal(response.status, 200); assert.equal(response.headers.get('access-control-allow-origin'), nativeOrigin);
  }
});

test('삭제 서버 실패는 성공으로 표시하거나 내부 정보로 계정을 열거하지 않는다', async () => {
  const f = fixture({ erase: async () => { throw new Error('SECRET_DATABASE_USER_DETAIL'); } });
  const response = await f.request();
  assert.equal(response.status, 503); assert.deepEqual(await response.json(), { code: 'DELETION_UNCONFIRMED' });
});
