using System.Collections.Generic;
using UnityEngine;

namespace Apex
{
    /// <summary>Facade styles. Values are shared with ApexBuilding.shader (style table).</summary>
    public enum BStyle : byte
    {
        Glass = 0,
        Office = 1,
        Apartment = 2,
        ArtDeco = 3,
        House = 4,
        Warehouse = 5,
        Shop = 6,
        Hotel = 7,
        Parking = 8,
        Container = 9,
        Concrete = 10,
        Terminal = 11,
    }

    public enum RoofType : byte
    {
        Flat,
        Hip,
        None,
    }

    [System.Flags]
    public enum BFlags : ushort
    {
        None = 0,
        RoofDetails = 1,
        CrownLights = 2,
        Spire = 4,
        Billboard = 8,
        NeonFin = 16,
        WaterTank = 32,
        Garage = 64,
        Helipad = 128,
    }

    public struct BuildingBox
    {
        public float MinX, MinZ, MaxX, MaxZ, BaseY, TopY;
        public BStyle Style;
        public bool Storefront;
        public float Seed;
        public Color32 Color;
        public RoofType Roof;
        public Color32 RoofColor;
        public BFlags Flags;

        public float Height => TopY - BaseY;
        public float Width => MaxX - MinX;
        public float Depth => MaxZ - MinZ;
        public bool Contains(float x, float z, float pad) => x > MinX - pad && x < MaxX + pad && z > MinZ - pad && z < MaxZ + pad;
    }

    public enum PropKind : byte
    {
        Palm,
        Tree,
        Conifer,
        Cypress,
        Pool,
        Tank,
        Stack,
        Crane,
        Plane,
        Lifeguard,
        Umbrella,
        ParkedCar,
        Bench,
        Fountain,
        ControlTower,
        Boat,
        Dock,
    }

    public struct Prop
    {
        public PropKind Kind;
        public Vector3 Pos;
        public float Yaw;
        public float Scale;
        public float Seed;
        public Color32 Color;
        public Vector2 Size;
    }

    public sealed class Block
    {
        public int Bx, Bz;
        public Zone Zone;
        public float LotMinX, LotMinZ, LotMaxX, LotMaxZ;
        public bool HasSlab;
        public float SlabMinX, SlabMinZ, SlabMaxX, SlabMaxZ;
        public bool RoadW, RoadE, RoadS, RoadN;
        public readonly List<BuildingBox> Buildings = new List<BuildingBox>();
        public readonly List<Prop> Props = new List<Prop>();
        public float MaxHeight;
    }

    /// <summary>Deterministic per-block city generation (cached).</summary>
    public static class CityGen
    {
        private static readonly Dictionary<long, Block> Cache = new Dictionary<long, Block>(4096);

        // sRGB palettes
        private static readonly Color32[] GlassTints = { MeshBuilder.Rgba(0.30f, 0.40f, 0.50f), MeshBuilder.Rgba(0.22f, 0.40f, 0.42f), MeshBuilder.Rgba(0.42f, 0.34f, 0.26f), MeshBuilder.Rgba(0.46f, 0.50f, 0.54f), MeshBuilder.Rgba(0.17f, 0.21f, 0.26f), MeshBuilder.Rgba(0.30f, 0.36f, 0.46f) };
        private static readonly Color32[] Concretes = { MeshBuilder.Rgba(0.66f, 0.64f, 0.60f), MeshBuilder.Rgba(0.74f, 0.71f, 0.66f), MeshBuilder.Rgba(0.55f, 0.53f, 0.50f), MeshBuilder.Rgba(0.78f, 0.70f, 0.56f), MeshBuilder.Rgba(0.84f, 0.82f, 0.78f), MeshBuilder.Rgba(0.45f, 0.43f, 0.41f) };
        private static readonly Color32[] Stuccos = { MeshBuilder.Rgba(0.90f, 0.88f, 0.83f), MeshBuilder.Rgba(0.88f, 0.81f, 0.66f), MeshBuilder.Rgba(0.76f, 0.47f, 0.34f), MeshBuilder.Rgba(0.92f, 0.83f, 0.56f), MeshBuilder.Rgba(0.63f, 0.63f, 0.62f), MeshBuilder.Rgba(0.90f, 0.62f, 0.52f), MeshBuilder.Rgba(0.70f, 0.78f, 0.80f), MeshBuilder.Rgba(0.82f, 0.74f, 0.62f) };
        private static readonly Color32[] Pastels = { MeshBuilder.Rgba(0.60f, 0.88f, 0.77f), MeshBuilder.Rgba(0.97f, 0.66f, 0.76f), MeshBuilder.Rgba(0.78f, 0.67f, 0.92f), MeshBuilder.Rgba(1.00f, 0.77f, 0.57f), MeshBuilder.Rgba(0.60f, 0.81f, 0.95f), MeshBuilder.Rgba(0.98f, 0.92f, 0.60f), MeshBuilder.Rgba(0.96f, 0.95f, 0.92f), MeshBuilder.Rgba(0.98f, 0.56f, 0.50f), MeshBuilder.Rgba(0.55f, 0.86f, 0.90f) };
        private static readonly Color32[] HouseWalls = { MeshBuilder.Rgba(0.94f, 0.93f, 0.89f), MeshBuilder.Rgba(0.92f, 0.86f, 0.72f), MeshBuilder.Rgba(0.96f, 0.88f, 0.66f), MeshBuilder.Rgba(0.86f, 0.78f, 0.68f), MeshBuilder.Rgba(0.78f, 0.88f, 0.92f), MeshBuilder.Rgba(0.98f, 0.80f, 0.74f), MeshBuilder.Rgba(0.82f, 0.88f, 0.76f), MeshBuilder.Rgba(0.70f, 0.66f, 0.60f) };
        private static readonly Color32[] Roofs = { MeshBuilder.Rgba(0.64f, 0.32f, 0.22f), MeshBuilder.Rgba(0.36f, 0.37f, 0.40f), MeshBuilder.Rgba(0.40f, 0.30f, 0.22f), MeshBuilder.Rgba(0.86f, 0.85f, 0.82f), MeshBuilder.Rgba(0.76f, 0.47f, 0.32f), MeshBuilder.Rgba(0.24f, 0.26f, 0.30f) };
        private static readonly Color32[] Industrials = { MeshBuilder.Rgba(0.62f, 0.63f, 0.64f), MeshBuilder.Rgba(0.42f, 0.48f, 0.55f), MeshBuilder.Rgba(0.70f, 0.66f, 0.58f), MeshBuilder.Rgba(0.55f, 0.36f, 0.28f), MeshBuilder.Rgba(0.80f, 0.80f, 0.78f), MeshBuilder.Rgba(0.36f, 0.45f, 0.38f) };
        public static readonly Color32[] CarPaints = { MeshBuilder.Rgba(0.92f, 0.92f, 0.92f), MeshBuilder.Rgba(0.06f, 0.06f, 0.07f), MeshBuilder.Rgba(0.55f, 0.57f, 0.60f), MeshBuilder.Rgba(0.60f, 0.06f, 0.08f), MeshBuilder.Rgba(0.08f, 0.16f, 0.42f), MeshBuilder.Rgba(0.10f, 0.48f, 0.52f), MeshBuilder.Rgba(0.25f, 0.27f, 0.30f), MeshBuilder.Rgba(0.94f, 0.55f, 0.70f), MeshBuilder.Rgba(0.98f, 0.76f, 0.10f), MeshBuilder.Rgba(0.15f, 0.35f, 0.20f), MeshBuilder.Rgba(0.82f, 0.82f, 0.76f), MeshBuilder.Rgba(0.95f, 0.38f, 0.10f) };

