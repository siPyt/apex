using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;

namespace Apex
{
    /// <summary>
    /// APEX: the Ready Player Me rig from the original game (loaded with <see cref="GlbModel"/>), dressed
    /// in the form-fitting sculpted compression suit, with a generated short hair cap, glowing cyan eyes,
    /// a simulated cape and crackling arcs around the fists.
    /// </summary>
    public sealed class HeroAvatar : MonoBehaviour
    {
        public const float HeroHeight = 1.88f;

        public HumanoidPoser Poser { get; private set; }
        public Transform ModelRoot { get; private set; }
        public Material SuitMaterial { get; private set; }

        private CapeCloth _cape;
        private HandArcs _arcs;
        private readonly List<Material> _owned = new List<Material>();

        public Vector3 RightHand => Poser != null ? Poser.BonePosition(HumanoidPoser.B.RHand) : transform.position + Vector3.up * 1.3f;
        public Vector3 LeftHand => Poser != null ? Poser.BonePosition(HumanoidPoser.B.LHand) : transform.position + Vector3.up * 1.3f;
        public Vector3 Chest => Poser != null ? Poser.BonePosition(HumanoidPoser.B.Spine2) : transform.position + Vector3.up * 1.35f;
        public Vector3 Head => Poser != null ? Poser.BonePosition(HumanoidPoser.B.Head) : transform.position + Vector3.up * 1.7f;

        private Material Own(Material m)
        {
            if (m != null) _owned.Add(m);
            return m;
        }

        private static Texture2D Decode(GlbModel model, int image, int maxSize)
        {
            var bytes = model.GetImageBytes(image);
            if (bytes == null) return null;
            var tex = new Texture2D(2, 2, TextureFormat.RGBA32, true);
            if (!ImageConversion.LoadImage(tex, bytes, false)) return null;
            tex.wrapMode = TextureWrapMode.Clamp;
            tex.anisoLevel = 2;
            if (tex.width > maxSize)
            {
                // Downscale on the GPU to save memory on phones.
                var rt = RenderTexture.GetTemporary(maxSize, maxSize, 0, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB);
                Graphics.Blit(tex, rt);
                var small = new Texture2D(maxSize, maxSize, TextureFormat.RGBA32, true);
                var prev = RenderTexture.active;
                RenderTexture.active = rt;
                small.ReadPixels(new Rect(0, 0, maxSize, maxSize), 0, 0);
                small.Apply(true, true);
                RenderTexture.active = prev;
                RenderTexture.ReleaseTemporary(rt);
                Destroy(tex);
                tex = small;
            }
            else
            {
                tex.Apply(true, true);
            }
            return tex;
        }

        private static void SculptPhysique(GlbModel model, string nodeName, MuscleSculpt.Part part, bool bakeCrest)
        {
            int node = model.FindNode(nodeName);
            if (node < 0 || model.Nodes[node].Mesh < 0) return;
            foreach (var prim in model.Meshes[model.Nodes[node].Mesh].Primitives)
            {
                if (prim.Positions == null || prim.Indices == null) continue;
                float[] crests = MuscleSculpt.Apply(prim, part);
                if (bakeCrest) prim.Crest = crests;
            }
        }

