using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

namespace Apex
{
    /// <summary>
    /// Time of day, weather and atmosphere: sun/moon light, procedural sky globals, height fog,
    /// trilight ambient, sky reflection probe, rain, lightning and the post-processing grade
    /// (ACES + teal/orange split toning, bloom tuned for neon nights).
    /// </summary>
    public sealed class Atmosphere : MonoBehaviour
    {
        public static Atmosphere Instance { get; private set; }

        public Light Sun;
        public float Hour = 18.15f;
        public float DayMinutes = 40f;
        public float Night { get; private set; }
        public float Wetness { get; private set; }
        public float Rain { get; private set; }
        public float Cloudiness { get; private set; } = 0.3f;
        public float WindStrength { get; private set; } = 0.25f;
        public Vector2 WindDirection { get; private set; } = new Vector2(0.8f, 0.6f);
        public Vector3 SunDirection { get; private set; }
        public float LightningFlash { get; private set; }

        public System.Action<Vector3> OnSkyLightning;

        private enum Weather { Clear, Cloudy, Storm, Clearing }

        private Weather _weather = Weather.Clear;
        private float _weatherTimer = 600f;
        private float _targetCloud = 0.3f, _targetRain, _targetWind = 0.25f;
        private float _nextStrike = 8f;
        private float _windAngle = 0.6f;

        private ApexQuality _quality;
        private Transform _camera;
        private ReflectionProbe _probe;
        private float _probeTimer;
        private Volume _volume;
        private ColorAdjustments _colorAdjust;
        private WhiteBalance _whiteBalance;
        private Bloom _bloom;
        private Vignette _vignette;
        private ParticleSystem _rain;

        private static readonly int IdSunDir = Shader.PropertyToID("_ApexSunDir");
        private static readonly int IdSunColor = Shader.PropertyToID("_ApexSunColor");
        private static readonly int IdMoonDir = Shader.PropertyToID("_ApexMoonDir");
        private static readonly int IdZenith = Shader.PropertyToID("_ApexSkyZenith");
        private static readonly int IdHorizon = Shader.PropertyToID("_ApexSkyHorizon");
        private static readonly int IdFogColor = Shader.PropertyToID("_ApexFogColor");
        private static readonly int IdFogSun = Shader.PropertyToID("_ApexFogSunColor");
        private static readonly int IdFogParams = Shader.PropertyToID("_ApexFogParams");
        private static readonly int IdWorld = Shader.PropertyToID("_ApexWorldParams");
        private static readonly int IdCloud = Shader.PropertyToID("_ApexCloudParams");
        private static readonly int IdWind = Shader.PropertyToID("_ApexWind");

        private struct SkyKey
        {
            public float Elevation;
            public Color Zenith, Horizon, Fog, FogSun, SunColor, AmbientSky, AmbientEquator, AmbientGround;
            public float SunIntensity;
        }

