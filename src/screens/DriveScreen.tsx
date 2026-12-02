import { Camera, CameraRef, GeoJSONSource, Layer, Map, MapRef, UserLocation } from '@maplibre/maplibre-react-native';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fmtClock, fmtCountdown, fmtDist, fmtDur, fmtLap, fmtPace, fmtSpeed, rangeMeters, speedUnit } from '../lib/format';
import { LngLat, bbox, dist } from '../lib/geo';
import { heatmapGeo, onMemoryChange, predictDestination } from '../lib/memory';
import { ROUTE_MODES } from '../lib/modes';
import { compare } from '../lib/timing';
import { nearbyFuel } from '../lib/overpass';
import { Note } from '../lib/paceNotes';
import { useSession } from '../state/session';
import { today, useStore } from '../state/store';
import { C, F, R, severityColor } from '../theme';
import Glass from '../ui/Glass';
import { Body, Btn, CalloutPill, Chip, H, Icon, IconName, Label, Stat, Wordmark } from '../ui/kit';
import ClipCam from '../ui/ClipCam';
import { mapStyle } from '../ui/mapStyle';
import CruiseSheet from './CruiseSheet';
import PlaceCard, { PlaceRef } from './PlaceCard';
import { fuelState } from '../lib/fuel';
import BackroadsSheet from './BackroadsSheet';
import SearchSheet, { SearchMode } from './SearchSheet';

const MANEUVER_ICON: Record<number, IconName> = {
  9: 'arrow-top-right', 10: 'arrow-right-top', 11: 'arrow-right-bottom', 12: 'arrow-u-down-left',
  13: 'arrow-u-down-right', 14: 'arrow-left-bottom', 15: 'arrow-left-top', 16: 'arrow-top-left',
  18: 'arrow-top-right', 19: 'arrow-top-left', 20: 'arrow-top-right', 21: 'arrow-top-left',
  23: 'arrow-top-right', 24: 'arrow-top-left', 26: 'rotate-right', 27: 'rotate-right',
  4: 'flag-checkered', 5: 'flag-checkered', 6: 'flag-checkered',
};

const GLASS_TINT = 'rgba(38,38,38,0.55)';
const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };

