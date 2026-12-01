# APEX SOVEREIGN — Leonida Outbreak

An open-world superhero vs. fast zombie horde 3D game built with **Ionic 8 (React + TypeScript)**, **Capacitor 6 (Android & Apple iOS)**, **Three.js WebGL2 PBR + Unreal Bloom + Cannon-es Physics**, **Image-to-3D PBR Character Synthesis**, and a **Unity 6 (6000.6.11f1) C# Bridge**, ready for **Vercel**, **Android**, and **Apple iOS**.

## Key Features
- **Greater Leonida / Vice Metropolis (~35.6 km² GTA 6-Inspired Open World)**: Glare-free damp-asphalt boulevards, Downtown Leonida supertalls, pastel Art-Deco Ocean Drive hotels with rooftop pools and lifeguard stands, I-95 & I-395 elevated expressways with green FDOT gantry signs, Vice Marina yachts, Stockyard cargo cranes, Star Island villas, Port Gellhorn suburbs, Grassrivers wetlands, Leonida Keys lighthouse, towering cumulonimbus supercells, and 380+ human-scale street vehicles.
- **Playable Champion ("APEX" — True 6'2" / 1.88 m Human Scale)**:
  - **Flight & Supersonic Mach Boost** (`F` or hold `Space` to fly, `Space`/`C` altitude, `Shift` supersonic boost, athletic rooftop & street landings)
  - **Gritty Forked High-Voltage Lightning** (`Left Click` — fractal multi-branch arcs with re-strikes, embers, smoke, and asphalt scorch marks chaining across up to 6 zombies)
  - **Realistic One-Handed Car Lift & Overhand Hurl** (`E` / `Right Click` — crouched sill grab, leg-drive clean-and-press, single-palm overhead balance with inertial sway, and coiled overhand throw)
  - **Thunderclap Shockwave** (`Q` — directional sonic shockwave cone)
  - **Meteor Ground Slam** (`G` — aerial crater dive)
  - **APEX Storm Sky-Bolt Ultimate** (`R` — multi-bolt orbital storm barrage)
- **Fast Zombie Horde AI**: Sprinting *Crimson Sprinters*, pouncing *Apex Leapers*, and vehicle-battering *Colossus Brutes* that actively damage Sovereign's Kahndaq Barrier and Health.
- **Image-to-3D Character Forge**: Generates 3x3 Sobel Normal Maps, Emissive Glow Masks, and Roughness Maps directly from reference character art onto articulated 3D rigs, plus supports live custom image uploads in-game.

## Quick Start & Deployment
```bash
# Local Development Server
npm run dev

# Production Build (Vercel)
npm run build

# Sync Native Mobile Apps (Android Studio & Apple Xcode)
npm run cap:sync
npm run cap:android
npm run cap:ios

# Unity 6 (6000.6.11f1) WebGL Build Bridge (after signing in to Unity Hub)
npm run build:unity
```

## ⚠️ Unity Version Upgrade Note (other PC)
The Unity project was moved from **Unity 2022.3.26f1** to **Unity 6 — 6000.6.11f1**.
When opening this repo on the other PC (which has 2022.3.26f1):
1. In Unity Hub, install **6000.6.11f1** with **WebGL Build Support** (plus Android/iOS modules if needed).
2. Open `unity-project` with 6000.6.11f1 and accept the project upgrade prompt.
3. `npm run build:unity` now targets 6000.6.11f1 by default. To build with another installed version: `powershell -File scripts/build-unity-webgl.ps1 -UnityVersion <version>`.