        public bool Build(bool mobile)
        {
            var asset = Resources.Load<TextAsset>("Characters/ApexHero");
            GlbModel model = null;
            if (asset != null)
            {
                try { model = GlbModel.Parse(asset.bytes); }
                catch (Exception e) { Debug.LogWarning("[APEX] Hero GLB failed to parse: " + e.Message); }
            }
            if (model == null) return BuildFallback();

            int texSize = mobile ? 512 : 1024;
            SuitMaterial = Own(new Material(ApexMaterials.Suit));
            var headMat = Own(new Material(ApexMaterials.Skin));
            var bodyMat = Own(new Material(ApexMaterials.Skin));
            var eyeMat = Own(new Material(ApexMaterials.Skin));
            var plainMat = Own(new Material(ApexMaterials.Skin));
            headMat.SetFloat("_Smoothness", 0.38f);
            bodyMat.SetFloat("_Smoothness", 0.34f);
            eyeMat.SetFloat("_Smoothness", 0.92f);
            eyeMat.SetFloat("_EmissionBoost", 2.4f);
            plainMat.SetFloat("_Smoothness", 1f);
            foreach (var m in new[] { headMat, bodyMat, eyeMat, plainMat })
            {
                m.SetFloat("_Wetness", 0.4f);
                m.SetFloat("_LampLit", 1f);
            }

            int headNode = model.FindNode("Wolf3D_Head");
            int bodyNode = model.FindNode("Wolf3D_Body");
            if (headNode >= 0 && model.Nodes[headNode].Mesh >= 0)
            {
                var tex = Decode(model, model.GetBaseColorImage(model.Meshes[model.Nodes[headNode].Mesh].Primitives[0].Material), texSize);
                if (tex != null) headMat.SetTexture("_BaseMap", tex);
            }
            if (bodyNode >= 0 && model.Nodes[bodyNode].Mesh >= 0)
            {
                var tex = Decode(model, model.GetBaseColorImage(model.Meshes[model.Nodes[bodyNode].Mesh].Primitives[0].Material), Mathf.Min(texSize, 512));
                if (tex != null) bodyMat.SetTexture("_BaseMap", tex);
            }

            Color32 white = new Color32(255, 255, 255, 255);
            GlbInstantiator.PrimitiveStyle StyleFor(GlbModel.Node node, GlbModel.Primitive prim)
            {
                switch (node.Name)
                {
                    case "Wolf3D_Head": return new GlbInstantiator.PrimitiveStyle { Material = headMat, VertexColor = white };
                    case "Wolf3D_Body": return new GlbInstantiator.PrimitiveStyle { Material = bodyMat, VertexColor = white };
                    case "EyeLeft":
                    case "EyeRight": return new GlbInstantiator.PrimitiveStyle { Material = eyeMat, VertexColor = MeshBuilder.Rgba(0.55f, 0.92f, 1f), Param = new Vector2(0f, Emit.Neon) };
                    case "Wolf3D_Teeth": return new GlbInstantiator.PrimitiveStyle { Material = plainMat, VertexColor = MeshBuilder.Rgba(0.86f, 0.83f, 0.76f, 0.55f) };
                    default: return new GlbInstantiator.PrimitiveStyle { Material = SuitMaterial, VertexColor = white };
                }
            }

            // Form-fitting compression suit: sculpt the physique into the outfit (crest -> suit cavity shading)
            // and the matching arm/leg forms into the exposed body skin.
            SculptPhysique(model, "Wolf3D_Outfit_Top", MuscleSculpt.Part.Top, true);
            SculptPhysique(model, "Wolf3D_Outfit_Bottom", MuscleSculpt.Part.Bottom, true);
            SculptPhysique(model, "Wolf3D_Body", MuscleSculpt.Part.Body, false);

            var result = GlbInstantiator.Instantiate(model, transform, n => n.Name != "Wolf3D_Headwear" && n.Name != "Wolf3D_Beard", StyleFor);
            ModelRoot = result.Root.transform;

            // Scale the rig to a true 6'2" (1.88 m) frame.
            float top = 1.83f;
            if (headNode >= 0 && model.Nodes[headNode].Mesh >= 0)
            {
                var prim = model.Meshes[model.Nodes[headNode].Mesh].Primitives[0];
                top = 0f;
                foreach (var p in prim.Positions) top = Mathf.Max(top, p.y);
            }
            ModelRoot.localScale = Vector3.one * (HeroHeight / Mathf.Max(1.2f, top + 0.015f));

            if (headNode >= 0) BuildCaps(model, headNode, result, plainMat);

            Poser = new HumanoidPoser(ModelRoot, result.ByName);
            if (!Poser.Valid)
            {
                Debug.LogWarning("[APEX] Hero rig incomplete; using fallback body.");
                Destroy(result.Root);
                return BuildFallback();
            }

            foreach (var r in result.Renderers)
            {
                if (r is SkinnedMeshRenderer smr) smr.quality = mobile ? SkinQuality.Bone2 : SkinQuality.Bone4;
            }
            AttachExtras(mobile);
            return true;
        }

