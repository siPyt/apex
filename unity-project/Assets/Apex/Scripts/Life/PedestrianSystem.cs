using System.Collections.Generic;
using UnityEngine;

namespace Apex
{
    public sealed class Pedestrian
    {
        public enum Mode { Walk, Wait, Cross, Return, Knocked, GetUp }

        public GameObject Go;
        public Transform T;
        public Transform Pivot;
        public HumanFactory.Body Body;
        public HumanoidPoser Poser;
        public int SpecIndex;
        public bool Alive;

        public Mode State;
        public int Bx, Bz;
        public int Edge;        // 0 S, 1 E, 2 N, 3 W
        public int Dir;         // +1 counter-clockwise, -1 clockwise (top view)
        public float Along;     // metres travelled along the current edge
        public float Lateral;   // personal offset from the sidewalk centre line
        public float WalkSpeed;
        public float Speed;
        public float Yaw;
        public float Phase;
        public float Timer;
        public float FleeTimer;
        public Vector3 FleeFrom;
        public Vector3 Target;
        public int CrossBx, CrossBz, CrossCorner;
        public int WaitIx, WaitIz, WaitAxis;
        public Vector3 Vel;
        public float Fall;      // 0 upright .. 1 lying
        public float FallSign;
        public bool Grounded;
        public int LastPose;
    }

    /// <summary>
    /// Sidewalk crowds: pedestrians loop the block perimeters, wait at crosswalks and cross on the
    /// signal, scatter from the hero's powers, get knocked over by blasts and get back up.
    /// </summary>
    public sealed class PedestrianSystem : MonoBehaviour
    {
        public static PedestrianSystem Instance { get; private set; }

        private const float RunSpeed = 5.6f;

        private readonly List<Pedestrian> _peds = new List<Pedestrian>();
        private readonly Dictionary<int, Stack<Pedestrian>> _free = new Dictionary<int, Stack<Pedestrian>>();
        private readonly List<HumanFactory.Spec> _specs = new List<HumanFactory.Spec>();
        private readonly List<int>[] _specsByClass = { new List<int>(), new List<int>(), new List<int>() };
        public readonly List<Vector3> Crossing = new List<Vector3>(16);
        private ApexQuality _q;
        private Transform _cam;
        private int _target;
        private float _radius;
        private int _frame;

        public int ActiveCount => _peds.Count;

        public void Init(ApexQuality quality, Transform cameraTransform)
        {
            Instance = this;
            _q = quality;
            _cam = cameraTransform;
            _target = quality.Pedestrians;
            _radius = quality.PedestrianRadius;
            var rng = new Rng(0xA9E5u);
            int perClass = quality.Mobile ? 8 : 16;
            Zone[] classZones = { Zone.Beach, Zone.Downtown, Zone.Suburb };
            for (int c = 0; c < 3; c++)
            {
                for (int i = 0; i < perClass; i++)
                {
                    _specsByClass[c].Add(_specs.Count);
                    _specs.Add(HumanFactory.RandomCivilian(ref rng, classZones[c]));
                }
            }
        }

        private void OnDestroy()
        {
            if (Instance == this) Instance = null;
        }

        private static int ZoneClass(Zone z)
        {
            switch (z)
            {
                case Zone.Beach:
                case Zone.Resort:
                case Zone.Keys:
                case Zone.ArtDeco:
                    return 0;
                case Zone.Downtown:
                case Zone.Midtown:
                    return 1;
                default:
                    return 2;
            }
        }

        // ------------------------------------------------------------------ block geometry

        internal static float Inset(int line) => WorldMap.RoadHalfWidth(line) + WorldMap.SidewalkWidth(line) * 0.62f;

        private static bool EdgeHasRoad(Block b, int edge)
        {
            switch (edge & 3)
            {
                case 0: return b.RoadS;
                case 1: return b.RoadE;
                case 2: return b.RoadN;
                default: return b.RoadW;
            }
        }

