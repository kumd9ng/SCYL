import test from 'node:test';
import assert from 'node:assert/strict';
import { createAccountDeletionUi } from '../lib/account-deletion-ui.mjs';
import { ACCOUNT_DELETION_CONFIRMATION } from '../lib/shared-account.mjs';

const A = { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', email: 'a@example.test' };
const B = { id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', email: 'b@example.test' };
function deferred() { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; }
class Element {
  value = ''; checked = false; open = false; disabled = false; hidden = false; textContent = ''; events = new Map(); attributes = {};
  addEventListener(type, callback) { this.events.set(type, callback); }
  removeEventListener(type, callback) { if (this.events.get(type) === callback) this.events.delete(type); }
  setAttribute(name, value) { this.attributes[name] = value; }
  async emit(type) { return this.events.get(type)?.({ preventDefault() {} }); }
}
function fixture() {
  let state = { ready: true, busy: false, phase: 'signed-in', user: A }, deleted = 0;
  const calls = [], changes = [];
  const elements = Object.fromEntries(['details', 'form', 'email', 'confirm', 'password', 'reauthSection', 'reauthButton', 'submit', 'cancel', 'message'].map(name => [name, new Element()]));
  const account = {
    async deleteAccount(args) { calls.push(['delete', args]); return { ok: false, code: 'unavailable', message: '잠시 후 다시 시도해 주세요.' }; },
    async reauthenticateForDeletion(args) { calls.push(['reauth', args]); return { ok: true }; },
  };
  const ui = createAccountDeletionUi({ getAccount: () => account, getState: () => state, elements,
    onChange(value) { changes.push(value); ui.render({ allowed: Boolean(state.user) }); }, onDeleted() { deleted++; } });
  ui.render({ allowed: true });
  return { ui, elements, account, calls, changes, get deleted() { return deleted; },
    setState(next, { render = true } = {}) { state = { ...state, ...next }; if (render) ui.render({ allowed: Boolean(state.user) }); },
    async open() { elements.details.open = true; await elements.details.emit('toggle'); },
    async confirm() { elements.confirm.checked = true; await elements.confirm.emit('change'); },
  };
}

test('deletion requires an explicitly opened form and impact confirmation; email is not an editable login', async () => {
  const h = fixture();
  await h.elements.form.emit('submit'); assert.equal(h.calls.length, 0);
  await h.open(); assert.equal(h.elements.email.textContent, A.email);
  await h.elements.form.emit('submit'); assert.equal(h.calls.length, 0);
  await h.confirm(); await h.elements.form.emit('submit');
  assert.deepEqual(h.calls, [['delete', { expectedUserId: A.id, confirmation: ACCOUNT_DELETION_CONFIRMATION }]]);
  assert.equal(h.elements.confirm.checked, false);
  assert.equal(h.elements.message.attributes.role, 'alert'); h.ui.dispose();
});

test('reauthentication fixes the identity and clears the password without automatically deleting', async () => {
  const h = fixture();
  h.account.deleteAccount = async args => { h.calls.push(['delete', args]); return { ok: false, code: 'reauthentication_required' }; };
  await h.open(); await h.confirm(); await h.elements.form.emit('submit');
  assert.equal(h.elements.reauthSection.hidden, false); assert.equal(h.elements.submit.disabled, true);
  h.elements.password.value = 'synthetic-password'; await h.elements.password.emit('input');
  await h.elements.reauthButton.emit('click');
  assert.deepEqual(h.calls[1], ['reauth', { expectedUserId: A.id, password: 'synthetic-password' }]);
  assert.equal(h.elements.password.value, ''); assert.equal(h.elements.confirm.checked, false);
  assert.equal(h.elements.reauthSection.hidden, true); assert.equal(h.elements.submit.disabled, true);
  assert.equal(h.calls.filter(call => call[0] === 'delete').length, 1);
  await h.elements.form.emit('submit'); assert.equal(h.calls.length, 2); h.ui.dispose();
});

test('changed account invalidates old confirmation even before a subscription render', async () => {
  for (const render of [true, false]) {
    const h = fixture(); await h.open(); await h.confirm();
    h.setState({ user: B }, { render }); await h.elements.form.emit('submit');
    assert.equal(h.calls.length, 0); h.ui.dispose();
  }
});

test('a pending deletion cannot be duplicated, cancelled or hidden', async () => {
  const h = fixture(), held = deferred();
  h.account.deleteAccount = async args => { h.calls.push(['delete', args]); return held.promise; };
  await h.open(); await h.confirm(); const pending = h.elements.form.emit('submit');
  assert.equal(h.ui.isBusy(), true); await h.elements.form.emit('submit');
  await h.elements.cancel.emit('click'); h.elements.details.open = false; await h.elements.details.emit('toggle');
  assert.equal(h.calls.length, 1); assert.equal(h.elements.details.open, true);
  held.resolve({ ok: false, code: 'unavailable' }); await pending;
  assert.equal(h.ui.isBusy(), false); assert.equal(h.elements.confirm.checked, false); h.ui.dispose();
});

test('successful deletion still completes when auth signs out before the response', async () => {
  const h = fixture(), held = deferred();
  h.account.deleteAccount = async args => { h.calls.push(['delete', args]); return held.promise; };
  await h.open(); await h.confirm(); const pending = h.elements.form.emit('submit');
  h.setState({ phase: 'signed-out', user: null });
  held.resolve({ ok: true, deleted: true, scope: 'meow-and-scyl' }); await pending;
  assert.equal(h.deleted, 1); assert.equal(h.ui.isBusy(), false);
  assert.equal(h.elements.details.open, false); assert.ok(h.changes.some(value => value?.deleted)); h.ui.dispose();
});

test('a delayed result cannot clear a newly signed-in account or a disposed screen', async () => {
  for (const action of ['switch', 'dispose']) {
    const h = fixture(), held = deferred();
    h.account.deleteAccount = async () => held.promise;
    await h.open(); await h.confirm(); const pending = h.elements.form.emit('submit');
    if (action === 'switch') h.setState({ user: B }); else h.ui.dispose();
    held.resolve({ ok: true, deleted: true, scope: 'meow-and-scyl' }); await pending;
    assert.equal(h.deleted, 0); h.ui.dispose();
  }
});

test('changing identity during reauthentication discards confirmation and late results', async () => {
  const h = fixture(), held = deferred();
  h.account.deleteAccount = async () => ({ ok: false, code: 'reauthentication_required' });
  h.account.reauthenticateForDeletion = async args => { h.calls.push(['reauth', args]); return held.promise; };
  await h.open(); await h.confirm(); await h.elements.form.emit('submit');
  h.elements.password.value = 'synthetic-password';
  const pending = h.elements.reauthButton.emit('click');
  h.setState({ user: B }); held.resolve({ ok: true }); await pending;
  assert.equal(h.elements.password.value, ''); assert.equal(h.elements.confirm.checked, false);
  assert.equal(h.elements.details.open, false); assert.equal(h.deleted, 0); h.ui.dispose();
});

test('cancel and unknown deletion responses never claim successful removal', async () => {
  const h = fixture(); await h.open(); await h.confirm();
  h.elements.password.value = 'must-clear'; await h.elements.cancel.emit('click');
  assert.equal(h.elements.confirm.checked, false); assert.equal(h.elements.password.value, ''); assert.equal(h.elements.details.open, false);
  h.account.deleteAccount = async () => ({ ok: true });
  await h.open(); await h.confirm(); await h.elements.form.emit('submit');
  assert.equal(h.deleted, 0); assert.equal(h.elements.message.attributes.role, 'alert'); h.ui.dispose();
});

test('an email change before a delayed deletion response does not clear the new identity', async () => {
  const h = fixture(), held = deferred();
  h.account.deleteAccount = async () => held.promise;
  await h.open(); await h.confirm(); const pending = h.elements.form.emit('submit');
  h.setState({ user: { ...A, email: 'changed@example.test' } }, { render: false });
  held.resolve({ ok: true, deleted: true, scope: 'meow-and-scyl' }); await pending;
  assert.equal(h.deleted, 0); h.ui.dispose();
});

test('Enter during password reauthentication confirms identity without submitting deletion again', async () => {
  const h = fixture();
  h.account.deleteAccount = async args => { h.calls.push(['delete', args]); return { ok: false, code: 'reauthentication_required' }; };
  await h.open(); await h.confirm(); await h.elements.form.emit('submit');
  h.elements.password.value = 'synthetic-password';
  await h.elements.form.emit('submit');
  assert.deepEqual(h.calls.map(call => call[0]), ['delete', 'reauth']);
  assert.equal(h.elements.password.value, ''); assert.equal(h.elements.confirm.checked, false); h.ui.dispose();
});
