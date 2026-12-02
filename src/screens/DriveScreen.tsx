import { Camera, CameraRef, GeoJSONSource, Layer, Map, UserLocation } from '@maplibre/maplibre-react-native';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { bbox } from '../lib/geo';
import { fmtCountdown, fmtDist, fmtDur, fmtSpeed, speedUnit } from '../lib/format';
import { Note } from '../lib/paceNotes';
import { useSession } from '../state/session';
import { useStore } from '../state/store';
import { C, F, R, severityColor } from '../theme';
import { Body, Btn, CalloutPill, Card, Chip, H, Icon, IconName, Label, Stat, Wordmark } from '../ui/kit';
import { mapStyle } from '../ui/mapStyle';
import SearchSheet from './SearchSheet';

const MANEUVER_ICON: Record<number, IconName> = {
  9: 'arrow-top-right', 10: 'arrow-right-top', 11: 'arrow-right-bottom', 12: 'arrow-u-down-left',
  13: 'arrow-u-down-right', 14: 'arrow-left-bottom', 15: 'arrow-left-top', 16: 'arrow-top-left',
  18: 'arrow-top-right', 19: 'arrow-top-left', 20: 'arrow-top-right', 21: 'arrow-top-left',
  23: 'arrow-top-right', 24: 'arrow-top-left', 26: 'rotate-right', 27: 'rotate-right',
  4: 'flag-checkered', 5: 'flag-checkered', 6: 'flag-checkered',
};

