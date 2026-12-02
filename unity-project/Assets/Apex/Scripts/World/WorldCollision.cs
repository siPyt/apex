using UnityEngine;

namespace Apex
{
    /// <summary>
    /// Analytic collision against the generated city (no PhysX colliders needed): terrain, raised
    /// sidewalks, elevated decks, roofs and building walls. Cheap enough for phones.
    /// </summary>
    public static class WorldCollision
    {
        public const float WaterSurface = 0.05f;

        /// <summary>Walkable height under (x, z) for feet at <paramref name="footY"/>; the hero can skim water.</summary>
        public static float SurfaceHeight(float x, float z, float footY, float stepUp = 1.2f)
        {
            float h = Mathf.Max(WorldMap.TerrainHeight(x, z), WaterSurface);
            var block = CityGen.BlockAt(x, z);
            if (block.HasSlab && x > block.SlabMinX && x < block.SlabMaxX && z > block.SlabMinZ && z < block.SlabMaxZ)
                h = Mathf.Max(h, WorldMap.SidewalkY);
            float deck = WorldMap.DeckHeightAt(x, z, footY, out _);
            if (!float.IsNaN(deck) && deck <= footY + stepUp) h = Mathf.Max(h, deck);
            var list = block.Buildings;
            for (int i = 0; i < list.Count; i++)
            {
                var b = list[i];
                if (b.TopY <= footY + stepUp && b.Contains(x, z, 0.05f)) h = Mathf.Max(h, b.TopY);
            }
            return h;
        }

        /// <summary>Ground for street-level agents (cars, pedestrians): terrain/slab/street only.</summary>
        public static float StreetHeight(float x, float z)
        {
            var block = CityGen.BlockAt(x, z);
            if (block.HasSlab && x > block.SlabMinX && x < block.SlabMaxX && z > block.SlabMinZ && z < block.SlabMaxZ) return WorldMap.SidewalkY;
            return Mathf.Max(WorldMap.TerrainHeight(x, z), WaterSurface);
        }

        /// <summary>Pushes a vertical capsule (circle in xz) out of building walls. Returns true if it collided.</summary>
        public static bool ResolveWalls(ref float x, ref float z, float footY, float height, float radius)
        {
            bool hit = false;
            int bx0 = ApexMath.FloorToInt((x - radius) / WorldMap.Grid), bx1 = ApexMath.FloorToInt((x + radius) / WorldMap.Grid);
            int bz0 = ApexMath.FloorToInt((z - radius) / WorldMap.Grid), bz1 = ApexMath.FloorToInt((z + radius) / WorldMap.Grid);
            for (int bx = bx0; bx <= bx1; bx++)
            {
                for (int bz = bz0; bz <= bz1; bz++)
                {
                    var list = CityGen.GetBlock(bx, bz).Buildings;
                    for (int i = 0; i < list.Count; i++)
                    {
                        var b = list[i];
                        if (b.TopY < footY + 0.45f || b.BaseY > footY + height) continue;
                        float cx = Mathf.Clamp(x, b.MinX, b.MaxX), cz = Mathf.Clamp(z, b.MinZ, b.MaxZ);
                        float dx = x - cx, dz = z - cz;
                        float d2 = dx * dx + dz * dz;
                        if (d2 >= radius * radius) continue;
                        if (d2 > 1e-8f)
                        {
                            float d = Mathf.Sqrt(d2);
                            x = cx + dx / d * radius;
                            z = cz + dz / d * radius;
                        }
                        else
                        {
                            // Centre inside the box: exit through the nearest face.
                            float l = x - b.MinX, r = b.MaxX - x, s = z - b.MinZ, n = b.MaxZ - z;
                            float m = Mathf.Min(Mathf.Min(l, r), Mathf.Min(s, n));
                            if (m == l) x = b.MinX - radius;
                            else if (m == r) x = b.MaxX + radius;
                            else if (m == s) z = b.MinZ - radius;
                            else z = b.MaxZ + radius;
                        }
                        hit = true;
                    }
                }
            }
            return hit;
        }

        public static bool PointBlocked(Vector3 p, float pad)
        {
            if (p.y < Mathf.Max(WorldMap.TerrainHeight(p.x, p.z), WaterSurface) + pad * 0.5f) return true;
            var list = CityGen.BlockAt(p.x, p.z).Buildings;
            for (int i = 0; i < list.Count; i++)
            {
                var b = list[i];
                if (p.y > b.BaseY - pad && p.y < b.TopY + pad && b.Contains(p.x, p.z, pad)) return true;
            }
            return false;
        }

        /// <summary>Marches from a to b; returns the free fraction (1 = unobstructed).</summary>
        public static float SegmentCast(Vector3 a, Vector3 b, float pad, float step = 0.75f)
        {
            float len = Vector3.Distance(a, b);
            if (len < 1e-3f) return 1f;
            int steps = Mathf.Clamp(Mathf.CeilToInt(len / step), 1, 400);
            for (int i = 1; i <= steps; i++)
            {
                float t = i / (float)steps;
                if (PointBlocked(Vector3.Lerp(a, b, t), pad)) return Mathf.Max(0f, (i - 1) / (float)steps);
            }
            return 1f;
        }

        /// <summary>Ray against ground + buildings. Returns true with the hit point.</summary>
        public static bool Raycast(Vector3 origin, Vector3 dir, float maxDistance, out Vector3 hit)
        {
            dir.Normalize();
            float t = 0f;
            float step = 1.5f;
            Vector3 prev = origin;
            while (t < maxDistance)
            {
                t = Mathf.Min(maxDistance, t + step);
                Vector3 p = origin + dir * t;
                if (PointBlocked(p, 0f))
                {
                    // Refine between prev and p.
                    Vector3 lo = prev, hi = p;
                    for (int i = 0; i < 6; i++)
                    {
                        Vector3 mid = (lo + hi) * 0.5f;
                        if (PointBlocked(mid, 0f)) hi = mid;
                        else lo = mid;
                    }
                    hit = hi;
                    return true;
                }
                prev = p;
                step = Mathf.Min(6f, step * 1.15f);
            }
            hit = origin + dir * maxDistance;
            return false;
        }
    }
}
