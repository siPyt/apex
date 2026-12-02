using System.Collections.Generic;
using UnityEngine;

namespace Apex
{
    public enum Zone : byte
    {
        Water,
        Beach,
        Downtown,
        Midtown,
        ArtDeco,
        Resort,
        Suburb,
        Estate,
        Industrial,
        Port,
        Park,
        Airport,
        Keys,
        Wetland,
        Wild,
    }

    public enum DeckKind : byte
    {
        Highway,
        Causeway,
        GradeRoad,
        Runway,
        Taxiway,
        KeysBridge,
    }

    /// <summary>Elevated/strip road: polyline whose points carry the deck surface height in y.</summary>
    public sealed class Deck
    {
        public DeckKind Kind;
        public Vector3[] Points;
        public float HalfWidth;
        public int LanesPerSide;
        public bool Pillars;
        public bool Barriers;
        public float[] Cumulative; // distance along the polyline at each point

        public float Length => Cumulative[Cumulative.Length - 1];

        public void Finish()
        {
            Cumulative = new float[Points.Length];
            for (int i = 1; i < Points.Length; i++)
            {
                Vector2 a = new Vector2(Points[i - 1].x, Points[i - 1].z), b = new Vector2(Points[i].x, Points[i].z);
                Cumulative[i] = Cumulative[i - 1] + Vector2.Distance(a, b);
            }
        }

        /// <summary>Position, surface height and horizontal tangent at distance s along the deck.</summary>
        public Vector3 Sample(float s, out Vector3 tangent)
        {
            s = Mathf.Clamp(s, 0f, Length);
            int i = 1;
            while (i < Points.Length - 1 && Cumulative[i] < s) i++;
            float segLen = Mathf.Max(1e-4f, Cumulative[i] - Cumulative[i - 1]);
            float t = Mathf.Clamp01((s - Cumulative[i - 1]) / segLen);
            Vector3 a = Points[i - 1], b = Points[i];
            Vector3 d = b - a;
            tangent = new Vector3(d.x, 0f, d.z).normalized;
            float smooth = t * t * (3f - 2f * t);
            Vector3 p = Vector3.Lerp(a, b, t);
            p.y = Mathf.Lerp(a.y, b.y, smooth);
            return p;
        }
    }

    /// <summary>
    /// The Leonida map: coastline, districts, terrain height, street grid and elevated decks.
    /// +X is east, +Z is north. Sea level is y = 0, city streets are at <see cref="LandY"/>.
    /// Everything is analytic + deterministic so any device rebuilds the identical world.
    /// </summary>
    public static class WorldMap
    {
        public const float MapHalf = 5000f;
        public const float FarHalf = 12800f;
        public const float Grid = 100f;
        public const float LandY = 0.8f;
        public const float CurbHeight = 0.15f;
        public const float SidewalkY = LandY + CurbHeight;

        public static readonly Vector2 DowntownCenter = new Vector2(1650f, 50f);

        /// <summary>
        /// East shoulder of Ocean Drive looking north: traffic on the left with the art-deco hotels beyond,
        /// the beach and the Atlantic on the right, clear of lamp posts and palms.
        /// </summary>
        public static readonly Vector3 SpawnPoint = new Vector3(3209.5f, LandY, 30f);

        public static readonly List<Deck> Decks = new List<Deck>();
        private static readonly Dictionary<long, List<int>> DeckCells = new Dictionary<long, List<int>>();
        private const float DeckCell = 200f;

        private static readonly Vector3[] KeyIslands;

        static WorldMap()
        {
            // Florida Keys-style chain south-west of the mainland.
            KeyIslands = new Vector3[11];
            for (int k = 0; k < KeyIslands.Length; k++)
            {
                float x = 1450f - k * 600f;
                float z = -4320f - 140f * Mathf.Sin(k * 0.8f) - k * 30f;
                float r = 90f + 170f * ApexMath.Hash01(k, 77);
                if (k == 0) r = 120f;
                KeyIslands[k] = new Vector3(x, r, z);
            }
            BuildDecks();
        }

        // ------------------------------------------------------------------ coastline

        public static float MainlandEastCoast(float z) => 2150f + 55f * Mathf.Sin(z * 0.0021f + 0.4f) + 30f * Mathf.Sin(z * 0.0063f + 1.7f);
        public static float MainlandSouthCoast(float x) => -3350f + 70f * Mathf.Sin(x * 0.0016f + 0.8f) + 35f * Mathf.Sin(x * 0.0051f);
        public static float BarrierWest(float z) => 2650f + 18f * Mathf.Sin(z * 0.0031f);
        public static float BarrierEast(float z) => 3350f + 25f * Mathf.Sin(z * 0.0021f + 1f) + 10f * Mathf.Sin(z * 0.009f);
        public const float BarrierSouth = -3000f;
        public const float BarrierNorth = 3600f;
        public const float OceanDriveX = 3200f;