        private void BuildCaps(GlbModel model, int headNode, GlbInstantiator.Result result, Material plainMat)
        {
            var node = model.Nodes[headNode];
            if (node.Mesh < 0 || node.Skin < 0) return;
            var head = model.Meshes[node.Mesh].Primitives[0];
            float eyeY = 1.72f, frontZ = 0.12f;
            int eyeNode = model.FindNode("EyeLeft");
            if (eyeNode >= 0 && model.Nodes[eyeNode].Mesh >= 0)
            {
                var eye = model.Meshes[model.Nodes[eyeNode].Mesh].Primitives[0];
                float sy = 0f;
                frontZ = -1f;
                foreach (var p in eye.Positions)
                {
                    sy += p.y;
                    frontZ = Mathf.Max(frontZ, p.z);
                }
                eyeY = sy / eye.Positions.Length;
            }
            float minZ = float.MaxValue, maxZ = float.MinValue;
            foreach (var p in head.Positions)
            {
                minZ = Mathf.Min(minZ, p.z);
                maxZ = Mathf.Max(maxZ, p.z);
            }
            float centerZ = (minZ + maxZ) * 0.5f;

            bool Hair(Vector3 p)
            {
                float t = Mathf.Clamp01((p.z - (centerZ - 0.04f)) / 0.1f);
                float line = eyeY + Mathf.Lerp(-0.075f, 0.05f, t);
                if (Mathf.Abs(p.x) > 0.072f && p.y < eyeY + 0.025f) return false;
                return p.y > line;
            }

            var skin = model.Skins[node.Skin];
            var hairPrim = Subset(head, Hair, 0.0045f);
            var hairMat = Own(new Material(plainMat));
            hairMat.SetFloat("_Smoothness", 1f);
            AddCap(model, skin, result, hairPrim, hairMat, MeshBuilder.Rgba(0.035f, 0.03f, 0.026f, 0.34f), "HairCap");
        }

        private static GlbModel.Primitive Subset(GlbModel.Primitive src, Func<Vector3, bool> keep, float offset)
        {
            var map = new Dictionary<int, int>();
            var pos = new List<Vector3>();
            var nrm = new List<Vector3>();
            var uv = new List<Vector2>();
            var joints = new List<int>();
            var weights = new List<float>();
            var idx = new List<int>();
            for (int t = 0; t + 2 < src.Indices.Length; t += 3)
            {
                int a = src.Indices[t], b = src.Indices[t + 1], c = src.Indices[t + 2];
                if (!keep(src.Positions[a]) || !keep(src.Positions[b]) || !keep(src.Positions[c])) continue;
                foreach (int v in new[] { a, b, c })
                {
                    if (!map.TryGetValue(v, out int nv))
                    {
                        nv = pos.Count;
                        map[v] = nv;
                        Vector3 n = src.Normals != null ? src.Normals[v] : Vector3.up;
                        pos.Add(src.Positions[v] + n * offset);
                        nrm.Add(n);
                        uv.Add(src.Uvs != null ? src.Uvs[v] : Vector2.zero);
                        if (src.Joints != null)
                        {
                            for (int k = 0; k < 4; k++)
                            {
                                joints.Add(src.Joints[v * 4 + k]);
                                weights.Add(src.Weights[v * 4 + k]);
                            }
                        }
                    }
                    idx.Add(nv);
                }
            }
            return new GlbModel.Primitive
            {
                Positions = pos.ToArray(),
                Normals = nrm.ToArray(),
                Uvs = uv.ToArray(),
                Joints = src.Joints != null ? joints.ToArray() : null,
                Weights = src.Joints != null ? weights.ToArray() : null,
                Indices = idx.ToArray(),
                Material = src.Material,
            };
        }

