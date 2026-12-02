using System.Collections.Generic;
using UnityEngine;

namespace Apex
{
    /// <summary>
    /// Emission codes read by ApexLit.shader from TEXCOORD1.y. Vertex colour alpha is smoothness and
    /// TEXCOORD1.x is metallic for the "props" material.
    /// </summary>
    public static class Emit
    {
        public const float None = 0f;
        public const float Headlight = 1f;
        public const float Taillight = 2f;
        public const float WarmLamp = 3f;
        public const float Neon = 4f;
        public const float SignalAlongZ = 5f;
        public const float SignalAlongX = 6f;
        public const float Screen = 7f;
        public const float Police = 8f;
        public const float Water = 9f;
        public const float Aviation = 10f;
    }

    /// <summary>Procedural props. All geometry is built in local space; callers set the builder transform.</summary>
    public static class PropFactory
    {
        private static readonly List<Vector3> TmpPts = new List<Vector3>(16);
        private static readonly List<float> TmpRad = new List<float>(16);

        public static void Paint(MeshBuilder mb, Color32 color, float smoothness, float metallic = 0f, float emission = 0f)
        {
            mb.Color = new Color32(color.r, color.g, color.b, (byte)(Mathf.Clamp01(smoothness) * 255f));
            mb.Param = new Vector2(metallic, emission);
        }

        /// <summary>Horizontal quad facing straight down (lamp lenses, soffits).</summary>
        public static void QuadDown(MeshBuilder mb, float minX, float maxX, float minZ, float maxZ, float y)
        {
            mb.Quad(new Vector3(minX, y, minZ), new Vector3(maxX, y, minZ), new Vector3(maxX, y, maxZ), new Vector3(minX, y, maxZ));
        }

        /// <summary>Vertical quad in the x = const plane facing -X.</summary>
        public static void QuadNegX(MeshBuilder mb, float x, float y0, float y1, float z0, float z1)
        {
            mb.Quad(new Vector3(x, y0, z0), new Vector3(x, y0, z1), new Vector3(x, y1, z1), new Vector3(x, y1, z0));
        }

        // ------------------------------------------------------------------ vegetation (foliage builder)
        // Foliage vertex colour: rgb albedo, a = wind weight. TEXCOORD1.x = translucency.

        private static void Leaf(MeshBuilder mb, Color32 c, float wind, float translucency)
        {
            mb.Color = new Color32(c.r, c.g, c.b, (byte)(Mathf.Clamp01(wind) * 255f));
            mb.Param = new Vector2(translucency, 0f);
        }

        public static void Palm(MeshBuilder mb, float scale, float seed, bool detailed)
        {
            var rng = new Rng((uint)(seed * 1e6f) + 17u);
            float height = rng.Range(8.5f, 13f) * scale;
            float leanAngle = rng.Range(0f, 6.283f);
            float lean = rng.Range(0.4f, 1.8f) * scale;
            Vector3 leanDir = new Vector3(Mathf.Sin(leanAngle), 0f, Mathf.Cos(leanAngle));
            int rings = detailed ? 8 : 4;
            TmpPts.Clear();
            TmpRad.Clear();
            for (int i = 0; i <= rings; i++)
            {
                float t = i / (float)rings;
                TmpPts.Add(new Vector3(0f, t * height, 0f) + leanDir * (lean * t * t));
                TmpRad.Add(Mathf.Lerp(0.27f, 0.15f, t) * Mathf.Lerp(1f, scale, 0.5f) + (i == 0 ? 0.08f : 0f));
            }
            // Trunk sways a little towards the top.
            int trunkStart = mb.VertexCount;
            Leaf(mb, MeshBuilder.Rgba(0.47f, 0.42f, 0.35f), 0f, 0f);
            mb.Tube(TmpPts, TmpRad, detailed ? 7 : 4, 1.2f);
            for (int v = trunkStart; v < mb.VertexCount; v++)
            {
                var col = mb.Col[v];
                float w = ApexMath.Saturate((mb.Pos[v].y - mb.TP(Vector3.zero).y) / height) * 0.35f;
                mb.Col[v] = new Color32(col.r, col.g, col.b, (byte)(w * 255f));
            }

            Vector3 top = TmpPts[TmpPts.Count - 1];
            int fronds = detailed ? rng.Range(10, 14) : 6;
            int segs = detailed ? 6 : 3;
            for (int f = 0; f < fronds; f++)
            {
                float az = f / (float)fronds * 6.283f + rng.Range(-0.2f, 0.2f);
                float len = rng.Range(3.8f, 5.4f) * scale;
                float rise = rng.Range(0.35f, 0.9f);
                float droop = rng.Range(1.6f, 2.6f);
                Vector3 dir = new Vector3(Mathf.Sin(az), 0f, Mathf.Cos(az));
                Vector3 side = new Vector3(dir.z, 0f, -dir.x);
                float g = rng.Range(0.85f, 1.1f);
                Color32 green = MeshBuilder.Rgba(0.22f * g, 0.40f * g, 0.13f * g);
                Color32 dry = MeshBuilder.Rgba(0.45f, 0.40f, 0.20f);
                bool isDry = rng.Chance(0.12f);
                int start = mb.VertexCount;
                for (int s = 0; s <= segs; s++)
                {
                    float t = s / (float)segs;
                    float width = Mathf.Sin(Mathf.Min(1f, t * 1.4f + 0.12f) * Mathf.PI) * 0.75f * scale + 0.03f;
                    Vector3 c = top + dir * (len * t) + Vector3.up * (rise * t * 2.2f - droop * t * t);
                    float fold = width * 0.32f;
                    Leaf(mb, isDry ? dry : green, Mathf.Lerp(0.4f, 1f, t), 0.6f);
                    Vector3 n = Vector3.Cross(side, (dir + Vector3.up * (rise * 2.2f - 2f * droop * t) / Mathf.Max(len, 0.1f)).normalized).normalized;
                    if (n.y < 0f) n = -n;
                    mb.Add(c - side * width + Vector3.down * fold, n, new Vector2(0f, t));
                    mb.Add(c + Vector3.up * fold * 0.4f, n, new Vector2(0.5f, t));
                    mb.Add(c + side * width + Vector3.down * fold, n, new Vector2(1f, t));
                }
                for (int s = 0; s < segs; s++)
                {
                    int a = start + s * 3;
                    int b = a + 3;
                    mb.Tri(a, b, a + 1);
                    mb.Tri(a + 1, b, b + 1);
                    mb.Tri(a + 1, b + 1, a + 2);
                    mb.Tri(a + 2, b + 1, b + 2);
                }
            }
            if (detailed)
            {
                Leaf(mb, MeshBuilder.Rgba(0.35f, 0.26f, 0.12f), 0.5f, 0f);
                mb.Ellipsoid(top + Vector3.down * 0.35f, new Vector3(0.45f, 0.35f, 0.45f) * scale, 5, 3);
            }
        }

