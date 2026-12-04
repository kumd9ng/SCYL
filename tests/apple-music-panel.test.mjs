import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { createAppleMusicAccount } from '../lib/apple-music-account.mjs';

// Run the real panel handlers and account adapter; only the DOM and Apple SDK
// are synthetic. No developer credentials, network calls, or real login occur.
const source = (await readFile(new URL('../lib/apple-music-panel.mjs', import.meta.url), 'utf8'))
  .replace(/^import .*;\r?\n/gm, '').replace('export function mountAppleMusicPanel', 'function mountAppleMusicPanel');
const flush = () => new Promise(resolve => setImmediate(resolve));
class Element {
  disabled = false; hidden = false; textContent = ''; value = ''; events = new Map(); children = new Map();
  classList = { add() {}, toggle() {} };
  querySelector(selector) { if (!this.children.has(selector)) this.children.set(selector, new Element()); return this.children.get(selector); }
  addEventListener(name, listener) { this.events.set(name, listener); }
  removeEventListener(name) { this.events.delete(name); }
  click() { if (!this.disabled) return this.events.get('click')?.({ currentTarget: this }); }
  replaceChildren() {}
  removeAttribute() {}
}
function fixture({ configured = true, failures = 0 } = {}) {
  const calls = { configure: 0, authorize: 0 };
  let finishAuthorization;
  const music = {
    isAuthorized: false, isPlaying: false, api: { music() {} },
    authorize() { calls.authorize++; return new Promise(resolve => { finishAuthorization = () => { music.isAuthorized = true; resolve('synthetic-user-token'); }; }); },
    unauthorize() { music.isAuthorized = false; }, pause() {}, addEventListener() {}, removeEventListener() {},
  };
  const win = { clearTimeout, addEventListener() {}, removeEventListener() {}, MusicKit: {
    async configure() { if (++calls.configure <= failures) throw new Error('synthetic preparation failure'); return music; },
  } };
  const doc = { defaultView: win, addEventListener() {}, removeEventListener() {} };
  const root = new Element(); root.ownerDocument = doc;
  const sandbox = { AbortController, createAppleMusicAccount: options => createAppleMusicAccount({ ...options,
    config: configured ? { developerToken: 'synthetic-developer-token' } : null, window: win, document: doc }) };
  vm.runInNewContext(source + '\nglobalThis.mount = mountAppleMusicPanel;', sandbox, { filename: 'apple-music-panel.mjs' });
  const panel = sandbox.mount({ root, canUse: () => true });
  return { panel, calls, login: root.querySelector('.apple-music-login'), status: root.querySelector('.apple-music-account-status'),
    finishAuthorization: () => finishAuthorization() };
}

test('연속 준비 실패 후에도 로그인 버튼으로 재시도하고 준비 완료 뒤 새 클릭으로만 인증한다', async t => {
  const h = fixture({ failures: 3 }); t.after(() => h.panel.destroy());
  h.panel.activate(); assert.equal(h.login.disabled, true); await flush();
  assert.equal(h.calls.configure, 1); assert.equal(h.login.disabled, false);
  for (let attempt = 2; attempt <= 3; attempt++) {
    const retry = h.login.click(); assert.equal(h.login.disabled, true);
    await retry;
    assert.equal(h.calls.configure, attempt);
    assert.equal(h.login.disabled, false, '준비 실패 뒤에도 다음 재시도 클릭을 허용해야 합니다.');
    assert.equal(h.calls.authorize, 0);
  }
  await h.login.click();
  assert.equal(h.calls.configure, 4); assert.equal(h.login.disabled, false); assert.equal(h.calls.authorize, 0);
  const authorization = h.login.click();
  assert.equal(h.calls.authorize, 1, 'SDK 인증은 사용자 클릭 안에서 즉시 시작해야 합니다.');
  assert.equal(h.login.disabled, true);
  h.finishAuthorization(); await authorization;
  assert.equal(h.login.textContent, 'Apple Music 연결됨'); assert.equal(h.login.disabled, true);
});

test('개발자 토큰 미설정 상태는 준비 실패와 구분해 SDK와 로그인 버튼을 활성화하지 않는다', async t => {
  const h = fixture({ configured: false }); t.after(() => h.panel.destroy());
  h.panel.activate(); await flush(); await h.login.click();
  assert.equal(h.login.disabled, true); assert.equal(h.calls.configure, 0); assert.equal(h.calls.authorize, 0);
  assert.match(h.status.textContent, /계정 연결 준비 중/);
});
