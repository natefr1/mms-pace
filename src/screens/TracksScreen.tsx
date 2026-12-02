import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, Text, TextInput, View } from 'react-native';
import { cloudFrom, deleteTrack, pullRuns, pullTracks, pushRun, pushTrack } from '../lib/cloud';
import { fmtDist, fmtDur, fmtLap, fmtPace, fmtSpeed, parseGPX, speedUnit, toGPX } from '../lib/format';
import { cumulative } from '../lib/geo';
import { useSession } from '../state/session';
import { Run, Track, uid, useStore } from '../state/store';
import { C, F, R } from '../theme';
import { Body, Btn, Card, H, Icon, Label, Segmented, Stat } from '../ui/kit';
import Screen from '../ui/Screen';

type Board = 'time' | 'pace' | 'top' | 'avg';

export default function TracksScreen({ goDrive, goSetup }: { goDrive: () => void; goSetup: () => void }) {
  const store = useStore();
  const ses = useSession();
  const imp = store.settings.imperial;
  const cloud = cloudFrom(store.settings);
  const [name, setName] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [syncErr, setSyncErr] = useState<string | null>(null);

  // pull the crew's tracks + runs and merge them in
  const sync = useCallback(async () => {
    if (!cloud) return;
    setSyncing(true);
    setSyncErr(null);
    try {
      const [ts, rs] = await Promise.all([pullTracks(cloud), pullRuns(cloud)]);
      store.set('tracks', (mine) => {
        const byId = new Map(mine.map((t) => [t.id, t]));
        for (const t of ts) {
          const have = byId.get(t.id);
          byId.set(t.id, have ? { ...have, name: t.name, shared: true } : t);
        }
        return [...byId.values()].sort((a, b) => b.createdAt - a.createdAt);
      });
      store.set('runs', (mine) => {
        const ids = new Set(mine.map((r) => r.id));
        return [...mine, ...rs.filter((r) => !ids.has(r.id))];
      });
      // push any of my runs on shared tracks the cloud doesn't have yet
      const cloudIds = new Set(rs.map((r) => r.id));
      const sharedIds = new Set(ts.map((t) => t.id));
      for (const r of store.runs) if (sharedIds.has(r.trackId) && !cloudIds.has(r.id)) await pushRun(cloud, r).catch(() => {});
    } catch (e: any) {
      setSyncErr(e?.message ?? 'Sync failed');
    } finally {
      setSyncing(false);
    }
  }, [cloud?.url, cloud?.crew, store.runs.length]);

  useEffect(() => { sync(); }, [cloud?.url, cloud?.crew]);

  const saveRecording = () => {
    const pts = ses.stopRecording();
    if (pts.length < 2) { Alert.alert('Too short', 'Drive a bit further before saving.'); return; }
    const meters = cumulative(pts.map((p) => [p[0], p[1]])).pop() ?? 0;
    const t: Track = {
      id: uid(), name: name.trim() || `Run ${new Date().toLocaleDateString()}`,
      createdAt: Date.now() - pts[pts.length - 1][2] * 1000, meters,
      seconds: pts[pts.length - 1][2], topSpeed: Math.max(...pts.map((p) => p[3])), pts,
      owner: store.settings.driverName || 'Me',
    };
    store.set('tracks', (ts) => [t, ...ts]);
    setName('');
  };

  const share = async (t: Track) => {
    if (!cloud) { goSetup(); return; }
    try {
      await pushTrack(cloud, { ...t, owner: t.owner || store.settings.driverName });
      store.set('tracks', (ts) => ts.map((x) => (x.id === t.id ? { ...x, shared: true } : x)));
      for (const r of store.runs.filter((r) => r.trackId === t.id)) await pushRun(cloud, r).catch(() => {});
    } catch (e: any) {
      Alert.alert('Share failed', e?.message ?? String(e));
    }
  };

  const exportGPX = async (t: Track) => {
    const f = new File(Paths.cache, `${t.name.replace(/[^a-z0-9]+/gi, '_')}.gpx`);
    if (f.exists) f.delete();
    f.create();
    await f.write(toGPX(t));
    await Sharing.shareAsync(f.uri, { mimeType: 'application/gpx+xml', dialogTitle: 'Export GPX' });
  };

  const importGPX = async () => {
    try {
      const r = await File.pickFileAsync();
      if (r.canceled) return;
      const pts = parseGPX(await r.result.text());
      if (pts.length < 2) { Alert.alert('No track found', 'That GPX has no track or route points.'); return; }
      const t: Track = {
        id: uid(), name: r.result.name.replace(/\.gpx$/i, ''), createdAt: Date.now(),
        meters: cumulative(pts).pop() ?? 0, seconds: 0, topSpeed: 0, pts: pts.map(([x, y]) => [x, y, 0, 0]),
        drawn: true, owner: store.settings.driverName || 'Me',
      };
      store.set('tracks', (ts) => [t, ...ts]);
    } catch (e: any) {
      Alert.alert('Import failed', e?.message ?? String(e));
    }
  };

  const del = (t: Track) =>
    Alert.alert('Delete track?', `"${t.name}" and its leaderboard will be removed${t.shared ? ' for your crew too' : ''}.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete', style: 'destructive', onPress: () => {
          store.set('tracks', (ts) => ts.filter((x) => x.id !== t.id));
          store.set('runs', (rs) => rs.filter((r) => r.trackId !== t.id));
          if (t.shared && cloud) deleteTrack(cloud, t.id).catch(() => {});
        },
      },
    ]);

  const recMeters = ses.recPts.length > 1 ? cumulative(ses.recPts.map((p) => [p[0], p[1]])).pop() ?? 0 : 0;

  return (
    <Screen>
      <Label icon="flag-checkered">Tracks</Label>
      <H a="Your" b="tracks" />
      <Body dim style={{ marginTop: 6, marginBottom: 14 }}>
        Draw a road on the map or record a drive. Every timed run lands on the track's leaderboard.
      </Body>

      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Btn title="Draw a track" icon="draw" style={{ flex: 1 }} onPress={() => { ses.builderStart(); goDrive(); }} />
        <Btn title="GPX" icon="file-import" kind="bronze" onPress={importGPX} />
      </View>

      <Card style={{ marginTop: 10, gap: 10, borderColor: ses.recording ? C.hard : C.border }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Icon name="record-circle" size={18} color={ses.recording ? C.hard : C.text40} />
          <Text style={{ fontFamily: F.display, fontSize: 18, color: C.text, flex: 1 }}>
            {ses.recording ? `RECORDING · ${fmtDist(recMeters, imp)}` : 'RECORD A DRIVE'}
          </Text>
          {!ses.recording && <Btn small title="Start" icon="record-circle-outline" kind="ghost" onPress={ses.startRecording} />}
        </View>
        {ses.recording && (
          <>
            <TextInput value={name} onChangeText={setName} placeholder="Name this track" placeholderTextColor={C.text40}
              selectionColor={C.accent} style={input} />
            <Btn title="Stop & save" icon="content-save" kind="danger" onPress={saveRecording} />
          </>
        )}
      </Card>

      <Card style={{ marginTop: 10, flexDirection: 'row', alignItems: 'center', gap: 10 }} onPress={cloud ? sync : goSetup}>
        <Icon name={cloud ? 'account-group' : 'account-group-outline'} size={22} color={cloud ? C.accent : C.text40} />
        <View style={{ flex: 1 }}>
          <Text style={{ fontFamily: F.display, fontSize: 17, color: C.text }}>
            {cloud ? `CREW · ${cloud.crew.toUpperCase()}` : 'CREW LEADERBOARDS OFF'}
          </Text>
          <Body dim style={{ fontSize: 12 }}>
            {syncErr ?? (cloud ? 'Tap to sync tracks and times with your friend.' : 'Set your name + crew code in Setup to race your friend.')}
          </Body>
        </View>
        {syncing ? <ActivityIndicator color={C.accent} /> : <Icon name={cloud ? 'sync' : 'chevron-right'} size={20} color={C.text40} />}
      </Card>

      <View style={{ gap: 10, marginTop: 14 }}>
        {store.tracks.length === 0 && <Body dim>No tracks yet.</Body>}
        {store.tracks.map((t) => {
          const runs = store.runs.filter((r) => r.trackId === t.id);
          const best = runs.length ? Math.min(...runs.map((r) => r.seconds)) : null;
          const isOpen = open === t.id;
          return (
            <Card key={t.id} style={{ gap: 10, borderColor: isOpen ? C.accent : C.border }}>
              {editing === t.id ? (
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <TextInput value={editName} onChangeText={setEditName} autoFocus selectionColor={C.accent} style={[input, { flex: 1 }]} />
                  <Btn small title="Save" onPress={() => {
                    const n = editName.trim();
                    store.set('tracks', (ts) => ts.map((x) => (x.id === t.id ? { ...x, name: n || x.name } : x)));
                    if (t.shared && cloud && n) pushTrack(cloud, { ...t, name: n }).catch(() => {});
                    setEditing(null);
                  }} />
                </View>
              ) : (
                <Pressable onPress={() => setOpen(isOpen ? null : t.id)} onLongPress={() => { setEditing(t.id); setEditName(t.name); }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Text style={{ fontFamily: F.display, fontSize: 22, color: C.text, flex: 1 }} numberOfLines={1}>{t.name.toUpperCase()}</Text>
                    {t.shared && <Icon name="account-group" size={18} color={C.accent} />}
                    <Icon name={isOpen ? 'chevron-up' : 'chevron-down'} size={22} color={C.text40} />
                  </View>
                  <Text style={meta}>
                    {fmtDist(t.meters, imp)} · {t.drawn ? 'DRAWN' : 'RECORDED'}{t.owner ? ` BY ${t.owner.toUpperCase()}` : ''} · {runs.length} RUN{runs.length === 1 ? '' : 'S'}
                    {best != null ? ` · BEST ${fmtLap(best)}` : ''}
                  </Text>
                </Pressable>
              )}
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Btn small title="Run it" icon="timer-outline" onPress={() => { ses.previewTrack(t); goDrive(); }} style={{ flex: 1 }} />
                {!t.shared && <Btn small kind="bronze" icon="account-multiple-plus" title="Share" onPress={() => share(t)} />}
                <Btn small kind="ghost" icon="dots-horizontal" title="" onPress={() =>
                  Alert.alert(t.name, undefined, [
                    { text: 'Rename', onPress: () => { setEditing(t.id); setEditName(t.name); } },
                    { text: 'Export GPX', onPress: () => exportGPX(t) },
                    { text: 'Delete', style: 'destructive', onPress: () => del(t) },
                    { text: 'Cancel', style: 'cancel' },
                  ])} />
              </View>
              {isOpen && <Leaderboard runs={runs} imperial={imp} me={store.settings.driverName || 'Me'} />}
            </Card>
          );
        })}
      </View>
    </Screen>
  );
}

function Leaderboard({ runs, imperial, me }: { runs: Run[]; imperial: boolean; me: string }) {
  const [board, setBoard] = useState<Board>('time');
  if (!runs.length) return <Body dim style={{ fontSize: 13 }}>No runs yet. Hit "Run it" — the timer starts when you cross the start.</Body>;
  const key: Record<Board, (r: Run) => number> = {
    time: (r) => r.seconds,
    pace: (r) => -r.avgSpeed,
    top: (r) => -r.topSpeed,
    avg: (r) => -r.avgSpeed,
  };
  const value: Record<Board, (r: Run) => string> = {
    time: (r) => fmtLap(r.seconds),
    pace: (r) => `${fmtPace(r.avgSpeed)} M/MIN`,
    top: (r) => `${fmtSpeed(r.topSpeed, imperial)} ${speedUnit(imperial)}`,
    avg: (r) => `${fmtSpeed(r.avgSpeed, imperial)} ${speedUnit(imperial)}`,
  };
  const sorted = runs.slice().sort((a, b) => key[board](a) - key[board](b)).slice(0, 20);
  const leaderOf = (d: string) => sorted.find((r) => r.driver === d);
  const drivers = [...new Set(runs.map((r) => r.driver))];
  return (
    <View style={{ gap: 8 }}>
      <Segmented<Board> value={board} onChange={setBoard}
        options={[{ v: 'time', label: 'Time' }, { v: 'pace', label: 'Pace' }, { v: 'top', label: 'Top' }, { v: 'avg', label: 'Avg' }]} />
      {drivers.length > 1 && (
        <View style={{ flexDirection: 'row', gap: 16 }}>
          {drivers.map((d) => {
            const r = leaderOf(d);
            return r ? <Stat key={d} value={value[board](r)} label={`${d} best`} color={d === me ? C.accent : C.text} /> : null;
          })}
        </View>
      )}
      {sorted.map((r, i) => (
        <View key={r.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4 }}>
          <Text style={{ fontFamily: F.display, fontSize: 18, width: 30, color: i === 0 ? C.accent : C.text60 }}>P{i + 1}</Text>
          <View style={{ flex: 1 }}>
            <Text style={{ fontFamily: F.display, fontSize: 16, color: r.driver === me ? C.accent : C.text }}>{r.driver.toUpperCase()}</Text>
            <Text style={meta}>{new Date(r.createdAt).toLocaleDateString()}{r.car ? ` · ${r.car.toUpperCase()}` : ''}</Text>
          </View>
          <Text style={{ fontFamily: F.display, fontSize: 18, color: C.text }}>{value[board](r)}</Text>
        </View>
      ))}
    </View>
  );
}

const meta = { fontFamily: F.displaySemi, fontSize: 12, letterSpacing: 1.4, color: C.text60 } as const;
const input = {
  backgroundColor: C.surfaceHi, borderRadius: R.sm, borderWidth: 1, borderColor: C.border,
  color: C.text, fontFamily: F.bodyMed, fontSize: 15, paddingHorizontal: 12, paddingVertical: 10,
} as const;
