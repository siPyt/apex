using System.Collections;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

namespace Apex
{
    /// <summary>
    /// Boots the whole game from an empty scene: quality tier, materials, sky/post, ocean, streamed
    /// Leonida, APEX, camera, traffic and crowds. Drives the per-frame update order and reports
    /// telemetry to the Ionic/React host.
    /// </summary>
    [DefaultExecutionOrder(-100)]
    public sealed class ApexGame : MonoBehaviour
    {
        public static ApexGame Instance { get; private set; }

        private ApexQuality _q;
        private Camera _cam;
        private CameraRig _rig;
        private HeroController _hero;
        private WorldStreamer _world;
        private TrafficSystem _traffic;
        private PedestrianSystem _peds;
        private PerformanceGovernor _gov;
        private bool _ready;
        private float _progress;
        private string _status = "Generating Leonida";
        private float _telemetryTimer;
        private readonly Telemetry _telemetry = new Telemetry();
        private GUIStyle _titleStyle, _textStyle;
        private Texture2D _black;

        [System.Serializable]
        private sealed class Telemetry
        {
            public bool isLoadingAssets = true;
            public bool isFlying;
            public bool isBoosting;
            public float altitude;
            public float speedKmh;
            public string heldVehicleName;
            public bool nearbyVehiclePrompt;
            public int activeZombieCount;
            public int endangeredCivilians;
            public string districtName = "OCEAN DRIVE // VICE BEACH";
            public float fps = 60f;
            public bool shazamReady;
            public bool pointerLocked;
            public float playerX;
            public float playerZ;
            public float playerHeading;
            public float timeOfDay;
            public string weather = "CLEAR";
            public float renderScale = 1f;
            public string quality = "desktop";
            public int traffic;
            public int pedestrians;
        }

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.AfterSceneLoad)]
        private static void Boot()
        {
            if (Instance != null || FindAnyObjectByType<ApexGame>() != null) return;
            var go = new GameObject("APEX");
            DontDestroyOnLoad(go);
            go.AddComponent<ApexGame>();
        }

        private void Awake()
        {
            Instance = this;
        }

        private void Start()
        {
            StartCoroutine(BootRoutine());
        }

        private static void SetQualityLevel(string name)
        {
            var names = QualitySettings.names;
            for (int i = 0; i < names.Length; i++)
            {
                if (names[i] == name)
                {
                    QualitySettings.SetQualityLevel(i, true);
                    return;
                }
            }
        }

        private IEnumerator BootRoutine()
        {
            _q = ApexQuality.Detect();
            SetQualityLevel(_q.Mobile ? "Mobile" : "PC");
            Screen.sleepTimeout = SleepTimeout.NeverSleep;
            _status = "Mixing materials";
            _progress = 0.05f;
            yield return null;

            // By now the host page has reported the display refresh rate through the input bridge.
            // Phones: vsync-paced 60 fps cap (45 on 90 Hz screens); desktop: every vsync.
            _q.TargetFps = Mathf.RoundToInt(FramePacing.Apply(_q.Mobile ? 60 : 0, ApexInput.DisplayRefreshHz));
            ApexMaterials.Init(_q);
            _progress = 0.12f;
            yield return null;

            // Camera.
            var camGo = new GameObject("Main Camera") { tag = "MainCamera" };
            camGo.transform.SetParent(transform, false);
            _cam = camGo.AddComponent<Camera>();
            _cam.clearFlags = CameraClearFlags.Skybox;
            _cam.allowHDR = true;
            _cam.allowMSAA = !_q.Mobile;
            _cam.fieldOfView = 60f;
            _cam.nearClipPlane = 0.1f;
            _cam.farClipPlane = _q.FarClip;
            var data = _cam.GetUniversalAdditionalCameraData();
            data.renderPostProcessing = true;
            data.renderShadows = true;
            data.dithering = true;
            data.stopNaN = false;
            data.requiresDepthTexture = false;
            data.requiresColorTexture = false;
            data.antialiasing = _q.Mobile ? AntialiasingMode.FastApproximateAntialiasing : AntialiasingMode.SubpixelMorphologicalAntiAliasing;
            data.antialiasingQuality = _q.Mobile ? AntialiasingQuality.Low : AntialiasingQuality.High;
            camGo.AddComponent<AudioListener>();

            // Sky, sun, weather and the grade.
            _status = "Lighting the sky";
            var atm = new GameObject("Atmosphere").AddComponent<Atmosphere>();
            atm.transform.SetParent(transform, false);
            atm.Init(_q, camGo.transform);
            var water = new GameObject("Ocean").AddComponent<WaterSystem>();
            water.transform.SetParent(transform, false);
            water.Init(ApexMaterials.Water, camGo.transform, _q.Mobile);
            var fx = new GameObject("FX").AddComponent<Powers>();
            fx.transform.SetParent(transform, false);
            fx.Init(_q.Mobile);
            _progress = 0.2f;
            yield return null;

            // The streamed map.
            _world = new GameObject("World").AddComponent<WorldStreamer>();
            _world.transform.SetParent(transform, false);
            _world.GroundMaterial = ApexMaterials.Ground;
            _world.BuildingMaterial = ApexMaterials.Building;
            _world.PropMaterial = ApexMaterials.Props;
            _world.FoliageMaterial = ApexMaterials.Foliage;
            _world.DeckMaterial = ApexMaterials.Road;
            _world.LodFactor = _q.LodFactor;
            _world.ViewDistance = _q.ViewDistance;
            _world.FrameBudgetMs = _q.TileBudgetMs;
            _world.MaxCachedTiles = _q.CachedTiles;
            _world.CastShadowsBeyondNear = !_q.Mobile;
            _world.enabled = false;

            // APEX.
            _status = "Suiting up APEX";
            var heroGo = new GameObject("APEX Hero");
            heroGo.transform.SetParent(transform, false);
            heroGo.transform.position = WorldMap.SpawnPoint;
            var visual = new GameObject("Visual").transform;
            visual.SetParent(heroGo.transform, false);
            var avatar = visual.gameObject.AddComponent<HeroAvatar>();
            avatar.Build(_q.Mobile);
            _hero = heroGo.AddComponent<HeroController>();
            _hero.Init(avatar, visual, WorldMap.SpawnPoint, 0f);
            _rig = camGo.AddComponent<CameraRig>();
            _rig.Init(_cam, 0f, _q.Mobile, _q.FarClip);
            _rig.Tick(0.016f, _hero);
            _progress = 0.3f;
            yield return null;

            // Stream the neighbourhood before showing anything.
            _status = "Building Vice City";
            _world.SetFocus(WorldMap.SpawnPoint);
            float start = Time.realtimeSinceStartup;
            int frames = 0;
            while (Time.realtimeSinceStartup - start < 30f)
            {
                _world.Pump(_q.Mobile ? 40f : 60f);
                frames++;
                _progress = Mathf.Min(0.85f, 0.3f + frames * 0.012f);
                if (_world.NearReady && frames > 3) break;
                yield return null;
            }
            _world.enabled = true;

            _status = "Waking up the streets";
            _traffic = new GameObject("Traffic").AddComponent<TrafficSystem>();
            _traffic.transform.SetParent(transform, false);
            _traffic.Init(_q, camGo.transform);
            _traffic.Prefill(WorldMap.SpawnPoint);
            _peds = new GameObject("Pedestrians").AddComponent<PedestrianSystem>();
            _peds.transform.SetParent(transform, false);
            _peds.Init(_q, camGo.transform);
            _peds.Prefill(WorldMap.SpawnPoint);
            _progress = 0.95f;
            yield return null;

            _gov = new PerformanceGovernor(_q, _world);
            if (Application.isMobilePlatform) gameObject.AddComponent<NativeTouchHud>();
            _ready = true;
            _progress = 1f;
            _telemetry.isLoadingAssets = false;
            SendTelemetry();
            WebBridge.NotifyReady();
        }

        private void Update()
        {
            ApexInput.Update();
            if (!_ready) return;
            float dt = Time.deltaTime;
            _hero.Tick(dt, _rig);
            Vector3 focus = _hero.transform.position;
            // Stream ahead of fast flight so the city is there when APEX arrives.
            Vector3 lead = _hero.Velocity * 0.8f;
            lead.y = 0f;
            _world.SetFocus(focus + Vector3.ClampMagnitude(lead, 160f));
            _traffic.Tick(dt, focus, _hero);
            _peds.Tick(dt, focus, _hero);
            _gov.Tick(Time.unscaledDeltaTime);

            _telemetryTimer -= Time.unscaledDeltaTime;
            if (_telemetryTimer <= 0f)
            {
                _telemetryTimer = 0.25f;
                SendTelemetry();
            }
        }

        private void LateUpdate()
        {
            if (!_ready) return;
            _rig.Tick(Time.deltaTime, _hero);
        }

        private void SendTelemetry()
        {
            var t = _telemetry;
            if (_hero != null)
            {
                Vector3 p = _hero.transform.position;
                t.isFlying = _hero.Flying;
                t.isBoosting = _hero.Boosting;
                t.altitude = Mathf.Round(Mathf.Max(0f, p.y - WorldMap.LandY) * 10f) / 10f;
                t.speedKmh = Mathf.Round(_hero.Velocity.magnitude * 3.6f);
                t.heldVehicleName = _hero.HoldingCar ? "CAR" : null;
                t.nearbyVehiclePrompt = !_hero.HoldingCar && _traffic != null && _traffic.FindGrabbable(p, 18f) != null;
                t.districtName = Districts.Name(p, Mathf.Max(0f, p.y - WorldMap.LandY));
                t.playerX = Mathf.Round(p.x);
                t.playerZ = Mathf.Round(p.z);
                t.playerHeading = _hero.Yaw;
            }
            t.fps = _gov != null ? Mathf.Round(_gov.Fps) : 60f;
            t.pointerLocked = Cursor.lockState == CursorLockMode.Locked;
            var atm = Atmosphere.Instance;
            if (atm != null)
            {
                t.timeOfDay = Mathf.Round(atm.Hour * 100f) / 100f;
                t.weather = atm.Rain > 0.3f ? "STORM" : (atm.Cloudiness > 0.55f ? "OVERCAST" : "CLEAR");
            }
            t.renderScale = _gov != null ? _gov.RenderScale : 1f;
            t.quality = _q != null && _q.Mobile ? "mobile" : "desktop";
            t.traffic = _traffic != null ? _traffic.ActiveCount : 0;
            t.pedestrians = _peds != null ? _peds.ActiveCount : 0;
            WebBridge.SendTelemetry(JsonUtility.ToJson(t));
        }

        private void OnGUI()
        {
            if (_ready) return;
            if (_black == null)
            {
                _black = new Texture2D(1, 1);
                _black.SetPixel(0, 0, new Color(0.01f, 0.012f, 0.02f, 1f));
                _black.Apply();
                _titleStyle = new GUIStyle(GUI.skin.label) { fontSize = Mathf.RoundToInt(Mathf.Min(Screen.width, Screen.height) * 0.08f), fontStyle = FontStyle.Bold, alignment = TextAnchor.MiddleCenter };
                _titleStyle.normal.textColor = new Color(0.55f, 0.88f, 1f);
                _textStyle = new GUIStyle(GUI.skin.label) { fontSize = Mathf.RoundToInt(Mathf.Min(Screen.width, Screen.height) * 0.028f), alignment = TextAnchor.MiddleCenter };
                _textStyle.normal.textColor = new Color(0.8f, 0.85f, 0.9f);
            }
            GUI.DrawTexture(new Rect(0, 0, Screen.width, Screen.height), _black);
            float h = Screen.height;
            GUI.Label(new Rect(0, h * 0.36f, Screen.width, h * 0.12f), "APEX", _titleStyle);
            GUI.Label(new Rect(0, h * 0.5f, Screen.width, h * 0.06f), _status.ToUpperInvariant() + "  " + Mathf.RoundToInt(_progress * 100f) + "%", _textStyle);
            float barW = Screen.width * 0.4f;
            GUI.DrawTexture(new Rect((Screen.width - barW) * 0.5f, h * 0.58f, barW, 2f), Texture2D.grayTexture);
            var fill = new Color(0.35f, 0.82f, 1f);
            var prev = GUI.color;
            GUI.color = fill;
            GUI.DrawTexture(new Rect((Screen.width - barW) * 0.5f, h * 0.58f, barW * _progress, 2f), Texture2D.whiteTexture);
            GUI.color = prev;
        }

        private void OnDestroy()
        {
            _gov?.Restore();
            if (Instance == this) Instance = null;
        }
    }

    /// <summary>Human-readable district names for the HUD.</summary>
    public static class Districts
    {
        public static string Name(Vector3 p, float altitude)
        {
            if (altitude > 950f) return "UPPER STRATOSPHERE // LEONIDA";
            if (altitude > 340f) return "CLOUD DECK // VICE CITY SKYLINE";
            float x = p.x, z = p.z;
            switch (WorldMap.GetZone(x, z))
            {
                case Zone.Water:
                    if (z < WorldMap.MainlandSouthCoast(x) - 200f) return "STRAITS OF LEONIDA";
                    if (x > WorldMap.MainlandEastCoast(z) && x < WorldMap.BarrierWest(z) && z > WorldMap.BarrierSouth && z < WorldMap.BarrierNorth) return "BISCAYNE BAY";
                    return "ATLANTIC OCEAN";
                case Zone.Beach:
                    if (WorldMap.IsBarrierIsland(x, z)) return "VICE BEACH // ATLANTIC SANDS";
                    return z < -3600f ? "LEONIDA KEYS // SANDBARS" : "LEONIDA COASTLINE";
                case Zone.ArtDeco: return "OCEAN DRIVE // VICE BEACH";
                case Zone.Resort: return z > 0f ? "NORTH BEACH RESORTS" : "SOUTH POINTE RESORTS";
                case Zone.Downtown: return "DOWNTOWN VICE CITY";
                case Zone.Midtown: return x < 0f ? "LITTLE HAVANA // CALLE OCHO" : "MIDTOWN VICE CITY";
                case Zone.Suburb: return x < -1100f ? "WEST VICE SUBURBS" : (z > 1500f ? "NORTH VICE NEIGHBORHOODS" : "SOUTHSIDE NEIGHBORHOODS");
                case Zone.Estate: return z > -500f ? "STAR ISLAND ESTATES" : "FISHER ISLAND ESTATES";
                case Zone.Industrial: return "STOCKYARD INDUSTRIAL DISTRICT";
                case Zone.Port: return "PORT OF VICE CITY";
                case Zone.Park: return x > 1800f ? "BAYFRONT PARK" : "CITY PARKLANDS";
                case Zone.Airport: return "VICE CITY INTERNATIONAL AIRPORT";
                case Zone.Keys: return "LEONIDA KEYS // OVERSEAS HWY";
                case Zone.Wetland: return "GRASSRIVERS WETLANDS";
                default: return z > 3000f ? "MOUNT KALAGA NATIONAL PARK" : "LEONIDA BACKCOUNTRY";
            }
        }
    }
}
