using System.Collections;
using System.Collections.Generic;
using UnityEngine;

namespace ApexSovereign.Gameplay
{
    public enum OneHandLiftPhase { None, Reach, CleanAndPress, Hold, Windup, FollowThrough }

    /// <summary>
    /// APEX Flight, Supersonic Boost, Gritty Forked Chain Lightning & One-Handed Car Lift Controller.
    /// Targets Unity 6 (6000.6.11f1) (HDRP/URP, WebGL, Android, iOS).
    /// Calibrated to a true-to-life 6'2" (1.88 m) human frame.
    /// </summary>
    [RequireComponent(typeof(CharacterController))]
    public class SovereignHeroController : MonoBehaviour
    {
        public const float HeroHeightMeters = 1.88f; // 6'2"

        [Header("Scale & Movement (6'2\" = 1.88 m)")]
        public float groundSpeed = 16f;
        public float flightSpeed = 54f;
        public float supersonicBoostSpeed = 175f;
        public float ascendSpeed = 52f;
        public float gravity = -34f;

        [Header("Vitals")]
        public float maxHealth = 100f;
        public float health = 100f;
        public float maxShield = 100f;
        public float shield = 100f;
        public float wrath = 35f;

        [Header("Powers & One-Handed Car Lift")]
        public Transform rightHandPalmBone;
        public Material grittyLightningMaterial;
        public LayerMask vehicleMask;
        public LayerMask zombieMask;
        public float carGrabRadius = 18f;
        public float carThrowSpeed = 84f;

        private CharacterController _controller;
        private Animator _animator;
        private Vector3 _velocity;
        private bool _isFlying;
        private Rigidbody _heldCar;
        private OneHandLiftPhase _liftPhase = OneHandLiftPhase.None;
        private float _liftTimer;
        private Vector3 _carStartPos;
        private Quaternion _carStartRot;
        private Vector3 _rightHandIkTarget;
        private Quaternion _rightHandIkRot = Quaternion.identity;
        private float _rightHandIkWeight;
        private float _lastHitTime;

        private const float ReachDuration = 0.34f;
        private const float PressDuration = 0.62f;
        private const float WindupDuration = 0.24f;
        private const float FollowDuration = 0.34f;

        private void Awake()
        {
            _controller = GetComponent<CharacterController>();
            _animator = GetComponentInChildren<Animator>();

            // Lock capsule to realistic 6'2" (1.88 m) human proportions
            _controller.height = HeroHeightMeters;
            _controller.center = new Vector3(0f, HeroHeightMeters * 0.5f, 0f);
            _controller.radius = 0.34f;
        }

        private void Update()
        {
            HandleFlightToggle();
            HandleMovement();
            HandleSuperPowers();
            RegenerateBarrier();
            UpdateOneHandCarLift(Time.deltaTime);
        }

        private void HandleFlightToggle()
        {
            if (Input.GetKeyDown(KeyCode.F))
            {
                _isFlying = !_isFlying;
                if (_isFlying) _velocity.y = 16f;
            }
        }

        private void HandleMovement()
        {
            float h = Input.GetAxisRaw("Horizontal");
            float v = Input.GetAxisRaw("Vertical");
            bool boost = Input.GetKey(KeyCode.LeftShift);

            Transform cam = Camera.main != null ? Camera.main.transform : transform;
            Vector3 camFwd = Vector3.ProjectOnPlane(cam.forward, Vector3.up).normalized;
            Vector3 camRight = Vector3.ProjectOnPlane(cam.right, Vector3.up).normalized;
            Vector3 moveDir = (camFwd * v + camRight * h).normalized;

            float speed = _isFlying
                ? (boost ? supersonicBoostSpeed : flightSpeed)
                : (boost ? groundSpeed * 1.75f : groundSpeed);

            if (_liftPhase == OneHandLiftPhase.Reach || _liftPhase == OneHandLiftPhase.CleanAndPress)
                speed *= 0.2f;

            Vector3 horizontal = moveDir * speed;

            if (_isFlying)
            {
                float vertical = 0f;
                if (Input.GetKey(KeyCode.Space)) vertical += 1f;
                if (Input.GetKey(KeyCode.C)) vertical -= 1f;
                _velocity.y = Mathf.Lerp(_velocity.y, vertical * ascendSpeed, Time.deltaTime * 8f);
            }
            else
            {
                if (_controller.isGrounded && _velocity.y < 0f) _velocity.y = -2f;
                if (_controller.isGrounded && Input.GetKeyDown(KeyCode.Space)) _velocity.y = 15f;
                _velocity.y += gravity * Time.deltaTime;
            }

            _controller.Move((horizontal + Vector3.up * _velocity.y) * Time.deltaTime);

            bool lockFeet = _liftPhase == OneHandLiftPhase.Reach || _liftPhase == OneHandLiftPhase.CleanAndPress;
            if (!lockFeet && moveDir.sqrMagnitude > 0.01f)
            {
                transform.rotation = Quaternion.Slerp(
                    transform.rotation,
                    Quaternion.LookRotation(moveDir),
                    Time.deltaTime * 12f
                );
            }
        }

