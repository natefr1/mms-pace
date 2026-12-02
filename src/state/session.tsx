import * as Haptics from 'expo-haptics';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import * as Location from 'expo-location';
import * as Speech from 'expo-speech';
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { speakDist } from '../lib/format';
import { LngLat, cumulative, dist, project, sliceAlong } from '../lib/geo';
import { hazardsAlong } from '../lib/overpass';
import { Corner, CornerStats, Hazard, Note, buildNotes, detectCorners, stats } from '../lib/paceNotes';
import { RoadGraph } from '../lib/roam';
import { Maneuver, fastestRoute } from '../lib/routing';
import { severityColor } from '../theme';
import { TrackPoint, useStore } from './store';

export type Mode = 'idle' | 'preview' | 'nav' | 'roam';
export type Dest = { title: string; at: LngLat };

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
  geo: GeoJSON.FeatureCollection; // corner-coloured segments for the map
};

export type Fix = { at: LngLat; heading: number | null; speed: number; accuracy: number };

type Session = {
  fix: Fix | null;
  permission: 'unknown' | 'granted' | 'denied';
  mode: Mode;
  dest: Dest | null;
  plan: Plan | null;
  along: number;
  upcoming: Note[]; // next few notes (banner)
  nextManeuver: Maneuver | null;
  busy: string | null;
  error: string | null;
  recording: boolean;
  recPts: TrackPoint[];
  routeTo: (d: Dest) => Promise<void>;
  previewLine: (title: string, line: LngLat[]) => Promise<void>;
  start: () => void;
  startRoam: () => void;
  stop: () => void;
  clearError: () => void;
  startRecording: () => void;
  stopRecording: () => TrackPoint[];
};

const Ctx = createContext<Session | null>(null);

