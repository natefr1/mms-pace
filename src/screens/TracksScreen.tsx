import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import React, { useState } from 'react';
import { Alert, Pressable, Text, TextInput, View } from 'react-native';
import { fmtDist, fmtDur, fmtSpeed, parseGPX, speedUnit, toGPX } from '../lib/format';
import { cumulative } from '../lib/geo';
import { useSession } from '../state/session';
import { Track, uid, useStore } from '../state/store';
import { C, F, R } from '../theme';
import { Body, Btn, Card, H, Icon, Label, Stat } from '../ui/kit';
import Screen from '../ui/Screen';

export default function TracksScreen({ goDrive }: { goDrive: () => void }) {
  const store = useStore();
  const ses = useSession();
  const imp = store.settings.imperial;
  const [name, setName] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [editName, setEditName] = useState('');

  const save = () => {
    const pts = ses.stopRecording();
    if (pts.length < 2) { Alert.alert('Too short', 'Drive a bit further before saving.'); return; }
    const meters = cumulative(pts.map((p) => [p[0], p[1]])).pop() ?? 0;
    const t: Track = {
      id: uid(),
      name: name.trim() || `Run ${new Date().toLocaleDateString()}`,
      createdAt: Date.now() - pts[pts.length - 1][2] * 1000,
      meters,
      seconds: pts[pts.length - 1][2],
      topSpeed: Math.max(...pts.map((p) => p[3])),
      pts,
    };
    store.set('tracks', (ts) => [t, ...ts]);
    setName('');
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
      const meters = cumulative(pts).pop() ?? 0;
      const t: Track = {
        id: uid(),
        name: r.result.name.replace(/\.gpx$/i, ''),
        createdAt: Date.now(), meters, seconds: 0, topSpeed: 0,
        pts: pts.map(([x, y]) => [x, y, 0, 0]),
      };
      store.set('tracks', (ts) => [t, ...ts]);
    } catch (e: any) {
      Alert.alert('Import failed', e?.message ?? String(e));
    }
  };

  const drive = (t: Track) => {
    ses.previewLine(t.name, t.pts.map((p) => [p[0], p[1]]));
    goDrive();
  };

  const del = (t: Track) =>
    Alert.alert('Delete track?', `"${t.name}" will be gone for good.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => store.set('tracks', (ts) => ts.filter((x) => x.id !== t.id)) },
    ]);

  const recMeters = ses.recPts.length > 1 ? cumulative(ses.recPts.map((p) => [p[0], p[1]])).pop() ?? 0 : 0;

  return (
    <Screen>
      <Label icon="map-marker-path">Saved tracks</Label>
      <H a="Your" b="Runs" />
      <Body dim style={{ marginTop: 6, marginBottom: 16 }}>
        Record a drive, name it, and run it again with pace notes built from your own line.
      </Body>

      <Card style={{ borderColor: ses.recording ? C.hard : C.border, gap: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Icon name="record-circle" size={18} color={ses.recording ? C.hard : C.text40} />
          <Text style={{ fontFamily: F.display, fontSize: 18, color: C.text }}>
            {ses.recording ? 'RECORDING' : 'RECORDER'}
          </Text>
        </View>
        {ses.recording ? (
          <>
            <View style={{ flexDirection: 'row', gap: 24 }}>
              <Stat value={fmtDist(recMeters, imp)} label="Distance" />
              <Stat value={ses.recPts.length} label="Points" />
            </View>
            <TextInput
              value={name}
              onChangeText={setName}
              placeholder="Name this run (e.g. FM 1960 Night Loop)"
              placeholderTextColor={C.text40}
              selectionColor={C.accent}
              style={input}
            />
            <Btn title="Stop & save" icon="content-save" kind="danger" onPress={save} />
          </>
        ) : (
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Btn title="Start recording" icon="record-circle-outline" onPress={ses.startRecording} style={{ flex: 1 }} />
            <Btn title="GPX" icon="file-import" kind="bronze" onPress={importGPX} />
          </View>
        )}
      </Card>

      <View style={{ gap: 10, marginTop: 14 }}>
        {store.tracks.length === 0 && <Body dim>No runs yet.</Body>}
        {store.tracks.map((t) => (
          <Card key={t.id} style={{ gap: 10 }}>
            {editing === t.id ? (
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <TextInput value={editName} onChangeText={setEditName} autoFocus selectionColor={C.accent} style={[input, { flex: 1 }]} />
                <Btn small title="Save" onPress={() => {
                  store.set('tracks', (ts) => ts.map((x) => (x.id === t.id ? { ...x, name: editName.trim() || x.name } : x)));
                  setEditing(null);
                }} />
              </View>
            ) : (
              <Pressable onLongPress={() => { setEditing(t.id); setEditName(t.name); }}>
                <Text style={{ fontFamily: F.display, fontSize: 22, color: C.text }}>{t.name.toUpperCase()}</Text>
                <Text style={{ fontFamily: F.displaySemi, fontSize: 12, letterSpacing: 1.6, color: C.text60 }}>
                  {new Date(t.createdAt).toLocaleDateString()} · HOLD TO RENAME
                </Text>
              </Pressable>
            )}
            <View style={{ flexDirection: 'row', gap: 22 }}>
              <Stat value={fmtDist(t.meters, imp)} label="Distance" />
              {t.seconds > 0 && <Stat value={fmtDur(t.seconds)} label="Time" />}
              {t.topSpeed > 0 && <Stat value={fmtSpeed(t.topSpeed, imp)} unit={speedUnit(imp)} label="Top" color={C.accent} />}
            </View>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Btn small title="Drive it" icon="steering" onPress={() => drive(t)} style={{ flex: 1 }} />
              <Btn small title="GPX" icon="export-variant" kind="bronze" onPress={() => exportGPX(t)} />
              <Btn small title="" icon="pencil" kind="ghost" onPress={() => { setEditing(t.id); setEditName(t.name); }} />
              <Btn small title="" icon="delete" kind="ghost" onPress={() => del(t)} />
            </View>
          </Card>
        ))}
      </View>
    </Screen>
  );
}

const input = {
  backgroundColor: C.surfaceHi, borderRadius: R.sm, borderWidth: 1, borderColor: C.border,
  color: C.text, fontFamily: F.bodyMed, fontSize: 15, paddingHorizontal: 12, paddingVertical: 10,
} as const;