export default function DriveScreen({ onOpenTab }: { onOpenTab: (t: string) => void }) {
  const insets = useSafeAreaInsets();
  const store = useStore();
  const { settings } = store;
  const ses = useSession();
  const cam = useRef<CameraRef>(null);
  const mapRef = useRef<MapRef>(null);
  const [place, setPlace] = useState<PlaceRef | null>(null);
  const [threeD, setThreeD] = useState(true);
  const [search, setSearch] = useState<SearchMode | null>(null);
  const [backroads, setBackroads] = useState(false);
  const [cruise, setCruise] = useState(false);
  const [clipCam, setClipCam] = useState(false);
  const [heatTick, setHeatTick] = useState(0);
  useEffect(() => onMemoryChange(() => setHeatTick((t) => t + 1)), []);
  const heat = useMemo(() => (store.showHeat ? heatmapGeo() : EMPTY), [store.showHeat, heatTick]);
  const [follow, setFollow] = useState(true);
  const driving = ses.mode === 'nav' || ses.mode === 'roam';
  const building = !!ses.builder;
  const imp = settings.imperial;

  useEffect(() => {
    if (ses.mode === 'preview' && ses.plan) {
      cam.current?.fitBounds(bbox(ses.plan.line), { padding: { top: 120, bottom: 470, left: 40, right: 40 }, duration: 800 });
    }
  }, [ses.mode, ses.plan?.line]);
  useEffect(() => { if (driving) setFollow(true); }, [driving]);
  useEffect(() => { if (building) setFollow(false); }, [building]);

  const recGeo = useMemo<GeoJSON.FeatureCollection>(() => ({
    type: 'FeatureCollection',
    features: ses.recPts.length > 1
      ? [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: ses.recPts.map((p) => [p[0], p[1]]) } }]
      : [],
  }), [ses.recPts]);

  const pinGeo = useMemo<GeoJSON.FeatureCollection>(() => ({
    type: 'FeatureCollection',
    features: store.pins.filter((p) => p.at).map((p) => ({
      type: 'Feature', properties: { name: p.name.toUpperCase() }, geometry: { type: 'Point', coordinates: p.at! },
    })),
  }), [store.pins]);

  const buildGeo = useMemo<GeoJSON.FeatureCollection>(() => {
    const b = ses.builder;
    if (!b) return EMPTY;
    const f: GeoJSON.Feature[] = b.pts.map((p) => ({ type: 'Feature', properties: { kind: 'pt' }, geometry: { type: 'Point', coordinates: p } }));
    if (b.line) f.push({ type: 'Feature', properties: { kind: 'line' }, geometry: { type: 'LineString', coordinates: b.line } });
    return { type: 'FeatureCollection', features: f };
  }, [ses.builder]);

  const startCenter = (ses.fix?.at ?? [-95.3698, 29.7604]) as [number, number];
  const altGeo = useMemo<GeoJSON.FeatureCollection>(() => ({
    type: 'FeatureCollection',
    features: ses.mode === 'preview'
      ? ses.options.map((o, i) => ({ i, o })).filter(({ i }) => i !== ses.optionIndex)
        .map(({ o, i }) => ({ type: 'Feature', properties: { i }, geometry: { type: 'LineString', coordinates: o.coords } }))
      : [],
  }), [ses.options, ses.optionIndex, ses.mode]);

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <Map
        style={StyleSheet.absoluteFill}
        mapStyle={mapStyle}
        logo={false}
        compass={false}
        attribution={false}
        tintColor={C.accent}
        ref={mapRef}
        onPress={async (e) => {
          if (building) { ses.builderTap(e.nativeEvent.lngLat as LngLat); return; }
          if (driving) return;
          // tap a business on the map → its card
          const pt = e.nativeEvent.point as any;
          const feats = await mapRef.current?.queryRenderedFeatures([pt[0] ?? pt.x, pt[1] ?? pt.y] as any, { layers: ['poi-dot', 'poi-label'] }).catch(() => []);
          const f = feats?.[0];
          if (f?.properties?.name) {
            const g: any = f.geometry;
            setPlace({ title: f.properties.name, at: (g?.coordinates ?? e.nativeEvent.lngLat) as LngLat, category: String(f.properties.subclass ?? f.properties.class ?? '').replace(/_/g, ' ') });
          }
        }}
        onRegionWillChange={(e) => { if (e.nativeEvent.userInteraction) setFollow(false); }}
      >
        <Camera
          ref={cam}
          initialViewState={{ center: startCenter, zoom: 13 }}
          trackUserLocation={follow && ses.mode !== 'preview' ? (driving ? 'course' : 'default') : undefined}
          zoom={driving && follow ? 16.2 : undefined}
          pitch={driving && follow ? 55 : follow && ses.mode === 'idle' ? (threeD ? 50 : 0) : undefined}
        />
        <GeoJSONSource id="heat" data={heat}>
          <Layer id="heat-layer" type="heatmap" maxzoom={17}
            paint={{
              'heatmap-weight': ['interpolate', ['linear'], ['get', 'n'], 1, 0.4, 10, 1],
              'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 8, 0.6, 15, 1.6],
              'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 8, 2, 13, 6, 16, 12],
              'heatmap-color': ['interpolate', ['linear'], ['heatmap-density'],
                0, 'rgba(52,211,198,0)', 0.2, 'rgba(52,211,198,0.35)', 0.5, 'rgba(52,211,198,0.7)', 0.8, '#E0A43A', 1, '#E5484D'],
              'heatmap-opacity': 0.85,
            }} />
        </GeoJSONSource>
        <GeoJSONSource id="pins" data={pinGeo}>
          <Layer id="pin-dot" type="circle" paint={{ 'circle-radius': 7, 'circle-color': C.bronze, 'circle-stroke-color': C.accent, 'circle-stroke-width': 2 }} />
          <Layer id="pin-label" type="symbol" minzoom={11}
            layout={{ 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Bold'], 'text-size': 11, 'text-offset': [0, 1.3], 'text-letter-spacing': 0.12 }}
            paint={{ 'text-color': C.accent, 'text-halo-color': '#111', 'text-halo-width': 1.5 }} />
        </GeoJSONSource>
        <GeoJSONSource id="rec" data={recGeo}>
          <Layer id="rec-line" type="line" paint={{ 'line-color': C.hard, 'line-width': 3, 'line-opacity': 0.8, 'line-dasharray': [1, 1.5] }} />
        </GeoJSONSource>
        <GeoJSONSource id="alts" data={altGeo}>
          <Layer id="alt-line" type="line" layout={{ 'line-cap': 'round', 'line-join': 'round' }}
            paint={{ 'line-color': '#8A8F8E', 'line-width': 5, 'line-opacity': 0.75 }} />
        </GeoJSONSource>
        <GeoJSONSource id="plan" data={ses.plan?.geo ?? EMPTY}>
          <Layer id="route-glow" type="line" filter={['==', ['get', 'kind'], 'route']}
            layout={{ 'line-cap': 'round', 'line-join': 'round' }}
            paint={{ 'line-color': C.accent, 'line-width': 18, 'line-opacity': 0.3, 'line-blur': 6 }} />
          <Layer id="route-casing" type="line" filter={['==', ['get', 'kind'], 'route']}
            layout={{ 'line-cap': 'round', 'line-join': 'round' }}
            paint={{ 'line-color': '#0B0B0B', 'line-width': 10 }} />
          <Layer id="route-line" type="line" filter={['==', ['get', 'kind'], 'route']}
            layout={{ 'line-cap': 'round', 'line-join': 'round' }}
            paint={{ 'line-color': '#FFFFFF', 'line-width': 6 }} />
          <Layer id="route-corners" type="line" filter={['==', ['get', 'kind'], 'corner']}
            layout={{ 'line-cap': 'round', 'line-join': 'round' }}
            paint={{ 'line-color': ['get', 'color'], 'line-width': 6 }} />
          <Layer id="hazards" type="circle" filter={['==', ['get', 'kind'], 'hazard']}
            paint={{ 'circle-radius': 5, 'circle-color': C.hazard, 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 }} />
          <Layer id="stops" type="circle" filter={['==', ['get', 'kind'], 'stop']}
            paint={{ 'circle-radius': 9, 'circle-color': C.bronze, 'circle-stroke-color': '#fff', 'circle-stroke-width': 3 }} />
          <Layer id="dest" type="circle" filter={['==', ['get', 'kind'], 'dest']}
            paint={{ 'circle-radius': 10, 'circle-color': C.accent, 'circle-stroke-color': '#fff', 'circle-stroke-width': 3 }} />
        </GeoJSONSource>
        <GeoJSONSource id="builder" data={buildGeo}>
          <Layer id="build-line" type="line" filter={['==', ['get', 'kind'], 'line']}
            layout={{ 'line-cap': 'round', 'line-join': 'round' }}
            paint={{ 'line-color': C.accent, 'line-width': 6 }} />
          <Layer id="build-pt" type="circle" filter={['==', ['get', 'kind'], 'pt']}
            paint={{ 'circle-radius': 7, 'circle-color': '#fff', 'circle-stroke-color': C.accent, 'circle-stroke-width': 3 }} />
        </GeoJSONSource>
        <UserLocation heading accuracy={false} />
      </Map>

      {/* ---------- TOP ---------- */}
      <View style={[st.top, { paddingTop: insets.top + 8 }]} pointerEvents="box-none">
        {!driving && !building && ses.mode !== 'preview' && !ses.arrival && (
          <>
            <View style={st.brandRow}>
              <Wordmark size={20} />
              <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
                {ses.recording && <Chip icon="record-circle" color={C.hard} text={`REC ${fmtDist(ses.tripMeters, imp)}`} />}
                <Pressable onPress={() => { setThreeD(!threeD); setFollow(true); }} style={[st.mapBtn, threeD && { backgroundColor: C.accent }]}>
                  <Text style={{ fontFamily: F.display, fontSize: 13, color: threeD ? C.onAccent : C.accent }}>3D</Text>
                </Pressable>
                <Pressable onPress={() => store.set('showHeat', !store.showHeat)} style={[st.mapBtn, store.showHeat && { backgroundColor: C.accent }]}>
                  <Icon name="fire" size={18} color={store.showHeat ? C.onAccent : C.accent} />
                </Pressable>
              </View>
            </View>
            <Pressable onPress={() => setSearch('go')}>
              <Glass style={st.search} tint={GLASS_TINT} interactive>
                <Icon name="magnify" size={22} color={C.accent} />
                <Text style={st.searchText}>WHERE TO?</Text>
                <Text style={st.fastest}>{settings.tomtomKey ? 'LIVE TRAFFIC' : 'FASTEST'}</Text>
              </Glass>
            </Pressable>
            <QuickPins onGo={(s) => ses.routeTo(s)} />
            <Routine />
          </>
        )}
        {building && <BuilderTop />}
        {ses.mode === 'nav' && ses.plan?.kind === 'route' && ses.nextManeuver && (
          <Glass style={st.maneuver} tint={GLASS_TINT}>
            <View style={st.maneuverIcon}><Icon name={MANEUVER_ICON[ses.nextManeuver.type] ?? 'arrow-up'} size={34} color={C.onAccent} /></View>
            <View style={{ flex: 1 }}>
              <Text style={st.maneuverDist}>{fmtDist(ses.nextManeuver.at - ses.along, imp)}</Text>
              <Text style={st.maneuverText} numberOfLines={2}>{ses.nextManeuver.text}</Text>
            </View>
          </Glass>
        )}
        {ses.timer && ses.timer.state !== 'done' && driving && <TimerPill />}
        {clipCam && driving && <View style={{ position: 'absolute', right: 14, top: insets.top + 96 }}><ClipCam onClose={() => setClipCam(false)} /></View>}
        {driving && <CalloutStack notes={ses.upcoming} along={ses.along} imperial={imp} roam={ses.mode === 'roam'} loading={!ses.plan} />}
      </View>

      {/* ---------- BOTTOM ---------- */}
      <View style={[st.bottom, { paddingBottom: driving || building || ses.mode === 'preview' ? insets.bottom + 10 : insets.bottom + 92 }]} pointerEvents="box-none">
        {!follow && !building && (
          <Pressable style={st.recenter} onPress={() => setFollow(true)}>
            <Icon name="crosshairs-gps" size={22} color={C.accent} />
          </Pressable>
        )}
        {ses.error && (
          <Pressable onPress={ses.clearError} style={[st.toast, { borderColor: C.hard }]}>
            <Body>{ses.error}</Body>
          </Pressable>
        )}
        {ses.busy && (
          <View style={[st.toast, { flexDirection: 'row', gap: 10, alignItems: 'center' }]}>
            <ActivityIndicator color={C.accent} />
            <Text style={st.busy}>{ses.busy}</Text>
          </View>
        )}

        {ses.timer?.state === 'done' ? <RunResult /> : ses.arrival ? <ArrivalCard /> : null}

        {ses.mode === 'idle' && !building && !ses.arrival && ses.timer?.state !== 'done' && (
          <>
            <IdleStats />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Btn title="Free Roam" icon="steering" onPress={ses.startRoam} style={{ flex: 1.15 }} />
              <Btn title="Cruise" icon="weather-sunset" kind="bronze" onPress={() => setCruise(true)} style={{ flex: 1 }} />
            </View>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Btn title="Find a drive" icon="compass-rose" kind="bronze" onPress={() => setBackroads(true)} style={{ flex: 1 }} />
              <Btn
                title={ses.recording ? 'Stop' : 'Record'}
                icon={ses.recording ? 'stop' : 'record-circle-outline'}
                kind={ses.recording ? 'danger' : 'ghost'}
                onPress={() => (ses.recording ? onOpenTab('tracks') : ses.startRecording())}
              />
            </View>
          </>
        )}

        {ses.mode === 'preview' && ses.plan && <PreviewSheet onAddStop={() => setSearch('stop')} />}
        {driving && <Hud clip={clipCam} onClip={() => setClipCam((c) => !c)} />}
        {building && <BuilderBar onSaved={() => onOpenTab('tracks')} />}
      </View>

      {search && <SearchSheet mode={search} onClose={() => setSearch(null)} onOpenPlace={setPlace} />}
      {place && <PlaceCard place={place} onClose={() => setPlace(null)} />}
      {backroads && <BackroadsSheet onClose={() => setBackroads(false)} />}
      {cruise && <CruiseSheet onClose={() => setCruise(false)} />}
    </View>
  );
}

