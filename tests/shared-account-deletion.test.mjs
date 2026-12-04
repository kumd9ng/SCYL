import test from 'node:test';
import assert from 'node:assert/strict';
import { createSharedAccount, ACCOUNT_DELETION_CONFIRMATION } from '../lib/shared-account.mjs';
import { createClient } from '@supabase/supabase-js';

const A = { id: '00000000-0000-4000-8000-000000000001', email: 'one@example.test' };
const B = { id: '00000000-0000-4000-8000-000000000002', email: 'two@example.test' };
const options = { expectedUserId: A.id, confirmation: ACCOUNT_DELETION_CONFIRMATION };
const tick = () => new Promise(resolve => setTimeout(resolve, 5));
const deferred = () => { let resolve; const promise = new Promise(yes => { resolve = yes; }); return { resolve, promise }; };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
const success = () => json({ code: 'ACCOUNT_DELETED', deleted: true, scope: 'meow-and-scyl' });

async function fixture() {
  let user = A, listener;
  const storage = new Map(), calls = [];
  storage.set('scyl-auth-v1', 'session-A');
  const auth = {
    onAuthStateChange(callback) { listener = callback; return { data: { subscription: { unsubscribe() {} } } }; },
    async getSession() { return { data: { session: user ? { user, access_token: 'pinned-token-' + user.id } : null } }; },
    async getUser() { return { data: { user } }; },
    async signInWithPassword(input) { calls.push(['reauth', input]); listener('SIGNED_IN', { user }); return { data: { user } }; },
    async signOut(input) { calls.push(['logout', input]); user = null; storage.delete('scyl-auth-v1'); listener('SIGNED_OUT', null); return {}; },
  };
  const transport = { send: async (url, init) => { calls.push(['delete', url, init]); return success(); } };
  const account = createSharedAccount({ url: 'https://test-project.supabase.co', key: 'sb_publishable_synthetic_public_key',
    storage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) },
    createClient: () => ({ auth, rpc: async () => ({ data: null }) }), fetch: (...args) => transport.send(...args) });
  await account.start();
  return { account, auth, storage, calls, transport, setUser: value => { user = value; }, emit: (...args) => listener(...args) };
}

test('현재 계정의 명시적 확인 후 검증한 토큰으로만 삭제하고 로그아웃한다', async () => {
  const f = await fixture();
  assert.deepEqual(await f.account.deleteAccount(options), { ok: true, deleted: true, scope: 'meow-and-scyl' });
  const [, url, init] = f.calls.find(call => call[0] === 'delete');
  assert.equal(url, 'https://test-project.supabase.co/functions/v1/delete-scyl-account');
  assert.equal(init.headers.Authorization, 'Bearer pinned-token-' + A.id);
  assert.deepEqual(JSON.parse(init.body), options);
  assert.equal(f.account.getState().phase, 'signed-out'); assert.equal(f.account.getState().user, null);
  assert.equal(f.storage.has('scyl-auth-v1'), false); f.account.dispose();
});

test('다른 계정 UI·확인 누락은 네트워크 삭제 전에 차단한다', async () => {
  const f = await fixture();
  for (const [input, code] of [[{}, 'account_changed'], [{ ...options, expectedUserId: B.id }, 'account_changed'], [{ expectedUserId: A.id }, 'invalid_confirmation']]) {
    assert.equal((await f.account.deleteAccount(input)).code, code);
  }
  assert.equal(f.calls.length, 0); f.account.dispose();
});

test('서버의 최근 인증 요구는 계정을 보존하고 비밀번호 재인증으로 연결한다', async () => {
  const f = await fixture(); f.transport.send = async () => json({ code: 'REAUTH_REQUIRED' }, 403);
  assert.equal((await f.account.deleteAccount(options)).code, 'reauthentication_required');
  assert.equal(f.account.getState().user.id, A.id);
  const result = await f.account.reauthenticateForDeletion({ expectedUserId: A.id, password: ' synthetic-password ' });
  assert.equal(result.ok, true);
  assert.deepEqual(f.calls, [['reauth', { email: A.email, password: ' synthetic-password ' }]]);
  assert.equal(f.account.getState().user.id, A.id);
  assert.equal(f.account.getState().busy, false); f.account.dispose();
});

