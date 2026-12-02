using UnityEngine;

namespace Apex
{
    /// <summary>
    /// Deterministic hashing and noise. World generation must give identical results on every
    /// device, so nothing here touches UnityEngine.Random or native noise.
    /// </summary>
    public static class ApexMath
    {
        public static uint Hash(uint x)
        {
            unchecked
            {
                x ^= x >> 16;
                x *= 0x7FEB352Du;
                x ^= x >> 15;
                x *= 0x846CA68Bu;
                x ^= x >> 16;
                return x;
            }
        }

        public static uint Hash(int a, int b)
        {
            unchecked { return Hash((uint)a * 0x9E3779B1u + Hash((uint)b ^ 0x85EBCA77u)); }
        }

        public static uint Hash(int a, int b, int c)
        {
            unchecked { return Hash(Hash(a, b) + (uint)c * 0xC2B2AE3Du); }
        }

        public static float Hash01(uint h) => (h & 0x00FFFFFFu) * (1f / 16777216f);
        public static float Hash01(int a, int b) => Hash01(Hash(a, b));
        public static float Hash01(int a, int b, int c) => Hash01(Hash(a, b, c));

        public static float Saturate(float v) => v < 0f ? 0f : (v > 1f ? 1f : v);
        public static float Lerp(float a, float b, float t) => a + (b - a) * t;
        public static float Clamp(float v, float lo, float hi) => v < lo ? lo : (v > hi ? hi : v);

        public static float SmoothStep(float e0, float e1, float x)
        {
            float t = Saturate((x - e0) / (e1 - e0));
            return t * t * (3f - 2f * t);
        }

        public static int FloorToInt(float v)
        {
            int i = (int)v;
            return v < i ? i - 1 : i;
        }

        public static int RoundToInt(float v) => FloorToInt(v + 0.5f);

        /// <summary>Smooth 2D value noise in [0, 1].</summary>
        public static float ValueNoise(float x, float z, int seed = 0)
        {
            int ix = FloorToInt(x), iz = FloorToInt(z);
            float fx = x - ix, fz = z - iz;
            float ux = fx * fx * (3f - 2f * fx);
            float uz = fz * fz * (3f - 2f * fz);
            float a = Hash01(ix, iz, seed);
            float b = Hash01(ix + 1, iz, seed);
            float c = Hash01(ix, iz + 1, seed);
            float d = Hash01(ix + 1, iz + 1, seed);
            return Lerp(Lerp(a, b, ux), Lerp(c, d, ux), uz);
        }

        public static float Fbm(float x, float z, int octaves, int seed = 0)
        {
            float sum = 0f, amp = 0.5f, norm = 0f;
            for (int i = 0; i < octaves; i++)
            {
                sum += amp * ValueNoise(x, z, seed + i * 131);
                norm += amp;
                x = x * 2.03f + 17.1f;
                z = z * 2.03f - 9.7f;
                amp *= 0.5f;
            }
            return sum / norm;
        }

        /// <summary>Ridged noise in [0, 1] used for mountain ranges.</summary>
        public static float Ridge(float x, float z, int octaves, int seed = 0)
        {
            float sum = 0f, amp = 0.5f, norm = 0f;
            for (int i = 0; i < octaves; i++)
            {
                float n = 1f - Mathf.Abs(ValueNoise(x, z, seed + i * 71) * 2f - 1f);
                sum += amp * n * n;
                norm += amp;
                x = x * 2.1f + 5.3f;
                z = z * 2.1f + 11.9f;
                amp *= 0.5f;
            }
            return sum / norm;
        }

        /// <summary>Rotates a vector around +Y. Positive angles turn +Z towards +X (clockwise seen from above).</summary>
        public static Vector3 RotY(Vector3 v, float radians)
        {
            float s = Mathf.Sin(radians), c = Mathf.Cos(radians);
            return new Vector3(v.x * c + v.z * s, v.y, -v.x * s + v.z * c);
        }

        /// <summary>Yaw (radians) whose forward vector is (dx, dz). Inverse of RotY applied to +Z.</summary>
        public static float YawOf(float dx, float dz) => Mathf.Atan2(dx, dz);

        public static float WrapAngle(float radians)
        {
            while (radians > Mathf.PI) radians -= Mathf.PI * 2f;
            while (radians < -Mathf.PI) radians += Mathf.PI * 2f;
            return radians;
        }

        public static float MoveTowardsAngle(float current, float target, float maxDelta)
        {
            float delta = WrapAngle(target - current);
            if (Mathf.Abs(delta) <= maxDelta) return target;
            return current + Mathf.Sign(delta) * maxDelta;
        }

        public static float Damp(float current, float target, float lambda, float dt)
        {
            return Lerp(current, target, 1f - Mathf.Exp(-lambda * dt));
        }

        public static Vector3 Damp(Vector3 current, Vector3 target, float lambda, float dt)
        {
            return Vector3.Lerp(current, target, 1f - Mathf.Exp(-lambda * dt));
        }
    }

    /// <summary>Small deterministic xorshift generator.</summary>
    public struct Rng
    {
        private uint _s;

        public Rng(uint seed)
        {
            _s = ApexMath.Hash(seed + 0x9E3779B9u);
            if (_s == 0) _s = 0x6C8E9CF5u;
        }

        public uint NextUInt()
        {
            _s ^= _s << 13;
            _s ^= _s >> 17;
            _s ^= _s << 5;
            return _s;
        }

        public float Next01() => (NextUInt() & 0x00FFFFFFu) * (1f / 16777216f);
        public float Range(float a, float b) => a + (b - a) * Next01();
        public int Range(int a, int bExclusive) => bExclusive <= a ? a : a + (int)(NextUInt() % (uint)(bExclusive - a));
        public bool Chance(float p) => Next01() < p;
        public T Pick<T>(T[] items) => items[Range(0, items.Length)];
    }
}
