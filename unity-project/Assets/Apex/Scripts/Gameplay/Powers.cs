using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;

namespace Apex
{
    /// <summary>
    /// Pooled visual effects: jagged branching lightning, sparks, fireballs, smoke, dust, sea spray,
    /// tumbling debris, shockwave rings, light flashes, scorch marks and burning wrecks.
    /// </summary>
    public sealed class Powers : MonoBehaviour
    {
        public static Powers Instance { get; private set; }
        public static readonly Color BoltColor = new Color(0.35f, 0.82f, 1f, 1f);
        public static readonly Color FireColor = new Color(1f, 0.52f, 0.18f, 1f);

        private sealed class BoltFx
        {
            public LineRenderer Main;
            public LineRenderer[] Branch;
            public Vector3 A, B;
            public float Life, MaxLife, Width, Jitter;
            public int Branches;
            public bool Active, Sky;
            public Vector3[] Pts = new Vector3[48];
        }

        private sealed class RingFx
        {
            public Transform T;
            public MeshRenderer R;
            public float Life, MaxLife, Radius;
            public Color Color;
        }

        private sealed class FlashFx
        {
            public Light L;
            public float Life, MaxLife, Intensity;
        }

        private sealed class ScorchFx
        {
            public Transform T;
            public MeshRenderer R;
            public float Life;
        }

        private sealed class BurnFx
        {
            public Vector3 Pos;
            public Transform Follow;
            public float Life, Size, FireTimer, SmokeTimer;
        }

        private BoltFx[] _bolts;
        private RingFx[] _rings;
        private FlashFx[] _flashes;
        private ScorchFx[] _scorches;
        private readonly List<BurnFx> _burns = new List<BurnFx>();
        private int _nextRing, _nextFlash, _nextScorch;
        private ParticleSystem _sparks, _fire, _smoke, _dust, _spray, _debris;
        private MaterialPropertyBlock _mpb;
        private Mesh _quad;
        private bool _mobile;
        private static readonly int TintId = Shader.PropertyToID("_TintColor");

