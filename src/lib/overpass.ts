import { LngLat, cumulative, dist, firstOf, projectIndexed, resample, segmentIndex } from './geo';
import { Hazard } from './paceNotes';

// Free public OSM query servers. All are asked at once; the first good answer wins.
const SERVERS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

export async function overpass<T = any>(query: string, timeoutMs = 25000): Promise<T> {
  const ctrl = SERVERS.map(() => new AbortController());
  const timer = setTimeout(() => ctrl.forEach((c) => c.abort()), timeoutMs);
  try {
    return await firstOf(
      SERVERS.map(async (url, i) => {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: 'data=' + encodeURIComponent(query),
          signal: ctrl[i].signal,
        });
        if (!res.ok) throw new Error(`Overpass ${res.status}`);
        const json = (await res.json()) as T;
        ctrl.forEach((c, j) => j !== i && c.abort()); // cancel the slower ones
        return json;
      }),
    );
  } catch {
    throw new Error('Map data servers are busy');
  } finally {
    clearTimeout(timer);
  }
}

const coordList = (pts: LngLat[]) => pts.map(([x, y]) => `${y.toFixed(6)},${x.toFixed(6)}`).join(',');

const UNPAVED =
  'gravel|fine_gravel|unpaved|dirt|ground|compacted|sand|mud|grass|pebblestone|cobblestone|sett|unhewn_cobblestone|rock';

function surfaceLabel(s: string) {
  if (/cobble|sett/.test(s)) return 'COBBLES';
  if (/gravel|pebble|rock/.test(s)) return 'GRAVEL';
  if (/dirt|ground|mud|sand|grass/.test(s)) return 'DIRT';
  return 'UNPAVED';
}

/** Speed bumps, cameras, rail crossings and surface changes along a line. */
export async function hazardsAlong(line: LngLat[]): Promise<Hazard[]> {
  const cum = cumulative(line);
  const total = cum[cum.length - 1];
  if (total < 50) return [];
  const idx = segmentIndex(line);
  const { pts } = resample(line, 60);
  const out: Hazard[] = [];
  const CHUNK = 500; // ~30 km per request
  for (let i = 0; i < pts.length; i += CHUNK - 1) {
    const part = pts.slice(i, i + CHUNK);
    if (part.length < 2) break;
    const c = coordList(part);
    const q = `[out:json][timeout:25];(
      node[highway=speed_camera](around:30,${c});
      node[traffic_calming~"bump|hump|table|cushion"](around:20,${c});
      node[railway=level_crossing](around:20,${c});
      way[highway][surface~"^(${UNPAVED})$"](around:12,${c});
    );out geom;`;
    let data: any;
    try {
      data = await overpass(q);
    } catch {
      continue; // hazards are a bonus, never block the drive
    }
    const ranges: { a: number; b: number; label: string }[] = [];
    for (const el of data.elements ?? []) {
      if (el.type === 'node') {
        const pr = projectIndexed([el.lon, el.lat], line, cum, idx);
        if (pr.offset > 25) continue;
        const t = el.tags ?? {};
        const kind = t.highway === 'speed_camera' ? 'CAMERA' : t.railway ? 'RAIL' : 'BUMP';
        out.push({
          at: pr.along,
          kind,
          label: kind === 'CAMERA' ? 'SPEED CAMERA' : kind === 'RAIL' ? 'RAIL CROSSING' : 'SPEED BUMP',
        });
      } else if (el.type === 'way' && el.geometry) {
        let a = Infinity, b = -Infinity;
        for (const g of el.geometry) {
          const pr = projectIndexed([g.lon, g.lat], line, cum, idx);
          if (pr.offset > 12) continue;
          a = Math.min(a, pr.along);
          b = Math.max(b, pr.along);
        }
        if (b - a > 30) ranges.push({ a, b, label: surfaceLabel(el.tags?.surface ?? '') });
      }
    }
    ranges.sort((x, y) => x.a - y.a);
    const mergedR: typeof ranges = [];
    for (const r of ranges) {
      const last = mergedR[mergedR.length - 1];
      if (last && r.a - last.b < 40) last.b = Math.max(last.b, r.b);
      else mergedR.push({ ...r });
    }
    for (const r of mergedR) {
      if (r.a > 20) out.push({ at: r.a, kind: 'SURFACE_IN', label: `ONTO ${r.label}` });
      if (r.b < total - 30) out.push({ at: r.b, kind: 'SURFACE_OUT', label: 'ONTO ASPHALT' });
    }
  }
  // de-dupe (chunks overlap, bumps are often mapped twice)
  out.sort((a, b) => a.at - b.at);
  return out.filter((h, i) => i === 0 || !(h.kind === out[i - 1].kind && h.at - out[i - 1].at < 25));
}