        private void AddCap(GlbModel model, GlbModel.Skin skin, GlbInstantiator.Result result, GlbModel.Primitive prim, Material mat, Color32 color, string name)
        {
            if (prim.Indices.Length < 3) return;
            var style = new GlbInstantiator.PrimitiveStyle { Material = mat, VertexColor = color };
            var mesh = GlbInstantiator.BuildMesh(model, new[] { prim }, new[] { style }, skin, name);
            var go = new GameObject(name);
            go.transform.SetParent(result.Root.transform, false);
            var smr = go.AddComponent<SkinnedMeshRenderer>();
            var bones = new Transform[skin.Joints.Length];
            for (int j = 0; j < bones.Length; j++) bones[j] = result.Nodes[skin.Joints[j]];
            smr.bones = bones;
            // Same culling volume as the body (around the hips): the head mesh node itself sits at the feet.
            Transform hips = null;
            foreach (var b in bones) if (b.name.EndsWith("Hips", StringComparison.Ordinal)) { hips = b; break; }
            smr.rootBone = hips != null ? hips : bones[0];
            smr.sharedMesh = mesh;
            smr.sharedMaterial = mat;
            smr.localBounds = new Bounds(Vector3.zero, new Vector3(2.6f, 2.6f, 2.6f));
            smr.shadowCastingMode = ShadowCastingMode.On;
            result.Renderers.Add(smr);
        }

        private bool BuildFallback()
        {
            var body = HumanFactory.Build(HumanFactory.Hero, transform, ApexMaterials.Props);
            ModelRoot = body.Root;
            SuitMaterial = Own(new Material(ApexMaterials.Suit));
            Poser = new HumanoidPoser(ModelRoot, body.Bones);
            AttachExtras(false);
            return Poser.Valid;
        }

        private void AttachExtras(bool mobile)
        {
            var capeGo = new GameObject("Cape");
            capeGo.transform.SetParent(transform, false);
            _cape = capeGo.AddComponent<CapeCloth>();
            _cape.Init(this, Own(new Material(ApexMaterials.Cloth)), mobile);
            _arcs = new HandArcs(transform, ApexMaterials.FxBolt);
        }

        public void SetCharge(float charge)
        {
            if (SuitMaterial != null) SuitMaterial.SetFloat("_Charge", Mathf.Clamp01(charge));
            if (_arcs != null) _arcs.Charge = charge;
        }

        public void Animate(in PoseInput pose, float dt, Vector3 velocity)
        {
            Poser?.Apply(pose);
            _cape?.Step(dt, velocity);
            _arcs?.Update(dt, LeftHand, RightHand);
        }

        private void OnDestroy()
        {
            foreach (var m in _owned) if (m != null) Destroy(m);
        }
    }

    /// <summary>Small verlet cloth cape pinned across the shoulders (two-sided mesh).</summary>
    public sealed class CapeCloth : MonoBehaviour
    {
        private const int W = 7, H = 11;
        private HeroAvatar _hero;
        private Vector3[] _p, _prev;
        private Vector3[] _verts, _normals;
        private Mesh _mesh;
        private float _restX, _restY;
        private bool _initialised;