        private static float Dist(float x, float z, float cx, float cz)
        {
            float dx = x - cx, dz = z - cz;
            return Mathf.Sqrt(dx * dx + dz * dz);
        }

        /// <summary>Approximate signed distance to the shoreline in metres (&gt; 0 on land).</summary>
        public static float LandDistance(float x, float z)
        {
            float d = Mathf.Min(MainlandEastCoast(z) - x, z - MainlandSouthCoast(x));
            float island = Mathf.Min(Mathf.Min(x - BarrierWest(z), BarrierEast(z) - x), Mathf.Min(z - BarrierSouth, BarrierNorth - z));
            if (island > d) d = island;
            float star = 115f - Dist(x, z, 2420f, 300f);
            if (star > d) d = star;
            float fisher = 150f - Dist(x, z, 2430f, -1500f);
            if (fisher > d) d = fisher;
            for (int k = 0; k < KeyIslands.Length; k++)
            {
                float key = KeyIslands[k].y - Dist(x, z, KeyIslands[k].x, KeyIslands[k].z);
                if (key > d) d = key;
            }
            return d;
        }

        public static bool IsBarrierIsland(float x, float z) => x > 2500f && x < 3500f && z > BarrierSouth - 100f && z < BarrierNorth + 100f && LandDistance(x, z) > -5f && x > BarrierWest(z) - 40f;

        public static float WetlandFactor(float x, float z)
        {
            float edge = -2600f + 110f * Mathf.Sin(z * 0.0019f) + 60f * Mathf.Sin(z * 0.0071f + 2f);
            float w = ApexMath.SmoothStep(edge + 150f, edge - 150f, x);
            w *= ApexMath.SmoothStep(4300f, 3500f, z);
            return w;
        }

        public static float MountainFactor(float x, float z)
        {
            float edge = 3750f + 160f * Mathf.Sin(x * 0.0017f) + 70f * Mathf.Sin(x * 0.0061f + 1f);
            float m = ApexMath.SmoothStep(edge, edge + 900f, z);
            m *= ApexMath.SmoothStep(2600f, 1800f, x) * 0.85f + 0.15f;
            return z > edge ? m : 0f;
        }

        // ------------------------------------------------------------------ terrain

        public static float TerrainHeight(float x, float z)
        {
            float d = LandDistance(x, z);
            if (d < 0f)
            {
                return Mathf.Lerp(0.1f, -9f, ApexMath.SmoothStep(0f, 110f, -d));
            }

            float h = Mathf.Lerp(0.1f, LandY, ApexMath.SmoothStep(0f, 45f, d));
            float wet = WetlandFactor(x, z);
            if (wet > 0f)
            {
                float n = ApexMath.Fbm(x * 0.0035f, z * 0.0035f, 4, 17);
                float channel = Mathf.Abs(ApexMath.ValueNoise(x * 0.0021f, z * 0.0021f, 29) - 0.5f);
                float marsh = 0.22f + (n - 0.5f) * 1.6f - ApexMath.SmoothStep(0.07f, 0.0f, channel) * 0.9f;
                h = Mathf.Lerp(h, marsh, wet);
            }

            float m = MountainFactor(x, z);
            if (m > 0f)
            {
                float ridge = ApexMath.Ridge(x * 0.00042f + 3.1f, z * 0.00042f + 1.7f, 5, 3);
                float rolling = ApexMath.Fbm(x * 0.0011f, z * 0.0011f, 3, 9);
                h += m * (25f + 620f * ridge * ridge + 60f * rolling);
            }

            // West of the map: endless Grassrivers sawgrass & hammocks for the horizon.
            if (x < -MapHalf)
            {
                float far = ApexMath.SmoothStep(-MapHalf, -MapHalf - 1500f, x);
                h = Mathf.Lerp(h, 0.35f + ApexMath.Fbm(x * 0.002f, z * 0.002f, 3, 5) * 0.8f, far * (1f - m));
            }
            return h;
        }

        // ------------------------------------------------------------------ districts