        // Keyframes by sun elevation (sin of altitude). Colours are linear.
        private static readonly SkyKey[] Keys =
        {
            new SkyKey { Elevation = -0.3f, Zenith = new Color(0.004f, 0.006f, 0.016f), Horizon = new Color(0.035f, 0.035f, 0.055f), Fog = new Color(0.03f, 0.03f, 0.045f), FogSun = new Color(0.05f, 0.04f, 0.05f), SunColor = new Color(0.45f, 0.55f, 0.85f), SunIntensity = 0.16f, AmbientSky = new Color(0.035f, 0.045f, 0.075f), AmbientEquator = new Color(0.045f, 0.04f, 0.045f), AmbientGround = new Color(0.025f, 0.02f, 0.018f) },
            new SkyKey { Elevation = -0.08f, Zenith = new Color(0.02f, 0.03f, 0.09f), Horizon = new Color(0.24f, 0.16f, 0.24f), Fog = new Color(0.14f, 0.11f, 0.15f), FogSun = new Color(0.36f, 0.18f, 0.16f), SunColor = new Color(0.55f, 0.5f, 0.7f), SunIntensity = 0.1f, AmbientSky = new Color(0.07f, 0.08f, 0.14f), AmbientEquator = new Color(0.1f, 0.08f, 0.1f), AmbientGround = new Color(0.04f, 0.03f, 0.03f) },
            new SkyKey { Elevation = 0.02f, Zenith = new Color(0.06f, 0.08f, 0.2f), Horizon = new Color(0.95f, 0.4f, 0.2f), Fog = new Color(0.52f, 0.33f, 0.28f), FogSun = new Color(1f, 0.42f, 0.18f), SunColor = new Color(1f, 0.42f, 0.18f), SunIntensity = 1.3f, AmbientSky = new Color(0.22f, 0.2f, 0.3f), AmbientEquator = new Color(0.42f, 0.28f, 0.22f), AmbientGround = new Color(0.12f, 0.08f, 0.06f) },
            new SkyKey { Elevation = 0.2f, Zenith = new Color(0.1f, 0.19f, 0.42f), Horizon = new Color(0.95f, 0.62f, 0.38f), Fog = new Color(0.74f, 0.58f, 0.46f), FogSun = new Color(1f, 0.64f, 0.32f), SunColor = new Color(1f, 0.7f, 0.42f), SunIntensity = 2.2f, AmbientSky = new Color(0.32f, 0.36f, 0.46f), AmbientEquator = new Color(0.5f, 0.4f, 0.32f), AmbientGround = new Color(0.18f, 0.14f, 0.11f) },
            new SkyKey { Elevation = 0.5f, Zenith = new Color(0.08f, 0.23f, 0.58f), Horizon = new Color(0.56f, 0.68f, 0.82f), Fog = new Color(0.64f, 0.7f, 0.78f), FogSun = new Color(0.96f, 0.9f, 0.78f), SunColor = new Color(1f, 0.94f, 0.85f), SunIntensity = 2.7f, AmbientSky = new Color(0.38f, 0.48f, 0.62f), AmbientEquator = new Color(0.46f, 0.46f, 0.44f), AmbientGround = new Color(0.22f, 0.2f, 0.17f) },
        };

        public void Init(ApexQuality quality, Transform cameraTransform)
        {
            Instance = this;
            _quality = quality;
            _camera = cameraTransform;

            var sunGo = new GameObject("Sun");
            sunGo.transform.SetParent(transform, false);
            Sun = sunGo.AddComponent<Light>();
            Sun.type = LightType.Directional;
            Sun.shadows = quality.Mobile ? LightShadows.Hard : LightShadows.Soft;
            Sun.shadowStrength = 0.88f;
            Sun.renderMode = LightRenderMode.ForcePixel;
            RenderSettings.sun = Sun;

            RenderSettings.skybox = ApexMaterials.Sky;
            RenderSettings.fog = false;
            RenderSettings.ambientMode = AmbientMode.Trilight;
            RenderSettings.defaultReflectionMode = DefaultReflectionMode.Skybox;
            QualitySettings.realtimeReflectionProbes = true;

            var probeGo = new GameObject("SkyReflections");
            probeGo.transform.SetParent(transform, false);
            _probe = probeGo.AddComponent<ReflectionProbe>();
            _probe.mode = ReflectionProbeMode.Realtime;
            _probe.refreshMode = ReflectionProbeRefreshMode.ViaScripting;
            _probe.timeSlicingMode = ReflectionProbeTimeSlicingMode.AllFacesAtOnce;
            _probe.resolution = quality.ReflectionResolution;
            _probe.size = new Vector3(60000f, 12000f, 60000f);
            _probe.cullingMask = 0;
            _probe.hdr = true;
            _probe.clearFlags = ReflectionProbeClearFlags.Skybox;
            _probe.importance = 0;
            _probe.boxProjection = false;

            BuildVolume(quality);
            BuildRain(quality);
            Apply(0f);
            _probe.RenderProbe();
        }

        private void BuildVolume(ApexQuality quality)
        {
            var go = new GameObject("PostProcessing");
            go.transform.SetParent(transform, false);
            _volume = go.AddComponent<Volume>();
            _volume.isGlobal = true;
            _volume.priority = 10f;
            var profile = ScriptableObject.CreateInstance<VolumeProfile>();
            _volume.sharedProfile = profile;

            var tone = profile.Add<Tonemapping>(true);
            tone.mode.Override(TonemappingMode.ACES);

            _bloom = profile.Add<Bloom>(true);
            _bloom.threshold.Override(0.95f);
            _bloom.intensity.Override(0.45f);
            _bloom.scatter.Override(0.72f);
            _bloom.highQualityFiltering.Override(!quality.Mobile);
            _bloom.downscale.Override(quality.Mobile ? BloomDownscaleMode.Quarter : BloomDownscaleMode.Half);
            _bloom.maxIterations.Override(quality.Mobile ? 5 : 7);

            _colorAdjust = profile.Add<ColorAdjustments>(true);
            _colorAdjust.contrast.Override(14f);
            _colorAdjust.saturation.Override(10f);
            _colorAdjust.postExposure.Override(0f);

            _whiteBalance = profile.Add<WhiteBalance>(true);
            _whiteBalance.temperature.Override(4f);

            var split = profile.Add<SplitToning>(true);
            split.shadows.Override(new Color(0.36f, 0.5f, 0.56f));
            split.highlights.Override(new Color(1f, 0.82f, 0.62f));
            split.balance.Override(-12f);

            _vignette = profile.Add<Vignette>(true);
            _vignette.intensity.Override(0.24f);
            _vignette.smoothness.Override(0.42f);

            if (quality.FilmGrain)
            {
                var grain = profile.Add<FilmGrain>(true);
                grain.type.Override(FilmGrainLookup.Thin1);
                grain.intensity.Override(0.14f);
                grain.response.Override(0.8f);
                var ca = profile.Add<ChromaticAberration>(true);
                ca.intensity.Override(0.05f);
            }
        }

