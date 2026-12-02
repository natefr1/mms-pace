import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { CarModel } from '../data/cars';
import { NoteMode } from '../lib/paceNotes';
import { DEFAULT_VALHALLA } from '../lib/routing';

export type Settings = {
  imperial: boolean;
  noteMode: NoteMode;
  leadSec: number; // "till callout" timing
  voice: boolean;
  navVoice: boolean;
  coDriver: boolean; // on-screen + haptics, no audio
  hazards: boolean;
  minSev: number; // call corners up to this severity (6 = everything)
  avoidHighways: boolean;
  routingServer: string;
  spiritedMult: number; // mpg multiplier when driving hard
  trackMult: number; // mpg multiplier on track
};

export type GarageCar = Omit<CarModel, 'id'> & { id: string; nickname: string };

export type TrackPoint = [lng: number, lat: number, tSec: number, speedMs: number];
export type Track = {
  id: string;
  name: string;
  createdAt: number;
  meters: number;
  seconds: number;
  topSpeed: number;
  pts: TrackPoint[];
};

export type DriveStyle = 'cruise' | 'spirited' | 'track';

type Persisted = {
  settings: Settings;
  garage: GarageCar[];
  activeCarId: string | null;
  fuelFrac: number;
  driveStyle: DriveStyle;
  tracks: Track[];
};

export const DEFAULT_SETTINGS: Settings = {
  imperial: true,
  noteMode: 'advanced',
  leadSec: 6,
  voice: true,
  navVoice: true,
  coDriver: false,
  hazards: true,
  minSev: 6,
  avoidHighways: false,
  routingServer: DEFAULT_VALHALLA,
  spiritedMult: 0.75,
  trackMult: 0.5,
};

const DEFAULTS: Persisted = {
  settings: DEFAULT_SETTINGS,
  garage: [],
  activeCarId: null,
  fuelFrac: 0.75,
  driveStyle: 'spirited',
  tracks: [],
};

const KEY = 'mmspace:v1';

type Store = Persisted & {
  ready: boolean;
  set: <K extends keyof Persisted>(k: K, v: Persisted[K] | ((prev: Persisted[K]) => Persisted[K])) => void;
  setSetting: <K extends keyof Settings>(k: K, v: Settings[K]) => void;
  activeCar: GarageCar | null;
};

const Ctx = createContext<Store | null>(null);

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<Persisted>(DEFAULTS);
  const [ready, setReady] = useState(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    AsyncStorage.getItem(KEY)
      .then((raw) => {
        if (raw) {
          const p = JSON.parse(raw) as Partial<Persisted>;
          setState({ ...DEFAULTS, ...p, settings: { ...DEFAULT_SETTINGS, ...(p.settings ?? {}) } });
        }
      })
      .finally(() => setReady(true));
  }, []);

  useEffect(() => {
    if (!ready) return;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      AsyncStorage.setItem(KEY, JSON.stringify(state)).catch(() => {});
    }, 400);
  }, [state, ready]);

  const value = useMemo<Store>(() => {
    const activeCar = state.garage.find((c) => c.id === state.activeCarId) ?? state.garage[0] ?? null;
    return {
      ...state,
      ready,
      activeCar,
      set: (k, v) =>
        setState((s) => ({ ...s, [k]: typeof v === 'function' ? (v as any)(s[k]) : v })),
      setSetting: (k, v) => setState((s) => ({ ...s, settings: { ...s.settings, [k]: v } })),
    };
  }, [state, ready]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore() {
  const s = useContext(Ctx);
  if (!s) throw new Error('useStore outside provider');
  return s;
}

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
