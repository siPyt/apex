using System.Collections.Generic;
using UnityEngine;

namespace Apex
{
    /// <summary>
    /// APEX movement and powers: super-sprint, jumps, flight with boost, one-hand car lift and throw,
    /// chain lightning and the meteor slam. Collision is analytic (<see cref="WorldCollision"/>).
    /// </summary>
    public sealed class HeroController : MonoBehaviour
    {
        public static HeroController Instance { get; private set; }

        public const float WalkSpeed = 4.2f, RunSpeed = 12f, SprintSpeed = 30f;
        public const float FlySpeed = 54f, FlyBoostSpeed = 175f, ClimbSpeed = 50f, ClimbBoostSpeed = 140f;
        public const float Gravity = 34f, JumpSpeed = 15f;
        public const float Radius = 0.42f, BodyHeight = 1.85f;
        public const float MaxAltitude = 2400f;

        private const float LiftReachTime = 0.34f, LiftPressTime = 0.62f, LiftWindupTime = 0.24f, LiftFollowTime = 0.34f;
        private const float LandTime = 0.3f;

        private enum LiftPhase { None, Reach, Press, Hold, Windup, Follow }

        public HeroAvatar Avatar { get; private set; }
        public Transform Visual { get; private set; }
        public Vector3 Velocity;
        public float Yaw;
        public bool Flying { get; private set; }
        public bool Grounded { get; private set; }
        public bool Slamming { get; private set; }
        public bool OnWater { get; private set; }
        public bool Boosting { get; private set; }
        public bool HoldingCar => _held != null;
        public float GroundHeight { get; private set; }
        public float AltitudeAboveGround => transform.position.y - GroundHeight;
        public float HorizontalSpeed => new Vector2(Velocity.x, Velocity.z).magnitude;

        private TrafficCar _held;
        private LiftPhase _lift;
        private float _liftT;
        private Vector3 _carStart, _carGrip, _sway, _swayVel;
        private Quaternion _carStartRot;
        private Vector3 _prevVelocity;

        private float _castCooldown, _castAnim, _slamCooldown, _airTime, _landTimer, _landImpact, _footTimer, _sprayTimer;
        private bool _slamLeap, _sonicBoom;
        private float _phase;
        private float _flyBlend, _hoverBlend, _airBlend, _liftBlend, _windupBlend, _castBlend, _bank, _pitch, _charge;
        private Vector3 _castDirWorld = Vector3.forward;
        private float _prevYaw;
        private readonly List<TrafficCar> _chain = new List<TrafficCar>(6);

        public void Init(HeroAvatar avatar, Transform visual, Vector3 spawn, float yaw)
        {
            Instance = this;
            Avatar = avatar;
            Visual = visual;
            transform.position = spawn;
            Yaw = _prevYaw = yaw;
            GroundHeight = spawn.y;
            Grounded = true;
            transform.rotation = Quaternion.Euler(0f, Yaw * Mathf.Rad2Deg, 0f);
        }

        private void OnDestroy()
        {
            if (Instance == this) Instance = null;
        }

