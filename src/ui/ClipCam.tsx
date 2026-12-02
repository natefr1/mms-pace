import { CameraView, useCameraPermissions, useMicrophonePermissions } from 'expo-camera';
import * as MediaLibrary from 'expo-media-library/legacy';
import React, { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { cumulative } from '../lib/geo';
import { useSession } from '../state/session';
import { uid, useStore } from '../state/store';
import { C, F, R } from '../theme';
import { Icon } from './kit';

/**
 * Picture-in-picture dash cam. Tap to start, tap again to stop: the clip goes to your Camera Roll
 * and into Clips with the stretch of road you drove while it was recording.
 */
export default function ClipCam({ onClose }: { onClose: () => void }) {
  const cam = useRef<CameraView>(null);
  const ses = useSession();
  const store = useStore();
  const [camPerm, askCam] = useCameraPermissions();
  const [micPerm, askMic] = useMicrophonePermissions();
  const [rec, setRec] = useState(false);
  const [secs, setSecs] = useState(0);
  const [msg, setMsg] = useState<string | null>(null);
  const startCrumb = useRef(0);
  const started = useRef(0);

  useEffect(() => {
    (async () => {
      if (!camPerm?.granted) await askCam();
      if (!micPerm?.granted) await askMic();
    })();
  }, []);

  useEffect(() => {
    if (!rec) return;
    const t = setInterval(() => setSecs(Math.round((Date.now() - started.current) / 1000)), 500);
    return () => clearInterval(t);
  }, [rec]);

  const begin = async () => {
    if (!cam.current || rec) return;
    setRec(true);
    started.current = Date.now();
    startCrumb.current = ses.crumbs().length;
    try {
      const v = await cam.current.recordAsync({ maxDuration: 600 });
      if (!v?.uri) return;
      const line = ses.crumbs().slice(Math.max(0, startCrumb.current - 1));
      const perm = await MediaLibrary.requestPermissionsAsync(true);
      if (perm.granted) await MediaLibrary.saveToLibraryAsync(v.uri);
      store.set('clips', (cs) => [{
        id: uid(), at: started.current, uri: v.uri, seconds: (Date.now() - started.current) / 1000,
        title: ses.plan?.title && ses.plan.kind !== 'roam' ? ses.plan.title : 'Free roam',
        line: line as [number, number][], meters: line.length > 1 ? cumulative(line).pop() ?? 0 : 0,
      }, ...cs]);
      setMsg(perm.granted ? 'Saved to Photos + Clips' : 'Saved to Clips');
      setTimeout(() => setMsg(null), 2500);
    } catch (e: any) {
      setMsg(e?.message ?? 'Recording failed');
    } finally {
      setRec(false);
      setSecs(0);
    }
  };

  const stop = () => cam.current?.stopRecording();

  if (!camPerm?.granted) return null;
  return (
    <View style={st.wrap}>
      <CameraView ref={cam} style={st.cam} mode="video" facing="back" videoQuality="1080p" />
      <Pressable style={st.overlay} onPress={rec ? stop : begin}>
        <View style={[st.dot, rec && { backgroundColor: C.hard }]}>
          {rec ? <View style={st.square} /> : <Icon name="record" size={20} color={C.hard} />}
        </View>
        <Text style={st.t}>{rec ? `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}` : 'TAP TO CLIP'}</Text>
      </Pressable>
      {!rec && (
        <Pressable style={st.close} onPress={onClose} hitSlop={8}><Icon name="close" size={14} color="#fff" /></Pressable>
      )}
      {msg && <Text style={st.msg}>{msg}</Text>}
    </View>
  );
}

const st = StyleSheet.create({
  wrap: { width: 118, height: 170, borderRadius: R.md, overflow: 'hidden', borderWidth: 2, borderColor: C.accent, backgroundColor: '#000' },
  cam: { flex: 1 },
  overlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'flex-end', paddingBottom: 8, gap: 4 },
  dot: { width: 36, height: 36, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.9)', alignItems: 'center', justifyContent: 'center' },
  square: { width: 12, height: 12, borderRadius: 2, backgroundColor: '#fff' },
  t: { fontFamily: F.displaySemi, fontSize: 11, letterSpacing: 1.4, color: '#fff' },
  close: { position: 'absolute', top: 6, right: 6, width: 20, height: 20, borderRadius: 10, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center' },
  msg: { position: 'absolute', top: 6, left: 6, right: 28, fontFamily: F.displaySemi, fontSize: 10, color: C.accent },
});
