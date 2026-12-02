import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fmtDist, fmtDur } from '../lib/format';
import { cumulative } from '../lib/geo';
import { Friend, Msg, addFriend, answerFriend, listFriends, send, subscribeMessages, thread, trackPayload } from '../lib/social';
import { useAuth } from '../state/auth';
import { useSession } from '../state/session';
import { Track, uid, useStore } from '../state/store';
import { C, F, R } from '../theme';
import { Body, Btn, Card, H, Icon, Label } from '../ui/kit';
import Screen from '../ui/Screen';

export default function CrewScreen({ goDrive }: { goDrive: () => void }) {
  const auth = useAuth();
  const me = auth.session?.user.id;
  const [friends, setFriends] = useState<Friend[] | null>(null);
  const [name, setName] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [chat, setChat] = useState<Friend | null>(null);

  const load = useCallback(async () => {
    if (!me) return;
    try { setFriends(await listFriends(me)); } catch (e: any) { setErr(e.message); }
  }, [me]);
  useEffect(() => { load(); }, [load]);

  if (!auth.online || !me) {
    return (
      <Screen>
        <Label icon="account-group">Crew</Label>
        <H a="Ride with" b="friends" />
        <Body dim style={{ marginTop: 8 }}>Sign in to add friends, chat, and race on shared leaderboards.</Body>
        <Btn title="Sign in" icon="account" style={{ marginTop: 16 }} onPress={auth.signOut} />
      </Screen>
    );
  }
  if (chat) return <Chat friend={chat} me={me} onBack={() => setChat(null)} goDrive={goDrive} />;

  const add = async () => {
    setErr(null);
    try { await addFriend(name); setName(''); load(); } catch (e: any) { setErr(e.message); }
  };
  const accepted = friends?.filter((f) => f.status === 'accepted') ?? [];
  const incoming = friends?.filter((f) => f.status === 'incoming') ?? [];
  const outgoing = friends?.filter((f) => f.status === 'outgoing') ?? [];

  return (
    <Screen>
      <Label icon="account-group">Crew</Label>
      <H a="Your" b="crew" />
      <Body dim style={{ marginTop: 6, marginBottom: 14 }}>Signed in as {auth.profile?.username ?? '…'}. Friends see the tracks you share and race your times.</Body>

      <View style={{ flexDirection: 'row', gap: 8 }}>
        <TextInput value={name} onChangeText={setName} placeholder="Add by username" placeholderTextColor={C.text40}
          autoCapitalize="none" autoCorrect={false} selectionColor={C.accent} style={[st.input, { flex: 1 }]} onSubmitEditing={add} />
        <Btn title="Add" icon="account-plus" onPress={add} />
      </View>
      {err && <Text style={st.err}>{err}</Text>}

      {friends == null && <ActivityIndicator color={C.accent} style={{ marginTop: 20 }} />}

      {incoming.length > 0 && <Label style={{ marginTop: 18 }} icon="account-clock">Requests</Label>}
      {incoming.map((f) => (
        <Card key={f.friendshipId} style={st.row}>
          <Text style={st.name}>{f.username?.toUpperCase()}</Text>
          <Btn small title="Accept" onPress={() => answerFriend(f.friendshipId, true).then(load)} />
          <Btn small kind="ghost" icon="close" title="" onPress={() => answerFriend(f.friendshipId, false).then(load)} />
        </Card>
      ))}

      <Label style={{ marginTop: 18 }} icon="steering">Friends</Label>
      <View style={{ gap: 8, marginTop: 10 }}>
        {friends && accepted.length === 0 && <Body dim>No friends yet. Add your friend by their username.</Body>}
        {accepted.map((f) => (
          <Card key={f.friendshipId} style={st.row} onPress={() => setChat(f)}>
            <View style={st.avatar}><Text style={st.avatarT}>{f.username?.[0]?.toUpperCase()}</Text></View>
            <Text style={[st.name, { flex: 1 }]}>{f.username?.toUpperCase()}</Text>
            <Icon name="chat" size={20} color={C.accent} />
          </Card>
        ))}
        {outgoing.map((f) => (
          <Card key={f.friendshipId} style={st.row}>
            <Text style={[st.name, { flex: 1, color: C.text60 }]}>{f.username?.toUpperCase()}</Text>
            <Text style={st.meta}>PENDING</Text>
          </Card>
        ))}
      </View>
    </Screen>
  );
}

