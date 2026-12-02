// Crew sync over Supabase's REST API (free tier). You and your friend use the same crew code;
// shared tracks + every run on them land in one leaderboard. No SDK, just fetch.
import type { Run, Settings, Track } from '../state/store';
import { LngLat, resample } from './geo';

export type Cloud = { url: string; key: string; crew: string };

export function cloudFrom(s: Settings): Cloud | null {
  const url = (s.cloudUrl || process.env.EXPO_PUBLIC_SUPABASE_URL || '').replace(/\/+$/, '');
  const key = s.cloudKey || process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '';
  const crew = s.crewCode.trim().toLowerCase();
  if (!url || !key || !crew) return null;
  return { url, key, crew };
}

export const cloudBaked = () => !!(process.env.EXPO_PUBLIC_SUPABASE_URL && process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY);

async function rest(c: Cloud, path: string, init: RequestInit = {}) {
  const res = await fetch(`${c.url}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: c.key,
      Authorization: `Bearer ${c.key}`,
      'Content-Type': 'application/json',
      ...(init.headers ?? {}),
    },
  });
  if (!res.ok) throw new Error(`Cloud ${res.status}: ${(await res.text()).slice(0, 160)}`);
  const txt = await res.text();
  return txt ? JSON.parse(txt) : null;
}

const upsert = { Prefer: 'resolution=merge-duplicates,return=minimal' };

export async function pushTrack(c: Cloud, t: Track) {
  // keep it light: ~8 m spacing, coordinates only
  const coords = resample(t.pts.map((p) => [p[0], p[1]] as LngLat), 8).pts.map(
    ([x, y]) => [Math.round(x * 1e6) / 1e6, Math.round(y * 1e6) / 1e6],
  );
  await rest(c, 'tracks', {
    method: 'POST',
    headers: upsert,
    body: JSON.stringify([{ id: t.id, crew: c.crew, name: t.name, owner: t.owner ?? '', meters: t.meters, pts: coords }]),
  });
}

export async function deleteTrack(c: Cloud, id: string) {
  await rest(c, `tracks?id=eq.${encodeURIComponent(id)}&crew=eq.${encodeURIComponent(c.crew)}`, { method: 'DELETE' });
}

export async function pullTracks(c: Cloud): Promise<Track[]> {
  const rows: any[] = await rest(c, `tracks?crew=eq.${encodeURIComponent(c.crew)}&select=*&order=created_at.desc`);
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    createdAt: Date.parse(r.created_at),
    meters: r.meters,
    seconds: 0,
    topSpeed: 0,
    pts: (r.pts as [number, number][]).map(([x, y]) => [x, y, 0, 0]),
    drawn: true,
    owner: r.owner,
    shared: true,
  }));
}

export async function pushRun(c: Cloud, r: Run) {
  await rest(c, 'runs', {
    method: 'POST',
    headers: upsert,
    body: JSON.stringify([{
      id: r.id, crew: c.crew, track_id: r.trackId, driver: r.driver, seconds: r.seconds,
      meters: r.meters, top_speed: r.topSpeed, avg_speed: r.avgSpeed, car: r.car ?? '',
    }]),
  });
}

export async function pullRuns(c: Cloud): Promise<Run[]> {
  const rows: any[] = await rest(c, `runs?crew=eq.${encodeURIComponent(c.crew)}&select=*&order=created_at.desc&limit=1000`);
  return rows.map((r) => ({
    id: r.id, trackId: r.track_id, driver: r.driver, createdAt: Date.parse(r.created_at),
    seconds: r.seconds, meters: r.meters, topSpeed: r.top_speed, avgSpeed: r.avg_speed, car: r.car || undefined,
  }));
}