export default function DriveScreen({ onOpenTab }: { onOpenTab: (t: string) => void }) {
  const insets = useSafeAreaInsets();
  const { settings } = useStore();
  const ses = useSession();
  const cam = useRef<CameraRef>(null);
  const [search, setSearch] = useState(false);
  const [follow, setFollow] = useState(true);
  const driving = ses.mode === 'nav' || ses.mode === 'roam';
  const imp = settings.imperial;

  // frame the route on preview
  useEffect(() => {
    if (ses.mode === 'preview' && ses.plan) {
      const b = bbox(ses.plan.line);
      cam.current?.fitBounds(b, { padding: { top: 120, bottom: 380, left: 40, right: 40 }, duration: 800 });
    }
  }, [ses.mode, ses.plan?.line]);

  useEffect(() => { if (driving) setFollow(true); }, [driving]);

  const empty: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };
  const geo = ses.plan?.geo ?? empty;
  const recGeo = useMemo<GeoJSON.FeatureCollection>(() => ({
    type: 'FeatureCollection',
    features: ses.recPts.length > 1
      ? [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: ses.recPts.map((p) => [p[0], p[1]]) } }]
      : [],
  }), [ses.recPts]);

  const startCenter = ses.fix?.at ?? [-95.3698, 29.7604]; // Houston until GPS lands

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <Map
        style={StyleSheet.absoluteFill}
        mapStyle={mapStyle}
        logo={false}
        compass={false}
        attribution
        attributionPosition={{ bottom: driving ? 120 : 8, right: 8 }}
        tintColor={C.accent}
        onRegionWillChange={(e) => { if (e.nativeEvent.userInteraction) setFollow(false); }}
      >
        <Camera
          ref={cam}
          initialViewState={{ center: startCenter as [number, number], zoom: 13 }}
          trackUserLocation={follow && ses.mode !== 'preview' ? (driving ? 'course' : 'default') : undefined}
          zoom={driving && follow ? 16.2 : undefined}
          pitch={driving && follow ? 55 : undefined}
        />
        <GeoJSONSource id="rec" data={recGeo}>
          <Layer id="rec-line" type="line" paint={{ 'line-color': '#ffffff', 'line-width': 3, 'line-opacity': 0.5, 'line-dasharray': [1, 1.5] }} />
        </GeoJSONSource>
        <GeoJSONSource id="plan" data={geo}>
          <Layer id="route-glow" type="line" filter={['==', ['get', 'kind'], 'route']}
            layout={{ 'line-cap': 'round', 'line-join': 'round' }}
            paint={{ 'line-color': C.accent, 'line-width': 14, 'line-opacity': 0.18, 'line-blur': 4 }} />
          <Layer id="route-line" type="line" filter={['==', ['get', 'kind'], 'route']}
            layout={{ 'line-cap': 'round', 'line-join': 'round' }}
            paint={{ 'line-color': '#5C6B6A', 'line-width': 6 }} />
          <Layer id="route-corners" type="line" filter={['==', ['get', 'kind'], 'corner']}
            layout={{ 'line-cap': 'round', 'line-join': 'round' }}
            paint={{ 'line-color': ['get', 'color'], 'line-width': 6 }} />
          <Layer id="hazards" type="circle" filter={['==', ['get', 'kind'], 'hazard']}
            paint={{ 'circle-radius': 6, 'circle-color': C.hazard, 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 }} />
        </GeoJSONSource>
        <UserLocation heading accuracy={false} />
      </Map>

      {/* ---------- TOP ---------- */}
      <View style={[st.top, { paddingTop: insets.top + 8 }]} pointerEvents="box-none">
        {!driving && ses.mode !== 'preview' && (
          <>
            <View style={st.brandRow}>
              <Wordmark size={20} />
              {ses.recording && <Chip icon="record-circle" color={C.hard} text={`REC ${ses.recPts.length}`} />}
            </View>
            <Pressable onPress={() => setSearch(true)} style={st.search}>
              <Icon name="magnify" size={22} color={C.accent} />
              <Text style={st.searchText}>WHERE TO?</Text>
              <Text style={st.fastest}>FASTEST</Text>
            </Pressable>
          </>
        )}
        {ses.mode === 'nav' && ses.plan?.kind === 'route' && ses.nextManeuver && (
          <ManeuverCard
            icon={MANEUVER_ICON[ses.nextManeuver.type] ?? 'arrow-up'}
            dist={fmtDist(ses.nextManeuver.at - ses.along, imp)}
            text={ses.nextManeuver.text}
          />
        )}
        {driving && <CalloutStack notes={ses.upcoming} along={ses.along} imperial={imp} roam={ses.mode === 'roam'} loading={!ses.plan} />}
      </View>

      {/* ---------- BOTTOM ---------- */}
      <View style={[st.bottom, { paddingBottom: driving ? insets.bottom + 10 : insets.bottom + 92 }]} pointerEvents="box-none">
        {!follow && (
          <Pressable style={st.recenter} onPress={() => setFollow(true)}>
            <Icon name="crosshairs-gps" size={22} color={C.accent} />
          </Pressable>
        )}

        {ses.error && (
          <Card style={{ borderColor: C.hard, marginBottom: 10 }} onPress={ses.clearError}>
            <Body>{ses.error}</Body>
          </Card>
        )}
        {ses.busy && (
          <Card style={{ flexDirection: 'row', gap: 10, alignItems: 'center', marginBottom: 10 }}>
            <ActivityIndicator color={C.accent} />
            <Text style={st.busy}>{ses.busy}</Text>
          </Card>
        )}

        {ses.mode === 'idle' && (
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Btn title="Free Roam" icon="steering" onPress={ses.startRoam} style={{ flex: 1 }} />
            <Btn
              title={ses.recording ? 'Stop Rec' : 'Record'}
              icon={ses.recording ? 'stop' : 'record-circle-outline'}
              kind="bronze"
              onPress={() => (ses.recording ? onOpenTab('tracks') : ses.startRecording())}
            />
          </View>
        )}

        {ses.mode === 'preview' && ses.plan && <PreviewSheet onSearch={() => setSearch(true)} />}

        {driving && (
          <View style={st.driveBar}>
            <View style={{ alignItems: 'center', minWidth: 74 }}>
              <Text style={st.speed}>{fmtSpeed(ses.fix?.speed ?? 0, imp)}</Text>
              <Text style={st.speedUnit}>{speedUnit(imp)}</Text>
            </View>
            <View style={{ flex: 1, paddingHorizontal: 12 }}>
              {ses.mode === 'nav' && ses.plan ? (
                <>
                  <Text style={st.eta}>{fmtDist(Math.max(0, ses.plan.total - ses.along), imp)}</Text>
                  <Text style={st.etaSub} numberOfLines={1}>
                    {ses.plan.seconds
                      ? `${fmtDur(ses.plan.seconds * Math.max(0, 1 - ses.along / ses.plan.total))} · ${ses.plan.title}`
                      : ses.plan.title}
                  </Text>
                </>
              ) : (
                <>
                  <Text style={st.eta}>FREE ROAM</Text>
                  <Text style={st.etaSub}>{ses.plan ? `${ses.plan.notes.length} CALLS AHEAD` : 'READING THE ROAD…'}</Text>
                </>
              )}
            </View>
            {ses.recording && <Icon name="record-circle" size={18} color={C.hard} style={{ marginRight: 10 }} />}
            <Pressable onPress={ses.stop} style={st.stopBtn}>
              <Icon name="close" size={26} color="#fff" />
            </Pressable>
          </View>
        )}
      </View>

      {search && <SearchSheet onClose={() => setSearch(false)} />}
    </View>
  );
}