        /// <summary>Corner k (0 SW, 1 SE, 2 NE, 3 NW) of the sidewalk loop around block (bx, bz).</summary>
        internal static Vector3 Corner(int bx, int bz, int k)
        {
            float x0 = bx * WorldMap.Grid, z0 = bz * WorldMap.Grid;
            float x1 = x0 + WorldMap.Grid, z1 = z0 + WorldMap.Grid;
            float w = x0 + Inset(bx), e = x1 - Inset(bx + 1), s = z0 + Inset(bz), n = z1 - Inset(bz + 1);
            switch (k & 3)
            {
                case 0: return new Vector3(w, WorldMap.SidewalkY, s);
                case 1: return new Vector3(e, WorldMap.SidewalkY, s);
                case 2: return new Vector3(e, WorldMap.SidewalkY, n);
                default: return new Vector3(w, WorldMap.SidewalkY, n);
            }
        }

        private static void EdgeEnds(Pedestrian p, out Vector3 from, out Vector3 to)
        {
            Vector3 a = Corner(p.Bx, p.Bz, p.Edge), b = Corner(p.Bx, p.Bz, p.Edge + 1);
            if (p.Dir > 0)
            {
                from = a;
                to = b;
            }
            else
            {
                from = b;
                to = a;
            }
        }

        private static bool Walkable(Block b) => b.HasSlab && (b.RoadS || b.RoadE || b.RoadN || b.RoadW);

        // ------------------------------------------------------------------ spawning

        private Pedestrian Acquire(int specIndex)
        {
            Pedestrian p;
            if (_free.TryGetValue(specIndex, out var stack) && stack.Count > 0)
            {
                p = stack.Pop();
                p.Go.SetActive(true);
            }
            else
            {
                p = new Pedestrian { SpecIndex = specIndex };
                p.Go = new GameObject("Pedestrian");
                p.Go.transform.SetParent(transform, false);
                p.T = p.Go.transform;
                p.Pivot = new GameObject("Pivot").transform;
                p.Pivot.SetParent(p.T, false);
                p.Body = HumanFactory.Build(_specs[specIndex], p.Pivot, ApexMaterials.Props);
                p.Poser = new HumanoidPoser(p.Body.Root, p.Body.Bones);
            }
            p.Alive = true;
            p.Fall = 0f;
            p.Vel = Vector3.zero;
            p.FleeTimer = 0f;
            p.Timer = 0f;
            p.Phase = Random.value * 10f;
            p.LastPose = -100;
            float scale = Random.Range(0.93f, 1.07f);
            p.T.localScale = Vector3.one * scale;
            p.Pivot.localRotation = Quaternion.identity;
            p.Pivot.localPosition = Vector3.zero;
            _peds.Add(p);
            return p;
        }

        private void Release(Pedestrian p)
        {
            p.Alive = false;
            p.Go.SetActive(false);
            _peds.Remove(p);
            if (!_free.TryGetValue(p.SpecIndex, out var stack)) _free[p.SpecIndex] = stack = new Stack<Pedestrian>();
            if (stack.Count < 4) stack.Push(p);
            else Destroy(p.Go);
        }

        private bool TrySpawn(Vector3 focus, float rMin, float rMax, bool allowVisible)
        {
            for (int attempt = 0; attempt < 5; attempt++)
            {
                float ang = Random.value * Mathf.PI * 2f;
                float r = Mathf.Sqrt(Random.Range(rMin * rMin, rMax * rMax));
                float x = focus.x + Mathf.Cos(ang) * r, z = focus.z + Mathf.Sin(ang) * r;
                int bx = Mathf.FloorToInt(x / WorldMap.Grid), bz = Mathf.FloorToInt(z / WorldMap.Grid);
                var block = CityGen.GetBlock(bx, bz);
                if (!Walkable(block)) continue;
                int edge = Random.Range(0, 4);
                if (!EdgeHasRoad(block, edge))
                {
                    edge = (edge + 1) & 3;
                    if (!EdgeHasRoad(block, edge)) continue;
                }
                int dir = Random.value < 0.5f ? 1 : -1;
                Vector3 a = Corner(bx, bz, edge), b = Corner(bx, bz, edge + 1);
                float len = Vector3.Distance(a, b);
                float along = Random.Range(2f, Mathf.Max(2.5f, len - 2f));
                Vector3 from = dir > 0 ? a : b, to = dir > 0 ? b : a;
                Vector3 pos = Vector3.Lerp(from, to, along / Mathf.Max(len, 0.01f));
                if (!allowVisible && _cam != null)
                {
                    Vector3 d = pos - _cam.position;
                    if (d.magnitude < rMax * 0.7f && Vector3.Dot(d.normalized, _cam.forward) > 0.3f) continue;
                }
                if (NearAnother(pos, 1.6f)) continue;
                var cls = _specsByClass[ZoneClass(block.Zone)];
                var p = Acquire(cls[Random.Range(0, cls.Count)]);
                p.Bx = bx;
                p.Bz = bz;
                p.Edge = edge;
                p.Dir = dir;
                p.Along = along;
                p.Lateral = Random.Range(-0.55f, 0.55f);
                p.WalkSpeed = Random.Range(1.15f, 1.65f);
                p.Speed = p.WalkSpeed;
                p.State = Pedestrian.Mode.Walk;
                Vector3 h = (to - from).normalized;
                p.Yaw = Mathf.Atan2(h.x, h.z);
                p.T.SetPositionAndRotation(pos + RightOf(h) * p.Lateral, Quaternion.Euler(0f, p.Yaw * Mathf.Rad2Deg, 0f));
                return true;
            }
            return false;
        }

