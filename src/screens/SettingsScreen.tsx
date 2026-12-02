import React from 'react';
import { Pressable, Switch, Text, TextInput, View } from 'react-native';
import { NoteMode } from '../lib/paceNotes';
import { DEFAULT_VALHALLA } from '../lib/routing';
import { Settings, useStore } from '../state/store';
import { BRAND, C, F, R } from '../theme';
import { Body, CalloutPill, Card, H, Icon, Label, Segmented } from '../ui/kit';
import Screen from '../ui/Screen';

export default function SettingsScreen() {
  const { settings: s, setSetting } = useStore();

  return (
    <Screen>
      <Label icon="tune-variant">Settings</Label>
      <H a="Adapted to" b="every driver" />

      {/* Pace note mode — mirrors the Rods "Simple / Advanced" section */}
      <Label style={{ marginTop: 22 }} icon="bullhorn">Pace notes</Label>
      <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
        {(['simple', 'advanced'] as NoteMode[]).map((m) => {
          const on = s.noteMode === m;
          return (
            <Pressable key={m} onPress={() => setSetting('noteMode', m)} style={{ flex: 1 }}>
              <Card style={[{ gap: 10, alignItems: 'center' }, on && { borderColor: C.accent }]}>
                <Text style={{ fontFamily: F.display, fontSize: 20, color: on ? C.accent : C.text }}>{m.toUpperCase()}</Text>
                <CalloutPill size={17} text={m === 'simple' ? 'EASY RIGHT' : 'RIGHT 5'} sev={5} />
                <CalloutPill size={17} text={m === 'simple' ? 'HARD LEFT' : 'LEFT 2'} sev={2} />
                <Body dim style={{ fontSize: 12, textAlign: 'center', lineHeight: 16 }}>
                  {m === 'simple' ? 'Easy · Medium · Hard' : 'Rally 1–6. 1 is the sharpest, 6 barely a bend.'}
                </Body>
              </Card>
            </Pressable>
          );
        })}
      </View>

      <Card style={{ marginTop: 10, gap: 14 }}>
        <Stepper label="Timing till callout" value={s.leadSec} unit="SEC" min={3} max={12} onChange={(v) => setSetting('leadSec', v)} />
        <Stepper label="Call corners up to" value={s.minSev} unit={s.minSev === 6 ? 'ALL' : ''} min={3} max={6} onChange={(v) => setSetting('minSev', v)} />
        <Toggle label="Voice pace notes" k="voice" />
        <Toggle label="Call hazards (bumps, cameras, surface)" k="hazards" />
        <Toggle label="Co-driver mode (screen + haptics, no audio)" k="coDriver" />
      </Card>

      <Label style={{ marginTop: 22 }} icon="navigation-variant">Navigation</Label>
      <Card style={{ marginTop: 10, gap: 14 }}>
        <Toggle label="Spoken turn-by-turn" k="navVoice" />
        <Toggle label="Avoid highways (backroads)" k="avoidHighways" />
        <View style={{ gap: 6 }}>
          <Text style={lbl}>UNITS</Text>
          <Segmented
            value={s.imperial ? 'imp' : 'met'}
            onChange={(v) => setSetting('imperial', v === 'imp')}
            options={[{ v: 'imp', label: 'Imperial' }, { v: 'met', label: 'Metric' }]}
          />
        </View>
        <View style={{ gap: 6 }}>
          <Text style={lbl}>ROUTING SERVER (VALHALLA)</Text>
          <TextInput
            value={s.routingServer}
            onChangeText={(v) => setSetting('routingServer', v.trim() || DEFAULT_VALHALLA)}
            autoCapitalize="none"
            autoCorrect={false}
            selectionColor={C.accent}
            style={{ backgroundColor: C.surfaceHi, borderRadius: R.sm, borderWidth: 1, borderColor: C.border, color: C.text, fontFamily: F.body, fontSize: 13, paddingHorizontal: 12, paddingVertical: 10 }}
          />
        </View>
      </Card>

      <Label style={{ marginTop: 22 }} icon="gas-station">Fuel burn</Label>
      <Card style={{ marginTop: 10, gap: 14 }}>
        <Stepper label="Spirited (× mpg)" value={s.spiritedMult} step={0.05} min={0.3} max={1} fixed={2} onChange={(v) => setSetting('spiritedMult', v)} />
        <Stepper label="Track (× mpg)" value={s.trackMult} step={0.05} min={0.2} max={1} fixed={2} onChange={(v) => setSetting('trackMult', v)} />
        <Body dim style={{ fontSize: 12 }}>Hard driving burns more than the sticker says. Log a few fill-ups and set these to match your car.</Body>
      </Card>

      <Card style={{ marginTop: 22, gap: 6 }}>
        <Text style={{ fontFamily: F.display, fontSize: 18, color: C.text, letterSpacing: 3 }}>{BRAND.name}</Text>
        <Body dim style={{ fontSize: 12 }}>
          Map data © OpenStreetMap contributors (ODbL). Tiles: OpenFreeMap. Routing: Valhalla (FOSSGIS). Search: Photon.
          Pace notes are a guide, not a guarantee — drive to what you see.
        </Body>
      </Card>
    </Screen>
  );

  function Toggle({ label, k }: { label: string; k: keyof Settings }) {
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        <Text style={[row, { flex: 1 }]}>{label}</Text>
        <Switch
          value={!!s[k]}
          onValueChange={(v) => setSetting(k, v as never)}
          trackColor={{ true: C.accent, false: C.surfaceHi }}
          thumbColor="#fff"
        />
      </View>
    );
  }
}

function Stepper({ label, value, onChange, min, max, step = 1, unit, fixed = 0 }: {
  label: string; value: number; onChange: (v: number) => void; min: number; max: number; step?: number; unit?: string; fixed?: number;
}) {
  const clamp = (v: number) => Math.min(max, Math.max(min, Math.round(v / step) * step));
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <Text style={[row, { flex: 1 }]}>{label}</Text>
      <Pressable onPress={() => onChange(clamp(value - step))} style={btn}><Icon name="minus" size={18} color={C.text} /></Pressable>
      <Text style={{ fontFamily: F.display, fontSize: 20, color: C.accent, minWidth: 56, textAlign: 'center' }}>
        {value.toFixed(fixed)}{unit ? <Text style={{ fontSize: 12, color: C.text60 }}> {unit}</Text> : null}
      </Text>
      <Pressable onPress={() => onChange(clamp(value + step))} style={btn}><Icon name="plus" size={18} color={C.text} /></Pressable>
    </View>
  );
}

const lbl = { fontFamily: F.displaySemi, fontSize: 12, letterSpacing: 2.2, color: C.text60 } as const;
const row = { fontFamily: F.bodyMed, fontSize: 14, color: C.text80 } as const;
const btn = { width: 34, height: 34, borderRadius: R.sm, backgroundColor: C.bronze, alignItems: 'center', justifyContent: 'center' } as const;
