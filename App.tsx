import { BarlowCondensed_600SemiBold, BarlowCondensed_800ExtraBold } from '@expo-google-fonts/barlow-condensed';
import { Inter_400Regular, Inter_500Medium, Inter_700Bold } from '@expo-google-fonts/inter';
import { useFonts } from 'expo-font';
import { StatusBar } from 'expo-status-bar';
import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import DriveScreen from './src/screens/DriveScreen';
import CrewScreen from './src/screens/CrewScreen';
import LoginScreen from './src/screens/LoginScreen';
import MeScreen from './src/screens/MeScreen';
import PinsScreen from './src/screens/PinsScreen';
import TracksScreen from './src/screens/TracksScreen';
import { AuthProvider, useAuth } from './src/state/auth';
import { SessionProvider, useSession } from './src/state/session';
import { StoreProvider, useStore } from './src/state/store';
import { C, F, R } from './src/theme';
import Glass from './src/ui/Glass';
import { Icon, IconName } from './src/ui/kit';

type Tab = 'drive' | 'tracks' | 'pins' | 'crew' | 'me';
const TABS: { k: Tab; label: string; icon: IconName }[] = [
  { k: 'drive', label: 'Drive', icon: 'steering' },
  { k: 'tracks', label: 'Tracks', icon: 'flag-checkered' },
  { k: 'pins', label: 'Pins', icon: 'map-marker-star' },
  { k: 'crew', label: 'Crew', icon: 'account-group' },
  { k: 'me', label: 'Me', icon: 'account-circle' },
];

export default function App() {
  const [fonts] = useFonts({
    BarlowCondensed_600SemiBold, BarlowCondensed_800ExtraBold, Inter_400Regular, Inter_500Medium, Inter_700Bold,
  });
  if (!fonts) return <View style={{ flex: 1, backgroundColor: C.bg }} />;
  return (
    <SafeAreaProvider>
      <StoreProvider>
        <AuthProvider>
          <Gate />
        </AuthProvider>
      </StoreProvider>
    </SafeAreaProvider>
  );
}

function Gate() {
  const { ready } = useStore();
  const auth = useAuth();
  if (!ready || !auth.ready) return <View style={{ flex: 1, backgroundColor: C.bg }} />;
  if (auth.online && !auth.session && !auth.skipped) return <><StatusBar style="light" /><LoginScreen /></>;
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
  const busyMap = ses.mode !== 'idle' || !!ses.builder || !!ses.arrival || ses.timer?.state === 'done';
  const goDrive = () => setTab('drive');

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <DriveScreen onOpenTab={(t) => setTab(t as Tab)} />
      {tab !== 'drive' && (
        <View style={StyleSheet.absoluteFill}>
          {tab === 'tracks' && <TracksScreen goDrive={goDrive} goSetup={() => setTab('crew')} />}
          {tab === 'pins' && <PinsScreen goDrive={goDrive} />}
          {tab === 'crew' && <CrewScreen goDrive={goDrive} />}
          {tab === 'me' && <MeScreen goDrive={goDrive} />}
        </View>
      )}
      {!(busyMap && tab === 'drive') && (
        <View style={[st.navWrap, { bottom: insets.bottom + 12 }]} pointerEvents="box-none">
          <Glass style={st.nav} tint="rgba(96,70,45,0.35)" interactive>
            {TABS.map((t) => {
              const on = t.k === tab;
              return (
                <Pressable key={t.k} onPress={() => setTab(t.k)} style={[st.item, on && st.itemOn]}>
                  <Icon name={t.icon} size={19} color={on ? '#111' : C.text} />
                  {on && <Text style={st.itemText}>{t.label.toUpperCase()}</Text>}
                </Pressable>
              );
            })}
          </Glass>
        </View>
      )}
    </View>
  );
}

const st = StyleSheet.create({
  navWrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  nav: { flexDirection: 'row', gap: 4, borderRadius: R.pill, padding: 6, borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' },
  item: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 15, paddingVertical: 11, borderRadius: R.pill },
  itemOn: { backgroundColor: 'rgba(255,255,255,0.95)' },
  itemText: { fontFamily: F.display, fontSize: 15, letterSpacing: 1, color: '#111' },
});