        public static void Tree(MeshBuilder mb, float scale, float seed, bool detailed)
        {
            var rng = new Rng((uint)(seed * 1e6f) + 29u);
            float h = rng.Range(4f, 7f) * scale;
            Leaf(mb, MeshBuilder.Rgba(0.33f, 0.27f, 0.21f), 0f, 0f);
            mb.Cylinder(Vector3.zero, 0.26f * scale, 0.16f * scale, h * 0.65f, detailed ? 6 : 4, false);
            int blobs = detailed ? rng.Range(3, 6) : 2;
            float g = rng.Range(0.8f, 1.15f);
            for (int i = 0; i < blobs; i++)
            {
                Vector3 c = new Vector3(rng.Range(-1.2f, 1.2f), h * rng.Range(0.65f, 0.95f), rng.Range(-1.2f, 1.2f)) * 1f;
                float r = rng.Range(1.7f, 2.6f) * scale;
                Leaf(mb, MeshBuilder.Rgba(0.16f * g, 0.33f * g * rng.Range(0.9f, 1.1f), 0.10f * g), 0.55f, 0.45f);
                mb.Ellipsoid(c, new Vector3(r, r * 0.8f, r), detailed ? 7 : 5, detailed ? 5 : 3);
            }
        }

        public static void Conifer(MeshBuilder mb, float scale, float seed, bool detailed)
        {
            var rng = new Rng((uint)(seed * 1e6f) + 43u);
            float h = rng.Range(9f, 16f) * scale;
            Leaf(mb, MeshBuilder.Rgba(0.3f, 0.24f, 0.18f), 0f, 0f);
            mb.Cylinder(Vector3.zero, 0.3f * scale, 0.12f * scale, h * 0.4f, 4, false);
            int tiers = detailed ? 3 : 2;
            for (int i = 0; i < tiers; i++)
            {
                float t = i / (float)tiers;
                float r = Mathf.Lerp(3f, 1.2f, t) * scale;
                Leaf(mb, MeshBuilder.Rgba(0.10f, 0.22f, 0.12f), 0.35f + t * 0.4f, 0.25f);
                mb.Cylinder(new Vector3(0f, h * (0.25f + t * 0.25f), 0f), r, 0.05f, h * 0.5f, detailed ? 8 : 5, false);
            }
        }

        public static void Cypress(MeshBuilder mb, float scale, float seed, bool detailed)
        {
            var rng = new Rng((uint)(seed * 1e6f) + 61u);
            float h = rng.Range(7f, 12f) * scale;
            Leaf(mb, MeshBuilder.Rgba(0.36f, 0.32f, 0.27f), 0f, 0f);
            mb.Cylinder(Vector3.zero, 0.55f * scale, 0.15f * scale, h * 0.85f, detailed ? 6 : 4, false);
            int blobs = detailed ? 4 : 2;
            for (int i = 0; i < blobs; i++)
            {
                Vector3 c = new Vector3(rng.Range(-1.5f, 1.5f), h * rng.Range(0.7f, 1f), rng.Range(-1.5f, 1.5f));
                float r = rng.Range(1.6f, 2.6f) * scale;
                Leaf(mb, MeshBuilder.Rgba(0.24f, 0.30f, 0.14f), 0.5f, 0.35f);
                mb.Ellipsoid(c, new Vector3(r, r * 0.45f, r), 6, 3);
            }
        }

        // ------------------------------------------------------------------ street furniture (props builder)

        /// <summary>Street lamp at the curb; the arm reaches over the road along local +Z.</summary>
        public static void StreetLamp(MeshBuilder mb)
        {
            Paint(mb, MeshBuilder.Rgba(0.22f, 0.23f, 0.24f), 0.45f, 0.6f);
            mb.Cylinder(Vector3.zero, 0.12f, 0.08f, 8.6f, 6, false);
            mb.Beam(new Vector3(0f, 8.5f, 0f), new Vector3(0f, 8.75f, 2.4f), 0.1f, 0.1f);
            mb.Box(new Vector3(0f, 8.7f, 2.65f), new Vector3(0.38f, 0.16f, 0.75f));
            Paint(mb, MeshBuilder.Rgba(1f, 0.82f, 0.55f), 0.5f, 0f, Emit.WarmLamp);
            QuadDown(mb, -0.16f, 0.16f, 2.32f, 2.98f, 8.6f);
        }

