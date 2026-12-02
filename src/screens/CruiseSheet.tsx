import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSession } from '../state/session';
import { Stop, useStore } from '../state/store';
import { C, F, R } from '../theme';
import { Body, Btn, H, Icon, Label } from '../ui/kit';
import SearchSheet from './SearchSheet';

const TIMES = [15, 30, 45, 60, 90, 120];

/** Cruise: pick how long you want to drive, optionally a stop. */
export default function CruiseSheet({ onClose }: { onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const ses = useSession();
  const { pins } = useStore();
  const [mins, setMins] = useState(45);
  const [stop, setStop] = useState<Stop | null>(null);
  const [picking, setPicking] = useState(false);

  const go = () => { onClose(); ses.startCruise(mins, stop); };

  return (
    <View style={[StyleSheet.absoluteFill, st.wrap, { paddingTop: insets.top + 12 }]}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
        <View style={{ flex: 1 }}>
          <Label icon="weather-sunset">Cruise mode</Label>
          <H a="How long you" b="cruising?" size={36} />
        </View>
        <Pressable onPress={onClose} hitSlop={12}><Icon name="close" size={28} color={C.text} /></Pressable>
      </View>

      <View style={st.grid}>
        {TIMES.map((t) => (
          <Pressable key={t} onPress={() => setMins(t)} style={[st.time, mins === t && { backgroundColor: C.accent, borderColor: C.accent }]}>
            <Text style={[st.timeT, mins === t && { color: C.onAccent }]}>{t >= 60 ? `${t / 60}${t % 60 ? '.5' : ''}H` : `${t}M`}</Text>
          </Pressable>
        ))}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 4 }}>
        <Pressable onPress={() => setMins(Math.max(10, mins - 5))} style={st.step}><Icon name="minus" size={18} color={C.text} /></Pressable>
        <Text style={st.big}>{mins} MIN</Text>
        <Pressable onPress={() => setMins(Math.min(300, mins + 5))} style={st.step}><Icon name="plus" size={18} color={C.text} /></Pressable>
      </View>

      <Label style={{ marginTop: 22 }} icon="map-marker">Stop (optional)</Label>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
        <Pressable onPress={() => setStop(null)} style={[st.chip, !stop && st.chipOn]}>
          <Text style={[st.chipT, !stop && { color: C.onAccent }]}>NONE · LOOP HOME</Text>
        </Pressable>
        {pins.filter((p) => p.at).map((p) => (
          <Pressable key={p.id} onPress={() => setStop({ title: p.name, at: p.at! })} style={[st.chip, stop?.title === p.name && st.chipOn]}>
            <Text style={[st.chipT, stop?.title === p.name && { color: C.onAccent }]}>{p.name.toUpperCase()}</Text>
          </Pressable>
        ))}
        <Pressable onPress={() => setPicking(true)} style={st.chip}>
          <Text style={st.chipT}>{stop && !pins.some((p) => p.name === stop.title) ? stop.title.toUpperCase() : '+ SEARCH'}</Text>
        </Pressable>
      </View>
      <Body dim style={{ fontSize: 13, marginTop: 12 }}>
        {stop
          ? `Pads the drive to ${stop.title} with scenic roads to fill ${mins} min. If the stop alone takes longer, it tells you how much over.`
          : `Builds a loop on scenic, low-light roads that brings you back here in about ${mins} min.`}
      </Body>

      <Btn title="Plan cruise" icon="steering" style={{ marginTop: 18 }} onPress={go} />
      {picking && <SearchSheet mode="pick" title="Cruise stop" onClose={() => setPicking(false)} onPick={(s) => setStop({ title: s.title, at: s.at })} />}
    </View>
  );
}

const st = StyleSheet.create({
  wrap: { backgroundColor: C.bg, paddingHorizontal: 16, zIndex: 50 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 16 },
  time: { width: '31.5%', alignItems: 'center', paddingVertical: 14, backgroundColor: C.surface, borderWidth: 1, borderColor: C.border, borderRadius: R.md },
  timeT: { fontFamily: F.display, fontSize: 22, color: C.text },
  step: { width: 38, height: 38, borderRadius: R.sm, backgroundColor: C.bronze, alignItems: 'center', justifyContent: 'center' },
  big: { fontFamily: F.display, fontSize: 30, color: C.accent, minWidth: 110, textAlign: 'center' },
  chip: { borderWidth: 1, borderColor: C.border, backgroundColor: C.surface, borderRadius: R.pill, paddingHorizontal: 12, paddingVertical: 8 },
  chipOn: { backgroundColor: C.accent, borderColor: C.accent },
  chipT: { fontFamily: F.displaySemi, fontSize: 13, letterSpacing: 1.4, color: C.text },
});
