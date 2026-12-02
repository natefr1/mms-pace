import React, { useState } from 'react';
import { Alert, Pressable, Text, TextInput, View } from 'react-native';
import { fmtDist, fmtDur } from '../lib/format';
import { dist } from '../lib/geo';
import { useSession } from '../state/session';
import { Pin, uid, useStore } from '../state/store';
import { C, F, R } from '../theme';
import { Body, Btn, Card, H, Icon, IconTile, Label } from '../ui/kit';
import Screen from '../ui/Screen';
import SearchSheet, { Picked } from './SearchSheet';

const ICONS = ['account', 'account-heart', 'heart', 'star', 'food', 'coffee', 'gas-station', 'flag-checkered', 'car-wrench', 'parking', 'dumbbell', 'beach'];

export default function PinsScreen({ goDrive }: { goDrive: () => void }) {
  const store = useStore();
  const ses = useSession();
  const imp = store.settings.imperial;
  const here = ses.fix?.at;
  const [picking, setPicking] = useState<string | null>(null); // pin id being set, or 'new'
  const [draft, setDraft] = useState<{ name: string; icon: string } | null>(null);

  const go = (p: Pin) => {
    if (!p.at) { setPicking(p.id); return; }
    ses.routeTo({ title: p.name, at: p.at });
    goDrive();
  };

  const onPick = (s: Picked) => {
    const id = picking;
    setPicking(null);
    if (id === 'new' && draft) {
      store.set('pins', (ps) => [...ps, { id: uid(), kind: 'custom', name: draft.name.trim() || s.title, icon: draft.icon, at: s.at, address: s.address ?? s.title }]);
      setDraft(null);
    } else if (id) {
      store.set('pins', (ps) => ps.map((p) => (p.id === id ? { ...p, at: s.at, address: s.address ?? s.title } : p)));
    }
  };

  const slots = store.pins.filter((p) => p.kind !== 'custom');
  const custom = store.pins.filter((p) => p.kind === 'custom');

  return (
    <>
      <Screen>
        <Label icon="map-marker-star">Pins</Label>
        <H a="Your" b="spots" />
        <Body dim style={{ marginTop: 6, marginBottom: 14 }}>
          One tap to route. Pins also show on the map and at the top of search.
        </Body>

        <View style={{ flexDirection: 'row', gap: 8 }}>
          {slots.map((p) => (
            <Pressable key={p.id} onPress={() => go(p)} onLongPress={() => setPicking(p.id)} style={[slot, p.at && { borderColor: C.accent }]}>
              <Icon name={p.icon as any} size={26} color={p.at ? C.accent : C.text40} />
              <Text style={slotT}>{p.name.toUpperCase()}</Text>
              <Text style={slotS} numberOfLines={1}>
                {p.at ? (here ? fmtDist(dist(here, p.at), imp) : 'SET') : 'TAP TO SET'}
              </Text>
            </Pressable>
          ))}
        </View>
        <Body dim style={{ fontSize: 12, marginTop: 6 }}>Hold a spot to change where it points.</Body>

        <Label style={{ marginTop: 20 }} icon="map-marker-multiple">Saved places</Label>
        <View style={{ gap: 8, marginTop: 10 }}>
          {custom.map((p) => (
            <Card key={p.id} onPress={() => go(p)} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <IconTile name={p.icon as any} />
              <View style={{ flex: 1 }}>
                <Text style={title}>{p.name.toUpperCase()}</Text>
                <Body dim style={{ fontSize: 12 }} >{p.address ?? ''}</Body>
              </View>
              {here && p.at && <Text style={d}>{fmtDist(dist(here, p.at), imp)}</Text>}
              <Pressable hitSlop={10} onPress={() =>
                Alert.alert(p.name, undefined, [
                  { text: 'Move pin', onPress: () => setPicking(p.id) },
                  { text: 'Delete', style: 'destructive', onPress: () => store.set('pins', (ps) => ps.filter((x) => x.id !== p.id)) },
                  { text: 'Cancel', style: 'cancel' },
                ])}>
                <Icon name="dots-vertical" size={20} color={C.text40} />
              </Pressable>
            </Card>
          ))}

          {draft ? (
            <Card style={{ gap: 10 }}>
              <TextInput value={draft.name} onChangeText={(name) => setDraft({ ...draft, name })} autoFocus
                placeholder="Name (e.g. Jaylen's house)" placeholderTextColor={C.text40} selectionColor={C.accent} style={input} />
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                {ICONS.map((ic) => (
                  <Pressable key={ic} onPress={() => setDraft({ ...draft, icon: ic })}
                    style={[iconBtn, draft.icon === ic && { backgroundColor: C.accent }]}>
                    <Icon name={ic as any} size={20} color={draft.icon === ic ? C.onAccent : C.accent} />
                  </Pressable>
                ))}
              </View>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Btn small title="Pick location" icon="map-search" style={{ flex: 1 }} onPress={() => setPicking('new')} />
                <Btn small kind="ghost" title="Cancel" onPress={() => setDraft(null)} />
              </View>
            </Card>
          ) : (
            <Btn title="Add a place" icon="map-marker-plus" kind="bronze" onPress={() => setDraft({ name: '', icon: 'account' })} />
          )}
        </View>

        {store.trips.length > 0 && (
          <>
            <Label style={{ marginTop: 20 }} icon="history">Recent trips</Label>
            <View style={{ gap: 8, marginTop: 10 }}>
              {store.trips.slice(0, 8).map((t) => (
                <Card key={t.id} onPress={() => { ses.routeTrip(t.stops); goDrive(); }} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={title}>{t.title.toUpperCase()}</Text>
                    <Body dim style={{ fontSize: 12 }}>
                      {new Date(t.at).toLocaleDateString()} · {fmtDist(t.meters, imp)} · {fmtDur(t.seconds)}
                      {t.stops.length > 1 ? ` · ${t.stops.length - 1} stop${t.stops.length > 2 ? 's' : ''}` : ''}
                    </Body>
                  </View>
                  <Text style={d}>GO AGAIN</Text>
                </Card>
              ))}
            </View>
          </>
        )}
      </Screen>
      {picking && (
        <SearchSheet mode="pick" onClose={() => setPicking(null)} onPick={onPick}
          title={picking === 'new' ? `Find ${draft?.name || 'the place'}` : `Set ${store.pins.find((p) => p.id === picking)?.name ?? 'pin'}`} />
      )}
    </>
  );
}

const slot = {
  flex: 1, alignItems: 'center', gap: 4, backgroundColor: C.surface, borderRadius: R.md, borderWidth: 1,
  borderColor: C.border, paddingVertical: 16,
} as const;
const slotT = { fontFamily: F.display, fontSize: 17, color: C.text } as const;
const slotS = { fontFamily: F.displaySemi, fontSize: 11, letterSpacing: 1.4, color: C.text60 } as const;
const title = { fontFamily: F.display, fontSize: 18, color: C.text } as const;
const d = { fontFamily: F.displaySemi, fontSize: 13, letterSpacing: 1, color: C.accent } as const;
const iconBtn = { width: 40, height: 40, borderRadius: R.sm, backgroundColor: C.bronze, alignItems: 'center', justifyContent: 'center' } as const;
const input = {
  backgroundColor: C.surfaceHi, borderRadius: R.sm, borderWidth: 1, borderColor: C.border,
  color: C.text, fontFamily: F.bodyMed, fontSize: 15, paddingHorizontal: 12, paddingVertical: 10,
} as const;
