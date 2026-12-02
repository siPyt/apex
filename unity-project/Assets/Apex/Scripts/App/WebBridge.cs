using System.Runtime.InteropServices;

namespace Apex
{
    /// <summary>
    /// Bridge to the Ionic/React host page (WebGL only). The host writes touch controls into
    /// window.__apexUnityInput (Float32Array) and receives telemetry JSON + a ready signal.
    /// Layout of the input array is documented in src/unity/unityBridge.ts.
    /// </summary>
    public static class WebBridge
    {
        public const int InputLength = 16;

#if UNITY_WEBGL && !UNITY_EDITOR
        [DllImport("__Internal")] private static extern int ApexBridge_ReadInput(float[] buffer, int count);
        [DllImport("__Internal")] private static extern void ApexBridge_Telemetry(string json);
        [DllImport("__Internal")] private static extern void ApexBridge_Ready();
        [DllImport("__Internal")] private static extern int ApexBridge_IsTouch();
#endif

        public static bool ReadInput(float[] buffer)
        {
#if UNITY_WEBGL && !UNITY_EDITOR
            try { return ApexBridge_ReadInput(buffer, InputLength) != 0; }
            catch { return false; }
#else
            return false;
#endif
        }

        public static void SendTelemetry(string json)
        {
#if UNITY_WEBGL && !UNITY_EDITOR
            try { ApexBridge_Telemetry(json); } catch { }
#endif
        }

        public static void NotifyReady()
        {
#if UNITY_WEBGL && !UNITY_EDITOR
            try { ApexBridge_Ready(); } catch { }
#endif
        }

        public static bool IsTouchDevice()
        {
#if UNITY_WEBGL && !UNITY_EDITOR
            try { return ApexBridge_IsTouch() != 0; }
            catch { return false; }
#else
            return false;
#endif
        }
    }
}