        /// <summary>Signal pole at a corner; arm over the approaching lanes along local +Z; head faces local -X.</summary>
        public static void SignalPole(MeshBuilder mb, float armLength, int axis)
        {
            Paint(mb, MeshBuilder.Rgba(0.75f, 0.62f, 0.18f), 0.4f, 0.5f);
            mb.Cylinder(Vector3.zero, 0.16f, 0.12f, 6.4f, 6, true);
            mb.Beam(new Vector3(0f, 6.1f, 0f), new Vector3(0f, 6.1f, armLength), 0.14f, 0.18f);
            float hz = armLength * 0.72f;
            Paint(mb, MeshBuilder.Rgba(0.05f, 0.05f, 0.05f), 0.3f, 0.2f);
            mb.Box(new Vector3(0.05f, 5.35f, hz), new Vector3(0.32f, 1.15f, 0.42f));
            float code = axis == 0 ? Emit.SignalAlongZ : Emit.SignalAlongX;
            Color32[] bulbs = { MeshBuilder.Rgba(1f, 0.12f, 0.08f), MeshBuilder.Rgba(1f, 0.62f, 0.05f), MeshBuilder.Rgba(0.15f, 1f, 0.45f) };
            for (int i = 0; i < 3; i++)
            {
                float y = 5.72f - i * 0.36f;
                Paint(mb, bulbs[i], 0.8f, 0f, code);
                QuadNegX(mb, -0.115f, y - 0.13f, y + 0.13f, hz - 0.13f, hz + 0.13f);
            }
        }

        public static void HighwayLamp(MeshBuilder mb)
        {
            Paint(mb, MeshBuilder.Rgba(0.55f, 0.56f, 0.57f), 0.5f, 0.7f);
            mb.Cylinder(Vector3.zero, 0.16f, 0.1f, 11f, 6, false);
            for (int s = -1; s <= 1; s += 2)
            {
                mb.Beam(new Vector3(0f, 10.8f, 0f), new Vector3(s * 3.2f, 11.2f, 0f), 0.1f, 0.12f);
                Paint(mb, MeshBuilder.Rgba(0.4f, 0.4f, 0.42f), 0.5f, 0.7f);
                mb.Box(new Vector3(s * 3.45f, 11.1f, 0f), new Vector3(0.8f, 0.18f, 0.35f));
                Paint(mb, MeshBuilder.Rgba(1f, 0.86f, 0.62f), 0.5f, 0f, Emit.WarmLamp);
                QuadDown(mb, Mathf.Min(s * 3.1f, s * 3.8f), Mathf.Max(s * 3.1f, s * 3.8f), -0.14f, 0.14f, 11.0f);
                Paint(mb, MeshBuilder.Rgba(0.55f, 0.56f, 0.57f), 0.5f, 0.7f);
            }
        }

        public static void Bench(MeshBuilder mb)
        {
            Paint(mb, MeshBuilder.Rgba(0.42f, 0.28f, 0.17f), 0.35f);
            mb.Box(new Vector3(0f, 0.45f, 0f), new Vector3(1.8f, 0.06f, 0.45f));
            mb.Box(new Vector3(0f, 0.75f, -0.2f), new Vector3(1.8f, 0.4f, 0.05f));
            Paint(mb, MeshBuilder.Rgba(0.15f, 0.15f, 0.16f), 0.5f, 0.8f);
            mb.Box(new Vector3(-0.8f, 0.22f, 0f), new Vector3(0.06f, 0.44f, 0.4f));
            mb.Box(new Vector3(0.8f, 0.22f, 0f), new Vector3(0.06f, 0.44f, 0.4f));
        }

        public static void Pool(MeshBuilder mb, Vector2 size)
        {
            float hx = size.x * 0.5f, hz = size.y * 0.5f, rim = 0.45f;
            Paint(mb, MeshBuilder.Rgba(0.86f, 0.84f, 0.8f), 0.3f);
            mb.Box(new Vector3(0f, 0.1f, hz + rim * 0.5f), new Vector3(size.x + rim * 2f, 0.2f, rim));
            mb.Box(new Vector3(0f, 0.1f, -hz - rim * 0.5f), new Vector3(size.x + rim * 2f, 0.2f, rim));
            mb.Box(new Vector3(hx + rim * 0.5f, 0.1f, 0f), new Vector3(rim, 0.2f, size.y));
            mb.Box(new Vector3(-hx - rim * 0.5f, 0.1f, 0f), new Vector3(rim, 0.2f, size.y));
            Paint(mb, MeshBuilder.Rgba(0.18f, 0.72f, 0.86f), 0.97f, 0f, Emit.Water);
            mb.Quad(new Vector3(-hx, 0.14f, -hz), new Vector3(-hx, 0.14f, hz), new Vector3(hx, 0.14f, hz), new Vector3(hx, 0.14f, -hz),
                new Vector2(-hx, -hz), new Vector2(-hx, hz), new Vector2(hx, hz), new Vector2(hx, -hz));
        }

        public static void Fountain(MeshBuilder mb, float scale)
        {
            Paint(mb, MeshBuilder.Rgba(0.82f, 0.8f, 0.76f), 0.35f);
            mb.Cylinder(Vector3.zero, 4.2f * scale, 4.2f * scale, 0.6f, 16, false);
            mb.Cylinder(new Vector3(0f, 0f, 0f), 0.5f * scale, 0.35f * scale, 2.4f * scale, 8, true);
            mb.Cylinder(new Vector3(0f, 1.6f * scale, 0f), 1.4f * scale, 1.1f * scale, 0.25f, 10, true);
            Paint(mb, MeshBuilder.Rgba(0.2f, 0.62f, 0.72f), 0.97f, 0f, Emit.Water);
            mb.Disc(new Vector3(0f, 0.5f, 0f), 3.9f * scale, 16, true);
        }