        public void Init(bool mobile)
        {
            Instance = this;
            _mobile = mobile;
            _mpb = new MaterialPropertyBlock();
            _quad = BuildQuad();

            if (ApexMaterials.FxBolt != null) ApexMaterials.FxBolt.SetFloat("_Intensity", 5.5f);
            if (ApexMaterials.FxRing != null) ApexMaterials.FxRing.SetFloat("_Intensity", 3.5f);
            if (ApexMaterials.FxSpark != null) ApexMaterials.FxSpark.SetFloat("_Intensity", 4f);

            int boltCount = mobile ? 8 : 14;
            _bolts = new BoltFx[boltCount];
            for (int i = 0; i < boltCount; i++)
            {
                var b = new BoltFx { Main = MakeLine("Bolt" + i, ApexMaterials.FxBolt), Branch = new LineRenderer[mobile ? 2 : 4] };
                for (int k = 0; k < b.Branch.Length; k++) b.Branch[k] = MakeLine("Bolt" + i + "_" + k, ApexMaterials.FxBolt);
                _bolts[i] = b;
                SetBoltVisible(b, false);
            }

            _rings = new RingFx[mobile ? 4 : 8];
            for (int i = 0; i < _rings.Length; i++)
            {
                var go = new GameObject("Ring" + i);
                go.transform.SetParent(transform, false);
                go.AddComponent<MeshFilter>().sharedMesh = _quad;
                var r = go.AddComponent<MeshRenderer>();
                r.sharedMaterial = ApexMaterials.FxRing;
                r.shadowCastingMode = ShadowCastingMode.Off;
                r.receiveShadows = false;
                r.enabled = false;
                _rings[i] = new RingFx { T = go.transform, R = r };
            }

            _flashes = new FlashFx[mobile ? 2 : 4];
            for (int i = 0; i < _flashes.Length; i++)
            {
                var go = new GameObject("Flash" + i);
                go.transform.SetParent(transform, false);
                var l = go.AddComponent<Light>();
                l.type = LightType.Point;
                l.shadows = LightShadows.None;
                l.renderMode = LightRenderMode.ForcePixel;
                l.enabled = false;
                _flashes[i] = new FlashFx { L = l };
            }

            var scorchMat = ApexMaterials.FxSmoke != null ? new Material(ApexMaterials.FxSmoke) { name = "Scorch" } : null;
            if (scorchMat != null)
            {
                scorchMat.SetColor(TintId, new Color(0.02f, 0.018f, 0.016f, 0.85f));
                scorchMat.renderQueue = 2990;
            }
            _scorches = new ScorchFx[mobile ? 10 : 24];
            for (int i = 0; i < _scorches.Length; i++)
            {
                var go = new GameObject("Scorch" + i);
                go.transform.SetParent(transform, false);
                go.AddComponent<MeshFilter>().sharedMesh = _quad;
                var r = go.AddComponent<MeshRenderer>();
                r.sharedMaterial = scorchMat;
                r.shadowCastingMode = ShadowCastingMode.Off;
                r.receiveShadows = false;
                r.enabled = false;
                _scorches[i] = new ScorchFx { T = go.transform, R = r };
            }

            var fireMat = ApexMaterials.FxGlow != null ? new Material(ApexMaterials.FxGlow) { name = "Fire" } : null;
            if (fireMat != null) fireMat.SetFloat("_Intensity", 3.2f);
            var dustMat = ApexMaterials.FxSmoke != null ? new Material(ApexMaterials.FxSmoke) { name = "Dust" } : null;
            if (dustMat != null) dustMat.SetColor(TintId, new Color(0.62f, 0.58f, 0.52f, 0.5f));
            var sprayMat = ApexMaterials.FxSmoke != null ? new Material(ApexMaterials.FxSmoke) { name = "Spray" } : null;
            if (sprayMat != null) sprayMat.SetColor(TintId, new Color(0.85f, 0.9f, 0.92f, 0.55f));

            int scale = mobile ? 1 : 2;
            _sparks = MakeParticles("Sparks", ApexMaterials.FxSpark, 300 * scale, ParticleSystemRenderMode.Stretch, 1.0f, 0.06f, 0.35f, null);
            _fire = MakeParticles("Fire", fireMat, 120 * scale, ParticleSystemRenderMode.Billboard, -0.08f, 0f, 1.6f, GrowCurve(0.55f, 1.6f));
            _smoke = MakeParticles("Smoke", ApexMaterials.FxSmoke, 160 * scale, ParticleSystemRenderMode.Billboard, -0.03f, 0f, 1.1f, GrowCurve(0.4f, 3.2f));
            _dust = MakeParticles("Dust", dustMat, 160 * scale, ParticleSystemRenderMode.Billboard, 0.05f, 0f, 2.4f, GrowCurve(0.5f, 2.6f));
            _spray = MakeParticles("Spray", sprayMat, 200 * scale, ParticleSystemRenderMode.Billboard, 0.9f, 0f, 0.6f, GrowCurve(0.4f, 2.2f));
            _debris = MakeParticles("Debris", ApexMaterials.Props, 60 * scale, ParticleSystemRenderMode.Mesh, 2.0f, 0f, 0.15f, null);
            var debrisRenderer = _debris.GetComponent<ParticleSystemRenderer>();
            debrisRenderer.mesh = BuildChunk();
            debrisRenderer.shadowCastingMode = ShadowCastingMode.On;
            debrisRenderer.alignment = ParticleSystemRenderSpace.World;
            var dm = _debris.main;
            dm.startRotation3D = true;
            dm.startSize3D = true;
            var dcol = _debris.colorOverLifetime;
            dcol.enabled = false;

            var atm = Atmosphere.Instance;
            if (atm != null) atm.OnSkyLightning += SkyStrike;
        }

        private void OnDestroy()
        {
            var atm = Atmosphere.Instance;
            if (atm != null) atm.OnSkyLightning -= SkyStrike;
            if (Instance == this) Instance = null;
        }

        // ------------------------------------------------------------------ construction helpers