        public void Tick(float dt, CameraRig rig)
        {
            dt = Mathf.Clamp(dt, 0.0001f, 0.05f);
            _castCooldown -= dt;
            _slamCooldown -= dt;
            _castAnim = Mathf.Max(0f, _castAnim - dt);
            _landTimer = Mathf.Max(0f, _landTimer - dt);
            _prevVelocity = Velocity;

            Vector2 mv = ApexInput.Move;
            Vector3 wish = rig.FlatRight * mv.x + rig.FlatForward * mv.y;
            float m = Mathf.Clamp01(wish.magnitude);
            Boosting = ApexInput.Boost && (m > 0.1f || Flying);
            bool liftLocked = _lift == LiftPhase.Reach || _lift == LiftPhase.Press;

            if (ApexInput.FlyPressed)
            {
                if (Flying) StopFlying();
                else StartFlying();
            }
            if (!Flying && !Grounded && !Slamming && !_slamLeap && ApexInput.JumpPressed && _airTime > 0.12f) StartFlying();
            if (!Flying && !Slamming && ApexInput.Ascend > 0.5f && !ApexInput.JumpHeld) StartFlying();

            if (ApexInput.GrabPressed)
            {
                if (_held != null) RequestThrow();
                else TryGrab();
            }
            if (_held != null)
            {
                if (ApexInput.FirePressed) RequestThrow();
            }
            else if (ApexInput.FirePressed || (ApexInput.FireHeld && _castCooldown <= 0f))
            {
                FireBolt(rig);
            }
            if (ApexInput.SlamPressed) TrySlam();

            if (Flying && !Slamming) FlyMove(dt, m, rig);
            else GroundMove(dt, wish, m, liftLocked);
            TrafficSystem.Instance?.CollideHero(this, Radius);
            PedestrianSystem.Instance?.CollideHero(this);

            UpdateFacing(dt, rig, liftLocked);
            ApplyBodyRotation(dt);
            Animate(dt);
            UpdateLift(dt, rig);
            Footfx(dt);
        }

        // ------------------------------------------------------------------ movement

        private void GroundMove(float dt, Vector3 wish, float m, bool liftLocked)
        {
            Vector3 pos = transform.position;
            Vector3 hv = new Vector3(Velocity.x, 0f, Velocity.z);
            float target = 0f;
            if (m > 0.02f && !liftLocked && !Slamming)
            {
                if (Boosting) target = SprintSpeed * m;
                else if (m < 0.6f) target = WalkSpeed * (m / 0.6f);
                else target = Mathf.Lerp(WalkSpeed, RunSpeed, (m - 0.6f) / 0.4f);
                if (_held != null) target *= 0.7f;
                if (_landTimer > 0f && _landImpact > 0.8f) target *= 0.35f;
            }
            Vector3 desired = m > 0.02f ? wish.normalized * target : Vector3.zero;
            if (Slamming)
            {
                hv = Vector3.zero;
            }
            else if (Grounded)
            {
                float accel = desired.sqrMagnitude > hv.sqrMagnitude ? (Boosting ? 46f : 36f) : 40f;
                hv = Vector3.MoveTowards(hv, desired, accel * dt);
            }
            else if (desired.sqrMagnitude > 0.01f)
            {
                hv = Vector3.MoveTowards(hv, desired, 12f * dt);
            }

            if (Grounded && ApexInput.JumpPressed && !liftLocked && !Slamming)
            {
                Velocity.y = JumpSpeed + (hv.magnitude > RunSpeed + 2f ? 5f : 0f);
                Grounded = false;
                _airTime = 0f;
            }
            if (!Grounded) Velocity.y -= Gravity * dt;
            if (_slamLeap && Velocity.y <= 0f) BeginDive();
            Velocity.x = hv.x;
            Velocity.z = hv.z;
            Integrate(dt, pos, false);
        }

        private void FlyMove(float dt, float m, CameraRig rig)
        {
            Vector2 mv = ApexInput.Move;
            float spd = Boosting ? FlyBoostSpeed : FlySpeed;
            float climb = Boosting ? ClimbBoostSpeed : ClimbSpeed;
            Vector3 target = rig.Forward * (mv.y * spd) + rig.FlatRight * (mv.x * spd * 0.85f);
            target.y += ApexInput.Ascend * climb;
            if (_held != null) target *= 0.6f;
            float rate = Boosting ? 2.6f : 5.5f;
            Velocity = Vector3.Lerp(Velocity, target, 1f - Mathf.Exp(-rate * dt));
            if (m < 0.05f && Mathf.Abs(ApexInput.Ascend) < 0.05f) Velocity.y += Mathf.Sin(Time.time * 1.7f) * 0.9f * dt;

            float speed = Velocity.magnitude;
            if (speed > 120f && !_sonicBoom)
            {
                _sonicBoom = true;
                var fx = Powers.Instance;
                if (fx != null)
                {
                    fx.Shockwave(transform.position + Vector3.up, 14f, 0.45f, Powers.BoltColor);
                    fx.Flash(transform.position + Vector3.up, Powers.BoltColor, 6f, 40f, 0.25f);
                }
                CameraRig.Instance?.Shake(0.35f);
                CameraRig.Instance?.FovKick(12f);
            }
            else if (speed < 80f)
            {
                _sonicBoom = false;
            }

            Integrate(dt, transform.position, true);
            if (transform.position.y <= GroundHeight + 0.05f && ApexInput.Ascend < -0.3f)
            {
                Flying = false;
                Grounded = true;
                Land(Mathf.Max(6f, -Velocity.y), transform.position);
            }
        }

