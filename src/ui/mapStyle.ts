// Custom dark map in the MMS palette, on free OpenFreeMap vector tiles (OpenMapTiles schema, no key).
import type { StyleSpecification } from '@maplibre/maplibre-react-native';

const ROAD = {
  motorway: '#6B5038', // bronze-ish so big roads read at a glance
  trunk: '#5E4734',
  primary: '#4F4F4F',
  secondary: '#474747',
  tertiary: '#424242',
  minor: '#3A3A3A',
  service: '#333333',
};

const roadWidth = (base: number): any => ['interpolate', ['exponential', 1.5], ['zoom'], 6, base * 0.3, 12, base, 18, base * 9];

const roads = (cls: string[], color: string, w: number, id: string): any => ({
  id,
  type: 'line',
  source: 'omt',
  'source-layer': 'transportation',
  filter: ['in', ['get', 'class'], ['literal', cls]],
  layout: { 'line-cap': 'round', 'line-join': 'round' },
  paint: { 'line-color': color, 'line-width': roadWidth(w) },
});

export const mapStyle: StyleSpecification = {
  version: 8,
  name: 'MMS Night',
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  sources: {
    omt: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' },
  },
  layers: [
    { id: 'bg', type: 'background', paint: { 'background-color': '#222222' } },
    {
      id: 'landcover', type: 'fill', source: 'omt', 'source-layer': 'landcover',
      paint: { 'fill-color': '#262826', 'fill-opacity': 0.6 },
    },
    {
      id: 'park', type: 'fill', source: 'omt', 'source-layer': 'park',
      paint: { 'fill-color': '#263028', 'fill-opacity': 0.7 },
    },
    {
      id: 'water', type: 'fill', source: 'omt', 'source-layer': 'water',
      paint: { 'fill-color': '#16292A' },
    },
    {
      id: 'building', type: 'fill', source: 'omt', 'source-layer': 'building', minzoom: 14,
      paint: { 'fill-color': '#2C2C2C', 'fill-outline-color': '#343434' },
    },
    roads(['service', 'track'], ROAD.service, 1, 'road-service'),
    roads(['minor'], ROAD.minor, 1.4, 'road-minor'),
    roads(['tertiary'], ROAD.tertiary, 1.8, 'road-tertiary'),
    roads(['secondary'], ROAD.secondary, 2.2, 'road-secondary'),
    roads(['primary'], ROAD.primary, 2.6, 'road-primary'),
    roads(['trunk'], ROAD.trunk, 3, 'road-trunk'),
    roads(['motorway'], ROAD.motorway, 3.2, 'road-motorway'),
    {
      id: 'raceway', type: 'line', source: 'omt', 'source-layer': 'transportation',
      filter: ['==', ['get', 'class'], 'raceway'],
      paint: { 'line-color': '#34D3C6', 'line-width': roadWidth(2), 'line-opacity': 0.6 },
    } as any,
    {
      id: 'road-label', type: 'symbol', source: 'omt', 'source-layer': 'transportation_name', minzoom: 13,
      layout: {
        'symbol-placement': 'line',
        'text-field': ['get', 'name'],
        'text-font': ['Noto Sans Regular'],
        'text-size': 11,
        'text-transform': 'uppercase',
        'text-letter-spacing': 0.1,
      },
      paint: { 'text-color': 'rgba(255,255,255,0.55)', 'text-halo-color': '#222', 'text-halo-width': 1.2 },
    } as any,
    {
      id: 'place', type: 'symbol', source: 'omt', 'source-layer': 'place',
      filter: ['in', ['get', 'class'], ['literal', ['city', 'town', 'village', 'suburb']]],
      layout: {
        'text-field': ['get', 'name'],
        'text-font': ['Noto Sans Bold'],
        'text-size': ['match', ['get', 'class'], 'city', 15, 'town', 13, 11],
        'text-transform': 'uppercase',
        'text-letter-spacing': 0.15,
      },
      paint: { 'text-color': 'rgba(255,255,255,0.7)', 'text-halo-color': '#222', 'text-halo-width': 1.4 },
    } as any,
  ],
} as StyleSpecification;
