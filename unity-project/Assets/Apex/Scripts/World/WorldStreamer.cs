using System.Collections.Generic;
using System.Diagnostics;
using UnityEngine;
using UnityEngine.Rendering;

namespace Apex
{
    /// <summary>
    /// Quadtree level-of-detail streaming of the whole map. Tiles near the camera are refined down to
    /// 200 m full-detail tiles; far away 3.2 km tiles keep the skyline, coast and mountains on screen.
    /// While a finer tile is still building, the nearest ready ancestor (or ready children) is shown,
    /// so the world never has holes or overlapping geometry.
    /// </summary>
    public sealed class WorldStreamer : MonoBehaviour
    {
        public Material GroundMaterial;
        public Material BuildingMaterial;
        public Material PropMaterial;
        public Material FoliageMaterial;
        public Material DeckMaterial;

        [Tooltip("A tile is split when the camera is closer than LodFactor x tile size.")]
        public float LodFactor = 1.6f;
        public float ViewDistance = 11000f;
        public float FrameBudgetMs = 5f;
        public int MaxCachedTiles = 260;
        public bool CastShadowsBeyondNear;

        private const int RootLevel = TileMesher.MaxLevel;
        private const int RootRange = 4; // roots from -4..3 => +/-12.8 km

        private sealed class Tile
        {
            public int Level, Tx, Tz;
            public GameObject Root;
            public bool Ready;
            public bool Shown;
            public int LastUsedFrame;
            public readonly List<Mesh> Meshes = new List<Mesh>(5);
            public float Distance;
        }

        private readonly Dictionary<long, Tile> _tiles = new Dictionary<long, Tile>(512);
        private readonly List<Tile> _desired = new List<Tile>(256);
        private readonly List<Tile> _queue = new List<Tile>(256);
        private readonly HashSet<Tile> _fallbacks = new HashSet<Tile>();
        private readonly HashSet<Tile> _visible = new HashSet<Tile>();
        private readonly List<Tile> _scratch = new List<Tile>(64);
        private readonly TileBuild _build = new TileBuild();
        private readonly Stopwatch _watch = new Stopwatch();
        private Vector3 _lastFocus = new Vector3(1e9f, 0f, 0f);
        private Vector3 _focus;
        private int _frame;
        private bool _dirty = true;

        public int PendingBuilds => _queue.Count;
        public int TileCount => _tiles.Count;
        public int VisibleCount => _visible.Count;

        /// <summary>True when every desired tile near the focus point is built (used by the loading screen).</summary>
        public bool NearReady { get; private set; }

        private static long Key(int level, int tx, int tz) => ((long)level << 56) ^ (((long)tx & 0xFFFFFFF) << 28) ^ ((long)tz & 0xFFFFFFF);

        private Tile GetTile(int level, int tx, int tz, bool create)
        {
            long key = Key(level, tx, tz);
            if (_tiles.TryGetValue(key, out var t) || !create) return t;
            t = new Tile { Level = level, Tx = tx, Tz = tz };
            _tiles[key] = t;
            return t;
        }

        public void SetFocus(Vector3 focus)
        {
            _focus = focus;
            if ((focus - _lastFocus).sqrMagnitude > 15f * 15f)
            {
                _lastFocus = focus;
                _dirty = true;
            }
        }

        private float TileDistance(int level, int tx, int tz)
        {
            float size = TileMesher.TileSize(level);
            float x0 = tx * size, z0 = tz * size;
            float dx = Mathf.Max(0f, Mathf.Max(x0 - _focus.x, _focus.x - (x0 + size)));
            float dz = Mathf.Max(0f, Mathf.Max(z0 - _focus.z, _focus.z - (z0 + size)));
            float dy = Mathf.Max(0f, _focus.y - 60f) * 0.8f;
            return Mathf.Sqrt(dx * dx + dz * dz + dy * dy);
        }