        private void Integrate(float dt, Vector3 pos, bool flying)
        {
            Vector3 next = pos + Velocity * dt;
            float limit = WorldMap.FarHalf - 200f;
            next.x = Mathf.Clamp(next.x, -limit, limit);
            next.z = Mathf.Clamp(next.z, -limit, limit);
            if (next.y > MaxAltitude)
            {
                next.y = MaxAltitude;
                Velocity.y = Mathf.Min(0f, Velocity.y);
            }

            float nx = next.x, nz = next.z;
            float radius = flying ? 0.7f : Radius;
            if (WorldCollision.ResolveWalls(ref nx, ref nz, next.y, BodyHeight, radius))
            {
                Vector3 push = new Vector3(nx - next.x, 0f, nz - next.z);
                if (push.sqrMagnitude > 1e-8f)
                {
                    Vector3 n = push.normalized;
                    float into = Vector3.Dot(Velocity, n);
                    if (into < 0f)
                    {
                        Velocity -= n * into;
                        if (into < -45f)
                        {
                            Vector3 hit = new Vector3(nx, next.y + 1f, nz) - n * radius;
                            Powers.Instance?.Impact(hit, n, Mathf.Clamp01(-into / 150f));
                            CameraRig.Instance?.Shake(Mathf.Clamp(-into / 160f, 0.2f, 0.8f));
                        }
                    }
                }
                next.x = nx;
                next.z = nz;
            }

            float stepUp = Grounded ? 1.2f : 0.5f;
            float ground = WorldCollision.SurfaceHeight(next.x, next.z, Mathf.Max(pos.y, next.y - 0.01f), stepUp);
            GroundHeight = ground;
            OnWater = ground <= WorldCollision.WaterSurface + 0.001f && WorldMap.TerrainHeight(next.x, next.z) < WorldCollision.WaterSurface;
            if (next.y <= ground)
            {
                float impact = -Velocity.y;
                next.y = ground;
                if (Slamming) MeteorImpact(Mathf.Max(impact, 80f), next);
                else if (!flying && !Grounded && impact > 4f) Land(impact, next);
                if (Velocity.y < 0f) Velocity.y = 0f;
                if (!flying) Grounded = true;
            }
            else if (!flying && Grounded && Velocity.y <= 0f && next.y - ground < 0.7f)
            {
                next.y = ground;
            }
            else if (!flying)
            {
                Grounded = false;
            }
            transform.position = next;
            if (Grounded) _airTime = 0f;
            else _airTime += dt;
        }

        private void Land(float impact, Vector3 pos)
        {
            _landTimer = LandTime;
            _landImpact = Mathf.Clamp(impact / 26f, 0.25f, 1f);
            if (impact > 24f)
            {
                Powers.Instance?.Dust(pos, Mathf.Min(7f, impact * 0.08f), OnWater);
                CameraRig.Instance?.Shake(Mathf.Min(0.6f, impact * 0.008f));
                if (impact > 45f)
                {
                    Powers.Instance?.Shockwave(pos + Vector3.up * 0.15f, 9f, 0.4f, Powers.BoltColor);
                    PedestrianSystem.Instance?.Scare(pos, 30f);
                }
            }
        }

