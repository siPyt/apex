using System.Collections.Generic;
using UnityEngine;

namespace Apex
{
    /// <summary>Animation drivers for <see cref="HumanoidPoser"/>. All angles in radians.</summary>
    public struct PoseInput
    {
        public float Phase;        // gait phase
        public float Speed;        // 0 idle, 1 walk, 2 run, 3 sprint
        public float Fly;          // superman flight (root is pitched by the controller)
        public float Hover;        // slow flight / hovering
        public float Airborne;     // jumping / falling
        public float Crouch;       // landing / slam crouch
        public float LiftRight;    // right arm overhead (one-hand car lift)
        public float Windup;       // throw wind-up
        public float Cast;         // right arm aimed at CastDirRoot
        public Vector3 CastDirRoot;
        public float Lean;         // extra spine pitch
        public float Bank;         // roll
        public float Fist;         // 0..1
        public float Time;
        public float Heroic;       // 0..1 wider, powerful idle stance
    }

    /// <summary>
    /// Rig-agnostic procedural animation: each limb segment is aimed at a target direction expressed
    /// in character space, so it works on any humanoid skeleton (T-pose or A-pose bind).
    /// </summary>
    public sealed class HumanoidPoser
    {
        public enum B
        {
            Hips, Spine, Spine1, Spine2, Neck, Head,
            LShoulder, LArm, LFore, LHand,
            RShoulder, RArm, RFore, RHand,
            LUpLeg, LLeg, LFoot, LToe,
            RUpLeg, RLeg, RFoot, RToe,
            Count,
        }

        private static readonly string[] Names =
        {
            "Hips", "Spine", "Spine1", "Spine2", "Neck", "Head",
            "LeftShoulder", "LeftArm", "LeftForeArm", "LeftHand",
            "RightShoulder", "RightArm", "RightForeArm", "RightHand",
            "LeftUpLeg", "LeftLeg", "LeftFoot", "LeftToeBase",
            "RightUpLeg", "RightLeg", "RightFoot", "RightToeBase",
        };

        private readonly Transform _root;
        private readonly Transform[] _t = new Transform[(int)B.Count];
        private readonly Quaternion[] _bindRel = new Quaternion[(int)B.Count];
        private readonly Vector3[] _bindDir = new Vector3[(int)B.Count];
        private Vector3 _hipsBindLocal;

        private struct Finger
        {
            public Transform T;
            public Quaternion BindRel;
            public Vector3 BindDir;
            public float Angle;
            public bool Left;
        }

        private readonly List<Finger> _fingers = new List<Finger>();
        private Vector3 _lPalm, _rPalm;

        public bool Valid { get; }
        public float LegLength { get; }

        public Transform this[B b] => _t[(int)b];

        public HumanoidPoser(Transform root, IDictionary<string, Transform> byName)
        {
            _root = root;
            for (int i = 0; i < Names.Length; i++) _t[i] = Find(byName, Names[i]);
            if (_t[(int)B.Spine2] == null) _t[(int)B.Spine2] = _t[(int)B.Spine1] ?? _t[(int)B.Spine];
            if (_t[(int)B.Spine1] == null) _t[(int)B.Spine1] = _t[(int)B.Spine];
            Valid = _t[(int)B.Hips] != null && _t[(int)B.Spine] != null && _t[(int)B.Head] != null
                && _t[(int)B.LArm] != null && _t[(int)B.LFore] != null && _t[(int)B.RArm] != null && _t[(int)B.RFore] != null
                && _t[(int)B.LUpLeg] != null && _t[(int)B.LLeg] != null && _t[(int)B.RUpLeg] != null && _t[(int)B.RLeg] != null;
            if (!Valid) return;

            Quaternion inv = Quaternion.Inverse(root.rotation);
            for (int i = 0; i < _t.Length; i++)
            {
                if (_t[i] == null) continue;
                _bindRel[i] = inv * _t[i].rotation;
                Transform child = ChildFor((B)i);
                Vector3 dir = child != null ? child.position - _t[i].position : Vector3.zero;
                if (dir.sqrMagnitude < 1e-8f) dir = i >= (int)B.LUpLeg ? (i == (int)B.LFoot || i == (int)B.RFoot || i == (int)B.LToe || i == (int)B.RToe ? root.forward : -root.up) : root.up;
                _bindDir[i] = (inv * dir).normalized;
            }
            _hipsBindLocal = _t[(int)B.Hips].localPosition;
            LegLength = Vector3.Distance(_t[(int)B.LUpLeg].position, _t[(int)B.LLeg].position)
                + (_t[(int)B.LFoot] != null ? Vector3.Distance(_t[(int)B.LLeg].position, _t[(int)B.LFoot].position) : 0.45f);

            CaptureFingers(byName, true);
            CaptureFingers(byName, false);
        }

