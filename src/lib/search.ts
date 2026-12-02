// Local-first place search. Results near you come first; far-away places only show up
// if nothing nearby matches. Photon (komoot) + Nominatim fallback for house addresses.
import { LngLat, dist } from './geo';

export type GeoResult = { id: string; title: string; subtitle: string; at: LngLat; meters: number | null };

const box = (c: LngLat, km: number) => {
  const dLat = km / 111.32;
  const dLng = km / (111.32 * Math.cos((c[1] * Math.PI) / 180));
  return [c[0] - dLng, c[1] - dLat, c[0] + dLng, c[1] + dLat];
};

async function photon(q: string, near: LngLat | undefined, km: number | null, signal?: AbortSignal): Promise<GeoResult[]> {
  let url = `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=12&lang=en`;
  if (near) url += `&lat=${near[1]}&lon=${near[0]}`;
  if (near && km) url += `&bbox=${box(near, km).map((v) => v.toFixed(5)).join(',')}`;
  const res = await fetch(url, { signal });
  if (!res.ok) return [];
  const data = await res.json();
  return (data.features ?? []).map((f: any, i: number) => {
    const p = f.properties ?? {};
    const street = [p.housenumber, p.street].filter(Boolean).join(' ');
    const title = p.name || street || p.city || 'Unnamed';
    const subtitle = [p.name && street ? street : null, p.city || p.county, p.state].filter(Boolean).join(', ');
    const at = f.geometry.coordinates as LngLat;
    return { id: `p${p.osm_type}${p.osm_id}-${i}`, title, subtitle, at, meters: near ? dist(near, at) : null };
  });
}

async function nominatim(q: string, near: LngLat, km: number, signal?: AbortSignal): Promise<GeoResult[]> {
  const [w, s, e, n] = box(near, km);
  const url =
    `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=8&countrycodes=us` +
    `&viewbox=${w},${n},${e},${s}&bounded=1&q=${encodeURIComponent(q)}`;
  const res = await fetch(url, { headers: { 'User-Agent': 'MMSPace/0.3 (personal app)', 'Accept-Language': 'en' }, signal });
  if (!res.ok) return [];
  const data = await res.json();
  return (data ?? []).map((r: any) => {
    const a = r.address ?? {};
    const street = [a.house_number, a.road].filter(Boolean).join(' ');
    const title = r.name || street || r.display_name.split(',')[0];
    const subtitle = [r.name && street ? street : null, a.city || a.town || a.suburb, a.state].filter(Boolean).join(', ');
    const at: LngLat = [parseFloat(r.lon), parseFloat(r.lat)];
    return { id: `n${r.osm_type}${r.osm_id}`, title, subtitle, at, meters: dist(near, at) };
  });
}

const looksLikeAddress = (q: string) => /^\s*\d+\s+\S+/.test(q);

const cache = new Map<string, GeoResult[]>();
const ckey = (q: string, near?: LngLat) => `${q.trim().toLowerCase()}|${near ? `${near[0].toFixed(2)},${near[1].toFixed(2)}` : ''}`;

function rank(q: string, list: GeoResult[]) {
  const seen: GeoResult[] = [];
  for (const r of list) {
    if (seen.some((s) => s.title === r.title && dist(s.at, r.at) < 150)) continue;
    seen.push(r);
  }
  const ql = q.toLowerCase();
  return seen
    .map((r, i) => ({ r, score: (r.meters ?? 0) / 1000 + i * 2 - (r.title.toLowerCase().startsWith(ql) ? 8 : 0) }))
    .sort((a, b) => a.score - b.score)
    .map((x) => x.r)
    .slice(0, 12);
}

/**
 * Local-first search. `onPartial` fires as soon as nearby results land (usually <300 ms),
 * then the final list comes back once address/wider lookups finish. Results are cached.
 */
export async function searchPlaces(
  q: string, near?: LngLat, signal?: AbortSignal, onPartial?: (r: GeoResult[]) => void,
): Promise<GeoResult[]> {
  if (q.trim().length < 2) return [];
  const k = ckey(q, near);
  const hit = cache.get(k);
  if (hit) return hit;
  if (!near) {
    const r = await photon(q, undefined, null, signal);
    cache.set(k, r);
    return r;
  }
  const local = photon(q, near, 80, signal).catch(() => [] as GeoResult[]);
  const addr = looksLikeAddress(q) ? nominatim(q, near, 80, signal).catch(() => [] as GeoResult[]) : Promise.resolve([] as GeoResult[]);
  let out = await local;
  if (out.length && onPartial) onPartial(rank(q, out));
  out = out.concat(await addr);
  if (out.length < 3) out = out.concat(await photon(q, near, 400, signal).catch(() => []));
  if (out.length === 0) out = await photon(q, near, null, signal).catch(() => []);
  const ranked = rank(q, out);
  if (cache.size > 200) cache.clear();
  cache.set(k, ranked);
  return ranked;
}
