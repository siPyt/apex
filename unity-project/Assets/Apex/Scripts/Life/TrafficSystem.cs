using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;

namespace Apex
{
    public sealed class TrafficCar
    {
        public enum Mode { Lane, Turn, Deck, Held, Ballistic, Wreck }

        public GameObject Go;
        public Transform T;
        public MeshFilter Filter;
        public MeshRenderer Renderer;
        public MeshRenderer Beam;
        public PropFactory.CarBody Body;
        public int Paint;
        public Vector3 Size;
        public Mode State;
        public bool Alive;
        public bool Burned;
        public float Health;
        public float Fuse = -1f;

        // Grid driving.
        public int Axis, Dir, Line, Lane;
        public float S, Speed, Cruise, PrevSpeed;
        public int PlannedCross = int.MinValue;
        public int Choice;

        // Turning (quadratic Bezier through the intersection).
        public Vector3 P0, P1, P2;
        public float TurnT, TurnLen, TurnSpeed;
        public int NAxis, NDir, NLine, NLane;

        // Highway / causeway driving.
        public Deck Deck;
        public float DeckS, DeckLat;
        public int DeckDir;

        // Ballistic (thrown / blasted).
        public Vector3 Vel, AngVel;
        public bool ExplodeOnImpact;
        public float WreckTime;
        public bool Sinking;

        public Vector3 Heading = Vector3.forward;
        public float Pitch, Roll;

        public Vector3 Center => T.position + T.up * (Size.y * 0.5f);
        public bool Driving => State == Mode.Lane || State == Mode.Turn || State == Mode.Deck;
    }

    /// <summary>
    /// Ambient traffic on the street grid (signals, turns, following) and on the elevated highways,
    /// plus everything the hero does to cars: lifting, throwing, blasting and chain explosions.
    /// </summary>
    public sealed class TrafficSystem : MonoBehaviour
    {
        public static TrafficSystem Instance { get; private set; }

        private const float BrakeDecel = 7.5f, Accel = 2.8f, StopLineGap = 4.3f;
        private const float GravityCar = 22f;

        private readonly List<TrafficCar> _cars = new List<TrafficCar>();
        private readonly List<TrafficCar> _pool = new List<TrafficCar>();
        private readonly Dictionary<int, Mesh> _meshes = new Dictionary<int, Mesh>();
        private readonly List<int> _trafficDecks = new List<int>();
        private ApexQuality _q;
        private Material _beamMat;
        private Mesh _beamMesh;
        private int _targetCount;
        private float _radius;
        private Vector3 _focus;
        private Transform _cam;

        private static readonly PropFactory.CarBody[] BodyMix =
        {
            PropFactory.CarBody.Sedan, PropFactory.CarBody.Sedan, PropFactory.CarBody.Sedan, PropFactory.CarBody.Suv,
            PropFactory.CarBody.Suv, PropFactory.CarBody.Coupe, PropFactory.CarBody.Pickup, PropFactory.CarBody.Van,
            PropFactory.CarBody.Taxi, PropFactory.CarBody.Sedan, PropFactory.CarBody.Suv, PropFactory.CarBody.Coupe,
            PropFactory.CarBody.Police, PropFactory.CarBody.Sedan, PropFactory.CarBody.Pickup, PropFactory.CarBody.Bus,
        };

        public int ActiveCount => _cars.Count;

        public void Init(ApexQuality quality, Transform cameraTransform)
        {
            Instance = this;
            _q = quality;
            _cam = cameraTransform;
            _targetCount = quality.TrafficCars;
            _radius = quality.TrafficRadius;
            for (int i = 0; i < WorldMap.Decks.Count; i++)
            {
                var k = WorldMap.Decks[i].Kind;
                if (k == DeckKind.Highway || k == DeckKind.Causeway || k == DeckKind.KeysBridge || k == DeckKind.GradeRoad) _trafficDecks.Add(i);
            }
            _beamMat = ApexMaterials.FxGlow != null ? new Material(ApexMaterials.FxGlow) { name = "HeadlightPool" } : null;
            if (_beamMat != null)
            {
                _beamMat.SetColor("_TintColor", new Color(1f, 0.9f, 0.72f, 0.55f));
                _beamMat.renderQueue = 2995;
            }
            var mb = new MeshBuilder(4);
            mb.Quad(new Vector3(-0.5f, 0f, 0f), new Vector3(-0.5f, 0f, 1f), new Vector3(0.5f, 0f, 1f), new Vector3(0.5f, 0f, 0f),
                new Vector2(0f, 0.5f), new Vector2(0f, 1f), new Vector2(1f, 1f), new Vector2(1f, 0.5f));
            _beamMesh = mb.ToMesh("HeadlightPool");
        }

        private void OnDestroy()
        {
            if (Instance == this) Instance = null;
        }

        // ------------------------------------------------------------------ lanes

        internal static bool Arterial(int line) => WorldMap.IsArterialLine(line);
        internal static int LaneCount(int line) => Arterial(line) ? 2 : 1;
        internal static float LaneOffset(int line, int lane) => Arterial(line) ? (lane == 0 ? 2.1f : 5.8f) : 2.2f;
        internal static Vector3 HeadingOf(int axis, int dir) => axis == 0 ? new Vector3(0f, 0f, dir) : new Vector3(dir, 0f, 0f);
        internal static Vector3 RightOf(Vector3 h) => new Vector3(h.z, 0f, -h.x);

        internal static Vector3 LanePoint(int axis, int dir, int line, int lane, float s)
        {
            Vector3 h = HeadingOf(axis, dir);
            float lc = line * WorldMap.Grid;
            Vector3 p = axis == 0 ? new Vector3(lc, WorldMap.LandY, s) : new Vector3(s, WorldMap.LandY, lc);
            return p + RightOf(h) * LaneOffset(line, lane);
        }

