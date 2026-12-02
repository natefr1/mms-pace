// Business details. Free OpenStreetMap data (hours, phone, website, photo if tagged) always;
// Google Places photos, star rating and reviews on top when a Google key is set in Setup.
import { LngLat } from './geo';
import { overpass } from './overpass';

export type Review = { author: string; rating: number; when: string; text: string; photo?: string };
export type PlaceDetails = {
  name: string;
  category?: string;
  address?: string;
  phone?: string;
  website?: string;
  hours?: string[]; // one line per day
  openNow?: boolean | null;
  rating?: number;
  ratingCount?: number;
  price?: string;
  photos: string[];
  reviews: Review[];
  source: 'osm' | 'google' | 'both';
};

const mem = new Map<string, PlaceDetails>();

const commonsUrl = (file: string) =>
  `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file.replace(/^File:/i, ''))}?width=800`;

async function osmDetails(name: string, at: LngLat, osm?: { type: string; id: number }): Promise<Partial<PlaceDetails> | null> {
  const q = osm
    ? `[out:json][timeout:15];${osm.type}(${osm.id});out tags center 1;`
    : `[out:json][timeout:15];nwr(around:60,${at[1]},${at[0]})["name"="${name.replace(/"/g, '\\"')}"];out tags center 1;`;
  const data: any = await overpass(q, 12000).catch(() => null);
  const t = data?.elements?.[0]?.tags;
  if (!t) return null;
  const photos: string[] = [];
  if (typeof t.image === 'string' && t.image.startsWith('http')) photos.push(t.image);
  if (t.wikimedia_commons?.startsWith('File:')) photos.push(commonsUrl(t.wikimedia_commons));
  if (!photos.length && t.wikidata) {
    try {
      const r = await fetch(`https://www.wikidata.org/wiki/Special:EntityData/${t.wikidata}.json`);
      const j = await r.json();
      const img = j.entities?.[t.wikidata]?.claims?.P18?.[0]?.mainsnak?.datavalue?.value;
      if (img) photos.push(commonsUrl(img));
    } catch {}
  }
  const addr = [[t['addr:housenumber'], t['addr:street']].filter(Boolean).join(' '), t['addr:city']].filter(Boolean).join(', ');
  return {
    name: t.name ?? name,
    category: (t.cuisine ? `${t.cuisine.replace(/_/g, ' ').replace(/;/g, ', ')} · ` : '') +
      (t.amenity ?? t.shop ?? t.tourism ?? t.leisure ?? '').replace(/_/g, ' '),
    address: addr || undefined,
    phone: t.phone ?? t['contact:phone'],
    website: t.website ?? t['contact:website'],
    hours: t.opening_hours ? t.opening_hours.split(';').map((s: string) => s.trim()) : undefined,
    photos,
  };
}

async function googleDetails(name: string, at: LngLat, key: string): Promise<Partial<PlaceDetails> | null> {
  const s = await fetch('https://places.googleapis.com/v1/places:searchText', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': 'places.id' },
    body: JSON.stringify({ textQuery: name, maxResultCount: 1, locationBias: { circle: { center: { latitude: at[1], longitude: at[0] }, radius: 400 } } }),
  });
  if (!s.ok) return null;
  const id = (await s.json()).places?.[0]?.id;
  if (!id) return null;
  const fields = 'displayName,formattedAddress,nationalPhoneNumber,websiteUri,rating,userRatingCount,priceLevel,currentOpeningHours,regularOpeningHours,reviews,photos,primaryTypeDisplayName';
  const d = await fetch(`https://places.googleapis.com/v1/places/${id}`, {
    headers: { 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': fields },
  });
  if (!d.ok) return null;
  const p = await d.json();
  const price: Record<string, string> = { PRICE_LEVEL_INEXPENSIVE: '$', PRICE_LEVEL_MODERATE: '$$', PRICE_LEVEL_EXPENSIVE: '$$$', PRICE_LEVEL_VERY_EXPENSIVE: '$$$$' };
  return {
    name: p.displayName?.text,
    category: p.primaryTypeDisplayName?.text,
    address: p.formattedAddress,
    phone: p.nationalPhoneNumber,
    website: p.websiteUri,
    rating: p.rating,
    ratingCount: p.userRatingCount,
    price: price[p.priceLevel],
    openNow: p.currentOpeningHours?.openNow ?? null,
    hours: p.regularOpeningHours?.weekdayDescriptions,
    photos: (p.photos ?? []).slice(0, 5).map((ph: any) => `https://places.googleapis.com/v1/${ph.name}/media?maxWidthPx=900&key=${encodeURIComponent(key)}`),
    reviews: (p.reviews ?? []).slice(0, 5).map((r: any) => ({
      author: r.authorAttribution?.displayName ?? 'Someone',
      photo: r.authorAttribution?.photoUri,
      rating: r.rating ?? 0,
      when: r.relativePublishTimeDescription ?? '',
      text: r.text?.text ?? r.originalText?.text ?? '',
    })),
  };
}

export async function placeDetails(
  name: string, at: LngLat, opts: { osm?: { type: string; id: number }; googleKey?: string },
): Promise<PlaceDetails> {
  const k = `${name}|${at[0].toFixed(4)},${at[1].toFixed(4)}|${opts.googleKey ? 'g' : ''}`;
  const hit = mem.get(k);
  if (hit) return hit;
  const [o, g] = await Promise.all([
    osmDetails(name, at, opts.osm).catch(() => null),
    opts.googleKey ? googleDetails(name, at, opts.googleKey).catch(() => null) : Promise.resolve(null),
  ]);
  const d: PlaceDetails = {
    name: g?.name ?? o?.name ?? name,
    category: g?.category ?? o?.category,
    address: g?.address ?? o?.address,
    phone: g?.phone ?? o?.phone,
    website: g?.website ?? o?.website,
    hours: g?.hours ?? o?.hours,
    openNow: g?.openNow ?? null,
    rating: g?.rating,
    ratingCount: g?.ratingCount,
    price: g?.price,
    photos: [...(g?.photos ?? []), ...(o?.photos ?? [])],
    reviews: g?.reviews ?? [],
    source: g && o ? 'both' : g ? 'google' : 'osm',
  };
  mem.set(k, d);
  return d;
}
