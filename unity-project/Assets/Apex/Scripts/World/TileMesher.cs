using UnityEngine;

namespace Apex
{
    /// <summary>Mesh data for one world tile (one builder per material).</summary>
    public sealed class TileBuild
    {
        public readonly MeshBuilder Ground = new MeshBuilder(4096);
        public readonly MeshBuilder Buildings = new MeshBuilder(8192);
        public readonly MeshBuilder Props = new MeshBuilder(8192);
        public readonly MeshBuilder Foliage = new MeshBuilder(8192);
        public readonly MeshBuilder Decks = new MeshBuilder(2048);

        public void Clear()
        {
            Ground.Clear();
            Buildings.Clear();
            Props.Clear();
            Foliage.Clear();
            Decks.Clear();
        }

        public int TotalVertices => Ground.VertexCount + Buildings.VertexCount + Props.VertexCount + Foliage.VertexCount + Decks.VertexCount;
    }

    /// <summary>
    /// Builds tile meshes. Level 0 = 200 m tiles with full street detail; each level doubles the size
    /// and strips detail (level 4 = 3.2 km horizon tiles). Ground shading (roads, sidewalks, lawns,
    /// sand, marsh) is computed per pixel in ApexGround.shader from world position + vertex masks.
    /// </summary>
    public static class TileMesher
    {
        public const float BaseTile = 200f;
        public const int MaxLevel = 4;

        public static float TileSize(int level) => BaseTile * (1 << level);

        public static void Build(int level, int tx, int tz, TileBuild outBuild)
        {
            outBuild.Clear();
            float size = TileSize(level);
            float x0 = tx * size, z0 = tz * size;
            BuildGround(level, x0, z0, size, outBuild.Ground);
            BuildCity(level, x0, z0, size, outBuild);
            if (level == 0) BuildStreetFurniture(x0, z0, size, outBuild.Props);
            BuildDecks(level, x0, z0, size, outBuild);
        }

        // ------------------------------------------------------------------ ground

        private static void GroundMasks(float x, float z, out Color32 color, out Vector2 param)
        {
            Zone zone = WorldMap.GetZone(x, z);
            float land = WorldMap.LandDistance(x, z);
            bool grid = WorldMap.IsUrban(zone) && land > 48f;
            float paved = WorldMap.IsPaved(zone) ? 1f : 0f;
            if (zone == Zone.Airport) paved = 0f;
            float sand = 0f;
            if (zone == Zone.Beach || land < 2f) sand = 1f;
            if (zone == Zone.Keys && land < 26f) sand = 1f;
            float wild = zone == Zone.Wild ? 1f : 0f;
            color = MeshBuilder.Rgba(grid ? 1f : 0f, paved, sand, wild);
            param = new Vector2(zone == Zone.Port ? 1f : 0f, WorldMap.WetlandFactor(x, z));
        }

        private static void BuildGround(int level, float x0, float z0, float size, MeshBuilder mb)
        {
            int n = level == 0 ? 32 : 24;
            float step = size / n;
            float e = step * 0.5f;
            int start = mb.VertexCount;
            for (int iz = 0; iz <= n; iz++)
            {
                for (int ix = 0; ix <= n; ix++)
                {
                    float x = x0 + ix * step, z = z0 + iz * step;
                    float h = WorldMap.TerrainHeight(x, z);
                    float hl = WorldMap.TerrainHeight(x - e, z), hr = WorldMap.TerrainHeight(x + e, z);
                    float hd = WorldMap.TerrainHeight(x, z - e), hu = WorldMap.TerrainHeight(x, z + e);
                    Vector3 nrm = new Vector3((hl - hr) / (2f * e), 1f, (hd - hu) / (2f * e)).normalized;
                    GroundMasks(x, z, out var col, out var prm);
                    mb.Color = col;
                    mb.Param = prm;
                    mb.AddRaw(new Vector3(x, h, z), nrm, new Vector2(x, z));
                }
            }
            int row = n + 1;
            for (int iz = 0; iz < n; iz++)
            {
                for (int ix = 0; ix < n; ix++)
                {
                    int v00 = start + iz * row + ix, v10 = v00 + 1, v01 = v00 + row, v11 = v01 + 1;
                    mb.Tri(v00, v01, v11);
                    mb.Tri(v00, v11, v10);
                }
            }

            // Skirts hide cracks between neighbouring tiles of different resolution.
            float depth = 2.5f * (1 << level);
            void Skirt(int ia, int ib)
            {
                int a = start + ia, b = start + ib;
                Vector3 pa = mb.Pos[a], pb = mb.Pos[b];
                mb.Color = mb.Col[a];
                mb.Param = mb.Uv1[a];
                int ba = mb.AddRaw(pa + Vector3.down * depth, mb.Nrm[a], mb.Uv0[a]);
                int ta = mb.AddRaw(pa, mb.Nrm[a], mb.Uv0[a]);
                mb.Color = mb.Col[b];
                mb.Param = mb.Uv1[b];
                int tb = mb.AddRaw(pb, mb.Nrm[b], mb.Uv0[b]);
                int bb = mb.AddRaw(pb + Vector3.down * depth, mb.Nrm[b], mb.Uv0[b]);
                mb.Tri(ba, ta, tb);
                mb.Tri(ba, tb, bb);
            }
            for (int i = 0; i < n; i++)
            {
                Skirt(i, i + 1);                                   // south edge, walking +x
                Skirt(i * row + n, (i + 1) * row + n);             // east edge, walking +z
                Skirt(n * row + (n - i), n * row + (n - i - 1));   // north edge, walking -x
                Skirt((n - i) * row, (n - i - 1) * row);           // west edge, walking -z
            }
        }

