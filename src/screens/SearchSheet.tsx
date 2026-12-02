import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fmtDist } from '../lib/format';
import { dist } from '../lib/geo';
import { GeoResult, searchPlaces } from '../lib/search';
import { useSession } from '../state/session';
import { Stop, useStore } from '../state/store';
import { C, F, R } from '../theme';
import { Body, H, Icon, IconTile, Label } from '../ui/kit';
import type { PlaceRef } from './PlaceCard';

export type SearchMode = 'go' | 'stop' | 'pick';
export type Picked = Stop & { address?: string };

/** go = route there · stop = add as a stop · pick = just return a place (for pins) */
export default function SearchSheet({ mode = 'go', onClose, onPick, title, onOpenPlace }: {
  mode?: SearchMode; onClose: () => void; onPick?: (s: Picked) => void; title?: string; onOpenPlace?: (p: PlaceRef) => void;
}) {
  const insets = useSafeAreaInsets();
  const ses = useSession();
  const { settings, pins, trips } = useStore();
  const [q, setQ] = useState('');
  const [res, setRes] = useState<GeoResult[]>([]);
  const [loading, setLoading] = useState(false);
  const t = useRef<ReturnType<typeof setTimeout> | null>(null);
  const here = ses.fix?.at;

  useEffect(() => {
    if (t.current) clearTimeout(t.current);
    if (q.trim().length < 2) { setRes([]); return; }
    t.current = setTimeout(async () => {
      setLoading(true);
      try { setRes(await searchPlaces(q, here)); } catch { setRes([]); }
      setLoading(false);
    }, 280);
  }, [q]);

  const choose = (s: Picked) => {
    onClose();
    if (mode === 'pick') onPick?.(s);
    else if (mode === 'stop') ses.addStop(s);
    else ses.routeTo(s);
  };

  const ql = q.trim().toLowerCase();
  const pinHits = mode === 'pick' ? [] : pins.filter((p) => p.at && (!ql || p.name.toLowerCase().includes(ql)));

  const heading = title ?? (mode === 'stop' ? 'Add a stop' : mode === 'pick' ? 'Pick a place' : 'Where to?');
  const words = heading.split(' ');

  return (
    <View style={[StyleSheet.absoluteFill, st.wrap, { paddingTop: insets.top + 12 }]}>
      <View style={st.head}>
        <View style={{ flex: 1 }}>
          <Label icon={mode === 'stop' ? 'map-marker-plus' : 'lightning-bolt'}>
            {mode === 'stop' ? 'Stop on the way' : mode === 'pick' ? 'Set pin' : 'Fastest route'}
          </Label>
          <H a={words.slice(0, -1).join(' ') || words[0]} b={words.length > 1 ? words[words.length - 1] : undefined} size={36} />
        </View>
        <Pressable onPress={onClose} hitSlop={12}><Icon name="close" size={28} color={C.text} /></Pressable>
      </View>
      <View style={st.input}>
        <Icon name="magnify" size={22} color={C.accent} />
        <TextInput
          autoFocus
          value={q}
          onChangeText={setQ}
          placeholder="Place, address, business…"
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
        contentContainerStyle={{ gap: 8, paddingBottom: 60 }}
        ListHeaderComponent={
          <View style={{ gap: 8, marginBottom: res.length ? 8 : 0 }}>
            {mode === 'pick' && here && (
              <Row icon="crosshairs-gps" title="Use where I am now" sub="Drop the pin at your current spot"
                onPress={() => choose({ title: 'Current location', at: here })} />
            )}
            {pinHits.map((p) => (
              <Row key={p.id} icon={p.icon} title={p.name} sub={p.address ?? 'Pinned'} accent
                right={here && p.at ? fmtDist(dist(here, p.at), settings.imperial) : undefined}
                onPress={() => choose({ title: p.name, at: p.at! })} />
            ))}
            {!ql && mode === 'go' && trips.slice(0, 4).map((tr) => (
              <Row key={tr.id} icon="history" title={tr.title}
                sub={tr.stops.length > 1 ? `${tr.stops.length - 1} stop${tr.stops.length > 2 ? 's' : ''} · go again` : 'Go again'}
                onPress={() => { onClose(); ses.routeTrip(tr.stops); }} />
            ))}
          </View>
        }
        ListEmptyComponent={
          q.length >= 2 && !loading ? <Body dim style={{ marginTop: 8 }}>Nothing close by matched. Try the street name.</Body> : undefined
        }
        renderItem={({ item }) => (
          <Row icon={item.icon} title={item.title}
            tag={item.kind === 'business' ? item.category : item.category}
            business={item.kind === 'business'}
            sub={item.subtitle}
            right={item.meters != null ? fmtDist(item.meters, settings.imperial) : undefined}
            onPress={() => {
              if (item.kind === 'business' && mode === 'go' && onOpenPlace) {
                onClose();
                onOpenPlace({ title: item.title, at: item.at, category: item.category, icon: item.icon, osm: item.osm });
              } else choose({ title: item.title, at: item.at, address: item.subtitle });
            }} />
        )}
      />
    </View>
  );
}

function Row({ icon, title, sub, right, onPress, accent, tag, business }: {
  icon: string; title: string; sub?: string; right?: string; onPress: () => void; accent?: boolean; tag?: string; business?: boolean;
}) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [st.row, accent && { borderColor: C.accent }, pressed && { backgroundColor: C.surfaceHi }]}>
      {business ? (
        <View style={st.bizIcon}><Icon name={icon as any} size={19} color={C.onAccent} /></View>
      ) : (
        <IconTile name={icon as any} size={36} />
      )}
      <View style={{ flex: 1 }}>
        <Text style={st.title} numberOfLines={1}>{title.toUpperCase()}</Text>
        {!!tag && <Text style={[st.tag, business && { color: C.accent }]} numberOfLines={1}>{tag.toUpperCase()}</Text>}
        {!!sub && <Body dim style={{ fontSize: 13 }}>{sub}</Body>}
      </View>
      {right && <Text style={st.d}>{right}</Text>}
    </Pressable>
  );
}

const st = StyleSheet.create({
  wrap: { backgroundColor: C.bg, paddingHorizontal: 16, zIndex: 50 },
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
  tag: { fontFamily: F.displaySemi, fontSize: 11, letterSpacing: 1.4, color: C.text60 },
  bizIcon: { width: 36, height: 36, borderRadius: 18, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center' },
});
