using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;

namespace Apex
{
    /// <summary>
    /// Accumulates procedural geometry. Front faces use Unity's clockwise winding:
    /// for a quad a-b-c-d (clockwise seen from outside) the outward normal is Cross(b - a, c - a).
    /// Everything except <see cref="ToMesh"/> is plain C# so it can be unit tested outside Unity.
    /// </summary>
    public sealed class MeshBuilder
    {
        public readonly List<Vector3> Pos;
        public readonly List<Vector3> Nrm;
        public readonly List<Vector2> Uv0;
        public readonly List<Vector2> Uv1;
        public readonly List<Color32> Col;
        public readonly List<int> Idx;
        public readonly List<int> Bone;

        /// <summary>Vertex colour applied to subsequently added vertices.</summary>
        public Color32 Color = new Color32(255, 255, 255, 255);

        /// <summary>TEXCOORD1 applied to subsequently added vertices (shader-specific parameters).</summary>
        public Vector2 Param;

        /// <summary>Bone index for subsequently added vertices (skinned builders only).</summary>
        public int CurrentBone;

        // Optional local transform (origin + yaw + uniform scale) applied to added geometry.
        private Vector3 _origin;
        private float _sin, _cos = 1f;
        private float _scale = 1f;

        public MeshBuilder(int capacity = 1024, bool skinned = false)
        {
            Pos = new List<Vector3>(capacity);
            Nrm = new List<Vector3>(capacity);
            Uv0 = new List<Vector2>(capacity);
            Uv1 = new List<Vector2>(capacity);
            Col = new List<Color32>(capacity);
            Idx = new List<int>(capacity * 2);
            Bone = skinned ? new List<int>(capacity) : null;
        }

        public int VertexCount => Pos.Count;
        public int TriangleCount => Idx.Count / 3;

        public void Clear()
        {
            Pos.Clear(); Nrm.Clear(); Uv0.Clear(); Uv1.Clear(); Col.Clear(); Idx.Clear();
            Bone?.Clear();
            ResetTransform();
        }

        public void SetTransform(Vector3 origin, float yawRadians, float scale = 1f)
        {
            _origin = origin;
            _sin = Mathf.Sin(yawRadians);
            _cos = Mathf.Cos(yawRadians);
            _scale = scale;
        }

        public void ResetTransform()
        {
            _origin = Vector3.zero;
            _sin = 0f;
            _cos = 1f;
            _scale = 1f;
        }

        public Vector3 TP(Vector3 p)
        {
            p *= _scale;
            return new Vector3(p.x * _cos + p.z * _sin + _origin.x, p.y + _origin.y, -p.x * _sin + p.z * _cos + _origin.z);
        }

        public Vector3 TN(Vector3 n) => new Vector3(n.x * _cos + n.z * _sin, n.y, -n.x * _sin + n.z * _cos);

        public static Color32 Rgba(float r, float g, float b, float a = 1f)
        {
            return new Color32((byte)(Mathf.Clamp01(r) * 255f + 0.5f), (byte)(Mathf.Clamp01(g) * 255f + 0.5f), (byte)(Mathf.Clamp01(b) * 255f + 0.5f), (byte)(Mathf.Clamp01(a) * 255f + 0.5f));
        }

        public static Color32 Hex(uint rgb, float alpha = 1f)
        {
            return new Color32((byte)((rgb >> 16) & 0xFF), (byte)((rgb >> 8) & 0xFF), (byte)(rgb & 0xFF), (byte)(Mathf.Clamp01(alpha) * 255f + 0.5f));
        }

        /// <summary>Adds a vertex already in builder space (no transform).</summary>
        public int AddRaw(Vector3 p, Vector3 n, Vector2 uv)
        {
            Pos.Add(p);
            Nrm.Add(n);
            Uv0.Add(uv);
            Uv1.Add(Param);
            Col.Add(Color);
            Bone?.Add(CurrentBone);
            return Pos.Count - 1;
        }

        /// <summary>Adds a vertex in local space (current transform applied).</summary>
        public int Add(Vector3 p, Vector3 n, Vector2 uv) => AddRaw(TP(p), TN(n), uv);

        public void Tri(int a, int b, int c)
        {
            Idx.Add(a); Idx.Add(b); Idx.Add(c);
        }

