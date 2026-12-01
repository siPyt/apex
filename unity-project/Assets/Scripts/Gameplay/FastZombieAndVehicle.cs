using UnityEngine;

namespace ApexSovereign.Gameplay
{
    public enum ZombieClass { Sprinter, Leaper, Brute }

    /// <summary>
    /// Fast sprinting, pouncing, and charging zombie horde AI that damages Sovereign.
    /// </summary>
    public class FastZombieAgent : MonoBehaviour
    {
        public ZombieClass zombieClass = ZombieClass.Sprinter;
        public float maxHp = 80f;
        public float sprintSpeed = 15f;
        public float attackDamage = 12f;
        public float attackRange = 2.4f;
        public float attackCooldown = 0.8f;

        private float _hp;
        private float _nextAttackTime;
        private Vector3 _knockbackVel;
        private SovereignHeroController _targetHero;

        private void Start()
        {
            _hp = maxHp;
            _targetHero = FindFirstObjectByType<SovereignHeroController>();
        }

        private void Update()
        {
            if (_targetHero == null || _hp <= 0f) return;

            if (_knockbackVel.sqrMagnitude > 0.5f)
            {
                transform.position += _knockbackVel * Time.deltaTime;
                _knockbackVel = Vector3.Lerp(_knockbackVel, Vector3.zero, Time.deltaTime * 5f);
                if (transform.position.y > 0f)
                    _knockbackVel.y -= 28f * Time.deltaTime;
                else
                    transform.position = new Vector3(transform.position.x, 0f, transform.position.z);
                return;
            }

            Vector3 toHero = _targetHero.transform.position - transform.position;
            Vector3 flatDir = Vector3.ProjectOnPlane(toHero, Vector3.up).normalized;
            transform.position += flatDir * (sprintSpeed * Time.deltaTime);
            if (flatDir.sqrMagnitude > 0.01f)
                transform.rotation = Quaternion.LookRotation(flatDir);

            if (toHero.magnitude <= attackRange && Time.time >= _nextAttackTime)
            {
                _nextAttackTime = Time.time + attackCooldown;
                _targetHero.ReceiveZombieHit(attackDamage);
            }
        }

        public void ApplySuperDamage(float dmg, Vector3 impulse)
        {
            _hp -= dmg;
            _knockbackVel = impulse;
            if (_hp <= 0f)
            {
                Destroy(gameObject, 0.15f);
            }
        }
    }

    /// <summary>
    /// Explodes in a high-impulse AoE fireball when hurled by Sovereign into zombies or streets.
    /// </summary>
    [RequireComponent(typeof(Rigidbody))]
    public class ThrowableCityVehicle : MonoBehaviour
    {
        public float blastRadius = 17.5f;
        public float peakBlastDamage = 420f;
        public LayerMask zombieMask;
        private bool _armed;

        public void ArmForImpactExplosion()
        {
            _armed = true;
        }

        private void OnCollisionEnter(Collision collision)
        {
            if (!_armed) return;
            _armed = false;

            Collider[] zombies = Physics.OverlapSphere(transform.position, blastRadius, zombieMask);
            foreach (var col in zombies)
            {
                float dist = Vector3.Distance(transform.position, col.transform.position);
                float falloff = Mathf.Clamp01(1f - dist / blastRadius);
                Vector3 dir = (col.transform.position - transform.position).normalized;
                col.GetComponent<FastZombieAgent>()?.ApplySuperDamage(
                    peakBlastDamage * Mathf.Max(0.25f, falloff),
                    dir * 40f + Vector3.up * 18f
                );
            }
        }
    }
}