        private void HandleSuperPowers()
        {
            if (Input.GetMouseButtonDown(0))
            {
                if (_heldCar != null) RequestOneHandThrow();
                else FireChainLightning();
            }

            if (Input.GetKeyDown(KeyCode.E) || Input.GetMouseButtonDown(1))
            {
                if (_heldCar != null) RequestOneHandThrow();
                else TryGrabNearestCarOneHanded();
            }

            if (Input.GetKeyDown(KeyCode.Q)) TriggerThunderclap();
            if (Input.GetKeyDown(KeyCode.R) && wrath >= 100f) TriggerShazamSkyBolt();
        }

        private void FireChainLightning()
        {
            Vector3 origin = rightHandPalmBone != null
                ? rightHandPalmBone.position
                : transform.position + Vector3.up * 1.38f;
            Collider[] hits = Physics.OverlapSphere(transform.position, 44f, zombieMask);
            int chained = 0;
            Vector3 prev = origin;

            foreach (var col in hits)
            {
                if (chained >= 6) break;
                var zombie = col.GetComponent<FastZombieAgent>();
                if (zombie != null)
                {
                    Vector3 targetPt = zombie.transform.position + Vector3.up * 1.05f;
                    SpawnGrittyForkedLightning(prev, targetPt, chained == 0 ? 4 : 2);
                    Vector3 dir = (zombie.transform.position - transform.position).normalized;
                    zombie.ApplySuperDamage(chained == 0 ? 115f : 80f, dir * 18f + Vector3.up * 7.5f);
                    wrath = Mathf.Min(100f, wrath + 6f);
                    prev = targetPt;
                    chained++;
                }
            }

            if (chained == 0 && Camera.main != null)
            {
                SpawnGrittyForkedLightning(origin, origin + Camera.main.transform.forward * 40f, 3);
            }
        }

        private void TryGrabNearestCarOneHanded()
        {
            Collider[] cars = Physics.OverlapSphere(transform.position, carGrabRadius, vehicleMask);
            float best = float.MaxValue;
            foreach (var c in cars)
            {
                float d = Vector3.Distance(transform.position, c.transform.position);
                if (d < best && c.attachedRigidbody != null)
                {
                    best = d;
                    _heldCar = c.attachedRigidbody;
                }
            }

            if (_heldCar != null)
            {
                _heldCar.useGravity = false;
                _heldCar.detectCollisions = false;
                _heldCar.linearVelocity = Vector3.zero;
                _heldCar.angularVelocity = Vector3.zero;
                _carStartPos = _heldCar.position;
                _carStartRot = _heldCar.rotation;
                _liftPhase = OneHandLiftPhase.Reach;
                _liftTimer = 0f;

                Vector3 toCar = Vector3.ProjectOnPlane(_carStartPos - transform.position, Vector3.up);
                if (toCar.sqrMagnitude > 0.01f)
                    transform.rotation = Quaternion.LookRotation(toCar.normalized);

                SpawnGrittyForkedLightning(transform.position + Vector3.up * 1.0f, _carStartPos, 3);
            }
        }

        private void RequestOneHandThrow()
        {
            if (_heldCar == null) return;
            if (_liftPhase == OneHandLiftPhase.Hold ||
                (_liftPhase == OneHandLiftPhase.CleanAndPress && _liftTimer > PressDuration * 0.7f))
            {
                _liftPhase = OneHandLiftPhase.Windup;
                _liftTimer = 0f;
            }
        }

