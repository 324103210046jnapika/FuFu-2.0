# FuFu 2.0 — The Interactive Glass Experience

**FuFu 2.0** is a browser-based interactive condensed-glass studio built with React, TypeScript, HTML Canvas 2D physics, and local MediaPipe hand tracking. Place a photograph, local video clip, or live camera feed behind layered glass condensation, wipe away the mist with mouse, touch, or contactless webcam hand gestures, write typographic notes directly onto the glass, and restore fog naturally using manual controls, breath acoustics, or a session-gated open-palm gesture.

- **Live Production App (Vercel)**: *(pending Vercel authentication & deployment)*
- **GitHub Repository**: *(pending GitHub authentication & repository creation: `FuFu-2.0`)*

---

## Main Features

- **Photo, Video & Live Camera Reveal Over Opaque Condensation**: Place built-in architectural scenes, uploaded photographs (`.jpg`, `.png`, `.webp`), local video clips (`.mp4`, `.webm`, `.mov`), or a live browser camera feed behind layered condensation and reveal selectively through a shared soft-edged mask.
- **Single-Hand Pinch-to-Lift (`Pen Up / Resume`) & Index Writing**:
  - **Index Finger Extended (`DRAWING`)**: Smooth, low-latency continuous wiping/drawing mapped from mirrored webcam coordinates using adaptive One Euro filtering.
  - **Thumb–Index Pinch (`PEN_LIFTED`)**: Normalized pinch distance with consecutive-frame confirmation and entry/exit hysteresis (`PAUSED · Move to reposition`) lifts the brush so you can move freely across the glass without leaving trailing marks or bridge lines.
  - **Safe Tracking Loss (`TRACKING_LOST`)**: Missing hand or low-confidence detections immediately terminate the active stroke cleanly.
- **Dual-Hand Precision Size Control**: Pinch **both hands simultaneously** for `400 ms` (`Size Control Active`), then move hands apart or together to scale dynamically within bounded pixel ranges, releasing either pinch to commit:
  - **Brush Thickness (`3–36 px`)**: Adjusts subsequent handwriting/wiping strokes cleanly without altering prior marks.
  - **Text Font Size (`12–120 px`)**: Adjusts the selected Glass Text layer live.
- **Glass Text Tool (`5`)**: Place, drag to reposition, edit inline, toggle serif (`Playfair Display`) / sans (`DM Sans`) typography, choose Ivory or Charcoal ink, align, delete, and render directly into full-resolution PNG exports.
- **Session-Gated Open-Palm Refog**: Explicit session-only permission prompt triggered on first open-palm sighting, followed by a deliberate confirmation hold (`~1.65 s` total) to restore fog radially from the palm origin while suppressing accidental mid-writing activations.
- **Breath-on-Glass Condensation (Optional Microphone)**: Local Web Audio airflow analysis rejects sharp clicks and tonal speech harmonics while growing localized moisture plumes and fresh droplets on exhales.
- **Living Glass Droplet Physics & Five Atmospheres**: Stationary micro droplets, coalescing medium droplets, and downward gravity droplets with trails across *Morning Mist*, *Winter Frost*, *Rainy Window*, *Heavy Fog*, and *Clear Glass*, plus JSON-importable/exportable Custom Atmosphere presets.
- **Unified Undo / Redo & Export**: `TiledMaskHistory` (`16 MB` cap) interleaved cleanly with text edit/resize history (`UnifiedStudioHistory`), **Before / After** split comparison overlay, full-resolution **Save PNG Snapshot**, and an optional developer tracking diagnostics HUD (`Alt+D` / `?debug=1`).

---

## Gesture Controls Reference

| Gesture | Behavior |
| :--- | :--- |
| **Index Finger Extended** | Active wiping / drawing across condensed glass (`DRAWING`) |
| **Single-Hand Thumb–Index Pinch** | Pen up pause to reposition freely without drawing (`PEN_LIFTED`) |
| **Both Hands Pinched (`~400 ms`)** | Dual-Hand Size Control for Brush (`3–36 px`) or selected Text (`12–120 px`) |
| **Open Palm Hold (`~1.65 s`)** | Session-permitted spreading refog from palm center (`Reset` on closure) |
| **Steady Exhale (Mic On)** | Localized breath plume condensation & droplet nucleation |

---

## Technologies Used

