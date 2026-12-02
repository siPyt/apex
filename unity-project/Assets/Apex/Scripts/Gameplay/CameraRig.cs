using UnityEngine;

namespace Apex
{
    /// <summary>
    /// Third-person orbit camera: over-the-shoulder on foot, pulled back in flight, spring arm against
    /// buildings, speed FOV, trauma shake and a dynamic near plane for depth precision at altitude.
    /// </summary>
    public sealed class CameraRig : MonoBehaviour
    {
        public static CameraRig Instance { get; private set; }

        public Camera Cam { get; private set; }
        public float Yaw;            // radians, camera looks along (sin, cos)
        public float Pitch = 0.16f;  // radians, positive looks down
        public float Zoom = 1f;      // 0.42 (face close-up) .. 1.6

        private float _arm = 5f;
        private float _fovExtra, _fovKick;
        private float _trauma;
        private float _focusY;
        private bool _hasFocus;
        private float _shoulder = 1f;
        private bool _mobile;
        private float _farClip;

        public Vector3 Forward => Cam != null ? Cam.transform.forward : Vector3.forward;
        public Vector3 FlatForward => new Vector3(Mathf.Sin(Yaw), 0f, Mathf.Cos(Yaw));
        public Vector3 FlatRight => new Vector3(Mathf.Cos(Yaw), 0f, -Mathf.Sin(Yaw));

        public void Init(Camera cam, float yaw, bool mobile, float farClip)
        {
            Instance = this;
            Cam = cam;
            Yaw = yaw;
            _mobile = mobile;
            _farClip = farClip;
            cam.farClipPlane = farClip;
            cam.nearClipPlane = 0.1f;
        }

        private void OnDestroy()
        {
            if (Instance == this) Instance = null;
        }

        public void Shake(float amount) => _trauma = Mathf.Clamp01(Mathf.Max(_trauma, amount));

        public void FovKick(float degrees) => _fovKick = Mathf.Max(_fovKick, degrees);

        public void GetAimRay(out Vector3 origin, out Vector3 dir)
        {
            var t = Cam.transform;
            origin = t.position;
            dir = t.forward;
        }

        public void Tick(float dt, HeroController hero)
        {
            dt = Mathf.Clamp(dt, 0.0001f, 0.05f);
            Yaw = ApexMath.WrapAngle(Yaw + ApexInput.Look.x * Mathf.Deg2Rad);
            Pitch = Mathf.Clamp(Pitch + ApexInput.Look.y * Mathf.Deg2Rad, -1.25f, 1.4f);
            Zoom = Mathf.Clamp(Zoom + ApexInput.Zoom, 0.42f, 1.6f);

            Vector3 heroPos = hero.transform.position;
            float speed = hero.Velocity.magnitude;
            bool flying = hero.Flying;
            float flyBlend = flying ? Mathf.Clamp01(speed / 40f) : 0f;

            // Smooth vertical focus only (curb snaps), keep horizontal exact so fast flight never lags.
            float targetY = heroPos.y + (flying ? 1.2f : 1.62f);
            if (!_hasFocus)
            {
                _focusY = targetY;
                _hasFocus = true;
            }
            float yLambda = hero.Grounded ? 14f : 30f;
            _focusY = ApexMath.Damp(_focusY, targetY, yLambda, dt);
            if (Mathf.Abs(_focusY - targetY) > 3f) _focusY = targetY + Mathf.Sign(_focusY - targetY) * 3f;
            Vector3 pivot = new Vector3(heroPos.x, _focusY, heroPos.z);

            float baseDist = Mathf.Lerp(4.4f, 8.2f, flyBlend) + Mathf.Clamp(speed - 12f, 0f, 160f) * 0.025f;
            if (hero.HoldingCar) baseDist += 2.6f;
            if (_mobile) baseDist *= 1.08f;
            float dist = baseDist * Zoom;

            Quaternion rot = Quaternion.Euler(Pitch * Mathf.Rad2Deg, Yaw * Mathf.Rad2Deg, 0f);
            Vector3 dir = rot * Vector3.forward;
            Vector3 right = rot * Vector3.right;
            _shoulder = ApexMath.Damp(_shoulder, flying || Zoom < 0.6f ? 0f : 1f, 4f, dt);
            Vector3 shoulder = right * (0.55f * _shoulder) + Vector3.up * (0.1f * _shoulder);
            Vector3 anchor = pivot + shoulder;

            Vector3 desired = anchor - dir * dist;
            float free = WorldCollision.SegmentCast(pivot, desired, 0.35f, 0.5f);
            float targetArm = Mathf.Max(0.6f, dist * free - (free < 1f ? 0.25f : 0f));
            _arm = targetArm < _arm ? targetArm : ApexMath.Damp(_arm, targetArm, 4f, dt);
            Vector3 pos = anchor - dir * _arm;

            float groundUnderCam = Mathf.Max(WorldMap.TerrainHeight(pos.x, pos.z), WorldCollision.WaterSurface);
            if (pos.y < groundUnderCam + 0.35f) pos.y = groundUnderCam + 0.35f;

            // Trauma shake (squared falloff), rotation + small translation.
            _trauma = Mathf.Max(0f, _trauma - dt * 1.4f);
            float shake = _trauma * _trauma;
            Quaternion shakeRot = Quaternion.identity;
            if (shake > 0.0001f)
            {
                float t = Time.time * 24f;
                float sx = (Mathf.PerlinNoise(t, 0.1f) - 0.5f) * 2f;
                float sy = (Mathf.PerlinNoise(0.7f, t) - 0.5f) * 2f;
                float sz = (Mathf.PerlinNoise(t, 3.3f) - 0.5f) * 2f;
                shakeRot = Quaternion.Euler(sx * 4f * shake, sy * 4f * shake, sz * 6f * shake);
                pos += (right * sx + Vector3.up * sy) * (0.25f * shake);
            }

            var tr = Cam.transform;
            tr.SetPositionAndRotation(pos, rot * shakeRot);

            // FOV: wider in portrait, kick with speed/boost.
            float aspect = Mathf.Max(0.3f, Cam.aspect);
            float hFov = 2f * Mathf.Atan(Mathf.Tan(43f * Mathf.Deg2Rad) / aspect) * Mathf.Rad2Deg;
            float baseFov = Mathf.Clamp(hFov, 58f, 84f);
            float speedFov = Mathf.Clamp01((speed - 14f) / 120f) * 14f + (hero.Boosting ? 4f : 0f);
            _fovExtra = ApexMath.Damp(_fovExtra, speedFov, 3f, dt);
            _fovKick = Mathf.Max(0f, _fovKick - dt * 18f);
            Cam.fieldOfView = baseFov + _fovExtra + _fovKick;

            // Dynamic near plane: precise close-ups on the ground, no z-fighting from altitude.
            float altitude = Mathf.Max(0f, pos.y - groundUnderCam);
            float near = Mathf.Clamp(Mathf.Min(_arm * 0.08f, 0.1f + altitude * 0.004f), 0.05f, 1.5f);
            Cam.nearClipPlane = near;
            Cam.farClipPlane = _farClip;
        }
    }
}
