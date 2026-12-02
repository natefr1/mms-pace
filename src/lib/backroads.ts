// "Find me a drive": scores real roads around you on bends, stop lights, how built-up the area is,
// and whether you've driven them before, then ranks them for the mood you pick.
import { LngLat, angleDiff, bearing, dist, resample } from './geo';
import { drivenFraction } from './memory';
import { overpass } from './overpass';
import { File, Paths } from 'expo-file-system';

export type Mood = 'twisty' | 'quick' | 'cruise' | 'long' | 'new';

export const MOODS: { k: Mood; label: string; icon: string; blurb: string; radiusKm: number; classes: string; minKm: number; maxKm: number }[] = [
  { k: 'twisty', label: 'Twisty', icon: 'snake', blurb: 'Most bends, fewest lights', radiusKm: 25, classes: 'secondary|tertiary|unclassified', minKm: 1.5, maxKm: 40 },
  { k: 'quick', label: 'Quick rip', icon: 'lightning-bolt', blurb: 'Close by and bendy', radiusKm: 12, classes: 'secondary|tertiary|unclassified', minKm: 1, maxKm: 6 },
  { k: 'cruise', label: 'Chill cruise', icon: 'weather-sunset', blurb: 'Flowing, out of town', radiusKm: 25, classes: 'primary|secondary|tertiary|unclassified', minKm: 4, maxKm: 50 },
  { k: 'long', label: 'Long haul', icon: 'road-variant', blurb: 'Far out, long backroads', radiusKm: 40, classes: 'secondary|tertiary|unclassified', minKm: 8, maxKm: 120 },
  { k: 'new', label: 'New roads', icon: 'map-marker-question', blurb: "Roads you've never driven", radiusKm: 25, classes: 'secondary|tertiary|unclassified', minKm: 1.5, maxKm: 40 },
];

export type Backroad = {
  id: string;
  name: string;
  km: number;
  bendPerKm: number;
  lightsPerKm: number;
  rural: number; // 0 = downtown … 1 = middle of nowhere
  driven: number; // 0–1 already driven
  rating: number; // 1–5
  start: LngLat;
  end: LngLat;
  fromYouKm: number;
  line: LngLat[];
  why: string;
};

type Way = { name: string; geom: LngLat[] };
type Area = { ways: Way[]; signals: LngLat[]; towns: { at: LngLat; city: boolean }[] };

function turnPerKm(line: LngLat[]) {
  const { pts, s } = resample(line, 10);
  let turn = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = Math.abs(angleDiff(bearing(pts[i - 1], pts[i]), bearing(pts[i], pts[i + 1])));
    if (d < 40) turn += d; // sharp kinks are usually junction artefacts
  }
  const km = (s[s.length - 1] ?? 0) / 1000;
  return { km, bendPerKm: km > 0 ? turn / km : 0 };
}

function chain(ways: Way[]): LngLat[][] {
  const key = (p: LngLat) => `${p[0].toFixed(5)},${p[1].toFixed(5)}`;
  const left = ways.map((w) => w.geom.slice());
  const chains: LngLat[][] = [];
  while (left.length) {
    let line = left.shift()!;
    let grew = true;
    while (grew) {
      grew = false;
      for (let i = 0; i < left.length; i++) {
        const g = left[i];
        const a = key(line[0]), b = key(line[line.length - 1]);
        const c = key(g[0]), d = key(g[g.length - 1]);
        if (b === c) line = line.concat(g.slice(1));
        else if (b === d) line = line.concat(g.slice().reverse().slice(1));
        else if (a === d) line = g.concat(line.slice(1));
        else if (a === c) line = g.slice().reverse().concat(line.slice(1));
        else continue;
        left.splice(i, 1);
        grew = true;
        break;
      }
    }
    chains.push(line);
  }
  return chains;
}

/** spatial hash for signal lookups */
function signalIndex(signals: LngLat[]) {
  const G = 0.002;
  const m = new Map<string, LngLat[]>();
  for (const s of signals) {
    const k = `${Math.floor(s[0] / G)}:${Math.floor(s[1] / G)}`;
    m.set(k, [...(m.get(k) ?? []), s]);
  }
  return (line: LngLat[]) => {
    const seen = new Set<LngLat>();
    for (const p of resample(line, 25).pts) {
      const gx = Math.floor(p[0] / G), gy = Math.floor(p[1] / G);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++)
        for (const s of m.get(`${gx + dx}:${gy + dy}`) ?? []) if (!seen.has(s) && dist(p, s) < 30) seen.add(s);
    }
    return seen.size;
  };
}

const cache = new Map<string, Area>();
const inflight = new Map<string, Promise<Area>>();
const BUCKETS = [15, 25, 40, 80];
const DAY = 86400000;

/**
 * Areas are snapped to a ~11 km grid and a few radius sizes so nearby searches reuse the same
 * download, and they're kept on disk for a week — repeat searches around home are instant.
 */