        internal static int NextCross(float s, int dir)
        {
            float g = s / WorldMap.Grid;
            return dir > 0 ? Mathf.FloorToInt(g + 1e-4f) + 1 : Mathf.CeilToInt(g - 1e-4f) - 1;
        }

        internal static bool HasSignal(int ix, int iz)
        {
            bool alongZ = WorldMap.RoadSegment(0, ix, iz) || WorldMap.RoadSegment(0, ix, iz - 1);
            bool alongX = WorldMap.RoadSegment(1, iz, ix) || WorldMap.RoadSegment(1, iz, ix - 1);
            return alongZ && alongX;
        }

        /// <summary>
        /// Quadratic Bezier through intersection <paramref name="cross"/> for choice 1 (right), 2 (left)
        /// or 3 (U-turn at a dead end), plus the lane the car ends up in.
        /// </summary>
        internal static void TurnGeometry(int axis, int dir, int line, int lane, int cross, int choice,
            out Vector3 p0, out Vector3 p1, out Vector3 p2, out int nAxis, out int nDir, out int nLine, out int nLane)
        {
            Vector3 h = HeadingOf(axis, dir);
            Vector3 r = RightOf(h);
            float lc = line * WorldMap.Grid, cc = cross * WorldMap.Grid;
            Vector3 c = axis == 0 ? new Vector3(lc, WorldMap.LandY, cc) : new Vector3(cc, WorldMap.LandY, lc);
            float o1 = LaneOffset(line, lane);
            if (choice == 3)
            {
                nAxis = axis;
                nDir = -dir;
                nLine = line;
                nLane = 0;
                float o2 = LaneOffset(line, 0);
                p0 = c - h * 14f + r * o1;
                p1 = c - h * 2f;
                p2 = c - h * 14f - r * o2;
                return;
            }
            int newAxis = 1 - axis;
            int rightDir = axis == 0 ? dir : -dir;
            nDir = choice == 1 ? rightDir : -rightDir;
            Vector3 h2 = HeadingOf(newAxis, nDir);
            Vector3 r2 = RightOf(h2);
            nLane = choice == 1 ? LaneCount(cross) - 1 : 0;
            float on = LaneOffset(cross, nLane);
            nAxis = newAxis;
            nLine = cross;
            p0 = c - h * (WorldMap.RoadHalfWidth(cross) + 1f) + r * o1;
            p2 = c + h2 * (WorldMap.RoadHalfWidth(line) + 1f) + r2 * on;
            // Corner control point: where the incoming and outgoing lane centre lines meet.
            p1 = c + r * o1 + h * (Vector3.Dot(r2, h) * on);
        }

        private static float DeckLaneOffset(Deck d, int lane) => d.Kind == DeckKind.Highway ? 1f + (lane + 0.5f) * 3.6f : 2.3f;

        // ------------------------------------------------------------------ meshes

        private Mesh CarMesh(PropFactory.CarBody body, int paint, bool burned)
        {
            int key = burned ? 1000 + (int)body : (int)body * 100 + paint;
            if (_meshes.TryGetValue(key, out var mesh) && mesh != null) return mesh;
            var mb = new MeshBuilder(2048);
            Color32 color = burned ? MeshBuilder.Rgba(0.045f, 0.04f, 0.038f) : CityGen.CarPaints[paint % CityGen.CarPaints.Length];
            PropFactory.Car(mb, body, color, true);
            if (burned)
            {
                // Charred: kill emission and gloss.
                for (int i = 0; i < mb.Col.Count; i++)
                {
                    var c = mb.Col[i];
                    mb.Col[i] = new Color32((byte)(c.r * 0.25f), (byte)(c.g * 0.22f), (byte)(c.b * 0.2f), 20);
                    mb.Uv1[i] = new Vector2(0f, 0f);
                }
            }
            mesh = mb.ToMesh(burned ? "Wreck" : "Car");
            _meshes[key] = mesh;
            return mesh;
        }

        private TrafficCar Acquire(PropFactory.CarBody body, int paint)
        {
            TrafficCar car;
            if (_pool.Count > 0)
            {
                car = _pool[_pool.Count - 1];
                _pool.RemoveAt(_pool.Count - 1);
                car.Go.SetActive(true);
            }
            else
            {
                car = new TrafficCar();
                car.Go = new GameObject("TrafficCar");
                car.Go.transform.SetParent(transform, false);
                car.T = car.Go.transform;
                car.Filter = car.Go.AddComponent<MeshFilter>();
                car.Renderer = car.Go.AddComponent<MeshRenderer>();
                car.Renderer.sharedMaterial = ApexMaterials.Props;
                car.Renderer.shadowCastingMode = ShadowCastingMode.On;
                car.Renderer.receiveShadows = true;
                if (_beamMat != null)
                {
                    var beam = new GameObject("Headlights");
                    beam.transform.SetParent(car.T, false);
                    beam.AddComponent<MeshFilter>().sharedMesh = _beamMesh;
                    car.Beam = beam.AddComponent<MeshRenderer>();
                    car.Beam.sharedMaterial = _beamMat;
                    car.Beam.shadowCastingMode = ShadowCastingMode.Off;
                    car.Beam.receiveShadows = false;
                    car.Beam.enabled = false;
                }
            }
            car.Body = body;
            car.Paint = paint;
            car.Size = PropFactory.CarSize(body);
            car.Filter.sharedMesh = CarMesh(body, paint, false);
            car.Alive = true;
            car.Burned = false;
            car.Health = body == PropFactory.CarBody.Bus ? 160f : 100f;
            car.Fuse = -1f;
            car.Vel = car.AngVel = Vector3.zero;
            car.ExplodeOnImpact = false;
            car.WreckTime = 0f;
            car.Sinking = false;
            car.PlannedCross = int.MinValue;
            car.Pitch = car.Roll = 0f;
            car.T.localScale = Vector3.one;
            if (car.Beam != null)
            {
                car.Beam.transform.localPosition = new Vector3(0f, 0.08f, car.Size.z * 0.5f + 0.2f);
                car.Beam.transform.localScale = new Vector3(car.Size.x * 1.9f, 1f, 11f);
            }
            _cars.Add(car);
            return car;
        }