        private static void BuildSlab(Block b, MeshBuilder mb)
        {
            float cx = (b.SlabMinX + b.SlabMaxX) * 0.5f, cz = (b.SlabMinZ + b.SlabMaxZ) * 0.5f;
            GroundMasks(cx, cz, out var col, out var prm);
            col.r = 255;
            col.b = 0;
            mb.Color = col;
            mb.Param = prm;
            float y = WorldMap.SidewalkY, y0 = WorldMap.LandY - 0.05f;
            float x0 = b.SlabMinX, x1 = b.SlabMaxX, z0 = b.SlabMinZ, z1 = b.SlabMaxZ;
            mb.Quad(new Vector3(x0, y, z0), new Vector3(x0, y, z1), new Vector3(x1, y, z1), new Vector3(x1, y, z0),
                new Vector2(x0, z0), new Vector2(x0, z1), new Vector2(x1, z1), new Vector2(x1, z0));
            // Curbs (vertical faces) on all four sides, wound so the outside is to the right of travel.
            CurbFace(mb, new Vector2(x0, z0), new Vector2(x1, z0), y0, y);
            CurbFace(mb, new Vector2(x1, z0), new Vector2(x1, z1), y0, y);
            CurbFace(mb, new Vector2(x1, z1), new Vector2(x0, z1), y0, y);
            CurbFace(mb, new Vector2(x0, z1), new Vector2(x0, z0), y0, y);
        }

        private static void CurbFace(MeshBuilder mb, Vector2 p0, Vector2 p1, float y0, float y1)
        {
            mb.Quad(new Vector3(p0.x, y0, p0.y), new Vector3(p0.x, y1, p0.y), new Vector3(p1.x, y1, p1.y), new Vector3(p1.x, y0, p1.y),
                new Vector2(p0.x, p0.y), new Vector2(p0.x, p0.y), new Vector2(p1.x, p1.y), new Vector2(p1.x, p1.y));
        }

        // ------------------------------------------------------------------ city

        private static float StyleParam(in BuildingBox bb) => (int)bb.Style + (bb.Storefront ? 16 : 0) + Mathf.Clamp(bb.Seed, 0f, 0.98f);

        private static void BuildCity(int level, float x0, float z0, float size, TileBuild tb)
        {
            int bx0 = ApexMath.FloorToInt(x0 / WorldMap.Grid), bz0 = ApexMath.FloorToInt(z0 / WorldMap.Grid);
            int count = Mathf.RoundToInt(size / WorldMap.Grid);
            bool inMap = x0 + size > -WorldMap.MapHalf - 1500f && x0 < WorldMap.MapHalf + 1500f && z0 + size > -WorldMap.MapHalf - 1500f && z0 < WorldMap.MapHalf + 1500f;
            if (!inMap && level < 3) return;
            float minHeight = level <= 2 ? 0f : (level == 3 ? 10f : 22f);
            for (int iz = 0; iz < count; iz++)
            {
                for (int ix = 0; ix < count; ix++)
                {
                    int bx = bx0 + ix, bz = bz0 + iz;
                    float cx = (bx + 0.5f) * WorldMap.Grid, cz = (bz + 0.5f) * WorldMap.Grid;
                    if (Mathf.Abs(cx) > WorldMap.MapHalf + 1500f || Mathf.Abs(cz) > WorldMap.MapHalf + 1500f) continue;
                    var block = CityGen.GetBlock(bx, bz);
                    if (level == 0 && block.HasSlab) BuildSlab(block, tb.Ground);
                    if (level >= 3 && block.MaxHeight - WorldMap.LandY < minHeight) continue;
                    var rng = new Rng(ApexMath.Hash(bx, bz, 99 + level));
                    for (int i = 0; i < block.Buildings.Count; i++)
                    {
                        var bb = block.Buildings[i];
                        if (bb.Height < minHeight) continue;
                        Building(level, block, bb, tb, ref rng);
                    }
                    for (int i = 0; i < block.Props.Count; i++) BuildProp(level, block.Props[i], tb);
                }
            }
        }