        public static void Tank(MeshBuilder mb, float scale, float seed)
        {
            float r = (6f + seed * 3f) * scale, h = (10f + seed * 6f) * scale;
            Paint(mb, seed > 0.5f ? MeshBuilder.Rgba(0.88f, 0.88f, 0.86f) : MeshBuilder.Rgba(0.62f, 0.64f, 0.66f), 0.55f, 0.4f);
            mb.Cylinder(Vector3.zero, r, r, h, 16, false);
            mb.Cylinder(new Vector3(0f, h, 0f), r, r * 0.15f, r * 0.25f, 16, true);
            Paint(mb, MeshBuilder.Rgba(0.3f, 0.3f, 0.3f), 0.4f, 0.8f);
            mb.Beam(new Vector3(r + 0.1f, 0f, 0f), new Vector3(r + 0.1f, h, 0f), 0.6f, 0.15f);
        }

        public static void Stack(MeshBuilder mb, float scale)
        {
            float h = 40f * scale;
            int bands = 6;
            for (int i = 0; i < bands; i++)
            {
                float t0 = i / (float)bands, t1 = (i + 1f) / bands;
                Paint(mb, (i % 2 == 0) ? MeshBuilder.Rgba(0.75f, 0.14f, 0.1f) : MeshBuilder.Rgba(0.92f, 0.92f, 0.9f), 0.35f);
                mb.Cylinder(new Vector3(0f, h * t0, 0f), Mathf.Lerp(2f, 1.2f, t0) * scale, Mathf.Lerp(2f, 1.2f, t1) * scale, h * (t1 - t0), 10, i == bands - 1);
            }
            Paint(mb, MeshBuilder.Rgba(1f, 0.1f, 0.05f), 0.5f, 0f, Emit.Aviation);
            mb.Box(new Vector3(0f, h + 0.3f, 0f), new Vector3(0.5f, 0.5f, 0.5f));
        }

        /// <summary>Ship-to-shore gantry crane. Boom reaches over the water along local +X.</summary>
        public static void Crane(MeshBuilder mb, Color32 color, bool detailed)
        {
            float legH = 46f, spanX = 30f, spanZ = 18f;
            Paint(mb, color, 0.45f, 0.4f);
            for (int ix = 0; ix < 2; ix++)
            {
                for (int iz = 0; iz < 2; iz++)
                {
                    float x = (ix - 0.5f) * spanX, z = (iz - 0.5f) * spanZ;
                    mb.Beam(new Vector3(x, 0f, z), new Vector3(x, legH, z), 1.4f, 1.4f);
                }
                if (detailed)
                {
                    float x = (ix - 0.5f) * spanX;
                    mb.Beam(new Vector3(x, 12f, -spanZ * 0.5f), new Vector3(x, 12f, spanZ * 0.5f), 1f, 1.2f);
                    mb.Beam(new Vector3(x, 2f, -spanZ * 0.5f), new Vector3(x, legH - 4f, spanZ * 0.5f), 0.6f, 0.6f);
                }
            }
            for (int iz = 0; iz < 2; iz++)
            {
                float z = (iz - 0.5f) * spanZ;
                mb.Beam(new Vector3(-spanX * 0.5f - 22f, legH + 1.5f, z), new Vector3(spanX * 0.5f + 58f, legH + 1.5f, z), 1.8f, 3f);
            }
            mb.Box(new Vector3(-spanX * 0.5f - 12f, legH + 5f, 0f), new Vector3(16f, 6f, spanZ + 2f));
            Paint(mb, MeshBuilder.Rgba(0.9f, 0.9f, 0.88f), 0.4f, 0.2f);
            mb.Box(new Vector3(0f, legH + 4.5f, 0f), new Vector3(8f, 5f, 6f));
            if (detailed)
            {
                Paint(mb, color, 0.45f, 0.4f);
                mb.Beam(new Vector3(-spanX * 0.5f, legH + 14f, 0f), new Vector3(spanX * 0.5f + 58f, legH + 3f, -spanZ * 0.5f), 0.4f, 0.4f);
                mb.Beam(new Vector3(-spanX * 0.5f, legH + 14f, 0f), new Vector3(spanX * 0.5f + 58f, legH + 3f, spanZ * 0.5f), 0.4f, 0.4f);
                mb.Beam(new Vector3(-spanX * 0.5f, legH + 2f, 0f), new Vector3(-spanX * 0.5f, legH + 15f, 0f), 1.2f, 1.2f);
            }
            Paint(mb, MeshBuilder.Rgba(1f, 0.1f, 0.05f), 0.5f, 0f, Emit.Aviation);
            mb.Box(new Vector3(spanX * 0.5f + 57f, legH + 3.5f, 0f), new Vector3(0.6f, 0.6f, 0.6f));
        }