/* ---------------------------------------------------------------- idle */

function QuickPins({ onGo }: { onGo: (s: { title: string; at: LngLat }) => void }) {
  const { pins } = useStore();
  const set = pins.filter((p) => p.at);
  if (!set.length) return null;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
      {set.slice(0, 5).map((p) => (
        <Pressable key={p.id} onPress={() => onGo({ title: p.name, at: p.at! })} style={st.quickPin}>
          <Icon name={p.icon as any} size={14} color={C.accent} />
          <Text style={st.quickPinT}>{p.name.toUpperCase()}</Text>
        </Pressable>
      ))}
    </View>
  );
}

function Routine() {
  const { pins } = useStore();
  const ses = useSession();
  const [tick, setTick] = useState(0);
  useEffect(() => { const t = setInterval(() => setTick((x) => x + 1), 60000); return () => clearInterval(t); }, []);
  const guess = useMemo(() => predictDestination(ses.fix?.at ?? null), [tick, ses.fix == null]);
  if (!guess) return null;
  const pin = pins.find((p) => p.at && dist(p.at, guess.at) < 250);
  const name = pin?.name ?? 'your usual spot';
  return (
    <Pressable onPress={() => ses.routeTo({ title: pin?.name ?? 'Usual spot', at: guess.at })} style={st.routine}>
      <Icon name="brain" size={16} color={C.onAccent} />
      <Text style={st.routineT} numberOfLines={1}>HEADING TO {name.toUpperCase()}? · USUALLY {guess.usual}</Text>
    </Pressable>
  );
}