        private static void Building(int level, Block block, BuildingBox bb, TileBuild tb, ref Rng rng)
        {
            var mb = tb.Buildings;
            mb.ResetTransform();
            mb.Param = new Vector2(StyleParam(bb), 0f);
            mb.Color = new Color32(bb.Color.r, bb.Color.g, bb.Color.b, 255);
            bool facades = bb.Style != BStyle.Container;
            var sw = new Vector2(bb.MinX, bb.MinZ);
            var se = new Vector2(bb.MaxX, bb.MinZ);
            var ne = new Vector2(bb.MaxX, bb.MaxZ);
            var nw = new Vector2(bb.MinX, bb.MaxZ);
            float baseY = bb.BaseY;
            // Facades measure height from the street, so stacked tiers keep a continuous floor grid.
            float facadeBase = block.HasSlab ? WorldMap.SidewalkY : WorldMap.LandY;
            if (!facades) facadeBase = bb.BaseY;
            mb.Facade(sw, se, baseY, bb.TopY, facadeBase);
            mb.Facade(se, ne, baseY, bb.TopY, facadeBase);
            mb.Facade(ne, nw, baseY, bb.TopY, facadeBase);
            mb.Facade(nw, sw, baseY, bb.TopY, facadeBase);

            Color32 roofCol = new Color32(bb.RoofColor.r, bb.RoofColor.g, bb.RoofColor.b, 0);
            if (bb.Roof == RoofType.Hip)
            {
                mb.Color = roofCol;
                HipRoof(mb, bb.MinX, bb.MinZ, bb.MaxX, bb.MaxZ, bb.TopY, level <= 1 ? 0.45f : 0.2f, 0.5f);
                return;
            }

            if (bb.Roof == RoofType.None)
            {
                mb.Color = new Color32(bb.Color.r, bb.Color.g, bb.Color.b, 0);
                mb.RoofQuad(bb.MinX, bb.MinZ, bb.MaxX, bb.MaxZ, bb.TopY);
                return;
            }

            mb.Color = new Color32((byte)(roofCol.r * 0.55f + 60), (byte)(roofCol.g * 0.55f + 60), (byte)(roofCol.b * 0.55f + 60), 0);
            mb.RoofQuad(bb.MinX, bb.MinZ, bb.MaxX, bb.MaxZ, bb.TopY);
            if (level <= 1 && bb.Width > 4f && bb.Depth > 4f)
            {
                // Parapet ring.
                mb.Color = new Color32((byte)(bb.Color.r * 0.86f), (byte)(bb.Color.g * 0.86f), (byte)(bb.Color.b * 0.86f), 0);
                float t = 0.35f, h = bb.Height > 30f ? 1.4f : 1.0f;
                float y = bb.TopY + h * 0.5f;
                mb.Box(new Vector3((bb.MinX + bb.MaxX) * 0.5f, y, bb.MinZ + t * 0.5f), new Vector3(bb.Width, h, t));
                mb.Box(new Vector3((bb.MinX + bb.MaxX) * 0.5f, y, bb.MaxZ - t * 0.5f), new Vector3(bb.Width, h, t));
                mb.Box(new Vector3(bb.MinX + t * 0.5f, y, (bb.MinZ + bb.MaxZ) * 0.5f), new Vector3(t, h, bb.Depth - 2f * t));
                mb.Box(new Vector3(bb.MaxX - t * 0.5f, y, (bb.MinZ + bb.MaxZ) * 0.5f), new Vector3(t, h, bb.Depth - 2f * t));
            }

            if (level <= 2 && (bb.Flags & BFlags.CrownLights) != 0) CrownLights(tb.Props, bb, level);
            if (level <= 1 && (bb.Flags & BFlags.Spire) != 0) Spire(tb.Props, bb);
            if (level == 0) RoofDetails(block, bb, tb, ref rng);
            if (level <= 1 && (bb.Flags & BFlags.NeonFin) != 0) NeonFin(block, bb, tb.Props, ref rng);
            if (level == 0 && bb.Storefront && (bb.Style == BStyle.ArtDeco || bb.Style == BStyle.Shop)) Awnings(block, bb, tb.Buildings, ref rng);
        }

        /// <summary>Hip roof with eaves overhang; ridge along the longer axis.</summary>
        public static void HipRoof(MeshBuilder mb, float minX, float minZ, float maxX, float maxZ, float y, float overhang, float pitchTan)
        {
            float ex0 = minX - overhang, ex1 = maxX + overhang, ez0 = minZ - overhang, ez1 = maxZ + overhang;
            float w = ex1 - ex0, d = ez1 - ez0;
            float cx = (ex0 + ex1) * 0.5f, cz = (ez0 + ez1) * 0.5f;
            Vector3 SW = new Vector3(ex0, y, ez0), SE = new Vector3(ex1, y, ez0), NE = new Vector3(ex1, y, ez1), NW = new Vector3(ex0, y, ez1);
            if (w >= d)
            {
                float rise = d * 0.5f * pitchTan;
                Vector3 RW = new Vector3(ex0 + d * 0.5f, y + rise, cz), RE = new Vector3(ex1 - d * 0.5f, y + rise, cz);
                mb.Quad(SW, RW, RE, SE);
                mb.Quad(NE, RE, RW, NW);
                mb.Triangle(NW, RW, SW);
                mb.Triangle(SE, RE, NE);
            }
            else
            {
                float rise = w * 0.5f * pitchTan;
                Vector3 RS = new Vector3(cx, y + rise, ez0 + w * 0.5f), RN = new Vector3(cx, y + rise, ez1 - w * 0.5f);
                mb.Quad(NW, RN, RS, SW);
                mb.Quad(SE, RS, RN, NE);
                mb.Triangle(SW, RS, SE);
                mb.Triangle(NE, RN, NW);
            }
            // Soffit so the eaves are not see-through from the street.
            mb.Quad(SW, SE, NE, NW);
        }