        private void UpdateOneHandCarLift(float dt)
        {
            if (_liftPhase == OneHandLiftPhase.None)
            {
                _rightHandIkWeight = Mathf.MoveTowards(_rightHandIkWeight, 0f, dt * 6f);
                return;
            }

            _liftTimer += dt;
            Vector3 right = transform.right;
            Vector3 fwd = transform.forward;

            // Right-shoulder-aligned one-arm press trajectory (6'2" frame: lockout palm at y = 2.08 m)
            Vector3 lowSillGrip = transform.position + right * 0.22f + fwd * 0.48f + Vector3.up * 0.88f;
            Vector3 overheadPalm = transform.position + right * 0.20f + Vector3.up * 2.08f;
            Vector3 cockedPalm = transform.position + right * 0.30f - fwd * 0.28f + Vector3.up * 1.96f;

            if (_heldCar == null)
            {
                if (_liftPhase == OneHandLiftPhase.FollowThrough && _liftTimer >= FollowDuration)
                    _liftPhase = OneHandLiftPhase.None;
                _rightHandIkWeight = Mathf.MoveTowards(_rightHandIkWeight, 0f, dt * 5f);
                return;
            }

            _rightHandIkWeight = Mathf.MoveTowards(_rightHandIkWeight, 1f, dt * 10f);
            Quaternion sidewaysRot = Quaternion.LookRotation(right, Vector3.up);
            Quaternion forwardRot = Quaternion.LookRotation(fwd, Vector3.up);

            if (_liftPhase == OneHandLiftPhase.Reach)
            {
                float t = Mathf.Clamp01(_liftTimer / ReachDuration);
                float smooth = Mathf.SmoothStep(0f, 1f, t);
                _rightHandIkTarget = lowSillGrip;
                _rightHandIkRot = Quaternion.LookRotation(fwd, Vector3.up);

                Vector3 catchCenter = lowSillGrip + fwd * 0.85f + Vector3.up * 0.44f;
                _heldCar.MovePosition(Vector3.Lerp(_carStartPos, catchCenter, smooth));
                _heldCar.MoveRotation(Quaternion.Slerp(_carStartRot, sidewaysRot, smooth));

                if (t >= 1f)
                {
                    _liftPhase = OneHandLiftPhase.CleanAndPress;
                    _liftTimer = 0f;
                }
            }
            else if (_liftPhase == OneHandLiftPhase.CleanAndPress)
            {
                float t = Mathf.Clamp01(_liftTimer / PressDuration);
                float lockout = Mathf.SmoothStep(0f, 1f, t);
                _rightHandIkTarget = Vector3.Lerp(lowSillGrip, overheadPalm, lockout);
                _rightHandIkRot = Quaternion.LookRotation(-right, Vector3.up);

                Quaternion carRot = Quaternion.Slerp(sidewaysRot, forwardRot, Mathf.SmoothStep(0.35f, 1f, t));
                Vector3 sillSlide = fwd * ((1f - lockout) * 0.85f);
                _heldCar.MovePosition(_rightHandIkTarget + carRot * new Vector3(0f, 0.46f, 0f) + sillSlide);
                _heldCar.MoveRotation(carRot);

                if (t >= 1f)
                {
                    _liftPhase = OneHandLiftPhase.Hold;
                    _liftTimer = 0f;
                }
            }
            else if (_liftPhase == OneHandLiftPhase.Hold)
            {
                float sway = Mathf.Sin(Time.time * 4.5f) * 0.015f;
                _rightHandIkTarget = overheadPalm + Vector3.up * sway;
                _rightHandIkRot = Quaternion.LookRotation(-right, Vector3.up);
                _heldCar.MovePosition(_rightHandIkTarget + forwardRot * new Vector3(0f, 0.46f, 0f));
                _heldCar.MoveRotation(forwardRot * Quaternion.Euler(sway * 80f, 0f, sway * 55f));
            }
            else if (_liftPhase == OneHandLiftPhase.Windup)
            {
                float w = Mathf.SmoothStep(0f, 1f, Mathf.Clamp01(_liftTimer / WindupDuration));
                _rightHandIkTarget = Vector3.Lerp(overheadPalm, cockedPalm, w);
                _rightHandIkRot = Quaternion.LookRotation(-right, Vector3.up);
                Quaternion cockRot = forwardRot * Quaternion.Euler(-12f * w, 0f, 0f);
                _heldCar.MovePosition(_rightHandIkTarget + cockRot * new Vector3(0f, 0.46f, 0f));
                _heldCar.MoveRotation(cockRot);

                if (_liftTimer >= WindupDuration)
                    ExecuteOneHandThrow();
            }
        }

        private void OnAnimatorIK(int layerIndex)
        {
            if (_animator == null || _rightHandIkWeight <= 0.001f) return;
            _animator.SetIKPositionWeight(AvatarIKGoal.RightHand, _rightHandIkWeight);
            _animator.SetIKRotationWeight(AvatarIKGoal.RightHand, _rightHandIkWeight);
            _animator.SetIKPosition(AvatarIKGoal.RightHand, _rightHandIkTarget);
            _animator.SetIKRotation(AvatarIKGoal.RightHand, _rightHandIkRot);
        }

        private void ExecuteOneHandThrow()
        {
            Rigidbody car = _heldCar;
            _heldCar = null;
            _liftPhase = OneHandLiftPhase.FollowThrough;
            _liftTimer = 0f;

            car.useGravity = true;
            car.detectCollisions = true;
            Vector3 aim = Camera.main != null ? Camera.main.transform.forward : transform.forward;
            car.linearVelocity = aim * carThrowSpeed;
            car.angularVelocity = transform.right * 4.2f + Vector3.up * 0.6f;

            var explosive = car.GetComponent<ThrowableCityVehicle>();
            if (explosive != null) explosive.ArmForImpactExplosion();
        }

