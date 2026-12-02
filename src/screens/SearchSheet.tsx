import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fmtDist } from '../lib/format';
import { dist } from '../lib/geo';
import { GeoResult, searchPlaces } from '../lib/routing';
import { useSession } from '../state/session';
import { useStore } from '../state/store';
import { C, F, R } from '../theme';
import { Body, H, Icon, IconTile, Label } from '../ui/kit';

export default function SearchSheet({ onClose }: { onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const ses = useSession();
  const { settings } = useStore();
  const [q, setQ] = useState('');
  const [res, setRes] = useState<GeoResult[]>([]);
  const [loading, setLoading] = useState(false);
  const t = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (t.current) clearTimeout(t.current);
    if (q.trim().length < 2) { setRes([]); return; }
    t.current = setTimeout(async () => {
      setLoading(true);
      try { setRes(await searchPlaces(q, ses.fix?.at)); } catch { setRes([]); }
      setLoading(false);
    }, 300);
  }, [q]);

  const pick = (r: GeoResult) => {
    onClose();
    ses.routeTo({ title: r.title, at: r.at });
  };

  return (
    <View style={[StyleSheet.absoluteFill, st.wrap, { paddingTop: insets.top + 12 }]}>
      <View style={st.head}>
        <View style={{ flex: 1 }}>
          <Label icon="lightning-bolt">Fastest route</Label>
          <H a="Where" b="to?" size={36} />
        </View>
        <Pressable onPress={onClose} hitSlop={12}><Icon name="close" size={28} color={C.text} /></Pressable>
      </View>
      <View style={st.input}>
        <Icon name="magnify" size={22} color={C.accent} />
        <TextInput
          autoFocus
          value={q}
          onChangeText={setQ}
          placeholder="Address, place, track…"
          placeholderTextColor={C.text40}
          style={st.inputText}
          returnKeyType="search"
          selectionColor={C.accent}
        />
        {loading && <ActivityIndicator color={C.accent} />}
      </View>
      <FlatList
        data={res}
        keyExtractor={(r) => r.id}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ gap: 8, paddingBottom: 40 }}
        ListEmptyComponent={
          q.length < 2 ? <Body dim style={{ marginTop: 8 }}>Routes always pick the fastest way there. Pace notes ride on top.</Body> : undefined
        }
        renderItem={({ item }) => (
          <Pressable onPress={() => pick(item)} style={({ pressed }) => [st.row, pressed && { backgroundColor: C.surfaceHi }]}>
            <IconTile name="map-marker" size={36} />
            <View style={{ flex: 1 }}>
              <Text style={st.title} numberOfLines={1}>{item.title.toUpperCase()}</Text>
              {!!item.subtitle && <Body dim style={{ fontSize: 13 }}>{item.subtitle}</Body>}
            </View>
            {ses.fix && <Text style={st.d}>{fmtDist(dist(ses.fix.at, item.at), settings.imperial)}</Text>}
          </Pressable>
        )}
      />
    </View>
  );
}

const st = StyleSheet.create({
  wrap: { backgroundColor: C.bg, paddingHorizontal: 16 },
  head: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: 14 },
  input: {
    flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: C.surface, borderRadius: R.md,
    borderWidth: 1, borderColor: C.borderHi, paddingHorizontal: 14, marginBottom: 12,
  },
  inputText: { flex: 1, color: C.text, fontFamily: F.bodyMed, fontSize: 16, paddingVertical: 14 },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: C.surface, borderRadius: R.md,
    borderWidth: 1, borderColor: C.border, padding: 12,
  },
  title: { fontFamily: F.display, fontSize: 17, color: C.text },
  d: { fontFamily: F.displaySemi, fontSize: 13, letterSpacing: 1, color: C.accent },
});