async function loadArea(at: LngLat, radiusKm: number, classes: string): Promise<Area> {
  const r = BUCKETS.find((b) => b >= radiusKm) ?? BUCKETS[BUCKETS.length - 1];
  const c: LngLat = [Math.round(at[0] * 10) / 10, Math.round(at[1] * 10) / 10];
  const ck = `${classes}:${r}:${c[0]},${c[1]}`;
  const hit = cache.get(ck);
  if (hit) return hit;
  const pending = inflight.get(ck);
  if (pending) return pending;
  const job = (async () => {
    const file = new File(Paths.cache, `area-${ck.replace(/[^a-z0-9.,-]/gi, '_')}.json`);
    try {
      if (file.exists && Date.now() - (file.modificationTime ?? 0) < 7 * DAY) {
        const a = JSON.parse(await file.text()) as Area;
        cache.set(ck, a);
        return a;
      }
    } catch {}
    const ll = `${c[1]},${c[0]}`;
    const q = `[out:json][timeout:60];
      way[highway~"^(${classes})$"][name](around:${(r + 8) * 1000},${ll})->.w;
      .w out tags geom qt;
      node[highway=traffic_signals](around:${(r + 8) * 1000},${ll});
      out skel qt;
      node[place~"^(city|town)$"](around:${(r + 20) * 1000},${ll});
      out tags qt;`;
    const data: any = await overpass(q, 45000);
    const area: Area = { ways: [], signals: [], towns: [] };
    for (const el of data.elements ?? []) {
      if (el.type === 'way' && el.geometry?.length > 2)
        area.ways.push({ name: el.tags.name, geom: el.geometry.map((g: any) => [Math.round(g.lon * 1e5) / 1e5, Math.round(g.lat * 1e5) / 1e5] as LngLat) });
      else if (el.type === 'node' && el.tags?.place)
        area.towns.push({ at: [el.lon, el.lat], city: el.tags.place === 'city' });
      else if (el.type === 'node') area.signals.push([el.lon, el.lat]);
    }
    cache.set(ck, area);
    try { if (file.exists) file.delete(); file.create(); await file.write(JSON.stringify(area)); } catch {}
    return area;
  })();
  inflight.set(ck, job);
  try { return await job; } finally { inflight.delete(ck); }
}

/** Warm the cache for where you are, so Find a drive / Scenic / Cruise answer instantly later. */
export function prefetchAround(at: LngLat) {
  const m = MOODS.find((x) => x.k === 'cruise')!;
  loadArea(at, 25, m.classes).catch(() => {});
}

/** 0 = in a city centre, 1 = well away from any town */
function ruralness(p: LngLat, towns: Area['towns']) {
  let r = 1;
  for (const t of towns) {
    const km = dist(p, t.at) / 1000;
    const reach = t.city ? 14 : 5;
    if (km < reach) r = Math.min(r, km / reach);
  }
  return r;
}

export async function findBackroads(at: LngLat, mood: Mood, center?: LngLat, radiusKm?: number): Promise<Backroad[]> {
  const m = MOODS.find((x) => x.k === mood)!;
  const c = center ?? at;
  const area = await loadArea(c, radiusKm ?? m.radiusKm, m.classes);
  const countSignals = signalIndex(area.signals);

  const byName = new Map<string, Way[]>();
  for (const w of area.ways) byName.set(w.name, [...(byName.get(w.name) ?? []), w]);

  const out: Backroad[] = [];
  for (const [name, ws] of byName) {
    for (const line of chain(ws)) {
      const { km, bendPerKm } = turnPerKm(line);
      if (km < m.minKm || km > m.maxKm) continue;
      const start = line[0], end = line[line.length - 1];
      const near = dist(at, start) < dist(at, end) ? start : end;
      const lights = countSignals(line);
      const mid = line[Math.floor(line.length / 2)];
      const rural = ruralness(mid, area.towns);
      const driven = drivenFraction(line);
      out.push({
        id: `${name}:${start[0].toFixed(4)}:${start[1].toFixed(4)}`,
        name, km, bendPerKm, lightsPerKm: lights / km, rural, driven, rating: 0,
        start: near, end: near === start ? end : start,
        fromYouKm: dist(at, near) / 1000,
        line: near === start ? line : line.slice().reverse(),
        why: '',
      });
    }
  }

  const score = (r: Backroad) => {
    const lightsPen = Math.min(r.lightsPerKm, 4) * 25; // every light/km hurts a lot
    const ruralBonus = r.rural * 40;
    const newBonus = (1 - r.driven) * 15;
    switch (mood) {
      case 'twisty': return r.bendPerKm * Math.min(1, r.km / 4) - lightsPen + ruralBonus + newBonus - r.fromYouKm * 0.4;
      case 'quick': return r.bendPerKm - lightsPen * 0.6 - r.fromYouKm * 3 + newBonus * 0.5;
      case 'cruise': return Math.min(r.bendPerKm, 120) * 0.5 + r.km * 2 - lightsPen * 1.3 + ruralBonus * 1.5 - r.fromYouKm * 0.3;
      case 'long': return r.km * 1.5 + r.bendPerKm * 0.3 - lightsPen + ruralBonus;
      case 'new': return (1 - r.driven) * 120 + r.bendPerKm * 0.4 - lightsPen + ruralBonus * 0.5 - r.fromYouKm * 0.4;
    }
  };
  out.sort((a, b) => score(b) - score(a));
  const top = out.slice(0, 15);
  const maxBend = Math.max(...top.map((r) => r.bendPerKm), 1);
  for (const r of top) {
    r.rating = Math.max(1, Math.round((r.bendPerKm / maxBend) * 5));
    const bits: string[] = [];
    bits.push(r.lightsPerKm < 0.15 ? 'no lights' : `${Math.round(r.lightsPerKm * r.km)} lights`);
    if (r.rural > 0.7) bits.push('out of town');
    if (r.driven < 0.1) bits.push('new to you');
    else if (r.driven > 0.8) bits.push('driven before');
    r.why = bits.join(' · ');
  }
  return top;
}
