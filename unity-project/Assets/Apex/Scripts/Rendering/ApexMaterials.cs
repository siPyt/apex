using UnityEngine;

namespace Apex
{
    /// <summary>Shaders, shared materials and procedural textures (noise, ocean normals, bathymetry).</summary>
    public static class ApexMaterials
    {
        public static Material Ground, Building, Props, Foliage, Road, Water, Sky, Suit, Skin, Cloth;
        public static Material FxBolt, FxGlow, FxRing, FxSmoke, FxRain, FxSpark;
        public static Texture2D Noise, WaterNormal, Bathy;
        public const float BathyHalfExtent = 6400f;

        private static Shader Load(string name)
        {
            var shader = Resources.Load<Shader>("ApexShaders/" + name);
            if (shader == null) shader = Shader.Find("Apex/" + name.Replace("Apex", string.Empty));
            if (shader == null) Debug.LogError("[APEX] Missing shader " + name);
            return shader;
        }

        private static Material Make(string shader, string name)
        {
            var s = Load(shader);
            return s == null ? null : new Material(s) { name = name };
        }

        public static void Init(ApexQuality quality)
        {
            Ground = Make("ApexGround", "Ground");
            Building = Make("ApexBuilding", "Buildings");
            Props = Make("ApexLit", "Props");
            Foliage = Make("ApexFoliage", "Foliage");
            Road = Make("ApexRoad", "Decks");
            Water = Make("ApexWater", "Ocean");
            Sky = Make("ApexSky", "Sky");
            Suit = Make("ApexSuit", "ApexSuit");
            Skin = Make("ApexLit", "Skin");
            Cloth = Make("ApexLit", "Cloth");
            if (Cloth != null) Cloth.SetFloat("_LampLit", 1f);

            FxBolt = MakeFx("BoltFx", 0f, true);
            FxGlow = MakeFx("GlowFx", 1f, true);
            FxRing = MakeFx("RingFx", 2f, true);
            FxSpark = MakeFx("SparkFx", 4f, true);
            FxSmoke = MakeFx("SmokeFx", 1f, false);
            FxRain = MakeFx("RainFx", 4f, false);
            if (FxRain != null) FxRain.SetColor("_TintColor", new Color(0.75f, 0.8f, 0.9f, 0.32f));
            if (FxSmoke != null) FxSmoke.SetColor("_TintColor", new Color(0.32f, 0.3f, 0.29f, 0.55f));

            Noise = GenerateNoise(256);
            WaterNormal = GenerateWaterNormals(256);
            Bathy = GenerateBathymetry(quality.Mobile ? 384 : 512, BathyHalfExtent);
            Shader.SetGlobalTexture("_ApexNoiseTex", Noise);
            Shader.SetGlobalTexture("_ApexWaterNormalTex", WaterNormal);
            Shader.SetGlobalTexture("_ApexBathyTex", Bathy);
            Shader.SetGlobalVector("_ApexBathyParams", new Vector4(1f / (2f * BathyHalfExtent), 0.5f, 0f, 0f));
        }

        private static Material MakeFx(string name, float mode, bool additive)
        {
            var m = Make("ApexFX", name);
            if (m == null) return null;
            m.SetFloat("_Mode", mode);
            m.SetFloat("_SrcBlend", additive ? 1f : 5f);  // One : SrcAlpha
            m.SetFloat("_DstBlend", additive ? 1f : 10f); // One : OneMinusSrcAlpha
            m.renderQueue = 3000;
            return m;
        }

        // ------------------------------------------------------------------ procedural textures

        private static float TileNoise(float x, float y, int period, int seed)
        {
            int ix = ApexMath.FloorToInt(x), iy = ApexMath.FloorToInt(y);
            float fx = x - ix, fy = y - iy;
            float ux = fx * fx * (3f - 2f * fx), uy = fy * fy * (3f - 2f * fy);
            int x0 = ((ix % period) + period) % period, y0 = ((iy % period) + period) % period;
            int x1 = (x0 + 1) % period, y1 = (y0 + 1) % period;
            float a = ApexMath.Hash01(x0, y0, seed), b = ApexMath.Hash01(x1, y0, seed);
            float c = ApexMath.Hash01(x0, y1, seed), d = ApexMath.Hash01(x1, y1, seed);
            return Mathf.Lerp(Mathf.Lerp(a, b, ux), Mathf.Lerp(c, d, ux), uy);
        }

        private static float TileFbm(float u, float v, int baseFreq, int octaves, int seed)
        {
            float sum = 0f, amp = 0.5f, norm = 0f;
            int freq = baseFreq;
            for (int o = 0; o < octaves; o++)
            {
                sum += amp * TileNoise(u * freq, v * freq, freq, seed + o * 31);
                norm += amp;
                amp *= 0.5f;
                freq *= 2;
            }
            return sum / norm;
        }

