import { M_PER_FT, M_PER_MI } from './geo';
import type { DriveStyle, GarageCar, Settings, Track } from '../state/store';

export const fmtDist = (m: number, imperial: boolean) => {
  if (imperial) {
    const mi = m / M_PER_MI;
    if (mi < 0.1) return `${Math.round(m / M_PER_FT / 50) * 50} FT`;
    return `${mi < 10 ? mi.toFixed(1) : Math.round(mi)} MI`;
  }
  if (m < 1000) return `${Math.round(m / 10) * 10} M`;
  return `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} KM`;
};

/** short countdown used on the callout banner (rally style: "150M" / "500FT") */
export const fmtCountdown = (m: number, imperial: boolean) =>
  imperial ? `${Math.max(0, Math.round(m / M_PER_FT / 50) * 50)}FT` : `${Math.max(0, Math.round(m / 10) * 10)}M`;

/** spoken distance for nav ("in half a mile" style is Valhalla's job; this is for our own calls) */
export const speakDist = (m: number, imperial: boolean) => {
  if (imperial) {
    const mi = m / M_PER_MI;
    if (mi < 0.2) return `${Math.round(m / M_PER_FT / 100) * 100} feet`;
    return `${mi.toFixed(1)} miles`;
  }
  return m < 1000 ? `${Math.round(m / 50) * 50} meters` : `${(m / 1000).toFixed(1)} kilometers`;
};

export const fmtDur = (s: number) => {
  const h = Math.floor(s / 3600);
  const m = Math.round((s % 3600) / 60);
  return h ? `${h}H ${m}M` : `${m} MIN`;
};

export const fmtSpeed = (ms: number, imperial: boolean) =>
  Math.max(0, Math.round(imperial ? ms * 2.23694 : ms * 3.6));

export const speedUnit = (imperial: boolean) => (imperial ? 'MPH' : 'KM/H');

export function styleMult(style: DriveStyle, s: Settings) {
  return style === 'cruise' ? 1 : style === 'spirited' ? s.spiritedMult : s.trackMult;
}

/** remaining range in metres */
export function rangeMeters(car: GarageCar, fuelFrac: number, style: DriveStyle, s: Settings) {
  return car.tankGal * fuelFrac * car.mpg * styleMult(style, s) * M_PER_MI;
}

export function toGPX(t: Track): string {
  const pts = t.pts
    .map(
      ([lng, lat, ts]) =>
        `<trkpt lat="${lat.toFixed(7)}" lon="${lng.toFixed(7)}"><time>${new Date(
          t.createdAt + ts * 1000,
        ).toISOString()}</time></trkpt>`,
    )
    .join('\n');
  const name = t.name.replace(/[<&>]/g, '');
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="MMS PACE" xmlns="http://www.topografix.com/GPX/1/1">
<trk><name>${name}</name><trkseg>
${pts}
</trkseg></trk></gpx>`;
}

/** Minimal GPX reader: trkpt / rtept / wpt in document order. */
export function parseGPX(xml: string): [number, number][] {
  const out: [number, number][] = [];
  const re = /<(trkpt|rtept)\b[^>]*?>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    const lat = /lat="([-\d.]+)"/.exec(m[0]);
    const lon = /lon="([-\d.]+)"/.exec(m[0]);
    if (lat && lon) out.push([parseFloat(lon[1]), parseFloat(lat[1])]);
  }
  return out;
}

/** current pace in metres per minute */
export const fmtPace = (ms: number) => Math.max(0, Math.round(ms * 60));

/** wall-clock arrival time, e.g. 4:52 PM */
export const fmtClock = (secondsFromNow: number) =>
  new Date(Date.now() + secondsFromNow * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/** stopwatch m:ss.t */
export const fmtLap = (s: number) => {
  const m = Math.floor(s / 60);
  const sec = s - m * 60;
  return `${m}:${sec < 10 ? '0' : ''}${sec.toFixed(1)}`;
};