        /// <summary>Quad in local space, clockwise seen from the front. Flat normal.</summary>
        public void Quad(Vector3 a, Vector3 b, Vector3 c, Vector3 d, Vector2 ua, Vector2 ub, Vector2 uc, Vector2 ud)
        {
            Vector3 n = Vector3.Cross(b - a, c - a);
            float len = n.magnitude;
            n = len > 1e-8f ? n / len : Vector3.up;
            int i = Add(a, n, ua);
            Add(b, n, ub);
            Add(c, n, uc);
            Add(d, n, ud);
            Tri(i, i + 1, i + 2);
            Tri(i, i + 2, i + 3);
        }

        public void Quad(Vector3 a, Vector3 b, Vector3 c, Vector3 d)
        {
            Quad(a, b, c, d, new Vector2(0, 0), new Vector2(0, 1), new Vector2(1, 1), new Vector2(1, 0));
        }

        /// <summary>Triangle in local space, clockwise seen from the front. UV = local xz.</summary>
        public void Triangle(Vector3 a, Vector3 b, Vector3 c)
        {
            Vector3 n = Vector3.Cross(b - a, c - a);
            float len = n.magnitude;
            n = len > 1e-8f ? n / len : Vector3.up;
            int i = Add(a, n, new Vector2(a.x, a.z));
            Add(b, n, new Vector2(b.x, b.z));
            Add(c, n, new Vector2(c.x, c.z));
            Tri(i, i + 1, i + 2);
        }

        /// <summary>
        /// Building facade wall from p0 to p1 (xz, local space). Outward normal is to the right of p0-&gt;p1,
        /// so footprints must be walked counter-clockwise seen from above (x right, z up).
        /// UV0 = (metres from the face centre, metres above <paramref name="baseY"/>); Param.y = half width.
        /// </summary>
        public void Facade(Vector2 p0, Vector2 p1, float y0, float y1, float baseY)
        {
            float len = Vector2.Distance(p0, p1);
            if (len < 0.01f || y1 - y0 < 0.01f) return;
            Vector2 saved = Param;
            Param = new Vector2(saved.x, len * 0.5f);
            float h = len * 0.5f;
            Quad(new Vector3(p0.x, y0, p0.y), new Vector3(p0.x, y1, p0.y), new Vector3(p1.x, y1, p1.y), new Vector3(p1.x, y0, p1.y),
                new Vector2(-h, y0 - baseY), new Vector2(-h, y1 - baseY), new Vector2(h, y1 - baseY), new Vector2(h, y0 - baseY));
            Param = saved;
        }

        /// <summary>Axis-aligned (in local space) building mass: four facades + flat roof (UV = world xz).</summary>
        public void BuildingBox(float minX, float minZ, float maxX, float maxZ, float y0, float y1, float baseY, bool roof = true)
        {
            var sw = new Vector2(minX, minZ);
            var se = new Vector2(maxX, minZ);
            var ne = new Vector2(maxX, maxZ);
            var nw = new Vector2(minX, maxZ);
            Facade(sw, se, y0, y1, baseY);
            Facade(se, ne, y0, y1, baseY);
            Facade(ne, nw, y0, y1, baseY);
            Facade(nw, sw, y0, y1, baseY);
            if (roof) RoofQuad(minX, minZ, maxX, maxZ, y1);
        }

        public void RoofQuad(float minX, float minZ, float maxX, float maxZ, float y)
        {
            Vector3 a = new Vector3(minX, y, minZ), b = new Vector3(minX, y, maxZ), c = new Vector3(maxX, y, maxZ), d = new Vector3(maxX, y, minZ);
            Vector3 wa = TP(a), wb = TP(b), wc = TP(c), wd = TP(d);
            Quad(a, b, c, d, new Vector2(wa.x, wa.z), new Vector2(wb.x, wb.z), new Vector2(wc.x, wc.z), new Vector2(wd.x, wd.z));
        }