function IdleStats() {
  const { settings, day } = useStore();
  const ses = useSession();
  const imp = settings.imperial;
  const v = ses.fix?.speed ?? 0;
  const dayM = day.date === today() ? day.meters : 0;
  const store = useStore();
  const fuel = store.activeCar ? fuelState(store.activeCar, store.fuelFrac, store.gas) : null;
  return (
    <Glass style={st.idleStats} tint={GLASS_TINT}>
      <MiniStat v={String(fmtSpeed(v, imp))} u={speedUnit(imp)} />
      <MiniStat v={String(fmtPace(v))} u="M/MIN PACE" />
      {fuel && <MiniStat v={fmtDist(fuel.rangeM, imp).split(' ')[0]} u={`${fmtDist(fuel.rangeM, imp).split(' ')[1]} RANGE`} color={fuel.pct <= 15 ? C.hard : C.accent} />}
      <MiniStat v={fmtDist(dayM, imp).split(' ')[0]} u={`${fmtDist(dayM, imp).split(' ')[1]} TODAY`} />
    </Glass>
  );
}

function MiniStat({ v, u, color = C.text }: { v: string; u: string; color?: string }) {
  return (
    <View style={{ alignItems: 'center', flex: 1 }}>
      <Text style={{ fontFamily: F.display, fontSize: 24, color }} numberOfLines={1}>{v}</Text>
      <Text style={st.miniU} numberOfLines={1}>{u}</Text>
    </View>
  );
}

/* ---------------------------------------------------------------- driving */

function Hud({ clip, onClip }: { clip: boolean; onClip: () => void }) {
  const { settings, day } = useStore();
  const ses = useSession();
  const imp = settings.imperial;
  const p = ses.plan;
  const v = ses.fix?.speed ?? 0;
  const left = p && p.kind !== 'roam' ? Math.max(0, p.total - ses.along) : 0;
  // live (TomTom) ETAs refresh every 2 min from where you are; otherwise scale the routed time
  const etaS = ses.eta?.live ? ses.eta.seconds : p?.seconds ? p.seconds * (left / p.total) : 0;
  const dayM = day.date === today() ? day.meters : 0;
  const live = ses.eta?.live;
  const late = (ses.eta?.delay ?? 0) > 60;
  const store = useStore();
  const fuel = store.activeCar ? fuelState(store.activeCar, store.fuelFrac, store.gas) : null;
  return (
    <Glass style={st.hud} tint={GLASS_TINT}>
      <View style={{ alignItems: 'center', minWidth: 78 }}>
        <Text style={st.speed}>{fmtSpeed(v, imp)}</Text>
        <Text style={st.miniU}>{speedUnit(imp)}</Text>
      </View>
      <View style={st.grid}>
        {p?.kind === 'roam' || !p ? (
          <>
            <Cell v="ROAM" u="MODE" />
            <Cell v={fmtDist(ses.tripMeters, imp)} u="THIS DRIVE" />
          </>
        ) : (
          <>
            <Cell v={etaS ? fmtClock(etaS) : '—'} u={etaS ? `${fmtDur(etaS)}${live ? (late ? ' · TRAFFIC' : ' · LIVE') : ''}` : 'ARRIVE'}
              color={live ? (late ? C.medium : C.accent) : C.text} />
            <Cell v={fmtDist(left, imp)} u="LEFT" />
          </>
        )}
        <Cell v={String(fmtPace(v))} u="M/MIN PACE" />
        <Cell v={fmtDist(dayM, imp)} u="TODAY" />
        {fuel && <Cell v={fmtDist(fuel.rangeM, imp)} u={`RANGE · ${fuel.pct}%`} color={fuel.pct <= 15 ? C.hard : C.text} />}
      </View>
      <View style={{ gap: 8 }}>
        <Pressable onPress={onClip} style={[st.roundBtn, clip && { backgroundColor: C.accent }]}><Icon name="video" size={20} color={clip ? C.onAccent : C.text} /></Pressable>
        <Pressable onPress={ses.restart} style={st.roundBtn}><Icon name="restart" size={20} color={C.text} /></Pressable>
        <Pressable onPress={ses.stop} style={[st.roundBtn, { backgroundColor: C.hard }]}><Icon name="close" size={22} color="#fff" /></Pressable>
      </View>
    </Glass>
  );
}

function Cell({ v, u, color = C.text }: { v: string; u: string; color?: string }) {
  return (
    <View style={{ width: '33.3%', paddingVertical: 3 }}>
      <Text style={{ fontFamily: F.display, fontSize: 20, color }} numberOfLines={1}>{v}</Text>
      <Text style={st.miniU} numberOfLines={1}>{u}</Text>
    </View>
  );
}

function TimerPill() {
  const t = useSession().timer!;
  const label = t.state === 'armed' ? 'TIMER ARMED · CROSS THE LINE' : t.state === 'void' ? 'RUN VOID' : `${t.lap > 1 ? `L${t.lap}  ` : ''}${fmtLap(t.elapsed)}`;
  return (
    <View style={{ alignItems: 'center', gap: 4 }}>
      {t.state === 'running' && t.delta != null && (
        <Text style={[st.delta, { backgroundColor: t.delta <= 0 ? C.accent : C.hard, color: t.delta <= 0 ? C.onAccent : '#fff' }]}>
          {t.delta <= 0 ? '−' : '+'}{Math.abs(t.delta).toFixed(1)}
        </Text>
      )}
      <View style={[st.timer, t.state === 'void' && { backgroundColor: C.hard }, t.state === 'running' && { backgroundColor: C.accent }]}>
        <Icon name="timer-outline" size={18} color={t.state === 'running' ? C.onAccent : C.text} />
        <Text style={[st.timerT, t.state === 'running' && { color: C.onAccent, fontSize: 26 }]}>{label}</Text>
      </View>
    </View>
  );
}