        public void Init(HeroAvatar hero, Material material, bool mobile)
        {
            _hero = hero;
            _p = new Vector3[W * H];
            _prev = new Vector3[W * H];
            _restX = 0.56f / (W - 1);
            _restY = 1.28f / (H - 1);
            _verts = new Vector3[W * H * 2];
            _normals = new Vector3[W * H * 2];
            var uv = new Vector2[W * H * 2];
            var colors = new Color32[W * H * 2];
            var uv1 = new Vector2[W * H * 2];
            var tris = new List<int>();
            for (int y = 0; y < H; y++)
            {
                for (int x = 0; x < W; x++)
                {
                    int i = y * W + x;
                    uv[i] = uv[i + W * H] = new Vector2(x / (W - 1f), y / (H - 1f));
                    colors[i] = colors[i + W * H] = MeshBuilder.Rgba(0.025f, 0.027f, 0.034f, 0.5f);
                }
            }
            for (int y = 0; y < H - 1; y++)
            {
                for (int x = 0; x < W - 1; x++)
                {
                    int a = y * W + x, b = a + 1, c = a + W, d = c + 1;
                    tris.Add(a); tris.Add(c); tris.Add(d);
                    tris.Add(a); tris.Add(d); tris.Add(b);
                    int o = W * H;
                    tris.Add(a + o); tris.Add(d + o); tris.Add(c + o);
                    tris.Add(a + o); tris.Add(b + o); tris.Add(d + o);
                }
            }
            _mesh = new Mesh { name = "Cape" };
            _mesh.MarkDynamic();
            _mesh.vertices = _verts;
            _mesh.uv = uv;
            _mesh.uv2 = uv1;
            _mesh.colors32 = colors;
            _mesh.SetTriangles(tris, 0);
            gameObject.AddComponent<MeshFilter>().sharedMesh = _mesh;
            var mr = gameObject.AddComponent<MeshRenderer>();
            mr.sharedMaterial = material;
            mr.shadowCastingMode = ShadowCastingMode.On;
        }

        private void Anchors(out Vector3 left, out Vector3 right, out Vector3 back)
        {
            Transform root = _hero.transform;
            Vector3 chest = _hero.Chest;
            Vector3 r = root.right, up = root.up;
            back = -root.forward;
            left = chest - r * 0.24f + back * 0.13f + up * 0.16f;
            right = chest + r * 0.24f + back * 0.13f + up * 0.16f;
        }

        public void Step(float dt, Vector3 velocity)
        {
            if (_p == null) return;
            dt = Mathf.Clamp(dt, 0.001f, 0.033f);
            Anchors(out var left, out var right, out var back);
            if (!_initialised)
            {
                for (int y = 0; y < H; y++)
                    for (int x = 0; x < W; x++)
                    {
                        Vector3 top = Vector3.Lerp(left, right, x / (W - 1f));
                        _p[y * W + x] = _prev[y * W + x] = top + Vector3.down * (y * _restY) + back * 0.05f;
                    }
                _initialised = true;
            }
            var atm = Atmosphere.Instance;
            Vector3 wind = atm != null ? new Vector3(atm.WindDirection.x, 0f, atm.WindDirection.y) * (atm.WindStrength * 6f) : Vector3.zero;
            Vector3 drag = -velocity * 0.9f;
            Vector3 accel = Vector3.down * 9.8f + wind + drag;
            float damping = 0.965f;
            for (int i = W; i < _p.Length; i++)
            {
                Vector3 v = (_p[i] - _prev[i]) * damping;
                _prev[i] = _p[i];
                float flutter = Mathf.Sin(Time.time * 9f + i * 0.7f) * 0.6f * (i / (float)_p.Length);
                _p[i] += v + (accel + Vector3.up * flutter) * (dt * dt);
            }
            for (int x = 0; x < W; x++) _p[x] = _prev[x] = Vector3.Lerp(left, right, x / (W - 1f));

            Transform root = _hero.transform;
            Vector3 hips = root.position + root.up * 1.0f;
            Vector3 chest = _hero.Chest;
            for (int iter = 0; iter < 4; iter++)
            {
                for (int y = 0; y < H; y++)
                {
                    for (int x = 0; x < W; x++)
                    {
                        int i = y * W + x;
                        if (x < W - 1) Satisfy(i, i + 1, _restX, y == 0);
                        if (y < H - 1) Satisfy(i, i + W, _restY, y == 0);
                    }
                }
                // Keep the cloth off the back: capsule from hips to chest.
                for (int i = W; i < _p.Length; i++)
                {
                    Vector3 seg = chest - hips;
                    float t = Mathf.Clamp01(Vector3.Dot(_p[i] - hips, seg) / Mathf.Max(seg.sqrMagnitude, 1e-4f));
                    Vector3 closest = hips + seg * t;
                    Vector3 d = _p[i] - closest;
                    float r = 0.2f;
                    if (d.sqrMagnitude < r * r)
                    {
                        Vector3 dirOut = d.sqrMagnitude > 1e-6f ? d.normalized : back;
                        _p[i] = closest + dirOut * r;
                    }
                }
            }

            transform.position = Vector3.zero;
            transform.rotation = Quaternion.identity;
            int o = W * H;
            for (int i = 0; i < o; i++)
            {
                _verts[i] = _p[i];
                _verts[i + o] = _p[i];
            }
            for (int y = 0; y < H; y++)
            {
                for (int x = 0; x < W; x++)
                {
                    int i = y * W + x;
                    Vector3 dx = _p[y * W + Mathf.Min(x + 1, W - 1)] - _p[y * W + Mathf.Max(x - 1, 0)];
                    Vector3 dy = _p[Mathf.Min(y + 1, H - 1) * W + x] - _p[Mathf.Max(y - 1, 0) * W + x];
                    Vector3 n = Vector3.Cross(dy, dx).normalized;
                    _normals[i] = n;
                    _normals[i + o] = -n;
                }
            }
            _mesh.vertices = _verts;
            _mesh.normals = _normals;
            _mesh.RecalculateBounds();
        }

