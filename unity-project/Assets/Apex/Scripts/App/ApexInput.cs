using UnityEngine;

namespace Apex
{
    /// <summary>
    /// Unified input: keyboard + mouse (pointer lock), the WebGL host's touch overlay (via
    /// <see cref="WebBridge"/>), and a built-in touch fallback for native mobile builds.
    /// </summary>
    public static class ApexInput
    {
        public static Vector2 Move;       // x = right, y = forward, magnitude <= 1
        public static Vector2 Look;       // degrees this frame (x = yaw, y = pitch down)
        public static float Zoom;         // positive = zoom out
        public static float Ascend;       // -1..1 while flying
        public static bool Boost;
        public static bool FireHeld;
        public static bool FirePressed;
        public static bool FlyPressed;
        public static bool GrabPressed;
        public static bool SlamPressed;
        public static bool JumpPressed;
        public static bool JumpHeld;
        public static bool TimeWarp;
        public static bool WeatherPressed;
        public static bool TouchUi;
        /// <summary>Display refresh rate measured by the WebGL host page (0 = unknown).</summary>
        public static float DisplayRefreshHz;

        private static readonly float[] Bridge = new float[WebBridge.InputLength];
        private static readonly float[] LastCounters = new float[4];
        private static bool _countersPrimed;

        // Native touch fallback state.
        private static int _moveFinger = -1, _lookFinger = -1;
        private static Vector2 _moveOrigin, _lookLast;
        public static Vector2 NativeStickOrigin => _moveOrigin;
        public static bool NativeStickActive => _moveFinger >= 0;

        // Set by NativeTouchHud buttons.
        public static bool HudFly, HudGrab, HudSlam, HudFire, HudBoost, HudJump;
        public static float HudAscend;

        public static void Update()
        {
            Move = Vector2.zero;
            Look = Vector2.zero;
            Zoom = 0f;
            Ascend = 0f;
            Boost = false;
            FireHeld = FirePressed = FlyPressed = GrabPressed = SlamPressed = JumpPressed = JumpHeld = false;
            TimeWarp = WeatherPressed = false;

            ReadKeyboardMouse();
            ReadBridge();
            if (Application.isMobilePlatform && !TouchUi) ReadNativeTouch();

            if (Move.sqrMagnitude > 1f) Move.Normalize();
            Ascend = Mathf.Clamp(Ascend, -1f, 1f);
        }

        private static void ReadKeyboardMouse()
        {
            float x = 0f, y = 0f;
            if (Input.GetKey(KeyCode.D) || Input.GetKey(KeyCode.RightArrow)) x += 1f;
            if (Input.GetKey(KeyCode.A) || Input.GetKey(KeyCode.LeftArrow)) x -= 1f;
            if (Input.GetKey(KeyCode.W) || Input.GetKey(KeyCode.UpArrow)) y += 1f;
            if (Input.GetKey(KeyCode.S) || Input.GetKey(KeyCode.DownArrow)) y -= 1f;
            Move += new Vector2(x, y);
            Boost |= Input.GetKey(KeyCode.LeftShift) || Input.GetKey(KeyCode.RightShift);
            JumpPressed |= Input.GetKeyDown(KeyCode.Space);
            JumpHeld |= Input.GetKey(KeyCode.Space);
            if (Input.GetKey(KeyCode.Space)) Ascend += 1f;
            if (Input.GetKey(KeyCode.C) || Input.GetKey(KeyCode.LeftControl)) Ascend -= 1f;
            FlyPressed |= Input.GetKeyDown(KeyCode.F);
            GrabPressed |= Input.GetKeyDown(KeyCode.E);
            SlamPressed |= Input.GetKeyDown(KeyCode.G);
            TimeWarp |= Input.GetKey(KeyCode.T);
            WeatherPressed |= Input.GetKeyDown(KeyCode.R);

            bool locked = Cursor.lockState == CursorLockMode.Locked;
            if (!Application.isMobilePlatform && !TouchUi)
            {
                if (!locked && Input.GetMouseButtonDown(0))
                {
                    Cursor.lockState = CursorLockMode.Locked;
                    Cursor.visible = false;
                }
                else if (locked)
                {
                    FireHeld |= Input.GetMouseButton(0);
                    FirePressed |= Input.GetMouseButtonDown(0);
                    GrabPressed |= Input.GetMouseButtonDown(1);
                    Look += new Vector2(Input.GetAxisRaw("Mouse X"), -Input.GetAxisRaw("Mouse Y")) * 2.2f;
                }
                if (Input.GetKeyDown(KeyCode.Escape))
                {
                    Cursor.lockState = CursorLockMode.None;
                    Cursor.visible = true;
                }
            }
            Zoom -= Input.mouseScrollDelta.y * 0.12f;
        }