        private void StartFlying()
        {
            if (_lift == LiftPhase.Reach || _lift == LiftPhase.Press) return;
            Flying = true;
            Grounded = false;
            Slamming = false;
            _slamLeap = false;
            Velocity.y = Mathf.Max(Velocity.y, 18f);
            Vector3 p = transform.position;
            var fx = Powers.Instance;
            if (fx != null)
            {
                fx.Shockwave(p + Vector3.up * 0.2f, 5.5f, 0.35f, Powers.BoltColor);
                fx.Flash(p + Vector3.up, Powers.BoltColor, 3f, 14f, 0.2f);
                if (AltitudeAboveGround < 1f) fx.Dust(p, 3f, OnWater);
            }
            PedestrianSystem.Instance?.Scare(p, 16f);
        }

        private void StopFlying()
        {
            Flying = false;
            _airTime = 0.2f;
        }

        // ------------------------------------------------------------------ slam

        private void TrySlam()
        {
            if (_slamCooldown > 0f || _held != null || Slamming) return;
            _slamCooldown = 2.5f;
            Flying = false;
            if (AltitudeAboveGround < 6f)
            {
                _slamLeap = true;
                Grounded = false;
                Velocity = new Vector3(Velocity.x * 0.3f, 26f, Velocity.z * 0.3f);
                Powers.Instance?.Dust(transform.position, 2.5f, OnWater);
            }
            else
            {
                BeginDive();
            }
        }

        private void BeginDive()
        {
            _slamLeap = false;
            Slamming = true;
            float above = Mathf.Max(0f, AltitudeAboveGround);
            Velocity = new Vector3(0f, -Mathf.Min(220f, 75f + above * 0.25f), 0f);
            Powers.Instance?.Flash(transform.position + Vector3.up, Powers.BoltColor, 3f, 12f, 0.2f);
        }

        private void MeteorImpact(float impactSpeed, Vector3 pos)
        {
            Slamming = false;
            Flying = false;
            Grounded = true;
            float boost = Mathf.Clamp(impactSpeed / 70f, 1f, 2.5f);
            float radius = 24f * boost;
            CameraRig.Instance?.Shake(0.95f * boost);
            var fx = Powers.Instance;
            if (fx != null)
            {
                fx.Shockwave(pos + Vector3.up * 0.15f, radius, 0.6f, Powers.BoltColor);
                fx.Sparks(pos + Vector3.up * 0.8f, Vector3.up, 36);
                fx.Dust(pos, radius * 0.45f, OnWater);
                fx.Flash(pos + Vector3.up * 2f, Powers.BoltColor, 10f, radius * 1.6f, 0.4f);
                if (!OnWater) fx.Scorch(pos, 3.5f * boost);
                for (int a = 0; a < 10; a++)
                {
                    float ang = a / 10f * Mathf.PI * 2f;
                    Vector3 outer = pos + new Vector3(Mathf.Cos(ang) * radius * 0.8f, 0.5f, Mathf.Sin(ang) * radius * 0.8f);
                    outer.y = WorldCollision.StreetHeight(outer.x, outer.z) + 0.3f;
                    fx.Bolt(pos + Vector3.up, outer, 0.42f, 0.32f, 1);
                }
            }
            TrafficSystem.Instance?.Impulse(pos, radius, 20f * boost);
            PedestrianSystem.Instance?.Impulse(pos, radius, 9f * boost);
            _landTimer = LandTime * 1.6f;
            _landImpact = 1f;
        }

        // ------------------------------------------------------------------ lightning

