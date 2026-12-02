import { LngLat, cumulative, decodePolyline } from './geo';

// Free public Valhalla (FOSSGIS). "auto" costing = fastest route by time.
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
  roundabouts: number[];
  stopsAt: number[]; // along metres of each intermediate stop
};

type Opts = { server?: string; imperial: boolean; avoidHighways?: boolean };

/** Fastest route through every point in order. `through` = pass-by points (track drawing), not stops. */
export async function fastestRoute(points: LngLat[], opts: Opts, through = false): Promise<RouteResult> {
  const body = {
    locations: points.map((p, i) => ({
      lat: p[1], lon: p[0],
      type: i === 0 || i === points.length - 1 || !through ? 'break' : 'through',
    })),
    costing: 'auto',
    costing_options: { auto: opts.avoidHighways ? { use_highways: 0.05, use_tolls: 0.2 } : {} },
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
  return parseTrip((await res.json()).trip);
}

function parseTrip(trip: any): RouteResult {
  const coords: LngLat[] = [];
  const maneuvers: Maneuver[] = [];
  const legEnds: number[] = [];
  for (const leg of trip.legs) {
    const shape = decodePolyline(leg.shape, 6);
    const base = coords.length === 0 ? 0 : coords.length - 1;
    coords.push(...(coords.length === 0 ? shape : shape.slice(1)));
    legEnds.push(coords.length - 1);
    for (const m of leg.maneuvers) {
      maneuvers.push({
        at: base + m.begin_shape_index, // index for now, converted to metres below
        type: m.type,
        text: m.instruction ?? '',
        pre: m.verbal_pre_transition_instruction ?? m.instruction ?? '',
        alert: m.verbal_transition_alert_instruction ?? m.verbal_succinct_transition_instruction ?? '',
        street: (m.street_names ?? [])[0] ?? '',
      });
    }
  }
  const cum = cumulative(coords);
  const roundabouts: number[] = [];
  for (const m of maneuvers) {
    m.at = cum[Math.min(m.at, cum.length - 1)];
    if (m.type === 26) roundabouts.push(m.at);
  }
  // drop the duplicate "depart" at the start of each later leg
  const cleaned = maneuvers.filter(
    (m, i) => !(i > 0 && m.type >= 1 && m.type <= 3 && Math.abs(m.at - maneuvers[i - 1].at) < 2),
  );
  return {
    coords, cum,
    meters: cum[cum.length - 1],
    seconds: trip.summary?.time ?? 0,
    maneuvers: cleaned,
    roundabouts,
    stopsAt: legEnds.slice(0, -1).map((i) => cum[i]),
  };
}

/**
 * Live-traffic ETA from TomTom (free key, 2,500 requests/day). Geometry still comes from Valhalla
 * so pace notes stay consistent; TomTom just says how long it actually takes right now.
 */
export async function trafficEta(points: LngLat[], key: string): Promise<{ seconds: number; delay: number } | null> {
  if (!key || points.length < 2) return null;
  const locs = points.map((p) => `${p[1].toFixed(6)},${p[0].toFixed(6)}`).join(':');
  const url = `https://api.tomtom.com/routing/1/calculateRoute/${locs}/json?key=${encodeURIComponent(key)}&traffic=true&travelMode=car&routeType=fastest&computeTravelTimeFor=all&routeRepresentation=summaryOnly`;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const s = (await res.json()).routes?.[0]?.summary;
    if (!s) return null;
    return { seconds: s.travelTimeInSeconds, delay: s.trafficDelayInSeconds ?? 0 };
  } catch {
    return null;
  }
}