        /// <summary>Generic box centred at <paramref name="c"/> (local space) with size s.</summary>
        public void Box(Vector3 c, Vector3 s, bool bottom = false)
        {
            float x0 = c.x - s.x * 0.5f, x1 = c.x + s.x * 0.5f;
            float y0 = c.y - s.y * 0.5f, y1 = c.y + s.y * 0.5f;
            float z0 = c.z - s.z * 0.5f, z1 = c.z + s.z * 0.5f;
            // -Z face
            Quad(new Vector3(x0, y0, z0), new Vector3(x0, y1, z0), new Vector3(x1, y1, z0), new Vector3(x1, y0, z0),
                new Vector2(0, 0), new Vector2(0, s.y), new Vector2(s.x, s.y), new Vector2(s.x, 0));
            // +X face
            Quad(new Vector3(x1, y0, z0), new Vector3(x1, y1, z0), new Vector3(x1, y1, z1), new Vector3(x1, y0, z1),
                new Vector2(0, 0), new Vector2(0, s.y), new Vector2(s.z, s.y), new Vector2(s.z, 0));
            // +Z face
            Quad(new Vector3(x1, y0, z1), new Vector3(x1, y1, z1), new Vector3(x0, y1, z1), new Vector3(x0, y0, z1),
                new Vector2(0, 0), new Vector2(0, s.y), new Vector2(s.x, s.y), new Vector2(s.x, 0));
            // -X face
            Quad(new Vector3(x0, y0, z1), new Vector3(x0, y1, z1), new Vector3(x0, y1, z0), new Vector3(x0, y0, z0),
                new Vector2(0, 0), new Vector2(0, s.y), new Vector2(s.z, s.y), new Vector2(s.z, 0));
            // Top
            Quad(new Vector3(x0, y1, z0), new Vector3(x0, y1, z1), new Vector3(x1, y1, z1), new Vector3(x1, y1, z0),
                new Vector2(0, 0), new Vector2(0, s.z), new Vector2(s.x, s.z), new Vector2(s.x, 0));
            if (bottom)
            {
                Quad(new Vector3(x0, y0, z1), new Vector3(x0, y0, z0), new Vector3(x1, y0, z0), new Vector3(x1, y0, z1),
                    new Vector2(0, 0), new Vector2(0, s.z), new Vector2(s.x, s.z), new Vector2(s.x, 0));
            }
        }

        /// <summary>Box between two points with a rectangular cross-section (beams, poles, cables, booms).</summary>
        public void Beam(Vector3 a, Vector3 b, float width, float height)
        {
            Vector3 dir = b - a;
            float len = dir.magnitude;
            if (len < 1e-4f) return;
            Vector3 fwd = dir / len;
            Vector3 side = Vector3.Cross(Mathf.Abs(fwd.y) > 0.95f ? Vector3.forward : Vector3.up, fwd).normalized;
            Vector3 up = Vector3.Cross(fwd, side).normalized;
            Vector3 sx = side * (width * 0.5f), sy = up * (height * 0.5f);
            Vector3[] ca = { a - sx - sy, a - sx + sy, a + sx + sy, a + sx - sy };
            Vector3[] cb = { b - sx - sy, b - sx + sy, b + sx + sy, b + sx - sy };
            for (int i = 0; i < 4; i++)
            {
                int j = (i + 1) % 4;
                Quad(ca[i], cb[i], cb[j], ca[j], new Vector2(0, 0), new Vector2(len, 0), new Vector2(len, 1), new Vector2(0, 1));
            }
            Quad(ca[0], ca[1], ca[2], ca[3]);
            Quad(cb[0], cb[3], cb[2], cb[1]);
        }

        /// <summary>Vertical (optionally tapered) cylinder in local space with smooth side normals.</summary>
        public void Cylinder(Vector3 bottomCenter, float radiusBottom, float radiusTop, float height, int segments, bool capTop = true, bool capBottom = false)
        {
            segments = Mathf.Max(3, segments);
            int start = VertexCount;
            float slope = (radiusBottom - radiusTop) / Mathf.Max(height, 1e-4f);
            for (int i = 0; i <= segments; i++)
            {
                float t = i / (float)segments;
                float a = t * Mathf.PI * 2f;
                float s = Mathf.Sin(a), c = Mathf.Cos(a);
                Vector3 n = new Vector3(s, slope, c).normalized;
                Add(bottomCenter + new Vector3(s * radiusBottom, 0f, c * radiusBottom), n, new Vector2(t * 2f * Mathf.PI * radiusBottom, 0f));
                Add(bottomCenter + new Vector3(s * radiusTop, height, c * radiusTop), n, new Vector2(t * 2f * Mathf.PI * radiusTop, height));
            }
            for (int i = 0; i < segments; i++)
            {
                int b0 = start + i * 2, t0 = b0 + 1, b1 = b0 + 2, t1 = b0 + 3;
                Tri(b0, t1, t0);
                Tri(b0, b1, t1);
            }
            if (capTop && radiusTop > 1e-4f) Disc(bottomCenter + Vector3.up * height, radiusTop, segments, true);
            if (capBottom && radiusBottom > 1e-4f) Disc(bottomCenter, radiusBottom, segments, false);
        }