        /// <summary>Picks the building face closest to a street; returns its outward normal yaw (local -Z faces the street).</summary>
        private static float StreetFacingYaw(Block block, in BuildingBox bb, out Vector3 faceCenter, out float faceWidth)
        {
            float midX = (bb.MinX + bb.MaxX) * 0.5f, midZ = (bb.MinZ + bb.MaxZ) * 0.5f;
            bool[] roads = { block.RoadS, block.RoadN, block.RoadW, block.RoadE };
            float[] dists = { bb.MinZ - block.LotMinZ, block.LotMaxZ - bb.MaxZ, bb.MinX - block.LotMinX, block.LotMaxX - bb.MaxX };
            float[] yaws = { 0f, Mathf.PI, Mathf.PI * 0.5f, -Mathf.PI * 0.5f };
            int best = 0;
            float bestScore = float.MaxValue;
            for (int i = 0; i < 4; i++)
            {
                float score = dists[i] + (roads[i] ? 0f : 60f);
                if (score < bestScore)
                {
                    bestScore = score;
                    best = i;
                }
            }
            switch (best)
            {
                case 0: faceCenter = new Vector3(midX, bb.BaseY, bb.MinZ); faceWidth = bb.Width; break;
                case 1: faceCenter = new Vector3(midX, bb.BaseY, bb.MaxZ); faceWidth = bb.Width; break;
                case 2: faceCenter = new Vector3(bb.MinX, bb.BaseY, midZ); faceWidth = bb.Depth; break;
                default: faceCenter = new Vector3(bb.MaxX, bb.BaseY, midZ); faceWidth = bb.Depth; break;
            }
            return yaws[best];
        }

        private static readonly Color32[] NeonColors =
        {
            MeshBuilder.Rgba(1f, 0.16f, 0.55f), MeshBuilder.Rgba(0.1f, 0.95f, 0.85f), MeshBuilder.Rgba(0.62f, 0.3f, 1f),
            MeshBuilder.Rgba(1f, 0.55f, 0.12f), MeshBuilder.Rgba(0.25f, 0.6f, 1f), MeshBuilder.Rgba(0.4f, 1f, 0.35f),
        };

        private static readonly Color32[] AdColors =
        {
            MeshBuilder.Rgba(1f, 0.25f, 0.4f), MeshBuilder.Rgba(0.2f, 0.85f, 1f), MeshBuilder.Rgba(1f, 0.85f, 0.25f),
            MeshBuilder.Rgba(0.95f, 0.95f, 0.98f), MeshBuilder.Rgba(0.65f, 0.35f, 1f), MeshBuilder.Rgba(1f, 0.5f, 0.15f),
        };

        private static void CrownLights(MeshBuilder props, in BuildingBox bb, int level)
        {
            Color32 c = bb.Seed < 0.33f ? MeshBuilder.Rgba(0.85f, 0.95f, 1f) : (bb.Seed < 0.66f ? MeshBuilder.Rgba(0.2f, 0.9f, 1f) : MeshBuilder.Rgba(0.85f, 0.35f, 1f));
            props.ResetTransform();
            PropFactory.Paint(props, c, 0.6f, 0f, Emit.Neon);
            float y = bb.TopY + 0.6f;
            float t = level == 0 ? 0.3f : 0.8f;
            props.Box(new Vector3((bb.MinX + bb.MaxX) * 0.5f, y, bb.MinZ - 0.05f), new Vector3(bb.Width + 0.2f, t, t));
            props.Box(new Vector3((bb.MinX + bb.MaxX) * 0.5f, y, bb.MaxZ + 0.05f), new Vector3(bb.Width + 0.2f, t, t));
            props.Box(new Vector3(bb.MinX - 0.05f, y, (bb.MinZ + bb.MaxZ) * 0.5f), new Vector3(t, t, bb.Depth));
            props.Box(new Vector3(bb.MaxX + 0.05f, y, (bb.MinZ + bb.MaxZ) * 0.5f), new Vector3(t, t, bb.Depth));
        }

        private static void Spire(MeshBuilder props, in BuildingBox bb)
        {
            props.ResetTransform();
            float cx = (bb.MinX + bb.MaxX) * 0.5f, cz = (bb.MinZ + bb.MaxZ) * 0.5f;
            float h = 25f + bb.Seed * 25f;
            PropFactory.Paint(props, MeshBuilder.Rgba(0.7f, 0.72f, 0.75f), 0.7f, 0.9f);
            props.Cylinder(new Vector3(cx, bb.TopY, cz), 1.2f, 0.25f, h, 6, false);
            PropFactory.Paint(props, MeshBuilder.Rgba(1f, 0.1f, 0.05f), 0.5f, 0f, Emit.Aviation);
            props.Box(new Vector3(cx, bb.TopY + h + 0.3f, cz), new Vector3(0.6f, 0.6f, 0.6f));
        }