        /// <summary>Parked twin-engine airliner, nose towards local +Z.</summary>
        public static void Plane(MeshBuilder mb, float seed)
        {
            float len = 38f, r = 2f;
            Color32 white = MeshBuilder.Rgba(0.95f, 0.95f, 0.96f);
            Color32 livery = seed > 0.66f ? MeshBuilder.Rgba(0.1f, 0.3f, 0.7f) : (seed > 0.33f ? MeshBuilder.Rgba(0.75f, 0.12f, 0.15f) : MeshBuilder.Rgba(0.1f, 0.55f, 0.55f));
            Paint(mb, white, 0.75f, 0.2f);
            TmpPts.Clear();
            TmpRad.Clear();
            float[] zs = { -len * 0.5f, -len * 0.42f, -len * 0.3f, len * 0.35f, len * 0.45f, len * 0.5f };
            float[] rs = { 0.25f, r * 0.75f, r, r, r * 0.8f, 0.3f };
            for (int i = 0; i < zs.Length; i++)
            {
                TmpPts.Add(new Vector3(0f, 3.2f + (i == 0 ? 1.2f : (i == 1 ? 0.6f : 0f)), zs[i]));
                TmpRad.Add(rs[i]);
            }
            mb.Tube(TmpPts, TmpRad, 10);
            Paint(mb, livery, 0.75f, 0.2f);
            mb.Box(new Vector3(0f, 3.0f, 0f), new Vector3(r * 2.02f, 0.35f, len * 0.6f));
            Paint(mb, MeshBuilder.Rgba(0.8f, 0.82f, 0.85f), 0.7f, 0.5f);
            for (int s = -1; s <= 1; s += 2)
            {
                mb.Quad(new Vector3(s * 1.5f, 2.6f, 3f), new Vector3(s * 17f, 3.4f, -5f), new Vector3(s * 17f, 3.4f, -7.5f), new Vector3(s * 1.5f, 2.6f, -4f));
                mb.Quad(new Vector3(s * 1.5f, 2.6f, -4f), new Vector3(s * 17f, 3.4f, -7.5f), new Vector3(s * 17f, 3.4f, -5f), new Vector3(s * 1.5f, 2.6f, 3f));
                Paint(mb, MeshBuilder.Rgba(0.75f, 0.76f, 0.78f), 0.6f, 0.6f);
                mb.Cylinder(new Vector3(s * 6f, 1.6f, -0.5f), 1f, 1f, 0.1f, 8, false);
                TmpPts.Clear(); TmpRad.Clear();
                TmpPts.Add(new Vector3(s * 6f, 1.7f, 2.5f)); TmpRad.Add(1.05f);
                TmpPts.Add(new Vector3(s * 6f, 1.7f, -1.5f)); TmpRad.Add(0.95f);
                mb.Tube(TmpPts, TmpRad, 8);
                Paint(mb, livery, 0.75f, 0.2f);
                mb.Quad(new Vector3(s * 0.4f, 4.4f, -len * 0.44f), new Vector3(s * 6.5f, 4.9f, -len * 0.5f), new Vector3(s * 6.5f, 4.9f, -len * 0.5f - 2.2f), new Vector3(s * 0.4f, 4.4f, -len * 0.5f + 0.2f));
                mb.Quad(new Vector3(s * 0.4f, 4.4f, -len * 0.5f + 0.2f), new Vector3(s * 6.5f, 4.9f, -len * 0.5f - 2.2f), new Vector3(s * 6.5f, 4.9f, -len * 0.5f), new Vector3(s * 0.4f, 4.4f, -len * 0.44f));
                Paint(mb, MeshBuilder.Rgba(0.8f, 0.82f, 0.85f), 0.7f, 0.5f);
            }
            Paint(mb, livery, 0.75f, 0.2f);
            mb.Box(new Vector3(0f, 7.6f, -len * 0.44f), new Vector3(0.35f, 6.5f, 5f));
            Paint(mb, MeshBuilder.Rgba(0.05f, 0.05f, 0.06f), 0.9f);
            mb.Box(new Vector3(0f, 3.75f, len * 0.43f), new Vector3(1.9f, 0.45f, 1.2f));
            Paint(mb, MeshBuilder.Rgba(0.1f, 0.1f, 0.1f), 0.3f);
            mb.Beam(new Vector3(0f, 0f, len * 0.38f), new Vector3(0f, 2f, len * 0.38f), 0.3f, 0.3f);
            mb.Beam(new Vector3(-2.8f, 0f, -2f), new Vector3(-2.4f, 2.2f, -2f), 0.35f, 0.35f);
            mb.Beam(new Vector3(2.8f, 0f, -2f), new Vector3(2.4f, 2.2f, -2f), 0.35f, 0.35f);
        }

        public static void ControlTower(MeshBuilder mb)
        {
            Paint(mb, MeshBuilder.Rgba(0.82f, 0.82f, 0.8f), 0.4f);
            mb.Cylinder(Vector3.zero, 4.5f, 3.5f, 40f, 12, false);
            mb.Cylinder(new Vector3(0f, 40f, 0f), 5.5f, 7f, 1.5f, 12, false);
            Paint(mb, MeshBuilder.Rgba(0.08f, 0.12f, 0.14f), 0.95f, 0.3f, Emit.None);
            mb.Cylinder(new Vector3(0f, 41.5f, 0f), 7f, 7.6f, 5f, 12, false);
            Paint(mb, MeshBuilder.Rgba(0.82f, 0.82f, 0.8f), 0.4f);
            mb.Cylinder(new Vector3(0f, 46.5f, 0f), 7.8f, 2f, 2f, 12, true);
            Paint(mb, MeshBuilder.Rgba(1f, 0.1f, 0.05f), 0.5f, 0f, Emit.Aviation);
            mb.Box(new Vector3(0f, 49f, 0f), new Vector3(0.6f, 0.6f, 0.6f));
        }

        public static void Lifeguard(MeshBuilder mb, Color32 color)
        {
            Paint(mb, MeshBuilder.Rgba(0.85f, 0.84f, 0.8f), 0.3f);
            for (int ix = -1; ix <= 1; ix += 2)
                for (int iz = -1; iz <= 1; iz += 2)
                    mb.Beam(new Vector3(ix * 1.2f, 0f, iz * 1.2f), new Vector3(ix * 1.2f, 2.2f, iz * 1.2f), 0.18f, 0.18f);
            mb.Box(new Vector3(0f, 2.3f, 0f), new Vector3(3.4f, 0.2f, 3.4f));
            Paint(mb, color, 0.35f);
            mb.Box(new Vector3(0f, 3.45f, 0.2f), new Vector3(2.6f, 2.1f, 2.4f));
            Paint(mb, MeshBuilder.Rgba(0.08f, 0.1f, 0.12f), 0.9f);
            mb.Box(new Vector3(0f, 3.7f, 1.41f), new Vector3(2.0f, 0.9f, 0.02f));
            Paint(mb, MeshBuilder.Rgba(0.95f, 0.3f, 0.35f), 0.35f);
            mb.Box(new Vector3(0f, 4.65f, 0.2f), new Vector3(3.2f, 0.3f, 3f));
            Paint(mb, MeshBuilder.Rgba(0.85f, 0.84f, 0.8f), 0.3f);
            mb.Beam(new Vector3(0f, 2.3f, -1.7f), new Vector3(0f, 0f, -4.5f), 1f, 0.12f);
        }

