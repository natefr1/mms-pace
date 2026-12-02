import * as ImagePicker from 'expo-image-picker';
import * as Sharing from 'expo-sharing';
import React, { useMemo, useState } from 'react';
import { Alert, Image, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fmtDist, fmtDur, fmtSpeed, speedUnit } from '../lib/format';
import { fuelState, parseReceipt, realMpg } from '../lib/fuel';
import { coverageStats, forgetMemory } from '../lib/memory';
import { useAuth } from '../state/auth';
import { useSession } from '../state/session';
import { GasEntry, Track, uid, useStore } from '../state/store';
import { C, F, R } from '../theme';
import { Body, Btn, Card, H, Icon, Label, Stat } from '../ui/kit';
import Screen, { UnderHeader } from '../ui/Screen';
import GarageScreen from './GarageScreen';
import SettingsScreen from './SettingsScreen';

type Sub = 'stats' | 'log' | 'gas' | 'clips' | 'garage' | 'setup';
const SUBS: { k: Sub; label: string; icon: string }[] = [
  { k: 'gas', label: 'Fuel', icon: 'gas-station' },
  { k: 'stats', label: 'Stats', icon: 'chart-box' },
  { k: 'log', label: 'Log', icon: 'notebook' },
  { k: 'clips', label: 'Clips', icon: 'video' },
  { k: 'garage', label: 'Garage', icon: 'garage' },
  { k: 'setup', label: 'Setup', icon: 'tune-variant' },
];