        private bool NearAnother(Vector3 pos, float dist)
        {
            float d2 = dist * dist;
            for (int i = 0; i < _peds.Count; i++)
                if ((_peds[i].T.position - pos).sqrMagnitude < d2) return true;
            return false;
        }

        public void Prefill(Vector3 focus)
        {
            int guard = 0;
            while (_peds.Count < _target && guard++ < _target * 8) TrySpawn(focus, 8f, _radius, true);
        }

        /// <summary>Driver bailing out of a car the hero grabbed.</summary>
        public void SpawnFleeing(Vector3 pos, Vector3 from)
        {
            if (_peds.Count >= _target + 6) return;
            var p = Acquire(_specsByClass[2][Random.Range(0, _specsByClass[2].Count)]);
            p.WalkSpeed = Random.Range(1.2f, 1.6f);
            pos.y = WorldCollision.StreetHeight(pos.x, pos.z);
            p.T.position = pos;
            p.Yaw = Random.value * Mathf.PI * 2f;
            p.Lateral = Random.Range(-0.4f, 0.4f);
            p.FleeFrom = from;
            p.FleeTimer = Random.Range(8f, 12f);
            BeginReturn(p);
        }

        private static Vector3 RightOf(Vector3 h) => new Vector3(h.z, 0f, -h.x);

        // ------------------------------------------------------------------ update

        public void Tick(float dt, Vector3 focus, HeroController hero)
        {
            if (dt <= 0f) return;
            dt = Mathf.Min(dt, 0.05f);
            _frame++;
            float time = Time.time;
            Crossing.Clear();
            Vector3 camPos = _cam != null ? _cam.position : focus;
            for (int i = _peds.Count - 1; i >= 0; i--)
            {
                var p = _peds[i];
                switch (p.State)
                {
                    case Pedestrian.Mode.Walk: StepWalk(p, dt, time); break;
                    case Pedestrian.Mode.Wait: StepWait(p, dt, time); break;
                    case Pedestrian.Mode.Cross: StepCross(p, dt); break;
                    case Pedestrian.Mode.Return: StepReturn(p, dt); break;
                    case Pedestrian.Mode.Knocked: StepKnocked(p, dt); break;
                    case Pedestrian.Mode.GetUp: StepGetUp(p, dt); break;
                }
                if (p.FleeTimer > 0f)
                {
                    p.FleeTimer -= dt;
                    if (p.FleeTimer <= 0f && (p.State == Pedestrian.Mode.Walk || p.State == Pedestrian.Mode.Return)) p.Speed = p.WalkSpeed;
                }
                if (p.State == Pedestrian.Mode.Cross) Crossing.Add(p.T.position);

                float d2 = (p.T.position - focus).sqrMagnitude;
                float far = _radius * 1.25f;
                if (d2 > far * far)
                {
                    Release(p);
                    continue;
                }
                // Animation LOD: near every frame, mid every 2nd, far every 4th.
                float c2 = (p.T.position - camPos).sqrMagnitude;
                int every = c2 < 45f * 45f ? 1 : (c2 < 90f * 90f ? 2 : 4);
                if ((_frame + i) % every == 0) Animate(p, dt * every, time);
            }

            int spawns = 0;
            while (_peds.Count < _target && spawns < 2)
            {
                TrySpawn(focus, _radius * 0.55f, _radius, false);
                spawns++;
            }
        }