        public static Zone GetZone(float x, float z)
        {
            float d = LandDistance(x, z);
            if (d < 0f) return Zone.Water;
            if (MountainFactor(x, z) > 0.2f) return Zone.Wild;
            if (WetlandFactor(x, z) > 0.5f) return Zone.Wetland;
            if (Mathf.Abs(x) > MapHalf + 200f || Mathf.Abs(z) > MapHalf + 200f) return Zone.Wild;

            if (x > 2500f && IsBarrierIsland(x, z))
            {
                if (x > OceanDriveX + 12f || d < 40f) return Zone.Beach;
                return Mathf.Abs(z) < 1500f ? Zone.ArtDeco : Zone.Resort;
            }
            if (Dist(x, z, 2420f, 300f) < 130f || Dist(x, z, 2430f, -1500f) < 165f) return d < 18f ? Zone.Beach : Zone.Estate;
            if (z < -3700f) return d < 30f ? Zone.Beach : Zone.Keys;
            if (d < 45f) return Zone.Beach;

            float jx = (ApexMath.ValueNoise(x * 0.004f, z * 0.004f, 41) - 0.5f) * 140f;
            float jz = (ApexMath.ValueNoise(x * 0.004f, z * 0.004f, 43) - 0.5f) * 140f;
            float nx = x + jx, nz = z + jz;

            if (x > -300f && x < 1700f && z < -2350f) return Zone.Airport;
            if (nx > 1250f && nz > -2250f && nz < -1200f) return Zone.Port;
            if ((nx > -2600f && nx < -1300f && nz < -1700f) || (nx > -300f && nx < 450f && nz > -2350f && nz < -1750f)) return Zone.Industrial;
            if (x > MainlandEastCoast(z) - 170f && z > -800f && z < 950f) return Zone.Park;
            if (nx > 1050f && nz > -850f && nz < 950f) return Zone.Downtown;
            if (nx > -700f && nx < -400f && nz > -300f && nz < 300f) return Zone.Park;

            Zone baseZone = (nx > -1100f && nz > -2350f && nz < 2600f) ? Zone.Midtown : Zone.Suburb;
            int bx = ApexMath.FloorToInt(x / Grid), bz = ApexMath.FloorToInt(z / Grid);
            if (ApexMath.Hash01(bx, bz, 5) < (baseZone == Zone.Midtown ? 0.045f : 0.06f)) return Zone.Park;
            return baseZone;
        }

        public static bool IsUrban(Zone z)
        {
            switch (z)
            {
                case Zone.Downtown:
                case Zone.Midtown:
                case Zone.ArtDeco:
                case Zone.Resort:
                case Zone.Suburb:
                case Zone.Industrial:
                case Zone.Port:
                case Zone.Park:
                    return true;
                default:
                    return false;
            }
        }

        public static bool IsPaved(Zone z)
        {
            switch (z)
            {
                case Zone.Downtown:
                case Zone.Midtown:
                case Zone.ArtDeco:
                case Zone.Resort:
                case Zone.Industrial:
                case Zone.Port:
                case Zone.Airport:
                    return true;
                default:
                    return false;
            }
        }

        /// <summary>Is the street grid present at this point (used for ground masks).</summary>
        public static bool GridAt(float x, float z)
        {
            if (LandDistance(x, z) < 48f) return false;
            return IsUrban(GetZone(x, z));
        }

        /// <summary>Arterials every 400 m (4 lines); index of grid line from coordinate.</summary>
        public static bool IsArterialLine(int lineIndex) => (lineIndex & 3) == 0;

        public static float RoadHalfWidth(int lineIndex) => IsArterialLine(lineIndex) ? 11f : 6.5f;
        public static float SidewalkWidth(int lineIndex) => IsArterialLine(lineIndex) ? 4f : 3.5f;

        /// <summary>
        /// Does the street exist along grid line <paramref name="lineIndex"/> between cross lines
        /// <paramref name="segIndex"/> and <paramref name="segIndex"/>+1? axis 0 = road runs along Z (constant x).
        /// </summary>
        public static bool RoadSegment(int axis, int lineIndex, int segIndex)
        {
            float line = lineIndex * Grid;
            float mid = (segIndex + 0.5f) * Grid;
            float x = axis == 0 ? line : mid;
            float z = axis == 0 ? mid : line;
            if (Mathf.Abs(x) > MapHalf || Mathf.Abs(z) > MapHalf) return false;
            float d = LandDistance(x, z);
            if (d < 50f) return false;
            // Both ends must be on land too, otherwise streets run into the bay.
            float ex0 = axis == 0 ? line : segIndex * Grid, ez0 = axis == 0 ? segIndex * Grid : line;
            float ex1 = axis == 0 ? line : (segIndex + 1) * Grid, ez1 = axis == 0 ? (segIndex + 1) * Grid : line;
            if (LandDistance(ex0, ez0) < 30f || LandDistance(ex1, ez1) < 30f) return false;
            Zone zone = GetZone(x, z);
            if (!IsUrban(zone)) return false;
            if (zone == Zone.Port && !IsArterialLine(lineIndex)) return false;
            return true;
        }