        public static void Umbrella(MeshBuilder mb, Color32 color)
        {
            Paint(mb, MeshBuilder.Rgba(0.9f, 0.9f, 0.88f), 0.4f, 0.5f);
            mb.Cylinder(Vector3.zero, 0.04f, 0.04f, 2.3f, 4, false);
            Paint(mb, color, 0.3f);
            mb.Cylinder(new Vector3(0f, 1.9f, 0f), 1.3f, 0.05f, 0.45f, 8, false);
            mb.Disc(new Vector3(0f, 1.9f, 0f), 1.3f, 8, false);
            Paint(mb, MeshBuilder.Rgba(0.96f, 0.96f, 0.94f), 0.3f);
            mb.Box(new Vector3(0.9f, 0.25f, 0.2f), new Vector3(0.65f, 0.12f, 1.8f));
            mb.Box(new Vector3(-0.9f, 0.25f, 0.2f), new Vector3(0.65f, 0.12f, 1.8f));
        }

        public static void Billboard(MeshBuilder mb, float width, float height, Color32 ad)
        {
            Paint(mb, MeshBuilder.Rgba(0.2f, 0.2f, 0.21f), 0.4f, 0.7f);
            mb.Beam(new Vector3(-width * 0.3f, 0f, 0.3f), new Vector3(-width * 0.3f, 2.5f, 0.3f), 0.25f, 0.25f);
            mb.Beam(new Vector3(width * 0.3f, 0f, 0.3f), new Vector3(width * 0.3f, 2.5f, 0.3f), 0.25f, 0.25f);
            mb.Box(new Vector3(0f, 2.5f + height * 0.5f, 0.35f), new Vector3(width + 0.3f, height + 0.3f, 0.3f));
            Paint(mb, ad, 0.4f, 0f, Emit.Screen);
            mb.Quad(new Vector3(-width * 0.5f, 2.5f, 0.18f), new Vector3(-width * 0.5f, 2.5f + height, 0.18f), new Vector3(width * 0.5f, 2.5f + height, 0.18f), new Vector3(width * 0.5f, 2.5f, 0.18f),
                new Vector2(0f, 0f), new Vector2(0f, 1f), new Vector2(1f, 1f), new Vector2(1f, 0f));
        }

        // ------------------------------------------------------------------ vehicles

        public enum CarBody
        {
            Sedan,
            Coupe,
            Suv,
            Pickup,
            Van,
            Taxi,
            Police,
            Bus,
        }

        private struct CarDims
        {
            public float L, W, H, Clear, Belt, Wheel, CabRear, CabFront, RoofRear, RoofFront;
        }

        private static CarDims Dims(CarBody body)
        {
            switch (body)
            {
                case CarBody.Coupe: return new CarDims { L = 4.5f, W = 1.95f, H = 1.22f, Clear = 0.22f, Belt = 0.78f, Wheel = 0.34f, CabRear = -1.25f, CabFront = 0.55f, RoofRear = -0.75f, RoofFront = -0.05f };
                case CarBody.Suv: return new CarDims { L = 4.9f, W = 2.0f, H = 1.82f, Clear = 0.36f, Belt = 1.08f, Wheel = 0.4f, CabRear = -2.2f, CabFront = 0.8f, RoofRear = -2.15f, RoofFront = 0.15f };
                case CarBody.Pickup: return new CarDims { L = 5.5f, W = 2.02f, H = 1.86f, Clear = 0.38f, Belt = 1.1f, Wheel = 0.41f, CabRear = -0.6f, CabFront = 1.0f, RoofRear = -0.55f, RoofFront = 0.35f };
                case CarBody.Van: return new CarDims { L = 5.3f, W = 2.02f, H = 2.25f, Clear = 0.3f, Belt = 1.1f, Wheel = 0.36f, CabRear = -2.6f, CabFront = 1.4f, RoofRear = -2.6f, RoofFront = 0.95f };
                case CarBody.Bus: return new CarDims { L = 12f, W = 2.55f, H = 3.15f, Clear = 0.35f, Belt = 1.25f, Wheel = 0.5f, CabRear = -5.95f, CabFront = 5.95f, RoofRear = -5.95f, RoofFront = 5.8f };
                default: return new CarDims { L = 4.75f, W = 1.86f, H = 1.45f, Clear = 0.26f, Belt = 0.9f, Wheel = 0.34f, CabRear = -1.45f, CabFront = 0.75f, RoofRear = -1.0f, RoofFront = 0.15f };
            }
        }

        public static Vector3 CarSize(CarBody body)
        {
            var d = Dims(body);
            return new Vector3(d.W, d.H, d.L);
        }