        public void Disc(Vector3 center, float radius, int segments, bool facingUp)
        {
            Vector3 n = facingUp ? Vector3.up : Vector3.down;
            int c = Add(center, n, new Vector2(0, 0));
            int first = VertexCount;
            for (int i = 0; i <= segments; i++)
            {
                float a = i / (float)segments * Mathf.PI * 2f;
                Add(center + new Vector3(Mathf.Sin(a) * radius, 0f, Mathf.Cos(a) * radius), n, new Vector2(Mathf.Sin(a), Mathf.Cos(a)));
            }
            for (int i = 0; i < segments; i++)
            {
                if (facingUp) Tri(c, first + i, first + i + 1);
                else Tri(c, first + i + 1, first + i);
            }
        }

        /// <summary>Cylinder whose axis runs along local X (wheels, pipes).</summary>
        public void CylinderX(Vector3 center, float radius, float width, int segments)
        {
            segments = Mathf.Max(3, segments);
            float hw = width * 0.5f;
            int start = VertexCount;
            for (int i = 0; i <= segments; i++)
            {
                float a = i / (float)segments * Mathf.PI * 2f;
                float s = Mathf.Sin(a), c = Mathf.Cos(a);
                Vector3 n = new Vector3(0f, c, s);
                Add(center + new Vector3(-hw, c * radius, s * radius), n, new Vector2(a, 0f));
                Add(center + new Vector3(hw, c * radius, s * radius), n, new Vector2(a, 1f));
            }
            for (int i = 0; i < segments; i++)
            {
                int l0 = start + i * 2, r0 = l0 + 1, l1 = l0 + 2, r1 = l0 + 3;
                Tri(l0, l1, r1);
                Tri(l0, r1, r0);
            }
            for (int side = -1; side <= 1; side += 2)
            {
                Vector3 n = new Vector3(side, 0f, 0f);
                int c0 = Add(center + new Vector3(side * hw, 0f, 0f), n, new Vector2(0.5f, 0.5f));
                int first = VertexCount;
                for (int i = 0; i <= segments; i++)
                {
                    float a = i / (float)segments * Mathf.PI * 2f;
                    Add(center + new Vector3(side * hw, Mathf.Cos(a) * radius, Mathf.Sin(a) * radius), n, new Vector2(Mathf.Cos(a), Mathf.Sin(a)));
                }
                for (int i = 0; i < segments; i++)
                {
                    if (side > 0) Tri(c0, first + i, first + i + 1);
                    else Tri(c0, first + i + 1, first + i);
                }
            }
        }

        /// <summary>Low-poly UV ellipsoid (local space).</summary>
        public void Ellipsoid(Vector3 center, Vector3 radii, int lon, int lat)
        {
            lon = Mathf.Max(3, lon);
            lat = Mathf.Max(2, lat);
            int start = VertexCount;
            for (int y = 0; y <= lat; y++)
            {
                float v = y / (float)lat;
                float phi = v * Mathf.PI;
                float sy = Mathf.Cos(phi), r = Mathf.Sin(phi);
                for (int x = 0; x <= lon; x++)
                {
                    float u = x / (float)lon;
                    float th = u * Mathf.PI * 2f;
                    Vector3 unit = new Vector3(Mathf.Sin(th) * r, sy, Mathf.Cos(th) * r);
                    Vector3 p = new Vector3(unit.x * radii.x, unit.y * radii.y, unit.z * radii.z);
                    Vector3 n = new Vector3(unit.x / Mathf.Max(radii.x, 1e-4f), unit.y / Mathf.Max(radii.y, 1e-4f), unit.z / Mathf.Max(radii.z, 1e-4f)).normalized;
                    Add(center + p, n, new Vector2(u, 1f - v));
                }
            }
            int row = lon + 1;
            for (int y = 0; y < lat; y++)
            {
                for (int x = 0; x < lon; x++)
                {
                    int a = start + y * row + x, b = a + 1, c = a + row, d = c + 1;
                    Tri(a, d, b);
                    Tri(a, c, d);
                }
            }
        }