        public static int CachedBlocks => Cache.Count;

        public static Block GetBlock(int bx, int bz)
        {
            long key = WorldMap.CellKey(bx, bz);
            if (Cache.TryGetValue(key, out var block)) return block;
            block = Generate(bx, bz);
            Cache[key] = block;
            return block;
        }

        public static Block BlockAt(float x, float z) => GetBlock(ApexMath.FloorToInt(x / WorldMap.Grid), ApexMath.FloorToInt(z / WorldMap.Grid));

        private static float EdgeInset(int lineIndex, int axis, bool road, float blockMid)
        {
            if (!road) return 3f;
            float inset = WorldMap.RoadHalfWidth(lineIndex) + WorldMap.SidewalkWidth(lineIndex);
            // Keep buildings clear of elevated highways that run above a street.
            float lx = axis == 0 ? lineIndex * WorldMap.Grid : blockMid;
            float lz = axis == 0 ? blockMid : lineIndex * WorldMap.Grid;
            var decks = WorldMap.DecksNear(lx, lz);
            if (decks != null)
            {
                for (int i = 0; i < decks.Count; i++)
                {
                    var deck = WorldMap.Decks[decks[i]];
                    if (deck.Kind != DeckKind.Highway) continue;
                    float h = WorldMap.DeckHeightAt(lx, lz, 50f, out var hit);
                    if (!float.IsNaN(h) && hit == deck) inset = Mathf.Max(inset, deck.HalfWidth + 3f);
                }
            }
            return inset;
        }

        private static Block Generate(int bx, int bz)
        {
            float x0 = bx * WorldMap.Grid, z0 = bz * WorldMap.Grid;
            float x1 = x0 + WorldMap.Grid, z1 = z0 + WorldMap.Grid;
            float cx = x0 + WorldMap.Grid * 0.5f, cz = z0 + WorldMap.Grid * 0.5f;
            var b = new Block { Bx = bx, Bz = bz, Zone = WorldMap.GetZone(cx, cz) };

            b.RoadW = WorldMap.RoadSegment(0, bx, bz);
            b.RoadE = WorldMap.RoadSegment(0, bx + 1, bz);
            b.RoadS = WorldMap.RoadSegment(1, bz, bx);
            b.RoadN = WorldMap.RoadSegment(1, bz + 1, bx);

            b.LotMinX = x0 + EdgeInset(bx, 0, b.RoadW, cz);
            b.LotMaxX = x1 - EdgeInset(bx + 1, 0, b.RoadE, cz);
            b.LotMinZ = z0 + EdgeInset(bz, 1, b.RoadS, cx);
            b.LotMaxZ = z1 - EdgeInset(bz + 1, 1, b.RoadN, cx);

            bool anyRoad = b.RoadW || b.RoadE || b.RoadS || b.RoadN;
            float minCornerLand = Mathf.Min(Mathf.Min(WorldMap.LandDistance(x0, z0), WorldMap.LandDistance(x1, z0)), Mathf.Min(WorldMap.LandDistance(x0, z1), WorldMap.LandDistance(x1, z1)));
            if (anyRoad && WorldMap.IsUrban(b.Zone) && minCornerLand > 20f)
            {
                b.HasSlab = true;
                b.SlabMinX = x0 + (b.RoadW ? WorldMap.RoadHalfWidth(bx) : 0f);
                b.SlabMaxX = x1 - (b.RoadE ? WorldMap.RoadHalfWidth(bx + 1) : 0f);
                b.SlabMinZ = z0 + (b.RoadS ? WorldMap.RoadHalfWidth(bz) : 0f);
                b.SlabMaxZ = z1 - (b.RoadN ? WorldMap.RoadHalfWidth(bz + 1) : 0f);
            }

            var rng = new Rng(ApexMath.Hash(bx, bz, 1234));
            float baseY = b.HasSlab ? WorldMap.SidewalkY : WorldMap.LandY;

            switch (b.Zone)
            {
                case Zone.Downtown: GenDowntown(b, ref rng, baseY); break;
                case Zone.Midtown: GenMidtown(b, ref rng, baseY); break;
                case Zone.ArtDeco: GenArtDeco(b, ref rng, baseY); break;
                case Zone.Resort: GenResort(b, ref rng, baseY); break;
                case Zone.Suburb: GenSuburb(b, ref rng, baseY); break;
                case Zone.Industrial: GenIndustrial(b, ref rng, baseY); break;
                case Zone.Port: GenPort(b, ref rng, baseY); break;
                case Zone.Park: GenPark(b, ref rng, baseY); break;
                case Zone.Estate: GenEstate(b, ref rng); break;
                case Zone.Keys: GenKeys(b, ref rng); break;
                case Zone.Airport: GenAirport(b, ref rng); break;
                case Zone.Beach: GenBeach(b, ref rng); break;
                case Zone.Wetland: GenWild(b, ref rng, PropKind.Cypress, 0.35f); break;
                case Zone.Wild: GenWild(b, ref rng, PropKind.Conifer, 0.55f); break;
            }

            if (b.HasSlab && b.Zone != Zone.Park) GenParking(b, ref rng);
            if (b.HasSlab) GenStreetTrees(b, ref rng);

            for (int i = 0; i < b.Buildings.Count; i++) b.MaxHeight = Mathf.Max(b.MaxHeight, b.Buildings[i].TopY);
            return b;
        }

