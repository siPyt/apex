using UnityEngine;

namespace ApexSovereign.Gameplay
{
    /// <summary>
    /// Black Adam / Sovereign Flight, Supersonic Boost, Chain Lightning, Car Throw & Sky-Bolt Controller
    /// Compatible with Unity 2022.3.26f1 LTS (WebGL, Android, iOS).
    /// </summary>
    [RequireComponent(typeof(CharacterController))]
    public class SovereignHeroController : MonoBehaviour
    {
        [Header("Movement & Supersonic Flight")]
        public float groundSpeed = 15.5f;
        public float flightSpeed = 32f;
        public float supersonicBoostSpeed = 62f;
        public float ascendSpeed = 22f;
        public float gravity = -30f;

        [Header("Vitals & Kahndaq Barrier")]
        public float maxHealth = 100f;
        public float health = 100f;
        public float maxShield = 100f;
        public float shield = 100f;
        public float wrath = 35f;

        [Header("Powers & Car Telekinesis")]
        public Transform overheadCarAnchor;
        public LayerMask vehicleMask;
        public LayerMask zombieMask;
        public float carGrabRadius = 12.5f;
        public float carThrowSpeed = 68f;

        private CharacterController _controller;
        private Vector3 _velocity;
        private bool _isFlying;
        private Rigidbody _heldCar;
        private float _lastHitTime;

        private void Awake()
        {
            _controller = GetComponent<CharacterController>();
        }

        private void Update()
        {
            HandleFlightToggle();
            HandleMovement();
            HandleSuperPowers();
            RegenerateBarrier();
            UpdateHeldVehicle();
        }

        private void HandleFlightToggle()
        {
            if (Input.GetKeyDown(KeyCode.F))
            {
                _isFlying = !_isFlying;
                if (_isFlying) _velocity.y = 12f;
            }
        }

        private void HandleMovement()
        {
            float h = Input.GetAxisRaw("Horizontal");
            float v = Input.GetAxisRaw("Vertical");
            bool boost = Input.GetKey(KeyCode.LeftShift);

            Vector3 camFwd = Vector3.ProjectOnPlane(Camera.main.transform.forward, Vector3.up).normalized;
            Vector3 camRight = Vector3.ProjectOnPlane(Camera.main.transform.right, Vector3.up).normalized;
            Vector3 moveDir = (camFwd * v + camRight * h).normalized;

            float speed = _isFlying
                ? (boost ? supersonicBoostSpeed : flightSpeed)
                : (boost ? groundSpeed * 1.6f : groundSpeed);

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
                if (_controller.isGrounded && Input.GetKeyDown(KeyCode.Space)) _velocity.y = 14f;
                _velocity.y += gravity * Time.deltaTime;
            }

            _controller.Move((horizontal + Vector3.up * _velocity.y) * Time.deltaTime);

            if (moveDir.sqrMagnitude > 0.01f)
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
                if (_heldCar != null) ThrowHeldCar();
                else FireChainLightning();
            }

            if (Input.GetKeyDown(KeyCode.E))
            {
                if (_heldCar != null) ThrowHeldCar();
                else TryGrabNearestCar();
            }

            if (Input.GetKeyDown(KeyCode.Q)) TriggerThunderclap();
            if (Input.GetKeyDown(KeyCode.R) && wrath >= 100f) TriggerShazamSkyBolt();
        }

        private void FireChainLightning()
        {
            Collider[] hits = Physics.OverlapSphere(transform.position, 32f, zombieMask);
            int chained = 0;
            foreach (var col in hits)
            {
                if (chained >= 5) break;
                var zombie = col.GetComponent<FastZombieAgent>();
                if (zombie != null)
                {
                    Vector3 dir = (zombie.transform.position - transform.position).normalized;
                    zombie.ApplySuperDamage(chained == 0 ? 80f : 55f, dir * 16f + Vector3.up * 6f);
                    wrath = Mathf.Min(100f, wrath + 6f);
                    chained++;
                }
            }
        }

        private void TryGrabNearestCar()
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
            }
        }

        private void UpdateHeldVehicle()
        {
            if (_heldCar == null) return;
            Vector3 anchor = overheadCarAnchor != null
                ? overheadCarAnchor.position
                : transform.position + Vector3.up * 3.8f;
            _heldCar.MovePosition(Vector3.Lerp(_heldCar.position, anchor, Time.deltaTime * 18f));
        }

        private void ThrowHeldCar()
        {
            Rigidbody car = _heldCar;
            _heldCar = null;
            car.useGravity = true;
            car.detectCollisions = true;
            car.velocity = Camera.main.transform.forward * carThrowSpeed;
            car.angularVelocity = new Vector3(4f, 3f, 5f);
            var explosive = car.GetComponent<ThrowableCityVehicle>();
            if (explosive != null) explosive.ArmForImpactExplosion();
        }

        private void TriggerThunderclap()
        {
            Collider[] hits = Physics.OverlapSphere(transform.position, 22f, zombieMask);
            foreach (var col in hits)
            {
                Vector3 toZ = col.transform.position - transform.position;
                if (Vector3.Dot(transform.forward, toZ.normalized) > -0.1f)
                {
                    col.GetComponent<FastZombieAgent>()?.ApplySuperDamage(135f, toZ.normalized * 32f + Vector3.up * 12f);
                }
            }
        }

        private void TriggerShazamSkyBolt()
        {
            wrath = 0f;
            shield = maxShield;
            Collider[] hits = Physics.OverlapSphere(transform.position, 32f, zombieMask);
            foreach (var col in hits)
            {
                Vector3 toZ = (col.transform.position - transform.position).normalized;
                col.GetComponent<FastZombieAgent>()?.ApplySuperDamage(750f, toZ * 45f + Vector3.up * 22f);
            }
        }

        public void ReceiveZombieHit(float rawDamage)
        {
            // Black Adam is 100% invulnerable to zombie attacks!
            health = maxHealth;
            shield = maxShield;
        }

        private void RegenerateBarrier()
        {
            if (Time.time - _lastHitTime > 3f && health > 0f)
            {
                shield = Mathf.Min(maxShield, shield + 14f * Time.deltaTime);
            }
        }
    }
}
