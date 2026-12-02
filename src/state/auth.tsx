import type { Session } from '@supabase/supabase-js';
import React, { createContext, useContext, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { cleanUser, online, supa, userEmail } from '../lib/supa';

export type Profile = { id: string; username: string };

type Auth = {
  online: boolean;
  ready: boolean;
  session: Session | null;
  profile: Profile | null;
  signIn: (user: string, pass: string) => Promise<string | null>; // returns error text
  signUp: (user: string, pass: string) => Promise<string | null>;
  signOut: () => Promise<void>;
  skip: () => void; // use offline
  skipped: boolean;
};

const Ctx = createContext<Auth | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(!online);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [skipped, setSkipped] = useState(false);

  useEffect(() => {
    if (!supa) return;
    supa.auth.getSession().then(({ data }) => { setSession(data.session); setReady(true); });
    const { data: sub } = supa.auth.onAuthStateChange((_e, s) => setSession(s));
    // keep tokens fresh only while the app is in the foreground
    const app = AppState.addEventListener('change', (st) => {
      if (st === 'active') supa!.auth.startAutoRefresh();
      else supa!.auth.stopAutoRefresh();
    });
    return () => { sub.subscription.unsubscribe(); app.remove(); };
  }, []);

  useEffect(() => {
    if (!supa || !session) { setProfile(null); return; }
    supa.from('profiles').select('id, username').eq('id', session.user.id).maybeSingle()
      .then(({ data }) => setProfile(data ?? { id: session.user.id, username: session.user.user_metadata?.username ?? 'driver' }));
  }, [session?.user.id]);

  const check = (user: string, pass: string) => {
    const u = cleanUser(user);
    if (u.length < 3) return 'Username needs at least 3 letters or numbers.';
    if (pass.length < 6) return 'Password needs at least 6 characters.';
    return null;
  };

  const value: Auth = {
    online, ready, session, profile, skipped,
    skip: () => setSkipped(true),
    signIn: async (user, pass) => {
      if (!supa) return 'Online features are not set up in this build.';
      const bad = check(user, pass);
      if (bad) return bad;
      const { error } = await supa.auth.signInWithPassword({ email: userEmail(user), password: pass });
      return error ? (error.message.includes('Invalid') ? 'Wrong username or password.' : error.message) : null;
    },
    signUp: async (user, pass) => {
      if (!supa) return 'Online features are not set up in this build.';
      const bad = check(user, pass);
      if (bad) return bad;
      const u = cleanUser(user);
      const { data: taken } = await supa.rpc('username_taken', { u });
      if (taken) return 'That username is taken.';
      const { error } = await supa.auth.signUp({ email: userEmail(u), password: pass, options: { data: { username: u } } });
      if (error) return error.message;
      const { error: e2 } = await supa.auth.signInWithPassword({ email: userEmail(u), password: pass });
      if (e2?.message.toLowerCase().includes('confirm')) return 'Account made, but the server wants email confirmation. Turn off "Confirm email" in Supabase → Authentication.';
      return e2 ? e2.message : null;
    },
    signOut: async () => { await supa?.auth.signOut(); setSkipped(false); },
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const a = useContext(Ctx);
  if (!a) throw new Error('useAuth outside provider');
  return a;
}
