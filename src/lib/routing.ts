import { LngLat, cumulative, decodePolyline, firstOf } from './geo';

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
  hasToll?: boolean;
  alternatives?: RouteResult[];
};

type Opts = { server?: string; imperial: boolean; avoidHighways?: boolean; avoidTolls?: boolean; alternates?: number };

/** Fastest route through every point in order. `through` = pass-by points (track drawing), not stops. */
/**
 * Fastest route. Asks Valhalla first; if it hasn't answered in 2.5 s (or fails), OSRM is asked too
 * and whichever comes back first is used.
 */
export async function fastestRoute(points: LngLat[], opts: Opts, through = false, kinds?: ('break' | 'through')[]): Promise<RouteResult> {
  const v = valhallaRoute(points, opts, through, kinds);
  const backup = new Promise<RouteResult>((resolve, reject) => {
    let started = false;
    const go = () => { if (started) return; started = true; osrmRoute(points, opts, through, kinds).then(resolve, reject); };
    const t = setTimeout(go, 2500);
    v.then(() => clearTimeout(t), () => { clearTimeout(t); go(); });
  });
  return firstOf([v, backup]);
}

async function valhallaRoute(points: LngLat[], opts: Opts, through = false, kinds?: ('break' | 'through')[]): Promise<RouteResult> {
  const body = {
    locations: points.map((p, i) => ({
      lat: p[1], lon: p[0],
      type: i === 0 || i === points.length - 1 ? 'break' : kinds?.[i] ?? (through ? 'through' : 'break'),
    })),
    costing: 'auto',
    costing_options: {
      auto: {
        ...(opts.avoidHighways ? { use_highways: 0.05 } : {}),
        ...(opts.avoidTolls ? { use_tolls: 0, exclude_tolls: true } : opts.avoidHighways ? { use_tolls: 0.2 } : {}),
      },
    },
    ...(opts.alternates && points.length === 2 ? { alternates: opts.alternates } : {}),
    units: opts.imperial ? 'miles' : 'kilometers',
    directions_options: { units: opts.imperial ? 'miles' : 'kilometers', language: 'en-US' },
  };
  const url = `${opts.server || DEFAULT_VALHALLA}/route?json=${encodeURIComponent(JSON.stringify(body))}`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  const res = await fetch(url, { signal: ctrl.signal }).finally(() => clearTimeout(timer));
  if (!res.ok) {
    let msg = `Routing failed (${res.status})`;
    try { msg = (await res.json()).error ?? msg; } catch {}
    throw new Error(msg);
  }
  const data = await res.json();
  const main = parseTrip(data.trip);
  main.alternatives = (data.alternates ?? []).map((a: any) => parseTrip(a.trip));
  return main;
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
    hasToll: !!trip.summary?.has_toll,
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

const TT_TYPE: Record<string, number> = {
  TURN_LEFT: 15, TURN_RIGHT: 10, SHARP_LEFT: 14, SHARP_RIGHT: 11, BEAR_LEFT: 16, KEEP_LEFT: 16,
  BEAR_RIGHT: 9, KEEP_RIGHT: 9, MAKE_UTURN: 12, TRY_MAKE_UTURN: 12, ARRIVE: 4, ARRIVE_LEFT: 6, ARRIVE_RIGHT: 5,
  WAYPOINT_REACHED: 4, WAYPOINT_LEFT: 6, WAYPOINT_RIGHT: 5, MOTORWAY_EXIT_LEFT: 21, MOTORWAY_EXIT_RIGHT: 20,
};

/** Full traffic-aware route from TomTom (used by "Least traffic"). Picks the alternative with the least delay. */
export async function tomtomRoute(points: LngLat[], key: string, avoidTolls = false): Promise<RouteResult & { delay: number }> {
  const locs = points.map((p) => `${p[1].toFixed(6)},${p[0].toFixed(6)}`).join(':');
  const url = `https://api.tomtom.com/routing/1/calculateRoute/${locs}/json?key=${encodeURIComponent(key)}` +
    `&traffic=true&travelMode=car&routeType=fastest&maxAlternatives=${points.length === 2 ? 2 : 0}&instructionsType=text&language=en-US${avoidTolls ? '&avoid=tollRoads' : ''}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Traffic routing failed (${res.status})`);
  const routes: any[] = (await res.json()).routes ?? [];
  if (!routes.length) throw new Error('No traffic route found');
  routes.sort((a, b) => (a.summary.trafficDelayInSeconds - b.summary.trafficDelayInSeconds) || (a.summary.travelTimeInSeconds - b.summary.travelTimeInSeconds));
  const parse = (r: any): RouteResult & { delay: number } => {
    const coords: LngLat[] = [];
    const legEnds: number[] = [];
    for (const leg of r.legs) {
      for (const p of leg.points) coords.push([p.longitude, p.latitude]);
      legEnds.push(coords.length - 1);
    }
    const cum = cumulative(coords);
    const maneuvers: Maneuver[] = (r.guidance?.instructions ?? [])
      .filter((i: any) => i.message)
      .map((i: any) => ({
        at: i.routeOffsetInMeters, type: TT_TYPE[i.maneuver] ?? 8, text: i.message.replace(/<[^>]+>/g, ''),
        pre: i.message.replace(/<[^>]+>/g, ''), alert: i.message.replace(/<[^>]+>/g, ''), street: i.street ?? '',
      }));
    return {
      coords, cum, meters: cum[cum.length - 1], seconds: r.summary.travelTimeInSeconds, maneuvers,
      roundabouts: maneuvers.filter((m) => m.type === 26).map((m) => m.at),
      stopsAt: legEnds.slice(0, -1).map((i) => cum[i]),
      delay: r.summary.trafficDelayInSeconds ?? 0,
    };
  };
  const best = parse(routes[0]);
  best.alternatives = routes.slice(1).map(parse);
  return best;
}