        private static Mesh BuildQuad()
        {
            var mb = new MeshBuilder(4);
            mb.Quad(new Vector3(-0.5f, 0f, -0.5f), new Vector3(-0.5f, 0f, 0.5f), new Vector3(0.5f, 0f, 0.5f), new Vector3(0.5f, 0f, -0.5f),
                new Vector2(0f, 0f), new Vector2(0f, 1f), new Vector2(1f, 1f), new Vector2(1f, 0f));
            return mb.ToMesh("FxQuad");
        }

        private static Mesh BuildChunk()
        {
            var mb = new MeshBuilder(32);
            PropFactory.Paint(mb, MeshBuilder.Rgba(1f, 1f, 1f), 0.25f);
            mb.Box(Vector3.zero, new Vector3(1f, 0.6f, 0.8f), true);
            // Mesh particles without GPU instancing are baked on the CPU, so the mesh must stay readable.
            return mb.ToMesh("Chunk", true, true);
        }

        private LineRenderer MakeLine(string name, Material mat)
        {
            var go = new GameObject(name);
            go.transform.SetParent(transform, false);
            var lr = go.AddComponent<LineRenderer>();
            lr.sharedMaterial = mat;
            lr.useWorldSpace = true;
            lr.textureMode = LineTextureMode.Stretch;
            lr.alignment = LineAlignment.View;
            lr.numCapVertices = 0;
            lr.numCornerVertices = 0;
            lr.shadowCastingMode = ShadowCastingMode.Off;
            lr.receiveShadows = false;
            lr.positionCount = 2;
            return lr;
        }

        private static ParticleSystem.MinMaxCurve GrowCurve(float from, float to)
        {
            var curve = new AnimationCurve(new Keyframe(0f, from, 0f, (to - from) * 2.2f), new Keyframe(1f, to, 0f, 0f));
            return new ParticleSystem.MinMaxCurve(1f, curve);
        }

        private ParticleSystem MakeParticles(string name, Material mat, int max, ParticleSystemRenderMode mode, float gravity, float velocityScale, float drag, ParticleSystem.MinMaxCurve? size)
        {
            var go = new GameObject(name);
            go.transform.SetParent(transform, false);
            var ps = go.AddComponent<ParticleSystem>();
            ps.Stop(true, ParticleSystemStopBehavior.StopEmittingAndClear);
            var main = ps.main;
            main.loop = true;
            main.playOnAwake = false;
            main.maxParticles = max;
            main.simulationSpace = ParticleSystemSimulationSpace.World;
            main.gravityModifier = gravity;
            main.startSpeed = 0f;
            main.startLifetime = 1f;
            main.startSize = 1f;
            var em = ps.emission;
            em.enabled = false;
            var shape = ps.shape;
            shape.enabled = false;
            var col = ps.colorOverLifetime;
            col.enabled = true;
            var g = new Gradient();
            g.SetKeys(new[] { new GradientColorKey(Color.white, 0f), new GradientColorKey(Color.white, 1f) },
                new[] { new GradientAlphaKey(1f, 0f), new GradientAlphaKey(0.8f, 0.4f), new GradientAlphaKey(0f, 1f) });
            col.color = new ParticleSystem.MinMaxGradient(g);
            if (size.HasValue)
            {
                var sol = ps.sizeOverLifetime;
                sol.enabled = true;
                sol.size = size.Value;
            }
            var limit = ps.limitVelocityOverLifetime;
            limit.enabled = drag > 0f;
            limit.limit = 10000f;
            limit.dampen = 0f;
            limit.drag = drag;
            limit.multiplyDragByParticleSize = false;
            limit.multiplyDragByParticleVelocity = false;
            var r = go.GetComponent<ParticleSystemRenderer>();
            r.sharedMaterial = mat;
            r.renderMode = mode;
            r.velocityScale = velocityScale;
            r.lengthScale = 1.2f;
            r.shadowCastingMode = ShadowCastingMode.Off;
            r.receiveShadows = false;
            r.sortMode = ParticleSystemSortMode.None;
            r.maxParticleSize = 2f;
            ps.Play();
            return ps;
        }

        private static void SetBoltVisible(BoltFx b, bool on)
        {
            b.Main.enabled = on;
            foreach (var lr in b.Branch) lr.enabled = on && lr.positionCount > 1;
        }

        // ------------------------------------------------------------------ public API