function ManeuverCard({ icon, dist, text }: { icon: IconName; dist: string; text: string }) {
  return (
    <View style={st.maneuver}>
      <View style={st.maneuverIcon}><Icon name={icon} size={34} color={C.onAccent} /></View>
      <View style={{ flex: 1 }}>
        <Text style={st.maneuverDist}>{dist}</Text>
        <Text style={st.maneuverText} numberOfLines={2}>{text}</Text>
      </View>
    </View>
  );
}

/** Rods co-driver stack: faint previous, big current pill with countdown, faint next */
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

function PreviewSheet({ onSearch }: { onSearch: () => void }) {
  const { settings } = useStore();
  const ses = useSession();
  const p = ses.plan!;
  const imp = settings.imperial;
  const count = (k: string) => p.hazards.filter((h) => h.kind === k).length;
  const surfaces = p.hazards.filter((h) => h.kind === 'SURFACE_IN').length;
  return (
    <View style={st.sheet}>
      <Label icon="map-marker-path">{p.kind === 'route' ? 'Fastest route' : 'Saved track'}</Label>
      <Pressable onPress={onSearch}>
        <H a={p.title} size={28} style={{ marginTop: 4 }} />
      </Pressable>
      <View style={{ flexDirection: 'row', gap: 22, marginTop: 10 }}>
        <Stat value={fmtDist(p.total, imp).split(' ')[0]} unit={fmtDist(p.total, imp).split(' ')[1]} label="Distance" />
        {p.seconds > 0 && <Stat value={fmtDur(p.seconds)} label="Drive time" />}
        <Stat value={p.corners.length} label="Corners" color={C.accent} />
      </View>
      <SeverityStrip />
      <View style={st.chips}>
        <Chip text={`Hard ${p.stats.hard}`} color={C.hard} />
        <Chip text={`Medium ${p.stats.medium}`} color={C.medium} />
        <Chip text={`Easy ${p.stats.easy}`} color={C.easy} />
        {p.stats.hairpins > 0 && <Chip icon="horseshoe" text={`Hairpins ${p.stats.hairpins}`} color={C.hard} />}
      </View>
      <View style={st.chips}>
        {p.hazardsLoading ? (
          <Chip icon="dots-horizontal" text="Scanning road…" color={C.text60} />
        ) : (
          <>
            <Chip icon="car-brake-alert" text={`Speed bumps ${count('BUMP')}`} color={C.medium} />
            <Chip icon="cctv" text={`Cameras ${count('CAMERA')}`} color={C.hard} />
            <Chip icon="road-variant" text={`Surface changes ${surfaces}`} color={C.text60} />
            {count('ROUNDABOUT') > 0 && <Chip icon="rotate-right" text={`Roundabouts ${count('ROUNDABOUT')}`} />}
          </>
        )}
      </View>
      <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
        <Btn title="Start" icon="flag-checkered" onPress={ses.start} style={{ flex: 1 }} />
        <Btn title="" icon="close" kind="ghost" onPress={ses.stop} />
      </View>
    </View>
  );
}