/** Elevation gain along a line (Valhalla /height). */
export async function elevationGain(line: LngLat[], server?: string): Promise<number> {
  const step = Math.max(1, Math.floor(line.length / 60));
  const shape = line.filter((_, i) => i % step === 0).map(([lon, lat]) => ({ lat, lon }));
  const res = await fetch(`${server || DEFAULT_VALHALLA}/height?json=${encodeURIComponent(JSON.stringify({ shape, range: false }))}`);
  if (!res.ok) return 0;
  const h: number[] = (await res.json()).height ?? [];
  let up = 0, down = 0;
  for (let i = 1; i < h.length; i++) {
    const d = (h[i] ?? 0) - (h[i - 1] ?? 0);
    if (d > 0) up += d; else down -= d;
  }
  return up + down;
}

/* ---------------- OSRM backup (router.project-osrm.org) ---------------- */

const OSRM_TYPE = (type: string, mod?: string): number => {
  if (type === 'arrive') return 4;
  if (type === 'depart') return 1;
  if (type === 'roundabout' || type === 'rotary' || type === 'roundabout turn') return 26;
  switch (mod) {
    case 'left': return 15;
    case 'right': return 10;
    case 'slight left': return 16;
    case 'slight right': return 9;
    case 'sharp left': return 14;
    case 'sharp right': return 11;
    case 'uturn': return 12;
    default: return 8;
  }
};

function osrmText(step: any): string {
  const m = step.maneuver ?? {};
  const name = step.name || step.ref || '';
  const onto = name ? ` onto ${name}` : '';
  switch (m.type) {
    case 'depart': return `Head out${name ? ` on ${name}` : ''}`;
    case 'arrive': return 'You have arrived';
    case 'roundabout': case 'rotary': return `Enter the roundabout, take exit ${m.exit ?? 1}${onto}`;
    case 'merge': return `Merge${onto}`;
    case 'on ramp': return `Take the ramp${onto}`;
    case 'off ramp': return `Take the exit${onto}`;
    case 'fork': return `Keep ${m.modifier?.includes('left') ? 'left' : 'right'}${onto}`;
    case 'continue': case 'new name': return `Continue${onto}`;
    default: return m.modifier ? `Turn ${m.modifier.replace('uturn', 'around')}${onto}` : `Continue${onto}`;
  }
}

async function osrmRoute(points: LngLat[], opts: Opts, through = false, kinds?: ('break' | 'through')[]): Promise<RouteResult> {
  const coords = points.map((p) => `${p[0].toFixed(6)},${p[1].toFixed(6)}`).join(';');
  const breaks = points.map((_, i) => i === 0 || i === points.length - 1 || (kinds?.[i] ?? (through ? 'through' : 'break')) === 'break');
  const ex = [opts.avoidHighways && 'motorway', opts.avoidTolls && 'toll'].filter(Boolean).join(',');
  const exclude = ex ? `&exclude=${ex}` : '';
  const alt = opts.alternates && points.length === 2 ? '&alternatives=true' : '';
  const url = `https://router.project-osrm.org/route/v1/driving/${coords}?overview=full&geometries=polyline6&steps=true${exclude}${alt}`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12000);
  const res = await fetch(url, { signal: ctrl.signal }).finally(() => clearTimeout(timer));
  if (!res.ok) throw new Error(`Backup routing failed (${res.status})`);
  const data = await res.json();
  if (!data.routes?.length) throw new Error('No route found');
  const parse = (r: any): RouteResult => {
    const line = decodePolyline(r.geometry, 6);
    const cum = cumulative(line);
    const maneuvers: Maneuver[] = [];
    const stopsAt: number[] = [];
    let at = 0;
    r.legs.forEach((leg: any, li: number) => {
      for (const step of leg.steps) {
        const isArrive = step.maneuver?.type === 'arrive';
        const lastLeg = li === r.legs.length - 1;
        if (!(isArrive && !lastLeg && !breaks[li + 1])) {
          const text = osrmText(step);
          maneuvers.push({ at, type: OSRM_TYPE(step.maneuver?.type, step.maneuver?.modifier), text, pre: text, alert: text, street: step.name ?? '' });
        }
        at += step.distance;
      }
      if (li < r.legs.length - 1 && breaks[li + 1]) stopsAt.push(at);
    });
    // OSRM step distances drift slightly from the drawn line; scale them onto it
    const scale = cum[cum.length - 1] / Math.max(1, at);
    for (const m of maneuvers) m.at *= scale;
    return {
      coords: line, cum, meters: cum[cum.length - 1], seconds: r.duration, maneuvers,
      roundabouts: maneuvers.filter((m) => m.type === 26).map((m) => m.at),
      stopsAt: stopsAt.map((x) => x * scale),
    };
  };
  const main = parse(data.routes[0]);
  main.alternatives = data.routes.slice(1).map(parse);
  return main;
}