        private static void RoofDetails(Block block, in BuildingBox bb, TileBuild tb, ref Rng rng)
        {
            var props = tb.Props;
            props.ResetTransform();
            float w = bb.Width, d = bb.Depth;
            if ((bb.Flags & BFlags.RoofDetails) != 0 && w > 8f && d > 8f)
            {
                int units = rng.Range(1, 5);
                for (int i = 0; i < units; i++)
                {
                    float ux = rng.Range(bb.MinX + 2.5f, bb.MaxX - 2.5f), uz = rng.Range(bb.MinZ + 2.5f, bb.MaxZ - 2.5f);
                    float sx = rng.Range(1.4f, 3.2f), sz = rng.Range(1.2f, 2.6f), sy = rng.Range(0.9f, 1.8f);
                    PropFactory.Paint(props, MeshBuilder.Rgba(0.68f, 0.69f, 0.7f), 0.45f, 0.6f);
                    props.Box(new Vector3(ux, bb.TopY + sy * 0.5f, uz), new Vector3(sx, sy, sz));
                    PropFactory.Paint(props, MeshBuilder.Rgba(0.15f, 0.15f, 0.16f), 0.3f, 0.5f);
                    props.Cylinder(new Vector3(ux, bb.TopY + sy, uz), sz * 0.3f, sz * 0.3f, 0.12f, 8, true);
                }
                if (w > 18f && d > 18f && rng.Chance(0.6f))
                {
                    float px = (bb.MinX + bb.MaxX) * 0.5f + rng.Range(-w, w) * 0.2f, pz = (bb.MinZ + bb.MaxZ) * 0.5f + rng.Range(-d, d) * 0.2f;
                    tb.Buildings.Param = new Vector2((int)BStyle.Concrete + 0.5f, 0f);
                    tb.Buildings.Color = new Color32((byte)(bb.Color.r * 0.8f), (byte)(bb.Color.g * 0.8f), (byte)(bb.Color.b * 0.8f), 0);
                    tb.Buildings.Box(new Vector3(px, bb.TopY + 2.2f, pz), new Vector3(Mathf.Min(8f, w * 0.3f), 4.4f, Mathf.Min(6f, d * 0.3f)));
                }
            }
            if ((bb.Flags & BFlags.WaterTank) != 0 && w > 8f && d > 8f)
            {
                float tx = bb.MinX + w * rng.Range(0.25f, 0.75f), tz = bb.MinZ + d * rng.Range(0.25f, 0.75f);
                PropFactory.Paint(props, MeshBuilder.Rgba(0.28f, 0.22f, 0.16f), 0.3f);
                for (int i = 0; i < 4; i++)
                {
                    float a = i * Mathf.PI * 0.5f + 0.785f;
                    props.Beam(new Vector3(tx + Mathf.Sin(a) * 1.4f, bb.TopY, tz + Mathf.Cos(a) * 1.4f), new Vector3(tx + Mathf.Sin(a) * 1.2f, bb.TopY + 3f, tz + Mathf.Cos(a) * 1.2f), 0.18f, 0.18f);
                }
                PropFactory.Paint(props, MeshBuilder.Rgba(0.45f, 0.33f, 0.22f), 0.25f);
                props.Cylinder(new Vector3(tx, bb.TopY + 3f, tz), 1.8f, 1.8f, 3.6f, 10, false);
                props.Cylinder(new Vector3(tx, bb.TopY + 6.6f, tz), 1.9f, 0.1f, 1.2f, 10, false);
            }
            if ((bb.Flags & BFlags.Helipad) != 0)
            {
                float r = Mathf.Min(w, d) * 0.35f;
                float cx = (bb.MinX + bb.MaxX) * 0.5f, cz = (bb.MinZ + bb.MaxZ) * 0.5f;
                PropFactory.Paint(props, MeshBuilder.Rgba(0.9f, 0.75f, 0.1f), 0.3f);
                props.Cylinder(new Vector3(cx, bb.TopY, cz), r, r, 0.3f, 16, true);
                PropFactory.Paint(props, MeshBuilder.Rgba(0.16f, 0.17f, 0.18f), 0.3f);
                props.Cylinder(new Vector3(cx, bb.TopY, cz), r - 0.5f, r - 0.5f, 0.33f, 16, true);
            }
            if ((bb.Flags & BFlags.Billboard) != 0 && w > 10f)
            {
                float yaw = StreetFacingYaw(block, bb, out var face, out float faceW);
                Vector3 inward = ApexMath.RotY(Vector3.forward, yaw);
                float bw = Mathf.Min(12f, faceW * 0.7f), bh = bw * 0.45f;
                props.SetTransform(new Vector3(face.x, bb.TopY, face.z) + inward * 2.5f, yaw);
                PropFactory.Billboard(props, bw, bh, AdColors[ApexMath.FloorToInt(bb.Seed * 97f) % AdColors.Length]);
                props.ResetTransform();
            }
        }

        private static void NeonFin(Block block, in BuildingBox bb, MeshBuilder props, ref Rng rng)
        {
            float yaw = StreetFacingYaw(block, bb, out var face, out _);
            Color32 neon = NeonColors[rng.Range(0, NeonColors.Length)];
            props.SetTransform(new Vector3(face.x, 0f, face.z), yaw);
            float y0 = bb.BaseY + 4.2f, y1 = bb.TopY + 3.5f;
            PropFactory.Paint(props, bb.Color, 0.35f);
            props.Box(new Vector3(0f, (y0 + y1) * 0.5f, -0.75f), new Vector3(0.4f, y1 - y0, 1.5f));
            PropFactory.Paint(props, neon, 0.6f, 0f, Emit.Neon);
            props.Box(new Vector3(0f, (y0 + y1) * 0.5f, -1.53f), new Vector3(0.14f, y1 - y0, 0.08f));
            props.Box(new Vector3(-0.22f, (y0 + y1) * 0.5f, -1.0f), new Vector3(0.05f, y1 - y0 - 0.6f, 0.08f));
            props.Box(new Vector3(0.22f, (y0 + y1) * 0.5f, -1.0f), new Vector3(0.05f, y1 - y0 - 0.6f, 0.08f));
            // Horizontal neon band over the storefront.
            float faceHalf = (Mathf.Abs(Mathf.Sin(yaw)) > 0.5f ? bb.Depth : bb.Width) * 0.5f - 0.5f;
            PropFactory.Paint(props, NeonColors[rng.Range(0, NeonColors.Length)], 0.6f, 0f, Emit.Neon);
            props.Box(new Vector3(0f, bb.BaseY + 3.95f, -0.12f), new Vector3(faceHalf * 2f, 0.1f, 0.1f));
            props.ResetTransform();
        }