        private void CollectDesired(int level, int tx, int tz)
        {
            float d = TileDistance(level, tx, tz);
            if (d > ViewDistance) return;
            float size = TileMesher.TileSize(level);
            if (level > 0 && d < LodFactor * size)
            {
                int cx = tx * 2, cz = tz * 2;
                CollectDesired(level - 1, cx, cz);
                CollectDesired(level - 1, cx + 1, cz);
                CollectDesired(level - 1, cx, cz + 1);
                CollectDesired(level - 1, cx + 1, cz + 1);
                return;
            }
            var t = GetTile(level, tx, tz, true);
            t.Distance = d;
            t.LastUsedFrame = _frame;
            _desired.Add(t);
        }

        private void RefreshDesired()
        {
            _desired.Clear();
            for (int tx = -RootRange; tx < RootRange; tx++)
                for (int tz = -RootRange; tz < RootRange; tz++)
                    CollectDesired(RootLevel, tx, tz);

            _queue.Clear();
            foreach (var t in _desired) if (!t.Ready) _queue.Add(t);
            // Always keep coarse roots built so there is a fallback everywhere.
            for (int tx = -RootRange; tx < RootRange; tx++)
            {
                for (int tz = -RootRange; tz < RootRange; tz++)
                {
                    if (TileDistance(RootLevel, tx, tz) > ViewDistance) continue;
                    var root = GetTile(RootLevel, tx, tz, true);
                    root.LastUsedFrame = _frame;
                    if (!root.Ready && !_queue.Contains(root)) _queue.Add(root);
                }
            }
            _queue.Sort((a, b) =>
            {
                // Finest-and-closest first, but make sure roots exist early for fallbacks.
                float pa = a.Distance - (a.Level == RootLevel ? 2500f : 0f);
                float pb = b.Distance - (b.Level == RootLevel ? 2500f : 0f);
                return pa.CompareTo(pb);
            });
        }

        private Tile Parent(Tile t) => t.Level >= RootLevel ? null : GetTile(t.Level + 1, ApexMath.FloorToInt(t.Tx / 2f), ApexMath.FloorToInt(t.Tz / 2f), false);

        private bool CanCover(Tile t, int depth)
        {
            if (t.Ready) return true;
            if (t.Level == 0 || depth > 3) return false;
            for (int i = 0; i < 4; i++)
            {
                var c = GetTile(t.Level - 1, t.Tx * 2 + (i & 1), t.Tz * 2 + (i >> 1), false);
                if (c == null || !CanCover(c, depth + 1)) return false;
            }
            return true;
        }

        private void Cover(Tile t, HashSet<Tile> into)
        {
            if (t.Ready)
            {
                into.Add(t);
                return;
            }
            for (int i = 0; i < 4; i++) Cover(GetTile(t.Level - 1, t.Tx * 2 + (i & 1), t.Tz * 2 + (i >> 1), false), into);
        }

        private void ResolveVisibility()
        {
            _fallbacks.Clear();
            bool nearReady = true;
            foreach (var t in _desired)
            {
                if (CanCover(t, 0)) continue;
                if (t.Distance < 600f) nearReady = false;
                var p = Parent(t);
                while (p != null && !p.Ready) p = Parent(p);
                if (p != null) _fallbacks.Add(p);
            }
            NearReady = nearReady;

            var next = new HashSet<Tile>();
            foreach (var t in _desired)
            {
                bool underFallback = false;
                for (var p = Parent(t); p != null; p = Parent(p))
                {
                    if (_fallbacks.Contains(p))
                    {
                        underFallback = true;
                        break;
                    }
                }
                if (underFallback) continue;
                if (CanCover(t, 0)) Cover(t, next);
            }
            foreach (var f in _fallbacks)
            {
                bool nested = false;
                for (var p = Parent(f); p != null; p = Parent(p))
                {
                    if (_fallbacks.Contains(p))
                    {
                        nested = true;
                        break;
                    }
                }
                if (!nested) next.Add(f);
            }

            foreach (var t in _visible)
                if (!next.Contains(t)) SetShown(t, false);
            foreach (var t in next)
            {
                SetShown(t, true);
                t.LastUsedFrame = _frame;
            }
            _visible.Clear();
            foreach (var t in next) _visible.Add(t);
        }

        private static void SetShown(Tile t, bool shown)
        {
            if (t.Shown == shown) return;
            t.Shown = shown;
            if (t.Root != null) t.Root.SetActive(shown);
        }

