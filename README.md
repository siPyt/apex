# APEX SOVEREIGN — Leonida Outbreak

An open-world superhero vs. fast zombie horde 3D game built with **Ionic 8 (React + TypeScript)**, **Capacitor 6 (Android & Apple iOS)**, **Three.js WebGL2 PBR + Unreal Bloom + Cannon-es Physics**, **Image-to-3D PBR Character Synthesis**, and a **Unity 2022.3 LTS C# Bridge**, ready for **Vercel**, **Android**, and **Apple iOS**.

## Key Features
- **Vice / GTA6-Inspired Sunset-to-Neon Open World**: Reflective wet-asphalt streets with glossy rain puddles, illuminated Downtown Leonida skyscrapers, pastel/neon Ocean Drive Art-Deco hotels, palm boulevards, beach shoreline, and cruising traffic vehicles.
- **Black Adam-Inspired Playable Champion ("Sovereign")**:
  - **Flight & Supersonic Mach Boost** (`F` to fly, `Space`/`C` altitude, `Shift` supersonic boost, rooftop landings)
  - **Living Chain Lightning** (`Left Click` — arcs across up to 5 fast zombies)
  - **Superhuman Car Grab & Hurl** (`E` / `Right Click` — lift any vehicle overhead with lightning tethers and hurl it at 68 m/s to detonate in a massive AoE fireball)
  - **Kahndaq Thunderclap** (`Q` — directional sonic shockwave cone)
  - **Meteor Ground Slam** (`G` — aerial crater dive)
  - **SHAZAM! Skyward Mega-Bolt Ultimate** (`R` — colossal storm-cloud lightning pillar)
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

# Unity 2022.3.26f1 WebGL Build Bridge (after signing in to Unity Hub)
npm run build:unity
```