        public static bool IntersectionExists(int ix, int iz)
        {
            return RoadSegment(0, ix, iz) || RoadSegment(0, ix, iz - 1) || RoadSegment(1, iz, ix) || RoadSegment(1, iz, ix - 1);
        }

        /// <summary>Signal phase for an intersection (shared with the GPU so lamps match traffic).</summary>
        public const float SignalCycle = 26f;

        public static float SignalPhase(int ix, int iz, float time)
        {
            float offset = Frac(ix * 0.6180339f + iz * 0.4142135f) * SignalCycle;
            return Frac((time + offset) / SignalCycle);
        }

        /// <summary>0 = green, 1 = amber, 2 = red for traffic moving along <paramref name="axis"/> (0 = along Z).</summary>
        public static int SignalState(int ix, int iz, int axis, float time)
        {
            float p = SignalPhase(ix, iz, time);
            if (axis == 1) p = Frac(p + 0.5f);
            if (p < 0.43f) return 0;
            if (p < 0.5f) return 1;
            return 2;
        }

        public static float Frac(float v) => v - Mathf.Floor(v);

        // ------------------------------------------------------------------ decks

        private static void BuildDecks()
        {
            // I-95: elevated north-south interstate over the x = 600 street.
            AddDeck(DeckKind.Highway, 14f, 3, true, true,
                new Vector3(600f, LandY, -2300f), new Vector3(600f, 13f, -1950f), new Vector3(600f, 13f, 3150f), new Vector3(600f, LandY, 3550f));
            // Dolphin expressway: east-west over z = 1200, flying over I-95 and across the bay to Vice Beach.
            AddDeck(DeckKind.Highway, 13f, 3, true, true,
                new Vector3(-2500f, LandY, 1200f), new Vector3(-2150f, 19f, 1200f), new Vector3(2150f, 19f, 1200f), new Vector3(2560f, 19f, 1200f), new Vector3(2950f, LandY, 1200f));
            // Bay causeways (Venetian / MacArthur / Rickenbacker style).
            foreach (float cz in new[] { -1500f, 300f, 2600f })
            {
                float start = MainlandEastCoast(cz) - 70f;
                AddDeck(DeckKind.Causeway, 9f, 1, true, true,
                    new Vector3(start, LandY, cz), new Vector3(start + 90f, 4f, cz), new Vector3((start + 2700f) * 0.5f, 6.5f, cz), new Vector3(2610f, 4f, cz), new Vector3(2700f, LandY, cz));
            }
            // Tamiami-style trail through the Grassrivers.
            AddDeck(DeckKind.GradeRoad, 7f, 1, false, false,
                new Vector3(-2450f, LandY, 600f), new Vector3(-2700f, 1.5f, 600f), new Vector3(-12000f, 1.5f, 600f));
            // Overseas Highway hopping the Keys.
            var keys = new List<Vector3> { new Vector3(1500f, LandY, MainlandSouthCoast(1500f) + 60f), new Vector3(1500f, 5f, MainlandSouthCoast(1500f) - 80f) };
            for (int k = 0; k < KeyIslands.Length; k++) keys.Add(new Vector3(KeyIslands[k].x, 5f, KeyIslands[k].z));
            keys.Add(new Vector3(KeyIslands[KeyIslands.Length - 1].x - 2500f, 5f, KeyIslands[KeyIslands.Length - 1].z - 400f));
            AddDeck(DeckKind.KeysBridge, 7f, 1, true, true, keys.ToArray());
            // Vice City International: two runways and the apron taxiway.
            AddDeck(DeckKind.Runway, 30f, 0, false, false, new Vector3(-150f, LandY + 0.25f, -2700f), new Vector3(1550f, LandY + 0.25f, -2700f));
            AddDeck(DeckKind.Runway, 30f, 0, false, false, new Vector3(-150f, LandY + 0.25f, -3020f), new Vector3(1450f, LandY + 0.25f, -3020f));
            AddDeck(DeckKind.Taxiway, 12f, 0, false, false, new Vector3(-100f, LandY + 0.24f, -2860f), new Vector3(1500f, LandY + 0.24f, -2860f));
            AddDeck(DeckKind.Taxiway, 55f, 0, false, false, new Vector3(230f, LandY + 0.24f, -2560f), new Vector3(1170f, LandY + 0.24f, -2560f));
        }

