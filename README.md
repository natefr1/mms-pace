# MMS PACE — the racer's GPS

Fastest-route navigation with live rally pace notes, Free Roam, saved runs, and trip prep.
Rods-style UI in the Matthan Motorsport Supply palette. Free stack: no paid APIs, no API keys.

## What's in v0.1
- **Drive**: dark MMS map, fastest route (Valhalla), turn-by-turn voice, live pace notes with the Rods co-driver stack (countdown, big callout pill, next calls below), corners colored by severity on the route
- **Free Roam**: no route needed. Follows the road you're on and calls the corners, bumps and cameras ahead
- **Route preview**: distance, time, corner count by severity, severity strip, speed bumps / cameras / surface changes
- **Runs**: record a drive, name it, drive it again with pace notes from your own line, GPX import/export
- **Trip prep**: fuel gauge (in eighths) + driving style, then range, a round-trip check (GOOD TO GO / FUEL UP FIRST), nearest gas, nearby tracks, all one tap from navigation
- **Garage**: ~65 common models with editable tank size and MPG
- **Setup**: Simple/Advanced notes, callout timing, co-driver mode (haptics, no audio), units, avoid highways, fuel-burn multipliers

## Rebrand / recolor
- Name + tagline: `src/theme.ts` → `BRAND`
- Colors: `src/theme.ts` → `C`
- Map colors: `src/ui/mapStyle.ts`
- App name / bundle id: `app.json`

## Online setup (one time, all free)
**Over-the-air updates:** expo.dev account → Access token → repo secret `EXPO_TOKEN`. The next `build` links the project automatically; after you install that build, every push to `main` updates the app on open.

**Crew leaderboards:** supabase.com → new project → SQL Editor → paste `supabase/schema.sql` → Run. Then Project Settings → API: put the URL in repo secret `SUPABASE_URL` and the anon key in `SUPABASE_ANON_KEY`. Both phones: Setup → driver name + the same crew code.

**Live traffic (optional):** free key at developer.tomtom.com → paste in Setup → Live traffic key.

## Run it on your phone while developing (Windows)
MapLibre is native, so **Expo Go won't work**. You need a dev build.
1. Install Node 22 and Android Studio (gives you the Android SDK). On the phone, turn on USB debugging.
2. Install packages: `npm install`
3. Build, install and run with hot reload over USB: `npx expo run:android`

## Builds you can share (free)
Push to a GitHub repo, then go to Actions → **build** → Run workflow.
- **Android**: download `app-release.apk` from the run's artifacts, send it to your friend, install.
- **iPhone (no Mac, no $99)**: download `mms-pace-unsigned.ipa`. On Windows, open **Sideloadly**, sign in with a free Apple ID, and install it to a plugged-in iPhone. Free signing expires after 7 days, so reinstall the same IPA when it does. On the iPhone, enable Developer Mode the first time.
- Public repos get unlimited Actions minutes. Private repos count macOS minutes at 10×, so one iOS build eats roughly 200–300 of the 2,000 free monthly minutes. Make the repo public or build iOS sparingly.

## Free services used (fair-use, swap for self-hosted later)
| What | Service |
|---|---|
| Map tiles | OpenFreeMap (OSM) |
| Fastest route | Valhalla @ valhalla1.openstreetmap.de (`auto` costing); change in Setup |
| Search | Photon (komoot) |
| Hazards, Free Roam roads, gas, tracks | Overpass API (OSM) |

No live traffic in v0.1 (that's the one thing the free stack can't give).

## Code map
- `src/lib/paceNotes.ts`: corner engine (curvature → radius → rally 1–6, hairpin/tightens/opens/long, INTO chaining)
- `src/lib/roam.ts`: Free Roam road follower
- `src/lib/routing.ts`: Valhalla + Photon
- `src/lib/overpass.ts`: hazards, gas, tracks, road graph
- `src/state/session.tsx`: GPS loop, callout timing, nav voice, rerouting, recording
- `src/screens/*`: UI
