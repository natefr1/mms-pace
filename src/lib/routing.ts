import { LngLat, cumulative, decodePolyline } from './geo';

// Free public Valhalla (FOSSGIS). "auto" costing = fastest route by time.
// Swap for your own server later (Settings → Routing server).
export const DEFAULT_VALHALLA = 'https://valhalla1.openstreetmap.de';

export type Maneuver = {
  at: number; // along metres where the maneuver happens
  type: number;
  text: string;
  pre: string; // spoken right before
  alert: string; // spoken early
  street: string;
};

export type RouteResult = {
  coords: LngLat[];
  cum: number[];
  meters: number;
  seconds: number;
  maneuvers: Maneuver[];
  roundabouts: number[]; // along metres
};

export async function fastestRoute(
  from: LngLat,
  to: LngLat,
  opts: { server?: string; imperial: boolean; avoidHighways?: boolean },
): Promise<RouteResult> {
  const body = {
    locations: [
      { lat: from[1], lon: from[0], type: 'break' },
      { lat: to[1], lon: to[0], type: 'break' },
    ],
    costing: 'auto',
    costing_options: { auto: opts.avoidHighways ? { use_highways: 0.1 } : {} },
    units: opts.imperial ? 'miles' : 'kilometers',
    directions_options: { units: opts.imperial ? 'miles' : 'kilometers', language: 'en-US' },
  };
  const url = `${opts.server || DEFAULT_VALHALLA}/route?json=${encodeURIComponent(JSON.stringify(body))}`;
  const res = await fetch(url);
  if (!res.ok) {
    let msg = `Routing failed (${res.status})`;
    try { msg = (await res.json()).error ?? msg; } catch {}
    throw new Error(msg);
  }
  const data = await res.json();
  return parseTrip(data.trip);
}

function parseTrip(trip: any): RouteResult {
  const coords: LngLat[] = [];
  const maneuvers: Maneuver[] = [];
  const roundabouts: number[] = [];
  for (const leg of trip.legs) {
    const shape = decodePolyline(leg.shape, 6);
    const base = coords.length === 0 ? 0 : coords.length - 1;
    coords.push(...(coords.length === 0 ? shape : shape.slice(1)));
    for (const m of leg.maneuvers) {
      maneuvers.push({
        at: base + m.begin_shape_index, // temporarily an index; converted below
        type: m.type,
        text: m.instruction ?? '',
        pre: m.verbal_pre_transition_instruction ?? m.instruction ?? '',
        alert: m.verbal_transition_alert_instruction ?? m.verbal_succinct_transition_instruction ?? '',
        street: (m.street_names ?? [])[0] ?? '',
      });
    }
  }
  const cum = cumulative(coords);
  for (const m of maneuvers) {
    m.at = cum[Math.min(m.at, cum.length - 1)];
    if (m.type === 26) roundabouts.push(m.at); // RoundaboutEnter
  }
  return {
    coords,
    cum,
    meters: cum[cum.length - 1],
    seconds: trip.summary?.time ?? 0,
    maneuvers,
    roundabouts,
  };
}

export type GeoResult = { id: string; title: string; subtitle: string; at: LngLat };

/** Free geocoder (Photon / komoot, OSM data), biased to the user's position. */
export async function searchPlaces(q: string, near?: LngLat): Promise<GeoResult[]> {
  if (q.trim().length < 2) return [];
  const bias = near ? `&lat=${near[1]}&lon=${near[0]}` : '';
  const res = await fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=8&lang=en${bias}`);
  if (!res.ok) return [];
  const data = await res.json();
  return (data.features ?? []).map((f: any, i: number) => {
    const p = f.properties ?? {};
    const title = p.name || [p.housenumber, p.street].filter(Boolean).join(' ') || p.city || 'Unnamed';
    const subtitle = [p.street && p.name ? p.street : null, p.city, p.state].filter(Boolean).join(', ');
    return { id: `${p.osm_type}${p.osm_id}-${i}`, title, subtitle, at: f.geometry.coordinates as LngLat };
  });
}
