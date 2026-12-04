import { ACCOUNT_DELETION_CONFIRMATION } from './shared-account.mjs';

/** Explicit account deletion UI; passwords and confirmation are never persisted. */
export function createAccountDeletionUi({ getAccount, getState, elements, onChange = () => {}, onDeleted = () => {} }) {
  const { details, form, email, confirm, password, reauthSection, reauthButton, submit, cancel, message } = elements;
  let owner = null, ownerEmail = '', epoch = 0, pending = '', needsReauth = false, disposed = false, available = false, externalBusy = false;
  let feedback = '', error = false;
  const identity = () => {
    const state = getState();
    return state?.phase === 'signed-in' && state.user ? state.user : null;
  };
  function reset({ close = true } = {}) {
    epoch++; owner = null; ownerEmail = ''; pending = ''; needsReauth = false;
    password.value = ''; confirm.checked = false; feedback = ''; error = false;
    if (close && details.open) details.open = false;
  }
  function readyOwner() {
    const state = getState(), current = identity();
    return !disposed && available && !externalBusy && !pending && details.open && state?.ready && !state.busy
      && current?.id === owner && current.email === ownerEmail;
  }
  function display() {
    const state = getState();
    const busy = Boolean(pending || externalBusy || state?.busy || !state?.ready);
    email.textContent = ownerEmail || identity()?.email || '';
    confirm.disabled = busy || needsReauth || !owner;
    password.disabled = busy || !needsReauth;
    password.required = needsReauth;
    reauthSection.hidden = !needsReauth;
    reauthButton.disabled = busy || !needsReauth || !password.value;
    reauthButton.textContent = pending === 'reauth' ? '본인 확인 중…' : '본인 확인';
    submit.disabled = busy || needsReauth || !confirm.checked || !owner;
    submit.textContent = pending === 'delete' ? '공통 계정 삭제 중…' : '공통 계정 영구 삭제';
    cancel.disabled = busy;
    message.textContent = feedback;
    message.setAttribute('role', error ? 'alert' : 'status');
  }
  function update() { display(); onChange(); }
  const toggle = () => {
    if (disposed) return;
    if (!details.open) {
      // Do not allow hiding a pending destructive request while it completes.
      if (pending) { details.open = true; return; }
      reset({ close: false }); display(); return;
    }
    const current = identity();
    if (!available || !current) { reset(); display(); return; }
    if (!owner) { owner = current.id; ownerEmail = current.email; confirm.checked = false; }
    display();
  };
  const input = () => display();
  const cancelAction = () => { if (!pending && !externalBusy) { reset(); display(); onChange({ cancelled: true }); } };
  const deletedResultCurrent = operation => !disposed && operation === epoch && (!identity() || (identity().id === owner && identity().email === ownerEmail));
  async function submitAction(event) {
    event.preventDefault();
    if (needsReauth) { await reauthAction(); return; }
    if (!readyOwner() || !confirm.checked || needsReauth || typeof getAccount()?.deleteAccount !== 'function') return;
    const expectedUserId = owner, expectedEmail = ownerEmail, operation = ++epoch;
    pending = 'delete'; feedback = ''; error = false; password.value = ''; update();
    try {
      const result = await getAccount().deleteAccount({ confirmation: ACCOUNT_DELETION_CONFIRMATION, expectedUserId });
      if (!deletedResultCurrent(operation)) return;
      confirm.checked = false;
      if (result?.ok && result.deleted === true && result.scope === 'meow-and-scyl') {
        // The backend has committed the deletion. Local cleanup failure must
        // never suggest retrying deletion or silently delete a newly signed-in user.
        let cleanupFailed = false;
        try { await onDeleted({ userId: expectedUserId, email: expectedEmail, result }); }
        catch { cleanupFailed = true; }
        if (!deletedResultCurrent(operation)) return;
        reset({ close: true }); display(); onChange({ deleted: true, cleanupFailed });
        return;
      }
      error = true;
      needsReauth = result?.code === 'reauthentication_required';
      feedback = needsReauth
        ? '계정을 삭제하려면 본인 확인이 필요합니다. 아래에 현재 비밀번호를 입력해 주세요. 확인 후 삭제 여부를 다시 선택합니다.'
        : result?.message || '계정을 삭제하지 못했습니다. 연결 상태를 확인하고 다시 시도해 주세요.';
    } catch {
      if (deletedResultCurrent(operation)) { error = true; feedback = '삭제 결과를 확인하지 못했습니다. 계정 상태를 다시 확인한 뒤 진행해 주세요.'; confirm.checked = false; }
    } finally {
      if (!disposed && operation === epoch) { pending = ''; password.value = ''; update(); }
    }
  }
  async function reauthAction() {
    if (!readyOwner() || !needsReauth || !password.value || typeof getAccount()?.reauthenticateForDeletion !== 'function') return;
    const expectedUserId = owner, operation = ++epoch, secret = password.value;
    password.value = ''; confirm.checked = false; pending = 'reauth'; feedback = ''; error = false; update();
    try {
      const result = await getAccount().reauthenticateForDeletion({ password: secret, expectedUserId });
      if (disposed || operation !== epoch || identity()?.id !== expectedUserId || identity()?.email !== ownerEmail) return;
      error = !result?.ok;
      needsReauth = !result?.ok;
      feedback = result?.ok
        ? '본인 확인을 마쳤습니다. 두 앱에서 삭제되는 내용을 다시 확인하고 삭제 확인란을 선택해 주세요.'
        : result?.message || '본인 확인을 완료하지 못했습니다. 현재 계정의 비밀번호를 확인해 주세요.';
    } catch {
      if (!disposed && operation === epoch && identity()?.id === expectedUserId) { error = true; feedback = '본인 확인을 완료하지 못했습니다. 다시 시도해 주세요.'; }
    } finally {
      if (!disposed && operation === epoch) { pending = ''; password.value = ''; update(); }
    }
  }
  details.addEventListener('toggle', toggle);
  form.addEventListener('submit', submitAction);
  confirm.addEventListener('change', input);
  password.addEventListener('input', input);
  reauthButton.addEventListener('click', reauthAction);
  cancel.addEventListener('click', cancelAction);
  return {
    isBusy: () => Boolean(pending),
    open() {
      if (disposed || !available || !identity()) return;
      details.open = true; toggle(); confirm.focus?.();
    },
    reset() { reset(); display(); },
    render({ allowed, busy = false } = {}) {
      available = Boolean(allowed); externalBusy = busy;
      const current = identity();
      // A successful deletion may sign out before its promise resolves. Keep
      // that one operation alive; any different signed-in user invalidates it.
      if (owner && ((current && (current.id !== owner || current.email !== ownerEmail)) || (!current && pending !== 'delete'))) reset();
      details.hidden = !available;
      if (!available && !pending) reset();
      display();
    },
    dispose() {
      disposed = true; reset();
      details.removeEventListener('toggle', toggle);
      form.removeEventListener('submit', submitAction);
      confirm.removeEventListener('change', input);
      password.removeEventListener('input', input);
      reauthButton.removeEventListener('click', reauthAction);
      cancel.removeEventListener('click', cancelAction);
    },
  };
}
