// "Find me a drive": scores real roads around you by how much they bend, then matches them to a mood.
import { LngLat, angleDiff, bearing, dist, resample } from './geo';
import { overpass } from './overpass';

export type Mood = 'twisty' | 'cruise' | 'quick' | 'long';

export const MOODS: { k: Mood; label: string; icon: string; blurb: string; radiusKm: number; classes: string; minKm: number; maxKm: number }[] = [
  { k: 'twisty', label: 'Twisty', icon: 'snake', blurb: 'Most bends per mile', radiusKm: 30, classes: 'secondary|tertiary|unclassified', minKm: 1.5, maxKm: 40 },
  { k: 'quick', label: 'Quick rip', icon: 'lightning-bolt', blurb: 'Short and close, bendy', radiusKm: 12, classes: 'secondary|tertiary|unclassified', minKm: 1, maxKm: 6 },
  { k: 'cruise', label: 'Chill cruise', icon: 'weather-sunset', blurb: 'Flowing, no stop-and-go', radiusKm: 35, classes: 'primary|secondary|tertiary', minKm: 4, maxKm: 40 },
  { k: 'long', label: 'Long haul', icon: 'road-variant', blurb: 'Far out, long backroads', radiusKm: 70, classes: 'secondary|tertiary', minKm: 8, maxKm: 120 },
];

export type Backroad = {
  id: string;
  name: string;
  km: number;
  bendPerKm: number; // degrees of turning per km (excluding junction kinks)
  rating: number; // 1-5
  start: LngLat;
  end: LngLat;
  fromYouKm: number;
  line: LngLat[];
};

type Way = { name: string; geom: LngLat[]; len: number; turn: number };

function wayStats(geom: LngLat[]) {
  const { pts, s } = resample(geom, 10);
  let turn = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = Math.abs(angleDiff(bearing(pts[i - 1], pts[i]), bearing(pts[i], pts[i + 1])));
    if (d < 40) turn += d; // ignore sharp kinks — those are usually junction artefacts
  }
  return { len: s[s.length - 1] ?? 0, turn };
}

/** Chain ways that share endpoints into one continuous road (per name). */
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

const cache = new Map<string, { at: number; ways: Way[] }>();

export async function findBackroads(at: LngLat, mood: Mood): Promise<Backroad[]> {
  const m = MOODS.find((x) => x.k === mood)!;
  const ck = `${mood}:${at[0].toFixed(2)},${at[1].toFixed(2)}`;
  let ways = cache.get(ck)?.ways;
  if (!ways) {
    const q = `[out:json][timeout:60];
      way[highway~"^(${m.classes})$"][name](around:${m.radiusKm * 1000},${at[1]},${at[0]});
      out tags geom;`;
    const data: any = await overpass(q);
    ways = [];
    for (const el of data.elements ?? []) {
      if (!el.geometry || el.geometry.length < 3) continue;
      const geom = el.geometry.map((g: any) => [g.lon, g.lat] as LngLat);
      const st = wayStats(geom);
      ways.push({ name: el.tags.name, geom, ...st });
    }
    cache.set(ck, { at: Date.now(), ways });
  }

  // group by road name, chain the pieces, score each continuous stretch
  const byName = new Map<string, Way[]>();
  for (const w of ways) byName.set(w.name, [...(byName.get(w.name) ?? []), w]);

  const out: Backroad[] = [];
  for (const [name, ws] of byName) {
    for (const line of chain(ws)) {
      const st = wayStats(line);
      const km = st.len / 1000;
      if (km < m.minKm || km > m.maxKm) continue;
      const bendPerKm = st.turn / km;
      const start = line[0], end = line[line.length - 1];
      const near = dist(at, start) < dist(at, end) ? start : end;
      const far = near === start ? end : start;
      out.push({
        id: `${name}:${start[0].toFixed(4)}`,
        name, km, bendPerKm,
        rating: 0,
        start: near, end: far,
        fromYouKm: dist(at, near) / 1000,
        line: near === start ? line : line.slice().reverse(),
      });
    }
  }

  // mood-specific ranking
  const score = (r: Backroad) => {
    switch (mood) {
      case 'twisty': return r.bendPerKm * Math.min(1, r.km / 4) - r.fromYouKm * 0.4;
      case 'quick': return r.bendPerKm - r.fromYouKm * 3;
      case 'cruise': return Math.min(r.bendPerKm, 120) * 0.6 + r.km * 2 - r.fromYouKm * 0.3;
      case 'long': return r.km * 1.5 + r.bendPerKm * 0.3;
    }
  };
  out.sort((a, b) => score(b) - score(a));
  const top = out.slice(0, 15);
  const maxBend = Math.max(...top.map((r) => r.bendPerKm), 1);
  for (const r of top) r.rating = Math.max(1, Math.round((r.bendPerKm / maxBend) * 5));
  return top;
}
