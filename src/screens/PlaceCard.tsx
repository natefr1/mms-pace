import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fmtDist } from '../lib/format';
import { LngLat, dist } from '../lib/geo';
import { PlaceDetails, placeDetails } from '../lib/places';
import { useSession } from '../state/session';
import { uid, useStore } from '../state/store';
import { C, F, R } from '../theme';
import { Body, Btn, Icon, Label } from '../ui/kit';

export type PlaceRef = {
  title: string; at: LngLat; category?: string; icon?: string;
  osm?: { type: 'node' | 'way' | 'relation'; id: number };
};

/** Apple-Maps-style business sheet: photos, rating, open now, hours, reviews, then Go / Stop / Pin. */
export default function PlaceCard({ place, onClose }: { place: PlaceRef; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const store = useStore();
  const ses = useSession();
  const [d, setD] = useState<PlaceDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [showHours, setShowHours] = useState(false);
  const imp = store.settings.imperial;

  useEffect(() => {
    let live = true;
    setLoading(true);
    placeDetails(place.title, place.at, { osm: place.osm, googleKey: store.settings.googleKey })
      .then((x) => live && setD(x))
      .finally(() => live && setLoading(false));
    return () => { live = false; };
  }, [place.title, place.at[0], place.at[1]]);

  const name = d?.name ?? place.title;
  const go = () => { onClose(); ses.routeTo({ title: name, at: place.at }); };
  const stop = () => { onClose(); ses.addStop({ title: name, at: place.at }); };
  const pin = () => {
    store.set('pins', (ps) => [...ps, { id: uid(), kind: 'custom', name, icon: place.icon ?? 'star', at: place.at, address: d?.address }]);
    onClose();
  };
  const away = ses.fix ? fmtDist(dist(ses.fix.at, place.at), imp) : null;

  return (
    <View style={[StyleSheet.absoluteFill, { zIndex: 60 }]} pointerEvents="box-none">
      <Pressable style={st.scrim} onPress={onClose} />
      <View style={[st.sheet, { paddingBottom: insets.bottom + 12 }]}>
        <View style={st.grab} />
        <ScrollView contentContainerStyle={{ gap: 10, paddingBottom: 8 }} showsVerticalScrollIndicator={false}>
          {d && d.photos.length > 0 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {d.photos.map((u, i) => <Image key={i} source={{ uri: u }} style={st.photo} />)}
            </ScrollView>
          )}
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Label icon={(place.icon as any) ?? 'map-marker'}>{(d?.category || place.category || 'Place').toString()}</Label>
              <Text style={st.name}>{name.toUpperCase()}</Text>
            </View>
            <Pressable onPress={onClose} hitSlop={10}><Icon name="close-circle" size={28} color={C.text40} /></Pressable>
          </View>

          <View style={st.metaRow}>
            {d?.rating != null && (
              <View style={st.metaItem}>
                <Icon name="star" size={16} color={C.medium} />
                <Text style={st.meta}>{d.rating.toFixed(1)}{d.ratingCount ? ` (${d.ratingCount})` : ''}</Text>
              </View>
            )}
            {d?.openNow != null && (
              <Text style={[st.meta, { color: d.openNow ? C.accent : C.hard }]}>{d.openNow ? 'OPEN NOW' : 'CLOSED'}</Text>
            )}
            {d?.price && <Text style={st.meta}>{d.price}</Text>}
            {away && <Text style={st.meta}>{away} AWAY</Text>}
          </View>

          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Btn title="Go" icon="navigation-variant" onPress={go} style={{ flex: 1 }} />
            <Btn title="Stop" icon="map-marker-plus" kind="bronze" onPress={stop} />
            <Btn title="" icon="star-plus" kind="ghost" onPress={pin} />
          </View>

          {loading && <ActivityIndicator color={C.accent} />}
          {d?.address && <Body dim style={{ fontSize: 13 }}>{d.address}</Body>}
          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
            {d?.phone && <Btn small kind="ghost" icon="phone" title="Call" onPress={() => Linking.openURL(`tel:${d.phone!.replace(/[^\d+]/g, '')}`)} />}
            {d?.website && <Btn small kind="ghost" icon="web" title="Website" onPress={() => Linking.openURL(d.website!)} />}
            {d?.hours && <Btn small kind="ghost" icon="clock-outline" title={showHours ? 'Hide hours' : 'Hours'} onPress={() => setShowHours(!showHours)} />}
          </View>
          {showHours && d?.hours?.map((h, i) => <Text key={i} style={st.hours}>{h}</Text>)}

          {d && d.reviews.length > 0 && (
            <View style={{ gap: 10, marginTop: 4 }}>
              <Label icon="comment-quote">Reviews</Label>
              {d.reviews.map((r, i) => (
                <View key={i} style={st.review}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    {r.photo ? <Image source={{ uri: r.photo }} style={st.avatar} /> : <View style={[st.avatar, { backgroundColor: C.bronze }]} />}
                    <Text style={st.author} numberOfLines={1}>{r.author}</Text>
                    <Text style={st.stars}>{'★'.repeat(Math.round(r.rating))}<Text style={{ color: C.text40 }}>{'★'.repeat(5 - Math.round(r.rating))}</Text></Text>
                  </View>
                  {!!r.when && <Text style={st.when}>{r.when}</Text>}
                  <Body style={{ fontSize: 13, lineHeight: 19 }} >{r.text.length > 320 ? `${r.text.slice(0, 320)}…` : r.text}</Body>
                </View>
              ))}
            </View>
          )}
          {d && !loading && d.source === 'osm' && !store.settings.googleKey && (
            <Body dim style={{ fontSize: 11 }}>Add a Google Places key in Setup for photos, ratings and reviews.</Body>
          )}
        </ScrollView>
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  scrim: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.35)' } as any,
  sheet: {
    position: 'absolute', left: 0, right: 0, bottom: 0, maxHeight: '78%', backgroundColor: C.bgSite,
    borderTopLeftRadius: 22, borderTopRightRadius: 22, borderWidth: 1, borderColor: C.border, paddingHorizontal: 16, paddingTop: 8,
  },
  grab: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: C.text40, marginBottom: 10 },
  photo: { width: 220, height: 140, borderRadius: R.md, backgroundColor: C.surface },
  name: { fontFamily: F.display, fontSize: 28, color: C.text, lineHeight: 30 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 14, flexWrap: 'wrap' },
  metaItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  meta: { fontFamily: F.displaySemi, fontSize: 14, letterSpacing: 1, color: C.text80 },
  hours: { fontFamily: F.body, fontSize: 13, color: C.text80 },
  review: { backgroundColor: C.surface, borderRadius: R.md, borderWidth: 1, borderColor: C.border, padding: 12, gap: 6 },
  avatar: { width: 26, height: 26, borderRadius: 13 },
  author: { flex: 1, fontFamily: F.bodyBold, fontSize: 13, color: C.text },
  stars: { fontSize: 13, color: C.medium },
  when: { fontFamily: F.body, fontSize: 11, color: C.text60 },
});