        private void FireBolt(CameraRig rig)
        {
            _castCooldown = 0.2f;
            _castAnim = 0.26f;
            rig.GetAimRay(out Vector3 camPos, out Vector3 camDir);
            Vector3 hand = Avatar != null ? Avatar.RightHand : transform.position + Vector3.up * 1.4f;
            float startT = Mathf.Max(0f, Vector3.Dot(hand - camPos, camDir));
            Vector3 rayO = camPos + camDir * startT;
            bool hitWorld = WorldCollision.Raycast(rayO, camDir, 240f, out Vector3 aimPoint);
            var traffic = TrafficSystem.Instance;
            TrafficCar target = traffic != null ? traffic.FindTarget(rayO, camDir, 150f, 0.985f) : null;
            Vector3 goal = target != null ? target.Center : aimPoint;
            Vector3 dir = (goal - hand).normalized;
            _castDirWorld = dir;
            Vector3 origin = hand + dir * 0.25f;
            var fx = Powers.Instance;
            _charge = 1f;

            if (target != null)
            {
                _chain.Clear();
                Vector3 prev = origin;
                var cur = target;
                for (int hop = 0; hop < 4 && cur != null; hop++)
                {
                    Vector3 tp = cur.Center;
                    fx?.Bolt(prev, tp, hop == 0 ? 1.25f : 0.8f, hop == 0 ? 0.34f : 0.28f, hop == 0 ? 4 : 2);
                    traffic.Damage(cur, hop == 0 ? 34f : 22f, (tp - prev).normalized);
                    _chain.Add(cur);
                    prev = tp;
                    cur = traffic.Nearest(tp, 16f, _chain);
                }
                PedestrianSystem.Instance?.Scare(target.Center, 35f);
            }
            else
            {
                fx?.Bolt(origin, aimPoint, 1.0f, 0.3f, 3);
                if (hitWorld)
                {
                    fx?.Sparks(aimPoint, -dir, 14);
                    float ground = WorldCollision.StreetHeight(aimPoint.x, aimPoint.z);
                    if (aimPoint.y < ground + 0.6f && aimPoint.y > 0.2f) fx?.Scorch(new Vector3(aimPoint.x, ground, aimPoint.z), 1.3f);
                    PedestrianSystem.Instance?.Impulse(aimPoint, 3.5f, 5f);
                    PedestrianSystem.Instance?.Scare(aimPoint, 30f);
                }
            }
            fx?.Flash(origin, Powers.BoltColor, 4f, 16f, 0.12f);
        }

        // ------------------------------------------------------------------ car lift

        private void TryGrab()
        {
            var traffic = TrafficSystem.Instance;
            if (traffic == null || Slamming) return;
            var car = traffic.FindGrabbable(transform.position, 18f);
            if (car == null) return;
            traffic.BeginCarry(car);
            _held = car;
            _lift = LiftPhase.Reach;
            _liftT = 0f;
            _carStart = car.T.position;
            _carStartRot = car.T.rotation;
            _sway = _swayVel = Vector3.zero;
            Vector3 to = _carStart - transform.position;
            to.y = 0f;
            if (to.sqrMagnitude > 0.01f) Yaw = Mathf.Atan2(to.x, to.z);
            Velocity.x *= 0.2f;
            Velocity.z *= 0.2f;
            Powers.Instance?.Bolt(transform.position + Vector3.up, _carStart + Vector3.up * 0.8f, 0.8f, 0.3f, 3);
            PedestrianSystem.Instance?.Scare(_carStart, 24f);
        }

        private void RequestThrow()
        {
            if (_held == null) return;
            if (_lift == LiftPhase.Hold || (_lift == LiftPhase.Press && _liftT > LiftPressTime * 0.7f))
            {
                _lift = LiftPhase.Windup;
                _liftT = 0f;
            }
        }

        private Vector3 HeroForward => new Vector3(Mathf.Sin(Yaw), 0f, Mathf.Cos(Yaw));

        private Vector3 OverheadPosition()
        {
            Vector3 fwd = HeroForward;
            Vector3 right = new Vector3(fwd.z, 0f, -fwd.x);
            float reach = Flying ? 2.2f : 2.32f;
            return transform.position + Vector3.up * reach + right * 0.12f;
        }