        private void Release(TrafficCar car)
        {
            car.Alive = false;
            Powers.Instance?.Detach(car.T);
            car.Go.SetActive(false);
            _cars.Remove(car);
            if (_pool.Count < 24) _pool.Add(car);
            else Destroy(car.Go);
        }

        // ------------------------------------------------------------------ spawning

        private bool Occupied(Vector3 p, float clearance)
        {
            float c2 = clearance * clearance;
            for (int i = 0; i < _cars.Count; i++)
                if ((_cars[i].T.position - p).sqrMagnitude < c2) return true;
            return false;
        }

        private bool VisibleClose(Vector3 p, float range)
        {
            if (_cam == null) return false;
            Vector3 d = p - _cam.position;
            float dist = d.magnitude;
            if (dist > range) return false;
            return Vector3.Dot(d / Mathf.Max(dist, 0.01f), _cam.forward) > 0.35f;
        }

        private PropFactory.CarBody PickBody(bool arterial, bool highway)
        {
            var b = BodyMix[Random.Range(0, BodyMix.Length)];
            if (b == PropFactory.CarBody.Bus && !(arterial || highway)) b = PropFactory.CarBody.Sedan;
            return b;
        }

        private static int PickPaint(PropFactory.CarBody body) => body == PropFactory.CarBody.Taxi ? 8 : Random.Range(0, CityGen.CarPaints.Length);

        private bool TrySpawnGrid(Vector3 focus, float rMin, float rMax, bool allowVisible)
        {
            for (int attempt = 0; attempt < 6; attempt++)
            {
                float ang = Random.value * Mathf.PI * 2f;
                float r = Mathf.Sqrt(Random.Range(rMin * rMin, rMax * rMax));
                float x = focus.x + Mathf.Cos(ang) * r, z = focus.z + Mathf.Sin(ang) * r;
                int axis = Random.value < 0.5f ? 0 : 1;
                int line = Mathf.RoundToInt((axis == 0 ? x : z) / WorldMap.Grid);
                float s = axis == 0 ? z : x;
                int seg = Mathf.FloorToInt(s / WorldMap.Grid);
                if (!WorldMap.RoadSegment(axis, line, seg)) continue;
                float within = s - seg * WorldMap.Grid;
                if (within < 24f || within > 76f) continue;
                int dir = Random.value < 0.5f ? 1 : -1;
                int lane = Random.Range(0, LaneCount(line));
                Vector3 p = LanePoint(axis, dir, line, lane, s);
                if (Occupied(p, 14f)) continue;
                if (!allowVisible && VisibleClose(p, rMax * 0.75f)) continue;
                var body = PickBody(Arterial(line), false);
                var car = Acquire(body, PickPaint(body));
                car.State = TrafficCar.Mode.Lane;
                car.Axis = axis;
                car.Dir = dir;
                car.Line = line;
                car.Lane = lane;
                car.S = s;
                car.Cruise = (Arterial(line) ? 16f : 12f) * Random.Range(0.85f, 1.12f);
                if (body == PropFactory.CarBody.Bus) car.Cruise *= 0.8f;
                car.Speed = car.PrevSpeed = car.Cruise * Random.Range(0.5f, 1f);
                car.Heading = HeadingOf(axis, dir);
                Place(car, p, car.Heading);
                return true;
            }
            return false;
        }

        private bool TrySpawnDeck(Vector3 focus, float rMin, float rMax, bool allowVisible)
        {
            if (_trafficDecks.Count == 0) return false;
            int di = _trafficDecks[Random.Range(0, _trafficDecks.Count)];
            var deck = WorldMap.Decks[di];
            // Closest polyline distance to the focus.
            float bestS = -1f, bestD = float.MaxValue;
            for (int i = 0; i < deck.Points.Length - 1; i++)
            {
                Vector3 a = deck.Points[i], b = deck.Points[i + 1];
                Vector2 ab = new Vector2(b.x - a.x, b.z - a.z);
                float len2 = ab.sqrMagnitude;
                if (len2 < 1e-4f) continue;
                float t = Mathf.Clamp01(((focus.x - a.x) * ab.x + (focus.z - a.z) * ab.y) / len2);
                float dx = a.x + ab.x * t - focus.x, dz = a.z + ab.y * t - focus.z;
                float d = dx * dx + dz * dz;
                if (d < bestD)
                {
                    bestD = d;
                    bestS = deck.Cumulative[i] + Mathf.Sqrt(len2) * t;
                }
            }
            float dist = Mathf.Sqrt(bestD);
            if (dist > rMax) return false;
            float span = Mathf.Sqrt(Mathf.Max(0f, rMax * rMax - dist * dist));
            for (int attempt = 0; attempt < 4; attempt++)
            {
                float s = bestS + Random.Range(-span, span);
                if (s < 30f || s > deck.Length - 30f) continue;
                int dir = Random.value < 0.5f ? 1 : -1;
                int lanes = Mathf.Max(1, deck.LanesPerSide);
                int lane = Random.Range(0, lanes);
                float lat = DeckLaneOffset(deck, lane);
                Vector3 p = deck.Sample(s, out Vector3 tan);
                Vector3 right = RightOf(tan);
                p += right * (dir * lat);
                if ((p - focus).sqrMagnitude < rMin * rMin) continue;
                if (Occupied(p, 18f)) continue;
                if (!allowVisible && VisibleClose(p, rMax * 0.6f)) continue;
                var body = PickBody(true, true);
                var car = Acquire(body, PickPaint(body));
                car.State = TrafficCar.Mode.Deck;
                car.Deck = deck;
                car.DeckS = s;
                car.DeckDir = dir;
                car.DeckLat = lat;
                float cruise = deck.Kind == DeckKind.Highway ? 27f : (deck.Kind == DeckKind.Causeway ? 18f : 22f);
                car.Cruise = cruise * Random.Range(0.85f, 1.12f) * (lane == 0 && deck.Kind == DeckKind.Highway ? 1.12f : 1f);
                if (body == PropFactory.CarBody.Bus) car.Cruise *= 0.8f;
                car.Speed = car.PrevSpeed = car.Cruise * Random.Range(0.7f, 1f);
                car.Heading = tan * dir;
                Place(car, p, car.Heading);
                return true;
            }
            return false;
        }