        private void StepWalk(Pedestrian p, float dt, float time)
        {
            var block = CityGen.GetBlock(p.Bx, p.Bz);
            EdgeEnds(p, out var from, out var to);
            float len = Vector3.Distance(from, to);
            if (p.FleeTimer > 0f)
            {
                p.Speed = Mathf.MoveTowards(p.Speed, RunSpeed, 6f * dt);
                // Run away from the danger along the loop.
                Vector3 h0 = (to - from).normalized;
                Vector3 cur = Vector3.Lerp(from, to, p.Along / Mathf.Max(len, 0.01f));
                if (Vector3.Dot(h0, cur - p.FleeFrom) < -2f && p.Timer <= 0f)
                {
                    p.Dir = -p.Dir;
                    p.Along = Mathf.Max(0f, len - p.Along);
                    p.Timer = 2f;
                    EdgeEnds(p, out from, out to);
                }
            }
            p.Timer -= dt;
            p.Along += p.Speed * dt;
            if (p.Along >= len)
            {
                float over = p.Along - len;
                ArriveAtCorner(p, block, time, over);
                if (p.State != Pedestrian.Mode.Walk) return;
                EdgeEnds(p, out from, out to);
                len = Vector3.Distance(from, to);
            }
            Vector3 h = (to - from) / Mathf.Max(len, 0.01f);
            Vector3 pos = Vector3.Lerp(from, to, p.Along / Mathf.Max(len, 0.01f)) + RightOf(h) * p.Lateral;
            pos.y = WorldCollision.StreetHeight(pos.x, pos.z);
            p.Yaw = ApexMath.MoveTowardsAngle(p.Yaw, Mathf.Atan2(h.x, h.z), 6f * dt);
            p.T.SetPositionAndRotation(pos, Quaternion.Euler(0f, p.Yaw * Mathf.Rad2Deg, 0f));
        }

        private void ArriveAtCorner(Pedestrian p, Block block, float time, float over)
        {
            int corner = p.Dir > 0 ? (p.Edge + 1) & 3 : p.Edge & 3;
            // Consider crossing one of the two streets meeting at this corner.
            if (p.FleeTimer <= 0f && Random.value < 0.35f && TryStartWait(p, corner))
            {
                return;
            }
            int nextEdge = p.Dir > 0 ? (p.Edge + 1) & 3 : (p.Edge + 3) & 3;
            if (EdgeHasRoad(block, nextEdge) && Random.value > 0.06f)
            {
                p.Edge = nextEdge;
                p.Along = over;
            }
            else
            {
                p.Dir = -p.Dir;
                p.Along = over;
            }
        }

        /// <summary>Corner k of block b touches the intersection (ix, iz). Returns the street to cross.</summary>
        private bool TryStartWait(Pedestrian p, int corner)
        {
            int axis = Random.value < 0.5f ? 0 : 1;
            if (!CrossingFor(p.Bx, p.Bz, corner, axis, out int ix, out int iz, out int nbx, out int nbz, out int ncorner)) return false;
            if (!HasSignal(ix, iz)) return false;
            if (!Walkable(CityGen.GetBlock(nbx, nbz))) return false;
            p.State = Pedestrian.Mode.Wait;
            // Long enough to see the next red phase start (the signal cycle is 26 s).
            p.Timer = Random.Range(18f, 32f);
            p.WaitIx = ix;
            p.WaitIz = iz;
            p.WaitAxis = axis;
            p.CrossBx = nbx;
            p.CrossBz = nbz;
            p.CrossCorner = ncorner;
            Vector3 c = Corner(p.Bx, p.Bz, corner);
            Vector3 target = Corner(nbx, nbz, ncorner);
            Vector3 toward = (target - c).normalized;
            p.Target = target;
            p.Yaw = Mathf.Atan2(toward.x, toward.z);
            Vector3 pos = c + toward * 0.6f + RightOf(toward) * p.Lateral * 0.6f;
            pos.y = WorldMap.SidewalkY;
            p.T.SetPositionAndRotation(pos, Quaternion.Euler(0f, p.Yaw * Mathf.Rad2Deg, 0f));
            p.Speed = 0f;
            return true;
        }

        internal static bool HasSignal(int ix, int iz) => TrafficSystem.HasSignal(ix, iz);