        private void Satisfy(int a, int b, float rest, bool pinnedRow)
        {
            Vector3 d = _p[b] - _p[a];
            float len = d.magnitude;
            if (len < 1e-5f) return;
            float diff = (len - rest) / len;
            bool aPinned = a < W;
            bool bPinned = b < W;
            if (aPinned && bPinned) return;
            if (aPinned) _p[b] -= d * diff;
            else if (bPinned) _p[a] += d * diff;
            else
            {
                _p[a] += d * (diff * 0.5f);
                _p[b] -= d * (diff * 0.5f);
            }
        }
    }

    /// <summary>Electric arcs crackling around both fists (matches the APEX key art).</summary>
    public sealed class HandArcs
    {
        private readonly LineRenderer[] _lines = new LineRenderer[4];
        private float _timer;
        public float Charge;

        public HandArcs(Transform parent, Material material)
        {
            for (int i = 0; i < _lines.Length; i++)
            {
                var go = new GameObject("FistArc" + i);
                go.transform.SetParent(parent, false);
                var lr = go.AddComponent<LineRenderer>();
                lr.sharedMaterial = material;
                lr.positionCount = 7;
                lr.useWorldSpace = true;
                lr.widthMultiplier = 0.018f;
                lr.numCapVertices = 0;
                lr.shadowCastingMode = ShadowCastingMode.Off;
                lr.receiveShadows = false;
                lr.startColor = new Color(0.75f, 0.95f, 1f, 1f);
                lr.endColor = new Color(0.25f, 0.6f, 1f, 0.6f);
                _lines[i] = lr;
            }
        }

        public void Update(float dt, Vector3 leftHand, Vector3 rightHand)
        {
            _timer -= dt;
            float level = Mathf.Clamp01(0.35f + Charge);
            if (_timer > 0f) return;
            _timer = UnityEngine.Random.Range(0.04f, 0.09f);
            for (int i = 0; i < _lines.Length; i++)
            {
                var lr = _lines[i];
                bool show = UnityEngine.Random.value < level;
                lr.enabled = show;
                if (!show) continue;
                Vector3 c = i < 2 ? leftHand : rightHand;
                Vector3 a = c + UnityEngine.Random.insideUnitSphere * 0.07f;
                Vector3 b = c + UnityEngine.Random.onUnitSphere * UnityEngine.Random.Range(0.18f, 0.38f) * (0.6f + Charge);
                for (int k = 0; k < 7; k++)
                {
                    float t = k / 6f;
                    Vector3 p = Vector3.Lerp(a, b, t);
                    if (k > 0 && k < 6) p += UnityEngine.Random.insideUnitSphere * 0.045f;
                    lr.SetPosition(k, p);
                }
                lr.widthMultiplier = UnityEngine.Random.Range(0.01f, 0.024f) * (0.7f + Charge);
            }
        }
    }
}
