// Remembers where you drive: road coverage (for the heatmap + "new roads" finder) and where you stop
// (for learning your routine). Lives only on this phone.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { LngLat, dist, resample } from './geo';

const KEY = 'mmspace:memory:v1';
const CELL = 0.0003; // ≈ 33 m grid

type Visit = { at: LngLat; start: number; end: number };
type Data = { cells: Record<string, number>; visits: Visit[] };

let data: Data = { cells: {}, visits: [] };
let loaded = false;
let dirty = false;
let lastCell = '';
let anchor: { at: LngLat; since: number } | null = null;
const listeners = new Set<() => void>();

const cellKey = (p: LngLat) => `${Math.round(p[1] / CELL)}:${Math.round(p[0] / CELL)}`;
const cellCenter = (k: string): LngLat => {
  const [a, b] = k.split(':').map(Number);
  return [b * CELL, a * CELL];
};

export async function loadMemory() {
  if (loaded) return;
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (raw) data = { cells: {}, visits: [], ...JSON.parse(raw) };
  } catch {}
  loaded = true;
  setInterval(() => {
    if (!dirty) return;
    dirty = false;
    AsyncStorage.setItem(KEY, JSON.stringify(data)).catch(() => {});
  }, 30000);
}

export const onMemoryChange = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
const notify = () => listeners.forEach((f) => f());

/** Feed every GPS fix. */
export function remember(at: LngLat, speed: number, accuracy: number) {
  if (!loaded || accuracy > 40) return;
  const now = Date.now();

  // road coverage: count each cell once per pass
  if (speed > 3) {
    const k = cellKey(at);
    if (k !== lastCell) {
      data.cells[k] = (data.cells[k] ?? 0) + 1;
      lastCell = k;
      dirty = true;
      if (Object.keys(data.cells).length % 50 === 0) notify();
    }
  }

  // stops: parked within 80 m for 3+ minutes = a visit
  if (!anchor || dist(anchor.at, at) > 80) {
    if (anchor && now - anchor.since > 180000) {
      data.visits.push({ at: anchor.at, start: anchor.since, end: now });
      if (data.visits.length > 3000) data.visits = data.visits.slice(-3000);
      dirty = true;
      notify();
    }
    anchor = { at, since: now };
  }
}

/** Fraction (0–1) of a line you've already driven. */
export function drivenFraction(line: LngLat[]) {
  const { pts } = resample(line, 30);
  if (!pts.length) return 0;
  let hit = 0;
  for (const p of pts) if (data.cells[cellKey(p)]) hit++;
  return hit / pts.length;
}

export function heatmapGeo(): GeoJSON.FeatureCollection {
  const entries = Object.entries(data.cells);
  entries.sort((a, b) => b[1] - a[1]);
  return {
    type: 'FeatureCollection',
    features: entries.slice(0, 25000).map(([k, n]) => ({
      type: 'Feature', properties: { n }, geometry: { type: 'Point', coordinates: cellCenter(k) },
    })),
  };
}

export const coverageStats = () => {
  const cells = Object.keys(data.cells).length;
  return { cells, km: (cells * CELL * 111320) / 1000 };
};

export type Place = { at: LngLat; visits: Visit[] };

/** Group visits into places you keep going back to. */
export function places(): Place[] {
  const out: Place[] = [];
  for (const v of data.visits) {
    const p = out.find((x) => dist(x.at, v.at) < 150);
    if (p) p.visits.push(v);
    else out.push({ at: v.at, visits: [v] });
  }
  return out.filter((p) => p.visits.length >= 2).sort((a, b) => b.visits.length - a.visits.length);
}

export type Guess = { at: LngLat; score: number; usual: string };

/**
 * Routine guess: which place do you usually arrive at around this time on this kind of day?
 * Uses the last 8 weeks; weekdays and weekends are learned separately.
 */
export function predictDestination(here: LngLat | null, now = new Date()): Guess | null {
  const since = now.getTime() - 56 * 86400000;
  const weekend = (d: Date) => d.getDay() === 0 || d.getDay() === 6;
  const nowMin = now.getHours() * 60 + now.getMinutes();
  let best: Guess | null = null;
  for (const p of places()) {
    if (here && dist(here, p.at) < 500) continue; // already there
    let score = 0;
    const arrivals: number[] = [];
    for (const v of p.visits) {
      if (v.start < since) continue;
      const d = new Date(v.start);
      if (weekend(d) !== weekend(now)) continue;
      const m = d.getHours() * 60 + d.getMinutes();
      const gap = m - nowMin; // arrivals 0–75 min from now count most
      if (gap >= -15 && gap <= 75) { score += gap < 0 ? 0.5 : 1; arrivals.push(m); }
    }
    if (score >= 2 && (!best || score > best.score)) {
      const avg = Math.round(arrivals.reduce((a, b) => a + b, 0) / arrivals.length);
      const h = Math.floor(avg / 60), mm = avg % 60;
      const usual = `${((h + 11) % 12) + 1}:${mm < 10 ? '0' : ''}${mm} ${h < 12 ? 'AM' : 'PM'}`;
      best = { at: p.at, score, usual };
    }
  }
  return best;
}

export function forgetMemory() {
  data = { cells: {}, visits: [] };
  dirty = true;
  notify();
}