        private void BuildRain(ApexQuality quality)
        {
            var go = new GameObject("Rain");
            go.transform.SetParent(_camera, false);
            go.transform.localPosition = new Vector3(0f, 14f, 8f);
            _rain = go.AddComponent<ParticleSystem>();
            _rain.Stop(true, ParticleSystemStopBehavior.StopEmittingAndClear);
            var main = _rain.main;
            main.loop = true;
            main.duration = 5f;
            main.startLifetime = 1.4f;
            main.startSpeed = 0f;
            main.startSize = quality.Mobile ? 0.045f : 0.035f;
            main.startColor = new Color(0.8f, 0.85f, 0.95f, 0.35f);
            main.simulationSpace = ParticleSystemSimulationSpace.World;
            main.maxParticles = quality.RainParticles;
            main.gravityModifier = 0f;
            var emission = _rain.emission;
            emission.rateOverTime = 0f;
            var shape = _rain.shape;
            shape.shapeType = ParticleSystemShapeType.Box;
            shape.scale = new Vector3(44f, 1f, 44f);
            var vel = _rain.velocityOverLifetime;
            vel.enabled = true;
            vel.space = ParticleSystemSimulationSpace.World;
            vel.x = new ParticleSystem.MinMaxCurve(0f);
            vel.y = new ParticleSystem.MinMaxCurve(-17f);
            vel.z = new ParticleSystem.MinMaxCurve(0f);
            var renderer = go.GetComponent<ParticleSystemRenderer>();
            renderer.renderMode = ParticleSystemRenderMode.Stretch;
            renderer.velocityScale = 0.055f;
            renderer.lengthScale = 1f;
            renderer.sharedMaterial = ApexMaterials.FxRain;
            renderer.shadowCastingMode = ShadowCastingMode.Off;
            renderer.receiveShadows = false;
            _rain.Play();
        }

        public void CycleWeather()
        {
            _weatherTimer = 0f;
        }

        private void UpdateWeather(float dt)
        {
            _weatherTimer -= dt;
            if (_weatherTimer <= 0f)
            {
                switch (_weather)
                {
                    case Weather.Clear:
                        _weather = Weather.Cloudy;
                        _weatherTimer = Random.Range(150f, 240f);
                        _targetCloud = 0.62f; _targetRain = 0f; _targetWind = 0.45f;
                        break;
                    case Weather.Cloudy:
                        _weather = Weather.Storm;
                        _weatherTimer = Random.Range(130f, 210f);
                        _targetCloud = 0.92f; _targetRain = 1f; _targetWind = 0.85f;
                        break;
                    case Weather.Storm:
                        _weather = Weather.Clearing;
                        _weatherTimer = Random.Range(90f, 150f);
                        _targetCloud = 0.5f; _targetRain = 0f; _targetWind = 0.4f;
                        break;
                    default:
                        _weather = Weather.Clear;
                        _weatherTimer = Random.Range(480f, 720f);
                        _targetCloud = Random.Range(0.15f, 0.4f); _targetRain = 0f; _targetWind = 0.22f;
                        break;
                }
            }
            Cloudiness = Mathf.MoveTowards(Cloudiness, _targetCloud, dt * 0.02f);
            Rain = Mathf.MoveTowards(Rain, _targetRain, dt * (_targetRain > Rain ? 0.05f : 0.08f));
            WindStrength = Mathf.MoveTowards(WindStrength, _targetWind, dt * 0.03f);
            Wetness = Rain > 0.05f ? Mathf.MoveTowards(Wetness, 1f, dt * 0.03f * Rain) : Mathf.MoveTowards(Wetness, 0f, dt * 0.0045f);
            _windAngle += dt * 0.004f;
            WindDirection = new Vector2(Mathf.Cos(_windAngle), Mathf.Sin(_windAngle));

            LightningFlash = Mathf.MoveTowards(LightningFlash, 0f, dt * 4.5f);
            if (_weather == Weather.Storm && Rain > 0.5f)
            {
                _nextStrike -= dt;
                if (_nextStrike <= 0f)
                {
                    _nextStrike = Random.Range(5f, 14f);
                    LightningFlash = 1f;
                    if (_camera != null && OnSkyLightning != null)
                    {
                        float ang = Random.Range(0f, Mathf.PI * 2f);
                        float dist = Random.Range(900f, 2600f);
                        OnSkyLightning(_camera.position + new Vector3(Mathf.Sin(ang) * dist, 0f, Mathf.Cos(ang) * dist));
                    }
                }
            }
        }

