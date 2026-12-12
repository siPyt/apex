# Google Play Store Submission Kit — Apex Sovereign: Leonida Outbreak

Everything required to upload and publish **Apex Sovereign** (`com.graven.apexsovereign`) in **Google Play Console** is verified and ready in this project.

---

## 1. Signed Release Artifacts to Upload

| Play Console Upload Slot | Exact Local File Path | Verified Status |
| :--- | :--- | :--- |
| **App Bundle (`.aab`)** | `android/app/build/outputs/bundle/release/app-release.aab` | Signed (`jarsigner` verified), R8 minified & resource-shrunk, `targetSdk = 36` (Android 16), 64-bit (`arm64-v8a`, `x86_64`), 16 KB page-size compliant (`0` unaligned native `.so` binaries), `66dp/108dp` adaptive icon safe zone verified, **R8 `proguard.map` auto-embedded inside `BUNDLE-METADATA/com.android.tools.build.obfuscation/proguard.map`** |
| **R8 Deobfuscation File (Auto-Embedded + Standalone Copy)** | Auto-embedded in `.aab` (`BUNDLE-METADATA/.../proguard.map`) + standalone copy at `play-store/mapping.txt` (`android/app/build/outputs/mapping/release/mapping.txt`) | Automatically uploaded with `.aab`; `play-store/mapping.txt` kept for manual ReTrace backup |
| **Upload Keystore (Keep Backed Up!)** | Configured in `android/keystore.properties` (gitignored — never commit) | Enroll in **Play App Signing** (default in Play Console) |

To rebuild the signed Play Store `.aab` after any future game changes:
```powershell
npm run android:bundle
```

---

## 2. Ready-to-Upload Store Graphics (`play-store/`)

| Play Console Graphic Slot | Files in `play-store/` | Specs |
| :--- | :--- | :--- |
| **App Icon** | `play-store/icon-512x512.png` | `512 × 512 px`, 32-bit PNG (< 1 MB) |
| **Feature Graphic** | `play-store/feature-graphic-1024x500.png` | `1024 × 500 px`, 24-bit RGB PNG (no alpha transparency) |
| **Phone Screenshots (2+ Required)** | `play-store/screenshots/phone-landscape-1.png`, `phone-landscape-2.png` | `1920 × 1080 px` (`16:9` <= `2:1`), 24-bit RGB PNG |
| **7-inch Tablet Screenshots (2+ Required)** | `play-store/screenshots/tablet-7inch-landscape-1.png`, `tablet-7inch-landscape-2.png` | `1920 × 1080 px` (`16:9` <= `2:1`), 24-bit RGB PNG |
| **10-inch Tablet Screenshots (2+ Required)** | `play-store/screenshots/tablet-10inch-landscape-1.png`, `tablet-10inch-landscape-2.png` | `2560 × 1440 px` (`16:9` QHD, both sides >= `1080 px`), 24-bit RGB PNG |

---

## 3. Ready-to-Paste Store Listing Copy

- **App Name** *(29 / 30 chars max)*:
  `Apex Sovereign: Leonida`
- **Short Description** *(78 / 80 chars max)*:
  `Open-world superhero action! Fly at Mach speed, hurl cars & contain outbreaks.`
- **Full Description** *(<= 4,000 chars)*:
  ```text
  Step into Greater Leonida—a 35 km² HDR open-world metropolis under siege by a fast-moving outbreak horde.

  As APEX, an unstoppable superhuman guardian, patrol neon-lit downtown skyscrapers, oceanfront boulevards, bridges, and hillside districts from the streets or the skies.

  KEY FEATURES
  • Supersonic Flight & Heavy-Impact Combat — Launch vertically into Mach flight, unleash devastating rear-cross super punches that send infected flying across city blocks, and fire precision energy bolts.
  • Physics-Driven Urban Sandbox — Lift and hurl wrecked vehicles, shove stalled traffic out of your path, or commandeer sports cars, police cruisers, city buses, and armored SWAT BearCat APCs.
  • Dynamic Outbreak Containment — Rescue trapped civilians before infection spreads, battle specialized zombie sprinters, leapers, and brutes, and fight alongside tactical police and SWAT squads.
  • Adaptive Mobile Graphics Governor — Automatically tunes resolution, lighting, real-time shadows, rain reflections, and animation detail across phones, tablets, and flagship GPUs.
  • Built for Horizontal Widescreen Play — Full edge-to-edge landscape controls with floating thumb joystick, multi-touch swipe look & pinch zoom, contextual vehicle controls, and tactile haptics.

  100% offline-capable single-player experience with zero ads, zero microtransactions, and zero personal data collection.
  ```
- **App Category**: `Game` → `Action`
- **Tags**: `Action`, `Superhero`, `Open world`, `Zombies`, `Single player`

---

## 4. App Content & Policy Declarations (Play Console → Policy → App Content)

1. **Privacy Policy URL**:
   - Enter: `https://<your-vercel-domain>/assets/privacy.html`
   - Note: `middleware.ts` explicitly leaves `/assets/privacy.html` publicly accessible without login so Google Play's automated compliance crawler can verify it 24/7.
2. **App Access**:
   - Select: **"All functionality in my app is available without any access restrictions."**
   - *(The `admin123` login gate applies strictly to the Vercel web preview; native Android builds bypass it automatically.)*
3. **Ads**:
   - Select: **"No, my app does not contain ads."**
4. **Data Safety**:
   - *Does your app collect or share any of the required user data types?* → **No** (`android:allowBackup="false"`, zero analytics SDKs, zero account/PII storage, 100% on-device gameplay).
5. **Content Rating (IARC Questionnaire)**:
   - Category: **Game**
   - Violence: **Fantasy / Realistic violence against zombie horde & urban combat** (no sexual content, no gambling, no user-generated chat/sharing, no real-money purchases) → Expected rating: **Teen (ESRB T) / PEGI 16**.
6. **Target Audience & Content**:
   - Select age groups **13–15, 16–17, 18+** (do **not** select under-13 so Families Policy / COPPA restrictions are not triggered).
7. **Pricing & Monetization (`Monetize with Play → Products → App pricing`)**:
   - When creating the app, select **Paid** (not Free).
   - Link your **Payments profile (Merchant account)** and enroll in Google Play's **15% service fee tier** (first \$1M/year).
   - Under **Monetize with Play → Products → App pricing**, click **Set price** → enter **`2.99` USD** → click **Update exchange rates / Apply prices** (auto-converts across all supported countries) → **Save**.
8. **Production Release Note (Personal Google Play Accounts Created After Nov 2023)**:
   - Upload `app-release.aab` to **Closed Testing** first with at least **12 opted-in testers for 14 consecutive days** (tip: add your 12 tester emails under **Settings → License testing** or create a promo code list so testers can install the \$2.99 closed-test build for free!), then click **Apply for Production** in Play Console Dashboard. Organization developer accounts can publish straight to **Production**.