        private static readonly Color32[] AwningColors =
        {
            MeshBuilder.Rgba(0.75f, 0.12f, 0.16f), MeshBuilder.Rgba(0.1f, 0.35f, 0.3f), MeshBuilder.Rgba(0.12f, 0.16f, 0.35f),
            MeshBuilder.Rgba(0.92f, 0.9f, 0.85f), MeshBuilder.Rgba(0.95f, 0.55f, 0.6f), MeshBuilder.Rgba(0.2f, 0.6f, 0.65f),
        };

        private static void Awnings(Block block, in BuildingBox bb, MeshBuilder buildings, ref Rng rng)
        {
            if (!rng.Chance(0.65f)) return;
            float yaw = StreetFacingYaw(block, bb, out var face, out float faceW);
            if (faceW < 6f) return;
            buildings.SetTransform(new Vector3(face.x, 0f, face.z), yaw);
            Color32 c = AwningColors[rng.Range(0, AwningColors.Length)];
            buildings.Color = new Color32(c.r, c.g, c.b, 0);
            buildings.Param = new Vector2((int)BStyle.Concrete + 0.3f, 0f);
            float y = bb.BaseY + 3.25f;
            float depth = 1.4f;
            Vector3 a = new Vector3(-(faceW * 0.5f - 0.8f), y + 0.45f, 0f), b = new Vector3(faceW * 0.5f - 0.8f, y + 0.45f, 0f);
            Vector3 c2 = new Vector3(faceW * 0.5f - 0.8f, y, -depth), d = new Vector3(-(faceW * 0.5f - 0.8f), y, -depth);
            // Sloped canvas (top + underside) and a front valance.
            buildings.Quad(d, a, b, c2);
            buildings.Quad(c2, b, a, d);
            buildings.Box(new Vector3(0f, y - 0.15f, -depth), new Vector3(faceW - 1.6f, 0.3f, 0.04f));
            buildings.ResetTransform();
        }

        private static void BuildProp(int level, in Prop p, TileBuild tb)
        {
            bool detailed = level == 0;
            switch (p.Kind)
            {
                case PropKind.Palm:
                    if (level > 1) return;
                    tb.Foliage.SetTransform(p.Pos, p.Yaw);
                    PropFactory.Palm(tb.Foliage, p.Scale, p.Seed, detailed);
                    break;
                case PropKind.Tree:
                    if (level > 1) return;
                    tb.Foliage.SetTransform(p.Pos, p.Yaw);
                    PropFactory.Tree(tb.Foliage, p.Scale, p.Seed, detailed);
                    break;
                case PropKind.Conifer:
                    if (level > 1) return;
                    tb.Foliage.SetTransform(p.Pos, p.Yaw);
                    PropFactory.Conifer(tb.Foliage, p.Scale, p.Seed, detailed);
                    break;
                case PropKind.Cypress:
                    if (level > 1) return;
                    tb.Foliage.SetTransform(p.Pos, p.Yaw);
                    PropFactory.Cypress(tb.Foliage, p.Scale, p.Seed, detailed);
                    break;
                case PropKind.Pool:
                    if (level > 1) return;
                    tb.Props.SetTransform(p.Pos, p.Yaw);
                    PropFactory.Pool(tb.Props, p.Size);
                    break;
                case PropKind.Fountain:
                    if (level > 0) return;
                    tb.Props.SetTransform(p.Pos, p.Yaw);
                    PropFactory.Fountain(tb.Props, p.Scale);
                    break;
                case PropKind.Tank:
                    if (level > 2) return;
                    tb.Props.SetTransform(p.Pos, p.Yaw);
                    PropFactory.Tank(tb.Props, p.Scale, p.Seed);
                    break;
                case PropKind.Stack:
                    if (level > 2) return;
                    tb.Props.SetTransform(p.Pos, p.Yaw);
                    PropFactory.Stack(tb.Props, p.Scale);
                    break;
                case PropKind.Crane:
                    tb.Props.SetTransform(p.Pos, p.Yaw);
                    PropFactory.Crane(tb.Props, p.Color, level <= 1);
                    break;
                case PropKind.Plane:
                    if (level > 2) return;
                    tb.Props.SetTransform(p.Pos, p.Yaw);
                    PropFactory.Plane(tb.Props, p.Seed);
                    break;
                case PropKind.ControlTower:
                    tb.Props.SetTransform(p.Pos, p.Yaw);
                    PropFactory.ControlTower(tb.Props);
                    break;
                case PropKind.Lifeguard:
                    if (level > 1) return;
                    tb.Props.SetTransform(p.Pos, p.Yaw);
                    PropFactory.Lifeguard(tb.Props, p.Color);
                    break;
                case PropKind.Umbrella:
                    if (level > 0) return;
                    tb.Props.SetTransform(p.Pos, p.Yaw);
                    PropFactory.Umbrella(tb.Props, p.Color);
                    break;
                case PropKind.Bench:
                    if (level > 0) return;
                    tb.Props.SetTransform(p.Pos, p.Yaw);
                    PropFactory.Bench(tb.Props);
                    break;
                case PropKind.ParkedCar:
                    if (level > 0) return;
                    tb.Props.SetTransform(p.Pos, p.Yaw);
                    var bodies = ParkedBodies;
                    PropFactory.Car(tb.Props, bodies[ApexMath.FloorToInt(p.Seed * 1000f) % bodies.Length], p.Color, false);
                    break;
            }
            tb.Props.ResetTransform();
            tb.Foliage.ResetTransform();
        }