/** horizontal bar showing where the corners are along the route, coloured by severity */
function SeverityStrip() {
  const p = useSession().plan!;
  return (
    <View style={st.strip}>
      {p.corners.map((c, i) => (
        <View
          key={i}
          style={{
            position: 'absolute',
            left: `${(c.start / p.total) * 100}%`,
            width: `${Math.max(0.6, ((c.end - c.start) / p.total) * 100)}%`,
            top: 0, bottom: 0,
            backgroundColor: severityColor(c.hairpin ? 1 : c.sev),
          }}
        />
      ))}
    </View>
  );
}

const st = StyleSheet.create({
  top: { position: 'absolute', top: 0, left: 0, right: 0, paddingHorizontal: 14, gap: 10 },
  brandRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 4 },
  search: {
    flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: 'rgba(38,38,38,0.96)',
    borderWidth: 1, borderColor: C.border, borderRadius: R.md, paddingHorizontal: 14, paddingVertical: 14,
  },
  searchText: { flex: 1, fontFamily: F.display, fontSize: 20, color: C.text, letterSpacing: 1 },
  fastest: { fontFamily: F.displaySemi, fontSize: 11, letterSpacing: 2, color: C.accent },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 14 },
  recenter: {
    alignSelf: 'flex-end', marginBottom: 10, width: 48, height: 48, borderRadius: 24, backgroundColor: 'rgba(38,38,38,0.96)',
    borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center',
  },
  busy: { fontFamily: F.displaySemi, fontSize: 15, letterSpacing: 2, color: C.text },
  driveBar: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(30,30,30,0.97)', borderRadius: R.lg,
    borderWidth: 1, borderColor: C.border, padding: 12,
  },
  speed: { fontFamily: F.display, fontSize: 44, lineHeight: 46, color: C.text },
  speedUnit: { fontFamily: F.displaySemi, fontSize: 11, letterSpacing: 2, color: C.text60 },
  eta: { fontFamily: F.display, fontSize: 24, color: C.text },
  etaSub: { fontFamily: F.displaySemi, fontSize: 12, letterSpacing: 1.6, color: C.text60, textTransform: 'uppercase' },
  stopBtn: { width: 52, height: 52, borderRadius: 26, backgroundColor: C.hard, alignItems: 'center', justifyContent: 'center' },
  maneuver: {
    flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: 'rgba(30,30,30,0.97)',
    borderRadius: R.lg, borderWidth: 1, borderColor: C.border, padding: 12,
  },
  maneuverIcon: { width: 56, height: 56, borderRadius: R.md, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center' },
  maneuverDist: { fontFamily: F.display, fontSize: 30, lineHeight: 32, color: C.text },
  maneuverText: { fontFamily: F.bodyMed, fontSize: 14, color: C.text80 },
  stack: { alignItems: 'center', gap: 6, marginTop: 4 },
  countdown: { fontFamily: F.display, fontSize: 16, letterSpacing: 2, color: C.text, backgroundColor: 'rgba(20,20,20,0.8)', paddingHorizontal: 10, paddingVertical: 2, borderRadius: R.sm, overflow: 'hidden' },
  faint: { fontFamily: F.display, fontSize: 15, letterSpacing: 1.4, color: C.text60, backgroundColor: 'rgba(20,20,20,0.75)', paddingHorizontal: 10, paddingVertical: 3, borderRadius: R.sm, overflow: 'hidden' },
  sheet: { backgroundColor: 'rgba(38,38,38,0.98)', borderRadius: R.lg, borderWidth: 1, borderColor: C.border, padding: 16 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
  strip: { height: 8, borderRadius: 4, backgroundColor: '#444', overflow: 'hidden', marginTop: 12 },
});