        private void UpdateLift(float dt, CameraRig rig)
        {
            if (_held == null)
            {
                if (_lift == LiftPhase.Follow)
                {
                    _liftT += dt;
                    if (_liftT > LiftFollowTime) _lift = LiftPhase.None;
                }
                else if (_lift != LiftPhase.None)
                {
                    _lift = LiftPhase.None;
                }
                return;
            }
            if (!_held.Alive || _held.State != TrafficCar.Mode.Held)
            {
                _held = null;
                _lift = LiftPhase.None;
                return;
            }
            _liftT += dt;
            Vector3 fwd = HeroForward;
            Vector3 right = new Vector3(fwd.z, 0f, -fwd.x);
            Quaternion holdRot = Quaternion.LookRotation(right, Vector3.up);
            Vector3 overhead = OverheadPosition();
            var t = _held.T;
            switch (_lift)
            {
                case LiftPhase.Reach:
                {
                    float k = Mathf.Clamp01(_liftT / LiftReachTime);
                    float e = k * k * (3f - 2f * k);
                    _carGrip = transform.position + fwd * (_held.Size.x * 0.5f + 0.5f);
                    t.position = Vector3.Lerp(_carStart, _carGrip, e);
                    t.rotation = Quaternion.Slerp(_carStartRot, holdRot, e);
                    if (k >= 1f)
                    {
                        _lift = LiftPhase.Press;
                        _liftT = 0f;
                        Powers.Instance?.Dust(transform.position, 2f, OnWater);
                    }
                    break;
                }
                case LiftPhase.Press:
                {
                    float k = Mathf.Clamp01(_liftT / LiftPressTime);
                    float e = k * k * (3f - 2f * k);
                    Vector3 p = Vector3.Lerp(_carGrip, overhead, e);
                    p += fwd * Mathf.Sin(e * Mathf.PI) * 0.35f;
                    t.position = p;
                    t.rotation = holdRot * Quaternion.Euler(0f, 0f, Mathf.Sin(e * Mathf.PI) * 8f);
                    if (k >= 1f)
                    {
                        _lift = LiftPhase.Hold;
                        _liftT = 0f;
                        CameraRig.Instance?.Shake(0.2f);
                    }
                    break;
                }
                case LiftPhase.Hold:
                {
                    Vector3 accel = (Velocity - _prevVelocity) / Mathf.Max(dt, 1e-4f);
                    _swayVel += (-accel * 0.06f - _sway * 40f - _swayVel * 7f) * dt;
                    _sway += _swayVel * dt;
                    _sway = Vector3.ClampMagnitude(_sway, 0.35f);
                    t.position = overhead + _sway;
                    t.rotation = holdRot * Quaternion.Euler(_sway.z * 20f, 0f, -_sway.x * 20f);
                    break;
                }
                case LiftPhase.Windup:
                {
                    float k = Mathf.Clamp01(_liftT / LiftWindupTime);
                    float e = k * k * (3f - 2f * k);
                    t.position = overhead - fwd * (0.8f * e) + Vector3.up * (0.15f * e);
                    t.rotation = holdRot * Quaternion.Euler(0f, 0f, -12f * e);
                    if (k >= 1f) Throw(rig);
                    break;
                }
            }
        }

        private void Throw(CameraRig rig)
        {
            var car = _held;
            _held = null;
            _lift = LiftPhase.Follow;
            _liftT = 0f;
            rig.GetAimRay(out _, out Vector3 dir);
            if (!Flying && dir.y < 0.06f)
            {
                dir.y = 0.09f;
                dir.Normalize();
            }
            Vector3 fwd = HeroForward;
            Vector3 right = new Vector3(fwd.z, 0f, -fwd.x);
            Vector3 vel = dir * 84f + Velocity * 0.5f;
            Vector3 ang = right * 4.2f + Vector3.up * 0.6f;
            TrafficSystem.Instance?.Launch(car, vel, ang, true);
            var fx = Powers.Instance;
            if (fx != null && Avatar != null)
            {
                fx.Bolt(Avatar.RightHand, car.T.position + dir * 2.5f, 1.1f, 0.26f, 4);
                fx.Flash(Avatar.RightHand, Powers.BoltColor, 4f, 18f, 0.15f);
            }
            CameraRig.Instance?.Shake(0.45f);
            _charge = 1f;
        }

        /// <summary>Drops a held car (e.g. when the world is reset).</summary>
        public void ReleaseCar()
        {
            if (_held == null) return;
            TrafficSystem.Instance?.Launch(_held, Velocity, Vector3.zero, false);
            _held = null;
            _lift = LiftPhase.None;
        }

        // ------------------------------------------------------------------ facing & animation