        // ------------------------------------------------------------------ helpers

        private static void AddBox(Block b, float minX, float minZ, float maxX, float maxZ, float y0, float y1, BStyle style, Color32 color, float seed, bool storefront = false, RoofType roof = RoofType.Flat, BFlags flags = BFlags.None, Color32 roofColor = default)
        {
            if (maxX - minX < 1f || maxZ - minZ < 1f || y1 - y0 < 0.5f) return;
            b.Buildings.Add(new BuildingBox
            {
                MinX = minX, MinZ = minZ, MaxX = maxX, MaxZ = maxZ, BaseY = y0, TopY = y1,
                Style = style, Color = color, Seed = seed, Storefront = storefront, Roof = roof, Flags = flags,
                RoofColor = roofColor.a == 0 ? color : roofColor,
            });
        }

        private static void AddProp(Block b, PropKind kind, float x, float y, float z, float yaw, float scale, float seed, Color32 color = default, Vector2 size = default)
        {
            b.Props.Add(new Prop { Kind = kind, Pos = new Vector3(x, y, z), Yaw = yaw, Scale = scale, Seed = seed, Color = color, Size = size });
        }

        private static bool OnLand(float x, float z, float margin) => WorldMap.LandDistance(x, z) > margin;

        private static bool FootprintOnLand(float minX, float minZ, float maxX, float maxZ, float margin)
        {
            return OnLand(minX, minZ, margin) && OnLand(maxX, minZ, margin) && OnLand(minX, maxZ, margin) && OnLand(maxX, maxZ, margin);
        }

        private static float LotW(Block b) => b.LotMaxX - b.LotMinX;
        private static float LotD(Block b) => b.LotMaxZ - b.LotMinZ;

        // ------------------------------------------------------------------ districts

        private static void Tower(Block b, ref Rng rng, float minX, float minZ, float maxX, float maxZ, float y0, float height, BStyle style, Color32 color, float seed, bool crown)
        {
            float w = maxX - minX, d = maxZ - minZ;
            BFlags flags = BFlags.RoofDetails;
            if (height > 140f)
            {
                float t1 = y0 + height * rng.Range(0.5f, 0.62f);
                float t2 = y0 + height * rng.Range(0.76f, 0.86f);
                float i1 = Mathf.Min(rng.Range(2.5f, 5f), Mathf.Min(w, d) * 0.15f);
                float i2 = Mathf.Min(i1 + rng.Range(2.5f, 5f), Mathf.Min(w, d) * 0.3f);
                AddBox(b, minX, minZ, maxX, maxZ, y0, t1, style, color, seed);
                AddBox(b, minX + i1, minZ + i1, maxX - i1, maxZ - i1, t1, t2, style, color, seed);
                flags |= crown ? BFlags.CrownLights | BFlags.Spire : BFlags.CrownLights;
                AddBox(b, minX + i2, minZ + i2, maxX - i2, maxZ - i2, t2, y0 + height, style, color, seed, false, RoofType.Flat, flags);
            }
            else if (height > 70f && rng.Chance(0.5f))
            {
                float t1 = y0 + height * rng.Range(0.6f, 0.8f);
                float i1 = Mathf.Min(rng.Range(2f, 4.5f), Mathf.Min(w, d) * 0.2f);
                AddBox(b, minX, minZ, maxX, maxZ, y0, t1, style, color, seed);
                AddBox(b, minX + i1, minZ + i1, maxX - i1, maxZ - i1, t1, y0 + height, style, color, seed, false, RoofType.Flat, flags | (rng.Chance(0.4f) ? BFlags.CrownLights : 0) | (rng.Chance(0.25f) ? BFlags.Helipad : 0));
            }
            else
            {
                AddBox(b, minX, minZ, maxX, maxZ, y0, y0 + height, style, color, seed, false, RoofType.Flat, flags | (rng.Chance(0.3f) ? BFlags.Helipad : 0));
            }
        }