function Chat({ friend, me, onBack, goDrive }: { friend: Friend; me: string; onBack: () => void; goDrive: () => void }) {
  const insets = useSafeAreaInsets();
  const store = useStore();
  const ses = useSession();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState('');
  const [attach, setAttach] = useState(false);
  const list = useRef<FlatList<Msg>>(null);

  const load = useCallback(() => thread(me, friend.id).then(setMsgs).catch(() => {}), [me, friend.id]);
  useEffect(() => {
    load();
    return subscribeMessages(me, (m) => { if (m.sender === friend.id) setMsgs((x) => [...x, m]); });
  }, [load]);

  const post = async (body: string, kind: Msg['kind'] = 'text', payload: any = null) => {
    const optimistic: Msg = { id: -Date.now(), sender: me, recipient: friend.id, body, kind, payload, created_at: new Date().toISOString() };
    setMsgs((x) => [...x, optimistic]);
    try { await send(friend.id, body, kind, payload); } catch (e: any) { Alert.alert('Not sent', e.message); }
  };

  const shareTrack = (t: Track) => { setAttach(false); post(`Track: ${t.name}`, 'track', trackPayload(t)); };
  const shareTrip = () => {
    const t = store.trips[0];
    setAttach(false);
    if (t) post(`Trip: ${t.title}`, 'trip', { title: t.title, stops: t.stops, meters: t.meters, seconds: t.seconds });
  };
  const shareClip = () => {
    const c = store.clips[0];
    setAttach(false);
    if (c) post(`Clip from ${c.title}`, 'clip', { title: c.title, seconds: c.seconds, meters: c.meters, pts: c.line });
  };

  const saveTrack = (p: any) => {
    const pts = (p.pts as [number, number][]);
    if (store.tracks.some((t) => t.id === p.id)) { Alert.alert('Already saved'); return; }
    store.set('tracks', (ts) => [{
      id: p.id ?? uid(), name: p.name ?? p.title ?? 'Shared track', createdAt: Date.now(),
      meters: p.meters ?? (cumulative(pts).pop() ?? 0), seconds: 0, topSpeed: 0, pts: pts.map(([x, y]) => [x, y, 0, 0]),
      drawn: true, owner: friend.username, lap: !!p.lap,
    }, ...ts]);
    Alert.alert('Saved to Tracks');
  };

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: C.bg }}>
      <View style={[st.chatHead, { paddingTop: insets.top + 8 }]}>
        <Pressable onPress={onBack} hitSlop={10}><Icon name="chevron-left" size={30} color={C.text} /></Pressable>
        <View style={st.avatar}><Text style={st.avatarT}>{friend.username?.[0]?.toUpperCase()}</Text></View>
        <Text style={[st.name, { flex: 1 }]}>{friend.username?.toUpperCase()}</Text>
      </View>
      <FlatList
        ref={list}
        data={msgs}
        keyExtractor={(m) => String(m.id)}
        onContentSizeChange={() => list.current?.scrollToEnd({ animated: false })}
        contentContainerStyle={{ padding: 14, gap: 8 }}
        renderItem={({ item: m }) => {
          const mine = m.sender === me;
          return (
            <View style={[st.bubble, mine ? st.mine : st.theirs]}>
              {m.kind === 'text' ? (
                <Text style={[st.msg, mine && { color: C.onAccent }]}>{m.body}</Text>
              ) : (
                <View style={{ gap: 6 }}>
                  <Text style={[st.kind, mine && { color: C.onAccent }]}>
                    {m.kind === 'track' ? 'TRACK' : m.kind === 'trip' ? 'TRIP' : 'CLIP'} · {(m.payload?.name ?? m.payload?.title ?? '').toUpperCase()}
                  </Text>
                  <Text style={[st.msg, mine && { color: C.onAccent }]}>
                    {m.payload?.meters ? fmtDist(m.payload.meters, store.settings.imperial) : ''}
                    {m.payload?.seconds ? ` · ${fmtDur(m.payload.seconds)}` : ''}
                    {m.kind === 'clip' ? ' · video sent separately' : ''}
                  </Text>
                  {!mine && (
                    <View style={{ flexDirection: 'row', gap: 6 }}>
                      {(m.kind === 'track' || m.kind === 'clip') && <Btn small kind="bronze" icon="bookmark-plus" title="Save track" onPress={() => saveTrack(m.payload)} />}
                      {m.kind === 'trip' && <Btn small icon="steering" title="Drive it" onPress={() => { ses.routeTrip(m.payload.stops); goDrive(); }} />}
                    </View>
                  )}
                </View>
              )}
            </View>
          );
        }}
      />
      {attach && (
        <View style={st.attach}>
          <Text style={st.meta}>SEND A TRACK, TRIP OR CLIP</Text>
          {store.tracks.slice(0, 6).map((t) => (
            <Pressable key={t.id} onPress={() => shareTrack(t)} style={st.attachRow}>
              <Icon name="flag-checkered" size={16} color={C.accent} /><Text style={st.attachT}>{t.name.toUpperCase()}</Text>
            </Pressable>
          ))}
          {store.trips[0] && <Pressable onPress={shareTrip} style={st.attachRow}><Icon name="history" size={16} color={C.accent} /><Text style={st.attachT}>LAST TRIP · {store.trips[0].title.toUpperCase()}</Text></Pressable>}
          {store.clips[0] && <Pressable onPress={shareClip} style={st.attachRow}><Icon name="video" size={16} color={C.accent} /><Text style={st.attachT}>LAST CLIP · {store.clips[0].title.toUpperCase()}</Text></Pressable>}
        </View>
      )}
      <View style={[st.compose, { paddingBottom: insets.bottom + 8 }]}>
        <Pressable onPress={() => setAttach(!attach)} style={st.plus}><Icon name={attach ? 'close' : 'plus'} size={22} color={C.accent} /></Pressable>
        <TextInput value={text} onChangeText={setText} placeholder="Message" placeholderTextColor={C.text40}
          selectionColor={C.accent} style={[st.input, { flex: 1 }]} onSubmitEditing={() => { if (text.trim()) { post(text.trim()); setText(''); } }} />
        <Pressable onPress={() => { if (text.trim()) { post(text.trim()); setText(''); } }} style={[st.plus, { backgroundColor: C.accent }]}>
          <Icon name="send" size={20} color={C.onAccent} />
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const st = StyleSheet.create({
  input: { backgroundColor: C.surface, borderRadius: R.md, borderWidth: 1, borderColor: C.borderHi, color: C.text, fontFamily: F.bodyMed, fontSize: 15, paddingHorizontal: 12, paddingVertical: 11 },
  err: { fontFamily: F.bodyMed, fontSize: 13, color: C.hard, marginTop: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 8 },
  name: { fontFamily: F.display, fontSize: 19, color: C.text },
  meta: { fontFamily: F.displaySemi, fontSize: 12, letterSpacing: 1.6, color: C.text60 },
  avatar: { width: 34, height: 34, borderRadius: 17, backgroundColor: C.bronze, alignItems: 'center', justifyContent: 'center' },
  avatarT: { fontFamily: F.display, fontSize: 18, color: C.accent },
  chatHead: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 10, paddingBottom: 10, borderBottomWidth: 1, borderColor: C.border },
  bubble: { maxWidth: '80%', borderRadius: R.lg, paddingHorizontal: 12, paddingVertical: 9 },
  mine: { alignSelf: 'flex-end', backgroundColor: C.accent },
  theirs: { alignSelf: 'flex-start', backgroundColor: C.surfaceHi },
  msg: { fontFamily: F.body, fontSize: 15, color: C.text },
  kind: { fontFamily: F.display, fontSize: 14, letterSpacing: 1, color: C.accent },
  compose: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, paddingTop: 8, borderTopWidth: 1, borderColor: C.border },
  plus: { width: 42, height: 42, borderRadius: 21, backgroundColor: C.surface, alignItems: 'center', justifyContent: 'center' },
  attach: { borderTopWidth: 1, borderColor: C.border, padding: 12, gap: 6, backgroundColor: C.surface },
  attachRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6 },
  attachT: { fontFamily: F.displaySemi, fontSize: 14, letterSpacing: 1, color: C.text },
});