        private void UpdateFacing(float dt, CameraRig rig, bool liftLocked)
        {
            float target = Yaw;
            float rate = 12f;
            Vector3 hv = new Vector3(Velocity.x, 0f, Velocity.z);
            bool aiming = (_held != null && _lift >= LiftPhase.Hold) || _castAnim > 0f || ApexInput.FireHeld;
            if (liftLocked)
            {
                rate = 0f;
            }
            else if (aiming)
            {
                target = rig.Yaw;
                rate = 18f;
            }
            else if (Flying)
            {
                if (hv.magnitude > 3f) target = Mathf.Atan2(hv.x, hv.z);
                else target = rig.Yaw;
                rate = hv.magnitude > 60f ? 4f : 7f;
            }
            else if (hv.magnitude > 0.6f)
            {
                target = Mathf.Atan2(hv.x, hv.z);
                rate = Grounded ? 12f : 5f;
            }
            Yaw = ApexMath.MoveTowardsAngle(Yaw, target, rate * dt);
            transform.rotation = Quaternion.Euler(0f, Yaw * Mathf.Rad2Deg, 0f);
        }

        private float FlightAmount()
        {
            // Carrying a car overhead keeps APEX upright (hover-carry) so the lifting arm stays vertical.
            if (!Flying || _held != null) return 0f;
            float sp = Velocity.magnitude;
            float t = Mathf.Clamp01((sp - 6f) / 22f);
            return t * t * (3f - 2f * t);
        }

        private void ApplyBodyRotation(float dt)
        {
            if (Visual == null) return;
            float hs = HorizontalSpeed;
            float flyAmt = FlightAmount();
            float climb = Mathf.Atan2(Velocity.y, Mathf.Max(hs, 0.01f)) * Mathf.Rad2Deg;
            float targetPitch = flyAmt * Mathf.Clamp(90f - climb, 10f, 165f);
            if (Slamming) targetPitch = 0f;
            _pitch = ApexMath.Damp(_pitch, targetPitch, 6f, dt);
            float yawRate = ApexMath.WrapAngle(Yaw - _prevYaw) / Mathf.Max(dt, 1e-4f);
            _prevYaw = Yaw;
            float targetBank = Flying
                ? Mathf.Clamp(-yawRate * 22f * flyAmt, -55f, 55f)
                : Mathf.Clamp(-yawRate * 3f * Mathf.Clamp01(hs / SprintSpeed), -16f, 16f);
            _bank = ApexMath.Damp(_bank, targetBank, 5f, dt);
            // Pitch into the flying pose first, then roll about the travel direction (bank last).
            Quaternion local = Quaternion.AngleAxis(_bank, Vector3.forward) * Quaternion.AngleAxis(_pitch, Vector3.right);
            Vector3 pivot = Vector3.up * 1.0f;
            Visual.localRotation = local;
            Visual.localPosition = pivot - local * pivot;
        }

