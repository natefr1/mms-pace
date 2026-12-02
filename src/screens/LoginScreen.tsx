import React, { useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../state/auth';
import { useStore } from '../state/store';
import { BRAND, C, F, R } from '../theme';
import { Body, Btn, H, Label, Segmented, Wordmark } from '../ui/kit';

export default function LoginScreen() {
  const insets = useSafeAreaInsets();
  const auth = useAuth();
  const store = useStore();
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [user, setUser] = useState('');
  const [pass, setPass] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const go = async () => {
    setBusy(true);
    setErr(null);
    const e = mode === 'in' ? await auth.signIn(user, pass) : await auth.signUp(user, pass);
    setBusy(false);
    if (e) setErr(e);
    else if (!store.settings.driverName) store.setSetting('driverName', user.trim());
  };

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: C.bg }}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[st.wrap, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 32 }]}
      >
        <Wordmark size={22} />
        <View style={{ marginTop: 48, gap: 14 }}>
          <Label icon="account">{mode === 'in' ? 'Welcome back' : 'New driver'}</Label>
          <H a={mode === 'in' ? 'Sign' : 'Join the'} b={mode === 'in' ? 'in' : 'grid'} size={44} />
          <Body dim>{BRAND.tagline} Your account holds your friends, chats and shared leaderboards.</Body>
          <Segmented value={mode} onChange={(m) => { setMode(m); setErr(null); }} options={[{ v: 'in', label: 'Sign in' }, { v: 'up', label: 'Create account' }]} />
          <TextInput value={user} onChangeText={setUser} placeholder="Username" placeholderTextColor={C.text40}
            autoCapitalize="none" autoCorrect={false} selectionColor={C.accent} style={st.input} textContentType="username" />
          <TextInput value={pass} onChangeText={setPass} placeholder="Password (6+ characters)" placeholderTextColor={C.text40}
            secureTextEntry selectionColor={C.accent} style={st.input} textContentType={mode === 'up' ? 'newPassword' : 'password'}
            onSubmitEditing={go} />
          {err && <Text style={st.err}>{err}</Text>}
          {busy ? <ActivityIndicator color={C.accent} style={{ marginVertical: 14 }} /> :
            <Btn title={mode === 'in' ? 'Sign in' : 'Create account'} icon="arrow-right" onPress={go} />}
          <Pressable onPress={auth.skip} hitSlop={10} style={{ alignSelf: 'center', marginTop: 18 }}>
            <Text style={st.skip}>USE OFFLINE FOR NOW</Text>
          </Pressable>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const st = StyleSheet.create({
  wrap: { flexGrow: 1, paddingHorizontal: 20 },
  input: {
    backgroundColor: C.surface, borderRadius: R.md, borderWidth: 1, borderColor: C.borderHi, color: C.text,
    fontFamily: F.bodyMed, fontSize: 16, paddingHorizontal: 14, paddingVertical: 14,
  },
  err: { fontFamily: F.bodyMed, fontSize: 14, color: C.hard },
  skip: { fontFamily: F.displaySemi, fontSize: 13, letterSpacing: 2, color: C.text60 },
});
