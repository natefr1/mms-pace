import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { CarModel } from '../data/cars';
import { LngLat } from '../lib/geo';
import type { RouteMode } from '../lib/modes';
import { NoteMode } from '../lib/paceNotes';
import type { Splits } from '../lib/timing';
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
  sensitivity: 'low' | 'normal' | 'high'; // how gentle a bend still gets called
  avoidHighways: boolean;
  avoidTolls: boolean;
  googleKey: string; // optional: business photos, ratings + reviews (Google Places)
  routingServer: string;
  spiritedMult: number; // mpg multiplier when driving hard
  trackMult: number; // mpg multiplier on track
  driverName: string; // shows on leaderboards
  crewCode: string; // you + your friend share this to see each other's tracks/runs
  tomtomKey: string; // optional: live-traffic ETAs (free TomTom key)
  cloudUrl: string; // optional override of the baked-in Supabase URL
  cloudKey: string; // optional override of the baked-in Supabase anon key
};

export type GarageCar = Omit<CarModel, 'id'> & { id: string; nickname: string };

export type TrackPoint = [lng: number, lat: number, tSec: number, speedMs: number];

export type Run = {
  id: string;
  trackId: string;
  driver: string;
  createdAt: number;
  seconds: number;
  meters: number;
  topSpeed: number; // m/s
  avgSpeed: number; // m/s
  car?: string;
  splits?: Splits;
  lap?: number; // lap number when the track is lapped
};

export type Track = {
  id: string;
  name: string;
  createdAt: number;
  meters: number;
  seconds: number;
  topSpeed: number;
  pts: TrackPoint[];
  drawn?: boolean; // made on the map, not driven
  owner?: string;
  ownerId?: string;
  shared?: boolean; // shared with friends
  lap?: boolean; // lapable: keeps timing laps (closed loops) or runs back to the start (out-and-back)
};

export type PinKind = 'home' | 'school' | 'work' | 'custom';
export type Pin = {
  id: string;
  kind: PinKind;
  name: string;
  icon: string;
  at: LngLat | null; // null = slot not set yet
  address?: string;
};

export type Stop = { title: string; at: LngLat };
export type TripRecord = {
  id: string;
  title: string;
  stops: Stop[]; // includes destination as last
  origin: LngLat;
  at: number;
  meters: number;
  seconds: number;
  top?: number;
  splits?: Splits;
  mode?: string;
};

export type GasEntry = {
  id: string;
  at: number;
  gallons: number;
  pricePerGal: number;
  total: number;
  station?: string;
  full: boolean;
  odo: number; // lifetime metres driven (app odometer) when filled
  carId?: string;
  receipt?: string; // photo uri
};

export type Clip = {
  id: string;
  at: number;
  uri: string; // local video file
  seconds: number;
  title: string;
  line: [number, number][]; // where you were driving
  meters: number;
};

export type DriveStyle = 'cruise' | 'spirited' | 'track';

type Persisted = {
  settings: Settings;
  garage: GarageCar[];
  activeCarId: string | null;
  fuelFrac: number;
  driveStyle: DriveStyle;
  tracks: Track[];
  runs: Run[];
  pins: Pin[];
  trips: TripRecord[];
  day: { date: string; meters: number; seconds: number };
  life: { meters: number; seconds: number; top: number; trips: number; longest: number };
  gas: GasEntry[];
  clips: Clip[];
  routeMode: RouteMode;
  showHeat: boolean;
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
  sensitivity: 'normal',
  avoidHighways: false,
  avoidTolls: false,
  googleKey: '',
  routingServer: DEFAULT_VALHALLA,
  spiritedMult: 0.75,
  trackMult: 0.5,
  driverName: '',
  crewCode: '',
  tomtomKey: '',
  cloudUrl: '',
  cloudKey: '',
};

const DEFAULT_PINS: Pin[] = [
  { id: 'home', kind: 'home', name: 'Home', icon: 'home', at: null },
  { id: 'school', kind: 'school', name: 'School', icon: 'school', at: null },
  { id: 'work', kind: 'work', name: 'Work', icon: 'briefcase', at: null },
];

export const today = () => new Date().toISOString().slice(0, 10);

const DEFAULTS: Persisted = {
  settings: DEFAULT_SETTINGS,
  garage: [],
  activeCarId: null,
  fuelFrac: 0.75,
  driveStyle: 'spirited',
  tracks: [],
  runs: [],
  pins: DEFAULT_PINS,
  trips: [],
  day: { date: today(), meters: 0, seconds: 0 },
  life: { meters: 0, seconds: 0, top: 0, trips: 0, longest: 0 },
  gas: [],
  clips: [],
  routeMode: 'fastest',
  showHeat: false,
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
          const pins = p.pins?.length ? p.pins : DEFAULT_PINS;
          setState({ ...DEFAULTS, ...p, pins, settings: { ...DEFAULT_SETTINGS, ...(p.settings ?? {}) } });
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