        private static void GenDowntown(Block b, ref Rng rng, float baseY)
        {
            float cx = (b.LotMinX + b.LotMaxX) * 0.5f, cz = (b.LotMinZ + b.LotMaxZ) * 0.5f;
            float c = 1f - ApexMath.Saturate(Vector2.Distance(new Vector2(cx, cz), WorldMap.DowntownCenter) / 1000f);
            float roll = rng.Next01();
            Color32 podiumColor = rng.Pick(Concretes);
            bool podium = roll < 0.8f;
            float podiumH = podium ? 4.5f * rng.Range(2, 5) : 0f;
            if (podium) AddBox(b, b.LotMinX + 1f, b.LotMinZ + 1f, b.LotMaxX - 1f, b.LotMaxZ - 1f, baseY, baseY + podiumH, BStyle.Shop, podiumColor, rng.Next01(), true, RoofType.Flat, BFlags.RoofDetails);
            float ty = baseY + podiumH;

            BStyle PickStyle(ref Rng r) { float s = r.Next01(); return s < 0.55f ? BStyle.Glass : (s < 0.8f ? BStyle.Office : BStyle.Hotel); }
            Color32 ColorFor(BStyle s, ref Rng r) => s == BStyle.Glass ? r.Pick(GlassTints) : r.Pick(Concretes);

            if (roll < 0.5f)
            {
                float w = Mathf.Min(LotW(b) - 8f, rng.Range(24f, 42f));
                float d = Mathf.Min(LotD(b) - 8f, rng.Range(24f, 42f));
                float ox = rng.Range(-1f, 1f) * (LotW(b) - w - 8f) * 0.5f, oz = rng.Range(-1f, 1f) * (LotD(b) - d - 8f) * 0.5f;
                float h = 45f + (50f + 300f * Mathf.Pow(c, 1.5f)) * rng.Range(0.45f, 1f);
                var s = PickStyle(ref rng);
                Tower(b, ref rng, cx + ox - w * 0.5f, cz + oz - d * 0.5f, cx + ox + w * 0.5f, cz + oz + d * 0.5f, ty, h, s, ColorFor(s, ref rng), rng.Next01(), h > 220f);
            }
            else if (roll < 0.8f)
            {
                bool alongX = LotW(b) >= LotD(b);
                for (int i = 0; i < 2; i++)
                {
                    float w = alongX ? Mathf.Min(LotW(b) * 0.5f - 6f, rng.Range(20f, 30f)) : Mathf.Min(LotW(b) - 8f, rng.Range(22f, 36f));
                    float d = alongX ? Mathf.Min(LotD(b) - 8f, rng.Range(22f, 36f)) : Mathf.Min(LotD(b) * 0.5f - 6f, rng.Range(20f, 30f));
                    float px = alongX ? (i == 0 ? b.LotMinX + 4f + w * 0.5f : b.LotMaxX - 4f - w * 0.5f) : cx;
                    float pz = alongX ? cz : (i == 0 ? b.LotMinZ + 4f + d * 0.5f : b.LotMaxZ - 4f - d * 0.5f);
                    float h = 35f + (40f + 220f * Mathf.Pow(c, 1.6f)) * rng.Range(0.4f, 1f);
                    var s = PickStyle(ref rng);
                    Tower(b, ref rng, px - w * 0.5f, pz - d * 0.5f, px + w * 0.5f, pz + d * 0.5f, ty, h, s, ColorFor(s, ref rng), rng.Next01(), false);
                }
            }
            else if (roll < 0.93f)
            {
                for (int ix = 0; ix < 2; ix++)
                {
                    for (int iz = 0; iz < 2; iz++)
                    {
                        float w = LotW(b) * 0.5f - 5f, d = LotD(b) * 0.5f - 5f;
                        float px = ix == 0 ? b.LotMinX + 2.5f : cx + 2.5f;
                        float pz = iz == 0 ? b.LotMinZ + 2.5f : cz + 2.5f;
                        float h = 18f + (20f + 120f * c) * rng.Range(0.3f, 1f);
                        var s = rng.Chance(0.5f) ? BStyle.Office : BStyle.Apartment;
                        Tower(b, ref rng, px, pz, px + w, pz + d, baseY, h, s, rng.Pick(Concretes), rng.Next01(), false);
                    }
                }
            }
            else
            {
                AddBox(b, cx - 18f, cz - 12f, cx + 18f, cz + 12f, baseY, baseY + 6f, BStyle.Shop, rng.Pick(GlassTints), rng.Next01(), true);
                AddProp(b, PropKind.Fountain, cx, baseY, cz + 24f, 0f, 1f, rng.Next01());
                for (int i = 0; i < 6; i++) AddProp(b, PropKind.Palm, b.LotMinX + 4f + i * (LotW(b) - 8f) / 5f, baseY, b.LotMaxZ - 4f, rng.Range(0f, 6.28f), rng.Range(0.85f, 1.15f), rng.Next01());
            }
        }

        private static void GenMidtown(Block b, ref Rng rng, float baseY)
        {
            float cx = (b.LotMinX + b.LotMaxX) * 0.5f, cz = (b.LotMinZ + b.LotMaxZ) * 0.5f;
            float near = 1f - ApexMath.Saturate((Vector2.Distance(new Vector2(cx, cz), WorldMap.DowntownCenter) - 600f) / 2600f);
            float scale = Mathf.Lerp(0.35f, 1f, near);
            int nx = rng.Chance(0.5f) ? 2 : 3;
            int nz = rng.Chance(0.7f) ? 2 : 1;
            float gap = rng.Range(3f, 6f);
            float pw = (LotW(b) - gap * (nx - 1)) / nx;
            float pd = (LotD(b) - gap * (nz - 1)) / nz;
            for (int ix = 0; ix < nx; ix++)
            {
                for (int iz = 0; iz < nz; iz++)
                {
                    float px0 = b.LotMinX + ix * (pw + gap), pz0 = b.LotMinZ + iz * (pd + gap);
                    float px1 = px0 + pw, pz1 = pz0 + pd;
                    float roll = rng.Next01();
                    float seed = rng.Next01();
                    if (roll < 0.1f) continue; // surface lot (parked cars added later)
                    if (roll < 0.36f)
                    {
                        float floors = rng.Range(1, 3);
                        AddBox(b, px0 + 0.5f, pz0 + 0.5f, px1 - 0.5f, pz1 - 0.5f, baseY, baseY + 4.5f * floors, BStyle.Shop, rng.Pick(Stuccos), seed, true, RoofType.Flat, BFlags.RoofDetails | (rng.Chance(0.35f) ? BFlags.Billboard : 0));
                    }
                    else if (roll < 0.8f)
                    {
                        int floors = Mathf.Max(2, Mathf.RoundToInt(rng.Range(3f, 14f) * scale));
                        AddBox(b, px0 + 1f, pz0 + 1f, px1 - 1f, pz1 - 1f, baseY, baseY + 4.2f + 3f * (floors - 1), BStyle.Apartment, rng.Pick(Stuccos), seed, rng.Chance(0.55f), RoofType.Flat, BFlags.RoofDetails | (rng.Chance(0.4f) ? BFlags.WaterTank : 0) | (rng.Chance(0.15f) ? BFlags.Billboard : 0));
                    }
                    else if (roll < 0.93f)
                    {
                        int floors = Mathf.Max(3, Mathf.RoundToInt(rng.Range(4f, 18f) * scale));
                        AddBox(b, px0 + 1f, pz0 + 1f, px1 - 1f, pz1 - 1f, baseY, baseY + 3.8f * floors, rng.Chance(0.5f) ? BStyle.Office : BStyle.Glass, rng.Chance(0.5f) ? rng.Pick(Concretes) : rng.Pick(GlassTints), seed, true, RoofType.Flat, BFlags.RoofDetails);
                    }
                    else
                    {
                        AddBox(b, px0 + 1f, pz0 + 1f, px1 - 1f, pz1 - 1f, baseY, baseY + 3f * rng.Range(3, 6), BStyle.Parking, rng.Pick(Concretes), seed);
                    }
                }
            }
        }

