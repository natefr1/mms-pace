// Deployed to Supabase as the `signup` edge function (verify_jwt off: it's the public sign-up endpoint).
// Creates the auth user with the admin API, already confirmed, so usernames don't need a real inbox.
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  let body: any;
  try { body = await req.json(); } catch { return json({ error: 'Bad request' }, 400); }
  const u = String(body?.username ?? '').trim().toLowerCase();
  const p = String(body?.password ?? '');
  if (!/^[a-z0-9_.]{3,24}$/.test(u)) return json({ error: 'Username: 3-24 letters, numbers, _ or .' }, 400);
  if (p.length < 6 || p.length > 72) return json({ error: 'Password needs at least 6 characters.' }, 400);

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  });
  const { data: taken } = await admin.from('profiles').select('id').eq('username', u).maybeSingle();
  if (taken) return json({ error: 'That username is taken.' }, 409);

  const { error } = await admin.auth.admin.createUser({
    email: `${u}@users.mmspace.app`,
    password: p,
    email_confirm: true,
    user_metadata: { username: u },
  });
  if (error) return json({ error: error.message }, 400);
  return json({ ok: true });
});