test('재인증도 현재 계정에만 허용하며 비밀번호·서버 내부 오류는 상태에 남기지 않는다', async () => {
  const f = await fixture();
  assert.equal((await f.account.reauthenticateForDeletion({ expectedUserId: B.id, password: 'secret' })).code, 'account_changed');
  assert.equal((await f.account.reauthenticateForDeletion({ expectedUserId: A.id, password: '' })).code, 'invalid_password');
  f.auth.signInWithPassword = async () => ({ error: { code: 'invalid_credentials', message: 'SECRET_BACKEND' } });
  assert.equal((await f.account.reauthenticateForDeletion({ expectedUserId: A.id, password: 'SECRET_PASSWORD' })).code, 'invalid_password');
  assert.equal(JSON.stringify(f.account.getState()).includes('SECRET'), false); assert.equal(f.account.getState().user.id, A.id);
  assert.equal(f.calls.length, 0); f.account.dispose();
});

test('삭제 전에 저장 세션 또는 서버 계정이 바뀌면 어떤 계정도 삭제하지 않는다', async () => {
  for (const mode of ['storage', 'server']) {
    const f = await fixture();
    f.auth.getUser = async () => { if (mode === 'storage') f.storage.set('scyl-auth-v1', 'session-B'); return { data: { user: mode === 'server' ? B : A } }; };
    assert.equal((await f.account.deleteAccount(options)).code, 'account_changed');
    assert.equal(f.calls.some(call => call[0] === 'delete'), false); f.account.dispose();
  }
});

test('삭제 처리 중 중복 요청을 막고 다른 탭의 새 계정을 로그아웃시키지 않는다', async () => {
  const f = await fixture(), held = deferred(); f.transport.send = async () => held.promise;
  const pending = f.account.deleteAccount(options); await tick();
  assert.equal((await f.account.deleteAccount(options)).code, 'busy');
  f.storage.set('scyl-auth-v1', 'session-B'); f.setUser(B); held.resolve(success());
  assert.equal((await pending).code, 'account_changed');
  assert.equal(f.calls.some(call => call[0] === 'logout'), false); assert.equal(f.storage.get('scyl-auth-v1'), 'session-B');
  assert.equal(f.account.getState().user.id, B.id); f.account.dispose();
});

test('임의 성공 응답·설정 미완료·네트워크 실패는 삭제 성공으로 표시하지 않는다', async () => {
  for (const send of [async () => json({ ok: true }), async () => json({ code: 'DELETION_UNAVAILABLE' }, 503), async () => { throw new Error('SECRET'); }]) {
    const f = await fixture(); f.transport.send = send;
    assert.equal((await f.account.deleteAccount(options)).ok, false); assert.equal(f.account.getState().user.id, A.id);
    assert.equal(f.account.getState().busy, false); assert.equal(f.calls.some(call => call[0] === 'logout'), false);
    assert.equal(JSON.stringify(f.account.getState()).includes('SECRET'), false); f.account.dispose();
  }
});

test('컨트롤러 종료 후 늦게 온 삭제 응답은 현재 세션을 지우지 않는다', async () => {
  const f = await fixture(), held = deferred(); f.transport.send = async () => held.promise;
  const pending = f.account.deleteAccount(options); await tick(); f.account.dispose();
  f.storage.set('scyl-auth-v1', 'session-B'); held.resolve(success());
  assert.equal((await pending).code, 'cancelled'); assert.equal(f.storage.get('scyl-auth-v1'), 'session-B');
  assert.equal(f.calls.some(call => call[0] === 'logout'), false);
});

test('서버 삭제 성공 후 로그아웃 네트워크 오류는 성공을 뒤집지 않고 해당 세션만 정리한다', async () => {
  const f = await fixture(); f.auth.signOut = async () => { throw new Error('synthetic offline'); };
  assert.equal((await f.account.deleteAccount(options)).deleted, true);
  assert.equal(f.account.getState().phase, 'signed-out'); assert.equal(f.storage.has('scyl-auth-v1'), false);
  f.account.dispose();
});

test('삭제후 로그아웃 오류 중 새 계정이 저장되면 그 세션을 지우지 않는다', async () => {
  const f = await fixture(); f.auth.signOut = async () => { f.storage.set('scyl-auth-v1', 'session-B'); f.setUser(B); throw new Error('synthetic offline'); };
  assert.equal((await f.account.deleteAccount(options)).code, 'account_changed');
  assert.equal(f.storage.get('scyl-auth-v1'), 'session-B'); assert.equal(f.account.getState().user.id, B.id);
  f.account.dispose();
});