        /// <summary>Fills the area around the player before the first frame (loading screen).</summary>
        public void Prefill(Vector3 focus)
        {
            _focus = focus;
            int guard = 0;
            while (CountDriving() < _targetCount && guard++ < _targetCount * 6)
            {
                if (Random.value < 0.3f) TrySpawnDeck(focus, 20f, _radius, true);
                else TrySpawnGrid(focus, 25f, _radius, true);
            }
        }

        private int CountDriving()
        {
            int n = 0;
            for (int i = 0; i < _cars.Count; i++) if (_cars[i].Driving) n++;
            return n;
        }

        private void Place(TrafficCar car, Vector3 p, Vector3 heading)
        {
            car.Heading = heading;
            car.T.SetPositionAndRotation(p, Quaternion.LookRotation(heading.sqrMagnitude > 1e-6f ? heading : Vector3.forward, Vector3.up));
        }

        // ------------------------------------------------------------------ update

        public void Tick(float dt, Vector3 focus, HeroController hero)
        {
            if (dt <= 0f) return;
            dt = Mathf.Min(dt, 0.05f);
            _focus = focus;
            float time = Time.time;
            float night = Atmosphere.Instance != null ? Atmosphere.Instance.Night : 0f;
            float beamRange = _q != null && _q.Mobile ? 90f : 170f;
            if (_beamMat != null) _beamMat.SetFloat("_Intensity", 0.9f * night);
            Vector3 heroPos = hero != null ? hero.transform.position : focus;
            bool heroOnStreet = hero != null && hero.Grounded;

            for (int i = _cars.Count - 1; i >= 0; i--)
            {
                var car = _cars[i];
                if (!car.Alive) continue;
                if (car.Fuse > 0f)
                {
                    car.Fuse -= dt;
                    if (car.Fuse <= 0f) Explode(car);
                }
                switch (car.State)
                {
                    case TrafficCar.Mode.Lane:
                    case TrafficCar.Mode.Turn:
                        StepGrid(car, dt, time, heroPos, heroOnStreet);
                        break;
                    case TrafficCar.Mode.Deck:
                        StepDeck(car, dt, heroPos, heroOnStreet);
                        break;
                    case TrafficCar.Mode.Ballistic:
                        StepBallistic(car, dt);
                        break;
                    case TrafficCar.Mode.Wreck:
                        car.WreckTime += dt;
                        break;
                }
                if (!car.Alive) continue;

                float d2 = (car.T.position - focus).sqrMagnitude;
                float far = _radius * 1.2f;
                bool recycle = false;
                if (car.State != TrafficCar.Mode.Held && d2 > far * far) recycle = true;
                if (car.State == TrafficCar.Mode.Wreck && car.WreckTime > 45f && d2 > 70f * 70f) recycle = true;
                if (car.Sinking && car.T.position.y < -6f) recycle = true;
                if (recycle)
                {
                    Release(car);
                    continue;
                }
                if (car.Beam != null)
                {
                    bool on = night > 0.05f && !car.Burned && car.Driving && d2 < beamRange * beamRange;
                    if (car.Beam.enabled != on) car.Beam.enabled = on;
                }
            }

            // Keep the population up (spawn out of view, a couple per frame).
            int driving = CountDriving();
            int spawns = 0;
            while (driving < _targetCount && spawns < 2)
            {
                bool ok = Random.value < 0.3f ? TrySpawnDeck(focus, _radius * 0.55f, _radius, false) : TrySpawnGrid(focus, _radius * 0.5f, _radius, false);
                spawns++;
                if (ok) driving++;
            }
            int cap = _targetCount + 14;
            if (_cars.Count > cap)
            {
                // Too many wrecks: drop the oldest one the player can't see (behind the camera or far away).
                // Only past a hard cap does the oldest wreck go regardless, so the count stays bounded.
                bool force = _cars.Count > cap + 16;
                TrafficCar oldest = null;
                for (int i = 0; i < _cars.Count; i++)
                {
                    var c = _cars[i];
                    if (c.State != TrafficCar.Mode.Wreck) continue;
                    bool hidden = !VisibleClose(c.T.position, 220f);
                    if ((hidden || force) && (oldest == null || c.WreckTime > oldest.WreckTime)) oldest = c;
                }
                if (oldest != null) Release(oldest);
            }
        }