        private static void GenArtDeco(Block b, ref Rng rng, float baseY)
        {
            int slices = rng.Range(4, 7);
            bool twoDeep = LotW(b) > 50f && rng.Chance(0.75f);
            float sliceD = LotD(b) / slices;
            for (int s = 0; s < slices; s++)
            {
                float z0 = b.LotMinZ + s * sliceD + 0.4f, z1 = z0 + sliceD - 0.8f;
                int depthParts = twoDeep ? 2 : 1;
                for (int p = 0; p < depthParts; p++)
                {
                    float x0 = twoDeep ? (p == 0 ? b.LotMinX : (b.LotMinX + b.LotMaxX) * 0.5f + 2f) : b.LotMinX;
                    float x1 = twoDeep ? (p == 0 ? (b.LotMinX + b.LotMaxX) * 0.5f - 2f : b.LotMaxX) : b.LotMaxX;
                    int floors = rng.Range(3, 7);
                    float h = 4.4f + 3.4f * (floors - 1);
                    BFlags flags = BFlags.RoofDetails;
                    if (rng.Chance(0.45f)) flags |= BFlags.NeonFin;
                    if (rng.Chance(0.25f)) flags |= BFlags.Billboard;
                    AddBox(b, x0, z0, x1, z1, baseY, baseY + h, BStyle.ArtDeco, rng.Pick(Pastels), rng.Next01(), true, RoofType.Flat, flags);
                    if (rng.Chance(0.35f))
                    {
                        // Stepped "ziggurat" crown typical of Miami Beach deco.
                        float inset = Mathf.Min(3f, (x1 - x0) * 0.25f);
                        AddBox(b, x0 + inset, z0 + inset * 0.6f, x1 - inset, z1 - inset * 0.6f, baseY + h, baseY + h + 3f, BStyle.ArtDeco, b.Buildings[b.Buildings.Count - 1].Color, rng.Next01(), false);
                    }
                }
            }
        }

        private static void GenResort(Block b, ref Rng rng, float baseY)
        {
            float cx = (b.LotMinX + b.LotMaxX) * 0.5f, cz = (b.LotMinZ + b.LotMaxZ) * 0.5f;
            if (rng.Chance(0.25f))
            {
                GenArtDeco(b, ref rng, baseY);
                return;
            }
            AddBox(b, b.LotMinX + 2f, b.LotMinZ + 2f, b.LotMaxX - 2f, b.LotMaxZ - 2f, baseY, baseY + 9f, BStyle.Shop, MeshBuilder.Rgba(0.92f, 0.9f, 0.86f), rng.Next01(), true);
            float w = Mathf.Min(LotW(b) - 14f, rng.Range(20f, 34f));
            float d = Mathf.Min(LotD(b) - 14f, rng.Range(36f, 58f));
            float h = rng.Range(36f, 120f);
            Tower(b, ref rng, cx - w * 0.5f - 4f, cz - d * 0.5f, cx + w * 0.5f - 4f, cz + d * 0.5f, baseY + 9f, h, BStyle.Hotel, rng.Chance(0.6f) ? MeshBuilder.Rgba(0.95f, 0.94f, 0.91f) : rng.Pick(Pastels), rng.Next01(), false);
            AddProp(b, PropKind.Pool, b.LotMaxX - 9f, baseY + 9.05f, cz, 0f, 1f, rng.Next01(), default, new Vector2(7f, 16f));
        }

        private static void GenSuburb(Block b, ref Rng rng, float baseY)
        {
            bool arterialEdge = (b.RoadS && WorldMap.IsArterialLine(b.Bz)) || (b.RoadN && WorldMap.IsArterialLine(b.Bz + 1));
            float midZ = (b.LotMinZ + b.LotMaxZ) * 0.5f;
            for (int row = 0; row < 2; row++)
            {
                bool south = row == 0;
                bool facingArterial = south ? (b.RoadS && WorldMap.IsArterialLine(b.Bz)) : (b.RoadN && WorldMap.IsArterialLine(b.Bz + 1));
                float rz0 = south ? b.LotMinZ : midZ + 1f;
                float rz1 = south ? midZ - 1f : b.LotMaxZ;
                if (facingArterial && arterialEdge && rng.Chance(0.7f))
                {
                    // Strip mall facing the arterial.
                    float fz0 = south ? rz0 + 14f : rz1 - 26f;
                    AddBox(b, b.LotMinX + 3f, fz0, b.LotMaxX - 3f, fz0 + 12f, baseY, baseY + 5.5f, BStyle.Shop, rng.Pick(Stuccos), rng.Next01(), true, RoofType.Flat, BFlags.RoofDetails | BFlags.Billboard);
                    continue;
                }
                int lots = Mathf.Max(2, Mathf.FloorToInt(LotW(b) / rng.Range(15f, 20f)));
                float lw = LotW(b) / lots;
                for (int i = 0; i < lots; i++)
                {
                    float lx0 = b.LotMinX + i * lw, lx1 = lx0 + lw;
                    float hw = Mathf.Min(lw - 4f, rng.Range(9f, 14f)) * 0.5f;
                    float hd = rng.Range(9f, 12.5f) * 0.5f;
                    float hcx = (lx0 + lx1) * 0.5f + rng.Range(-1f, 1f);
                    float setback = rng.Range(5.5f, 8f);
                    float hcz = south ? rz0 + setback + hd : rz1 - setback - hd;
                    int floors = rng.Chance(0.35f) ? 2 : 1;
                    float wallH = 3.1f * floors + 0.3f;
                    Color32 wall = rng.Pick(HouseWalls);
                    Color32 roof = rng.Pick(Roofs);
                    float seed = rng.Next01();
                    AddBox(b, hcx - hw, hcz - hd, hcx + hw, hcz + hd, baseY, baseY + wallH, BStyle.House, wall, seed, false, RoofType.Hip, BFlags.None, roof);
                    if (rng.Chance(0.5f))
                    {
                        float gx = hcx + (rng.Chance(0.5f) ? hw + 3f : -hw - 3f);
                        float gz = south ? hcz - hd + 3.2f : hcz + hd - 3.2f;
                        if (gx - 3f > lx0 && gx + 3f < lx1 + 2f)
                            AddBox(b, gx - 3f, gz - 3.2f, gx + 3f, gz + 3.2f, baseY, baseY + 2.9f, BStyle.House, wall, seed, false, RoofType.Hip, BFlags.Garage, roof);
                    }
                    float backZ = south ? hcz + hd + 6f : hcz - hd - 6f;
                    if (rng.Chance(0.35f))
                        AddProp(b, PropKind.Pool, hcx + rng.Range(-2f, 2f), baseY + 0.04f, backZ, 0f, 1f, rng.Next01(), default, new Vector2(rng.Range(3.5f, 5f), rng.Range(7f, 9f)));
                    int trees = rng.Range(0, 3);
                    for (int t = 0; t < trees; t++)
                    {
                        float tx = rng.Range(lx0 + 1.5f, lx1 - 1.5f);
                        float tz = south ? rng.Range(rz0 + 1.5f, rz0 + setback - 1f) : rng.Range(rz1 - setback + 1f, rz1 - 1.5f);
                        if (rng.Chance(0.5f)) tz = backZ + rng.Range(-2f, 2f) + (south ? 4f : -4f);
                        AddProp(b, rng.Chance(0.55f) ? PropKind.Palm : PropKind.Tree, tx, baseY, tz, rng.Range(0f, 6.28f), rng.Range(0.75f, 1.2f), rng.Next01());
                    }
                }
            }
        }