/** Rods co-driver stack: countdown, big callout pill, next calls fading below */
function CalloutStack({ notes, along, imperial, roam, loading }: {
  notes: Note[]; along: number; imperial: boolean; roam: boolean; loading: boolean;
}) {
  const [cur, next, after] = notes;
  if (!cur)
    return (
      <View style={st.stack}>
        <Text style={st.faint}>{loading ? 'READING THE ROAD…' : roam ? 'STRAIGHT · NO CALLS' : 'NO CALLS AHEAD'}</Text>
      </View>
    );
  const d = cur.at - along;
  return (
    <View style={st.stack}>
      <Text style={st.countdown}>{d > 0 ? fmtCountdown(d, imperial) : 'NOW'}</Text>
      <CalloutPill text={cur.text} sev={cur.sev} hazard={cur.hazard} />
      {next && (
        <Text style={[st.faint, { color: next.hazard ? C.hard : next.sev ? severityColor(next.sev) : C.text60 }]}>
          {fmtCountdown(next.at - along, imperial)} · {next.text}
        </Text>
      )}
      {after && <Text style={[st.faint, { opacity: 0.45 }]}>{after.text}</Text>}
    </View>
  );
}

/* ---------------------------------------------------------------- preview */

function PreviewSheet({ onAddStop }: { onAddStop: () => void }) {
  const store = useStore();
  const ses = useSession();
  const p = ses.plan!;
  const imp = store.settings.imperial;
  const count = (k: string) => p.hazards.filter((h) => h.kind === k).length;
  const surfaces = p.hazards.filter((h) => h.kind === 'SURFACE_IN').length;
  const etaS = ses.eta?.seconds ?? p.seconds;
  return (
    <View style={st.sheet}>
      <Label icon={p.trackId ? 'timer-outline' : 'map-marker-path'}>
        {p.trackId ? 'Timed track' : p.kind === 'route'
          ? `${ROUTE_MODES.find((m) => m.k === store.routeMode)?.label ?? 'Fastest'} route${ses.eta?.live ? ' · live traffic' : ''}`
          : 'Saved track'}
      </Label>
      <H a={p.title} size={26} style={{ marginTop: 2 }} />
      {p.kind === 'route' && !p.trackId && (
        <View style={{ flexDirection: 'row', gap: 6, marginTop: 8 }}>
          {ROUTE_MODES.map((m) => {
            const on = store.routeMode === m.k;
            return (
              <Pressable key={m.k} onPress={() => { store.set('routeMode', m.k); ses.routeTrip(ses.stops, m.k); }}
                style={[st.mode, on && { backgroundColor: C.accent, borderColor: C.accent }]}>
                <Icon name={m.icon as any} size={14} color={on ? C.onAccent : C.accent} />
                <Text style={[st.modeT, on && { color: C.onAccent }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{m.label.toUpperCase()}</Text>
              </Pressable>
            );
          })}
        </View>
      )}
      {p.kind === 'route' && !p.trackId && (
        <View style={{ flexDirection: 'row', gap: 6, marginTop: 6 }}>
          <Pressable onPress={() => { store.setSetting('avoidTolls', !store.settings.avoidTolls); setTimeout(() => ses.routeTrip(ses.stops), 50); }}
            style={[st.toggle, store.settings.avoidTolls && { backgroundColor: C.accent, borderColor: C.accent }]}>
            <Icon name="cash-remove" size={14} color={store.settings.avoidTolls ? C.onAccent : C.accent} />
            <Text style={[st.modeT, store.settings.avoidTolls && { color: C.onAccent }]}>NO TOLLS</Text>
          </Pressable>
          <Pressable onPress={() => { store.setSetting('avoidHighways', !store.settings.avoidHighways); setTimeout(() => ses.routeTrip(ses.stops), 50); }}
            style={[st.toggle, store.settings.avoidHighways && { backgroundColor: C.accent, borderColor: C.accent }]}>
            <Icon name="highway" size={14} color={store.settings.avoidHighways ? C.onAccent : C.accent} />
            <Text style={[st.modeT, store.settings.avoidHighways && { color: C.onAccent }]}>NO HIGHWAYS</Text>
          </Pressable>
        </View>
      )}
      {ses.options.length > 1 && (
        <View style={{ flexDirection: 'row', gap: 6, marginTop: 8 }}>
          {ses.options.map((o, i) => {
            const on = i === ses.optionIndex;
            const best = Math.min(...ses.options.map((x) => x.seconds));
            const extra = Math.round((o.seconds - best) / 60);
            return (
              <Pressable key={i} onPress={() => ses.chooseOption(i)} style={[st.option, on && { borderColor: C.accent, backgroundColor: C.accentDim }]}>
                <Text style={[st.optionT, on && { color: C.accent }]}>{fmtDur(o.seconds)}</Text>
                <Text style={st.optionS} numberOfLines={1}>{fmtDist(o.meters, imp)}{o.hasToll ? ' · TOLL' : ''}</Text>
                <Text style={st.optionS} numberOfLines={1}>{i === 0 ? 'BEST' : extra > 0 ? `+${extra} MIN` : 'SIMILAR'}</Text>
              </Pressable>
            );
          })}
        </View>
      )}
      {(ses.routeNote || ses.improving) && p.kind === 'route' && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 }}>
          {ses.improving && <ActivityIndicator size="small" color={C.accent} />}
          <Body dim style={{ fontSize: 12, flex: 1 }}>{ses.improving ?? ses.routeNote}</Body>
        </View>
      )}

      {p.kind === 'route' && (
        <View style={{ marginTop: 8, gap: 4 }}>
          {ses.stops.map((s, i) => (
            <View key={i} style={st.stopRow}>
              <View style={[st.stopDot, i === ses.stops.length - 1 && { backgroundColor: C.accent }]}>
                <Text style={st.stopN}>{i === ses.stops.length - 1 ? '★' : i + 1}</Text>
              </View>
              <Text style={st.stopT} numberOfLines={1}>{s.title.toUpperCase()}</Text>
              {ses.stops.length > 1 && (
                <Pressable hitSlop={10} onPress={() => ses.removeStop(i)}><Icon name="close-circle" size={20} color={C.text40} /></Pressable>
              )}
            </View>
          ))}
          <Pressable onPress={onAddStop} style={st.addStop}>
            <Icon name="plus" size={16} color={C.accent} />
            <Text style={st.addStopT}>ADD STOP</Text>
          </Pressable>
        </View>
      )}

      <View style={{ flexDirection: 'row', gap: 20, marginTop: 10 }}>
        <Stat value={fmtDist(p.total, imp).split(' ')[0]} unit={fmtDist(p.total, imp).split(' ')[1]} label="Distance" />
        {etaS > 0 && <Stat value={fmtDur(etaS)} label={ses.eta?.live && ses.eta.delay > 60 ? `+${Math.round(ses.eta.delay / 60)}m traffic` : 'Drive time'}
          color={ses.eta?.live ? (ses.eta.delay > 60 ? C.medium : C.accent) : C.text} />}
        <Stat value={p.corners.length} label="Corners" color={C.accent} />
      </View>
      <SeverityStrip />
      <View style={st.chips}>
        <Chip text={`Hard ${p.stats.hard}`} color={C.hard} />
        <Chip text={`Med ${p.stats.medium}`} color={C.medium} />
        <Chip text={`Easy ${p.stats.easy}`} color={C.easy} />
        {p.hazardsLoading ? (
          <Chip icon="dots-horizontal" text="Scanning…" color={C.text60} />
        ) : (
          <>
            {count('BUMP') > 0 && <Chip icon="car-brake-alert" text={`Bumps ${count('BUMP')}`} color={C.medium} />}
            {count('CAMERA') > 0 && <Chip icon="cctv" text={`Cams ${count('CAMERA')}`} color={C.hard} />}
            {surfaces > 0 && <Chip icon="road-variant" text={`Surface ${surfaces}`} color={C.text60} />}
          </>
        )}
      </View>

      {p.kind === 'route' && !p.trackId && <FuelCheck />}

      <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
        <Btn title="Start" icon="flag-checkered" onPress={ses.start} style={{ flex: 1 }} />
        <Btn title="" icon="close" kind="ghost" onPress={ses.stop} />
      </View>
    </View>
  );
}