        private float LeadGap(TrafficCar a, Vector3 pos, Vector3 h, Vector3 heroPos, bool heroOnStreet, out float leadSpeed)
        {
            float gap = float.MaxValue;
            leadSpeed = 0f;
            Vector3 r = RightOf(h);
            for (int i = 0; i < _cars.Count; i++)
            {
                var b = _cars[i];
                if (b == a || !b.Alive || b.State == TrafficCar.Mode.Held) continue;
                Vector3 d = b.T.position - pos;
                if (Mathf.Abs(d.y) > 4f) continue;
                float along = d.x * h.x + d.z * h.z;
                if (along <= 0f || along > 42f) continue;
                float lat = Mathf.Abs(d.x * r.x + d.z * r.z);
                if (lat > 2.1f) continue;
                float g = along - (a.Size.z + b.Size.z) * 0.5f;
                if (g < gap)
                {
                    gap = g;
                    leadSpeed = b.Driving ? Mathf.Max(0f, b.Speed * Vector3.Dot(b.Heading, h)) : 0f;
                }
            }
            if (heroOnStreet)
            {
                Vector3 d = heroPos - pos;
                if (Mathf.Abs(d.y) < 2.5f)
                {
                    float along = d.x * h.x + d.z * h.z;
                    float lat = Mathf.Abs(d.x * r.x + d.z * r.z);
                    if (along > 0f && along < 30f && lat < 2.2f)
                    {
                        float g = along - a.Size.z * 0.5f - 0.8f;
                        if (g < gap)
                        {
                            gap = g;
                            leadSpeed = 0f;
                        }
                    }
                }
            }
            var peds = PedestrianSystem.Instance;
            if (peds != null)
            {
                var crossing = peds.Crossing;
                for (int i = 0; i < crossing.Count; i++)
                {
                    Vector3 d = crossing[i] - pos;
                    if (Mathf.Abs(d.y) > 2.5f) continue;
                    float along = d.x * h.x + d.z * h.z;
                    if (along <= 0f || along > 26f) continue;
                    if (Mathf.Abs(d.x * r.x + d.z * r.z) > 2.6f) continue;
                    float g = along - a.Size.z * 0.5f - 1.2f;
                    if (g < gap)
                    {
                        gap = g;
                        leadSpeed = 0f;
                    }
                }
            }
            return gap;
        }

        private static float FollowLimit(TrafficCar car, float gap, float leadSpeed)
        {
            if (gap == float.MaxValue) return float.MaxValue;
            if (gap < 1.2f) return 0f;
            float safe = 2.6f + car.Speed * 0.95f;
            if (gap >= safe) return float.MaxValue;
            return Mathf.Max(0f, leadSpeed + (gap - safe) * 0.9f);
        }

        private void PlanIntersection(TrafficCar car, int cross)
        {
            car.PlannedCross = cross;
            int axis = car.Axis, dir = car.Dir, line = car.Line;
            bool straight = WorldMap.RoadSegment(axis, line, dir > 0 ? cross : cross - 1);
            int newAxis = 1 - axis;
            int rightDir = axis == 0 ? dir : -dir;
            int leftDir = -rightDir;
            bool right = WorldMap.RoadSegment(newAxis, cross, rightDir > 0 ? line : line - 1);
            bool left = WorldMap.RoadSegment(newAxis, cross, leftDir > 0 ? line : line - 1);
            bool art = Arterial(line);
            if (art && car.Lane == 0) right = right && !straight && !left;
            if (art && car.Lane == 1) left = left && !straight && !right;
            float wS = straight ? 0.62f : 0f, wR = right ? 0.2f : 0f, wL = left ? 0.18f : 0f;
            float sum = wS + wR + wL;
            if (sum <= 0f)
            {
                car.Choice = 3;
                return;
            }
            float pick = Random.value * sum;
            car.Choice = pick < wS ? 0 : (pick < wS + wR ? 1 : 2);
        }

        private void BeginTurn(TrafficCar car, int cross)
        {
            TurnGeometry(car.Axis, car.Dir, car.Line, car.Lane, cross, car.Choice,
                out car.P0, out car.P1, out car.P2, out car.NAxis, out car.NDir, out car.NLine, out car.NLane);
            car.TurnSpeed = car.Choice == 1 ? 6.5f : (car.Choice == 2 ? 8.5f : 4.5f);
            float chord = Vector3.Distance(car.P0, car.P2);
            float poly = Vector3.Distance(car.P0, car.P1) + Vector3.Distance(car.P1, car.P2);
            car.TurnLen = Mathf.Max(1f, (chord + poly) * 0.5f);
            car.TurnT = 0f;
            car.State = TrafficCar.Mode.Turn;
        }