        private static Transform Find(IDictionary<string, Transform> byName, string name)
        {
            if (byName.TryGetValue(name, out var t)) return t;
            foreach (var kv in byName)
            {
                string k = kv.Key;
                if (k.EndsWith(":" + name, System.StringComparison.Ordinal) || k.EndsWith("_" + name, System.StringComparison.Ordinal)) return kv.Value;
            }
            return null;
        }

        private Transform ChildFor(B b)
        {
            switch (b)
            {
                case B.Hips: return _t[(int)B.Spine];
                case B.Spine: return _t[(int)B.Spine1] != _t[(int)B.Spine] ? _t[(int)B.Spine1] : _t[(int)B.Neck];
                case B.Spine1: return _t[(int)B.Spine2] != _t[(int)B.Spine1] ? _t[(int)B.Spine2] : _t[(int)B.Neck];
                case B.Spine2: return _t[(int)B.Neck] ?? _t[(int)B.Head];
                case B.Neck: return _t[(int)B.Head];
                case B.LShoulder: return _t[(int)B.LArm];
                case B.LArm: return _t[(int)B.LFore];
                case B.LFore: return _t[(int)B.LHand];
                case B.RShoulder: return _t[(int)B.RArm];
                case B.RArm: return _t[(int)B.RFore];
                case B.RFore: return _t[(int)B.RHand];
                case B.LUpLeg: return _t[(int)B.LLeg];
                case B.LLeg: return _t[(int)B.LFoot];
                case B.LFoot: return _t[(int)B.LToe];
                case B.RUpLeg: return _t[(int)B.RLeg];
                case B.RLeg: return _t[(int)B.RFoot];
                case B.RFoot: return _t[(int)B.RToe];
                default: return null;
            }
        }

        private void CaptureFingers(IDictionary<string, Transform> byName, bool left)
        {
            string side = left ? "Left" : "Right";
            Transform hand = _t[(int)(left ? B.LHand : B.RHand)];
            if (hand == null) return;
            Transform index = Find(byName, side + "HandIndex1"), pinky = Find(byName, side + "HandPinky1"), middle = Find(byName, side + "HandMiddle1");
            if (index == null || pinky == null || middle == null) return;
            Quaternion inv = Quaternion.Inverse(_root.rotation);
            Vector3 f = (inv * (middle.position - hand.position)).normalized;
            Vector3 s = (inv * (index.position - pinky.position)).normalized;
            Vector3 palm = left ? Vector3.Cross(s, f).normalized : Vector3.Cross(f, s).normalized;
            if (left) _lPalm = palm;
            else _rPalm = palm;
            string[] fingers = { "Index", "Middle", "Ring", "Pinky", "Thumb" };
            foreach (string fn in fingers)
            {
                bool thumb = fn == "Thumb";
                for (int k = 1; k <= 3; k++)
                {
                    var t = Find(byName, side + "Hand" + fn + k);
                    var c = Find(byName, side + "Hand" + fn + (k + 1));
                    if (t == null) continue;
                    Vector3 dir = c != null ? (inv * (c.position - t.position)).normalized : f;
                    float angle = thumb ? (k == 1 ? 0.25f : 0.5f * k) : (k == 1 ? 1.25f : (k == 2 ? 2.6f : 3.5f));
                    _fingers.Add(new Finger { T = t, BindRel = inv * t.rotation, BindDir = dir, Angle = angle, Left = left });
                }
            }
        }

        // ------------------------------------------------------------------ helpers

        private static Vector3 Dir(float x, float y, float z) => new Vector3(x, y, z).normalized;

        private static Vector3 Blend(Vector3 a, Vector3 b, float t)
        {
            if (t <= 0f) return a;
            if (t >= 1f) return b;
            return Vector3.Slerp(a, b, t);
        }