        private static readonly PropFactory.CarBody[] ParkedBodies =
        {
            PropFactory.CarBody.Sedan, PropFactory.CarBody.Sedan, PropFactory.CarBody.Suv, PropFactory.CarBody.Coupe,
            PropFactory.CarBody.Pickup, PropFactory.CarBody.Sedan, PropFactory.CarBody.Van, PropFactory.CarBody.Suv,
        };

        // ------------------------------------------------------------------ street furniture

        public const float LampSpacing = 100f / 3f;
        public const float LampOffset = 100f / 6f;

        private static void BuildStreetFurniture(float x0, float z0, float size, MeshBuilder props)
        {
            int i0x = ApexMath.FloorToInt(x0 / WorldMap.Grid), i1x = ApexMath.FloorToInt((x0 + size) / WorldMap.Grid);
            int i0z = ApexMath.FloorToInt(z0 / WorldMap.Grid), i1z = ApexMath.FloorToInt((z0 + size) / WorldMap.Grid);
            for (int ix = i0x; ix < i1x; ix++)
            {
                for (int iz = i0z; iz < i1z; iz++)
                {
                    float lx = ix * WorldMap.Grid, lz = iz * WorldMap.Grid;
                    // Lamps along the north-running street at x = lx (segment iz).
                    if (WorldMap.RoadSegment(0, ix, iz))
                    {
                        float lat = WorldMap.RoadHalfWidth(ix) + 0.6f;
                        for (int k = 0; k < 3; k++)
                        {
                            float z = lz + LampOffset + k * LampSpacing;
                            props.SetTransform(new Vector3(lx + lat, WorldMap.SidewalkY, z), -Mathf.PI * 0.5f);
                            PropFactory.StreetLamp(props);
                            props.SetTransform(new Vector3(lx - lat, WorldMap.SidewalkY, z), Mathf.PI * 0.5f);
                            PropFactory.StreetLamp(props);
                        }
                    }
                    // Lamps along the east-running street at z = lz (segment ix).
                    if (WorldMap.RoadSegment(1, iz, ix))
                    {
                        float lat = WorldMap.RoadHalfWidth(iz) + 0.6f;
                        for (int k = 0; k < 3; k++)
                        {
                            float x = lx + LampOffset + k * LampSpacing;
                            props.SetTransform(new Vector3(x, WorldMap.SidewalkY, lz + lat), Mathf.PI);
                            PropFactory.StreetLamp(props);
                            props.SetTransform(new Vector3(x, WorldMap.SidewalkY, lz - lat), 0f);
                            PropFactory.StreetLamp(props);
                        }
                    }
                    // Signals at the intersection (lx, lz).
                    bool alongZ = WorldMap.RoadSegment(0, ix, iz) || WorldMap.RoadSegment(0, ix, iz - 1);
                    bool alongX = WorldMap.RoadSegment(1, iz, ix) || WorldMap.RoadSegment(1, iz, ix - 1);
                    if (alongZ && alongX)
                    {
                        float rhx = WorldMap.RoadHalfWidth(ix), rhz = WorldMap.RoadHalfWidth(iz);
                        float ox = rhx + 1.1f, oz = rhz + 1.1f;
                        props.SetTransform(new Vector3(lx + ox, WorldMap.SidewalkY, lz + oz), -Mathf.PI * 0.5f);
                        PropFactory.SignalPole(props, rhx + 0.4f, 0);
                        props.SetTransform(new Vector3(lx - ox, WorldMap.SidewalkY, lz - oz), Mathf.PI * 0.5f);
                        PropFactory.SignalPole(props, rhx + 0.4f, 0);
                        props.SetTransform(new Vector3(lx + ox, WorldMap.SidewalkY, lz - oz), 0f);
                        PropFactory.SignalPole(props, rhz + 0.4f, 1);
                        props.SetTransform(new Vector3(lx - ox, WorldMap.SidewalkY, lz + oz), Mathf.PI);
                        PropFactory.SignalPole(props, rhz + 0.4f, 1);
                    }
                }
            }
            props.ResetTransform();
        }

        // ------------------------------------------------------------------ decks

        private static Vector3 Perp(Deck deck, int i)
        {
            var pts = deck.Points;
            Vector3 dir;
            if (i == 0) dir = pts[1] - pts[0];
            else if (i == pts.Length - 1) dir = pts[i] - pts[i - 1];
            else dir = (pts[i + 1] - pts[i - 1]);
            dir.y = 0f;
            dir.Normalize();
            return new Vector3(dir.z, 0f, -dir.x); // right-hand side of travel
        }