        private void StepGrid(TrafficCar car, float dt, float time, Vector3 heroPos, bool heroOnStreet)
        {
            Vector3 pos = car.T.position;
            float target = car.Cruise;
            if (car.State == TrafficCar.Mode.Lane)
            {
                int cross = NextCross(car.S, car.Dir);
                float cc = cross * WorldMap.Grid;
                float toCenter = (cc - car.S) * car.Dir;
                if (car.PlannedCross != cross && toCenter < 55f) PlanIntersection(car, cross);
                float halfCross = WorldMap.RoadHalfWidth(cross);
                // Signals.
                int ix = car.Axis == 0 ? car.Line : cross, iz = car.Axis == 0 ? cross : car.Line;
                float toStop = toCenter - (halfCross + StopLineGap) - car.Size.z * 0.5f;
                if (car.PlannedCross == cross && car.Choice != 3 && toStop > -0.5f && HasSignal(ix, iz))
                {
                    int sig = WorldMap.SignalState(ix, iz, car.Axis, time);
                    bool stop = sig == 2 || (sig == 1 && toStop > car.Speed * car.Speed / (2f * 5.5f));
                    if (stop) target = Mathf.Min(target, toStop < 0.3f ? 0f : Mathf.Sqrt(2f * 4.5f * (toStop - 0.3f)));
                }
                // Slow down for turns.
                if (car.PlannedCross == cross && car.Choice != 0)
                {
                    float turnSpeed = car.Choice == 1 ? 6.5f : (car.Choice == 2 ? 8.5f : 4.5f);
                    float entry = car.Choice == 3 ? 14f : halfCross + 1f;
                    float distToEntry = toCenter - entry;
                    target = Mathf.Min(target, Mathf.Sqrt(turnSpeed * turnSpeed + 2f * 4f * Mathf.Max(0f, distToEntry)));
                    if (distToEntry <= 0f) BeginTurn(car, cross);
                }
            }
            else
            {
                target = Mathf.Min(target, car.TurnSpeed);
            }

            float gap = LeadGap(car, pos, car.Heading, heroPos, heroOnStreet, out float lead);
            target = Mathf.Min(target, FollowLimit(car, gap, lead));
            car.PrevSpeed = car.Speed;
            car.Speed = Mathf.MoveTowards(car.Speed, target, (target > car.Speed ? Accel : BrakeDecel) * dt);
            if (gap < 0.6f) car.Speed = 0f;

            if (car.State == TrafficCar.Mode.Turn)
            {
                car.TurnT += car.Speed * dt / car.TurnLen;
                if (car.TurnT >= 1f)
                {
                    car.State = TrafficCar.Mode.Lane;
                    car.Axis = car.NAxis;
                    car.Dir = car.NDir;
                    car.Line = car.NLine;
                    car.Lane = car.NLane;
                    car.S = car.Axis == 0 ? car.P2.z : car.P2.x;
                    car.PlannedCross = int.MinValue;
                    car.Heading = HeadingOf(car.Axis, car.Dir);
                    Pose(car, LanePoint(car.Axis, car.Dir, car.Line, car.Lane, car.S), car.Heading, dt);
                    return;
                }
                float t = car.TurnT, u = 1f - t;
                Vector3 p = car.P0 * (u * u) + car.P1 * (2f * u * t) + car.P2 * (t * t);
                Vector3 d = (car.P1 - car.P0) * (2f * u) + (car.P2 - car.P1) * (2f * t);
                d.y = 0f;
                if (d.sqrMagnitude > 1e-6f) car.Heading = d.normalized;
                Pose(car, p, car.Heading, dt);
            }
            else
            {
                car.S += car.Speed * dt * car.Dir;
                int cross = NextCross(car.S, car.Dir);
                if (car.PlannedCross != int.MinValue && car.PlannedCross != cross && car.Choice == 0) car.PlannedCross = int.MinValue;
                car.Heading = HeadingOf(car.Axis, car.Dir);
                Pose(car, LanePoint(car.Axis, car.Dir, car.Line, car.Lane, car.S), car.Heading, dt);
            }
        }

        private void StepDeck(TrafficCar car, float dt, Vector3 heroPos, bool heroOnStreet)
        {
            var deck = car.Deck;
            float gap = LeadGap(car, car.T.position, car.Heading, heroPos, heroOnStreet, out float lead);
            float target = Mathf.Min(car.Cruise, FollowLimit(car, gap, lead));
            car.PrevSpeed = car.Speed;
            car.Speed = Mathf.MoveTowards(car.Speed, target, (target > car.Speed ? Accel : BrakeDecel) * dt);
            if (gap < 0.6f) car.Speed = 0f;
            car.DeckS += car.Speed * dt * car.DeckDir;
            if (car.DeckS < 4f || car.DeckS > deck.Length - 4f)
            {
                Release(car);
                return;
            }
            Vector3 p = deck.Sample(car.DeckS, out Vector3 tan);
            p += RightOf(tan) * (car.DeckDir * car.DeckLat);
            Vector3 h = tan * car.DeckDir;
            float yA = deck.Sample(car.DeckS - 2f * car.DeckDir, out _).y;
            float yB = deck.Sample(car.DeckS + 2f * car.DeckDir, out _).y;
            car.Heading = h;
            Vector3 look = new Vector3(h.x, (yB - yA) / 4f, h.z);
            Pose(car, p, look, dt);
        }

        private void Pose(TrafficCar car, Vector3 p, Vector3 look, float dt)
        {
            float accel = (car.Speed - car.PrevSpeed) / Mathf.Max(dt, 1e-4f);
            car.Pitch = ApexMath.Damp(car.Pitch, Mathf.Clamp(-accel * 0.35f, -2.2f, 2.2f), 6f, dt);
            Vector3 flat = new Vector3(look.x, 0f, look.z);
            float yawRate = 0f;
            if (flat.sqrMagnitude > 1e-6f)
            {
                Vector3 prev = car.T.forward;
                prev.y = 0f;
                if (prev.sqrMagnitude > 1e-6f) yawRate = Vector3.SignedAngle(prev, flat, Vector3.up) * Mathf.Deg2Rad / Mathf.Max(dt, 1e-4f);
            }
            car.Roll = ApexMath.Damp(car.Roll, Mathf.Clamp(yawRate * car.Speed * 0.25f, -3f, 3f), 6f, dt);
            Quaternion q = Quaternion.LookRotation(look.sqrMagnitude > 1e-6f ? look : Vector3.forward, Vector3.up);
            car.T.SetPositionAndRotation(p, q * Quaternion.Euler(car.Pitch, 0f, car.Roll));
        }

