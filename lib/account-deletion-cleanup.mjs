/** Clear only SCYL-owned data after the server confirms account deletion. */
export async function clearDeletedAccountData({ window = globalThis.window,
  clearNativeCache = () => import('./native-export.mjs').then(module => module.clearNativeExportCache()) } = {}) {
  let complete = true;
  for (const [storage, keys] of [
    ['localStorage', ['scyl.session.v1', 'scyl.privacy.v1', 'scyl.last-email.v1']],
    ['sessionStorage', ['scyl.last-email.v1', 'scyl.password-setup.v1']],
  ]) {
    for (const key of keys) {
      try { window[storage].removeItem(key); } catch { complete = false; }
    }
  }
  if (window.Capacitor?.isNativePlatform?.()) {
    try { await clearNativeCache(); } catch { complete = false; }
  }
  return { complete };
}

export async function finishAccountDeletion() {
  const { complete } = await clearDeletedAccountData();
  // A full navigation releases decoded files, players and any in-memory lists.
  window.location.replace(`account-deletion.html?deleted=1${complete ? '' : '&local=failed'}`);
}
