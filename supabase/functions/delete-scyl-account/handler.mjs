export const ACCOUNT_DELETION_CONFIRMATION = 'DELETE_MEOW_AND_SCYL_ACCOUNT';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const AUTH_METHODS = new Set(['password', 'otp', 'oauth', 'totp', 'sso/saml']);

// Only pass claims verified by the Auth server/SDK. Refresh/iat is not reauthentication.
export function recentAuthentication(claims) {
  if (!Array.isArray(claims?.amr)) return null;
  const timestamps = claims.amr.filter(item => item && AUTH_METHODS.has(item.method)
    && Number.isFinite(item.timestamp) && item.timestamp > 0).map(item => item.timestamp);
  return timestamps.length ? Math.max(...timestamps) : null;
}

export function resolveDeletionOrigins(read) {
  const values = (read('SCYL_ACCOUNT_DELETION_ORIGINS') ?? '').split(',').map(value => value.trim()).filter(Boolean);
  const origins = values.filter(value => {
    try { const url = new URL(value); return url.protocol === 'https:' && url.origin === value && !url.username && !url.password; }
    catch { return false; }
  });
  // Keep in sync with capacitor.config.json's server.hostname and schemes.
  if (read('SCYL_ACCOUNT_DELETION_NATIVE_ENABLED') === 'true') origins.push('capacitor://com.scyl.app', 'https://com.scyl.app');
  return [...new Set(origins)];
}

export function createDeletionHandler({ configured, origins, authenticate, erase, now = Date.now }) {
  return async request => {
    const origin = request.headers.get('origin'), allowed = origin !== null && origins.includes(origin);
    const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', Vary: 'Origin' };
    if (allowed) Object.assign(headers, { 'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Headers': 'authorization,apikey,content-type,x-client-info', 'Access-Control-Allow-Methods': 'POST,OPTIONS',
      'Access-Control-Expose-Headers': 'X-SCYL-Deletion-Configured', 'X-SCYL-Deletion-Configured': String(Boolean(configured)) });
    const reply = (status, code, extra = {}) => new Response(JSON.stringify({ code, ...extra }), { status, headers });
    if (!allowed) return reply(403, 'ORIGIN_DENIED');
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    if (request.method !== 'POST') return reply(405, 'METHOD_NOT_ALLOWED');
    if (!configured) return reply(503, 'DELETION_UNAVAILABLE');
    const token = request.headers.get('authorization')?.match(/^Bearer ([^\s]{20,4096})$/)?.[1];
    if (!token) return reply(401, 'AUTH_REQUIRED');
    if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') ?? '')) return reply(415, 'INVALID_REQUEST');
    if (Number(request.headers.get('content-length')) > 512) return reply(413, 'INVALID_REQUEST');
    try {
      const reader = request.body?.getReader();
      if (!reader) return reply(400, 'INVALID_REQUEST');
      let raw = '', size = 0;
      const decoder = new TextDecoder('utf-8', { fatal: true });
      try {
        while (true) {
          const { done, value } = await reader.read(); if (done) break;
          size += value.byteLength;
          if (size > 512) { await reader.cancel(); return reply(413, 'INVALID_REQUEST'); }
          raw += decoder.decode(value, { stream: true });
        }
        raw += decoder.decode();
      } finally { reader.releaseLock(); }
      let body;
      try { body = JSON.parse(raw); } catch { return reply(400, 'INVALID_REQUEST'); }
      if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length !== 2
        || body.confirmation !== ACCOUNT_DELETION_CONFIRMATION
        || typeof body.expectedUserId !== 'string' || !UUID.test(body.expectedUserId)) return reply(400, 'INVALID_REQUEST');
      const actor = await authenticate(token);
      if (!actor || !UUID.test(actor.id)) return reply(401, 'AUTH_REQUIRED');
      if (actor.id !== body.expectedUserId) return reply(403, 'ACCOUNT_CHANGED');
      const seconds = now() / 1000;
      if (!Number.isFinite(actor.authenticatedAt) || actor.authenticatedAt <= 0
        || actor.authenticatedAt > seconds + 30 || seconds - actor.authenticatedAt > 600) return reply(403, 'REAUTH_REQUIRED');
      // The only deletion target is the ID returned by verified authentication.
      await erase(actor.id);
      return reply(200, 'ACCOUNT_DELETED', { deleted: true, scope: 'meow-and-scyl' });
    } catch {
      // Never disclose account existence, provider errors, tokens, or database details.
      return reply(503, 'DELETION_UNCONFIRMED');
    }
  };
}