/** Trip prep lives here now: fuel level → can you make it there and back? */
function FuelCheck() {
  const store = useStore();
  const ses = useSession();
  const car = store.activeCar;
  const [busy, setBusy] = useState(false);
  const p = ses.plan!;
  const imp = store.settings.imperial;
  if (!car) return null;
  const range = rangeMeters(car, store.fuelFrac, store.driveStyle, store.settings);
  const need = p.total * 2;
  const ok = range >= need * 1.1;
  const eighths = Math.round(store.fuelFrac * 8);
  const gasStop = async () => {
    if (!ses.fix) return;
    setBusy(true);
    try {
      const f = (await nearbyFuel(ses.fix.at))[0];
      if (f) await ses.addStop({ title: f.name, at: f.at });
    } catch {}
    setBusy(false);
  };
  return (
    <View style={[st.fuel, { borderColor: ok ? C.border : C.hard }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Icon name="gas-station" size={16} color={ok ? C.accent : C.hard} />
        <Text style={[st.fuelT, { color: ok ? C.accent : C.hard }]}>
          {ok ? `GOOD TO GO · ${fmtDist(range, imp)} RANGE` : `FUEL UP · SHORT ${fmtDist(need * 1.1 - range, imp)} ROUND TRIP`}
        </Text>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8 }}>
        <Text style={st.gaugeEnd}>E</Text>
        {Array.from({ length: 8 }, (_, i) => (
          <Pressable key={i} onPress={() => store.set('fuelFrac', (i + 1) / 8 === store.fuelFrac ? i / 8 : (i + 1) / 8)}
            style={{ flex: 1, height: 18, borderRadius: 3, backgroundColor: i < eighths ? (eighths <= 2 ? C.hard : C.accent) : C.surfaceHi }} />
        ))}
        <Text style={st.gaugeEnd}>F</Text>
        {!ok && <Btn small kind="bronze" title={busy ? '…' : 'Gas stop'} onPress={gasStop} style={{ marginLeft: 6, paddingHorizontal: 10 }} />}
      </View>
    </View>
  );
}

function SeverityStrip() {
  const p = useSession().plan!;
  return (
    <View style={st.strip}>
      {p.corners.map((c, i) => (
        <View key={i} style={{
          position: 'absolute', left: `${(c.start / p.total) * 100}%`,
          width: `${Math.max(0.6, ((c.end - c.start) / p.total) * 100)}%`, top: 0, bottom: 0,
          backgroundColor: severityColor(c.hairpin ? 1 : c.sev),
        }} />
      ))}
    </View>
  );
}

/* ---------------------------------------------------------------- end of trip */