        /// <summary>
        /// From corner <paramref name="corner"/> (0 SW, 1 SE, 2 NE, 3 NW) of block (bx, bz), crossing the
        /// street along Z (axis 0) or along X (axis 1) at intersection (ix, iz) leads to corner
        /// <paramref name="ncorner"/> of block (nbx, nbz). Returns false when that street does not exist.
        /// </summary>
        internal static bool CrossingFor(int bx, int bz, int corner, int axis, out int ix, out int iz, out int nbx, out int nbz, out int ncorner)
        {
            corner &= 3;
            ix = bx + (corner == 1 || corner == 2 ? 1 : 0);
            iz = bz + (corner == 2 || corner == 3 ? 1 : 0);
            nbx = bx;
            nbz = bz;
            if (axis == 0)
            {
                nbx += (corner == 1 || corner == 2) ? 1 : -1;
                ncorner = corner == 0 ? 1 : (corner == 1 ? 0 : (corner == 2 ? 3 : 2));
                return WorldMap.RoadSegment(0, ix, iz) || WorldMap.RoadSegment(0, ix, iz - 1);
            }
            nbz += (corner == 2 || corner == 3) ? 1 : -1;
            ncorner = corner == 0 ? 3 : (corner == 1 ? 2 : (corner == 2 ? 1 : 0));
            return WorldMap.RoadSegment(1, iz, ix) || WorldMap.RoadSegment(1, iz, ix - 1);
        }

        /// <summary>Seconds of red left for traffic on <paramref name="axis"/> (0 when not red).</summary>
        private static float RedRemaining(int ix, int iz, int axis, float time)
        {
            float ph = WorldMap.SignalPhase(ix, iz, time);
            if (axis == 1) ph = WorldMap.Frac(ph + 0.5f);
            return ph >= 0.5f ? (1f - ph) * WorldMap.SignalCycle : 0f;
        }

        /// <summary>Brisk crossing pace relative to the normal walking speed.</summary>
        internal const float CrossPace = 1.3f;

        /// <summary>
        /// Walk when the crossed street turns red: wait for the full crossing time if the red phase is long
        /// enough, otherwise go while most of the red is still ahead (wide arterials take longer than one red
        /// phase; traffic yields to anyone still on the crosswalk).
        /// </summary>
        internal static bool ShouldStartCrossing(float redRemaining, float crossLength, float crossSpeed)
        {
            float need = crossLength / Mathf.Max(crossSpeed, 0.1f) + 1f;
            float redLength = WorldMap.SignalCycle * 0.5f;
            return redRemaining > Mathf.Min(need, redLength * 0.8f);
        }

        private void StepWait(Pedestrian p, float dt, float time)
        {
            p.Speed = 0f;
            p.Timer -= dt;
            float crossLen = Vector3.Distance(p.T.position, p.Target);
            float pace = p.WalkSpeed * CrossPace;
            if (p.FleeTimer > 0f || ShouldStartCrossing(RedRemaining(p.WaitIx, p.WaitIz, p.WaitAxis, time), crossLen, pace))
            {
                p.State = Pedestrian.Mode.Cross;
                p.Speed = p.FleeTimer > 0f ? RunSpeed : pace;
                return;
            }
            if (p.Timer <= 0f)
            {
                // Gave up: keep walking the loop.
                p.State = Pedestrian.Mode.Walk;
                SnapToLoop(p);
            }
        }

        private void StepCross(Pedestrian p, float dt)
        {
            if (p.FleeTimer > 0f) p.Speed = Mathf.MoveTowards(p.Speed, RunSpeed, 6f * dt);
            Vector3 pos = p.T.position;
            Vector3 d = p.Target - pos;
            d.y = 0f;
            float dist = d.magnitude;
            float step = p.Speed * dt;
            if (dist <= step + 0.05f)
            {
                p.Bx = p.CrossBx;
                p.Bz = p.CrossBz;
                // Continue along an edge leaving the arrival corner.
                var block = CityGen.GetBlock(p.Bx, p.Bz);
                int k = p.CrossCorner;
                int ccwEdge = k & 3, cwEdge = (k + 3) & 3;
                bool ccw = EdgeHasRoad(block, ccwEdge), cw = EdgeHasRoad(block, cwEdge);
                if (ccw && (!cw || Random.value < 0.5f))
                {
                    p.Edge = ccwEdge;
                    p.Dir = 1;
                }
                else
                {
                    p.Edge = cwEdge;
                    p.Dir = -1;
                }
                p.Along = 0f;
                p.State = Pedestrian.Mode.Walk;
                if (p.FleeTimer <= 0f) p.Speed = p.WalkSpeed;
                return;
            }
            Vector3 h = d / dist;
            pos += h * step;
            pos.y = WorldCollision.StreetHeight(pos.x, pos.z);
            p.Yaw = ApexMath.MoveTowardsAngle(p.Yaw, Mathf.Atan2(h.x, h.z), 8f * dt);
            p.T.SetPositionAndRotation(pos, Quaternion.Euler(0f, p.Yaw * Mathf.Rad2Deg, 0f));
        }