        private static SkyKey Sample(float e)
        {
            if (e <= Keys[0].Elevation) return Keys[0];
            for (int i = 1; i < Keys.Length; i++)
            {
                if (e <= Keys[i].Elevation)
                {
                    var a = Keys[i - 1];
                    var b = Keys[i];
                    float t = Mathf.SmoothStep(0f, 1f, (e - a.Elevation) / (b.Elevation - a.Elevation));
                    return new SkyKey
                    {
                        Elevation = e,
                        Zenith = Color.Lerp(a.Zenith, b.Zenith, t),
                        Horizon = Color.Lerp(a.Horizon, b.Horizon, t),
                        Fog = Color.Lerp(a.Fog, b.Fog, t),
                        FogSun = Color.Lerp(a.FogSun, b.FogSun, t),
                        SunColor = Color.Lerp(a.SunColor, b.SunColor, t),
                        SunIntensity = Mathf.Lerp(a.SunIntensity, b.SunIntensity, t),
                        AmbientSky = Color.Lerp(a.AmbientSky, b.AmbientSky, t),
                        AmbientEquator = Color.Lerp(a.AmbientEquator, b.AmbientEquator, t),
                        AmbientGround = Color.Lerp(a.AmbientGround, b.AmbientGround, t),
                    };
                }
            }
            return Keys[Keys.Length - 1];
        }

        private void Update()
        {
            float dt = Time.deltaTime;
            float warp = ApexInput.TimeWarp ? 40f : 1f;
            if (ApexInput.WeatherPressed) CycleWeather();
            Hour += dt * warp * 24f / (DayMinutes * 60f);
            if (Hour >= 24f) Hour -= 24f;
            UpdateWeather(dt);
            Apply(dt);

            _probeTimer -= dt * warp;
            if (_probeTimer <= 0f)
            {
                _probeTimer = _quality.Mobile ? 6f : 3f;
                if (_camera != null) _probe.transform.position = _camera.position;
                _probe.RenderProbe();
            }

            if (_rain != null)
            {
                var emission = _rain.emission;
                emission.rateOverTime = Rain * _quality.RainParticles * 0.9f;
                var vel = _rain.velocityOverLifetime;
                vel.x = new ParticleSystem.MinMaxCurve(WindDirection.x * WindStrength * 6f);
                vel.z = new ParticleSystem.MinMaxCurve(WindDirection.y * WindStrength * 6f);
            }
        }