function ArrivalCard() {
  const { settings, pins } = useStore();
  const ses = useSession();
  const a = ses.arrival!;
  const imp = settings.imperial;
  const home = pins.find((p) => p.kind === 'home' && p.at);
  return (
    <View style={st.sheet}>
      <Label icon="flag-checkered">Arrived</Label>
      <H a={a.title} size={26} />
      <View style={{ flexDirection: 'row', gap: 20, marginTop: 10 }}>
        <Stat value={fmtDist(a.meters, imp)} label="Driven" />
        <Stat value={fmtDur(a.seconds)} label="Time" />
        <Stat value={fmtSpeed(a.top, imp)} unit={speedUnit(imp)} label="Top" color={C.accent} />
      </View>
      {a.vsLast && (
        <View style={{ marginTop: 10, gap: 4 }}>
          <Text style={[st.cmpHead, { color: a.vsLast.total <= 0 ? C.accent : C.hard }]}>
            {a.vsLast.total <= 0 ? `${fmtDur(-a.vsLast.total)} FASTER` : `${fmtDur(a.vsLast.total)} SLOWER`} THAN LAST TIME
          </Text>
          {a.vsLast.turns.map((t, i) => (
            <Text key={i} style={st.cmpRow} numberOfLines={1}>
              <Text style={{ color: t.delta > 0 ? C.hard : C.accent }}>{t.delta > 0 ? '+' : '−'}{Math.abs(Math.round(t.delta))}s </Text>
              {t.text}
            </Text>
          ))}
        </View>
      )}
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 14 }}>
        <Btn small title="Head back" icon="keyboard-return" style={{ flex: 1 }}
          onPress={() => ses.routeTo({ title: 'Back to start', at: a.origin })} />
        {home && <Btn small kind="bronze" title="Home" icon="home" onPress={() => ses.routeTo({ title: home.name, at: home.at! })} />}
        <Btn small kind="ghost" title="Done" onPress={ses.dismissArrival} />
      </View>
    </View>
  );
}

function RunResult() {
  const store = useStore();
  const ses = useSession();
  const r = ses.timer!.result!;
  const imp = store.settings.imperial;
  const board = store.runs.filter((x) => x.trackId === r.trackId).sort((a, b) => a.seconds - b.seconds);
  const pos = board.findIndex((x) => x.id === r.id) + 1;
  const track = store.tracks.find((t) => t.id === r.trackId);
  const ref = board.find((x) => x.id !== r.id && x.splits);
  const cmp = r.splits && ref?.splits ? compare(r.splits, ref.splits, (ms) => `${fmtSpeed(ms, imp)} ${speedUnit(imp).toLowerCase()}`) : null;
  return (
    <View style={[st.sheet, { borderColor: C.accent }]}>
      <Label icon="trophy">{pos === 1 ? 'New record' : `P${pos} of ${board.length}`}</Label>
      <H a={track?.name ?? 'Run'} size={26} />
      <View style={{ flexDirection: 'row', gap: 18, marginTop: 10 }}>
        <Stat value={fmtLap(r.seconds)} label="Time" color={C.accent} />
        <Stat value={fmtPace(r.avgSpeed)} unit="M/MIN" label="Pace" />
        <Stat value={fmtSpeed(r.topSpeed, imp)} unit={speedUnit(imp)} label="Top" />
      </View>
      {cmp && ref && (
        <View style={{ marginTop: 10, gap: 4 }}>
          <Text style={[st.cmpHead, { color: cmp.total <= 0 ? C.accent : C.hard }]}>
            {cmp.total <= 0 ? '−' : '+'}{Math.abs(cmp.total).toFixed(1)}S VS {ref.driver.toUpperCase()}'S BEST
          </Text>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            {cmp.sectors.map((d, i) => (
              <Text key={i} style={[st.sector, { backgroundColor: d <= 0 ? C.accentDim : 'rgba(229,72,77,0.18)', color: d <= 0 ? C.accent : C.hard }]}>
                S{i + 1} {d <= 0 ? '−' : '+'}{Math.abs(d).toFixed(1)}
              </Text>
            ))}
          </View>
          {cmp.losses.map((l, i) => (
            <Text key={i} style={st.cmpRow} numberOfLines={2}>
              <Text style={{ color: C.hard }}>+{l.delta.toFixed(1)}s </Text>{l.label}{l.why ? ` · ${l.why}` : ''}
            </Text>
          ))}
        </View>
      )}
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 14 }}>
        {track && <Btn small title="Run it back" icon="restart" style={{ flex: 1 }} onPress={() => { ses.dismissArrival(); ses.previewTrack(track); }} />}
        <Btn small kind="ghost" title="Done" onPress={ses.dismissArrival} />
      </View>
    </View>
  );
}

/* ---------------------------------------------------------------- draw a track */

function BuilderTop() {
  return (
    <Glass style={[st.maneuver, { flexDirection: 'column', alignItems: 'flex-start', gap: 2 }]} tint={GLASS_TINT}>
      <Label icon="draw">Draw a track</Label>
      <Body style={{ fontSize: 13 }}>Tap the start, then tap along the road to the finish. It snaps to real roads.</Body>
    </Glass>
  );
}

function BuilderBar({ onSaved }: { onSaved: () => void }) {
  const store = useStore();
  const ses = useSession();
  const b = ses.builder!;
  const [name, setName] = useState('');
  const save = () => {
    const t = ses.builderSave(name);
    if (t) { store.set('tracks', (ts) => [t, ...ts]); onSaved(); }
  };
  return (
    <View style={st.sheet}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Stat value={fmtDist(b.meters, store.settings.imperial)} label={`${b.pts.length} points`} color={C.accent} />
        {b.busy && <ActivityIndicator color={C.accent} />}
        <View style={{ flex: 1 }} />
        <Btn small kind="ghost" icon="undo" title="" disabled={!b.pts.length} onPress={ses.builderUndo} />
        <Btn small kind="ghost" icon="close" title="" onPress={ses.builderCancel} />
      </View>
      <TextInput value={name} onChangeText={setName} placeholder="Name it (e.g. Memorial Drive)" placeholderTextColor={C.text40}
        selectionColor={C.accent} style={st.input} />
      <Btn title="Save track" icon="content-save" disabled={!b.line || b.busy} onPress={save} />
    </View>
  );
}