        public void Bolt(Vector3 a, Vector3 b, float thickness, float life, int branches) => SpawnBolt(a, b, thickness * 0.085f, life, branches, false);

        private void SpawnBolt(Vector3 a, Vector3 b, float width, float life, int branches, bool sky)
        {
            BoltFx slot = null;
            float oldest = float.MaxValue;
            foreach (var bolt in _bolts)
            {
                if (!bolt.Active)
                {
                    slot = bolt;
                    break;
                }
                if (bolt.Life < oldest)
                {
                    oldest = bolt.Life;
                    slot = bolt;
                }
            }
            if (slot == null) return;
            slot.A = a;
            slot.B = b;
            slot.Width = width;
            slot.Life = slot.MaxLife = life;
            slot.Branches = Mathf.Min(branches, slot.Branch.Length);
            slot.Jitter = 0f;
            slot.Active = true;
            slot.Sky = sky;
            Jag(slot);
            SetBoltVisible(slot, true);
        }

        public void Sparks(Vector3 p, Vector3 normal, int count)
        {
            count = _mobile ? Mathf.Max(4, count / 2) : count;
            var ep = new ParticleSystem.EmitParams();
            for (int i = 0; i < count; i++)
            {
                Vector3 dir = (normal + Random.insideUnitSphere * 1.1f).normalized;
                ep.position = p;
                ep.velocity = dir * Random.Range(5f, 22f);
                ep.startLifetime = Random.Range(0.25f, 0.8f);
                ep.startSize = Random.Range(0.03f, 0.07f);
                ep.startColor = Random.value < 0.7f ? new Color(0.75f, 0.95f, 1f, 1f) : new Color(1f, 0.85f, 0.55f, 1f);
                _sparks.Emit(ep, 1);
            }
        }

        public void Dust(Vector3 p, float radius, bool water)
        {
            if (water)
            {
                Splash(p, radius);
                return;
            }
            int count = Mathf.Clamp(Mathf.RoundToInt(radius * (_mobile ? 2f : 4f)), 3, _mobile ? 20 : 40);
            var ep = new ParticleSystem.EmitParams();
            for (int i = 0; i < count; i++)
            {
                float a = Random.value * Mathf.PI * 2f;
                Vector3 d = new Vector3(Mathf.Cos(a), 0f, Mathf.Sin(a));
                ep.position = p + d * Random.Range(0f, radius * 0.3f) + Vector3.up * Random.Range(0.1f, 0.6f);
                ep.velocity = d * Random.Range(radius * 0.6f, radius * 1.6f) + Vector3.up * Random.Range(0.3f, 2f);
                ep.startLifetime = Random.Range(1.0f, 2.4f);
                ep.startSize = Random.Range(0.8f, 1.6f) * Mathf.Clamp(radius * 0.35f, 0.6f, 3f);
                float shade = Random.Range(0.8f, 1.1f);
                ep.startColor = new Color(shade, shade, shade, Random.Range(0.35f, 0.7f));
                _dust.Emit(ep, 1);
            }
        }

        public void Splash(Vector3 p, float radius)
        {
            int count = Mathf.Clamp(Mathf.RoundToInt(radius * (_mobile ? 3f : 6f)), 6, _mobile ? 30 : 70);
            var ep = new ParticleSystem.EmitParams();
            float y = WorldCollision.WaterSurface;
            for (int i = 0; i < count; i++)
            {
                float a = Random.value * Mathf.PI * 2f;
                Vector3 d = new Vector3(Mathf.Cos(a), 0f, Mathf.Sin(a));
                ep.position = new Vector3(p.x, y, p.z) + d * Random.Range(0f, radius * 0.4f);
                ep.velocity = d * Random.Range(1f, radius * 0.8f) + Vector3.up * Random.Range(3f, 4f + radius * 0.7f);
                ep.startLifetime = Random.Range(0.8f, 1.6f);
                ep.startSize = Random.Range(0.5f, 1.3f) * Mathf.Clamp(radius * 0.2f, 0.6f, 2.5f);
                ep.startColor = new Color(1f, 1f, 1f, Random.Range(0.5f, 0.85f));
                _spray.Emit(ep, 1);
            }
            Ring(new Vector3(p.x, y + 0.05f, p.z), radius * 1.3f, 0.9f, new Color(0.8f, 0.9f, 1f, 0.5f));
        }