export type Place = { id: string; name: string; at: LngLat; meters: number; tags: Record<string, string> };

export async function nearbyFuel(at: LngLat, radius = 8000): Promise<Place[]> {
  const q = `[out:json][timeout:20];nwr[amenity=fuel](around:${radius},${at[1]},${at[0]});out center tags 60;`;
  const data: any = await overpass(q);
  return (data.elements ?? [])
    .map((el: any) => {
      const p: LngLat = el.type === 'node' ? [el.lon, el.lat] : [el.center.lon, el.center.lat];
      const t = el.tags ?? {};
      return {
        id: `${el.type}${el.id}`,
        name: t.brand || t.name || 'Gas station',
        at: p,
        meters: dist(at, p),
        tags: t,
      };
    })
    .sort((a: Place, b: Place) => a.meters - b.meters);
}

export async function nearbyTracks(at: LngLat, radius = 200000): Promise<Place[]> {
  const q = `[out:json][timeout:30];(
    nwr["sport"~"motor|karting|motocross|rallycross|drift"]["name"](around:${radius},${at[1]},${at[0]});
    way[highway=raceway]["name"](around:${radius},${at[1]},${at[0]});
  );out center tags 400;`;
  const data: any = await overpass(q);
  const byName = new Map<string, Place>();
  for (const el of data.elements ?? []) {
    const t = el.tags ?? {};
    const p: LngLat | null =
      el.type === 'node' ? [el.lon, el.lat] : el.center ? [el.center.lon, el.center.lat] : null;
    if (!p || !t.name) continue;
    const key = t.name.toLowerCase();
    const place: Place = { id: `${el.type}${el.id}`, name: t.name, at: p, meters: dist(at, p), tags: t };
    const prev = byName.get(key);
    // prefer the venue (leisure/landuse) over individual raceway segments
    if (!prev || (t.leisure && !prev.tags.leisure) || place.meters < prev.meters - 3000) byName.set(key, place);
  }
  return [...byName.values()].sort((a, b) => a.meters - b.meters).slice(0, 40);
}

export type RoadWay = {
  id: number;
  nodes: number[];
  geom: LngLat[];
  name: string;
  ref: string;
  cls: string;
  oneway: 0 | 1 | -1;
};

const DRIVABLE =
  'motorway|motorway_link|trunk|trunk_link|primary|primary_link|secondary|secondary_link|tertiary|tertiary_link|unclassified|residential|living_street|service|track';

/** Road graph + hazards around a point, used by Free Roam. */
export async function roadsAround(at: LngLat, radius = 1600) {
  const ll = `${at[1]},${at[0]}`;
  const q = `[out:json][timeout:25];(
    way[highway~"^(${DRIVABLE})$"](around:${radius},${ll});
  )->.r;
  .r out geom;
  (
    node[highway=speed_camera](around:${radius},${ll});
    node[traffic_calming~"bump|hump|table|cushion"](around:${radius},${ll});
    node[railway=level_crossing](around:${radius},${ll});
  );out;`;
  const data: any = await overpass(q);
  const ways: RoadWay[] = [];
  const points: { at: LngLat; kind: 'BUMP' | 'CAMERA' | 'RAIL' }[] = [];
  for (const el of data.elements ?? []) {
    if (el.type === 'way' && el.geometry && el.nodes) {
      const t = el.tags ?? {};
      const ow = t.oneway === 'yes' || t.oneway === '1' || t.junction === 'roundabout' || t.highway === 'motorway'
        ? 1 : t.oneway === '-1' ? -1 : 0;
      ways.push({
        id: el.id,
        nodes: el.nodes,
        geom: el.geometry.map((g: any) => [g.lon, g.lat] as LngLat),
        name: t.name ?? '',
        ref: t.ref ?? '',
        cls: t.highway,
        oneway: ow as 0 | 1 | -1,
      });
    } else if (el.type === 'node') {
      const t = el.tags ?? {};
      points.push({
        at: [el.lon, el.lat],
        kind: t.highway === 'speed_camera' ? 'CAMERA' : t.railway ? 'RAIL' : 'BUMP',
      });
    }
  }
  return { ways, points, center: at, radius };
}