        private static void GenIndustrial(Block b, ref Rng rng, float baseY)
        {
            float cx = (b.LotMinX + b.LotMaxX) * 0.5f, cz = (b.LotMinZ + b.LotMaxZ) * 0.5f;
            float roll = rng.Next01();
            if (roll < 0.6f)
            {
                float w = LotW(b) - rng.Range(6f, 16f), d = LotD(b) * rng.Range(0.5f, 0.8f);
                AddBox(b, cx - w * 0.5f, b.LotMinZ + 2f, cx + w * 0.5f, b.LotMinZ + 2f + d, baseY, baseY + rng.Range(8f, 14f), BStyle.Warehouse, rng.Pick(Industrials), rng.Next01(), false, RoofType.Flat, BFlags.RoofDetails);
                if (rng.Chance(0.5f)) AddProp(b, PropKind.Stack, b.LotMaxX - 6f, baseY, b.LotMaxZ - 6f, 0f, rng.Range(0.8f, 1.3f), rng.Next01());
            }
            else
            {
                int tanks = rng.Range(2, 5);
                for (int i = 0; i < tanks; i++)
                    AddProp(b, PropKind.Tank, b.LotMinX + 10f + i * (LotW(b) - 20f) / Mathf.Max(1, tanks - 1), baseY, cz + rng.Range(-8f, 8f), 0f, rng.Range(0.8f, 1.25f), rng.Next01());
                AddBox(b, b.LotMinX + 3f, b.LotMaxZ - 16f, b.LotMinX + 28f, b.LotMaxZ - 3f, baseY, baseY + 7f, BStyle.Concrete, rng.Pick(Concretes), rng.Next01());
            }
        }

        private static void GenPort(Block b, ref Rng rng, float baseY)
        {
            float x0 = b.Bx * WorldMap.Grid, z0 = b.Bz * WorldMap.Grid;
            float coast = WorldMap.MainlandEastCoast(z0 + 50f);
            bool quay = x0 + 100f > coast - 120f;
            float lotMinX = b.LotMinX, lotMaxX = Mathf.Min(b.LotMaxX, coast - 55f);
            if (quay)
            {
                // Ship-to-shore gantry cranes on the quay.
                float qx = coast - 52f;
                for (int i = 0; i < 2; i++)
                    AddProp(b, PropKind.Crane, qx, WorldMap.LandY, z0 + 25f + i * 50f, 0f, 1f, rng.Next01(), MeshBuilder.Rgba(0.75f, 0.2f, 0.12f));
            }
            int rows = Mathf.Max(0, Mathf.FloorToInt((lotMaxX - lotMinX) / 16f));
            for (int r = 0; r < rows; r++)
            {
                float rx0 = lotMinX + r * 16f + 2f;
                float zCursor = b.LotMinZ + 2f;
                while (zCursor + 12.2f < b.LotMaxZ - 2f)
                {
                    int units = Mathf.Min(rng.Range(2, 6), Mathf.FloorToInt((b.LotMaxZ - 2f - zCursor) / 12.4f));
                    if (units <= 0) break;
                    int levels = rng.Range(1, 5);
                    float len = units * 12.2f;
                    AddBox(b, rx0, zCursor, rx0 + 2.44f * 2f, zCursor + len, baseY, baseY + 2.6f * levels, BStyle.Container, MeshBuilder.Rgba(0.5f, 0.5f, 0.5f), rng.Next01(), false, RoofType.None);
                    zCursor += len + rng.Range(3f, 7f);
                }
            }
        }

        private static void GenPark(Block b, ref Rng rng, float baseY)
        {
            int n = rng.Range(10, 22);
            float cx = (b.LotMinX + b.LotMaxX) * 0.5f, cz = (b.LotMinZ + b.LotMaxZ) * 0.5f;
            bool fountain = rng.Chance(0.35f);
            if (fountain) AddProp(b, PropKind.Fountain, cx, baseY, cz, 0f, 1.3f, rng.Next01());
            for (int i = 0; i < n; i++)
            {
                float x = rng.Range(b.LotMinX - 2f, b.LotMaxX + 2f), z = rng.Range(b.LotMinZ - 2f, b.LotMaxZ + 2f);
                if (Mathf.Abs(x - cx) < 4f || Mathf.Abs(z - cz) < 4f) continue; // keep paths clear
                if (!OnLand(x, z, 6f)) continue;
                AddProp(b, rng.Chance(0.45f) ? PropKind.Palm : PropKind.Tree, x, baseY, z, rng.Range(0f, 6.28f), rng.Range(0.8f, 1.35f), rng.Next01());
            }
            for (int i = 0; i < 4; i++)
                AddProp(b, PropKind.Bench, cx + (i < 2 ? -6f : 6f), baseY, cz + (i % 2 == 0 ? -9f : 9f), i < 2 ? Mathf.PI * 0.5f : -Mathf.PI * 0.5f, 1f, rng.Next01());
        }