        public void Spray(Vector3 p, Vector3 velocity, float strength)
        {
            var ep = new ParticleSystem.EmitParams();
            Vector3 back = -new Vector3(velocity.x, 0f, velocity.z) * 0.12f;
            int count = _mobile ? 1 : 3;
            for (int i = 0; i < count; i++)
            {
                Vector3 side = Random.insideUnitSphere;
                side.y = 0f;
                ep.position = p + side * 0.4f;
                ep.velocity = back + side * 2.5f + Vector3.up * Random.Range(1.5f, 3.5f + strength * 5f);
                ep.startLifetime = Random.Range(0.5f, 1.1f);
                ep.startSize = Random.Range(0.35f, 0.8f) * (1f + strength);
                ep.startColor = new Color(1f, 1f, 1f, Random.Range(0.4f, 0.75f));
                _spray.Emit(ep, 1);
            }
        }

        public void Impact(Vector3 p, Vector3 normal, float strength)
        {
            Sparks(p, normal, 10 + Mathf.RoundToInt(strength * 20f));
            var ep = new ParticleSystem.EmitParams();
            int chunks = Mathf.RoundToInt(3 + strength * 8f);
            for (int i = 0; i < chunks; i++) EmitChunk(ref ep, p, normal * Random.Range(4f, 12f) + Random.insideUnitSphere * 6f, MeshBuilder.Rgba(0.55f, 0.53f, 0.5f), Random.Range(0.1f, 0.35f));
            var dep = new ParticleSystem.EmitParams();
            for (int i = 0; i < 6; i++)
            {
                dep.position = p + Random.insideUnitSphere * 0.6f;
                dep.velocity = normal * Random.Range(1f, 4f) + Random.insideUnitSphere * 1.5f;
                dep.startLifetime = Random.Range(1.2f, 2.5f);
                dep.startSize = Random.Range(1f, 2.2f);
                dep.startColor = new Color(1f, 1f, 1f, 0.6f);
                _dust.Emit(dep, 1);
            }
        }

        private void EmitChunk(ref ParticleSystem.EmitParams ep, Vector3 p, Vector3 velocity, Color32 color, float size)
        {
            ep.position = p;
            ep.velocity = velocity;
            ep.startLifetime = Random.Range(2.5f, 4.5f);
            ep.startSize3D = new Vector3(size, size * Random.Range(0.4f, 1f), size * Random.Range(0.6f, 1.2f));
            ep.rotation3D = new Vector3(Random.Range(0f, 360f), Random.Range(0f, 360f), Random.Range(0f, 360f));
            ep.angularVelocity3D = Random.insideUnitSphere * 540f;
            ep.startColor = color;
            _debris.Emit(ep, 1);
        }

