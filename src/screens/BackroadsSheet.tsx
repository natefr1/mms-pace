import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Backroad, MOODS, Mood, findBackroads } from '../lib/backroads';
import { fmtDist } from '../lib/format';
import { useSession } from '../state/session';
import { Track, uid, useStore } from '../state/store';
import { C, F, R } from '../theme';
import { Body, Btn, H, Icon, Label } from '../ui/kit';

/** "What are you feeling?" → real roads near you that match. */
export default function BackroadsSheet({ onClose }: { onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const ses = useSession();
  const store = useStore();
  const imp = store.settings.imperial;
  const [mood, setMood] = useState<Mood>('twisty');
  const [list, setList] = useState<Backroad[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [saved, setSaved] = useState<Set<string>>(new Set());

  useEffect(() => {
    const at = ses.fix?.at;
    if (!at) { setErr('Waiting for GPS…'); return; }
    let live = true;
    setLoading(true);
    setErr(null);
    setList(null);
    findBackroads(at, mood)
      .then((r) => live && setList(r))
      .catch(() => live && setErr('Map data server is busy. Try again in a minute.'))
      .finally(() => live && setLoading(false));
    return () => { live = false; };
  }, [mood, ses.fix != null]);

  const drive = (r: Backroad) => {
    onClose();
    ses.routeTrip([{ title: `${r.name} (start)`, at: r.start }, { title: r.name, at: r.end }]);
  };

  const save = (r: Backroad) => {
    const t: Track = {
      id: uid(), name: r.name, createdAt: Date.now(), meters: r.km * 1000, seconds: 0, topSpeed: 0,
      pts: r.line.map(([x, y]) => [x, y, 0, 0]), drawn: true, owner: store.settings.driverName || 'Me',
    };
    store.set('tracks', (ts) => [t, ...ts]);
    setSaved((s) => new Set(s).add(r.id));
  };

  return (
    <View style={[StyleSheet.absoluteFill, st.wrap, { paddingTop: insets.top + 12 }]}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
        <View style={{ flex: 1 }}>
          <Label icon="compass-rose">Find a drive</Label>
          <H a="What are you" b="feeling?" size={36} />
        </View>
        <Pressable onPress={onClose} hitSlop={12}><Icon name="close" size={28} color={C.text} /></Pressable>
      </View>

      <View style={st.moods}>
        {MOODS.map((m) => {
          const on = m.k === mood;
          return (
            <Pressable key={m.k} onPress={() => setMood(m.k)} style={[st.mood, on && { backgroundColor: C.accent, borderColor: C.accent }]}>
              <Icon name={m.icon as any} size={20} color={on ? C.onAccent : C.accent} />
              <Text style={[st.moodT, on && { color: C.onAccent }]}>{m.label.toUpperCase()}</Text>
              <Text style={[st.moodB, on && { color: C.onAccent }]}>{m.blurb}</Text>
            </Pressable>
          );
        })}
      </View>

      <ScrollView contentContainerStyle={{ gap: 8, paddingBottom: insets.bottom + 40 }}>
        {loading && (
          <View style={{ alignItems: 'center', gap: 8, marginTop: 24 }}>
            <ActivityIndicator color={C.accent} />
            <Text style={st.scan}>SCANNING ROADS AROUND YOU</Text>
          </View>
        )}
        {err && <Body style={{ color: C.hard }}>{err}</Body>}
        {list && list.length === 0 && <Body dim>Nothing matched that mood nearby. Try another one.</Body>}
        {list?.map((r) => (
          <View key={r.id} style={st.card}>
            <Pressable onPress={() => drive(r)} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View style={{ flex: 1 }}>
                <Text style={st.name} numberOfLines={1}>{r.name.toUpperCase()}</Text>
                <Text style={st.meta}>
                  {fmtDist(r.km * 1000, imp)} LONG · {fmtDist(r.fromYouKm * 1000, imp)} AWAY
                </Text>
              </View>
              <View style={{ flexDirection: 'row' }}>
                {Array.from({ length: 5 }, (_, i) => (
                  <Icon key={i} name="chevron-right" size={18} color={i < r.rating ? C.accent : C.surfaceHi} style={{ marginLeft: -8 }} />
                ))}
              </View>
            </Pressable>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
              <Btn small title="Drive it" icon="steering" onPress={() => drive(r)} style={{ flex: 1 }} />
              <Btn small kind="bronze" icon={saved.has(r.id) ? 'check' : 'bookmark-plus'} title={saved.has(r.id) ? 'Saved' : 'Save track'}
                disabled={saved.has(r.id)} onPress={() => save(r)} />
            </View>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

const st = StyleSheet.create({
  wrap: { backgroundColor: C.bg, paddingHorizontal: 16, zIndex: 50 },
  moods: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginVertical: 14 },
  mood: { width: '48.5%', backgroundColor: C.surface, borderWidth: 1, borderColor: C.border, borderRadius: R.md, padding: 12, gap: 2 },
  moodT: { fontFamily: F.display, fontSize: 18, color: C.text },
  moodB: { fontFamily: F.body, fontSize: 12, color: C.text60 },
  scan: { fontFamily: F.displaySemi, fontSize: 13, letterSpacing: 2, color: C.text60 },
  card: { backgroundColor: C.surface, borderWidth: 1, borderColor: C.border, borderRadius: R.md, padding: 14 },
  name: { fontFamily: F.display, fontSize: 20, color: C.text },
  meta: { fontFamily: F.displaySemi, fontSize: 12, letterSpacing: 1.5, color: C.text60 },
});
