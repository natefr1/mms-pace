import * as Haptics from 'expo-haptics';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import * as Location from 'expo-location';
import * as Speech from 'expo-speech';
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { cloudFrom, pushRun } from '../lib/cloud';
import { fmtDur, speakDist } from '../lib/format';
import { LngLat, cumulative, dist, project, sliceAlong } from '../lib/geo';
import { hazardsAlong } from '../lib/overpass';
import { Corner, CornerStats, Hazard, Note, buildNotes, detectCorners, stats } from '../lib/paceNotes';
import { RoadGraph } from '../lib/roam';
import { Maneuver, fastestRoute, trafficEta } from '../lib/routing';
import { severityColor } from '../theme';
import { Run, Stop, Track, TrackPoint, today, uid, useStore } from './store';

export type Mode = 'idle' | 'preview' | 'nav' | 'roam';

export type Plan = {
  kind: 'route' | 'line' | 'roam';
  title: string;
  line: LngLat[];
  cum: number[];
  total: number;
  seconds: number;
  maneuvers: Maneuver[];
  corners: Corner[];
  hazards: Hazard[];
  notes: Note[];
  stats: CornerStats;
  hazardsLoading: boolean;
  geo: GeoJSON.FeatureCollection;
  stopsAt: number[];
  trackId?: string;
};

export type Fix = { at: LngLat; heading: number | null; speed: number; accuracy: number };
export type Eta = { seconds: number; delay: number; live: boolean };
export type Timer = { state: 'armed' | 'running' | 'done' | 'void'; elapsed: number; top: number; result?: Run };
export type Arrival = { title: string; meters: number; seconds: number; top: number; origin: LngLat; stops: Stop[] };
export type Builder = { pts: LngLat[]; line: LngLat[] | null; meters: number; busy: boolean };

type Session = {
  fix: Fix | null;
  permission: 'unknown' | 'granted' | 'denied';
  mode: Mode;
  stops: Stop[]; // destination is the last one
  plan: Plan | null;
  along: number;
  upcoming: Note[];
  nextManeuver: Maneuver | null;
  eta: Eta | null;
  busy: string | null;
  error: string | null;
  recording: boolean;
  recPts: TrackPoint[];
  timer: Timer | null;
  arrival: Arrival | null;
  builder: Builder | null;
  tripMeters: number;
  routeTo: (d: Stop) => Promise<void>;
  routeTrip: (stops: Stop[]) => Promise<void>;
  addStop: (s: Stop) => Promise<void>;
  removeStop: (i: number) => Promise<void>;
  previewTrack: (t: Track) => Promise<void>;
  previewLine: (title: string, line: LngLat[]) => void;
  start: () => void;
  restart: () => void;
  startRoam: () => void;
  stop: () => void;
  dismissArrival: () => void;
  clearError: () => void;
  startRecording: () => void;
  stopRecording: () => TrackPoint[];
  builderStart: () => void;
  builderTap: (p: LngLat) => void;
  builderUndo: () => void;
  builderCancel: () => void;
  builderSave: (name: string) => Track | null;
};

const Ctx = createContext<Session | null>(null);