        private void TriggerThunderclap()
        {
            Collider[] hits = Physics.OverlapSphere(transform.position, 28f, zombieMask);
            foreach (var col in hits)
            {
                Vector3 toZ = col.transform.position - transform.position;
                if (Vector3.Dot(transform.forward, toZ.normalized) > -0.1f)
                {
                    col.GetComponent<FastZombieAgent>()?.ApplySuperDamage(190f, toZ.normalized * 36f + Vector3.up * 14f);
                }
            }
        }

        private void TriggerShazamSkyBolt()
        {
            wrath = 0f;
            shield = maxShield;
            SpawnGrittyForkedLightning(transform.position + Vector3.up * 260f, transform.position, 8, 0.55f);
            Collider[] hits = Physics.OverlapSphere(transform.position, 42f, zombieMask);
            foreach (var col in hits)
            {
                Vector3 toZ = (col.transform.position - transform.position).normalized;
                col.GetComponent<FastZombieAgent>()?.ApplySuperDamage(950f, toZ * 48f + Vector3.up * 22f);
            }
        }

        /// <summary>
        /// Spawns a menacing fractal midpoint-displaced bolt + forked branches with high-voltage flicker.
        /// </summary>
        private void SpawnGrittyForkedLightning(Vector3 start, Vector3 end, int branches, float duration = 0.28f)
        {
            StartCoroutine(AnimateGrittyBoltRoutine(start, end, branches, duration));
        }

        private IEnumerator AnimateGrittyBoltRoutine(Vector3 start, Vector3 end, int branches, float duration)
        {
            var lines = new List<LineRenderer>();
            lines.Add(CreateBoltStrand(start, end, 0.14f, 0.05f));

            Vector3 mainDir = (end - start).normalized;
            float span = Vector3.Distance(start, end);
            for (int b = 0; b < branches; b++)
            {
                float t = Random.Range(0.2f, 0.78f);
                Vector3 forkStart = Vector3.Lerp(start, end, t);
                Vector3 forkDir = (mainDir + Random.insideUnitSphere * 0.85f).normalized;
                Vector3 forkEnd = forkStart + forkDir * (span * Random.Range(0.22f, 0.45f));
                lines.Add(CreateBoltStrand(forkStart, forkEnd, 0.07f, 0.01f));
            }

            float elapsed = 0f;
            bool restruck = false;
            while (elapsed < duration)
            {
                elapsed += Time.deltaTime;
                if (!restruck && elapsed > duration * 0.35f)
                {
                    restruck = true;
                    PopulateFractalPoints(lines[0], start, end);
                }
                bool visible = Random.value > 0.22f;
                foreach (var lr in lines)
                    if (lr != null) lr.enabled = visible;
                yield return null;
            }

            foreach (var lr in lines)
                if (lr != null) Destroy(lr.gameObject);
        }

        private LineRenderer CreateBoltStrand(Vector3 a, Vector3 b, float startW, float endW)
        {
            var go = new GameObject("GrittyLightningStrand");
            var lr = go.AddComponent<LineRenderer>();
            lr.startWidth = startW;
            lr.endWidth = endW;
            lr.startColor = new Color(0.92f, 0.95f, 1f, 1f);
            lr.endColor = new Color(0.22f, 0.32f, 1f, 0.9f);
            if (grittyLightningMaterial != null) lr.material = grittyLightningMaterial;
            PopulateFractalPoints(lr, a, b);
            return lr;
        }

        private static void PopulateFractalPoints(LineRenderer lr, Vector3 a, Vector3 b)
        {
            const int segments = 16;
            lr.positionCount = segments + 1;
            float jitter = Mathf.Min(1.8f, Vector3.Distance(a, b) * 0.09f);
            for (int i = 0; i <= segments; i++)
            {
                float t = i / (float)segments;
                Vector3 p = Vector3.Lerp(a, b, t);
                if (i > 0 && i < segments)
                    p += Random.insideUnitSphere * (jitter * Mathf.Sin(t * Mathf.PI));
                lr.SetPosition(i, p);
            }
        }

        public void ReceiveZombieHit(float rawDamage)
        {
            // APEX is 100% invulnerable to zombie attacks
            health = maxHealth;
            shield = maxShield;
            _lastHitTime = Time.time;
        }

        private void RegenerateBarrier()
        {
            if (Time.time - _lastHitTime > 3.2f && shield < maxShield)
            {
                shield = Mathf.Min(maxShield, shield + 14f * Time.deltaTime);
            }
        }
    }
}