        /// <summary>Walk (or run) straight back to the nearest point of the block's sidewalk loop.</summary>
        private void BeginReturn(Pedestrian p)
        {
            Vector3 pos = p.T.position;
            int bx = Mathf.FloorToInt(pos.x / WorldMap.Grid), bz = Mathf.FloorToInt(pos.z / WorldMap.Grid);
            var block = CityGen.GetBlock(bx, bz);
            p.Bx = bx;
            p.Bz = bz;
            if (!Walkable(block))
            {
                // Nowhere sensible to go: wander off in a straight line away from danger.
                Vector3 away = pos - p.FleeFrom;
                away.y = 0f;
                if (away.sqrMagnitude < 0.01f) away = Random.insideUnitSphere;
                away.y = 0f;
                p.Target = pos + away.normalized * 60f;
                p.Edge = -1;
                p.State = Pedestrian.Mode.Return;
                p.Speed = p.FleeTimer > 0f ? RunSpeed : p.WalkSpeed;
                return;
            }
            float best = float.MaxValue;
            Vector3 bestPt = pos;
            int bestEdge = 0;
            float bestAlong = 0f;
            for (int e = 0; e < 4; e++)
            {
                if (!EdgeHasRoad(block, e)) continue;
                Vector3 a = Corner(bx, bz, e), b = Corner(bx, bz, e + 1);
                Vector3 ab = b - a;
                float t = Mathf.Clamp01(Vector3.Dot(pos - a, ab) / Mathf.Max(ab.sqrMagnitude, 1e-4f));
                Vector3 q = a + ab * t;
                float d = (q - pos).sqrMagnitude;
                if (d < best)
                {
                    best = d;
                    bestPt = q;
                    bestEdge = e;
                    bestAlong = ab.magnitude * t;
                }
            }
            Vector3 eh = (Corner(bx, bz, bestEdge + 1) - Corner(bx, bz, bestEdge)).normalized;
            // Pick the walking direction that leads away from the danger.
            int dir = Vector3.Dot(eh, bestPt - p.FleeFrom) >= 0f ? 1 : -1;
            float len = Vector3.Distance(Corner(bx, bz, bestEdge), Corner(bx, bz, bestEdge + 1));
            p.Edge = bestEdge;
            p.Dir = dir;
            p.Along = dir > 0 ? bestAlong : len - bestAlong;
            p.Target = bestPt;
            p.State = Pedestrian.Mode.Return;
            p.Speed = p.FleeTimer > 0f ? RunSpeed : p.WalkSpeed;
        }

        private void SnapToLoop(Pedestrian p)
        {
            BeginReturn(p);
        }

        private void StepReturn(Pedestrian p, float dt)
        {
            Vector3 pos = p.T.position;
            Vector3 d = p.Target - pos;
            d.y = 0f;
            float dist = d.magnitude;
            float step = p.Speed * dt;
            if (dist <= step + 0.05f)
            {
                if (p.Edge < 0)
                {
                    BeginReturn(p);
                    if (p.Edge < 0) p.Target = pos + Random.insideUnitSphere * 30f;
                    return;
                }
                p.State = Pedestrian.Mode.Walk;
                return;
            }
            Vector3 h = d / dist;
            float x = pos.x + h.x * step, z = pos.z + h.z * step;
            WorldCollision.ResolveWalls(ref x, ref z, pos.y, 1.7f, 0.3f);
            pos = new Vector3(x, WorldCollision.StreetHeight(x, z), z);
            p.Yaw = ApexMath.MoveTowardsAngle(p.Yaw, Mathf.Atan2(h.x, h.z), 8f * dt);
            p.T.SetPositionAndRotation(pos, Quaternion.Euler(0f, p.Yaw * Mathf.Rad2Deg, 0f));
        }

