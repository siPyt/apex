# APEX SOVEREIGN — Leonida

An open-world superhero game set in a GTA 6-style **Leonida / Vice City**. The main renderer is a
**Unity 6 (6000.6.11f1) URP** project (`unity-project/`) that runs as **WebGL inside the Ionic 8 (React +
TypeScript) app**, which ships to **Vercel**, **Android** and **iOS** through **Capacitor 6**. Until the Unity
player has been built, the app automatically falls back to the original **Three.js** renderer.

## Unity version (unity-project/)

Everything is generated in code from an empty scene, so the whole world is deterministic and identical on
every device:

- **Expansive streamed world** — a 10 × 10 km Leonida map (with terrain out to ±12.8 km) streamed through a
  quadtree LOD from 200 m full-detail tiles to 3.2 km skyline tiles: Downtown Vice City supertalls, Midtown,
  pastel art-deco **Ocean Drive** on the barrier island, beach resorts, Star & Fisher Island estates, the port and
  cranes, Stockyard industry, Vice City International airport, suburbs, the **Grassrivers** wetlands, **Mount
  Kalaga** in the north and the **Leonida Keys** linked by the Overseas Highway. I-95 and the Dolphin Expressway
  run on elevated decks; three causeways cross the bay.
- **GTA 6-style look** — custom URP HLSL shaders: PBR facades with procedural windows, lit interiors and neon at
  night, wet asphalt with puddles and reflections when it rains, a procedural sky with drifting clouds, sunsets
  and stars, an ocean with bathymetry, wave-crest and shoreline foam and sun glints, wind-animated palms and
  foliage, street-lamp pools of light, working traffic signals, ACES tonemapping, bloom, split-toning and film
  grain (desktop).