        public void Explosion(Vector3 p, float size, Color32 debrisColor)
        {
            var ep = new ParticleSystem.EmitParams();
            int fire = _mobile ? 10 : 22;
            for (int i = 0; i < fire; i++)
            {
                ep.position = p + Random.insideUnitSphere * size * 1.2f + Vector3.up * size * 0.5f;
                ep.velocity = Random.insideUnitSphere * 5f * size + Vector3.up * Random.Range(2f, 6f);
                ep.startLifetime = Random.Range(0.45f, 1.0f);
                ep.startSize = Random.Range(2.2f, 4.2f) * size;
                ep.startColor = Color.Lerp(new Color(1f, 0.85f, 0.5f, 1f), new Color(1f, 0.35f, 0.08f, 1f), Random.value);
                _fire.Emit(ep, 1);
            }
            int smoke = _mobile ? 8 : 18;
            for (int i = 0; i < smoke; i++)
            {
                ep.position = p + Random.insideUnitSphere * size * 1.5f + Vector3.up * size;
                ep.velocity = Random.insideUnitSphere * 3f * size + Vector3.up * Random.Range(2f, 5f);
                ep.startLifetime = Random.Range(3f, 6.5f);
                ep.startSize = Random.Range(2.5f, 4.5f) * size;
                float s = Random.Range(0.6f, 1.1f);
                ep.startColor = new Color(s, s, s, Random.Range(0.6f, 0.9f));
                _smoke.Emit(ep, 1);
            }
            var cp = new ParticleSystem.EmitParams();
            int chunks = _mobile ? 8 : 16;
            for (int i = 0; i < chunks; i++)
            {
                Color32 c = Random.value < 0.5f ? debrisColor : MeshBuilder.Rgba(0.08f, 0.08f, 0.09f);
                EmitChunk(ref cp, p + Vector3.up * 0.8f, Random.insideUnitSphere * 14f * size + Vector3.up * Random.Range(6f, 14f), c, Random.Range(0.15f, 0.55f));
            }
            int sparkCount = _mobile ? 14 : 30;
            var sp = new ParticleSystem.EmitParams();
            for (int i = 0; i < sparkCount; i++)
            {
                sp.position = p + Vector3.up * 0.8f;
                sp.velocity = (Random.onUnitSphere + Vector3.up * 0.6f).normalized * Random.Range(8f, 28f);
                sp.startLifetime = Random.Range(0.4f, 1.2f);
                sp.startSize = Random.Range(0.04f, 0.09f);
                sp.startColor = new Color(1f, Random.Range(0.55f, 0.85f), 0.3f, 1f);
                _sparks.Emit(sp, 1);
            }
            Flash(p + Vector3.up * 2f, FireColor, 14f * size, 34f * size, 0.6f);
            Ring(p + Vector3.up * 0.2f, 11f * size, 0.5f, new Color(1f, 0.75f, 0.45f, 0.8f));
            float ground = WorldCollision.StreetHeight(p.x, p.z);
            if (p.y - ground < 2.5f && ground > WorldCollision.WaterSurface + 0.01f) Scorch(new Vector3(p.x, ground, p.z), 4f * size);
            var cam = CameraRig.Instance;
            if (cam != null && cam.Cam != null)
            {
                float d = Vector3.Distance(cam.Cam.transform.position, p);
                cam.Shake(Mathf.Clamp01(1f - d / (90f * size)) * 0.85f);
            }
        }

        public void Burn(Vector3 p, Transform follow, float seconds, float size)
        {
            if (_burns.Count >= (_mobile ? 4 : 10)) _burns.RemoveAt(0);
            _burns.Add(new BurnFx { Pos = p, Follow = follow, Life = seconds, Size = size });
        }

        /// <summary>Stops fires from following a transform that is being recycled (they burn out in place).</summary>
        public void Detach(Transform follow)
        {
            for (int i = 0; i < _burns.Count; i++)
                if (_burns[i].Follow == follow) _burns[i].Follow = null;
        }

        public void Shockwave(Vector3 p, float radius, float life, Color color) => Ring(p, radius, life, color);

        private void Ring(Vector3 p, float radius, float life, Color color)
        {
            var r = _rings[_nextRing];
            _nextRing = (_nextRing + 1) % _rings.Length;
            r.T.position = p;
            r.T.rotation = Quaternion.identity;
            r.Radius = radius;
            r.Life = r.MaxLife = life;
            r.Color = color;
            r.R.enabled = true;
            UpdateRing(r, 0f);
        }

        public void Flash(Vector3 p, Color color, float intensity, float range, float life)
        {
            var f = _flashes[_nextFlash];
            _nextFlash = (_nextFlash + 1) % _flashes.Length;
            f.L.transform.position = p;
            f.L.color = color;
            f.L.range = range;
            f.Intensity = intensity;
            f.L.intensity = intensity;
            f.Life = f.MaxLife = life;
            f.L.enabled = true;
        }

        public void Scorch(Vector3 p, float radius)
        {
            var s = _scorches[_nextScorch];
            _nextScorch = (_nextScorch + 1) % _scorches.Length;
            float y = Mathf.Max(p.y, WorldCollision.StreetHeight(p.x, p.z)) + 0.035f + _nextScorch * 0.002f;
            s.T.SetPositionAndRotation(new Vector3(p.x, y, p.z), Quaternion.Euler(0f, Random.Range(0f, 360f), 0f));
            s.T.localScale = new Vector3(radius * 2f, 1f, radius * 2f * Random.Range(0.8f, 1.1f));
            s.Life = 30f;
            s.R.enabled = true;
            _mpb.Clear();
            _mpb.SetColor(TintId, new Color(0.02f, 0.018f, 0.016f, 0.85f));
            s.R.SetPropertyBlock(_mpb);
        }

