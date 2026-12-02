import React, { useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { fmtDist, rangeMeters } from '../lib/format';
import { Place, nearbyFuel, nearbyTracks } from '../lib/overpass';
import { useSession } from '../state/session';
import { DriveStyle, useStore } from '../state/store';
import { C, F, R } from '../theme';
import { Body, Btn, Card, FeatureRow, H, Icon, Label, Segmented, Stat } from '../ui/kit';
import Screen from '../ui/Screen';

const ROAD_FACTOR = 1.3; // straight-line → road distance guess for "in range?"

export default function TripPrepScreen({ goDrive, goGarage }: { goDrive: () => void; goGarage: () => void }) {
  const store = useStore();
  const ses = useSession();
  const car = store.activeCar;
  const imp = store.settings.imperial;
  const [fuel, setFuel] = useState<Place[] | null>(null);
  const [tracks, setTracks] = useState<Place[] | null>(null);
  const [loading, setLoading] = useState<'fuel' | 'tracks' | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const range = car ? rangeMeters(car, store.fuelFrac, store.driveStyle, store.settings) : 0;
  const plan = ses.plan && ses.plan.kind !== 'roam' ? ses.plan : null;
  const need = plan ? plan.total * 2 : 0; // there and back
  const ok = range >= need * 1.1; // 10% reserve

  const find = async (kind: 'fuel' | 'tracks') => {
    if (!ses.fix) { setErr('Waiting for GPS…'); return; }
    setErr(null);
    setLoading(kind);
    try {
      if (kind === 'fuel') setFuel(await nearbyFuel(ses.fix.at));
      else setTracks(await nearbyTracks(ses.fix.at));
    } catch (e: any) {
      setErr('Map data server is busy — try again in a moment.');
    } finally {
      setLoading(null);
    }
  };

  const go = (p: Place) => {
    ses.routeTo({ title: p.name, at: p.at });
    goDrive();
  };

  return (
    <Screen>
      <Label icon="gas-station">Trip prep</Label>
      <H a="Ready to" b="send it?" />
      <Body dim style={{ marginTop: 6, marginBottom: 16 }}>
        Tell it what's in the tank. It checks the run there and back, then finds gas or a track nearby.
      </Body>

      {car ? (
        <FeatureRow
          icon="car-sports"
          title={car.nickname || `${car.make} ${car.model}`}
          body={`${car.tankGal} gal tank · ${car.mpg} mpg combined`}
          right={<Icon name="chevron-right" size={22} color={C.text40} />}
          onPress={goGarage}
        />
      ) : (
        <FeatureRow icon="car-off" title="No car yet" body="Add one in the Garage first" onPress={goGarage}
          right={<Icon name="chevron-right" size={22} color={C.text40} />} />
      )}

      <Card style={{ marginTop: 10, gap: 14 }}>
        <Text style={lbl}>FUEL LEVEL</Text>
        <FuelGauge value={store.fuelFrac} onChange={(v) => store.set('fuelFrac', v)} />
        <Text style={lbl}>HOW YOU'RE DRIVING</Text>
        <Segmented<DriveStyle>
          value={store.driveStyle}
          onChange={(v) => store.set('driveStyle', v)}
          options={[{ v: 'cruise', label: 'Cruise' }, { v: 'spirited', label: 'Spirited' }, { v: 'track', label: 'Track' }]}
        />
        <View style={{ flexDirection: 'row', gap: 26 }}>
          <Stat value={car ? fmtDist(range, imp).split(' ')[0] : '—'} unit={car ? fmtDist(range, imp).split(' ')[1] : ''} label="Range" color={C.accent} />
          {plan && <Stat value={fmtDist(need, imp).split(' ')[0]} unit={fmtDist(need, imp).split(' ')[1]} label="Round trip" />}
        </View>
      </Card>

      {plan && car && (
        <Card style={{ marginTop: 10, borderColor: ok ? C.accent : C.hard, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Icon name={ok ? 'check-decagram' : 'alert-octagon'} size={32} color={ok ? C.accent : C.hard} />
          <View style={{ flex: 1 }}>
            <Text style={{ fontFamily: F.display, fontSize: 22, color: ok ? C.accent : C.hard }}>
              {ok ? 'GOOD TO GO' : 'FUEL UP FIRST'}
            </Text>
            <Body dim style={{ fontSize: 13 }}>
              {ok
                ? `${fmtDist(range - need, imp)} spare after ${plan.title} and back.`
                : `Short by about ${fmtDist(need * 1.1 - range, imp)} for ${plan.title} and back.`}
            </Body>
          </View>
        </Card>
      )}

      <View style={{ flexDirection: 'row', gap: 10, marginTop: 16 }}>
        <Btn title="Find gas" icon="gas-station" kind="bronze" style={{ flex: 1 }} onPress={() => find('fuel')} />
        <Btn title="Nearby tracks" icon="flag-checkered" style={{ flex: 1 }} onPress={() => find('tracks')} />
      </View>
      {loading && <ActivityIndicator color={C.accent} style={{ marginTop: 16 }} />}
      {err && <Body style={{ color: C.hard, marginTop: 10 }}>{err}</Body>}

      {tracks && (
        <View style={{ gap: 8, marginTop: 18 }}>
          <Label icon="flag-checkered">Tracks near you</Label>
          {tracks.length === 0 && <Body dim>No tracks mapped within 125 miles.</Body>}
          {tracks.map((p) => {
            const reachable = car ? range >= p.meters * ROAD_FACTOR * 2 : true;
            return (
              <FeatureRow
                key={p.id}
                icon="go-kart-track"
                title={p.name}
                body={`${fmtDist(p.meters, imp)} away${car ? (reachable ? ' · in range' : ' · needs a fuel stop') : ''}`}
                onPress={() => go(p)}
                right={<Icon name="navigation-variant" size={22} color={reachable ? C.accent : C.hard} />}
              />
            );
          })}
        </View>
      )}

      {fuel && (
        <View style={{ gap: 8, marginTop: 18 }}>
          <Label icon="gas-station">Gas nearby</Label>
          {fuel.length === 0 && <Body dim>No stations mapped nearby.</Body>}
          {fuel.slice(0, 12).map((p) => (
            <FeatureRow key={p.id} icon="gas-station" title={p.name} body={`${fmtDist(p.meters, imp)} away`}
              onPress={() => go(p)} right={<Icon name="navigation-variant" size={22} color={C.accent} />} />
          ))}
        </View>
      )}
    </Screen>
  );
}

/** E ▮▮▮▮▮▮▮▮ F — tap a bar to set the gauge in eighths */
function FuelGauge({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const eighths = Math.round(value * 8);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <Text style={gaugeEnd}>E</Text>
      <View style={{ flex: 1, flexDirection: 'row', gap: 4 }}>
        {Array.from({ length: 8 }, (_, i) => (
          <Pressable
            key={i}
            onPress={() => onChange((i + 1) / 8 === value ? i / 8 : (i + 1) / 8)}
            style={{
              flex: 1, height: 30, borderRadius: R.sm - 2,
              backgroundColor: i < eighths ? (eighths <= 1 ? C.hard : eighths <= 2 ? C.medium : C.accent) : C.surfaceHi,
            }}
          />
        ))}
      </View>
      <Text style={gaugeEnd}>F</Text>
    </View>
  );
}

const lbl = { fontFamily: F.displaySemi, fontSize: 12, letterSpacing: 2.2, color: C.text60 } as const;
const gaugeEnd = { fontFamily: F.display, fontSize: 18, color: C.text60, width: 14, textAlign: 'center' } as const;
