// MMS palette (from matthanmotorsportsupply.vercel.app) laid onto the Rods layout language:
// near-black base, raised cards with hairline borders, condensed heavy uppercase display type,
// small letter-spaced section labels, two-tone headings, solid accent "callout" pills.

export const BRAND = {
  name: 'MMS PACE',
  short: 'MMS',
  tagline: 'Outpace the grid.',
};

export const C = {
  // surfaces
  bg: '#262626', // app base (a step darker than the site's #313131 so the map reads)
  bgSite: '#313131', // site background, used for sheets/panels
  surface: '#2E2E2E', // cards
  surfaceHi: '#383838', // pressed / inputs
  border: 'rgba(255,255,255,0.10)',
  borderHi: 'rgba(255,255,255,0.18)',
  bronze: '#60462D', // MMS brown: icon tiles, nav pill, secondary buttons
  bronzeGlass: 'rgba(96,70,45,0.85)',

  // accent (replaces Rods amber)
  accent: '#34D3C6',
  accentDim: 'rgba(52,211,198,0.12)',
  onAccent: '#0F1F1E',

  // text
  text: '#FFFFFF',
  text80: 'rgba(255,255,255,0.80)',
  text60: 'rgba(255,255,255,0.60)',
  text40: 'rgba(255,255,255,0.40)',

  // severity (glanceable at speed — not brand colors on purpose)
  easy: '#34D3C6',
  medium: '#E0A43A',
  hard: '#E5484D',
  hazard: '#E5484D',
};

export const F = {
  display: 'BarlowCondensed_800ExtraBold', // headings, callouts, wordmark
  displaySemi: 'BarlowCondensed_600SemiBold', // labels, chips
  body: 'Inter_400Regular',
  bodyMed: 'Inter_500Medium',
  bodyBold: 'Inter_700Bold',
};

export const R = { sm: 6, md: 10, lg: 16, pill: 999 };

export const severityColor = (sev: number) =>
  sev <= 2 ? C.hard : sev <= 4 ? C.medium : C.easy;
