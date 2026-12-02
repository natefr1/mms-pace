import { BarlowCondensed_600SemiBold, BarlowCondensed_800ExtraBold } from '@expo-google-fonts/barlow-condensed';
import { Inter_400Regular, Inter_500Medium, Inter_700Bold } from '@expo-google-fonts/inter';
import { useFonts } from 'expo-font';
import { StatusBar } from 'expo-status-bar';
import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import DriveScreen from './src/screens/DriveScreen';
import GarageScreen from './src/screens/GarageScreen';
import SettingsScreen from './src/screens/SettingsScreen';
import TracksScreen from './src/screens/TracksScreen';
import TripPrepScreen from './src/screens/TripPrepScreen';
import { SessionProvider, useSession } from './src/state/session';
import { StoreProvider, useStore } from './src/state/store';
import { C, F, R } from './src/theme';
import { Icon, IconName } from './src/ui/kit';

type Tab = 'drive' | 'tracks' | 'prep' | 'garage' | 'settings';
const TABS: { k: Tab; label: string; icon: IconName }[] = [
  { k: 'drive', label: 'Drive', icon: 'steering' },
  { k: 'tracks', label: 'Runs', icon: 'map-marker-path' },
  { k: 'prep', label: 'Prep', icon: 'gas-station' },
  { k: 'garage', label: 'Garage', icon: 'garage' },
  { k: 'settings', label: 'Setup', icon: 'tune-variant' },
];

export default function App() {
  const [fonts] = useFonts({
    BarlowCondensed_600SemiBold, BarlowCondensed_800ExtraBold, Inter_400Regular, Inter_500Medium, Inter_700Bold,
  });
  if (!fonts) return <View style={{ flex: 1, backgroundColor: C.bg }} />;
  return (
    <SafeAreaProvider>
      <StoreProvider>
        <Gate />
      </StoreProvider>
    </SafeAreaProvider>
  );
}

function Gate() {
  const { ready } = useStore();
  if (!ready) return <View style={{ flex: 1, backgroundColor: C.bg }} />;
  return (
    <SessionProvider>
      <StatusBar style="light" />
      <Shell />
    </SessionProvider>
  );
}

function Shell() {
  const [tab, setTab] = useState<Tab>('drive');
  const ses = useSession();
  const insets = useSafeAreaInsets();
  const driving = ses.mode === 'nav' || ses.mode === 'roam' || ses.mode === 'preview';
  const goDrive = () => setTab('drive');

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      {/* the map stays mounted underneath every page */}
      <DriveScreen onOpenTab={(t) => setTab(t as Tab)} />
      {tab !== 'drive' && (
        <View style={StyleSheet.absoluteFill}>
          {tab === 'tracks' && <TracksScreen goDrive={goDrive} />}
          {tab === 'prep' && <TripPrepScreen goDrive={goDrive} goGarage={() => setTab('garage')} />}
          {tab === 'garage' && <GarageScreen />}
          {tab === 'settings' && <SettingsScreen />}
        </View>
      )}
      {!(driving && tab === 'drive') && (
        <View style={[st.navWrap, { bottom: insets.bottom + 14 }]} pointerEvents="box-none">
          <View style={st.nav}>
            {TABS.map((t) => {
              const on = t.k === tab;
              return (
                <Pressable key={t.k} onPress={() => setTab(t.k)} style={[st.item, on && st.itemOn]}>
                  <Icon name={t.icon} size={18} color={on ? '#111' : C.text80} />
                  {on && <Text style={st.itemText}>{t.label.toUpperCase()}</Text>}
                </Pressable>
              );
            })}
          </View>
        </View>
      )}
    </View>
  );
}

// floating bronze pill — same shape as the MMS site header nav
const st = StyleSheet.create({
  navWrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  nav: {
    flexDirection: 'row', gap: 4, backgroundColor: C.bronzeGlass, borderRadius: R.pill, padding: 5,
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)',
  },
  item: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 10, borderRadius: R.pill },
  itemOn: { backgroundColor: '#fff' },
  itemText: { fontFamily: F.display, fontSize: 15, letterSpacing: 1, color: '#111' },
});