        private static void BuildDecks(int level, float x0, float z0, float size, TileBuild tb)
        {
            var mb = tb.Decks;
            for (int di = 0; di < WorldMap.Decks.Count; di++)
            {
                var deck = WorldMap.Decks[di];
                var pts = deck.Points;
                bool elevated = deck.Kind == DeckKind.Highway || deck.Kind == DeckKind.Causeway || deck.Kind == DeckKind.KeysBridge;
                for (int i = 0; i < pts.Length - 1; i++)
                {
                    Vector3 a = pts[i], b = pts[i + 1];
                    float mx = (a.x + b.x) * 0.5f, mz = (a.z + b.z) * 0.5f;
                    if (mx < x0 || mx >= x0 + size || mz < z0 || mz >= z0 + size) continue;
                    Vector3 pa = Perp(deck, i) * deck.HalfWidth, pb = Perp(deck, i + 1) * deck.HalfWidth;
                    float sa = deck.Cumulative[i], sb = deck.Cumulative[i + 1];
                    float hw = deck.HalfWidth;

                    // Running surface: TEXCOORD0 = (lateral metres, distance along); TEXCOORD1 = (kind, lanes | runway length).
                    mb.Color = MeshBuilder.Rgba(0.2f, 0.2f, 0.21f, 1f);
                    mb.Param = new Vector2((int)deck.Kind, deck.Kind == DeckKind.Runway ? deck.Length : deck.LanesPerSide);
                    Vector3 al = a - pa, ar = a + pa, bl = b - pb, br = b + pb;
                    mb.Quad(al, bl, br, ar, new Vector2(-hw, sa), new Vector2(-hw, sb), new Vector2(hw, sb), new Vector2(hw, sa));

                    // Structure (concrete).
                    float thick = elevated ? 1.6f : 2.5f;
                    mb.Color = MeshBuilder.Rgba(0.62f, 0.61f, 0.58f, 0f);
                    Vector3 down = Vector3.down * thick;
                    mb.Quad(ar + down, ar, br, br + down); // right side
                    mb.Quad(bl + down, bl, al, al + down); // left side
                    if (elevated) mb.Quad(al + down, ar + down, br + down, bl + down); // soffit

                    if (deck.Barriers && level <= 1)
                    {
                        Vector3 inset = Perp(deck, i) * 0.35f, insetB = Perp(deck, i + 1) * 0.35f;
                        Vector3 up = Vector3.up * 0.95f;
                        // Outer jersey barriers, both sides, plus a median barrier for highways.
                        BarrierStrip(mb, ar - inset, br - insetB, up, inset.normalized * 0.25f);
                        BarrierStrip(mb, bl + insetB, al + inset, up, -inset.normalized * 0.25f);
                        if (deck.Kind == DeckKind.Highway) BarrierStrip(mb, a, b, up * 0.9f, inset.normalized * 0.2f);
                    }

                    bool pillarHere = deck.Pillars && level <= 2 && (i % (level == 2 ? 4 : 2)) == 0 && a.y > WorldMap.LandY + 2.5f;
                    if (pillarHere)
                    {
                        float ground = Mathf.Min(WorldMap.TerrainHeight(a.x, a.z), WorldMap.LandY);
                        if (ground < 0f) ground = -8f;
                        float top = a.y - thick;
                        mb.Color = MeshBuilder.Rgba(0.6f, 0.59f, 0.56f, 0f);
                        Vector3 side = Perp(deck, i);
                        Vector3 fwd = new Vector3(-side.z, 0f, side.x);
                        if (deck.Kind == DeckKind.Highway)
                        {
                            mb.Box(new Vector3(a.x, (ground + top) * 0.5f, a.z), new Vector3(1.4f, top - ground, 1.4f));
                            CapBeam(mb, a, side, fwd, hw * 0.92f, top);
                        }
                        else
                        {
                            for (int s = -1; s <= 1; s += 2)
                            {
                                Vector3 p = a + side * (hw * 0.55f * s);
                                mb.Box(new Vector3(p.x, (ground + top) * 0.5f, p.z), new Vector3(1.2f, top - ground, 1.2f));
                            }
                            CapBeam(mb, a, side, fwd, hw * 0.8f, top);
                        }
                    }

                    if (level == 0 && deck.Kind == DeckKind.Highway)
                    {
                        // Median lamps every 50 m starting at 25 m: the deck shader lights the road from the same spots.
                        float first = Mathf.Ceil((sa - 25f) / 50f) * 50f + 25f;
                        for (float s = first; s < sb; s += 50f)
                        {
                            Vector3 p = deck.Sample(s, out Vector3 tan);
                            tb.Props.SetTransform(new Vector3(p.x, p.y + 0.9f, p.z), ApexMath.YawOf(tan.x, tan.z));
                            PropFactory.HighwayLamp(tb.Props);
                        }
                        tb.Props.ResetTransform();
                    }
                }
            }
        }

        private static void CapBeam(MeshBuilder mb, Vector3 center, Vector3 side, Vector3 fwd, float half, float top)
        {
            Vector3 l = center - side * half, r = center + side * half;
            l.y = r.y = top - 0.6f;
            mb.Beam(l, r, 1.6f, 1.2f);
        }

        private static void BarrierStrip(MeshBuilder mb, Vector3 a, Vector3 b, Vector3 up, Vector3 outward)
        {
            // Wedge-shaped jersey barrier along a->b: base width 2*|outward| tapering to the top.
            Vector3 o = outward;
            Vector3 aIn = a - o, aOut = a + o, bIn = b - o, bOut = b + o;
            Vector3 topA = a + up, topB = b + up;
            mb.Color = MeshBuilder.Rgba(0.72f, 0.71f, 0.68f, 0f);
            mb.Quad(aOut, topA, topB, bOut);
            mb.Quad(bIn, topB, topA, aIn);
        }
    }
}
