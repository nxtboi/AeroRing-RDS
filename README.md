# AeroRing 4K — FIDA Drone Soccer Simulator

A browser-based 3D **FIDA Drone Soccer** simulator built with React, TypeScript, Tailwind CSS, Express, WebSockets, and Three.js. Fly official **Class 40 (5v5)** and **Class 20 (3v3)** spherical drones inside a properly scaled Skyfence stadium with real-world quadcopter aerodynamics, adjustable wind and gusts, live PID & parts customization, hardware RC transmitter support, AI opponents, endless Practice Mode, and real-time multiplayer rooms.

---

## Key Features

### Official FIDA Rules & Arena Scaling
- **Skyfence Arena Proportions (Class 40, unified `2.80×` simulator scale):**
  - Equivalent real-world pitch: **16.0 m (L) × 7.0 m (W) × 4.5 m (H)**
  - Elevated goal rings centered at **3.25 m** height (within FIDA's 3.0–3.5 m spec), offset **1.5 m** inward from each short end wall
  - Official **5-dot starting lines** painted 1.5 m from each end wall directly beneath each ring
- **Official Goal Ring Ratios:**
  - **1.50× inner opening** / **2.50× outer housing** diameter relative to the drone sphere for both Class 40 (60 cm inner / 100 cm outer real Ø) and Class 20 (30 cm inner / 50 cm outer real Ø)
  - Wide satin-white competition drum housing with protective rubber bumpers, IR scoring sensor plane, dual-zone diffused LEDs that flash emerald green on goal, overhead box-truss gantry, splayed steel aircraft tension cables, and floor LED controller conduit
- **Match Format:**
  - Authentic continuous **FIDA Striker** scoring with mandatory **half-line reset** (translucent midfield reset curtain illuminates until the striker clears center to re-arm)
  - **Best-of-3 sets** support with official Blue vs Amber scoreboards and real-world meter HUD readouts (`Alt`, `Ring Distance`, `Speed`)

### Real-World Graphics & Stadium Atmosphere
- **Procedural Daylight Sky Dome:** Custom Rayleigh/Mie GLSL shader featuring zenith-to-horizon gradient, glowing solar disc, warm haze, and drifting cirrus clouds
- **Realistic PBR Stadium:**
  - Mowed synthetic turf with directional nap gradients, micro-blade detail, crumb rubber infill speckles, and goal-line wear zones
  - Ribbed acoustic end-zone cladding walls with vertical steel pilasters, textured championship LED banners, and flush cornice caps
  - Tiered spectator stands with contoured bucket seats (seat pan + angled backrest), brushed-steel safety rails, cantilevered canopy roofs, distant horizon urban skyline, and 4 stadium floodlight masts with multi-emitter projector lens textures and atmospheric glare halos
  - Striped aviation windsocks that physically point downwind and flutter dynamically with live wind speed
- **Realistic Drone Spheres & Hardware:**
  - Truncated-icosahedron FIDA geodesic cages with 3K diagonal carbon-fiber twill, brushed titanium options, copper-wound motors, airfoil propellers with motion-blur streak discs, labeled 6S race LiPo pack, FPV sapphire lens, and VTX antenna
- **Lighting & Effects:** ACES Filmic tone mapping, `RoomEnvironment` PMREM reflections, `2048×2048` soft PCF shadows, contact shadow discs, impact spark bursts, and low-altitude rotor prop-wash turf puffs

### Real-World Physics & Aerodynamics
- **Sub-stepped Fixed `120 Hz` Physics Loop:** Deterministic handling across 30 Hz, 60 Hz, and 144 Hz displays
- **Quadcopter Flight Controller Simulation:**
  - Per-axis **PID loop** (Roll, Pitch, Yaw) with anti-windup integral clamping and configurable low-pass D-term filtering
  - **Betaflight-style RC rate curves** (`RC Rate`, `Super Rate`, `Expo`)
  - Selectable **Angle**, **Horizon**, and **Acro** flight modes
- **Aerodynamic Effects:**
  - **First-order ESC / rotor spin-up lag** driven by motor & propeller loadout inertia
  - **Cheeseman-Bennett ground effect** lift cushion when hovering close to the turf
  - **Effective Translational Lift (ETL)** thrust efficiency boost in forward flight
  - **Free unrestricted throttle** — direct 0–100% motor thrust curve from idle through natural hover trim to full max thrust with no artificial boost gating or locked climb cap
  - **Atmospheric boundary-layer wind shear** (calmer near turf, stronger at elevated goal ring altitude) plus layered turbulence gusts
  - **Quadratic aerodynamic drag**, battery voltage sag under sustained throttle, and 4-motor RPM mixing
  - **Mass-weighted spherical cage collisions** with tangential friction and angular tumble impulse, plus torus rim bounce off the goal housing

### Practice Mode
- Accessible directly from the title screen (`Practice Mode`) or via `?practice=1` (supports `&drill=solo`, `&drill=keeper`, or `&drill=defense`)
- **Zero kickoff countdown**, **endless session clock**, **unlimited LiPo**, and live **goal-cycle split tracking** (`Goals`, session clock, `Best` split)
- Instant mid-session drill switching in the top bar:
  - **Solo** — open arena for PID tuning, rate testing, and FPV ring runs
  - **vs Keeper** — Amber AI goalkeeper guarding the elevated ring
  - **vs Defense** — Amber AI Keeper, Sweeper, and Guide blocker

### Garage, PID Tuning, Wind & RC Transmitter Support
- **Parts Customization:** Swap frames (geodesic, aero-rib, titanium-hex, ultra-light), brushless motors (KV/thrust/response), propellers (2/3/5 blade pitch), batteries (4S/6S capacity/weight), and team liveries with live 3D inspection camera
- **Live PID & Rates Workshop:** Interactive sliders and real-time step-response curve visualizer
- **Adjustable Wind:** Set wind speed (`0–25 m/s`), direction (`0–360°`), and toggle dynamic gusts
- **Hardware RC Transmitter Support:** Connect USB/Bluetooth HID radios (e.g., RadioMaster, TBS, FrSky, FlySky) via the browser **Gamepad API** with live stick monitors, `AETR`/`TAER` channel ordering, axis inversion, deadzone, arm switch, and calibration

### AI Opponents & Multiplayer
- **Role-Based AI Archetypes:** Striker, Keeper, Sweeper, Guide blocker, and Interceptor with selectable **Rookie**, **Pro**, and **Ace** difficulty
- **WebSocket Multiplayer Rooms:** Create or join room codes via the built-in Express + `ws` server (`server.ts`) for live team play with synced wind settings, drone classes, and goal events

---

## Controls

| Action | Default (`WASD`) | Mode 2 | Mode 1 |
| --- | --- | --- | --- |
| Pitch Forward / Back | `W` / `S` (or `↑`/`↓`) | `↑` / `↓` | `W` / `S` |
| Roll Left / Right | `A` / `D` | `←` / `→` | `←` / `→` |
| Yaw Left / Right | `Q` / `E` (or `←`/`→`) | `A` / `D` | `A` / `D` |
| Climb / Descend | `Space` / `F` (`Ctrl`, `Z`) | `W` / `S` | `↑` / `↓` |
| Air Brake | `X` | `X` | `X` |

### Utility Shortcuts
- `C` — Cycle camera (**Chase** → **Broadcast** → **Nose FPV**)
- `G` — Open / close Garage, PID, Wind & RC Workshop
- `R` — Reset drone positions
- `M` — Toggle audio mute
- `Esc` / `P` — Pause / resume
- `Enter` / `Space` (on title screen) — Start match immediately

---

## URL Parameters

| Parameter | Effect |
| --- | --- |
| `/?autostart=1` | Launch directly into a live FIDA match |
| `/?practice=1` | Launch directly into endless Practice Mode (Solo) |
| `/?practice=1&drill=keeper` | Launch Practice Mode against the AI Keeper |
| `/?practice=1&drill=defense` | Launch Practice Mode against AI Keeper, Sweeper & Guide |

---

## Getting Started

### Prerequisites
- **Node.js** `20+`
- **npm** `10+`

### Installation & Local Development

```bash
npm install
npm run dev
```

The Express + Vite development server starts on **http://localhost:3000** (including the WebSocket multiplayer server).

### Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start development server (`tsx server.ts`) on port 3000 |
| `npm run start` | Start server (`tsx server.ts`) |
| `npm run build` | Build production frontend bundle (`vite build`) |
| `npm run preview` | Preview built frontend bundle (`vite preview`) |
| `npm run lint` | Type-check TypeScript (`tsc --noEmit`) |
| `npm run clean` | Remove build artifacts |

### Running Unit Tests

Physics, PID step-response, aerodynamics, FIDA rule checks, official arena/goal dimensions, and Practice Mode helpers are covered by Node's built-in test runner:

```bash
npx tsx --test src/game/physics.test.ts
```

---

## Project Structure

```text
├── server.ts                    # Express + WebSocket server & Vite middleware
├── index.html                   # App entry HTML & metadata
├── package.json                 # Dependencies and scripts
├── tsconfig.json                # TypeScript configuration
├── vite.config.ts               # Vite & Tailwind v4 configuration
└── src/
    ├── App.tsx                  # Root app shell, shortcuts & modal routing
    ├── main.tsx                 # React entry point
    ├── index.css                # Tailwind v4 global styles
    ├── components/
    │   ├── TitleScreen.tsx      # Title overlay & mode launch actions
    │   ├── HudOverlay.tsx       # Match scoreboard, Practice console & flight HUD
    │   ├── WorkshopModal.tsx    # Parts, PID tuner, wind & RC transmitter UI
    │   ├── MultiplayerModal.tsx # Room lobby create/join & team assignment
    │   ├── PauseModal.tsx       # Pause dialog (match & practice aware)
    │   └── ResultsModal.tsx     # Set & full-match summary screen
    └── game/
        ├── types.ts             # Shared game, physics, telemetry & net types
        ├── physics.ts           # FIDA dimensions, PID loop, aero & collisions
        ├── physics.test.ts      # Node unit tests for pure physics & rules
        ├── ai.ts                # Striker, Keeper, Sweeper, Guide & Interceptor AI
        ├── engine.ts            # Three.js renderer, fixed-timestep loop & input
        ├── models.ts            # Sky dome, stadium bowl, goal rings & drone meshes
        ├── textures.ts          # Procedural PBR maps (turf, carbon, walls, LEDs)
        ├── parts.ts             # Frames, motors, props, batteries & liveries
        ├── audio.ts             # Web Audio synthesizer (rotors, collisions, horn)
        ├── transmitter.ts       # Gamepad API RC transmitter polling & mapping
        ├── multiplayer.ts       # WebSocket room & state sync client
        └── storage.ts           # LocalStorage profile persistence
```

---

## Browser & Hardware Notes
- **Hardware Acceleration:** WebGL 2 with hardware acceleration is recommended for full `2048×2048` soft shadows, antialiasing, and high-DPI rendering. The engine automatically detects software WebGL renderers and scales quality down smoothly.
- **RC Transmitters:** Most USB HID/gamepad-compatible radio controllers (Betaflight/EdgeTX/OpenTX in USB Joystick mode) work directly in Chromium-based browsers via the Gamepad API. Press any switch or move a stick after opening the app so the browser enumerates the device.
- **Audio:** Browser autoplay policies require a user gesture (click or keypress) before synthesized rotor audio starts.
