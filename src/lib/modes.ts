// Route modes (fastest / scenic / least traffic / hills) and Cruise mode planning.
import type { Settings, Stop } from '../state/store';
import { Backroad, findBackroads } from './backroads';
import { LngLat, dist } from './geo';
import { RouteResult, elevationGain, fastestRoute, tomtomRoute } from './routing';

export type RouteMode = 'fastest' | 'scenic' | 'traffic' | 'hills';
export const ROUTE_MODES: { k: RouteMode; label: string; icon: string }[] = [
  { k: 'fastest', label: 'Fastest', icon: 'lightning-bolt' },
  { k: 'scenic', label: 'Scenic', icon: 'image-filter-hdr' },
  { k: 'traffic', label: 'Traffic', icon: 'car-multiple' },
  { k: 'hills', label: 'Hills', icon: 'chart-areaspline' },
];

export type Planned = Omit<RouteResult, 'alternatives'> & {
  note?: string; via?: string; kinds?: ('break' | 'through')[]; points: LngLat[]; alternatives?: Planned[];
};

const opts = (s: Settings, avoid = s.avoidHighways, alternates = 0) =>
  ({ server: s.routingServer, imperial: s.imperial, avoidHighways: avoid, avoidTolls: !!s.avoidTolls, alternates });

async function plain(points: LngLat[], s: Settings, avoid?: boolean, alternates = 0): Promise<Planned> {
  const { alternatives, ...r } = await fastestRoute(points, opts(s, avoid ?? s.avoidHighways, alternates));
  return { ...r, points, alternatives: (alternatives ?? []).map(({ alternatives: _x, ...a }) => ({ ...a, points })) };
}

/** Insert a backroad (start → end) as pass-through points before the final destination. */
async function viaRoad(points: LngLat[], road: Backroad, s: Settings, avoid = true): Promise<Planned> {
  const before = points.slice(0, -1), last = points[points.length - 1];
  const prev = before[before.length - 1];
  const [a, b] = dist(prev, road.start) <= dist(prev, road.end) ? [road.start, road.end] : [road.end, road.start];
  const pts = [...before, a, b, last];
  const kinds = pts.map((_, i) => (i >= before.length && i < pts.length - 1 ? 'through' : 'break')) as ('break' | 'through')[];
  const { alternatives: _a, ...r } = await fastestRoute(pts, opts(s, avoid), false, kinds);
  return { ...r, points: pts, kinds, via: road.name };
}

const detourOk = (from: LngLat, to: LngLat, r: Backroad, factor: number) => {
  const direct = dist(from, to);
  const via = Math.min(dist(from, r.start) + dist(r.end, to), dist(from, r.end) + dist(r.start, to)) + r.km * 1000;
  return via < direct * factor + 3000;
};

export async function planRoute(from: LngLat, stops: Stop[], mode: RouteMode, s: Settings): Promise<Planned> {
  const points = [from, ...stops.map((x) => x.at)];
  const to = points[points.length - 1];

  if (mode === 'traffic') {
    if (!s.tomtomKey) {
      const h = new Date().getHours();
      const rush = (h >= 7 && h < 10) || (h >= 16 && h < 19);
      const r = await plain(points, s, rush || s.avoidHighways, 2);
      return { ...r, note: rush ? 'Rush hour: skipped highways. Add a TomTom key for real traffic.' : 'Add a TomTom key in Setup for live traffic.' };
    }
    const { alternatives, ...r } = await tomtomRoute(points, s.tomtomKey, !!s.avoidTolls);
    return { ...r, points, alternatives: (alternatives ?? []).map(({ alternatives: _x, ...a }) => ({ ...a, points })), note: r.delay > 60 ? `${Math.round(r.delay / 60)} min of traffic on the best option` : 'Clear roads on this route' };
  }

  if (mode === 'fastest' || dist(from, to) < 1500) return plain(points, s, undefined, 2);

  // scenic / hills: find a good road roughly between here and there and route through it
  const mid: LngLat = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
  const radius = Math.min(15, Math.max(6, dist(from, to) / 2500));
  const candidates = (await findBackroads(from, mode === 'hills' ? 'twisty' : 'cruise', mid, radius).catch(() => []))
    .filter((r) => detourOk(from, to, r, mode === 'hills' ? 1.6 : 1.45))
    .slice(0, mode === 'hills' ? 6 : 3);
  const base = await plain(points, s, true);
  if (!candidates.length) return { ...base, note: mode === 'hills' ? 'No hilly roads nearby, took the backroads.' : 'Backroads only, no highways.' };

  let pick = candidates[0];
  if (mode === 'hills') {
    const gains = await Promise.all(candidates.map((c) => elevationGain(c.line, s.routingServer).catch(() => 0)));
    const i = gains.indexOf(Math.max(...gains));
    pick = candidates[i];
    if (gains[i] < 15) {
      const r = await viaRoad(points, pick, s).catch(() => base);
      return { ...r, note: `Pretty flat around here (${Math.round(gains[i])} m change). Went the twisty way.` };
    }
    const r = await viaRoad(points, pick, s).catch(() => base);
    return { ...r, note: `Via ${pick.name}: ${Math.round(gains[i])} m of climbs and drops.` };
  }
  const r = await viaRoad(points, pick, s).catch(() => base);
  if (r.seconds > base.seconds * 1.5) return { ...base, note: 'Scenic detour was too long, took the backroads.' };
  const others = candidates.slice(1, 3);
  const extra = (await Promise.all(others.map((c) => viaRoad(points, c, s).catch(() => null))))
    .filter((x): x is Planned => !!x && x.seconds < base.seconds * 1.6)
    .map((x) => ({ ...x, note: `Via ${x.via}` }));
  return { ...r, note: `Via ${pick.name} · ${pick.why}`, alternatives: [...extra, { ...base, note: 'Backroads, no detour' }] };
}

