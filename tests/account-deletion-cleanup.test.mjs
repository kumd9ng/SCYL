import test from 'node:test';
import assert from 'node:assert/strict';
import { clearDeletedAccountData } from '../lib/account-deletion-cleanup.mjs';

function storage(entries = {}) {
  const values = new Map(Object.entries(entries));
  return { values, removeItem: key => values.delete(key) };
}

test('deletion cleanup removes SCYL data while preserving other applications and native cache handling', async () => {
  const localStorage = storage({ 'scyl.session.v1': '{}', 'scyl.last-email.v1': 'test@example.test', 'meow.profile': 'preserve' });
  const sessionStorage = storage({ 'scyl.password-setup.v1': 'pending', unrelated: 'preserve' });
  let cleared = 0;
  const result = await clearDeletedAccountData({ window: { localStorage, sessionStorage, Capacitor: { isNativePlatform: () => true } },
    clearNativeCache: async () => { cleared++; } });
  assert.equal(result.complete, true);
  assert.deepEqual([...localStorage.values.keys()], ['meow.profile']);
  assert.deepEqual([...sessionStorage.values.keys()], ['unrelated']);
  assert.equal(cleared, 1);
});

test('unavailable storage cannot prevent the other cleanup steps or hide incomplete cleanup', async () => {
  const sessionStorage = storage({ 'scyl.password-setup.v1': 'pending' });
  let cleared = false;
  const window = { get localStorage() { throw Error('blocked'); }, sessionStorage, Capacitor: { isNativePlatform: () => true } };
  const result = await clearDeletedAccountData({ window, clearNativeCache: async () => { cleared = true; throw Error('blocked'); } });
  assert.equal(result.complete, false);
  assert.equal(sessionStorage.values.size, 0);
  assert.equal(cleared, true);
});