        private void StepBallistic(TrafficCar car, float dt)
        {
            Vector3 old = car.T.position;
            car.Vel.y -= GravityCar * dt;
            Vector3 p = old + car.Vel * dt;
            if (car.AngVel.sqrMagnitude > 1e-6f)
                car.T.rotation = Quaternion.AngleAxis(car.AngVel.magnitude * Mathf.Rad2Deg * dt, car.AngVel.normalized) * car.T.rotation;

            if (car.Sinking)
            {
                car.Vel *= 1f - Mathf.Min(1f, 2.5f * dt);
                car.Vel.y = -1.2f;
                car.AngVel *= 1f - Mathf.Min(1f, 1.5f * dt);
                car.T.position = old + car.Vel * dt;
                return;
            }

            float nx = p.x, nz = p.z;
            float radius = Mathf.Max(car.Size.x, car.Size.z) * 0.42f;
            if (WorldCollision.ResolveWalls(ref nx, ref nz, p.y, car.Size.y, radius))
            {
                Vector3 n = new Vector3(nx - p.x, 0f, nz - p.z);
                if (n.sqrMagnitude > 1e-8f)
                {
                    n.Normalize();
                    float into = -Vector3.Dot(car.Vel, n);
                    if (into > 0f)
                    {
                        car.Vel += n * (into * 1.3f);
                        car.Vel *= 0.55f;
                        car.AngVel += Random.insideUnitSphere * 2f;
                        if (into > 10f) Powers.Instance?.Impact(new Vector3(nx, p.y + 1f, nz) - n * radius, n, Mathf.Clamp01(into / 60f));
                        if (car.ExplodeOnImpact && into > 8f) Explode(car);
                    }
                }
                p.x = nx;
                p.z = nz;
            }

            float ground = WorldCollision.SurfaceHeight(p.x, p.z, Mathf.Max(old.y, p.y) + 0.3f, 0.6f);
            bool water = ground <= WorldCollision.WaterSurface + 0.001f && WorldMap.TerrainHeight(p.x, p.z) < WorldCollision.WaterSurface;
            if (p.y <= ground)
            {
                float impact = -car.Vel.y;
                p.y = ground;
                if (water)
                {
                    car.Sinking = true;
                    Powers.Instance?.Splash(p, 4f + Mathf.Min(8f, impact * 0.1f));
                    car.ExplodeOnImpact = false;
                    car.T.position = p;
                    return;
                }
                if (car.ExplodeOnImpact) Explode(car);
                else if (impact > 9f) Powers.Instance?.Impact(p, Vector3.up, Mathf.Clamp01(impact / 40f));
                car.Vel.y = impact > 4f ? impact * 0.28f : 0f;
                car.Vel.x *= 0.72f;
                car.Vel.z *= 0.72f;
                car.AngVel *= 0.55f;
                if (impact < 3.5f && new Vector2(car.Vel.x, car.Vel.z).magnitude < 1.8f)
                {
                    Settle(car, ground);
                    return;
                }
            }
            car.T.position = p;
        }

        private void Settle(TrafficCar car, float ground)
        {
            Vector3 f = car.T.forward;
            f.y = 0f;
            if (f.sqrMagnitude < 1e-4f) f = car.T.up.y >= 0f ? Vector3.forward : Vector3.back;
            bool upright = car.T.up.y >= -0.1f;
            Quaternion q = Quaternion.LookRotation(f.normalized, upright ? Vector3.up : Vector3.down);
            Vector3 p = car.T.position;
            p.y = ground + (upright ? 0f : car.Size.y * 0.92f);
            car.T.SetPositionAndRotation(p, q);
            car.Vel = car.AngVel = Vector3.zero;
            car.State = TrafficCar.Mode.Wreck;
            car.WreckTime = 0f;
            car.Speed = 0f;
        }

        // ------------------------------------------------------------------ interaction API

        private void MakeBallistic(TrafficCar car)
        {
            if (car.State == TrafficCar.Mode.Ballistic) return;
            if (car.Driving)
            {
                car.Vel = car.Heading * car.Speed;
                EjectDriver(car);
            }
            car.State = TrafficCar.Mode.Ballistic;
            car.Speed = 0f;
            if (car.Beam != null) car.Beam.enabled = false;
        }

        private static void EjectDriver(TrafficCar car)
        {
            if (car.Body == PropFactory.CarBody.Bus) return;
            Vector3 side = car.T.right * -(car.Size.x * 0.5f + 0.8f);
            PedestrianSystem.Instance?.SpawnFleeing(car.T.position + side, car.T.position);
        }

        public TrafficCar FindGrabbable(Vector3 pos, float maxDist)
        {
            TrafficCar best = null;
            float bestD = maxDist * maxDist;
            for (int i = 0; i < _cars.Count; i++)
            {
                var c = _cars[i];
                if (!c.Alive || c.Burned || c.State == TrafficCar.Mode.Held || c.Sinking) continue;
                if (c.Body == PropFactory.CarBody.Bus) continue;
                float d = (c.T.position - pos).sqrMagnitude;
                if (d < bestD)
                {
                    bestD = d;
                    best = c;
                }
            }
            return best;
        }

        public void BeginCarry(TrafficCar car)
        {
            if (car.Driving) EjectDriver(car);
            car.State = TrafficCar.Mode.Held;
            car.Speed = 0f;
            car.Fuse = -1f;
            car.Vel = car.AngVel = Vector3.zero;
            if (car.Beam != null) car.Beam.enabled = false;
        }

        public void Launch(TrafficCar car, Vector3 velocity, Vector3 angularVelocity, bool explodeOnImpact)
        {
            if (car == null || !car.Alive) return;
            car.State = TrafficCar.Mode.Ballistic;
            car.Vel = velocity;
            car.AngVel = angularVelocity;
            car.ExplodeOnImpact = explodeOnImpact;
        }

        public TrafficCar FindTarget(Vector3 origin, Vector3 dir, float maxDist, float minDot)
        {
            TrafficCar best = null;
            float bestDot = minDot;
            for (int i = 0; i < _cars.Count; i++)
            {
                var c = _cars[i];
                if (!c.Alive || c.State == TrafficCar.Mode.Held || c.Sinking) continue;
                Vector3 d = c.Center - origin;
                float dist = d.magnitude;
                if (dist > maxDist || dist < 1f) continue;
                float dot = Vector3.Dot(d / dist, dir);
                // Bigger cones for close cars so near targets are easy to hit.
                float bonus = Mathf.Clamp01(1f - dist / 25f) * 0.04f;
                if (dot + bonus > bestDot)
                {
                    bestDot = dot + bonus;
                    best = c;
                }
            }
            if (best != null && WorldCollision.SegmentCast(origin, best.Center, 0.1f, 2f) < 0.9f) return null;
            return best;
        }

