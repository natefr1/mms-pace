// Friends, shared tracks + leaderboards, and chat, on Supabase (row-level security does the privacy).
import type { RealtimeChannel } from '@supabase/supabase-js';
import type { Run, Track } from '../state/store';
import { LngLat, resample } from './geo';
import { supa } from './supa';

export type Friend = { id: string; username: string; status: 'accepted' | 'incoming' | 'outgoing'; friendshipId: number };
export type Msg = {
  id: number; sender: string; recipient: string; body: string;
  kind: 'text' | 'track' | 'trip' | 'clip'; payload: any; created_at: string;
};

const need = () => { if (!supa) throw new Error('Offline build'); return supa; };
const ok = (r: { data: any; error: any }): any => { if (r.error) throw new Error(r.error.message); return r.data ?? []; };

/* ---------------- friends ---------------- */

export async function listFriends(me: string): Promise<Friend[]> {
  const s = need();
  const rows: any[] = ok(await s.from('friendships')
    .select('id, requester, addressee, status, req:profiles!friendships_requester_fkey(username), add:profiles!friendships_addressee_fkey(username)')
    .or(`requester.eq.${me},addressee.eq.${me}`));
  return rows.map((r) => {
    const mine = r.requester === me;
    return {
      id: mine ? r.addressee : r.requester,
      username: mine ? r.add?.username : r.req?.username,
      status: r.status === 'accepted' ? 'accepted' : mine ? 'outgoing' : 'incoming',
      friendshipId: r.id,
    } as Friend;
  });
}

export async function addFriend(username: string) {
  const s = need();
  const u = username.trim().toLowerCase();
  const pr = await s.from('profiles').select('id').eq('username', u).maybeSingle();
  if (pr.error) throw new Error(pr.error.message);
  const prof = pr.data;
  if (!prof) throw new Error(`No driver named "${u}"`);
  ok(await s.from('friendships').insert({ addressee: prof.id }));
}

export async function answerFriend(friendshipId: number, accept: boolean) {
  const s = need();
  if (accept) ok(await s.from('friendships').update({ status: 'accepted' }).eq('id', friendshipId));
  else ok(await s.from('friendships').delete().eq('id', friendshipId));
}

/* ---------------- tracks + runs ---------------- */

export async function shareTrack(t: Track) {
  const s = need();
  const pts = resample(t.pts.map((p) => [p[0], p[1]] as LngLat), 8).pts
    .map(([x, y]) => [Math.round(x * 1e6) / 1e6, Math.round(y * 1e6) / 1e6]);
  ok(await s.from('tracks').upsert({ id: t.id, name: t.name, meters: t.meters, pts, lap: !!t.lap }));
}

export async function unshareTrack(id: string) {
  ok(await need().from('tracks').delete().eq('id', id));
}

export async function pullTracks(): Promise<Track[]> {
  const rows: any[] = ok(await need().from('tracks')
    .select('id, name, meters, pts, lap, created_at, owner, profiles(username)')
    .order('created_at', { ascending: false }));
  return rows.map((r) => ({
    id: r.id, name: r.name, createdAt: Date.parse(r.created_at), meters: r.meters, seconds: 0, topSpeed: 0,
    pts: (r.pts as [number, number][]).map(([x, y]) => [x, y, 0, 0]),
    drawn: true, owner: r.profiles?.username ?? '', ownerId: r.owner, shared: true, lap: r.lap,
  }));
}

export async function pushRun(r: Run) {
  ok(await need().from('runs').upsert({
    id: r.id, track_id: r.trackId, driver: r.driver, seconds: r.seconds, meters: r.meters,
    top_speed: r.topSpeed, avg_speed: r.avgSpeed, car: r.car ?? '', splits: r.splits ?? null,
  }));
}

export async function pullRuns(): Promise<Run[]> {
  const rows: any[] = ok(await need().from('runs').select('*').order('created_at', { ascending: false }).limit(2000));
  return rows.map((r) => ({
    id: r.id, trackId: r.track_id, driver: r.driver, createdAt: Date.parse(r.created_at), seconds: r.seconds,
    meters: r.meters, topSpeed: r.top_speed, avgSpeed: r.avg_speed, car: r.car || undefined, splits: r.splits ?? undefined,
  }));
}

/* ---------------- chat ---------------- */

export async function thread(me: string, other: string): Promise<Msg[]> {
  return ok(await need().from('messages').select('*')
    .or(`and(sender.eq.${me},recipient.eq.${other}),and(sender.eq.${other},recipient.eq.${me})`)
    .order('created_at', { ascending: true }).limit(300)) as Msg[];
}

export async function inbox(me: string): Promise<Msg[]> {
  return ok(await need().from('messages').select('*')
    .or(`sender.eq.${me},recipient.eq.${me}`).order('created_at', { ascending: false }).limit(300)) as Msg[];
}

export async function send(to: string, body: string, kind: Msg['kind'] = 'text', payload: any = null) {
  ok(await need().from('messages').insert({ recipient: to, body, kind, payload }));
}

export function subscribeMessages(me: string, onMsg: (m: Msg) => void): () => void {
  if (!supa) return () => {};
  const ch: RealtimeChannel = supa.channel(`inbox-${me}`)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `recipient=eq.${me}` },
      (p) => onMsg(p.new as Msg))
    .subscribe();
  return () => { supa!.removeChannel(ch); };
}

/** compact track payload for chat (≈ 12 m spacing) */
export const trackPayload = (t: Track) => ({
  id: t.id, name: t.name, meters: t.meters, lap: !!t.lap,
  pts: resample(t.pts.map((p) => [p[0], p[1]] as LngLat), 12).pts.map(([x, y]) => [Math.round(x * 1e6) / 1e6, Math.round(y * 1e6) / 1e6]),
});