        /// <summary>Tube along a polyline with per-point radius (tree trunks, limbs). Points in local space.</summary>
        public void Tube(IReadOnlyList<Vector3> points, IReadOnlyList<float> radii, int segments, float vScale = 1f)
        {
            int n = points.Count;
            if (n < 2) return;
            segments = Mathf.Max(3, segments);
            int start = VertexCount;
            Vector3 refUp = Vector3.forward;
            float vAcc = 0f;
            for (int i = 0; i < n; i++)
            {
                Vector3 dir;
                if (i == 0) dir = points[1] - points[0];
                else if (i == n - 1) dir = points[i] - points[i - 1];
                else dir = points[i + 1] - points[i - 1];
                dir = dir.sqrMagnitude > 1e-10f ? dir.normalized : Vector3.up;
                Vector3 side = Vector3.Cross(Mathf.Abs(Vector3.Dot(dir, refUp)) > 0.98f ? Vector3.right : refUp, dir).normalized;
                Vector3 up = Vector3.Cross(dir, side);
                if (i > 0) vAcc += Vector3.Distance(points[i], points[i - 1]);
                for (int s = 0; s <= segments; s++)
                {
                    float a = s / (float)segments * Mathf.PI * 2f;
                    Vector3 nrm = side * Mathf.Cos(a) + up * Mathf.Sin(a);
                    Add(points[i] + nrm * radii[i], nrm, new Vector2(s / (float)segments, vAcc * vScale));
                }
            }
            int ring = segments + 1;
            for (int i = 0; i < n - 1; i++)
            {
                for (int s = 0; s < segments; s++)
                {
                    int a = start + i * ring + s, b = a + 1, c = a + ring, d = c + 1;
                    Tri(a, d, c);
                    Tri(a, b, d);
                }
            }
        }

        /// <summary>Appends another builder's geometry through this builder's transform.</summary>
        public void Append(MeshBuilder other)
        {
            int baseIndex = VertexCount;
            for (int i = 0; i < other.Pos.Count; i++)
            {
                Pos.Add(TP(other.Pos[i]));
                Nrm.Add(TN(other.Nrm[i]));
                Uv0.Add(other.Uv0[i]);
                Uv1.Add(other.Uv1[i]);
                Col.Add(other.Col[i]);
                Bone?.Add(other.Bone != null ? other.Bone[i] : CurrentBone);
            }
            for (int i = 0; i < other.Idx.Count; i++) Idx.Add(other.Idx[i] + baseIndex);
        }

        public Bounds ComputeBounds()
        {
            if (Pos.Count == 0) return new Bounds(Vector3.zero, Vector3.one);
            Vector3 min = Pos[0], max = Pos[0];
            for (int i = 1; i < Pos.Count; i++)
            {
                min = Vector3.Min(min, Pos[i]);
                max = Vector3.Max(max, Pos[i]);
            }
            var b = new Bounds();
            b.SetMinMax(min, max);
            return b;
        }

        public Mesh ToMesh(string name, bool includeUv1 = true, bool keepReadable = false)
        {
            var mesh = new Mesh { name = name };
            if (Pos.Count > 65000) mesh.indexFormat = IndexFormat.UInt32;
            mesh.SetVertices(Pos);
            mesh.SetNormals(Nrm);
            mesh.SetUVs(0, Uv0);
            if (includeUv1) mesh.SetUVs(1, Uv1);
            mesh.SetColors(Col);
            mesh.SetTriangles(Idx, 0, false);
            mesh.bounds = ComputeBounds();
            if (!keepReadable) mesh.UploadMeshData(true);
            return mesh;
        }
    }
}