        /// <summary>Car facing local +Z, wheels resting on y = 0.</summary>
        public static void Car(MeshBuilder mb, CarBody body, Color32 paint, bool detailed)
        {
            var d = Dims(body);
            float hl = d.L * 0.5f, hw = d.W * 0.5f;
            Color32 glass = MeshBuilder.Rgba(0.03f, 0.045f, 0.06f);
            Color32 trim = MeshBuilder.Rgba(0.05f, 0.05f, 0.055f);
            Color32 sidePaint = paint;
            if (body == CarBody.Police)
            {
                paint = MeshBuilder.Rgba(0.04f, 0.045f, 0.06f);
                sidePaint = MeshBuilder.Rgba(0.93f, 0.93f, 0.93f);
            }
            else if (body == CarBody.Taxi)
            {
                paint = sidePaint = MeshBuilder.Rgba(0.98f, 0.76f, 0.08f);
            }

            // Lower body: octagonal prism (chamfered corners) with sloped nose/tail.
            float ch = Mathf.Min(0.35f, hw * 0.35f);
            float y0 = d.Clear, y1 = d.Belt;
            Vector2[] bottom =
            {
                new Vector2(-hw + ch, -hl), new Vector2(hw - ch, -hl), new Vector2(hw, -hl + ch), new Vector2(hw, hl - ch),
                new Vector2(hw - ch, hl), new Vector2(-hw + ch, hl), new Vector2(-hw, hl - ch), new Vector2(-hw, -hl + ch),
            };
            var top = new Vector2[8];
            for (int i = 0; i < 8; i++)
            {
                Vector2 p = bottom[i];
                float nose = p.y > 0f ? 0.14f : 0.08f;
                top[i] = new Vector2(p.x * 0.975f, p.y - Mathf.Sign(p.y) * (Mathf.Abs(p.y) >= hl - 0.01f ? nose : nose * 0.6f));
            }
            for (int i = 0; i < 8; i++)
            {
                int j = (i + 1) % 8;
                // Footprint is counter-clockwise (seen from above), so each wall faces outward.
                bool side = i == 2 || i == 6;
                Paint(mb, side ? sidePaint : paint, 0.86f, 0.45f);
                mb.Quad(new Vector3(bottom[i].x, y0, bottom[i].y), new Vector3(top[i].x, y1, top[i].y), new Vector3(top[j].x, y1, top[j].y), new Vector3(bottom[j].x, y0, bottom[j].y));
            }
            Paint(mb, paint, 0.86f, 0.45f);
            for (int i = 1; i < 7; i++)
            {
                // Top cap fan (hood / trunk / roof under cabin).
                mb.Triangle(new Vector3(top[0].x, y1, top[0].y), new Vector3(top[i + 1].x, y1, top[i + 1].y), new Vector3(top[i].x, y1, top[i].y));
            }
            Paint(mb, trim, 0.2f);
            mb.Box(new Vector3(0f, y0 + 0.02f, 0f), new Vector3(d.W * 0.9f, 0.06f, d.L * 0.92f));

            // Cabin / greenhouse.
            float cw0 = hw - 0.09f, cw1 = hw - (body == CarBody.Bus || body == CarBody.Van ? 0.1f : 0.24f);
            Vector3 bl = new Vector3(-cw0, y1, d.CabRear), br = new Vector3(cw0, y1, d.CabRear), fl = new Vector3(-cw0, y1, d.CabFront), fr = new Vector3(cw0, y1, d.CabFront);
            Vector3 rbl = new Vector3(-cw1, d.H, d.RoofRear), rbr = new Vector3(cw1, d.H, d.RoofRear), rfl = new Vector3(-cw1, d.H, d.RoofFront), rfr = new Vector3(cw1, d.H, d.RoofFront);
            Paint(mb, glass, 0.96f, 0.1f);
            mb.Quad(fr, rfr, rfl, fl); // windshield (faces +Z/up)
            mb.Quad(bl, rbl, rbr, br); // rear window (faces -Z/up)
            if (body == CarBody.Bus)
            {
                Vector3 lr = new Vector3(-cw0, y1 + 0.25f, d.CabRear), lf = new Vector3(-cw0, y1 + 0.25f, d.CabFront);
                Vector3 rr = new Vector3(cw0, y1 + 0.25f, d.CabRear), rf = new Vector3(cw0, y1 + 0.25f, d.CabFront);
                Paint(mb, sidePaint, 0.8f, 0.3f);
                mb.Quad(fl, lf, lr, bl);
                mb.Quad(br, rr, rf, fr);
                Paint(mb, glass, 0.96f, 0.1f);
                mb.Quad(lf, rfl, rbl, lr);
                mb.Quad(rr, rbr, rfr, rf);
            }
            else
            {
                // Side windows split by a painted B-pillar. Left side is wound front->rear, right side rear->front.
                float midB = Mathf.Lerp(d.CabRear, d.CabFront, 0.48f), midT = Mathf.Lerp(d.RoofRear, d.RoofFront, 0.48f);
                for (int s = -1; s <= 1; s += 2)
                {
                    float xb = s * cw0, xt = s * cw1;
                    Vector3 b0 = new Vector3(xb, y1, d.CabRear), b1 = new Vector3(xb, y1, midB - 0.08f), b2 = new Vector3(xb, y1, midB + 0.08f), b3 = new Vector3(xb, y1, d.CabFront);
                    Vector3 t0 = new Vector3(xt, d.H, d.RoofRear), t1 = new Vector3(xt, d.H, midT - 0.08f), t2 = new Vector3(xt, d.H, midT + 0.08f), t3 = new Vector3(xt, d.H, d.RoofFront);
                    if (s > 0)
                    {
                        Paint(mb, glass, 0.96f, 0.1f);
                        mb.Quad(b0, t0, t1, b1);
                        mb.Quad(b2, t2, t3, b3);
                        Paint(mb, sidePaint, 0.86f, 0.45f);
                        mb.Quad(b1, t1, t2, b2);
                    }
                    else
                    {
                        Paint(mb, glass, 0.96f, 0.1f);
                        mb.Quad(b1, t1, t0, b0);
                        mb.Quad(b3, t3, t2, b2);
                        Paint(mb, sidePaint, 0.86f, 0.45f);
                        mb.Quad(b2, t2, t1, b1);
                    }
                }
            }
            Paint(mb, paint, 0.86f, 0.45f);
            mb.Quad(rbl, rfl, rfr, rbr); // roof

            if (body == CarBody.Pickup)
            {
                Paint(mb, sidePaint, 0.8f, 0.4f);
                float bedTop = y1 + 0.42f;
                mb.Box(new Vector3(-hw + 0.06f, (y1 + bedTop) * 0.5f, (d.CabRear - hl) * 0.5f), new Vector3(0.1f, bedTop - y1, d.CabRear + hl - 0.1f));
                mb.Box(new Vector3(hw - 0.06f, (y1 + bedTop) * 0.5f, (d.CabRear - hl) * 0.5f), new Vector3(0.1f, bedTop - y1, d.CabRear + hl - 0.1f));
                mb.Box(new Vector3(0f, (y1 + bedTop) * 0.5f, -hl + 0.12f), new Vector3(d.W - 0.1f, bedTop - y1, 0.1f));
            }

            // Wheels.
            float wb = body == CarBody.Bus ? 3.9f : d.L * 0.31f;
            float wx = hw - 0.14f;
            int segs = detailed ? 12 : 6;
            float[] axles = body == CarBody.Bus ? new[] { wb + 0.5f, -wb } : new[] { wb, -wb };
            foreach (float az in axles)
            {
                for (int s = -1; s <= 1; s += 2)
                {
                    Paint(mb, MeshBuilder.Rgba(0.035f, 0.035f, 0.04f), 0.2f);
                    mb.CylinderX(new Vector3(s * wx, d.Wheel, az), d.Wheel, 0.26f, segs);
                    if (detailed)
                    {
                        Paint(mb, MeshBuilder.Rgba(0.72f, 0.73f, 0.75f), 0.75f, 0.9f);
                        mb.CylinderX(new Vector3(s * (wx + 0.11f), d.Wheel, az), d.Wheel * 0.6f, 0.06f, 8);
                    }
                }
            }

            // Lights, grille, bumpers.
            float lightY = y1 - 0.16f;
            float frontZ = hl - 0.07f, rearZ = -hl + 0.05f;
            Paint(mb, MeshBuilder.Rgba(1f, 0.97f, 0.9f), 0.9f, 0f, Emit.Headlight);
            mb.Box(new Vector3(-hw * 0.68f, lightY, frontZ), new Vector3(0.38f, 0.12f, 0.06f));
            mb.Box(new Vector3(hw * 0.68f, lightY, frontZ), new Vector3(0.38f, 0.12f, 0.06f));
            Paint(mb, MeshBuilder.Rgba(1f, 0.08f, 0.1f), 0.9f, 0f, Emit.Taillight);
            mb.Box(new Vector3(-hw * 0.72f, lightY, rearZ), new Vector3(0.34f, 0.12f, 0.05f));
            mb.Box(new Vector3(hw * 0.72f, lightY, rearZ), new Vector3(0.34f, 0.12f, 0.05f));
            Paint(mb, trim, 0.3f, 0.2f);
            mb.Box(new Vector3(0f, d.Clear + 0.16f, hl - 0.02f), new Vector3(d.W * 0.92f, 0.2f, 0.1f));
            mb.Box(new Vector3(0f, d.Clear + 0.16f, -hl + 0.02f), new Vector3(d.W * 0.92f, 0.2f, 0.1f));
            if (detailed && body != CarBody.Bus)
            {
                mb.Box(new Vector3(0f, lightY - 0.03f, hl - 0.05f), new Vector3(d.W * 0.36f, 0.16f, 0.06f));
                Paint(mb, paint, 0.86f, 0.45f);
                mb.Box(new Vector3(-hw - 0.08f, y1 + 0.1f, d.CabFront - 0.15f), new Vector3(0.16f, 0.1f, 0.12f));
                mb.Box(new Vector3(hw + 0.08f, y1 + 0.1f, d.CabFront - 0.15f), new Vector3(0.16f, 0.1f, 0.12f));
            }

            if (body == CarBody.Taxi)
            {
                Paint(mb, MeshBuilder.Rgba(1f, 0.9f, 0.55f), 0.6f, 0f, Emit.WarmLamp);
                mb.Box(new Vector3(0f, d.H + 0.12f, (d.RoofRear + d.RoofFront) * 0.5f), new Vector3(0.7f, 0.22f, 0.24f));
            }
            else if (body == CarBody.Police)
            {
                Paint(mb, MeshBuilder.Rgba(1f, 0.1f, 0.12f), 0.6f, 0f, Emit.Police);
                mb.Box(new Vector3(-0.35f, d.H + 0.08f, (d.RoofRear + d.RoofFront) * 0.5f), new Vector3(0.62f, 0.14f, 0.22f));
                Paint(mb, MeshBuilder.Rgba(0.1f, 0.3f, 1f), 0.6f, 0f, Emit.Police);
                mb.Box(new Vector3(0.35f, d.H + 0.08f, (d.RoofRear + d.RoofFront) * 0.5f), new Vector3(0.62f, 0.14f, 0.22f));
            }
            else if (body == CarBody.Bus)
            {
                Paint(mb, MeshBuilder.Rgba(1f, 0.7f, 0.2f), 0.6f, 0f, Emit.WarmLamp);
                mb.Box(new Vector3(0f, d.H - 0.3f, hl + 0.01f), new Vector3(1.6f, 0.3f, 0.04f));
            }
        }
    }
}