function session(user, suffix = 'old') {
  const expires = Math.floor(Date.now() / 1000) + 3600;
  const jwt = ['eyJhbGciOiJIUzI1NiJ9', Buffer.from(JSON.stringify({ sub: user.id, exp: expires })).toString('base64url'), 'synthetic'].join('.');
  return { access_token: jwt, refresh_token: `synthetic-${suffix}`, expires_in: 3600, expires_at: expires, token_type: 'bearer', user };
}

async function sdkFixture(handler) {
  const values = new Map([['scyl-auth-v1', JSON.stringify(session(A))]]), requests = [];
  const transport = async (input, init = {}) => {
    const url = new URL(input); assert.equal(url.origin, 'https://synthetic-deletion.supabase.co');
    requests.push(url.pathname);
    if (url.pathname === '/rest/v1/rpc/get_shared_profile') return json(null);
    return handler(url, init);
  };
  let client;
  const account = createSharedAccount({ url: 'https://synthetic-deletion.supabase.co', key: 'sb_publishable_synthetic_key', fetch: transport,
    storage: { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) },
    createClient(url, key, config) { client = createClient(url, key, { ...config, auth: { ...config.auth, autoRefreshToken: false }, global: { fetch: transport } }); return client; } });
  await account.start();
  return { account, values, requests, async close() { account.dispose(); await client.auth.dispose(); } };
}

test('실제 SDK 재인증은 현재 이메일로 새 세션을 저장하되 자동 삭제하지 않는다', async () => {
  const f = await sdkFixture(async (url, init) => {
    if (url.pathname === '/auth/v1/user') return json(A);
    assert.equal(url.pathname, '/auth/v1/token'); assert.equal(url.searchParams.get('grant_type'), 'password');
    const body = JSON.parse(init.body); assert.equal(body.email, A.email); assert.equal(body.password, 'synthetic-password');
    return json(session(A, 'reauthenticated'));
  });
  try {
    assert.equal((await f.account.reauthenticateForDeletion({ expectedUserId: A.id, password: 'synthetic-password' })).ok, true);
    assert.equal(f.account.getState().user.id, A.id);
    assert.equal(JSON.parse(f.values.get('scyl-auth-v1')).refresh_token, 'synthetic-reauthenticated');
    assert.equal(f.requests.some(path => path.includes('delete-scyl')), false);
  } finally { await f.close(); }
});

test('실제 SDK의 삭제된 계정 logout 404 응답에서도 저장 세션을 제거한다', async () => {
  let erased = false;
  const f = await sdkFixture(async url => {
    if (url.pathname === '/auth/v1/user') return json(A);
    if (url.pathname === '/functions/v1/delete-scyl-account') { erased = true; return success(); }
    assert.equal(url.pathname, '/auth/v1/logout'); assert.equal(erased, true);
    return json({ code: 'user_not_found' }, 404);
  });
  try {
    assert.equal((await f.account.deleteAccount(options)).ok, true);
    assert.equal(f.values.has('scyl-auth-v1'), false); assert.equal(f.account.getState().phase, 'signed-out');
  } finally { await f.close(); }
});

test('실제 SDK의 늦은 재인증 응답은 다른 탭의 새 회원 세션을 덮어쓰지 않는다', async () => {
  const entered = deferred(), release = deferred(); let switched = false;
  const f = await sdkFixture(async url => {
    if (url.pathname === '/auth/v1/user') return json(switched ? B : A);
    assert.equal(url.pathname, '/auth/v1/token'); entered.resolve(); return release.promise;
  });
  try {
    const pending = f.account.reauthenticateForDeletion({ expectedUserId: A.id, password: 'synthetic-password' }); await entered.promise;
    const replacement = JSON.stringify(session(B)); f.values.set('scyl-auth-v1', replacement); switched = true;
    release.resolve(json(session(A, 'late')));
    assert.equal((await pending).code, 'account_changed'); assert.equal(f.values.get('scyl-auth-v1'), replacement);
    assert.equal(f.account.getState().user.id, B.id); assert.equal(f.requests.some(path => path.includes('delete-scyl')), false);
  } finally { release.resolve(json(session(A))); await f.close(); }
});