        private void Apply(float dt)
        {
            // Florida summer day: sunrise ~6:30, sunset ~19:30; sun arcs east -> south -> west.
            float theta = (Hour - 6.5f) / 13f * Mathf.PI;
            Vector3 sun = new Vector3(Mathf.Cos(theta), Mathf.Sin(theta) * 0.94f, -0.33f * Mathf.Max(0.2f, Mathf.Sin(theta)));
            if (Hour < 6.5f || Hour > 19.5f)
            {
                // Below the horizon: keep sinking smoothly.
                float below = Hour > 19.5f ? Hour - 19.5f : Hour + 4.5f;
                float depth = Mathf.Sin(Mathf.Clamp01(below / 11f) * Mathf.PI);
                sun = new Vector3(Hour > 12f ? -1f : 1f, -0.45f * depth - 0.02f, -0.2f);
            }
            sun.Normalize();
            SunDirection = sun;
            Vector3 moon = new Vector3(-sun.x * 0.6f, Mathf.Max(0.25f, -sun.y) + 0.1f, 0.45f).normalized;

            var k = Sample(sun.y);
            Night = Mathf.Clamp01(Mathf.InverseLerp(0.06f, -0.14f, sun.y));
            float overcast = Mathf.Clamp01((Cloudiness - 0.35f) / 0.6f);
            Color grey = new Color(0.42f, 0.44f, 0.47f) * Mathf.Lerp(1f, 0.06f, Night);
            k.Zenith = Color.Lerp(k.Zenith, grey * 0.8f, overcast * 0.7f);
            k.Horizon = Color.Lerp(k.Horizon, grey, overcast * 0.65f);
            k.Fog = Color.Lerp(k.Fog, grey * 0.9f, overcast * 0.6f);
            k.FogSun = Color.Lerp(k.FogSun, grey, overcast * 0.6f);

            bool day = sun.y > -0.02f;
            Vector3 lightDir = day ? sun : moon;
            float intensity = day ? k.SunIntensity * Mathf.Lerp(1f, 0.32f, overcast) : 0.18f * Mathf.Lerp(1f, 0.4f, overcast);
            intensity += LightningFlash * 2.5f;
            Sun.transform.rotation = Quaternion.LookRotation(-lightDir, Vector3.up);
            Sun.color = day ? k.SunColor : new Color(0.55f, 0.65f, 0.95f);
            if (LightningFlash > 0.01f) Sun.color = Color.Lerp(Sun.color, new Color(0.8f, 0.85f, 1f), LightningFlash);
            Sun.intensity = intensity;
            Sun.shadowStrength = Mathf.Lerp(0.88f, 0.45f, overcast);

            float flash = LightningFlash;
            RenderSettings.ambientSkyColor = (k.AmbientSky + Color.white * flash * 0.3f) * Mathf.Lerp(1f, 0.85f, overcast);
            RenderSettings.ambientEquatorColor = k.AmbientEquator;
            RenderSettings.ambientGroundColor = k.AmbientGround;

            float density = Mathf.Lerp(0.00011f, 0.00045f, Rain) * Mathf.Lerp(1f, 1.5f, overcast) * (sun.y < 0.25f && sun.y > -0.1f ? 1.35f : 1f);
            Shader.SetGlobalVector(IdSunDir, new Vector4(sun.x, sun.y, sun.z, Mathf.Clamp01(sun.y * 8f + 0.3f) * (1f - overcast * 0.7f)));
            Shader.SetGlobalVector(IdSunColor, (Color)(k.SunColor * k.SunIntensity * (1f - overcast * 0.6f)));
            Shader.SetGlobalVector(IdMoonDir, new Vector4(moon.x, moon.y, moon.z, Night * (1f - overcast)));
            Shader.SetGlobalColor(IdZenith, k.Zenith);
            Shader.SetGlobalColor(IdHorizon, k.Horizon);
            Shader.SetGlobalColor(IdFogColor, k.Fog);
            Shader.SetGlobalColor(IdFogSun, k.FogSun);
            Shader.SetGlobalVector(IdFogParams, new Vector4(density, 0.0016f, 60f, 0.97f));
            Shader.SetGlobalVector(IdWorld, new Vector4(Night, Wetness, Time.time, Rain));
            Shader.SetGlobalVector(IdCloud, new Vector4(Cloudiness, WindDirection.x * 0.004f, WindDirection.y * 0.004f, flash));
            float gust = (Mathf.Sin(Time.time * 0.7f) * 0.5f + Mathf.Sin(Time.time * 1.9f + 1.3f) * 0.3f) * WindStrength;
            Shader.SetGlobalVector(IdWind, new Vector4(WindDirection.x, WindDirection.y, WindStrength, gust));

            if (_colorAdjust != null)
            {
                _colorAdjust.postExposure.value = Mathf.Lerp(0f, 0.85f, Night) + overcast * 0.2f;
                _colorAdjust.saturation.value = Mathf.Lerp(10f, 4f, overcast);
                _whiteBalance.temperature.value = Mathf.Lerp(Mathf.Lerp(4f, 12f, Mathf.Clamp01(1f - Mathf.Abs(sun.y - 0.12f) * 5f)), -8f, Night);
                _bloom.intensity.value = Mathf.Lerp(0.42f, 0.95f, Night);
            }
        }

        private void OnDestroy()
        {
            if (Instance == this) Instance = null;
        }
    }
}