- **Living city** — a full day/night cycle (40 real minutes per day) and dynamic weather (clear → overcast →
  tropical storm with rain and lightning strikes → clearing). Traffic drives on the right, stops at red lights,
  follows the car ahead, turns at intersections and fills the highways; pedestrians walk the sidewalks, wait at
  crosswalks and cross on the signal, and scatter (no enemies or wanted levels — it's a free-roam sandbox).
- **APEX** — the Ready Player Me hero in an obsidian armour suit with glowing seams, a simulated cape and
  crackling fists: super-sprint, jumps, flight with a supersonic mach boost, chain lightning, one-hand car
  lift-and-hurl (cars explode and burn), the meteor ground slam, and shoulder-charging through traffic.

### Controls

| Action | Keyboard / mouse | Touch |
| :--- | :--- | :--- |
| Move | `W A S D` | Left thumbstick |
| Look | Mouse (click the game to capture the mouse, `Esc` to release) | Drag on the right side |
| Zoom | Mouse wheel | Pinch |
| Lightning bolt | Left click (hold to keep firing) | `BOLT` |
| Lift / hurl a car | `E` or right click | `LIFT CAR` / `HURL` |
| Meteor slam | `G` | `SLAM` |
| Fly / land | `F` (or double-jump) | `FLY` / `LAND` |
| Climb / descend | `Space` / `C` or `Ctrl` | `UP` / `DOWN` |
| Super-sprint / mach boost | `Shift` | `MACH` |
| Jump | `Space` | — |
| Time-lapse (hold) / next weather | `T` / `R` | — |

### Phones & tablets

- Device tiers (`ApexQuality`): lighter LOD, shorter shadow distance, fewer cars/pedestrians, FXAA and a
  capped backbuffer (`devicePixelRatio` ≤ 1.5) on touch devices.
- Frame pacing (`FramePacing`): the host page measures the screen's refresh rate and phones are capped at 60 fps
  with vsync intervals (every 2nd frame on 120 Hz screens, 45 fps on 90 Hz), so frames stay evenly spaced and
  high-refresh phones don't run hot. Desktop renders every vsync.
- `PerformanceGovernor` adapts the URP render scale, then shadow distance and streaming detail; if a phone still
  can't hold its cap it locks to a steady, vsync-paced 30 fps instead of stuttering and overheating.
- **64-bit HDR (RGBA16F) is used on every device that supports it.** URP's 32-bit HDR format (R11G11B10) causes
  blue/yellow banding, so it is not selected; URP only falls back on GPUs that cannot render half-float at all.
  Dithering is on to remove gradient banding.

### Building the Unity player

1. Install **Unity 6000.6.11f1** with **WebGL Build Support** in Unity Hub.
2. **Sign in to Unity Hub and activate a license** (Preferences → Licenses → Add → Personal). Batch builds fail
   with "No valid Unity Editor license found" until this is done.
3. Build: `npm run build:unity` (or **APEX → Build WebGL Into Ionic Public** inside the Editor). The player is
   written to `public/unity-build/` together with `apex-build.json`, which the React app looks for.
4. `npm run dev` now runs the Unity version. `npm run cap:sync` packages it for Android/iOS.
5. `public/unity-build/` is git-ignored (build output, tens of MB). To deploy it on Vercel either deploy from your
   machine after building (`vercel deploy`), or commit it with `git add -f public/unity-build`.

Add `?engine=three` to the URL to force the Three.js renderer even when a Unity build exists.

## Three.js fallback renderer (src/engine/)

### Choose a fighter and difficulty

Pick a fighter and a difficulty on the same screen, then press **Start game**.
Use **New Game** from Pause to change fighters. Hold the primary button to repeat attacks.

| Fighter | Left click / Bolt | Right click / Punch | F / Fly |
| --- | --- | --- | --- |
| Apex | Chain lightning | Super punch or charged Storm Punch | Toggle flight |
| Charlie | Alternate five- and six-cut katana combos | Six lethal cuts in two turns within 7 m | Toggle Rush, then steer normally |
| Ethan | Lunge and rake up to 10 targets per swipe | Six alternating strikes and a two-handed pounce | Leap to the nearest building or let go |
| Mason | Machine gun on foot or in the APC, 25 rounds per second | Launch a grenade from the rifle | Enter or exit the SWAT APC |
| Superman | Twin heat beams | Launch up to 10 zombies with a jumping or flying punch | Take off or land |
| Nolyn | Three violet saber cuts | Charge into a rising Blitz | Force Push |

**Superman** wears a red cape with a yellow shield. Hold **Shift** or **Mach** to sprint
or fly faster. Use **G** or **Freeze** to freeze a group ahead for four seconds, then
use heat vision to shatter the ice. Walls block both attacks. His jumping punch
starts with a knee feint. The fist hits as his leg kicks back. His punches and
vehicle throws launch targets at 96.6 m/s, 15% faster than Apex's 84 m/s.
Flying low at 32 m/s or faster knocks vehicles aside and takes out zombies in
his path without slowing him down. Buildings still block him.

**Nolyn** wears the red K-wood jersey with WILLIAMS and 99 on the back. His
saber extends during an attack and retracts afterward. Use **Blitz** during a combo
to launch nearby zombies, or press **F** or **Push** to clear exposed enemies
within 12 metres in every direction. Hold **Shift** or **Sprint** to run.

Six lightning hits charge **Apex**'s next connected punch. **Charlie** closes
the gap to a target in front of her when she starts a katana combo during Rush.
Hold **Katana** to alternate a rising finish and a descending cut. Press
**Breath** during either combo to queue a faster double spin after the last cut. Press
**Frenzy** while **Ethan** is climbing or on a rooftop to dive into the attack.

On touchscreens, use the named action buttons. With Ethan, hold **W** or push the stick
forward to leap from building to building. **↑** or **Climb** scales the wall first.
Hold **↑** through the rooftop to keep going. Steer with the arrow keys or camera.
Press **F** or **Drop** to let go. If Mason is indoors or space is tight, the APC
meets him at the nearest clear street location. The view shifts up and to the
right of the roof gun. Hold **MG** and drag to aim while driving. Tap **Exit APC**
to get out. On foot, use **Grenade** to launch a round that bursts into flame,
scatters embers and leaves a short plume of smoke.

Charlie combines the Ronin and Indigo models. Ethan uses the slender monster at
twice the street sprinter's height. Mason uses the LAPD SWAT model at the same
1.88 m standing height as Apex. The selection screen uses portraits from
`public/assets/characters/`. Only the selected additional fighter's rig is loaded
from `public/assets/models/` when the game starts.

### Rendering and controls

The original game: Ocean Drive / downtown blocks, the zombie horde and physics cars (cannon-es). This is the
renderer Vercel deploys (Vercel never builds the Unity player). APEX wears an
ear-less black cowl, a skin-tight black muscle-sculpted bodysuit (re-fitted from the Ready Player Me outfit),
black gloves, belt and boots, and a black cape, and runs with a natural walk-to-sprint gait. Mobile fixes: 60 fps cap on 90/120 Hz screens, no MSAA on the HDR target (FXAA instead) and no
sharpening on phones, plain PCF shadows with a texel-sized normal bias (no striped shadow acne), a dynamic near
plane at altitude (no z-fighting flicker), dithered output (no banding), one action per tap on the touch
buttons, and aiming while moving or firing (the look pad ignores the joystick and button fingers instead of
treating them as a pinch). It keeps the 64-bit HDR target and only uses 32-bit RGBA8 on phones whose GPU cannot
render half-float.

The **zombies** use several Tripo3D bodies: the 80003 sprinter model, the running ghoul, the spiky brute and the
Mixamo-rigged zombie. Static exports are auto-skinned onto the existing humanoid rig; lightning strikes now ignite
billboard flames, char the hit materials and leave the corpse burning briefly before it disappears.

The procedural world now spans an 18-site imported-city network, more than 100 km of elevated and cross-state
highways, and more than 50 km of metro routes with moving trains and station interchanges. Downtown AI traffic
uses lane-aware following distance, staggered red/yellow/green lights, safe recycling positions and collision
filtering so vehicles queue instead of colliding and piling into each other. Device tiers keep the same city and
transit layout while reducing phone/tablet traffic counts, draw distance and render resolution. Metro stations
include walkable stair entrances, descending ramps, underground platforms, enclosed tunnels and exit ramps for
APEX. The island is the starting area; dense civilians, officers, traffic and roving zombie hordes stream in as
each populated city district is approached.

The **civilian crowd** draws from the 20 independent people in `npc_lineup_tripo.glb` and scales from 24 people on
phones to 128 on desktop. Police are mixed into the active crowd, and static people are auto-skinned onto the same
calibrated skeleton, so they keep the normal walk, panic and civilian-rescue behavior instead of moving as rigid
props.

City avenues sustain 24/48/96 detailed signal-aware cars by device tier, with vehicles recycled around the active
player district instead of leaving the streets empty. The elevated highway network uses bidirectional instanced
traffic at 480/960/1,920 cars per tier, with varied paint colors and same-lane following gaps.

Six optimized GLB city dioramas populate eighteen visitable outer-map districts: Bayfront Coast, Southside Urban, North
Manhattan, Melbourne Waterfront, Leonida Skyline and the Leonida Energy Quarter. Their raw 60–155 MB exports stay
under git-ignored `/assets`; the shipped Draco/WebP copies are each under 1 MB.

The 80003 zombie's raw export (`assets/zombie 3d model.glb`, ~2M triangles) ships as
`public/assets/models/zombie_tripo.glb` (~36k triangles, 1K WebP textures, Draco, 0.3 MB). The model has no skeleton
and is sculpted mid-stride, so `src/engine/zombieForge.ts` skins it in code onto a skeleton fitted to that pose and
animates the run, claw swipes, leaper pounce and knock-back.
To regenerate the GLB:

```bash
npx @gltf-transform/cli optimize "assets/zombie 3d model.glb" public/assets/models/zombie_tripo.glb --compress draco --texture-compress webp --texture-size 1024 --simplify-ratio 0.018 --simplify-error 0.01
```

The joint table in `zombieForge.ts` is fitted to this model, so a different model needs new joints.

## Quick start & deployment

```bash
npm install
npm run dev          # local dev server (Unity build if present, else Three.js)
npm test             # unit tests (vitest)
npm run build        # production build (Vercel)
npm run cap:sync     # copy the web build into the Android / iOS projects
npm run cap:android  # open Android Studio
npm run cap:ios      # open Xcode
npm run build:unity  # Unity WebGL player -> public/unity-build (needs an activated Unity license)
```

## Project layout

| Path | What |
| :--- | :--- |
| `unity-project/Assets/Apex/Scripts/Core` | Math, noise, mesh builder, GLB loader |
| `unity-project/Assets/Apex/Scripts/World` | Leonida map, city generator, tile mesher, streaming, collision |
| `unity-project/Assets/Apex/Scripts/Rendering` | Materials, sky/weather/post-processing, ocean |
| `unity-project/Assets/Apex/Scripts/Gameplay` | Hero avatar, poser, controller, camera, powers & FX |
| `unity-project/Assets/Apex/Scripts/Life` | Traffic, pedestrians, procedural people |
| `unity-project/Assets/Apex/Scripts/App` | Bootstrap, input, quality tiers, frame pacing, performance governor, web bridge |
| `unity-project/Assets/Resources/ApexShaders` | URP HLSL shaders |
| `unity-project/Assets/Plugins/WebGL/ApexBridge.jslib` | Input/telemetry bridge to the React host |
| `unity-project/Assets/Apex/Editor/WebGLBuildPipeline.cs` | WebGL build + `apex-build.json` manifest |
| `src/unity/unityBridge.ts` | Loads the Unity player and feeds it the touch controls |
| `src/engine/` | Three.js fallback renderer |

## ⚠️ Unity version upgrade note (other PC)

The Unity project was moved from **Unity 2022.3.26f1** to **Unity 6 — 6000.6.11f1**.
When opening this repo on the other PC (which has 2022.3.26f1):

1. In Unity Hub, install **6000.6.11f1** with **WebGL Build Support** (plus Android/iOS modules if needed).
2. Open `unity-project` with 6000.6.11f1 and accept the project upgrade prompt.
3. `npm run build:unity` targets 6000.6.11f1 by default. To build with another installed version:
   `powershell -File scripts/build-unity-webgl.ps1 -UnityVersion <version>`.