        /// <summary>Storm lightning striking the ground somewhere around the player.</summary>
        public void SkyStrike(Vector3 ground)
        {
            Vector3 top = ground + new Vector3(Random.Range(-250f, 250f), Random.Range(900f, 1300f), Random.Range(-250f, 250f));
            SpawnBolt(top, ground, 3.5f, 0.55f, 4, true);
            Flash(ground + Vector3.up * 30f, new Color(0.75f, 0.85f, 1f), 40f, 420f, 0.35f);
            if (ground.y > WorldCollision.WaterSurface + 0.05f) Scorch(ground, 3f);
            else Splash(ground, 6f);
        }

        // ------------------------------------------------------------------ update

        private void LateUpdate()
        {
            float dt = Time.deltaTime;
            if (_bolts == null) return;
            foreach (var b in _bolts)
            {
                if (!b.Active) continue;
                b.Life -= dt;
                if (b.Life <= 0f)
                {
                    b.Active = false;
                    SetBoltVisible(b, false);
                    continue;
                }
                b.Jitter -= dt;
                if (b.Jitter <= 0f)
                {
                    b.Jitter = Random.Range(0.03f, 0.055f);
                    Jag(b);
                }
                float fade = Mathf.Clamp01(b.Life / b.MaxLife);
                float flicker = Random.value < 0.18f ? 0.35f : 1f;
                float alpha = Mathf.Sqrt(fade) * flicker;
                Color c0 = new Color(0.85f, 0.97f, 1f, alpha);
                Color c1 = new Color(BoltColor.r, BoltColor.g, BoltColor.b, alpha * 0.85f);
                b.Main.startColor = c0;
                b.Main.endColor = c1;
                b.Main.widthMultiplier = b.Width * (0.6f + 0.4f * fade);
                foreach (var lr in b.Branch)
                {
                    lr.startColor = c1;
                    lr.endColor = new Color(c1.r, c1.g, c1.b, 0f);
                }
            }

            foreach (var r in _rings)
            {
                if (!r.R.enabled) continue;
                r.Life -= dt;
                if (r.Life <= 0f)
                {
                    r.R.enabled = false;
                    continue;
                }
                UpdateRing(r, 1f - r.Life / r.MaxLife);
            }

            foreach (var f in _flashes)
            {
                if (!f.L.enabled) continue;
                f.Life -= dt;
                if (f.Life <= 0f)
                {
                    f.L.enabled = false;
                    continue;
                }
                float k = f.Life / f.MaxLife;
                f.L.intensity = f.Intensity * k * k;
            }

            foreach (var s in _scorches)
            {
                if (!s.R.enabled) continue;
                s.Life -= dt;
                if (s.Life <= 0f)
                {
                    s.R.enabled = false;
                    continue;
                }
                if (s.Life < 6f)
                {
                    _mpb.Clear();
                    _mpb.SetColor(TintId, new Color(0.02f, 0.018f, 0.016f, 0.85f * s.Life / 6f));
                    s.R.SetPropertyBlock(_mpb);
                }
            }

            for (int i = _burns.Count - 1; i >= 0; i--)
            {
                var b = _burns[i];
                b.Life -= dt;
                if (b.Life <= 0f)
                {
                    _burns.RemoveAt(i);
                    continue;
                }
                if (b.Follow != null) b.Pos = b.Follow.position + Vector3.up * 0.9f;
                Vector3 p = b.Pos;
                float strength = Mathf.Clamp01(b.Life / 4f);
                b.FireTimer -= dt;
                if (b.FireTimer <= 0f)
                {
                    b.FireTimer = _mobile ? 0.12f : 0.06f;
                    var ep = new ParticleSystem.EmitParams
                    {
                        position = p + Random.insideUnitSphere * b.Size * 0.6f,
                        velocity = Vector3.up * Random.Range(1.5f, 3.5f) + Random.insideUnitSphere * 0.6f,
                        startLifetime = Random.Range(0.35f, 0.7f),
                        startSize = Random.Range(0.8f, 1.6f) * b.Size * (0.4f + 0.6f * strength),
                        startColor = Color.Lerp(new Color(1f, 0.75f, 0.35f, 1f), new Color(1f, 0.3f, 0.05f, 1f), Random.value),
                    };
                    _fire.Emit(ep, 1);
                }
                b.SmokeTimer -= dt;
                if (b.SmokeTimer <= 0f)
                {
                    b.SmokeTimer = _mobile ? 0.35f : 0.18f;
                    float s = Random.Range(0.25f, 0.45f);
                    var ep = new ParticleSystem.EmitParams
                    {
                        position = p + Vector3.up * b.Size + Random.insideUnitSphere * b.Size * 0.4f,
                        velocity = Vector3.up * Random.Range(2f, 4f) + Random.insideUnitSphere,
                        startLifetime = Random.Range(3.5f, 6f),
                        startSize = Random.Range(1.5f, 2.5f) * b.Size,
                        startColor = new Color(s, s, s, 0.8f),
                    };
                    _smoke.Emit(ep, 1);
                }
            }
        }