        private void Animate(float dt)
        {
            if (Avatar == null) return;
            float hs = HorizontalSpeed;
            float speedNorm = hs < WalkSpeed ? hs / WalkSpeed
                : (hs < RunSpeed ? 1f + (hs - WalkSpeed) / (RunSpeed - WalkSpeed) : 2f + Mathf.Clamp01((hs - RunSpeed) / (SprintSpeed - RunSpeed)));
            if (Grounded && hs > 0.05f) _phase += dt * Mathf.Min(2.6f, 0.9f + 0.11f * hs) * Mathf.PI * 2f;
            if (_phase > 1000f) _phase -= Mathf.PI * 200f;

            float flyAmt = FlightAmount();
            _flyBlend = ApexMath.Damp(_flyBlend, Flying ? flyAmt : 0f, 6f, dt);
            _hoverBlend = ApexMath.Damp(_hoverBlend, Flying ? 1f - flyAmt : 0f, 6f, dt);
            _airBlend = ApexMath.Damp(_airBlend, !Grounded && !Flying ? 1f : 0f, Slamming ? 20f : 10f, dt);

            float crouch = _landTimer > 0f ? _landImpact * Mathf.Sin(Mathf.Clamp01(_landTimer / LandTime) * Mathf.PI * 0.5f) : 0f;
            if (_lift == LiftPhase.Reach) crouch = Mathf.Max(crouch, 0.55f * Mathf.Clamp01(_liftT / LiftReachTime));
            else if (_lift == LiftPhase.Press) crouch = Mathf.Max(crouch, 0.55f * (1f - Mathf.Clamp01(_liftT / LiftPressTime * 1.6f)));
            if (Slamming) crouch = Mathf.Max(crouch, 0.35f);

            float liftTarget = 0f;
            if (_lift == LiftPhase.Press) liftTarget = Mathf.Clamp01(_liftT / LiftPressTime * 1.2f);
            else if (_lift == LiftPhase.Hold || _lift == LiftPhase.Windup) liftTarget = 1f;
            _liftBlend = ApexMath.Damp(_liftBlend, liftTarget, 14f, dt);
            _windupBlend = ApexMath.Damp(_windupBlend, _lift == LiftPhase.Windup ? 1f : 0f, 22f, dt);
            _castBlend = ApexMath.Damp(_castBlend, _castAnim > 0f || (_lift == LiftPhase.Follow) ? 1f : 0f, 24f, dt);
            if (_lift == LiftPhase.Follow) _castDirWorld = Vector3.Lerp(_castDirWorld, HeroForward + Vector3.down * 0.3f, dt * 6f);

            Transform root = Avatar.ModelRoot != null ? Avatar.ModelRoot : transform;
            Vector3 castRoot = Quaternion.Inverse(root.rotation) * _castDirWorld;
            Vector3 accel = (Velocity - _prevVelocity) / Mathf.Max(dt, 1e-4f);
            float lean = Grounded ? Mathf.Clamp(Vector3.Dot(accel, HeroForward) * 0.004f, -0.08f, 0.15f) + 0.08f * Mathf.Clamp01(hs / SprintSpeed) : 0f;

            var pose = new PoseInput
            {
                Phase = _phase,
                Speed = speedNorm,
                Fly = _flyBlend,
                Hover = _hoverBlend,
                Airborne = _airBlend,
                Crouch = crouch,
                LiftRight = _liftBlend,
                Windup = _windupBlend,
                Cast = _castBlend,
                CastDirRoot = castRoot,
                Lean = lean,
                Bank = _bank * Mathf.Deg2Rad * 0.5f,
                Fist = 1f,
                Time = Time.time,
                Heroic = Grounded && hs < 0.3f ? 1f : 0f,
            };
            Avatar.Animate(pose, dt, Velocity);

            float chargeTarget = 0.22f + (Boosting ? 0.45f : 0f) + (Flying ? 0.15f : 0f) + (_held != null ? 0.25f : 0f);
            _charge = Mathf.Max(chargeTarget, _charge - dt * 2.2f);
            Avatar.SetCharge(_charge);
        }

        private void Footfx(float dt)
        {
            var fx = Powers.Instance;
            if (fx == null) return;
            float hs = HorizontalSpeed;
            Vector3 p = transform.position;
            if (OnWater && (Grounded || (Flying && AltitudeAboveGround < 2.5f)) && (hs > 3f || Flying))
            {
                _sprayTimer -= dt;
                if (_sprayTimer <= 0f)
                {
                    _sprayTimer = 0.045f;
                    fx.Spray(new Vector3(p.x, WorldCollision.WaterSurface, p.z), Velocity, Mathf.Clamp01(hs / 60f));
                }
            }
            else if (Grounded && hs > 18f)
            {
                _footTimer -= dt;
                if (_footTimer <= 0f)
                {
                    _footTimer = 0.11f;
                    fx.Dust(p, 0.9f, false);
                }
            }
            else if (Flying && AltitudeAboveGround < 4f && hs > 40f)
            {
                _footTimer -= dt;
                if (_footTimer <= 0f)
                {
                    _footTimer = 0.08f;
                    fx.Dust(new Vector3(p.x, GroundHeight, p.z), 2.5f, false);
                }
            }
        }
    }
}