        private void StepKnocked(Pedestrian p, float dt)
        {
            Vector3 pos = p.T.position;
            if (!p.Grounded)
            {
                p.Vel.y -= 18f * dt;
                pos += p.Vel * dt;
                float x = pos.x, z = pos.z;
                if (WorldCollision.ResolveWalls(ref x, ref z, pos.y, 1.6f, 0.3f))
                {
                    p.Vel.x *= -0.3f;
                    p.Vel.z *= -0.3f;
                }
                pos.x = x;
                pos.z = z;
                float ground = WorldCollision.SurfaceHeight(x, z, pos.y + 0.5f, 0.5f);
                if (pos.y <= ground)
                {
                    pos.y = ground;
                    if (p.Vel.y < -6f)
                    {
                        p.Vel.y = -p.Vel.y * 0.25f;
                        Powers.Instance?.Dust(pos, 0.8f, ground <= WorldCollision.WaterSurface + 0.01f);
                    }
                    else
                    {
                        p.Vel.y = 0f;
                        p.Grounded = true;
                    }
                    p.Vel.x *= 0.6f;
                    p.Vel.z *= 0.6f;
                }
                p.Fall = Mathf.MoveTowards(p.Fall, 1f, dt * 2.4f);
            }
            else
            {
                // Slide to a stop, then lie still.
                Vector3 hv = new Vector3(p.Vel.x, 0f, p.Vel.z);
                hv = Vector3.MoveTowards(hv, Vector3.zero, 9f * dt);
                p.Vel = hv;
                float x = pos.x + hv.x * dt, z = pos.z + hv.z * dt;
                WorldCollision.ResolveWalls(ref x, ref z, pos.y, 0.5f, 0.3f);
                pos = new Vector3(x, WorldCollision.SurfaceHeight(x, z, pos.y + 0.5f, 0.6f), z);
                p.Fall = Mathf.MoveTowards(p.Fall, 1f, dt * 3f);
                p.Timer -= dt;
                if (p.Timer <= 0f && hv.sqrMagnitude < 0.05f)
                {
                    p.State = Pedestrian.Mode.GetUp;
                    p.Timer = 1.1f;
                }
            }
            p.T.position = pos;
            ApplyFall(p);
        }

        private void StepGetUp(Pedestrian p, float dt)
        {
            p.Timer -= dt;
            p.Fall = Mathf.Clamp01(p.Timer / 1.1f);
            ApplyFall(p);
            if (p.Timer <= 0f)
            {
                p.Fall = 0f;
                ApplyFall(p);
                p.FleeTimer = Random.Range(8f, 14f);
                BeginReturn(p);
            }
        }

        private static void ApplyFall(Pedestrian p)
        {
            // Rotate about the hips so the body tips over and lies on the ground.
            float angle = p.Fall * 90f * p.FallSign;
            Quaternion q = Quaternion.AngleAxis(angle, Vector3.right);
            Vector3 pivot = Vector3.up * 0.95f;
            Vector3 lying = Vector3.up * (-0.8f * p.Fall);
            p.Pivot.localRotation = q;
            p.Pivot.localPosition = pivot - q * pivot + lying;
        }

        private void Animate(Pedestrian p, float dt, float time)
        {
            float speed = p.State == Pedestrian.Mode.Wait || p.State == Pedestrian.Mode.Knocked || p.State == Pedestrian.Mode.GetUp ? 0f : p.Speed;
            p.Phase += dt * speed / 1.45f * Mathf.PI * 2f * (speed > 3f ? 0.62f : 1f);
            if (p.Phase > 1000f) p.Phase -= Mathf.PI * 200f;
            float s = speed < 0.05f ? 0f : (speed < RunSpeed * 0.7f ? Mathf.Clamp(speed / 1.4f, 0.4f, 1.2f) : 2f);
            bool knocked = p.State == Pedestrian.Mode.Knocked;
            var pose = new PoseInput
            {
                Phase = p.Phase,
                Speed = s,
                Airborne = knocked ? (p.Grounded ? 0.5f : 1f) : 0f,
                Crouch = knocked && p.Grounded ? 0.25f : (p.State == Pedestrian.Mode.GetUp ? p.Fall * 0.8f : 0f),
                Fist = p.FleeTimer > 0f ? 0.6f : 0.15f,
                Time = time + p.SpecIndex,
                Lean = p.FleeTimer > 0f ? 0.12f : 0f,
            };
            p.Poser.Apply(pose);
        }