/**
 * Cruise: drive for about `minutes`. With a stop, pad the trip with a scenic road to fill the time
 * (or say how much over it runs). With no stop, build a loop from here that comes back home.
 */
export async function planCruise(from: LngLat, minutes: number, stop: Stop | null, s: Settings): Promise<Planned & { title: string }> {
  const target = minutes * 60;
  if (stop) {
    const base = await plain([from, stop.at], s, true);
    if (base.seconds >= target * 0.9) {
      const over = Math.round((base.seconds - target) / 60);
      return { ...base, title: stop.title, note: over > 2 ? `Stop alone takes ${over} min longer than your cruise.` : 'Stop fits your cruise time.' };
    }
    const spareKm = ((target - base.seconds) / 3600) * 55; // ~55 km/h on backroads
    const mid: LngLat = [(from[0] + stop.at[0]) / 2, (from[1] + stop.at[1]) / 2];
    const cands = (await findBackroads(from, 'cruise', mid, Math.min(25, Math.max(8, spareKm / 2))).catch(() => [])).slice(0, 5);
    let best: Planned = base;
    const tried = await Promise.all(cands.map((c) => viaRoad([from, stop.at], c, s).catch(() => null)));
    for (const r of tried) if (r && Math.abs(r.seconds - target) < Math.abs(best.seconds - target)) best = r;
    return { ...best, title: stop.title, note: best.via ? `Cruising via ${best.via} to fill ${minutes} min.` : 'No good detours nearby — straight there.' };
  }

  // loop: out along one or two scenic roads and back
  const reachKm = Math.min(25, Math.max(5, (target / 3600) * 55 / 3));
  const cands = (await findBackroads(from, 'cruise', from, reachKm).catch(() => [])).filter((c) => c.fromYouKm < reachKm * 1.2);
  if (!cands.length) throw new Error('No scenic roads found around here for a loop.');
  let best: (Planned & { title: string }) | null = null;
  const tries: Backroad[][] = [];
  for (const c of cands.slice(0, 4)) tries.push([c]);
  for (let i = 0; i < Math.min(3, cands.length); i++)
    for (let j = i + 1; j < Math.min(4, cands.length); j++) tries.push([cands[i], cands[j]]);
  // route every candidate loop at once, keep the one closest to the time you asked for
  const results = await Promise.all(tries.slice(0, 7).map(async (combo) => {
    const pts: LngLat[] = [from];
    for (const c of combo) {
      const prev = pts[pts.length - 1];
      const [a, b] = dist(prev, c.start) <= dist(prev, c.end) ? [c.start, c.end] : [c.end, c.start];
      pts.push(a, b);
    }
    pts.push(from);
    const kinds = pts.map((_, i) => (i === 0 || i === pts.length - 1 ? 'break' : 'through')) as ('break' | 'through')[];
    const r = await fastestRoute(pts, opts(s, true), false, kinds).catch(() => null);
    if (!r) return null;
    const { alternatives: _a, ...rest } = r;
    return { ...rest, points: pts, kinds, via: combo.map((c) => c.name).join(' + '), title: `${minutes} min cruise` };
  }));
  for (const cand of results) {
    if (cand && (!best || Math.abs(cand.seconds - target) < Math.abs(best.seconds - target))) best = cand;
  }
  if (!best) throw new Error('Could not build a loop right now.');
  const diff = Math.round((best.seconds - target) / 60);
  return { ...best, note: `Loop via ${best.via}${Math.abs(diff) > 3 ? ` · ${diff > 0 ? '+' : ''}${diff} min vs your target` : ''}` };
}