        private void BuildTile(Tile t)
        {
            TileMesher.Build(t.Level, t.Tx, t.Tz, _build);
            float size = TileMesher.TileSize(t.Level);
            var root = new GameObject("Tile L" + t.Level + " " + t.Tx + "," + t.Tz);
            root.transform.SetParent(transform, false);
            root.SetActive(false);
            bool near = t.Level == 0;
            AddPart(t, root, _build.Ground, GroundMaterial, "Ground", ShadowCastingMode.Off);
            AddPart(t, root, _build.Buildings, BuildingMaterial, "Buildings", near || CastShadowsBeyondNear || t.Level == 1 ? ShadowCastingMode.On : ShadowCastingMode.Off);
            AddPart(t, root, _build.Props, PropMaterial, "Props", near ? ShadowCastingMode.On : ShadowCastingMode.Off);
            AddPart(t, root, _build.Foliage, FoliageMaterial, "Foliage", near ? ShadowCastingMode.On : ShadowCastingMode.Off);
            AddPart(t, root, _build.Decks, DeckMaterial, "Decks", t.Level <= 1 ? ShadowCastingMode.On : ShadowCastingMode.Off);
            t.Root = root;
            t.Ready = true;
            t.Shown = false;
            _dirty = true;
            _ = size;
        }

        private static void AddPart(Tile t, GameObject root, MeshBuilder mb, Material mat, string name, ShadowCastingMode shadows)
        {
            if (mb.VertexCount == 0 || mat == null) return;
            var mesh = mb.ToMesh(name);
            t.Meshes.Add(mesh);
            var go = new GameObject(name);
            go.transform.SetParent(root.transform, false);
            go.AddComponent<MeshFilter>().sharedMesh = mesh;
            var mr = go.AddComponent<MeshRenderer>();
            mr.sharedMaterial = mat;
            mr.shadowCastingMode = shadows;
            mr.receiveShadows = true;
            mr.lightProbeUsage = LightProbeUsage.Off;
            mr.reflectionProbeUsage = ReflectionProbeUsage.BlendProbesAndSkybox;
            mr.allowOcclusionWhenDynamic = false;
        }

        private void DestroyTile(Tile t)
        {
            if (t.Root != null) Destroy(t.Root);
            foreach (var m in t.Meshes) Destroy(m);
            t.Meshes.Clear();
            t.Root = null;
            t.Ready = false;
            t.Shown = false;
        }

        private void Evict()
        {
            int built = 0;
            foreach (var t in _tiles.Values) if (t.Ready) built++;
            if (built <= MaxCachedTiles) return;
            _scratch.Clear();
            foreach (var t in _tiles.Values)
                if (t.Ready && !t.Shown && !_desired.Contains(t) && t.Level < RootLevel) _scratch.Add(t);
            _scratch.Sort((a, b) => a.LastUsedFrame.CompareTo(b.LastUsedFrame));
            int remove = Mathf.Min(_scratch.Count, built - MaxCachedTiles);
            for (int i = 0; i < remove; i++) DestroyTile(_scratch[i]);
        }

        /// <summary>Builds tiles for up to <paramref name="budgetMs"/> (used by the loading screen too).</summary>
        public void Pump(float budgetMs)
        {
            _frame++;
            if (_dirty)
            {
                RefreshDesired();
                _dirty = false;
                ResolveVisibility();
            }
            _watch.Restart();
            bool builtAny = false;
            while (_queue.Count > 0)
            {
                var t = _queue[0];
                _queue.RemoveAt(0);
                if (t.Ready) continue;
                BuildTile(t);
                builtAny = true;
                if (_watch.Elapsed.TotalMilliseconds > budgetMs) break;
            }
            if (builtAny)
            {
                ResolveVisibility();
                if ((_frame & 31) == 0) Evict();
            }
        }

        private void LateUpdate()
        {
            Pump(FrameBudgetMs);
        }

        private void OnDestroy()
        {
            foreach (var t in _tiles.Values)
                foreach (var m in t.Meshes)
                    if (m != null) Destroy(m);
        }
    }
}