- **UI & State**: React `19.3`, TypeScript `7.0`, CSS Modules with Warm Editorial Luxury design tokens
- **Rendering & Physics**: HTML Canvas 2D compositing pipeline (`GlassEngine`, `FogRenderer`, `WipeMask`, `DropletRenderer`, `TiledMaskHistory`)
- **Computer Vision**: `@mediapipe/tasks-vision` (`1.3.0`) running locally with bundled WASM and `hand_landmarker.task` binaries in `public/mediapipe/`
- **Audio (Optional)**: Browser Web Audio API (`BreathDetector`) for local breath detection
- **Icons & Typography**: `lucide-react` (`1.89`), `Playfair Display`, `DM Sans`, `JetBrains Mono`
- **Build & Verification**: Vite `8.4`, Vitest `5.1`, `jsdom`, Chromium CDP verification suites, Vercel SPA config (`vercel.json`)

---

## Architecture Overview

```text
src/
├── app/            # Lazy-loaded route shell (Landing '/' -> Studio '/studio')
├── assets/         # Brand marks and vector icons
├── components/     # Reusable UI primitives
├── features/
│   ├── audio/      # Web Audio breath-pattern detector & hooks
│   ├── backgrounds/# Local photo/video loaders and built-in architectural scenes
│   ├── creative/   # Atmosphere presets, tools, JSON preset persistence
│   ├── gestures/   # Camera manager, HandTracker, One Euro filter, GestureRecognizer,
│   │               # DualHandSizeController, PalmRefogController, overlays & HUD
│   ├── glass/      # GlassEngine, FogRenderer, WipeMask, DropletRenderer, TiledMaskHistory
│   ├── landing/    # Editorial landing page and interactive preview card
│   └── studio/     # Toolbar, inspector, top bar, camera preview, GlassTextOverlay, history
├── hooks/          # Routing, studio state, hand tracking, breath, fullscreen
├── services/       # Engine registry
├── styles/         # Reset, global layout rules, editorial tokens
└── types/          # Routing and studio TypeScript contracts
```

---

## Installation & Local Development

**Prerequisites**: Node.js `20+` and `npm`.

```bash
# 1. Install dependencies
npm install

# 2. Start local development server (Vite HMR)
npm run dev

# 3. Typecheck and build production bundle
npm run typecheck
npm run build

# 4. Preview production build locally
npm run preview
```

### Verification Scripts

| Script | Purpose |
| :--- | :--- |
| `npm run typecheck` | Run TypeScript checks across `tsconfig.app.json` and `tsconfig.node.json` |
| `npm run build` | Typecheck and build production static bundle into `dist/` |
| `npm run test:unit` | Run Vitest suite (`tests/unit/*.test.ts`) |
| `npm run test:compositing` | Run Chromium Canvas compositing, memory, and refog checks |
| `npm run test:browser` | Run Chromium E2E Landing/Studio layout & interaction checks |
| `npm run test:handwriting` | Run Chromium synthetic handwriting, occlusion & Pinch-to-Lift checks |
| `npm run benchmark` | Run Canvas & tiled history memory benchmark |

---

## Privacy & Local Processing

- **Zero Server Media Uploads**: Uploaded images/videos, live webcam frames, MediaPipe landmark inference, and optional microphone audio run strictly in your browser (`CameraManager` and `BreathDetector`). No media or recordings leave your device.
- **Self-Hosted Vision Models**: MediaPipe WASM runtimes (`~29.9 MB` across SIMD/non-SIMD variants) and `hand_landmarker.task` (`~7.8 MB`) are served from `/mediapipe/` with `Permissions-Policy: camera=(self), microphone=(self)`.
- **Minimal Storage**:
  - **Palm Refog Session Permission** lives strictly in React/controller memory and resets on page reload.
  - **`localStorage`** stores only saved custom atmosphere preset settings (`fufu-custom-atmospheres-v1`) and onboarding card dismissal (`fufu-studio-guide-v1`).
- **External Typography Stylesheet**: `index.html` links Google Fonts (`Playfair Display`, `DM Sans`, `JetBrains Mono`) when online, falling back cleanly to system fonts offline.

---

## Known Limitations & Verification Scope

- **Automated vs Physical Hardware Testing**: Unit tests (`vitest`), Canvas compositing checks, multi-viewport responsive audits (`1920×1080` down to `360×800`), and synthetic 21-landmark handwriting / Pinch-to-Lift checks run automatically in Chromium. Physical camera/microphone responsiveness across real lighting conditions and hardware angles requires interactive manual verification over HTTPS (`https://`) or `localhost`.
- **History Memory Budget**: `TiledMaskHistory` enforces a strict `16 MB` memory cap (`24` max mask snapshots) to bound heap usage on high-DPR displays.
- **Extreme Side-On Hand Occlusion**: Severe foreshortening where fingers or thumb vanish behind the palm safely drops to paused hover/lost tracking without emitting accidental strokes.
