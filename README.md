# Cue Vision

A phone app (installable PWA) that watches your pool table through the camera. It reconstructs ball positions, tracks 8-ball games and solo practice, recommends the best next shot, and keeps per-player stats. During play you never tap anything.

**Live:** _added after the first production deploy (see `docs/PROGRESS.md`)_

> **Privacy:** camera frames never leave your phone. There is no backend, no analytics and no uploads. All games, players and stats are stored on the device (IndexedDB). The only way data leaves is a backup file you export yourself.

## Status

Built in phases (see `docs/PLAN.md`). Phase 0 ships the app shell, offline support, the vision engine loader and the table renderer.

## Install on your phone

Open the live URL first.

- **iPhone (Safari):** tap **Share**, then **Add to Home Screen**, then **Add**. Launch it from the home screen icon. iOS keeps an installed app's data safe from automatic clean-up, so install it if you want your stats to stick.
- **Android (Chrome):** tap the **⋮** menu, then **Install app** (or **Add to Home screen**).

After the first launch the whole app, including the 13 MB vision engine, is cached. It works offline at a pool hall with bad signal. Home → **Device check** shows "Offline ready" once caching is done.

Use the phone in **landscape**.

## Markers: print and place (no measuring)

Calibration uses four printed ArUco markers. The printable page arrives in Phase 2 (`/markers`).

1. **Print at 100% / "Actual size"**, not "fit to page". The page has a 10 cm check bar; if it doesn't measure 10 cm, fix the printer scale.
2. Cut out the four cards. Each card says which marker it is (0-3).
3. **Put each card centred on the first diamond from a corner pocket on the long rails.** Line up the four tick marks on the card's edges with the diamond underneath. Tape loops under the card keep it flat.
4. Standing at the **head end** (where you break) looking down the table:
   - left rail nearest you = **0**
   - left rail far end = **1**
   - right rail far end = **2**
   - right rail nearest you = **3**

   Card rotation doesn't matter.

Why diamonds: they sit at standard positions on every regulation table, so the app knows exactly where the markers are without you measuring anything.

## Camera placement

- **Best: overhead.** Phone pointing straight down over the table centre. To see a full 9 ft table with the normal lens, it needs to be about 2.2 m above the cloth. Clamped to a typical lamp (about 1 m up), use the 0.5× ultra-wide lens; the app corrects its distortion.
- **Fallback:** a high stand or tripod at one end of the table, at least 1.6 m up.

## Hosting on Vercel (one-time setup)

The app is a static Vite build. Vercel's Git integration builds every push: pull-request branches get a preview URL, and `main` deploys to production. No tokens or CI secrets are needed.

1. Sign in at **vercel.com** with your GitHub account.
2. Click **Add New… → Project**.
3. Under **Import Git Repository**, find **cue_vision** and click **Import**. If it isn't listed, click **Adjust GitHub App Permissions** and allow Vercel access to the repository.
4. Configure:
   - **Framework Preset:** Vite (auto-detected)
   - **Root Directory:** `./`
   - **Build Command:** `npm run build` (the default, also set in `vercel.json`)
   - **Output Directory:** `dist`
   - **Environment Variables:** none
5. Click **Deploy**. The first build takes about a minute, and you get a `*.vercel.app` production URL.
6. From now on every pull request gets a preview deployment. The Vercel bot comments on the PR with the preview URL, and it shows up under the PR's checks.
7. Optional: **Project → Settings → Deployment Protection**. Vercel Authentication on previews means you must be logged in to Vercel on your phone to open previews. Turn it off for previews if that's inconvenient; production is public either way.

`vercel.json` sets long-cache headers for hashed assets and the OpenCV file, the `.wasm` content type, and an SPA fallback. No COOP/COEP headers are set, because the OpenCV build used is single-threaded (see `docs/SPEC.md` §0).

## Local development

Requires Node 24 (`.nvmrc`).

```bash
npm install
```

```bash
npm run dev
```

**Testing on your phone without Vercel (local HTTPS fallback).** Camera access needs HTTPS, so:

```bash
npm run dev:https
```

1. Vite prints a `https://192.168.x.x:5173` address. Your phone must be on the same Wi-Fi.
2. Open it on the phone and accept the self-signed certificate warning:
   - **Safari:** Show Details → visit this website.
   - **Chrome:** Advanced → Proceed.

Checks:

```bash
npm run typecheck && npm run lint && npm test && npm run test:vision
```

## Tech

Vite, React, TypeScript (strict), Zustand, Dexie, Recharts, Vitest. Vision uses OpenCV.js 5.0.0 (`@techstark/opencv-js`, single-file WASM, ArUco included) in a Web Worker. PWA via `vite-plugin-pwa`.
