using UnityEngine;

namespace Apex
{
    /// <summary>
    /// Frame pacing. Vsync intervals give evenly spaced frames; a software frame-rate target (which
    /// micro-stutters) is only used where vsync isn't honoured (native Android/iOS) or the display
    /// refresh rate is unknown. Phones are capped so 90/120 Hz screens don't run hot.
    /// </summary>
    public static class FramePacing
    {
        /// <summary>
        /// Vsync interval for a frame-rate cap (0 = uncapped) on a display refreshing at
        /// <paramref name="refreshHz"/> (0 = unknown). Returns 0 when a software cap must be used instead.
        /// The interval is the smallest one that keeps the frame rate at or below the cap.
        /// </summary>
        public static int VSyncInterval(int capFps, float refreshHz, out float expectedFps)
        {
            if (refreshHz < 20f)
            {
                expectedFps = capFps > 0 ? capFps : 60f;
                return capFps > 0 ? 0 : 1;
            }
            if (capFps <= 0)
            {
                expectedFps = refreshHz;
                return 1;
            }
            int interval = Mathf.Clamp(Mathf.CeilToInt(refreshHz / capFps - 0.05f), 1, 4);
            expectedFps = refreshHz / interval;
            return interval;
        }

        /// <summary>Applies a frame-rate cap (0 = uncapped) and returns the frame rate to expect.</summary>
        public static float Apply(int capFps, float refreshHz)
        {
#if UNITY_WEBGL && !UNITY_EDITOR
            int interval = VSyncInterval(capFps, refreshHz, out float expected);
            QualitySettings.vSyncCount = interval;
            Application.targetFrameRate = interval == 0 ? capFps : -1;
            return expected;
#else
            if (Application.isMobilePlatform)
            {
                // Android/iOS ignore vSyncCount: targetFrameRate is the cap there.
                QualitySettings.vSyncCount = 0;
                Application.targetFrameRate = capFps > 0 ? capFps : 60;
                return Application.targetFrameRate;
            }
            QualitySettings.vSyncCount = capFps > 0 ? 0 : 1;
            Application.targetFrameRate = capFps > 0 ? capFps : -1;
            return capFps > 0 ? capFps : 60f;
#endif
        }
    }
}