        private static void GenEstate(Block b, ref Rng rng)
        {
            float x0 = b.Bx * WorldMap.Grid, z0 = b.Bz * WorldMap.Grid;
            for (int i = 0; i < 2; i++)
            {
                float cx = x0 + rng.Range(25f, 75f), cz = z0 + rng.Range(25f, 75f);
                float w = rng.Range(16f, 26f), d = rng.Range(14f, 22f);
                if (!FootprintOnLand(cx - w * 0.5f, cz - d * 0.5f, cx + w * 0.5f, cz + d * 0.5f, 22f)) continue;
                Color32 white = rng.Chance(0.7f) ? MeshBuilder.Rgba(0.95f, 0.95f, 0.93f) : rng.Pick(Pastels);
                AddBox(b, cx - w * 0.5f, cz - d * 0.5f, cx + w * 0.5f, cz + d * 0.5f, WorldMap.LandY, WorldMap.LandY + 7.5f, BStyle.Glass, white, rng.Next01(), false);
                AddBox(b, cx - w * 0.3f, cz - d * 0.3f, cx + w * 0.4f, cz + d * 0.35f, WorldMap.LandY + 7.5f, WorldMap.LandY + 11f, BStyle.Glass, white, rng.Next01(), false);
                AddProp(b, PropKind.Pool, cx + w * 0.5f + 6f, WorldMap.LandY + 0.04f, cz, Mathf.PI * 0.5f, 1f, rng.Next01(), default, new Vector2(5f, 12f));
                for (int p = 0; p < 6; p++)
                {
                    float px = cx + rng.Range(-w, w), pz = cz + rng.Range(-d, d);
                    if (Mathf.Abs(px - cx) < w * 0.6f && Mathf.Abs(pz - cz) < d * 0.6f) continue;
                    if (OnLand(px, pz, 8f)) AddProp(b, PropKind.Palm, px, WorldMap.LandY, pz, rng.Range(0f, 6.28f), rng.Range(0.9f, 1.3f), rng.Next01());
                }
            }
        }

        private static void GenKeys(Block b, ref Rng rng)
        {
            float x0 = b.Bx * WorldMap.Grid, z0 = b.Bz * WorldMap.Grid;
            int houses = rng.Range(0, 3);
            for (int i = 0; i < houses; i++)
            {
                float cx = x0 + rng.Range(15f, 85f), cz = z0 + rng.Range(15f, 85f);
                float w = rng.Range(8f, 12f), d = rng.Range(7f, 10f);
                if (!FootprintOnLand(cx - w, cz - d, cx + w, cz + d, 12f)) continue;
                if (!float.IsNaN(WorldMap.DeckHeightAt(cx, cz, 5f, out _))) continue;
                AddBox(b, cx - w * 0.5f, cz - d * 0.5f, cx + w * 0.5f, cz + d * 0.5f, WorldMap.LandY, WorldMap.LandY + 3.6f, BStyle.House, rng.Pick(Pastels), rng.Next01(), false, RoofType.Hip, BFlags.None, rng.Pick(Roofs));
            }
            int palms = rng.Range(2, 9);
            for (int i = 0; i < palms; i++)
            {
                float px = x0 + rng.Range(0f, 100f), pz = z0 + rng.Range(0f, 100f);
                if (OnLand(px, pz, 4f) && float.IsNaN(WorldMap.DeckHeightAt(px, pz, 5f, out _)))
                    AddProp(b, PropKind.Palm, px, WorldMap.TerrainHeight(px, pz), pz, rng.Range(0f, 6.28f), rng.Range(0.8f, 1.3f), rng.Next01());
            }
        }

        private static void GenAirport(Block b, ref Rng rng)
        {
            float x0 = b.Bx * WorldMap.Grid, z0 = b.Bz * WorldMap.Grid;
            float y = WorldMap.LandY;
            // Terminal: x 300..1100, z -2470..-2400 (spans several blocks; each block adds its slice).
            float tx0 = Mathf.Max(x0, 300f), tx1 = Mathf.Min(x0 + 100f, 1100f);
            if (tx1 - tx0 > 1f && z0 <= -2400f && z0 + 100f > -2470f)
                AddBox(b, tx0, -2470f, tx1, -2405f, y, y + 19f, BStyle.Terminal, MeshBuilder.Rgba(0.55f, 0.62f, 0.68f), ApexMath.Hash01(b.Bx, 3), false, RoofType.Flat, BFlags.RoofDetails);
            if (x0 <= 1250f && x0 + 100f > 1250f && z0 <= -2520f && z0 + 100f > -2520f)
                AddProp(b, PropKind.ControlTower, 1250f, y, -2520f, 0f, 1f, 0.5f);
            if (x0 >= -200f && x0 + 100f <= 300f && z0 <= -2450f && z0 + 100f > -2450f)
                AddBox(b, x0 + 10f, -2490f, x0 + 90f, -2420f, y, y + 16f, BStyle.Warehouse, MeshBuilder.Rgba(0.78f, 0.79f, 0.8f), rng.Next01());
            // Parked airliners on the apron.
            if (z0 <= -2560f && z0 + 100f > -2560f && x0 >= 300f && x0 + 100f <= 1100f)
                AddProp(b, PropKind.Plane, x0 + 50f, y + 0.39f, -2560f, 0f, 1f, rng.Next01());
        }