        private static Quaternion Euler(float pitch, float yaw, float roll)
        {
            return Quaternion.AngleAxis(yaw * Mathf.Rad2Deg, Vector3.up) * Quaternion.AngleAxis(pitch * Mathf.Rad2Deg, Vector3.right) * Quaternion.AngleAxis(roll * Mathf.Rad2Deg, Vector3.forward);
        }

        private void SetOffset(B b, Quaternion frame)
        {
            var t = _t[(int)b];
            if (t == null) return;
            t.rotation = _root.rotation * frame * _bindRel[(int)b];
        }

        /// <summary>Aims bone b along targetRoot (character space); returns the bone's new frame for children.</summary>
        private Quaternion Aim(B b, Quaternion parentFrame, Vector3 targetRoot)
        {
            var t = _t[(int)b];
            if (t == null) return parentFrame;
            Vector3 current = parentFrame * _bindDir[(int)b];
            Quaternion delta = Quaternion.FromToRotation(current, targetRoot);
            Quaternion frame = delta * parentFrame;
            t.rotation = _root.rotation * frame * _bindRel[(int)b];
            return frame;
        }

        // ------------------------------------------------------------------ pose

        public void Apply(in PoseInput p)
        {
            if (!Valid) return;
            float s = Mathf.Clamp(p.Speed, 0f, 3f);
            float walk = Mathf.Clamp01(s);
            // Running mechanics blend in from a jog (speed 0.6) and are full by ~9 m/s, not only at sprint.
            float run = Mathf.Clamp01((s - 0.6f) / 1.0f);
            float stride = Mathf.Clamp01(s - 2f); // extra reach & drive when sprinting
            float sinP = Mathf.Sin(p.Phase), cosP = Mathf.Cos(p.Phase);
            float breath = Mathf.Sin(p.Time * 2.1f);
            float fly = Mathf.Clamp01(p.Fly), hover = Mathf.Clamp01(p.Hover) * (1f - fly), crouch = Mathf.Clamp01(p.Crouch), air = Mathf.Clamp01(p.Airborne) * (1f - fly) * (1f - hover);
            float ground = Mathf.Clamp01(1f - fly - hover - air);

            // ---- hips & spine ----
            float hipYaw = -sinP * 0.1f * walk * ground;
            float hipRoll = cosP * 0.04f * walk * ground;
            Quaternion fHips = Euler(0.04f * walk * ground, hipYaw, hipRoll + p.Bank * 0.3f);
            var hips = _t[(int)B.Hips];
            float bob = ground * (-Mathf.Abs(cosP) * 0.035f * (walk + run) + 0.01f * breath * (1f - walk));
            float drop = -crouch * LegLength * 0.42f - air * 0.05f;
            float parentScale = hips.parent != null ? Mathf.Max(hips.parent.lossyScale.y, 0.01f) : 1f;
            hips.localPosition = _hipsBindLocal + Vector3.up * ((bob + drop) / parentScale);
            SetOffset(B.Hips, fHips);

            float spinePitch = 0.03f + 0.06f * walk + 0.16f * run + 0.012f * breath + crouch * 0.42f + p.Lean + hover * 0.05f;
            float spineTwist = sinP * 0.14f * walk * ground;
            Quaternion fSpine = Euler(spinePitch * 0.35f, spineTwist * 0.4f, p.Bank * 0.25f) * fHips;
            Quaternion fSpine1 = Euler(spinePitch * 0.35f, spineTwist * 0.35f, p.Bank * 0.25f) * fSpine;
            Quaternion fChest = Euler(spinePitch * 0.3f, spineTwist * 0.25f, p.Bank * 0.2f) * fSpine1;
            SetOffset(B.Spine, fSpine);
            if (_t[(int)B.Spine1] != _t[(int)B.Spine]) SetOffset(B.Spine1, fSpine1);
            if (_t[(int)B.Spine2] != _t[(int)B.Spine1]) SetOffset(B.Spine2, fChest);
            Quaternion fNeck = Euler(-spinePitch * 0.35f - fly * 0.6f, -spineTwist * 0.4f, 0f) * fChest;
            SetOffset(B.Neck, fNeck);
            Quaternion fHead = Euler(-spinePitch * 0.35f - fly * 0.5f + 0.02f * breath, -spineTwist * 0.3f, -p.Bank * 0.2f) * fNeck;
            SetOffset(B.Head, fHead);

            // ---- legs (character space) ----
            // Natural gait: the thigh swings further forward than back; the knee folds hard during the forward
            // swing (heel tucks under the glute when running) and stays nearly straight, with a soft loading
            // bend, while the foot is planted and driving back.
            float thighCenter = Mathf.Lerp(0.06f * walk, 0.3f + 0.08f * stride, run);
            float thighAmp = Mathf.Lerp(0.36f * walk, 0.6f + 0.12f * stride, run);
            float kneeSwing = Mathf.Lerp(0.95f * walk, 1.85f + 0.3f * stride, run);
            float kneeStance = Mathf.Lerp(0.12f, 0.38f, run) * walk;
            for (int side = 0; side < 2; side++)
            {
                bool left = side == 0;
                float legPhase = left ? p.Phase : p.Phase + Mathf.PI;
                float a = thighCenter + thighAmp * Mathf.Sin(legPhase);
                // Swing = thigh travelling forward; peak flexion just after toe-off, straightening before strike.
                float swingFold = Mathf.Max(0f, Mathf.Cos(legPhase + 0.4f));
                float stanceLoad = Mathf.Max(0f, -Mathf.Cos(legPhase + 0.4f));
                float k = 0.06f + swingFold * swingFold * kneeSwing + stanceLoad * kneeStance;
                if (s < 0.05f) { a = 0f; k = 0.05f; }
                float spread = (left ? -1f : 1f) * (0.05f + p.Heroic * 0.04f * (1f - walk));
                // Crouch / airborne / flight / hover variants.
                float aC = 1.15f, kC = 2.05f;
                float aAir = left ? 0.55f : 0.2f, kAir = left ? 0.95f : 0.5f;
                float aFly = -0.12f + (left ? 0.05f : -0.05f), kFly = left ? 0.25f : 0.05f;
                float aHov = 0.12f + Mathf.Sin(p.Time * 1.3f + side) * 0.06f, kHov = 0.45f + (left ? 0.15f : 0f);
                a = a * ground + aAir * air + aFly * fly + aHov * hover;
                k = k * ground + kAir * air + kFly * fly + kHov * hover;
                a = Mathf.Lerp(a, aC, crouch);
                k = Mathf.Lerp(k, kC, crouch);
                Vector3 thigh = Dir(spread, -Mathf.Cos(a), Mathf.Sin(a));
                Vector3 shin = Dir(spread * 0.4f, -Mathf.Cos(a - k), Mathf.Sin(a - k));
                float footPitch = Mathf.Lerp(0.35f + Mathf.Max(0f, a - k) * 0.5f, 1.25f, fly);
                Vector3 foot = Dir(spread * 0.3f, -Mathf.Cos(footPitch + (a - k)), Mathf.Sin(footPitch + (a - k)) + 0.2f);
                Quaternion fUp = Aim(left ? B.LUpLeg : B.RUpLeg, fHips, thigh);
                Quaternion fLeg = Aim(left ? B.LLeg : B.RLeg, fUp, shin);
                Quaternion fFoot = Aim(left ? B.LFoot : B.RFoot, fLeg, foot);
                if (_t[(int)(left ? B.LToe : B.RToe)] != null) SetOffset(left ? B.LToe : B.RToe, fFoot);
            }

            // ---- arms (chest space, then right-arm overrides in character space) ----
            // Contra-lateral swing with a forward bias; elbows lock near 90° when running and close further on the
            // forward swing instead of flailing straight-armed.
            float Bw = Mathf.Lerp(0.34f * walk, 0.62f + 0.15f * stride, run);
            float elbowRun = Mathf.Lerp(0.3f + 0.2f * walk, 1.5f, run);
            for (int side = 0; side < 2; side++)
            {
                bool left = side == 0;
                float x = left ? -1f : 1f;
                float sw = -sinP * Bw * (left ? 1f : -1f) + 0.12f * run;
                if (s < 0.05f) sw = 0.03f * breath;
                float elbow = elbowRun + Mathf.Max(0f, sw) * 0.35f * run;
                float outward = 0.15f + p.Heroic * 0.17f * (1f - walk);
                Vector3 upper = Dir(x * outward, -Mathf.Cos(sw), Mathf.Sin(sw));
                Vector3 fore = Dir(x * outward * 0.5f, -Mathf.Cos(sw + elbow), Mathf.Sin(sw + elbow));
                Vector3 upperC = fChest * upper;
                Vector3 foreC = fChest * fore;
                // Flight: right fist forward (superman), left arm tucked back along the body.
                Vector3 upperFly = left ? Dir(-0.28f, -0.9f, -0.2f) : Dir(0.12f, 0.22f, 1f);
                Vector3 foreFly = left ? Dir(-0.2f, -0.95f, -0.1f) : Dir(0.06f, 0.18f, 1f);
                Vector3 upperHover = Dir(x * 0.6f, -0.72f, 0.18f);
                Vector3 foreHover = Dir(x * 0.45f, -0.8f, 0.4f);
                Vector3 upperAir = Dir(x * 0.55f, -0.4f, 0.3f);
                Vector3 foreAir = Dir(x * 0.4f, -0.2f, 0.6f);
                Vector3 upperCrouch = Dir(x * 0.22f, -0.72f, 0.62f);
                Vector3 foreCrouch = Dir(x * 0.08f, -0.75f, 0.62f);
                upperC = Blend(upperC, upperAir, air);
                foreC = Blend(foreC, foreAir, air);
                upperC = Blend(upperC, upperHover, hover);
                foreC = Blend(foreC, foreHover, hover);
                upperC = Blend(upperC, upperFly, fly);
                foreC = Blend(foreC, foreFly, fly);
                upperC = Blend(upperC, upperCrouch, crouch);
                foreC = Blend(foreC, foreCrouch, crouch);
                if (!left)
                {
                    upperC = Blend(upperC, Dir(0.14f, 0.97f, 0.12f), p.LiftRight);
                    foreC = Blend(foreC, Dir(0.05f, 1f, 0.05f), p.LiftRight);
                    upperC = Blend(upperC, Dir(0.38f, 0.72f, -0.58f), p.Windup);
                    foreC = Blend(foreC, Dir(0.2f, 0.88f, -0.42f), p.Windup);
                    if (p.Cast > 0f && p.CastDirRoot.sqrMagnitude > 0.01f)
                    {
                        upperC = Blend(upperC, p.CastDirRoot.normalized, p.Cast);
                        foreC = Blend(foreC, p.CastDirRoot.normalized, p.Cast);
                    }
                }
                else
                {
                    // Balance arm while lifting a car overhead.
                    upperC = Blend(upperC, Dir(-0.75f, -0.5f, 0.3f), p.LiftRight * 0.8f);
                    foreC = Blend(foreC, Dir(-0.6f, -0.3f, 0.65f), p.LiftRight * 0.8f);
                }
                Quaternion fSh = Euler(0f, 0f, (left ? -1f : 1f) * (p.LiftRight * (left ? 0f : 0.15f))) * fChest;
                if (_t[(int)(left ? B.LShoulder : B.RShoulder)] != null) SetOffset(left ? B.LShoulder : B.RShoulder, fSh);
                Quaternion fArm = Aim(left ? B.LArm : B.RArm, fSh, upperC);
                Quaternion fFore = Aim(left ? B.LFore : B.RFore, fArm, foreC);
                SetOffset(left ? B.LHand : B.RHand, fFore);
                FingersFor(left, fFore, p.Fist * (left || p.LiftRight < 0.5f ? 1f : 0.2f));
            }
        }

        private void FingersFor(bool left, Quaternion handFrame, float fist)
        {
            if (_fingers.Count == 0) return;
            Vector3 palm = left ? _lPalm : _rPalm;
            for (int i = 0; i < _fingers.Count; i++)
            {
                var f = _fingers[i];
                if (f.Left != left || f.T == null) continue;
                float ang = f.Angle * fist;
                Vector3 target = Mathf.Cos(ang) * f.BindDir + Mathf.Sin(ang) * palm;
                Quaternion curl = Quaternion.FromToRotation(f.BindDir, target.normalized);
                f.T.rotation = _root.rotation * handFrame * curl * f.BindRel;
            }
        }

        public Vector3 BonePosition(B b) => _t[(int)b] != null ? _t[(int)b].position : _root.position;
    }
}