        private static void AddDeck(DeckKind kind, float halfWidth, int lanes, bool pillars, bool barriers, params Vector3[] points)
        {
            // Deck ends that touch the street sit a few cm proud of it so the surfaces never z-fight.
            for (int i = 0; i < points.Length; i++)
                if (points[i].y <= LandY + 0.3f) points[i].y = Mathf.Max(points[i].y, LandY) + 0.14f;
            // Densify so the smooth height profile and per-tile meshing work on short segments.
            var dense = new List<Vector3>();
            for (int i = 0; i < points.Length - 1; i++)
            {
                Vector3 a = points[i], b = points[i + 1];
                float len = Vector2.Distance(new Vector2(a.x, a.z), new Vector2(b.x, b.z));
                int steps = Mathf.Max(1, Mathf.CeilToInt(len / 25f));
                for (int s = 0; s < steps; s++)
                {
                    float t = s / (float)steps;
                    float smooth = t * t * (3f - 2f * t);
                    Vector3 p = Vector3.Lerp(a, b, t);
                    p.y = Mathf.Lerp(a.y, b.y, smooth);
                    dense.Add(p);
                }
            }
            dense.Add(points[points.Length - 1]);
            var deck = new Deck { Kind = kind, Points = dense.ToArray(), HalfWidth = halfWidth, LanesPerSide = lanes, Pillars = pillars, Barriers = barriers };
            deck.Finish();
            int id = Decks.Count;
            Decks.Add(deck);
            for (int i = 0; i < deck.Points.Length - 1; i++)
            {
                Vector3 a = deck.Points[i], b = deck.Points[i + 1];
                float minX = Mathf.Min(a.x, b.x) - halfWidth, maxX = Mathf.Max(a.x, b.x) + halfWidth;
                float minZ = Mathf.Min(a.z, b.z) - halfWidth, maxZ = Mathf.Max(a.z, b.z) + halfWidth;
                for (int cx = ApexMath.FloorToInt(minX / DeckCell); cx <= ApexMath.FloorToInt(maxX / DeckCell); cx++)
                {
                    for (int cz = ApexMath.FloorToInt(minZ / DeckCell); cz <= ApexMath.FloorToInt(maxZ / DeckCell); cz++)
                    {
                        long key = CellKey(cx, cz);
                        if (!DeckCells.TryGetValue(key, out var list)) DeckCells[key] = list = new List<int>();
                        if (!list.Contains(id)) list.Add(id);
                    }
                }
            }
        }

        public static long CellKey(int x, int z) => ((long)x << 32) ^ (uint)z;

        /// <summary>Deck surface height under (x, z) closest to <paramref name="nearY"/>, or NaN.</summary>
        public static float DeckHeightAt(float x, float z, float nearY, out Deck hitDeck)
        {
            hitDeck = null;
            if (!DeckCells.TryGetValue(CellKey(ApexMath.FloorToInt(x / DeckCell), ApexMath.FloorToInt(z / DeckCell)), out var list)) return float.NaN;
            float best = float.NaN;
            float bestScore = float.MaxValue;
            for (int li = 0; li < list.Count; li++)
            {
                var deck = Decks[list[li]];
                var pts = deck.Points;
                for (int i = 0; i < pts.Length - 1; i++)
                {
                    Vector3 a = pts[i], b = pts[i + 1];
                    float abx = b.x - a.x, abz = b.z - a.z;
                    float len2 = abx * abx + abz * abz;
                    if (len2 < 1e-6f) continue;
                    float t = ((x - a.x) * abx + (z - a.z) * abz) / len2;
                    if (t < 0f || t > 1f) continue;
                    float px = a.x + abx * t - x, pz = a.z + abz * t - z;
                    if (px * px + pz * pz > deck.HalfWidth * deck.HalfWidth) continue;
                    float y = Mathf.Lerp(a.y, b.y, t);
                    float score = Mathf.Abs(y - nearY);
                    if (score < bestScore)
                    {
                        bestScore = score;
                        best = y;
                        hitDeck = deck;
                    }
                }
            }
            return best;
        }

        public static IReadOnlyList<int> DecksNear(float x, float z)
        {
            DeckCells.TryGetValue(CellKey(ApexMath.FloorToInt(x / DeckCell), ApexMath.FloorToInt(z / DeckCell)), out var list);
            return list;
        }
    }
}
