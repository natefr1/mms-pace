import React, { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { CARS, CarModel, MAKES } from '../data/cars';
import { GarageCar, uid, useStore } from '../state/store';
import { C, F, R } from '../theme';
import { Body, Btn, Card, FeatureRow, H, Icon, Label } from '../ui/kit';
import Screen from '../ui/Screen';

export default function GarageScreen() {
  const store = useStore();
  const [adding, setAdding] = useState(store.garage.length === 0);
  const [make, setMake] = useState<string | null>(null);
  const active = store.activeCar;

  const add = (m: CarModel) => {
    const car: GarageCar = { ...m, id: uid(), nickname: '' };
    store.set('garage', (g) => [...g, car]);
    store.set('activeCarId', car.id);
    setAdding(false);
    setMake(null);
  };

  const update = (patch: Partial<GarageCar>) =>
    active && store.set('garage', (g) => g.map((c) => (c.id === active.id ? { ...c, ...patch } : c)));

  const remove = (id: string) => {
    store.set('garage', (g) => g.filter((c) => c.id !== id));
    if (store.activeCarId === id) store.set('activeCarId', null);
  };

  return (
    <Screen>
      <Label icon="garage">Garage</Label>
      <H a="Pick your" b="ride" />
      <Body dim style={{ marginTop: 6, marginBottom: 16 }}>
        Your car sets the tank size and fuel burn for trip prep. Numbers are close to EPA figures — tweak them to match yours.
      </Body>

      <View style={{ gap: 8 }}>
        {store.garage.map((c) => {
          const on = active?.id === c.id;
          return (
            <Pressable key={c.id} onPress={() => store.set('activeCarId', c.id)}>
              <Card style={[{ flexDirection: 'row', alignItems: 'center', gap: 12 }, on && { borderColor: C.accent }]}>
                <View style={{ width: 40, height: 40, borderRadius: R.sm, backgroundColor: on ? C.accent : C.bronze, alignItems: 'center', justifyContent: 'center' }}>
                  <Icon name="car-sports" size={22} color={on ? C.onAccent : C.accent} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontFamily: F.display, fontSize: 19, color: C.text }}>
                    {(c.nickname || `${c.make} ${c.model}`).toUpperCase()}
                  </Text>
                  <Text style={{ fontFamily: F.displaySemi, fontSize: 12, letterSpacing: 1.5, color: C.text60 }}>
                    {c.make.toUpperCase()} · {c.years} · {c.drive}
                  </Text>
                </View>
                {on && <Text style={{ fontFamily: F.displaySemi, fontSize: 11, letterSpacing: 2, color: C.accent }}>ACTIVE</Text>}
              </Card>
            </Pressable>
          );
        })}
      </View>

      {active && !adding && (
        <Card style={{ marginTop: 12, gap: 10 }}>
          <Text style={lbl}>TUNE {(active.nickname || active.model).toUpperCase()}</Text>
          <Field label="Nickname" value={active.nickname} placeholder={`${active.make} ${active.model}`} onChange={(v) => update({ nickname: v })} />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Field label="Tank (gal)" numeric value={String(active.tankGal)} onChange={(v) => update({ tankGal: parseFloat(v) || 0 })} />
            <Field label="MPG combined" numeric value={String(active.mpg)} onChange={(v) => update({ mpg: parseFloat(v) || 0 })} />
          </View>
          <Btn small kind="ghost" icon="delete" title="Remove car" onPress={() => remove(active.id)} />
        </Card>
      )}

      {!adding ? (
        <Btn title="Add car" icon="plus" style={{ marginTop: 14 }} onPress={() => setAdding(true)} />
      ) : (
        <View style={{ marginTop: 18 }}>
          <Label icon="car-cog">{make ? make : 'Choose a make'}</Label>
          {!make ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
              {MAKES.map((mk) => (
                <Pressable key={mk} onPress={() => setMake(mk)} style={chip}>
                  <Text style={chipText}>{mk.toUpperCase()}</Text>
                </Pressable>
              ))}
            </View>
          ) : (
            <View style={{ gap: 8, marginTop: 10 }}>
              {CARS.filter((c) => c.make === make).map((m) => (
                <FeatureRow key={m.id} icon="car-side" title={m.model} body={`${m.years} · ${m.drive} · ${m.tankGal} gal · ${m.mpg} mpg`}
                  onPress={() => add(m)} right={<Icon name="plus" size={22} color={C.accent} />} />
              ))}
              <Btn small kind="ghost" title="Back to makes" icon="arrow-left" onPress={() => setMake(null)} />
            </View>
          )}
          {store.garage.length > 0 && (
            <Btn small kind="ghost" title="Cancel" style={{ marginTop: 10 }} onPress={() => { setAdding(false); setMake(null); }} />
          )}
        </View>
      )}
    </Screen>
  );
}

function Field({ label, value, onChange, placeholder, numeric }: {
  label: string; value: string; onChange: (v: string) => void; placeholder?: string; numeric?: boolean;
}) {
  return (
    <View style={{ flex: 1, gap: 4 }}>
      <Text style={lbl}>{label.toUpperCase()}</Text>
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={C.text40}
        keyboardType={numeric ? 'decimal-pad' : 'default'}
        selectionColor={C.accent}
        style={{ backgroundColor: C.surfaceHi, borderRadius: R.sm, borderWidth: 1, borderColor: C.border, color: C.text, fontFamily: F.bodyMed, fontSize: 15, paddingHorizontal: 12, paddingVertical: 10 }}
      />
    </View>
  );
}

const lbl = { fontFamily: F.displaySemi, fontSize: 12, letterSpacing: 2.2, color: C.text60 } as const;
const chip = { backgroundColor: C.surface, borderWidth: 1, borderColor: C.border, borderRadius: R.sm, paddingHorizontal: 14, paddingVertical: 10 } as const;
const chipText = { fontFamily: F.display, fontSize: 16, letterSpacing: 1, color: C.text } as const;