        private static void GenBeach(Block b, ref Rng rng)
        {
            float x0 = b.Bx * WorldMap.Grid, z0 = b.Bz * WorldMap.Grid;
            bool barrier = x0 + 100f > WorldMap.OceanDriveX && WorldMap.IsBarrierIsland(x0 + 50f, z0 + 50f);
            if (barrier)
            {
                // Lummus-park palm promenade along Ocean Drive.
                float px = WorldMap.OceanDriveX + 17f;
                if (px > x0 && px < x0 + 100f)
                {
                    for (float z = z0 + 4f; z < z0 + 100f; z += 13f)
                        AddProp(b, PropKind.Palm, px + rng.Range(-1.5f, 1.5f), WorldMap.LandY, z + rng.Range(-2f, 2f), rng.Range(0f, 6.28f), rng.Range(1.0f, 1.35f), rng.Next01());
                }
                float east = WorldMap.BarrierEast(z0 + 50f);
                float lifeguardX = east - 75f;
                if (lifeguardX > x0 && lifeguardX < x0 + 100f && (b.Bz & 1) == 0)
                    AddProp(b, PropKind.Lifeguard, lifeguardX, WorldMap.TerrainHeight(lifeguardX, z0 + 50f), z0 + 50f, -Mathf.PI * 0.5f, 1f, rng.Next01(), rng.Pick(Pastels));
                int umbrellas = rng.Range(0, 7);
                for (int i = 0; i < umbrellas; i++)
                {
                    float ux = rng.Range(Mathf.Max(x0, WorldMap.OceanDriveX + 40f), Mathf.Min(x0 + 100f, east - 40f));
                    float uz = rng.Range(z0, z0 + 100f);
                    if (ux > x0 && OnLand(ux, uz, 20f))
                        AddProp(b, PropKind.Umbrella, ux, WorldMap.TerrainHeight(ux, uz), uz, rng.Range(0f, 6.28f), 1f, rng.Next01(), rng.Pick(Pastels));
                }
            }
            else if (rng.Chance(0.35f))
            {
                float px = x0 + rng.Range(10f, 90f), pz = z0 + rng.Range(10f, 90f);
                if (OnLand(px, pz, 6f)) AddProp(b, PropKind.Palm, px, WorldMap.TerrainHeight(px, pz), pz, rng.Range(0f, 6.28f), rng.Range(0.9f, 1.25f), rng.Next01());
            }
        }

        private static void GenWild(Block b, ref Rng rng, PropKind kind, float chance)
        {
            if (!rng.Chance(chance)) return;
            float x0 = b.Bx * WorldMap.Grid, z0 = b.Bz * WorldMap.Grid;
            int n = rng.Range(3, 10);
            float cx = x0 + rng.Range(20f, 80f), cz = z0 + rng.Range(20f, 80f);
            for (int i = 0; i < n; i++)
            {
                float x = cx + rng.Range(-22f, 22f), z = cz + rng.Range(-22f, 22f);
                float h = WorldMap.TerrainHeight(x, z);
                if (h < 0.15f) continue;
                AddProp(b, kind, x, h, z, rng.Range(0f, 6.28f), rng.Range(0.75f, 1.4f), rng.Next01());
            }
        }

        /// <summary>Parallel-parked cars along local streets (parking lane on the block's side).</summary>
        private static void GenParking(Block b, ref Rng rng)
        {
            float x0 = b.Bx * WorldMap.Grid, z0 = b.Bz * WorldMap.Grid;
            float occupancy = b.Zone == Zone.Suburb ? 0.22f : 0.42f;
            ParkingEdge(b, ref rng, occupancy, b.RoadW, b.Bx, 0, x0, 1f);
            ParkingEdge(b, ref rng, occupancy, b.RoadE, b.Bx + 1, 0, x0 + WorldMap.Grid, -1f);
            ParkingEdge(b, ref rng, occupancy, b.RoadS, b.Bz, 1, z0, 1f);
            ParkingEdge(b, ref rng, occupancy, b.RoadN, b.Bz + 1, 1, z0 + WorldMap.Grid, -1f);
        }

        private static void ParkingEdge(Block b, ref Rng rng, float occupancy, bool road, int line, int axis, float lineCoord, float side)
        {
            if (!road) return;
            float x0 = b.Bx * WorldMap.Grid, z0 = b.Bz * WorldMap.Grid;
            float lateral = WorldMap.RoadHalfWidth(line) - 1.35f;
            for (float s = 12f; s < 88f; s += 6.4f)
            {
                if (!rng.Chance(occupancy)) continue;
                float along = (axis == 0 ? z0 : x0) + s;
                float px = axis == 0 ? lineCoord + side * lateral : along;
                float pz = axis == 0 ? along : lineCoord + side * lateral;
                float yaw = axis == 0 ? (side > 0 ? 0f : Mathf.PI) : (side > 0 ? -Mathf.PI * 0.5f : Mathf.PI * 0.5f);
                AddProp(b, PropKind.ParkedCar, px, WorldMap.LandY, pz, yaw, 1f, rng.Next01(), rng.Pick(CarPaints));
            }
        }

        /// <summary>Palms on arterial sidewalks (Vice boulevards) and shade trees elsewhere.</summary>
        private static void GenStreetTrees(Block b, ref Rng rng)
        {
            float x0 = b.Bx * WorldMap.Grid, z0 = b.Bz * WorldMap.Grid;
            StreetTreeEdge(b, ref rng, b.RoadW, b.Bx, 0, x0, 1f);
            StreetTreeEdge(b, ref rng, b.RoadE, b.Bx + 1, 0, x0 + WorldMap.Grid, -1f);
            StreetTreeEdge(b, ref rng, b.RoadS, b.Bz, 1, z0, 1f);
            StreetTreeEdge(b, ref rng, b.RoadN, b.Bz + 1, 1, z0 + WorldMap.Grid, -1f);
        }

        private static void StreetTreeEdge(Block b, ref Rng rng, bool road, int line, int axis, float lineCoord, float side)
        {
            if (!road) return;
            float x0 = b.Bx * WorldMap.Grid, z0 = b.Bz * WorldMap.Grid;
            bool palms = b.Zone == Zone.ArtDeco || b.Zone == Zone.Resort || b.Zone == Zone.Downtown || b.Zone == Zone.Midtown || b.Zone == Zone.Park;
            bool arterial = WorldMap.IsArterialLine(line);
            if (!arterial && !(b.Zone == Zone.ArtDeco || b.Zone == Zone.Resort || b.Zone == Zone.Suburb)) return;
            float lateral = WorldMap.RoadHalfWidth(line) + 1.2f;
            float spacing = arterial ? 17f : 26f;
            for (float s = 20f; s < 82f; s += spacing)
            {
                float along = (axis == 0 ? z0 : x0) + s;
                float px = axis == 0 ? lineCoord + side * lateral : along;
                float pz = axis == 0 ? along : lineCoord + side * lateral;
                AddProp(b, palms || rng.Chance(0.5f) ? PropKind.Palm : PropKind.Tree, px, WorldMap.SidewalkY, pz, rng.Range(0f, 6.28f), rng.Range(0.95f, 1.3f), rng.Next01());
            }
        }
    }
}
