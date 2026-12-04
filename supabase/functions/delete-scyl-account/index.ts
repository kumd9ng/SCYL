import { createClient } from 'npm:@supabase/supabase-js@2.112.3';
import { createDeletionHandler, recentAuthentication, resolveDeletionOrigins } from './handler.mjs';

const url = Deno.env.get('SUPABASE_URL') ?? '';
const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const admin = url && key ? createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }) : null;
const origins = resolveDeletionOrigins((name: string) => Deno.env.get(name));

Deno.serve(createDeletionHandler({
  // Enable only after the shared-schema cascade/erasure behavior is audited.
  configured: Boolean(admin && origins.length && Deno.env.get('SCYL_SHARED_ACCOUNT_DELETION_ENABLED') === 'true'),
  origins,
  async authenticate(token: string) {
    const { data, error } = await admin!.auth.getUser(token);
    if (error || !data.user || data.user.is_anonymous) return null;
    const verified = await admin!.auth.getClaims(token);
    if (verified.error || verified.data?.claims.sub !== data.user.id) return null;
    return { id: data.user.id, authenticatedAt: recentAuthentication(verified.data.claims) };
  },
  async erase(id: string) {
    // Hard-delete the shared Auth identity. Existing FK cascades and profile
    // erasure triggers remove/redact linked data in the same DB transaction.
    // Storage ownership/FK failures must not be reported as successful erasure.
    const { error } = await admin!.auth.admin.deleteUser(id, false);
    if (error) throw new Error('ACCOUNT_ERASURE_FAILED');
  },
}));