        /// <summary>RGBA noise: R/G fbm, B Worley edge distance (plate seams), A fine detail. Tiles seamlessly.</summary>
        public static Texture2D GenerateNoise(int size)
        {
            var tex = new Texture2D(size, size, TextureFormat.RGBA32, true, true) { name = "ApexNoise", wrapMode = TextureWrapMode.Repeat, filterMode = FilterMode.Trilinear, anisoLevel = 4 };
            var px = new Color32[size * size];
            const int cells = 12;
            var points = new Vector2[cells * cells];
            for (int cy = 0; cy < cells; cy++)
                for (int cx = 0; cx < cells; cx++)
                    points[cy * cells + cx] = new Vector2(cx + ApexMath.Hash01(cx, cy, 901), cy + ApexMath.Hash01(cx, cy, 907));
            for (int y = 0; y < size; y++)
            {
                for (int x = 0; x < size; x++)
                {
                    float u = x / (float)size, v = y / (float)size;
                    float r = TileFbm(u, v, 4, 5, 11);
                    float g = TileFbm(u, v, 8, 4, 23);
                    float a = TileFbm(u, v, 32, 3, 47);
                    float px1 = u * cells, py1 = v * cells;
                    int pcx = (int)px1, pcy = (int)py1;
                    float f1 = 9f, f2 = 9f;
                    for (int oy = -1; oy <= 1; oy++)
                    {
                        for (int ox = -1; ox <= 1; ox++)
                        {
                            int cx = pcx + ox, cy = pcy + oy;
                            int wx = ((cx % cells) + cells) % cells, wy = ((cy % cells) + cells) % cells;
                            Vector2 p = points[wy * cells + wx] + new Vector2(cx - wx, cy - wy);
                            float d = Vector2.Distance(p, new Vector2(px1, py1));
                            if (d < f1) { f2 = f1; f1 = d; }
                            else if (d < f2) f2 = d;
                        }
                    }
                    float edge = Mathf.Clamp01((f2 - f1) * 1.4f);
                    px[y * size + x] = new Color32((byte)(r * 255f), (byte)(g * 255f), (byte)(edge * 255f), (byte)(a * 255f));
                }
            }
            tex.SetPixels32(px);
            tex.Apply(true, true);
            return tex;
        }

        /// <summary>Tileable ocean normal map from summed periodic waves.</summary>
        public static Texture2D GenerateWaterNormals(int size)
        {
            var heights = new float[size * size];
            var rng = new Rng(4242);
            const int waves = 18;
            var kx = new int[waves];
            var ky = new int[waves];
            var amp = new float[waves];
            var phase = new float[waves];
            for (int i = 0; i < waves; i++)
            {
                int f = 1 + i / 2;
                float ang = rng.Range(0f, Mathf.PI * 2f);
                kx[i] = Mathf.RoundToInt(Mathf.Cos(ang) * f * 2f);
                ky[i] = Mathf.RoundToInt(Mathf.Sin(ang) * f * 2f);
                if (kx[i] == 0 && ky[i] == 0) kx[i] = 1;
                amp[i] = 1f / (1f + f);
                phase[i] = rng.Range(0f, Mathf.PI * 2f);
            }
            for (int y = 0; y < size; y++)
            {
                for (int x = 0; x < size; x++)
                {
                    float u = x / (float)size, v = y / (float)size;
                    float h = 0f;
                    for (int i = 0; i < waves; i++) h += amp[i] * Mathf.Sin(2f * Mathf.PI * (kx[i] * u + ky[i] * v) + phase[i]);
                    h += (TileFbm(u, v, 16, 3, 77) - 0.5f) * 0.8f;
                    heights[y * size + x] = h;
                }
            }
            var tex = new Texture2D(size, size, TextureFormat.RGBA32, true, true) { name = "ApexWaterNormals", wrapMode = TextureWrapMode.Repeat, filterMode = FilterMode.Trilinear, anisoLevel = 4 };
            var px = new Color32[size * size];
            const float strength = 0.9f;
            for (int y = 0; y < size; y++)
            {
                for (int x = 0; x < size; x++)
                {
                    float hl = heights[y * size + (x + size - 1) % size], hr = heights[y * size + (x + 1) % size];
                    float hd = heights[((y + size - 1) % size) * size + x], hu = heights[((y + 1) % size) * size + x];
                    var n = new Vector3((hl - hr) * strength, (hd - hu) * strength, 1f).normalized;
                    px[y * size + x] = new Color32((byte)((n.x * 0.5f + 0.5f) * 255f), (byte)((n.y * 0.5f + 0.5f) * 255f), (byte)((n.z * 0.5f + 0.5f) * 255f), 255);
                }
            }
            tex.SetPixels32(px);
            tex.Apply(true, true);
            return tex;
        }

        /// <summary>R = shallowness near coasts (turquoise lagoons), G = marsh murk.</summary>
        public static Texture2D GenerateBathymetry(int size, float halfExtent)
        {
            var tex = new Texture2D(size, size, TextureFormat.RGBA32, false, true) { name = "ApexBathymetry", wrapMode = TextureWrapMode.Clamp, filterMode = FilterMode.Bilinear };
            var px = new Color32[size * size];
            for (int y = 0; y < size; y++)
            {
                for (int x = 0; x < size; x++)
                {
                    float wx = ((x + 0.5f) / size - 0.5f) * 2f * halfExtent;
                    float wz = ((y + 0.5f) / size - 0.5f) * 2f * halfExtent;
                    float d = WorldMap.LandDistance(wx, wz);
                    float shallow = d >= 0f ? 1f : Mathf.Clamp01(1f + d / 260f);
                    float murk = WorldMap.WetlandFactor(wx, wz);
                    px[y * size + x] = new Color32((byte)(shallow * 255f), (byte)(murk * 255f), 0, 255);
                }
            }
            tex.SetPixels32(px);
            tex.Apply(false, true);
            return tex;
        }
    }
}