        private void UpdateRing(RingFx r, float t)
        {
            float e = 1f - (1f - t) * (1f - t) * (1f - t);
            float d = Mathf.Max(0.2f, r.Radius * 2f * Mathf.Lerp(0.08f, 1f, e));
            r.T.localScale = new Vector3(d, 1f, d);
            Color c = r.Color;
            c.a *= (1f - t);
            _mpb.Clear();
            _mpb.SetColor(TintId, c);
            r.R.SetPropertyBlock(_mpb);
        }

        private static void Jag(BoltFx b)
        {
            Vector3 d = b.B - b.A;
            float len = d.magnitude;
            if (len < 0.01f) len = 0.01f;
            int n = Mathf.Clamp(Mathf.RoundToInt(len / (b.Sky ? 30f : 1.1f)) + 2, 6, b.Pts.Length);
            Vector3 dir = d / len;
            Vector3 side = Vector3.Cross(dir, Mathf.Abs(dir.y) > 0.9f ? Vector3.right : Vector3.up).normalized;
            Vector3 up = Vector3.Cross(side, dir);
            float amp = b.Sky ? Mathf.Min(len * 0.05f, 60f) : Mathf.Min(len * 0.06f, 3.5f);
            float o1 = 0f, o2 = 0f;
            b.Main.positionCount = n;
            for (int i = 0; i < n; i++)
            {
                float t = i / (n - 1f);
                float taper = Mathf.Sin(t * Mathf.PI);
                o1 = Mathf.Lerp(o1, Random.Range(-1f, 1f), 0.65f);
                o2 = Mathf.Lerp(o2, Random.Range(-1f, 1f), 0.65f);
                Vector3 p = b.A + d * t + (side * o1 + up * o2) * (amp * taper);
                if (i == 0) p = b.A;
                else if (i == n - 1) p = b.B;
                b.Pts[i] = p;
                b.Main.SetPosition(i, p);
            }
            for (int k = 0; k < b.Branch.Length; k++)
            {
                var lr = b.Branch[k];
                if (k >= b.Branches)
                {
                    lr.positionCount = 0;
                    lr.enabled = false;
                    continue;
                }
                int si = Random.Range(1, n - 1);
                Vector3 s0 = b.Pts[si];
                Vector3 bd = (dir * 0.7f + Random.onUnitSphere * 0.8f).normalized;
                float bl = len * Random.Range(0.1f, 0.28f);
                const int bn = 6;
                lr.positionCount = bn;
                for (int j = 0; j < bn; j++)
                {
                    float t = j / (bn - 1f);
                    Vector3 p = s0 + bd * (bl * t) + Random.insideUnitSphere * (amp * 0.35f * t);
                    lr.SetPosition(j, p);
                }
                lr.widthMultiplier = b.Width * 0.45f;
                lr.enabled = b.Main.enabled || b.Active;
            }
        }
    }
}
