import * as Updates from 'expo-updates';
import React from 'react';
import { Pressable, Switch, Text, TextInput, View } from 'react-native';
import { useAuth } from '../state/auth';
import { NoteMode } from '../lib/paceNotes';
import { DEFAULT_VALHALLA } from '../lib/routing';
import { Settings, useStore } from '../state/store';
import { BRAND, C, F, R } from '../theme';
import { Body, CalloutPill, Card, H, Icon, Label, Segmented } from '../ui/kit';
import Screen from '../ui/Screen';

export default function SettingsScreen() {
  const { settings: s, setSetting } = useStore();
  const auth = useAuth();

  const Toggle = ({ label, k }: { label: string; k: keyof Settings }) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
      <Text style={[row, { flex: 1 }]}>{label}</Text>
      <Switch value={!!s[k]} onValueChange={(v) => setSetting(k, v as never)}
        trackColor={{ true: C.accent, false: C.surfaceHi }} thumbColor="#fff" />
    </View>
  );

  const Field = ({ label, k, placeholder, secure, caps }: { label: string; k: keyof Settings; placeholder?: string; secure?: boolean; caps?: boolean }) => (
    <View style={{ gap: 6 }}>
      <Text style={lbl}>{label.toUpperCase()}</Text>
      <TextInput
        defaultValue={String(s[k] ?? '')}
        onEndEditing={(e) => setSetting(k, e.nativeEvent.text.trim() as never)}
        placeholder={placeholder}
        placeholderTextColor={C.text40}
        autoCapitalize={caps ? 'words' : 'none'}
        autoCorrect={false}
        secureTextEntry={secure}
        selectionColor={C.accent}
        style={input}
      />
    </View>
  );

  return (
    <Screen>
      <Label icon="tune-variant">Setup</Label>
      <H a="Adapted to" b="every driver" />

      <Label style={{ marginTop: 22 }} icon="bullhorn">Pace notes</Label>
      <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
        {(['simple', 'advanced'] as NoteMode[]).map((m) => {
          const on = s.noteMode === m;
          return (
            <Pressable key={m} onPress={() => setSetting('noteMode', m)} style={{ flex: 1 }}>
              <Card style={[{ gap: 8 }, on && { borderColor: C.accent }]}>
                <Text style={{ fontFamily: F.display, fontSize: 20, color: on ? C.accent : C.text, textAlign: 'center' }}>{m.toUpperCase()}</Text>
                <CalloutPill compact size={16} text={m === 'simple' ? 'EASY RIGHT' : 'RIGHT 5'} sev={5} />
                <CalloutPill compact size={16} text={m === 'simple' ? 'HARD LEFT' : 'LEFT 2'} sev={2} />
                <Body dim style={{ fontSize: 12, textAlign: 'center', lineHeight: 16 }}>
                  {m === 'simple' ? 'Easy · Medium · Hard' : 'Rally 1–6. 1 is the sharpest.'}
                </Body>
              </Card>
            </Pressable>
          );
        })}
      </View>

      <Card style={{ marginTop: 10, gap: 14 }}>
        <Stepper label="Timing till callout" value={s.leadSec} unit="SEC" min={3} max={12} onChange={(v) => setSetting('leadSec', v)} />
        <View style={{ gap: 6 }}>
          <Text style={lbl}>CORNER SENSITIVITY</Text>
          <Segmented value={s.sensitivity ?? 'normal'} onChange={(v) => setSetting('sensitivity', v as any)}
            options={[{ v: 'low', label: 'Low' }, { v: 'normal', label: 'Normal' }, { v: 'high', label: 'High' }]} />
          <Body dim style={{ fontSize: 12 }}>Higher calls gentler bends. Applies to the next route you plan.</Body>
        </View>
        <Stepper label="Call corners up to" value={s.minSev} unit={s.minSev === 6 ? 'ALL' : ''} min={3} max={6} onChange={(v) => setSetting('minSev', v)} />
        <Toggle label="Voice pace notes" k="voice" />
        <Toggle label="Call hazards (bumps, cameras, surface)" k="hazards" />
        <Toggle label="Co-driver mode (screen + haptics, no audio)" k="coDriver" />
      </Card>

      <Label style={{ marginTop: 22 }} icon="account">Driver</Label>
      <Card style={{ marginTop: 10, gap: 14 }}>
        <Field label="Name on leaderboards" k="driverName" placeholder="Nathan" caps />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Icon name={auth.session ? 'cloud-check' : 'cloud-off-outline'} size={18} color={auth.session ? C.accent : C.text40} />
          <Body dim style={{ fontSize: 12, flex: 1 }}>
            {auth.session ? `Signed in as @${auth.profile?.username ?? ''}. Friends, chat and shared leaderboards are live.`
              : auth.online ? 'Offline. Sign in from the Crew tab to race friends.' : 'This build has no online server.'}
          </Body>
        </View>
      </Card>

      <Label style={{ marginTop: 22 }} icon="navigation-variant">Navigation</Label>
      <Card style={{ marginTop: 10, gap: 14 }}>
        <Toggle label="Spoken turn-by-turn" k="navVoice" />
        <Toggle label="Avoid highways (backroads)" k="avoidHighways" />
        <Toggle label="Avoid tolls (every mode)" k="avoidTolls" />
        <View style={{ gap: 6 }}>
          <Text style={lbl}>UNITS</Text>
          <Segmented value={s.imperial ? 'imp' : 'met'} onChange={(v) => setSetting('imperial', v === 'imp')}
            options={[{ v: 'imp', label: 'Imperial' }, { v: 'met', label: 'Metric' }]} />
        </View>
        <Field label="Live traffic key (TomTom, free)" k="tomtomKey" placeholder="Paste key for live ETAs" secure />
        <Field label="Business photos + reviews key (Google Places)" k="googleKey" placeholder="Paste Google Maps Platform key" secure />
        <Body dim style={{ fontSize: 12, marginTop: -6 }}>
          Optional. Free monthly allowance covers two drivers easily; Google needs a card on the account. Without it, business cards still show hours, phone and website.
        </Body>
        <Body dim style={{ fontSize: 12, marginTop: -6 }}>
          Free at developer.tomtom.com. With a key, ETAs include live traffic and refresh every 2 minutes.
        </Body>
        <View style={{ gap: 6 }}>
          <Text style={lbl}>ROUTING SERVER (VALHALLA)</Text>
          <TextInput defaultValue={s.routingServer} onEndEditing={(e) => setSetting('routingServer', e.nativeEvent.text.trim() || DEFAULT_VALHALLA)}
            autoCapitalize="none" autoCorrect={false} selectionColor={C.accent} style={[input, { fontSize: 13 }]} />
        </View>
      </Card>

      <Label style={{ marginTop: 22 }} icon="gas-station">Fuel burn</Label>
      <Card style={{ marginTop: 10, gap: 14 }}>
        <Stepper label="Spirited (× mpg)" value={s.spiritedMult} step={0.05} min={0.3} max={1} fixed={2} onChange={(v) => setSetting('spiritedMult', v)} />
        <Stepper label="Track (× mpg)" value={s.trackMult} step={0.05} min={0.2} max={1} fixed={2} onChange={(v) => setSetting('trackMult', v)} />
      </Card>

      <Card style={{ marginTop: 22, gap: 6 }}>
        <Text style={{ fontFamily: F.display, fontSize: 18, color: C.text, letterSpacing: 3 }}>{BRAND.name}</Text>
        <Body dim style={{ fontSize: 12 }}>
          {Updates.isEnabled ? `Updates on · ${Updates.channel ?? 'production'} · ${Updates.updateId?.slice(0, 8) ?? 'built-in'}` : 'Over-the-air updates not set up in this build'}
        </Body>
        <Body dim style={{ fontSize: 12 }}>
          Map data © OpenStreetMap contributors (openstreetmap.org/copyright). Tiles: OpenFreeMap © OpenMapTiles. Routing: Valhalla. Search: Photon, Nominatim. Traffic: TomTom.
          Pace notes are a guide — drive to what you see.
        </Body>
      </Card>
    </Screen>
  );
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
const input = {
  backgroundColor: C.surfaceHi, borderRadius: R.sm, borderWidth: 1, borderColor: C.border,
  color: C.text, fontFamily: F.bodyMed, fontSize: 15, paddingHorizontal: 12, paddingVertical: 10,
} as const;
