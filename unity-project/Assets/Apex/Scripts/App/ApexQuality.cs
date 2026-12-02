using UnityEngine;

namespace Apex
{
    /// <summary>Device-dependent quality settings. Phones get a lighter but still 64-bit HDR pipeline.</summary>
    public sealed class ApexQuality
    {
        public bool Mobile;
        public bool LowEnd;
        public int TargetFps;
        public float LodFactor;
        public float ViewDistance;
        public float FarClip;
        public float RenderScaleMax;
        public float RenderScaleMin;
        public int TrafficCars;
        public float TrafficRadius;
        public int Pedestrians;
        public float PedestrianRadius;
        public int ReflectionResolution;
        public int RainParticles;
        public float TileBudgetMs;
        public bool FilmGrain;
        public int CachedTiles;

        public static ApexQuality Current { get; private set; }

        public static ApexQuality Detect(bool? forceMobile = null)
        {
            bool mobile = forceMobile ?? (Application.isMobilePlatform || SystemInfo.deviceType == DeviceType.Handheld || WebBridge.IsTouchDevice());
            int memory = SystemInfo.systemMemorySize;
            bool lowEnd = mobile && (SystemInfo.graphicsMemorySize > 0 && SystemInfo.graphicsMemorySize < 1024 || (memory > 0 && memory < 3500));
            var q = new ApexQuality
            {
                Mobile = mobile,
                LowEnd = lowEnd,
                TargetFps = mobile ? 60 : 60,
                LodFactor = mobile ? (lowEnd ? 1.15f : 1.3f) : 1.75f,
                ViewDistance = mobile ? (lowEnd ? 6000f : 7500f) : 11500f,
                FarClip = mobile ? 9000f : 14000f,
                RenderScaleMax = mobile ? (lowEnd ? 0.75f : 0.85f) : 1f,
                RenderScaleMin = mobile ? 0.55f : 0.7f,
                TrafficCars = mobile ? (lowEnd ? 18 : 26) : 56,
                TrafficRadius = mobile ? 230f : 360f,
                Pedestrians = mobile ? (lowEnd ? 10 : 16) : 36,
                PedestrianRadius = mobile ? 110f : 160f,
                ReflectionResolution = mobile ? 64 : 128,
                RainParticles = mobile ? 900 : 3200,
                TileBudgetMs = mobile ? 4f : 6f,
                FilmGrain = !mobile,
                CachedTiles = mobile ? 150 : 280,
            };
            Current = q;
            return q;
        }
    }
}