function planGeo(line: LngLat[], cum: number[], corners: Corner[], hazards: Hazard[], stopsAt: number[]): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = [
    { type: 'Feature', properties: { kind: 'route' }, geometry: { type: 'LineString', coordinates: line } },
  ];
  for (const c of corners) {
    const seg = sliceAlong(line, cum, c.start, c.end);
    if (seg.length > 1)
      features.push({
        type: 'Feature',
        properties: { kind: 'corner', color: severityColor(c.hairpin ? 1 : c.sev) },
        geometry: { type: 'LineString', coordinates: seg },
      });
  }
  for (const h of hazards) {
    const p = sliceAlong(line, cum, h.at, h.at + 1)[0];
    if (p) features.push({ type: 'Feature', properties: { kind: 'hazard' }, geometry: { type: 'Point', coordinates: p } });
  }
  for (const a of stopsAt) {
    const p = sliceAlong(line, cum, a, a + 1)[0];
    if (p) features.push({ type: 'Feature', properties: { kind: 'stop' }, geometry: { type: 'Point', coordinates: p } });
  }
  features.push({ type: 'Feature', properties: { kind: 'dest' }, geometry: { type: 'Point', coordinates: line[line.length - 1] } });
  return { type: 'FeatureCollection', features };
}

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const store = useStore();
  const S = useRef(store.settings);
  S.current = store.settings;
  const ST = useRef(store);
  ST.current = store;

  const [fix, setFix] = useState<Fix | null>(null);
  const [permission, setPermission] = useState<Session['permission']>('unknown');
  const [mode, setMode] = useState<Mode>('idle');
  const [stops, setStops] = useState<Stop[]>([]);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [along, setAlong] = useState(0);
  const [upcoming, setUpcoming] = useState<Note[]>([]);
  const [nextManeuver, setNextManeuver] = useState<Maneuver | null>(null);
  const [eta, setEta] = useState<Eta | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [recPts, setRecPts] = useState<TrackPoint[]>([]);
  const [timer, setTimer] = useState<Timer | null>(null);
  const [arrival, setArrival] = useState<Arrival | null>(null);
  const [builder, setBuilder] = useState<Builder | null>(null);
  const [tripMeters, setTripMeters] = useState(0);

  const R = useRef({
    mode: 'idle' as Mode,
    plan: null as Plan | null,
    stops: [] as Stop[],
    origin: null as LngLat | null,
    hint: 0,
    spoken: new Set<string>(),
    navAlerted: new Set<number>(),
    navPre: new Set<number>(),
    stopsHit: new Set<number>(),
    offCount: 0,
    lastReroute: 0,
    lastTraffic: 0,
    graph: null as RoadGraph | null,
    graphLoading: false,
    roamBuilding: false,
    lastHeading: null as number | null,
    recording: false,
    recStart: 0,
    rec: [] as TrackPoint[],
    lastFix: null as Fix | null,
    lastOdo: null as { at: LngLat; t: number } | null,
    dayAdd: 0,
    dayAddS: 0,
    tripStart: 0,
    tripMeters: 0,
    tripTop: 0,
    pendingTrack: null as Track | null,
    timer: null as (Timer & { t0: number; track?: Track; voidCount: number }) | null,
  });

  const say = useCallback((text: string, kind: 'note' | 'nav', sev?: number | null) => {
    const s = S.current;
    if (s.coDriver) {
      Haptics.notificationAsync(
        sev != null && sev <= 2 ? Haptics.NotificationFeedbackType.Warning : Haptics.NotificationFeedbackType.Success,
      ).catch(() => {});
      return;
    }
    if (kind === 'note' && !s.voice) return;
    if (kind === 'nav' && !s.navVoice) return;
    Speech.speak(text, { language: 'en-US', rate: kind === 'note' ? 1.08 : 1.0 });
  }, []);

  const commitPlan = useCallback((p: Plan | null) => {
    R.current.plan = p;
    R.current.hint = 0;
    setPlan(p);
  }, []);

  const makePlan = useCallback(
    (kind: Plan['kind'], title: string, line: LngLat[], seconds: number, maneuvers: Maneuver[],
      roundabouts: number[] = [], stopsAt: number[] = [], trackId?: string): Plan => {
      const cum = cumulative(line);
      const { corners } = detectCorners(line);
      const hz: Hazard[] = roundabouts.map((at) => ({ at, kind: 'ROUNDABOUT', label: 'ROUNDABOUT' }));
      const s = S.current;
      return {
        kind, title, line, cum, total: cum[cum.length - 1], seconds, maneuvers, corners,
        hazards: hz,
        notes: buildNotes(corners, hz, s.noteMode, s.minSev),
        stats: stats(corners),
        hazardsLoading: s.hazards && kind !== 'roam',
        geo: planGeo(line, cum, corners, hz, stopsAt),
        stopsAt, trackId,
      };
    },
    [],
  );

  const loadHazards = useCallback(async (p: Plan) => {
    if (!S.current.hazards) return;
    const found = await hazardsAlong(p.line).catch(() => [] as Hazard[]);
    const cur = R.current.plan;
    if (!cur || cur.line !== p.line) return;
    const hazards = [...cur.hazards, ...found].sort((a, b) => a.at - b.at);
    const s = S.current;
    commitPlan({
      ...cur, hazards, hazardsLoading: false,
      notes: buildNotes(cur.corners, hazards, s.noteMode, s.minSev),
      geo: planGeo(cur.line, cur.cum, cur.corners, hazards, cur.stopsAt),
    });
  }, [commitPlan]);

  const refreshTraffic = useCallback(async (from: LngLat, remaining: Stop[], fallbackSeconds: number) => {
    R.current.lastTraffic = Date.now();
    const key = S.current.tomtomKey;
    const t = key ? await trafficEta([from, ...remaining.map((s) => s.at)], key) : null;
    setEta(t ? { seconds: t.seconds, delay: t.delay, live: true } : { seconds: fallbackSeconds, delay: 0, live: false });
  }, []);

  // ---- routing ---------------------------------------------------------------------
  const routeTrip = useCallback(async (list: Stop[]) => {
    const from = R.current.lastFix?.at;
    if (!from) { setError('Waiting for GPS…'); return; }
    if (!list.length) return;
    setBusy(list.length > 1 ? 'ROUTING YOUR STOPS' : 'FINDING FASTEST ROUTE');
    setError(null);
    setArrival(null);
    try {
      const r = await fastestRoute([from, ...list.map((s) => s.at)], {
        server: S.current.routingServer, imperial: S.current.imperial, avoidHighways: S.current.avoidHighways,
      });
      // label intermediate "arrive" maneuvers with the stop name
      let k = 0;
      for (const m of r.maneuvers) {
        if (m.type >= 4 && m.type <= 6 && m.at < r.meters - 30 && list[k]) {
          m.text = `Stop: ${list[k].title}`;
          m.pre = `Arriving at ${list[k].title}`;
          m.alert = `${list[k].title} coming up`;
          k++;
        }
      }
      const title = list[list.length - 1].title;
      const p = makePlan('route', title, r.coords, r.seconds, r.maneuvers, r.roundabouts, r.stopsAt);
      R.current.stops = list;
      setStops(list);
      if (R.current.mode !== 'nav') {
        R.current.origin = from;
        R.current.mode = 'preview';
        setMode('preview');
      }
      R.current.stopsHit.clear();
      commitPlan(p);
      loadHazards(p);
      refreshTraffic(from, list, r.seconds);
    } catch (e: any) {
      setError(e?.message ?? 'Routing failed');
    } finally {
      setBusy(null);
    }
  }, [commitPlan, loadHazards, makePlan, refreshTraffic]);

  const routeTo = useCallback((d: Stop) => routeTrip([d]), [routeTrip]);

  const addStop = useCallback(async (s: Stop) => {
    const cur = R.current.stops;
    const next = cur.length ? [...cur.slice(0, -1), s, cur[cur.length - 1]] : [s];
    await routeTrip(next);
  }, [routeTrip]);

  const removeStop = useCallback(async (i: number) => {
    const next = R.current.stops.filter((_, j) => j !== i);
    if (!next.length) { stopAll(); return; }
    await routeTrip(next);
  }, [routeTrip]);

  const previewLine = useCallback((title: string, line: LngLat[], trackId?: string) => {
    if (line.length < 2) return;
    const p = makePlan('line', title, line, 0, [], [], [], trackId);
    R.current.stops = [{ title, at: line[line.length - 1] }];
    setStops(R.current.stops);
    R.current.origin = R.current.lastFix?.at ?? line[0];
    commitPlan(p);
    R.current.mode = 'preview';
    setMode('preview');
    setEta(null);
    loadHazards(p);
  }, [commitPlan, loadHazards, makePlan]);

  /** Drive a saved track: navigate to its start first if you're not there, then it's timed. */
  const previewTrack = useCallback(async (t: Track) => {
    const line = t.pts.map((p) => [p[0], p[1]] as LngLat);
    const here = R.current.lastFix?.at;
    if (here && dist(here, line[0]) > 150) {
      R.current.pendingTrack = t;
      await routeTrip([{ title: `${t.name} — start`, at: line[0] }]);
    } else {
      R.current.pendingTrack = null;
      previewLine(t.name, line, t.id);
    }
  }, [previewLine, routeTrip]);

  const resetProgress = () => {
    const r = R.current;
    r.spoken.clear(); r.navAlerted.clear(); r.navPre.clear(); r.stopsHit.clear();
    r.offCount = 0;
    r.tripStart = Date.now();
    r.tripMeters = 0;
    r.tripTop = 0;
    setTripMeters(0);
    setAlong(0);
    setUpcoming([]);
    setNextManeuver(null);
  };

  const armTimer = (p: Plan) => {
    const t = p.trackId ? ST.current.tracks.find((x) => x.id === p.trackId) : undefined;
    if (!t) { R.current.timer = null; setTimer(null); return; }
    R.current.timer = { state: 'armed', elapsed: 0, top: 0, t0: 0, track: t, voidCount: 0 };
    setTimer({ state: 'armed', elapsed: 0, top: 0 });
  };

  const start = useCallback(() => {
    const p = R.current.plan;
    if (!p) return;
    resetProgress();
    armTimer(p);
    R.current.mode = 'nav';
    setMode('nav');
    activateKeepAwakeAsync('drive').catch(() => {});
    const first = p.maneuvers[0];
    if (p.trackId) say(`${p.title}. Timer starts at the line.`, 'nav');
    else if (first) say(first.pre || first.text, 'nav');
  }, [say]);

  const stopAll = useCallback(() => {
    R.current.mode = 'idle';
    setMode('idle');
    commitPlan(null);
    R.current.stops = [];
    R.current.pendingTrack = null;
    R.current.timer = null;
    setTimer(null);
    setStops([]);
    setEta(null);
    resetProgress();
    Speech.stop();
    deactivateKeepAwake('drive');
  }, [commitPlan]);

  const restart = useCallback(() => {
    const r = R.current;
    if (r.plan?.kind === 'route' && r.stops.length) {
      say('Recalculating', 'nav');
      routeTrip(r.stops).then(() => { resetProgress(); });
    } else if (r.plan) {
      resetProgress();
      armTimer(r.plan);
    }
  }, [routeTrip, say]);

  const startRoam = useCallback(() => {
    resetProgress();
    commitPlan(null);
    R.current.stops = [];
    setStops([]);
    setEta(null);
    R.current.mode = 'roam';
    setMode('roam');
    activateKeepAwakeAsync('drive').catch(() => {});
    say('Free roam', 'nav');
  }, [commitPlan, say]);

  const finishTrip = useCallback(() => {
    const r = R.current;
    const seconds = (Date.now() - r.tripStart) / 1000;
    const origin = r.origin ?? r.lastFix?.at ?? [0, 0];
    const stopsNow = r.stops.slice();
    const a: Arrival = { title: r.plan?.title ?? '', meters: r.tripMeters, seconds, top: r.tripTop, origin, stops: stopsNow };
    if (r.plan?.kind === 'route' && stopsNow.length) {
      ST.current.set('trips', (ts) => [
        { id: uid(), title: a.title, stops: stopsNow, origin, at: Date.now(), meters: a.meters, seconds },
        ...ts.filter((t) => t.title !== a.title),
      ].slice(0, 20));
    }
    const pending = r.pendingTrack;
    stopAll();
    if (pending) {
      // made it to the start line: load the track itself, ready to send
      R.current.pendingTrack = null;
      previewTrack(pending);
      say(`At the start of ${pending.name}. Hit start when ready.`, 'nav');
      return;
    }
    setArrival(a);
  }, [previewTrack, say, stopAll]);

  // ---- free roam look-ahead -------------------------------------------------------
  const rebuildRoam = useCallback(async (f: Fix) => {
    const r = R.current;
    if (r.roamBuilding) return;
    r.roamBuilding = true;
    try {
      if (!r.graph || !r.graph.covers(f.at)) {
        if (r.graphLoading) return;
        r.graphLoading = true;
        try { r.graph = await RoadGraph.load(f.at); } finally { r.graphLoading = false; }
      }
      const line = r.graph.ahead(f.at, f.heading ?? r.lastHeading, 1500);
      if (!line || r.mode !== 'roam') return;
      const cum = cumulative(line);
      const { corners } = detectCorners(line);
      const hazards: Hazard[] = [];
      for (const pt of r.graph.points) {
        if (dist(pt.at, f.at) > 1700) continue;
        const pr = project(pt.at, line, cum, 0, 100000);
        if (pr.offset < 20 && pr.along > 15)
          hazards.push({
            at: pr.along, kind: pt.kind,
            label: pt.kind === 'CAMERA' ? 'SPEED CAMERA' : pt.kind === 'RAIL' ? 'RAIL CROSSING' : 'SPEED BUMP',
          });
      }
      const s = S.current;
      const notes = buildNotes(corners, hazards, s.noteMode, s.minSev).map((n) => {
        const p = sliceAlong(line, cum, n.at, n.at + 1)[0] ?? line[0];
        return { ...n, id: `${n.text}@${p[0].toFixed(4)},${p[1].toFixed(4)}` };
      });
      commitPlan({
        kind: 'roam', title: 'FREE ROAM', line, cum, total: cum[cum.length - 1], seconds: 0,
        maneuvers: [], corners, hazards, notes, stats: stats(corners), hazardsLoading: false,
        geo: planGeo(line, cum, corners, hazards, []), stopsAt: [],
      });
      r.offCount = 0;
    } catch {
      // offline / server busy — retry on a later fix
    } finally {
      r.roamBuilding = false;
    }
  }, [commitPlan]);

  // ---- per-fix logic ------------------------------------------------------------------
  const onFix = useCallback((f: Fix) => {
    const r = R.current;
    const prev = r.lastFix;
    r.lastFix = f;
    if (f.heading != null && f.speed > 1.5) r.lastHeading = f.heading;

    // day + trip odometer (only real movement, ignore GPS jumps)
    const now = Date.now();
    if (r.lastOdo && f.accuracy < 40 && f.speed > 1) {
      const d = dist(r.lastOdo.at, f.at);
      const dt = (now - r.lastOdo.t) / 1000;
      if (d < 150 && d / Math.max(dt, 0.5) < 90) {
        r.dayAdd += d;
        r.dayAddS += dt;
        if (r.mode === 'nav' || r.mode === 'roam') {
          r.tripMeters += d;
          r.tripTop = Math.max(r.tripTop, f.speed);
        }
      }
    }
    r.lastOdo = { at: f.at, t: now };
    if (r.dayAdd > 50 || r.dayAddS > 30) {
      const add = r.dayAdd, addS = r.dayAddS;
      r.dayAdd = 0; r.dayAddS = 0;
      ST.current.set('day', (d) => (d.date === today()
        ? { ...d, meters: d.meters + add, seconds: d.seconds + addS }
        : { date: today(), meters: add, seconds: addS }));
      setTripMeters(r.tripMeters);
    }

    if (r.recording) {
      const last = r.rec[r.rec.length - 1];
      if (!last || dist([last[0], last[1]], f.at) > 3) {
        r.rec.push([f.at[0], f.at[1], (now - r.recStart) / 1000, f.speed]);
        if (r.rec.length % 5 === 0) setRecPts(r.rec.slice());
      }
    }

    if (r.mode === 'roam' && !r.plan) { rebuildRoam(f); return; }
    if ((r.mode !== 'nav' && r.mode !== 'roam') || !r.plan) return;

    const p = r.plan;
    const pr = project(f.at, p.line, p.cum, r.hint);
    r.hint = pr.index;
    const a = pr.along;
    setAlong(a);

    // timed track run
    const tm = r.timer;
    if (tm && tm.state !== 'done' && tm.state !== 'void') {
      if (tm.state === 'armed' && a > 5 && a < 80 && pr.offset < 35) {
        tm.state = 'running';
        tm.t0 = now - (a / Math.max(f.speed, 1)) * 1000; // back-date to the line
        say('Go', 'nav');
      }
      if (tm.state === 'running') {
        tm.top = Math.max(tm.top, f.speed);
        tm.elapsed = (now - tm.t0) / 1000;
        tm.voidCount = pr.offset > 60 ? tm.voidCount + 1 : 0;
        if (tm.voidCount >= 5) {
          tm.state = 'void';
          say('Run void, you left the track', 'nav');
        } else if (a > p.total - 20 && tm.track) {
          tm.state = 'done';
          const s = S.current;
          const car = ST.current.activeCar;
          const run: Run = {
            id: uid(), trackId: tm.track.id, driver: s.driverName || 'Me', createdAt: now,
            seconds: tm.elapsed, meters: p.total, topSpeed: tm.top, avgSpeed: p.total / tm.elapsed,
            car: car ? car.nickname || `${car.make} ${car.model}` : undefined,
          };
          tm.result = run;
          ST.current.set('runs', (rs) => [run, ...rs]);
          const c = cloudFrom(s);
          if (c && tm.track.shared) pushRun(c, run).catch(() => {});
          say(`Finish. ${fmtDur(tm.elapsed).toLowerCase().replace('min', 'minutes')}`, 'nav');
        }
      }
      setTimer({ state: tm.state, elapsed: tm.elapsed, top: tm.top, result: tm.result });
    }

    // off the line?
    if (pr.offset > (r.mode === 'roam' ? 30 : 50)) r.offCount++;
    else r.offCount = 0;
    if (r.offCount >= 3) {
      if (r.mode === 'roam') { r.offCount = 0; rebuildRoam(f); return; }
      if (p.kind === 'route' && r.stops.length && now - r.lastReroute > 20000) {
        r.lastReroute = now;
        r.offCount = 0;
        say('Rerouting', 'nav');
        const remaining = r.stops.filter((_, i) => !r.stopsHit.has(i));
        routeTrip(remaining.length ? remaining : r.stops);
        return;
      }
    }
    if (r.mode === 'roam' && p.total - a < 700) rebuildRoam(f);

    // pace notes
    const s = S.current;
    const lead = Math.min(450, Math.max(70, f.speed * s.leadSec));
    for (const n of p.notes) {
      if (n.at < a - 5) continue;
      if (n.at - a > lead) break;
      if (r.spoken.has(n.id)) continue;
      if (!n.hazard || s.hazards) say(n.speak, 'note', n.sev);
      r.spoken.add(n.id);
    }
    setUpcoming(p.notes.filter((n) => n.end > a - 10).slice(0, 3));

    // stops passed
    p.stopsAt.forEach((sa, i) => { if (a > sa - 20) r.stopsHit.add(i); });

    // turn-by-turn + live ETA
    if (p.kind === 'route') {
      const m = p.maneuvers.find((mm) => mm.at > a + 5) ?? null;
      setNextManeuver(m);
      if (m) {
        const d = m.at - a;
        const idx = p.maneuvers.indexOf(m);
        if (m.alert && d < Math.max(400, f.speed * 25) && d > 200 && !r.navAlerted.has(idx)) {
          r.navAlerted.add(idx);
          say(`In ${speakDist(d, s.imperial)}, ${m.alert}`, 'nav');
        }
        if (d < Math.max(60, f.speed * 7) && !r.navPre.has(idx)) {
          r.navPre.add(idx);
          r.navAlerted.add(idx);
          say(m.pre || m.text, 'nav');
        }
      }
      if (now - r.lastTraffic > 120000) {
        const remaining = r.stops.filter((_, i) => !r.stopsHit.has(i));
        refreshTraffic(f.at, remaining.length ? remaining : r.stops.slice(-1), p.seconds * Math.max(0, 1 - a / p.total));
      }
      if (p.total - a < 25) {
        say(r.pendingTrack ? 'At the start line' : 'You have arrived', 'nav');
        finishTrip();
      }
    } else if (p.kind === 'line' && p.total - a < 20) {
      if (!r.timer) say('End of route', 'nav');
      // keep the result card up for timed runs; stop navigation otherwise
      if (!r.timer) finishTrip();
      else { R.current.mode = 'idle'; setMode('idle'); deactivateKeepAwake('drive'); }
    }
  }, [finishTrip, rebuildRoam, refreshTraffic, routeTrip, say]);

  // ---- GPS ------------------------------------------------------------------------------
  useEffect(() => {
    let sub: Location.LocationSubscription | null = null;
    let cancelled = false;
    (async () => {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (cancelled) return;
      if (status !== 'granted') { setPermission('denied'); return; }
      setPermission('granted');
      sub = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.BestForNavigation, timeInterval: 1000, distanceInterval: 0 },
        (loc) => {
          const c = loc.coords;
          const f: Fix = {
            at: [c.longitude, c.latitude],
            heading: c.heading != null && c.heading >= 0 ? c.heading : null,
            speed: c.speed != null && c.speed > 0 ? c.speed : 0,
            accuracy: c.accuracy ?? 99,
          };
          setFix(f);
          onFix(f);
        },
      );
    })();
    return () => { cancelled = true; sub?.remove(); };
  }, [onFix]);

  // ---- recording -----------------------------------------------------------------------
  const startRecording = useCallback(() => {
    R.current.recording = true;
    R.current.recStart = Date.now();
    R.current.rec = [];
    setRecPts([]);
    setRecording(true);
  }, []);

  const stopRecording = useCallback(() => {
    R.current.recording = false;
    setRecording(false);
    const pts = R.current.rec.slice();
    setRecPts(pts);
    return pts;
  }, []);

  // ---- draw a track on the map ---------------------------------------------------------
  const B = useRef<Builder | null>(null);
  const updateBuilder = (b: Builder | null) => { B.current = b; setBuilder(b); };

  const snapBuilder = useCallback(async (pts: LngLat[]) => {
    if (pts.length < 2) { updateBuilder({ pts, line: null, meters: 0, busy: false }); return; }
    updateBuilder({ ...(B.current ?? { line: null, meters: 0 }), pts, busy: true });
    try {
      const r = await fastestRoute(pts, { server: S.current.routingServer, imperial: S.current.imperial }, true);
      if (B.current && B.current.pts === pts) updateBuilder({ pts, line: r.coords, meters: r.meters, busy: false });
    } catch (e: any) {
      if (B.current) updateBuilder({ ...B.current, busy: false });
      setError(e?.message ?? 'Could not snap to roads');
    }
  }, []);

  const value: Session = {
    fix, permission, mode, stops, plan, along, upcoming, nextManeuver, eta, busy, error,
    recording, recPts, timer, arrival, builder, tripMeters,
    routeTo, routeTrip, addStop, removeStop, previewTrack,
    previewLine: (t, l) => previewLine(t, l),
    start, restart, startRoam,
    stop: () => { stopAll(); },
    dismissArrival: () => { setArrival(null); setTimer(null); R.current.timer = null; commitPlan(null); setMode('idle'); R.current.mode = 'idle'; },
    clearError: () => setError(null),
    startRecording, stopRecording,
    builderStart: () => { stopAll(); updateBuilder({ pts: [], line: null, meters: 0, busy: false }); },
    builderTap: (p) => { if (B.current) snapBuilder([...B.current.pts, p]); },
    builderUndo: () => { if (B.current) snapBuilder(B.current.pts.slice(0, -1)); },
    builderCancel: () => updateBuilder(null),
    builderSave: (name) => {
      const b = B.current;
      if (!b?.line || b.line.length < 2) return null;
      const t: Track = {
        id: uid(), name: name.trim() || 'New track', createdAt: Date.now(), meters: b.meters,
        seconds: 0, topSpeed: 0, pts: b.line.map(([x, y]) => [x, y, 0, 0]), drawn: true,
        owner: S.current.driverName || 'Me',
      };
      updateBuilder(null);
      return t;
    },
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession() {
  const s = useContext(Ctx);
  if (!s) throw new Error('useSession outside provider');
  return s;
}
