using UnityEngine;

namespace Apex
{
    /// <summary>
    /// On-screen action buttons for native Android/iOS builds. In WebGL the Ionic/React host draws the
    /// touch controls instead (see src/components/MobileTouchDeck.tsx), so this stays hidden there.
    /// </summary>
    public sealed class NativeTouchHud : MonoBehaviour
    {
        private static readonly Rect[] Buttons = new Rect[8];
        private static bool _active;
        private GUIStyle _style;

        public static bool IsOverButton(Vector2 touchPosition)
        {
            if (!_active) return false;
            var guiPos = new Vector2(touchPosition.x, Screen.height - touchPosition.y);
            foreach (var r in Buttons)
                if (r.Contains(guiPos)) return true;
            return false;
        }

        private void Awake()
        {
#if UNITY_WEBGL && !UNITY_EDITOR
            enabled = false;
#else
            enabled = Application.isMobilePlatform;
#endif
            _active = enabled;
        }

        private void OnGUI()
        {
            if (ApexInput.TouchUi) return;
            float s = Mathf.Max(64f, Mathf.Min(Screen.width, Screen.height) * 0.12f);
            float pad = s * 0.18f;
            if (_style == null)
            {
                _style = new GUIStyle(GUI.skin.button)
                {
                    fontSize = Mathf.RoundToInt(s * 0.2f),
                    fontStyle = FontStyle.Bold,
                };
            }
            float right = Screen.width - pad - s;
            float bottom = Screen.height - pad - s;
            Buttons[0] = new Rect(right, bottom, s, s);
            Buttons[1] = new Rect(right - s - pad, bottom, s, s);
            Buttons[2] = new Rect(right, bottom - s - pad, s, s);
            Buttons[3] = new Rect(right - s - pad, bottom - s - pad, s, s);
            Buttons[4] = new Rect(right - 2f * (s + pad), bottom, s, s);
            Buttons[5] = new Rect(right, bottom - 2f * (s + pad), s, s);
            Buttons[6] = new Rect(right - s - pad, bottom - 2f * (s + pad), s, s);
            Buttons[7] = new Rect(right - 2f * (s + pad), bottom - s - pad, s, s);

            ApexInput.HudFire = GUI.RepeatButton(Buttons[0], "BOLT", _style);
            if (GUI.Button(Buttons[1], "LIFT", _style)) ApexInput.HudGrab = true;
            if (GUI.Button(Buttons[2], "FLY", _style)) ApexInput.HudFly = true;
            if (GUI.Button(Buttons[3], "SLAM", _style)) ApexInput.HudSlam = true;
            ApexInput.HudBoost = GUI.RepeatButton(Buttons[4], "MACH", _style);
            bool up = GUI.RepeatButton(Buttons[5], "UP", _style);
            bool down = GUI.RepeatButton(Buttons[6], "DOWN", _style);
            ApexInput.HudAscend = (up ? 1f : 0f) - (down ? 1f : 0f);
            if (GUI.Button(Buttons[7], "JUMP", _style)) ApexInput.HudJump = true;
        }
    }
}