        // ------------------------------------------------------------------ reactions

        public void Scare(Vector3 center, float radius)
        {
            float r2 = radius * radius;
            for (int i = 0; i < _peds.Count; i++)
            {
                var p = _peds[i];
                if ((p.T.position - center).sqrMagnitude > r2) continue;
                if (p.State == Pedestrian.Mode.Knocked || p.State == Pedestrian.Mode.GetUp) continue;
                p.FleeFrom = center;
                p.FleeTimer = Random.Range(7f, 12f);
                p.Timer = 0f;
                if (p.State == Pedestrian.Mode.Wait) BeginReturn(p);
            }
        }

        public void Impulse(Vector3 center, float radius, float strength)
        {
            float r2 = radius * radius;
            for (int i = 0; i < _peds.Count; i++)
            {
                var p = _peds[i];
                Vector3 d = p.T.position + Vector3.up - center;
                if (d.sqrMagnitude > r2) continue;
                float k = 1f - d.magnitude / radius;
                Vector3 away = new Vector3(d.x, 0f, d.z);
                if (away.sqrMagnitude < 1e-4f) away = new Vector3(Random.Range(-1f, 1f), 0f, Random.Range(-1f, 1f));
                away.Normalize();
                Knock(p, away * (strength * k * 1.2f + 1.5f) + Vector3.up * (strength * k * 0.6f + 2f), center);
            }
        }

        private void Knock(Pedestrian p, Vector3 velocity, Vector3 from)
        {
            p.State = Pedestrian.Mode.Knocked;
            p.Vel = velocity;
            p.Grounded = false;
            p.Timer = Random.Range(2.2f, 4f);
            p.FleeFrom = from;
            Vector3 flat = new Vector3(velocity.x, 0f, velocity.z);
            if (flat.sqrMagnitude > 1e-4f)
            {
                // Face the blast so the fall goes backwards (or forwards when hit from behind).
                float awayYaw = Mathf.Atan2(flat.x, flat.z);
                float diff = Mathf.Abs(ApexMath.WrapAngle(awayYaw - p.Yaw));
                p.FallSign = diff < Mathf.PI * 0.5f ? 1f : -1f;
                p.Yaw = diff < Mathf.PI * 0.5f ? awayYaw : awayYaw + Mathf.PI;
                p.T.rotation = Quaternion.Euler(0f, p.Yaw * Mathf.Rad2Deg, 0f);
            }
            else
            {
                p.FallSign = Random.value < 0.5f ? 1f : -1f;
            }
        }

        /// <summary>The hero shoulders through crowds: shove aside when walking, bowl over when sprinting.</summary>
        public void CollideHero(HeroController hero)
        {
            if (hero == null) return;
            Vector3 hp = hero.transform.position;
            float speed = hero.HorizontalSpeed;
            for (int i = 0; i < _peds.Count; i++)
            {
                var p = _peds[i];
                if (p.State == Pedestrian.Mode.Knocked) continue;
                Vector3 d = p.T.position - hp;
                if (Mathf.Abs(d.y) > 1.6f) continue;
                d.y = 0f;
                float dist = d.magnitude;
                const float reach = 0.75f;
                if (dist > reach) continue;
                Vector3 away = dist > 1e-3f ? d / dist : hero.transform.right;
                if (speed > 8f || (hero.Flying && hero.Velocity.magnitude > 10f))
                {
                    Vector3 hv = hero.Velocity;
                    hv.y = 0f;
                    Knock(p, away * 4f + hv * 0.45f + Vector3.up * 3.5f, hp);
                }
                else
                {
                    Vector3 np = hp + away * reach;
                    np.y = p.T.position.y;
                    p.T.position = np;
                    if (p.FleeTimer <= 0f && speed > 2f)
                    {
                        p.FleeFrom = hp;
                        p.FleeTimer = 3f;
                    }
                }
            }
        }
    }
}