        public TrafficCar Nearest(Vector3 p, float radius, List<TrafficCar> exclude)
        {
            TrafficCar best = null;
            float bestD = radius * radius;
            for (int i = 0; i < _cars.Count; i++)
            {
                var c = _cars[i];
                if (!c.Alive || c.State == TrafficCar.Mode.Held || (exclude != null && exclude.Contains(c))) continue;
                float d = (c.Center - p).sqrMagnitude;
                if (d < bestD)
                {
                    bestD = d;
                    best = c;
                }
            }
            return best;
        }

        public void Damage(TrafficCar car, float amount, Vector3 dir)
        {
            if (car == null || !car.Alive) return;
            Powers.Instance?.Sparks(car.Center, -dir, 8);
            if (car.Burned) return;
            car.Health -= amount;
            if (car.Driving)
            {
                car.Speed *= 0.5f;
                car.Cruise = Mathf.Max(car.Cruise, 18f);
            }
            if (car.Health <= 0f)
            {
                MakeBallistic(car);
                car.Vel += dir * 4f + Vector3.up * 5f;
                car.AngVel += Random.insideUnitSphere * 2f;
                Explode(car);
            }
        }

        public void Impulse(Vector3 center, float radius, float strength)
        {
            for (int i = 0; i < _cars.Count; i++)
            {
                var c = _cars[i];
                if (!c.Alive || c.State == TrafficCar.Mode.Held) continue;
                Vector3 away = c.Center - center;
                float d = away.magnitude;
                if (d > radius) continue;
                float k = 1f - d / radius;
                away.y = 0f;
                if (away.sqrMagnitude < 1e-4f) away = Random.insideUnitSphere;
                away.y = 0f;
                away.Normalize();
                MakeBallistic(c);
                if (c.Sinking) continue;
                c.Vel += away * (strength * k * 1.4f) + Vector3.up * (strength * k * 0.9f + 2f);
                c.AngVel += Random.insideUnitSphere * (3f * k) + Vector3.Cross(Vector3.up, away) * (2.5f * k);
                if (!c.Burned)
                {
                    c.Health -= strength * k * 6f;
                    if (c.Health <= 0f && c.Fuse < 0f) c.Fuse = Random.Range(0.12f, 0.55f);
                }
            }
        }

        public void Explode(TrafficCar car)
        {
            if (car == null || !car.Alive || car.Burned) return;
            car.Burned = true;
            car.ExplodeOnImpact = false;
            car.Fuse = -1f;
            Vector3 p = car.Center;
            bool big = car.Body == PropFactory.CarBody.Bus || car.Body == PropFactory.CarBody.Van;
            Powers.Instance?.Explosion(p, big ? 1.4f : 1f, CityGen.CarPaints[car.Paint % CityGen.CarPaints.Length]);
            Powers.Instance?.Burn(p, car.T, 16f, big ? 1.4f : 1.1f);
            car.Filter.sharedMesh = CarMesh(car.Body, 0, true);
            if (car.Beam != null) car.Beam.enabled = false;
            if (car.State == TrafficCar.Mode.Held)
            {
                // Exploding in the hero's hands is handled by the hero dropping it next frame.
                car.State = TrafficCar.Mode.Ballistic;
            }
            else
            {
                if (car.State != TrafficCar.Mode.Ballistic) MakeBallistic(car);
                car.Vel += Vector3.up * Random.Range(5f, 8f);
                car.AngVel += Random.insideUnitSphere * 2.5f;
            }
            Impulse(p, 12f, 9f);
            PedestrianSystem.Instance?.Impulse(p, 11f, 7f);
            PedestrianSystem.Instance?.Scare(p, 60f);
        }

        /// <summary>Keeps the hero from walking through cars; fast impacts shove the car instead.</summary>
        public void CollideHero(HeroController hero, float radius)
        {
            if (hero == null) return;
            Vector3 hp = hero.transform.position;
            for (int i = 0; i < _cars.Count; i++)
            {
                var c = _cars[i];
                if (!c.Alive || c.State == TrafficCar.Mode.Held || c.Sinking) continue;
                Vector3 d = hp - c.T.position;
                if (d.sqrMagnitude > 49f) continue;
                if (hp.y > c.T.position.y + c.Size.y - 0.15f || hp.y + HeroController.BodyHeight < c.T.position.y) continue;
                Vector3 local = c.T.InverseTransformDirection(d);
                float hx = c.Size.x * 0.5f + radius, hz = c.Size.z * 0.5f + radius;
                if (Mathf.Abs(local.x) >= hx || Mathf.Abs(local.z) >= hz) continue;
                float speed = hero.HorizontalSpeed;
                if (speed > 16f || (hero.Flying && hero.Velocity.magnitude > 20f))
                {
                    // Superhuman shoulder charge.
                    Vector3 dir = hero.Velocity;
                    dir.y = 0f;
                    dir = dir.sqrMagnitude > 1e-4f ? dir.normalized : -d.normalized;
                    MakeBallistic(c);
                    c.Vel += dir * Mathf.Min(40f, speed * 0.9f) + Vector3.up * 6f;
                    c.AngVel += Vector3.Cross(Vector3.up, dir) * 3f + Random.insideUnitSphere;
                    c.Health -= speed * 1.5f;
                    if (c.Health <= 0f && c.Fuse < 0f) c.Fuse = 0.4f;
                    Powers.Instance?.Impact(c.Center - dir * 1f, -dir, 0.6f);
                    CameraRig.Instance?.Shake(0.4f);
                    continue;
                }
                // Push out along the shallowest axis of the car's box.
                float px = hx - Mathf.Abs(local.x), pz = hz - Mathf.Abs(local.z);
                if (px < pz) local.x = Mathf.Sign(local.x) * hx;
                else local.z = Mathf.Sign(local.z) * hz;
                Vector3 world = c.T.position + c.T.TransformDirection(local);
                hp.x = world.x;
                hp.z = world.z;
                hero.transform.position = hp;
            }
        }
    }
}