const st = StyleSheet.create({
  top: { position: 'absolute', top: 0, left: 0, right: 0, paddingHorizontal: 14, gap: 10 },
  brandRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 4, paddingRight: 30 },
  search: {
    flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: R.lg,
    borderWidth: 1, borderColor: C.border, paddingHorizontal: 14, paddingVertical: 14,
  },
  searchText: { flex: 1, fontFamily: F.display, fontSize: 20, color: C.text, letterSpacing: 1 },
  fastest: { fontFamily: F.displaySemi, fontSize: 11, letterSpacing: 2, color: C.accent },
  mapBtn: { width: 34, height: 34, borderRadius: 17, backgroundColor: 'rgba(30,30,30,0.9)', borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center' },
  routine: { flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start', backgroundColor: C.accent, borderRadius: R.pill, paddingHorizontal: 12, paddingVertical: 8 },
  routineT: { fontFamily: F.display, fontSize: 14, letterSpacing: 1, color: C.onAccent },
  delta: { fontFamily: F.display, fontSize: 20, paddingHorizontal: 12, paddingVertical: 2, borderRadius: R.sm, overflow: 'hidden' },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderColor: C.border, borderRadius: R.pill, paddingVertical: 6, paddingHorizontal: 10 },
  option: { flex: 1, borderWidth: 1, borderColor: C.border, borderRadius: R.sm, paddingVertical: 7, paddingHorizontal: 8, gap: 1 },
  optionT: { fontFamily: F.display, fontSize: 17, color: C.text },
  optionS: { fontFamily: F.displaySemi, fontSize: 10, letterSpacing: 1, color: C.text60 },
  mode: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, borderWidth: 1, borderColor: C.border, borderRadius: R.sm, paddingVertical: 7, paddingHorizontal: 4, overflow: 'hidden' },
  modeT: { fontFamily: F.displaySemi, fontSize: 11, letterSpacing: 0.8, color: C.text },
  cmpHead: { fontFamily: F.display, fontSize: 16, letterSpacing: 1 },
  cmpRow: { fontFamily: F.bodyMed, fontSize: 13, color: C.text80 },
  sector: { fontFamily: F.display, fontSize: 14, paddingHorizontal: 8, paddingVertical: 3, borderRadius: R.sm, overflow: 'hidden' },
  quickPin: {
    flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: 'rgba(30,30,30,0.9)', borderRadius: R.pill,
    borderWidth: 1, borderColor: C.border, paddingHorizontal: 10, paddingVertical: 6,
  },
  quickPinT: { fontFamily: F.displaySemi, fontSize: 12, letterSpacing: 1.4, color: C.text },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 14, gap: 8 },
  recenter: {
    alignSelf: 'flex-end', width: 48, height: 48, borderRadius: 24, backgroundColor: 'rgba(38,38,38,0.96)',
    borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center',
  },
  toast: { backgroundColor: C.surface, borderRadius: R.md, borderWidth: 1, borderColor: C.border, padding: 12 },
  busy: { fontFamily: F.displaySemi, fontSize: 15, letterSpacing: 2, color: C.text },
  idleStats: { flexDirection: 'row', borderRadius: R.lg, borderWidth: 1, borderColor: C.border, paddingVertical: 10 },
  miniU: { fontFamily: F.displaySemi, fontSize: 10, letterSpacing: 1.6, color: C.text60 },
  hud: { flexDirection: 'row', alignItems: 'center', borderRadius: R.lg, borderWidth: 1, borderColor: C.border, padding: 12, gap: 6 },
  speed: { fontFamily: F.display, fontSize: 48, lineHeight: 50, color: C.text },
  grid: { flex: 1, flexDirection: 'row', flexWrap: 'wrap' },
  roundBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: C.surfaceHi, alignItems: 'center', justifyContent: 'center' },
  maneuver: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: R.lg, borderWidth: 1, borderColor: C.border, padding: 12 },
  maneuverIcon: { width: 56, height: 56, borderRadius: R.md, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center' },
  maneuverDist: { fontFamily: F.display, fontSize: 30, lineHeight: 32, color: C.text },
  maneuverText: { fontFamily: F.bodyMed, fontSize: 14, color: C.text80 },
  timer: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: 'rgba(20,20,20,0.9)', borderRadius: R.pill, paddingHorizontal: 16, paddingVertical: 6 },
  timerT: { fontFamily: F.display, fontSize: 16, letterSpacing: 1.5, color: C.text },
  stack: { alignItems: 'center', gap: 6, marginTop: 4 },
  countdown: { fontFamily: F.display, fontSize: 16, letterSpacing: 2, color: C.text, backgroundColor: 'rgba(20,20,20,0.8)', paddingHorizontal: 10, paddingVertical: 2, borderRadius: R.sm, overflow: 'hidden' },
  faint: { fontFamily: F.display, fontSize: 15, letterSpacing: 1.4, color: C.text60, backgroundColor: 'rgba(20,20,20,0.75)', paddingHorizontal: 10, paddingVertical: 3, borderRadius: R.sm, overflow: 'hidden' },
  sheet: { backgroundColor: 'rgba(38,38,38,0.98)', borderRadius: R.lg, borderWidth: 1, borderColor: C.border, padding: 16, gap: 2 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
  strip: { height: 8, borderRadius: 4, backgroundColor: '#555', overflow: 'hidden', marginTop: 12 },
  stopRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  stopDot: { width: 22, height: 22, borderRadius: 11, backgroundColor: C.bronze, alignItems: 'center', justifyContent: 'center' },
  stopN: { fontFamily: F.display, fontSize: 12, color: '#fff' },
  stopT: { flex: 1, fontFamily: F.displaySemi, fontSize: 15, letterSpacing: 1, color: C.text },
  addStop: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 4 },
  addStopT: { fontFamily: F.displaySemi, fontSize: 13, letterSpacing: 2, color: C.accent },
  fuel: { marginTop: 12, borderWidth: 1, borderRadius: R.md, padding: 10 },
  fuelT: { fontFamily: F.displaySemi, fontSize: 13, letterSpacing: 1.4 },
  gaugeEnd: { fontFamily: F.display, fontSize: 14, color: C.text60 },
  input: {
    backgroundColor: C.surfaceHi, borderRadius: R.sm, borderWidth: 1, borderColor: C.border, color: C.text,
    fontFamily: F.bodyMed, fontSize: 15, paddingHorizontal: 12, paddingVertical: 10, marginVertical: 10,
  },
});