export default function MeScreen({ goDrive }: { goDrive: () => void }) {
  const insets = useSafeAreaInsets();
  const [sub, setSub] = useState<Sub>('gas');
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <View style={{ paddingTop: insets.top + 8, borderBottomWidth: 1, borderColor: C.border }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingHorizontal: 14, paddingBottom: 10 }}>
          {SUBS.map((x) => {
            const on = x.k === sub;
            return (
              <Pressable key={x.k} onPress={() => setSub(x.k)} style={[st.tab, on && { backgroundColor: C.accent, borderColor: C.accent }]}>
                <Icon name={x.icon as any} size={15} color={on ? C.onAccent : C.accent} />
                <Text style={[st.tabT, on && { color: C.onAccent }]}>{x.label.toUpperCase()}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>
      <UnderHeader.Provider value>
        {sub === 'stats' && <Stats />}
        {sub === 'log' && <Log goDrive={goDrive} />}
        {sub === 'gas' && <Gas />}
        {sub === 'clips' && <Clips />}
        {sub === 'garage' && <GarageScreen />}
        {sub === 'setup' && <SettingsScreen />}
      </UnderHeader.Provider>
    </View>
  );
}

/* ---------------- stats ---------------- */

function Stats() {
  const store = useStore();
  const auth = useAuth();
  const imp = store.settings.imperial;
  const L = store.life;
  const cov = coverageStats();
  const spent = store.gas.reduce((a, g) => a + g.total, 0);
  const mpg = avgMpg(store.gas);
  const fav = useMemo(() => {
    const n = new Map<string, number>();
    for (const t of store.trips) n.set(t.title, (n.get(t.title) ?? 0) + 1);
    return [...n.entries()].sort((a, b) => b[1] - a[1])[0];
  }, [store.trips]);
  const me = store.settings.driverName || 'Me';
  const myRuns = store.runs.filter((r) => r.driver === me);
  const wins = store.tracks.filter((t) => {
    const best = store.runs.filter((r) => r.trackId === t.id).sort((a, b) => a.seconds - b.seconds)[0];
    return best?.driver === me;
  }).length;

  return (
    <Screen>
      <Label icon="account">{auth.profile ? `@${auth.profile.username}` : 'Offline driver'}</Label>
      <H a="Your" b="numbers" />
      <View style={st.grid}>
        <Tile v={fmtDist(L.meters, imp)} l="Driven all time" accent />
        <Tile v={fmtDur(L.seconds)} l="Time behind the wheel" />
        <Tile v={String(L.trips)} l="Trips" />
        <Tile v={`${fmtSpeed(L.top, imp)} ${speedUnit(imp)}`} l="Top speed" />
        <Tile v={fmtDist(L.longest, imp)} l="Longest trip" />
        <Tile v={fmtDist(cov.km * 1000, imp)} l="Roads explored" accent />
        <Tile v={String(myRuns.length)} l="Timed runs" />
        <Tile v={String(wins)} l="Track records held" accent />
        <Tile v={`$${spent.toFixed(0)}`} l="Spent on gas" />
        <Tile v={mpg ? mpg.toFixed(1) : '—'} l="Real MPG" />
      </View>
      {fav && <Card style={{ marginTop: 10 }}><Text style={st.small}>MOST VISITED</Text><Text style={st.big}>{fav[0].toUpperCase()} · {fav[1]}×</Text></Card>}
      <Pressable onLongPress={() => Alert.alert('Forget my driving?', 'Clears the heatmap, explored roads and routine learning on this phone.', [
        { text: 'Cancel', style: 'cancel' }, { text: 'Forget', style: 'destructive', onPress: forgetMemory },
      ])}>
        <Body dim style={{ fontSize: 12, marginTop: 14 }}>Hold here to clear driving memory (heatmap + routine).</Body>
      </Pressable>
      {auth.session && <Btn small kind="ghost" title="Sign out" icon="logout" style={{ marginTop: 14, alignSelf: 'flex-start' }} onPress={auth.signOut} />}
    </Screen>
  );
}

const Tile = ({ v, l, accent }: { v: string; l: string; accent?: boolean }) => (
  <View style={st.tile}>
    <Text style={[st.big, accent && { color: C.accent }]} numberOfLines={1}>{v}</Text>
    <Text style={st.small} numberOfLines={1}>{l.toUpperCase()}</Text>
  </View>
);

/* ---------------- trip log ---------------- */

function Log({ goDrive }: { goDrive: () => void }) {
  const store = useStore();
  const ses = useSession();
  const imp = store.settings.imperial;
  const [open, setOpen] = useState<string | null>(null);
  return (
    <Screen>
      <Label icon="notebook">Trip log</Label>
      <H a="Every" b="drive" />
      <View style={{ gap: 8, marginTop: 12 }}>
        {store.trips.length === 0 && <Body dim>Finish a navigated trip and it lands here.</Body>}
        {store.trips.map((t) => (
          <Card key={t.id} onPress={() => setOpen(open === t.id ? null : t.id)} style={{ gap: 6 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Text style={[st.big, { flex: 1 }]} numberOfLines={1}>{t.title.toUpperCase()}</Text>
              <Text style={st.small}>{new Date(t.at).toLocaleDateString()}</Text>
            </View>
            <Text style={st.small}>
              {fmtDist(t.meters, imp)} · {fmtDur(t.seconds)}{t.top ? ` · TOP ${fmtSpeed(t.top, imp)}` : ''}{t.mode && t.mode !== 'fastest' ? ` · ${t.mode.toUpperCase()}` : ''}
            </Text>
            {open === t.id && (
              <View style={{ gap: 6, marginTop: 4 }}>
                {t.splits?.sectors && (
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    {t.splits.sectors.map((s, i) => <Text key={i} style={st.sector}>S{i + 1} {fmtDur(s)}</Text>)}
                  </View>
                )}
                {t.splits?.turns?.slice(0, 8).map((m, i) => (
                  <Text key={i} style={st.turn} numberOfLines={1}>{fmtDur(m.t)} · {m.text}</Text>
                ))}
                <Btn small title="Go again" icon="restart" onPress={() => { ses.routeTrip(t.stops); goDrive(); }} />
              </View>
            )}
          </Card>
        ))}
      </View>
    </Screen>
  );
}

/* ---------------- gas ---------------- */

const avgMpg = (gas: GasEntry[]) => realMpg(gas);

/** Tesla-style fuel meter: range, %, gallons, cost to fill. Tap the bar to correct it. */
function FuelMeter() {
  const store = useStore();
  const car = store.activeCar;
  const imp = store.settings.imperial;
  const [w, setW] = React.useState(1);
  if (!car) return <Card><Body dim>Add your car in Garage to get a live fuel meter.</Body></Card>;
  const f = fuelState(car, store.fuelFrac, store.gas);
  const color = f.pct <= 15 ? C.hard : f.pct <= 30 ? C.medium : C.accent;
  return (
    <Card style={{ gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
        <Text style={{ fontFamily: F.display, fontSize: 56, lineHeight: 58, color }}>{fmtDist(f.rangeM, imp).split(' ')[0]}</Text>
        <Text style={[st.small, { marginBottom: 10 }]}>{fmtDist(f.rangeM, imp).split(' ')[1]} LEFT</Text>
        <View style={{ flex: 1 }} />
        <Text style={{ fontFamily: F.display, fontSize: 28, color: C.text, marginBottom: 4 }}>{f.pct}%</Text>
      </View>
      <Pressable
        onLayout={(e) => setW(e.nativeEvent.layout.width)}
        onPress={(e) => store.set('fuelFrac', Math.max(0, Math.min(1, e.nativeEvent.locationX / w)))}
        style={st.meter}
      >
        <View style={{ width: `${f.pct}%`, height: '100%', backgroundColor: color, borderRadius: 6 }} />
        {[0.25, 0.5, 0.75].map((x) => <View key={x} style={[st.tick, { left: `${x * 100}%` }]} />)}
      </Pressable>
      <View style={{ flexDirection: 'row', gap: 18 }}>
        <Stat value={f.gallonsLeft.toFixed(1)} unit="GAL" label="In tank" />
        <Stat value={f.mpg.toFixed(1)} label={f.learned ? 'Your real MPG' : 'Rated MPG'} />
        <Stat value={f.fillCost != null ? `$${f.fillCost.toFixed(0)}` : '—'} label={f.pricePerGal ? `Fill ${f.fillGallons.toFixed(1)} gal @ $${f.pricePerGal.toFixed(2)}` : 'Fill-up cost'} color={C.accent} />
      </View>
      <Body dim style={{ fontSize: 11 }}>
        Burns down as you drive, based on speed{f.learned ? ' and your real MPG from fill-ups' : ''}. Logging a fill-up refills it. Tap the bar to correct it.
      </Body>
    </Card>
  );
}

function Gas() {
  const store = useStore();
  const [gal, setGal] = useState('');
  const [ppg, setPpg] = useState('');
  const [station, setStation] = useState('');
  const [full, setFull] = useState(true);
  const [photo, setPhoto] = useState<string | undefined>();
  const [scan, setScan] = useState<string | null>(null);

  const readReceipt = async (uri: string) => {
    setScan('Reading receipt…');
    try {
      const TextRecognition = (await import('@react-native-ml-kit/text-recognition')).default;
      const res = await TextRecognition.recognize(uri);
      const r = parseReceipt(res.text);
      if (r.gallons) setGal(String(r.gallons));
      if (r.pricePerGal) setPpg(String(r.pricePerGal));
      setScan(r.gallons || r.pricePerGal ? `Found ${r.gallons ?? '?'} gal @ $${r.pricePerGal ?? '?'} — check it below` : "Couldn't read gallons/price — type them in");
    } catch {
      setScan("Couldn't read that receipt — type it in");
    }
  };

  const snap = async () => {
    const p = await ImagePicker.requestCameraPermissionsAsync();
    if (!p.granted) return;
    const r = await ImagePicker.launchCameraAsync({ quality: 0.7 });
    if (!r.canceled) { setPhoto(r.assets[0].uri); readReceipt(r.assets[0].uri); }
  };

  const add = () => {
    const g = parseFloat(gal), p = parseFloat(ppg);
    if (!(g > 0) || !(p > 0)) { Alert.alert('Add gallons and price per gallon'); return; }
    const car = store.activeCar;
    const e: GasEntry = {
      id: uid(), at: Date.now(), gallons: g, pricePerGal: p, total: g * p, station: station.trim() || undefined,
      full, odo: store.life.meters, carId: car?.id, receipt: photo,
    };
    store.set('gas', (xs) => [e, ...xs]);
    if (full) store.set('fuelFrac', 1);
    else if (car) store.set('fuelFrac', (fr) => Math.min(1, fr + g / car.tankGal));
    setGal(''); setPpg(''); setStation(''); setPhoto(undefined); setScan(null);
  };

  const mpg = avgMpg(store.gas);
  const month = store.gas.filter((g) => Date.now() - g.at < 30 * 86400000).reduce((a, g) => a + g.total, 0);

  return (
    <Screen>
      <Label icon="gas-station">Fuel</Label>
      <H a="Tank" b="status" />
      <View style={{ marginTop: 12 }}><FuelMeter /></View>
      <View style={{ flexDirection: 'row', gap: 20, marginTop: 14 }}>
        <Stat value={`$${month.toFixed(0)}`} label="Last 30 days" color={C.accent} />
        <Stat value={mpg ? mpg.toFixed(1) : '—'} label="Real MPG" />
        <Stat value={String(store.gas.length)} label="Fill-ups" />
      </View>
      <Card style={{ marginTop: 12, gap: 10 }}>
        <Text style={st.small}>LOG A FILL-UP</Text>
        <Btn kind="bronze" icon="camera" title={photo ? 'Rescan receipt' : 'Scan receipt'} onPress={snap} />
        {scan && <Text style={[st.small, { color: C.accent }]}>{scan.toUpperCase()}</Text>}
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <TextInput value={gal} onChangeText={setGal} placeholder="Gallons" keyboardType="decimal-pad" placeholderTextColor={C.text40} style={[st.input, { flex: 1 }]} />
          <TextInput value={ppg} onChangeText={setPpg} placeholder="$ / gal" keyboardType="decimal-pad" placeholderTextColor={C.text40} style={[st.input, { flex: 1 }]} />
        </View>
        <TextInput value={station} onChangeText={setStation} placeholder="Station (optional)" placeholderTextColor={C.text40} style={st.input} />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Text style={[st.small, { flex: 1 }]}>FILLED TO FULL</Text>
          <Switch value={full} onValueChange={setFull} trackColor={{ true: C.accent, false: C.surfaceHi }} thumbColor="#fff" />
        </View>
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
          {photo && <Image source={{ uri: photo }} style={{ width: 40, height: 40, borderRadius: 6 }} />}
          {gal && ppg ? <Text style={st.small}>TOTAL ${(parseFloat(gal) * parseFloat(ppg) || 0).toFixed(2)}</Text> : null}
          <View style={{ flex: 1 }} />
          <Btn small title="Log it" icon="plus" onPress={add} />
        </View>
      </Card>
      <View style={{ gap: 8, marginTop: 12 }}>
        {store.gas.map((g) => (
          <Card key={g.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            {g.receipt ? <Image source={{ uri: g.receipt }} style={{ width: 40, height: 40, borderRadius: 6 }} /> : <Icon name="gas-station" size={24} color={C.accent} />}
            <View style={{ flex: 1 }}>
              <Text style={st.big}>${g.total.toFixed(2)} · {g.gallons.toFixed(2)} GAL</Text>
              <Text style={st.small}>{new Date(g.at).toLocaleDateString()} · ${g.pricePerGal.toFixed(2)}/GAL{g.station ? ` · ${g.station.toUpperCase()}` : ''}{g.full ? ' · FULL' : ''}</Text>
            </View>
            <Pressable hitSlop={10} onPress={() => store.set('gas', (xs) => xs.filter((x) => x.id !== g.id))}><Icon name="delete-outline" size={20} color={C.text40} /></Pressable>
          </Card>
        ))}
      </View>
    </Screen>
  );
}

/* ---------------- clips ---------------- */

function Clips() {
  const store = useStore();
  const imp = store.settings.imperial;
  const saveTrack = (c: typeof store.clips[number]) => {
    if (c.line.length < 2) { Alert.alert('No route on this clip'); return; }
    const t: Track = {
      id: uid(), name: c.title, createdAt: c.at, meters: c.meters, seconds: c.seconds, topSpeed: 0,
      pts: c.line.map(([x, y]) => [x, y, 0, 0]), drawn: false, owner: store.settings.driverName || 'Me',
    };
    store.set('tracks', (ts) => [t, ...ts]);
    Alert.alert('Saved to Tracks', 'Share it with your friend from Tracks or the chat.');
  };
  return (
    <Screen>
      <Label icon="video">Clips</Label>
      <H a="Dash" b="cam" />
      <Body dim style={{ marginTop: 6 }}>Tap the camera button on the driving screen to clip. Videos also go to your Photos.</Body>
      <View style={{ gap: 8, marginTop: 12 }}>
        {store.clips.length === 0 && <Body dim>No clips yet.</Body>}
        {store.clips.map((c) => (
          <Card key={c.id} style={{ gap: 8 }}>
            <Text style={st.big}>{c.title.toUpperCase()}</Text>
            <Text style={st.small}>{new Date(c.at).toLocaleString()} · {fmtDur(c.seconds)} · {fmtDist(c.meters, imp)}</Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Btn small title="Share video" icon="share-variant" style={{ flex: 1 }}
                onPress={() => Sharing.shareAsync(c.uri, { mimeType: 'video/mp4' }).catch(() => Alert.alert('Clip file is gone — it is still in Photos'))} />
              <Btn small kind="bronze" title="Save track" icon="bookmark-plus" onPress={() => saveTrack(c)} />
              <Btn small kind="ghost" title="" icon="delete-outline" onPress={() => store.set('clips', (cs) => cs.filter((x) => x.id !== c.id))} />
            </View>
          </Card>
        ))}
      </View>
    </Screen>
  );
}

const st = StyleSheet.create({
  tab: { flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderColor: C.border, borderRadius: R.pill, paddingHorizontal: 12, paddingVertical: 7 },
  tabT: { fontFamily: F.displaySemi, fontSize: 13, letterSpacing: 1.4, color: C.text },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
  meter: { height: 26, borderRadius: 8, backgroundColor: C.surfaceHi, overflow: 'hidden', padding: 3 },
  tick: { position: 'absolute', top: 4, bottom: 4, width: 1, backgroundColor: 'rgba(255,255,255,0.18)' },
  tile: { width: '48.6%', backgroundColor: C.surface, borderWidth: 1, borderColor: C.border, borderRadius: R.md, padding: 12 },
  big: { fontFamily: F.display, fontSize: 20, color: C.text },
  small: { fontFamily: F.displaySemi, fontSize: 11, letterSpacing: 1.4, color: C.text60 },
  sector: { fontFamily: F.display, fontSize: 13, color: C.accent, backgroundColor: C.accentDim, paddingHorizontal: 8, paddingVertical: 3, borderRadius: R.sm, overflow: 'hidden' },
  turn: { fontFamily: F.bodyMed, fontSize: 12, color: C.text80 },
  input: { backgroundColor: C.surfaceHi, borderRadius: R.sm, borderWidth: 1, borderColor: C.border, color: C.text, fontFamily: F.bodyMed, fontSize: 15, paddingHorizontal: 12, paddingVertical: 10 },
});