function planGeo(line: LngLat[], cum: number[], corners: Corner[], hazards: Hazard[]): GeoJSON.FeatureCollection {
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
    if (p) features.push({ type: 'Feature', properties: { kind: 'hazard', label: h.label }, geometry: { type: 'Point', coordinates: p } });
  }
  return { type: 'FeatureCollection', features };
}

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const store = useStore();
  const S = useRef(store.settings);
  S.current = store.settings;

  const [fix, setFix] = useState<Fix | null>(null);
  const [permission, setPermission] = useState<Session['permission']>('unknown');
  const [mode, setMode] = useState<Mode>('idle');
  const [dest, setDest] = useState<Dest | null>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [along, setAlong] = useState(0);
  const [upcoming, setUpcoming] = useState<Note[]>([]);
  const [nextManeuver, setNextManeuver] = useState<Maneuver | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [recPts, setRecPts] = useState<TrackPoint[]>([]);

  // mutable driving state (read inside the GPS callback)
  const R = useRef({
    mode: 'idle' as Mode,
    plan: null as Plan | null,
    dest: null as Dest | null,
    hint: 0,
    spoken: new Set<string>(),
    navAlerted: new Set<number>(),
    navPre: new Set<number>(),
    offCount: 0,
    lastReroute: 0,
    graph: null as RoadGraph | null,
    graphLoading: false,
    roamBuilding: false,
    lastHeading: null as number | null,
    recording: false,
    recStart: 0,
    rec: [] as TrackPoint[],
    lastFix: null as Fix | null,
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
    (kind: Plan['kind'], title: string, line: LngLat[], seconds: number, maneuvers: Maneuver[], roundabouts: number[] = []): Plan => {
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
        geo: planGeo(line, cum, corners, hz),
      };
    },
    [],
  );

  // pull OSM hazards in the background and merge them into the plan
  const loadHazards = useCallback(async (p: Plan) => {
    if (!S.current.hazards) return;
    const found = await hazardsAlong(p.line).catch(() => [] as Hazard[]);
    const cur = R.current.plan;
    if (!cur || cur.line !== p.line) return;
    const hazards = [...cur.hazards, ...found].sort((a, b) => a.at - b.at);
    const s = S.current;
    commitPlan({
      ...cur,
      hazards,
      hazardsLoading: false,
      notes: buildNotes(cur.corners, hazards, s.noteMode, s.minSev),
      geo: planGeo(cur.line, cur.cum, cur.corners, hazards),
    });
  }, [commitPlan]);

  const routeTo = useCallback(async (d: Dest) => {
    const from = R.current.lastFix?.at;
    if (!from) { setError('Waiting for GPS…'); return; }
    setBusy('FINDING FASTEST ROUTE');
    setError(null);
    try {
      const r = await fastestRoute(from, d.at, {
        server: S.current.routingServer,
        imperial: S.current.imperial,
        avoidHighways: S.current.avoidHighways,
      });
      const p = makePlan('route', d.title, r.coords, r.seconds, r.maneuvers, r.roundabouts);
      R.current.dest = d;
      setDest(d);
      commitPlan(p);
      if (R.current.mode !== 'nav') { R.current.mode = 'preview'; setMode('preview'); }
      loadHazards(p);
    } catch (e: any) {
      setError(e?.message ?? 'Routing failed');
    } finally {
      setBusy(null);
    }
  }, [commitPlan, loadHazards, makePlan]);

  const previewLine = useCallback(async (title: string, line: LngLat[]) => {
    if (line.length < 2) return;
    const p = makePlan('line', title, line, 0, []);
    R.current.dest = { title, at: line[line.length - 1] };
    setDest(R.current.dest);
    commitPlan(p);
    R.current.mode = 'preview';
    setMode('preview');
    loadHazards(p);
  }, [commitPlan, loadHazards, makePlan]);

  const resetProgress = () => {
    R.current.spoken.clear();
    R.current.navAlerted.clear();
    R.current.navPre.clear();
    R.current.offCount = 0;
    setAlong(0);
    setUpcoming([]);
    setNextManeuver(null);
  };

  const start = useCallback(() => {
    if (!R.current.plan) return;
    resetProgress();
    R.current.mode = 'nav';
    setMode('nav');
    activateKeepAwakeAsync('drive').catch(() => {});
    const first = R.current.plan.maneuvers[0];
    if (first) say(first.pre || first.text, 'nav');
  }, [say]);

  const startRoam = useCallback(() => {
    resetProgress();
    commitPlan(null);
    R.current.dest = null;
    setDest(null);
    R.current.mode = 'roam';
    setMode('roam');
    activateKeepAwakeAsync('drive').catch(() => {});
    say('Free roam', 'nav');
  }, [commitPlan, say]);

  const stop = useCallback(() => {
    R.current.mode = 'idle';
    setMode('idle');
    commitPlan(null);
    R.current.dest = null;
    setDest(null);
    resetProgress();
    Speech.stop();
    deactivateKeepAwake('drive');
  }, [commitPlan]);

  // ---- free roam look-ahead -------------------------------------------------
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
            at: pr.along,
            kind: pt.kind,
            label: pt.kind === 'CAMERA' ? 'SPEED CAMERA' : pt.kind === 'RAIL' ? 'RAIL CROSSING' : 'SPEED BUMP',
          });
      }
      const s = S.current;
      const notes = buildNotes(corners, hazards, s.noteMode, s.minSev).map((n) => {
        // world-anchored ids so a rebuilt look-ahead doesn't repeat calls
        const p = sliceAlong(line, cum, n.at, n.at + 1)[0] ?? line[0];
        return { ...n, id: `${n.text}@${p[0].toFixed(4)},${p[1].toFixed(4)}` };
      });
      commitPlan({
        kind: 'roam', title: 'FREE ROAM', line, cum, total: cum[cum.length - 1], seconds: 0,
        maneuvers: [], corners, hazards, notes, stats: stats(corners), hazardsLoading: false,
        geo: planGeo(line, cum, corners, hazards),
      });
      r.offCount = 0;
    } catch {
      // offline / Overpass busy — try again on a later fix
    } finally {
      r.roamBuilding = false;
    }
  }, [commitPlan]);

  // ---- per-fix driving logic --------------------------------------------------
  const onFix = useCallback((f: Fix) => {
    const r = R.current;
    r.lastFix = f;
    if (f.heading != null && f.speed > 1.5) r.lastHeading = f.heading;

    if (r.recording) {
      const last = r.rec[r.rec.length - 1];
      if (!last || dist([last[0], last[1]], f.at) > 3) {
        r.rec.push([f.at[0], f.at[1], (Date.now() - r.recStart) / 1000, f.speed]);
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

    // off the line?
    if (pr.offset > (r.mode === 'roam' ? 30 : 50)) r.offCount++;
    else r.offCount = 0;
    if (r.offCount >= 3) {
      if (r.mode === 'roam') { r.offCount = 0; rebuildRoam(f); return; }
      if (p.kind === 'route' && r.dest && Date.now() - r.lastReroute > 20000) {
        r.lastReroute = Date.now();
        r.offCount = 0;
        say('Rerouting', 'nav');
        routeTo(r.dest);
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

    // turn-by-turn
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
      if (p.total - a < 25) {
        say('You have arrived', 'nav');
        stop();
      }
    } else if (p.kind === 'line' && p.total - a < 25) {
      say('End of route', 'nav');
      stop();
    }
  }, [rebuildRoam, routeTo, say, stop]);

  // ---- GPS --------------------------------------------------------------------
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

  const value: Session = {
    fix, permission, mode, dest, plan, along, upcoming, nextManeuver, busy, error,
    recording, recPts,
    routeTo, previewLine, start, startRoam, stop,
    clearError: () => setError(null),
    startRecording, stopRecording,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession() {
  const s = useContext(Ctx);
  if (!s) throw new Error('useSession outside provider');
  return s;
}