        private static void ReadBridge()
        {
            if (!WebBridge.ReadInput(Bridge)) return;
            if (Bridge[12] > 0.5f) TouchUi = true;
            if (Bridge[13] > 0f) DisplayRefreshHz = Bridge[13];
            Move += new Vector2(Bridge[0], -Bridge[1]);
            Look += new Vector2(Bridge[2], Bridge[3]) * 0.22f;
            Zoom += Bridge[4];
            Ascend += Bridge[5];
            Boost |= Bridge[6] > 0.5f;
            FireHeld |= Bridge[7] > 0.5f;
            if (!_countersPrimed)
            {
                for (int i = 0; i < 4; i++) LastCounters[i] = Bridge[8 + i];
                _countersPrimed = true;
                return;
            }
            if (Bridge[8] != LastCounters[0]) FlyPressed = true;
            if (Bridge[9] != LastCounters[1]) GrabPressed = true;
            if (Bridge[10] != LastCounters[2]) SlamPressed = true;
            if (Bridge[11] != LastCounters[3]) JumpPressed = true;
            if (Bridge[7] > 0.5f && !_bridgeFireWasHeld) FirePressed = true;
            _bridgeFireWasHeld = Bridge[7] > 0.5f;
            for (int i = 0; i < 4; i++) LastCounters[i] = Bridge[8 + i];
        }

        private static bool _bridgeFireWasHeld;
        private static bool _hudFireWasHeld;

        private static void ReadNativeTouch()
        {
            float stickRadius = Mathf.Max(60f, Screen.dpi > 0 ? Screen.dpi * 0.45f : 90f);
            for (int i = 0; i < Input.touchCount; i++)
            {
                var t = Input.GetTouch(i);
                if (NativeTouchHud.IsOverButton(t.position)) continue;
                bool left = t.position.x < Screen.width * 0.45f;
                if (t.phase == TouchPhase.Began)
                {
                    if (left && _moveFinger < 0)
                    {
                        _moveFinger = t.fingerId;
                        _moveOrigin = t.position;
                    }
                    else if (!left && _lookFinger < 0)
                    {
                        _lookFinger = t.fingerId;
                        _lookLast = t.position;
                    }
                }
                if (t.fingerId == _moveFinger)
                {
                    Vector2 d = (t.position - _moveOrigin) / stickRadius;
                    if (d.magnitude > 1f) d.Normalize();
                    if (d.magnitude < 0.08f) d = Vector2.zero;
                    Move += d;
                    if (t.phase == TouchPhase.Ended || t.phase == TouchPhase.Canceled) _moveFinger = -1;
                }
                else if (t.fingerId == _lookFinger)
                {
                    Vector2 d = t.position - _lookLast;
                    _lookLast = t.position;
                    Look += new Vector2(d.x, -d.y) * 0.22f;
                    if (t.phase == TouchPhase.Ended || t.phase == TouchPhase.Canceled) _lookFinger = -1;
                }
            }
            FlyPressed |= HudFly;
            GrabPressed |= HudGrab;
            SlamPressed |= HudSlam;
            JumpPressed |= HudJump;
            Boost |= HudBoost;
            FireHeld |= HudFire;
            if (HudFire && !_hudFireWasHeld) FirePressed = true;
            _hudFireWasHeld = HudFire;
            Ascend += HudAscend;
            HudFly = HudGrab = HudSlam = HudJump = false;
        }
    }
}
