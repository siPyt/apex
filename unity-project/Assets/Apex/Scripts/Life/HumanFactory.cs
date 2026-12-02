using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;

namespace Apex
{
    /// <summary>
    /// Procedural low-poly skinned humans (pedestrians, hero fallback). Bones use Mixamo/RPM names
    /// so <see cref="HumanoidPoser"/> animates them exactly like the hero. Meshes are cached per
    /// outfit variant and shared; each instance only owns its bone hierarchy.
    /// </summary>
    public static class HumanFactory
    {
        public struct Spec
        {
            public float Build;      // 0 slim .. 1 heavy
            public bool Female;
            public int Outfit;       // see OutfitKind
            public int HairStyle;    // 0 short, 1 buzz/bald, 2 long, 3 cap
            public Color32 Skin, Top, Bottom, Shoes, Hair, Accent;
            public int Key;
        }

        public static class OutfitKind
        {
            public const int TeeJeans = 0;
            public const int TankShorts = 1;
            public const int Suit = 2;
            public const int Dress = 3;
            public const int Hoodie = 4;
            public const int Swim = 5;
            public const int Hero = 6;
            public const int Count = 7;
        }

        public sealed class Body
        {
            public Transform Root;
            public Dictionary<string, Transform> Bones;
            public SkinnedMeshRenderer Renderer;
        }

        private static readonly string[] BoneNames =
        {
            "Hips", "Spine", "Spine1", "Spine2", "Neck", "Head",
            "LeftShoulder", "LeftArm", "LeftForeArm", "LeftHand",
            "RightShoulder", "RightArm", "RightForeArm", "RightHand",
            "LeftUpLeg", "LeftLeg", "LeftFoot", "LeftToeBase",
            "RightUpLeg", "RightLeg", "RightFoot", "RightToeBase",
        };

        private static readonly int[] Parents =
        {
            -1, 0, 1, 2, 3, 4,
            3, 6, 7, 8,
            3, 10, 11, 12,
            0, 14, 15, 16,
            0, 18, 19, 20,
        };

        private const int Hips = 0, Spine = 1, Spine1 = 2, Spine2 = 3, Neck = 4, Head = 5;
        private const int LSh = 6, LArm = 7, LFore = 8, LHand = 9, RSh = 10, RArm = 11, RFore = 12, RHand = 13;
        private const int LUp = 14, LLeg = 15, LFoot = 16, LToe = 17, RUp = 18, RLeg = 19, RFoot = 20, RToe = 21;

        // Bind pose (metres, 1.75 m tall, facing +Z, arms relaxed down).
        private static Vector3[] BindPositions(bool female)
        {
            float sh = female ? 0.165f : 0.185f;
            float hip = female ? 0.095f : 0.09f;
            return new[]
            {
                new Vector3(0f, 0.96f, 0f),         // Hips
                new Vector3(0f, 1.05f, -0.005f),    // Spine
                new Vector3(0f, 1.16f, -0.01f),     // Spine1
                new Vector3(0f, 1.28f, -0.012f),    // Spine2
                new Vector3(0f, 1.47f, -0.01f),     // Neck
                new Vector3(0f, 1.56f, 0f),         // Head
                new Vector3(-0.035f, 1.43f, -0.01f), // LeftShoulder
                new Vector3(-sh, 1.42f, -0.015f),   // LeftArm
                new Vector3(-sh - 0.025f, 1.14f, -0.03f), // LeftForeArm
                new Vector3(-sh - 0.035f, 0.89f, 0.0f),   // LeftHand
                new Vector3(0.035f, 1.43f, -0.01f),
                new Vector3(sh, 1.42f, -0.015f),
                new Vector3(sh + 0.025f, 1.14f, -0.03f),
                new Vector3(sh + 0.035f, 0.89f, 0.0f),
                new Vector3(-hip, 0.92f, 0f),        // LeftUpLeg
                new Vector3(-hip - 0.005f, 0.5f, 0.012f), // LeftLeg
                new Vector3(-hip - 0.01f, 0.085f, -0.02f), // LeftFoot
                new Vector3(-hip - 0.012f, 0.02f, 0.12f),  // LeftToeBase
                new Vector3(hip, 0.92f, 0f),
                new Vector3(hip + 0.005f, 0.5f, 0.012f),
                new Vector3(hip + 0.01f, 0.085f, -0.02f),
                new Vector3(hip + 0.012f, 0.02f, 0.12f),
            };
        }

        public static readonly Spec Hero = new Spec
        {
            Build = 0.85f,
            Female = false,
            Outfit = OutfitKind.Hero,
            HairStyle = 0,
            Skin = MeshBuilder.Rgba(0.62f, 0.45f, 0.36f, 0.35f),
            Top = MeshBuilder.Rgba(0.035f, 0.038f, 0.048f, 0.75f),
            Bottom = MeshBuilder.Rgba(0.03f, 0.032f, 0.04f, 0.7f),
            Shoes = MeshBuilder.Rgba(0.02f, 0.02f, 0.025f, 0.6f),
            Hair = MeshBuilder.Rgba(0.04f, 0.035f, 0.03f, 0.3f),
            Accent = MeshBuilder.Rgba(0.15f, 0.75f, 1f, 1f),
            Key = -1,
        };

        private static readonly Color32[] SkinTones =
        {
            MeshBuilder.Rgba(0.93f, 0.76f, 0.64f, 0.32f), MeshBuilder.Rgba(0.85f, 0.64f, 0.5f, 0.32f), MeshBuilder.Rgba(0.73f, 0.52f, 0.38f, 0.34f),
            MeshBuilder.Rgba(0.58f, 0.4f, 0.28f, 0.34f), MeshBuilder.Rgba(0.42f, 0.28f, 0.19f, 0.36f), MeshBuilder.Rgba(0.3f, 0.2f, 0.14f, 0.36f),
        };

        private static readonly Color32[] HairTones =
        {
            MeshBuilder.Rgba(0.03f, 0.025f, 0.02f, 0.35f), MeshBuilder.Rgba(0.12f, 0.07f, 0.04f, 0.35f), MeshBuilder.Rgba(0.3f, 0.18f, 0.08f, 0.35f),
            MeshBuilder.Rgba(0.62f, 0.48f, 0.28f, 0.35f), MeshBuilder.Rgba(0.45f, 0.44f, 0.42f, 0.3f), MeshBuilder.Rgba(0.05f, 0.04f, 0.035f, 0.35f),
        };

        private static readonly Color32[] Tops =
        {
            MeshBuilder.Rgba(0.92f, 0.92f, 0.9f, 0.15f), MeshBuilder.Rgba(0.05f, 0.05f, 0.06f, 0.15f), MeshBuilder.Rgba(0.75f, 0.12f, 0.16f, 0.15f),
            MeshBuilder.Rgba(0.1f, 0.25f, 0.55f, 0.15f), MeshBuilder.Rgba(0.95f, 0.55f, 0.65f, 0.15f), MeshBuilder.Rgba(0.12f, 0.55f, 0.55f, 0.15f),
            MeshBuilder.Rgba(0.95f, 0.75f, 0.2f, 0.15f), MeshBuilder.Rgba(0.35f, 0.4f, 0.25f, 0.15f), MeshBuilder.Rgba(0.6f, 0.62f, 0.66f, 0.15f),
            MeshBuilder.Rgba(0.98f, 0.45f, 0.18f, 0.15f), MeshBuilder.Rgba(0.45f, 0.2f, 0.55f, 0.15f), MeshBuilder.Rgba(0.82f, 0.86f, 0.95f, 0.15f),
        };

        private static readonly Color32[] Bottoms =
        {
            MeshBuilder.Rgba(0.12f, 0.17f, 0.3f, 0.12f), MeshBuilder.Rgba(0.2f, 0.27f, 0.42f, 0.12f), MeshBuilder.Rgba(0.06f, 0.06f, 0.07f, 0.15f),
            MeshBuilder.Rgba(0.75f, 0.68f, 0.52f, 0.12f), MeshBuilder.Rgba(0.35f, 0.36f, 0.38f, 0.12f), MeshBuilder.Rgba(0.92f, 0.9f, 0.86f, 0.12f),
            MeshBuilder.Rgba(0.28f, 0.33f, 0.22f, 0.12f),
        };

        private static readonly Color32[] Shoes =
        {
            MeshBuilder.Rgba(0.95f, 0.95f, 0.95f, 0.3f), MeshBuilder.Rgba(0.04f, 0.04f, 0.045f, 0.45f), MeshBuilder.Rgba(0.35f, 0.22f, 0.12f, 0.4f),
            MeshBuilder.Rgba(0.6f, 0.6f, 0.62f, 0.3f),
        };

        /// <summary>Random civilian outfit suited to the district.</summary>
        public static Spec RandomCivilian(ref Rng rng, Zone zone)
        {
            var s = new Spec
            {
                Female = rng.Next01() < 0.5f,
                Build = rng.Next01() * rng.Next01(),
                Skin = rng.Pick(SkinTones),
                Hair = rng.Pick(HairTones),
                Top = rng.Pick(Tops),
                Bottom = rng.Pick(Bottoms),
                Shoes = rng.Pick(Shoes),
                Accent = rng.Pick(Tops),
            };
            float r = rng.Next01();
            switch (zone)
            {
                case Zone.Beach:
                case Zone.Resort:
                case Zone.Keys:
                    s.Outfit = r < 0.35f ? OutfitKind.Swim : (r < 0.8f ? OutfitKind.TankShorts : OutfitKind.TeeJeans);
                    break;
                case Zone.Downtown:
                case Zone.Midtown:
                    s.Outfit = r < 0.35f ? OutfitKind.Suit : (r < 0.55f && s.Female ? OutfitKind.Dress : (r < 0.8f ? OutfitKind.TeeJeans : OutfitKind.Hoodie));
                    break;
                default:
                    s.Outfit = r < 0.45f ? OutfitKind.TeeJeans : (r < 0.7f ? OutfitKind.TankShorts : (r < 0.85f && s.Female ? OutfitKind.Dress : OutfitKind.Hoodie));
                    break;
            }
            if (s.Outfit == OutfitKind.Suit)
            {
                s.Top = rng.Next01() < 0.5f ? MeshBuilder.Rgba(0.08f, 0.09f, 0.12f, 0.2f) : MeshBuilder.Rgba(0.28f, 0.29f, 0.31f, 0.2f);
                s.Bottom = s.Top;
                s.Shoes = MeshBuilder.Rgba(0.03f, 0.03f, 0.035f, 0.6f);
                s.Accent = MeshBuilder.Rgba(0.92f, 0.92f, 0.9f, 0.2f);
            }
            s.HairStyle = s.Female ? (rng.Next01() < 0.8f ? 2 : 0) : (rng.Next01() < 0.55f ? 0 : (rng.Next01() < 0.5f ? 1 : 3));
            // Variant key: limits unique meshes (they are shared between pedestrians).
            s.Key = (((s.Female ? 1 : 0) * OutfitKind.Count + s.Outfit) * 4 + s.HairStyle) * 3 + Mathf.Min(2, (int)(s.Build * 3f));
            s.Key = s.Key * 977 + ColorKey(s.Skin) * 31 + ColorKey(s.Top) * 7 + ColorKey(s.Bottom);
            return s;
        }

        private static int ColorKey(Color32 c) => (c.r * 7 + c.g * 3 + c.b) & 0xFFFF;

        private static readonly Dictionary<int, Mesh> MeshCache = new Dictionary<int, Mesh>();

        public static int CachedMeshCount => MeshCache.Count;

        public static Body Build(Spec spec, Transform parent, Material material)
        {
            var bind = BindPositions(spec.Female);
            var root = new GameObject("Human").transform;
            root.SetParent(parent, false);
            var bones = new Transform[BoneNames.Length];
            var dict = new Dictionary<string, Transform>(BoneNames.Length);
            for (int i = 0; i < bones.Length; i++)
            {
                var t = new GameObject(BoneNames[i]).transform;
                int p = Parents[i];
                t.SetParent(p >= 0 ? bones[p] : root, false);
                t.localPosition = p >= 0 ? bind[i] - bind[p] : bind[i];
                t.localRotation = Quaternion.identity;
                bones[i] = t;
                dict[BoneNames[i]] = t;
            }

            if (spec.Key == 0 || !MeshCache.TryGetValue(spec.Key, out var mesh) || mesh == null)
            {
                mesh = BuildMesh(spec, bind);
                if (spec.Key != 0) MeshCache[spec.Key] = mesh;
            }

            var go = new GameObject("Body");
            go.transform.SetParent(root, false);
            var smr = go.AddComponent<SkinnedMeshRenderer>();
            smr.bones = bones;
            smr.rootBone = bones[Hips];
            smr.sharedMesh = mesh;
            smr.sharedMaterial = material;
            smr.quality = SkinQuality.Bone1;
            smr.localBounds = new Bounds(new Vector3(0f, -0.1f, 0f), new Vector3(2.2f, 2.4f, 2.2f));
            smr.shadowCastingMode = ShadowCastingMode.On;
            smr.receiveShadows = true;
            return new Body { Root = root, Bones = dict, Renderer = smr };
        }

        // ------------------------------------------------------------------ mesh

        private static void Limb(MeshBuilder mb, int bone, Vector3 a, Vector3 b, float ra, float rb, Color32 color, int segs)
        {
            mb.CurrentBone = bone;
            mb.Color = color;
            var pts = new[] { a, Vector3.Lerp(a, b, 0.5f), b };
            var rad = new[] { ra, (ra + rb) * 0.52f, rb };
            mb.Tube(pts, rad, segs);
            mb.Ellipsoid(b, Vector3.one * rb, segs, 4);
        }

        private static void Blob(MeshBuilder mb, int bone, Vector3 c, Vector3 r, Color32 color, int lon, int lat)
        {
            mb.CurrentBone = bone;
            mb.Color = color;
            mb.Ellipsoid(c, r, lon, lat);
        }

        private static Mesh BuildMesh(Spec s, Vector3[] j)
        {
            var mb = new MeshBuilder(2600, true);
            mb.Param = Vector2.zero;
            float w = 1f + s.Build * 0.28f;
            bool female = s.Female;
            int o = s.Outfit;
            bool hero = o == OutfitKind.Hero;
            Color32 skin = s.Skin, top = s.Top, bottom = s.Bottom;
            bool bareArms = o == OutfitKind.TankShorts || o == OutfitKind.Swim || o == OutfitKind.Dress;
            bool shortSleeves = o == OutfitKind.TeeJeans;
            bool bareLegs = o == OutfitKind.TankShorts || o == OutfitKind.Swim || o == OutfitKind.Dress;
            bool shorts = o == OutfitKind.TankShorts || o == OutfitKind.Swim;
            Color32 torso = o == OutfitKind.Swim ? (female ? s.Accent : skin) : top;
            Color32 legColor = bareLegs ? skin : bottom;

            // ---- torso ----
            Blob(mb, Hips, new Vector3(0f, 0.95f, -0.005f), new Vector3((female ? 0.165f : 0.155f) * w, 0.11f, 0.105f * w), o == OutfitKind.Dress ? top : (o == OutfitKind.Swim ? s.Accent : bottom), 12, 6);
            Blob(mb, Spine, new Vector3(0f, 1.08f, 0f), new Vector3((female ? 0.135f : 0.15f) * w, 0.11f, 0.1f * w * (1f + s.Build * 0.25f)), torso, 12, 6);
            float chestW = female ? 0.165f : 0.19f;
            Blob(mb, Spine2, new Vector3(0f, 1.29f, -0.005f), new Vector3(chestW * w, 0.165f, 0.112f * w), torso, 14, 8);
            if (female)
            {
                Color32 bust = o == OutfitKind.Swim ? s.Accent : torso;
                Blob(mb, Spine2, new Vector3(-0.06f, 1.3f, 0.07f), new Vector3(0.06f, 0.055f, 0.05f), bust, 8, 5);
                Blob(mb, Spine2, new Vector3(0.06f, 1.3f, 0.07f), new Vector3(0.06f, 0.055f, 0.05f), bust, 8, 5);
            }
            // Shoulders / trapezius.
            Blob(mb, Spine2, new Vector3(0f, 1.41f, -0.015f), new Vector3((chestW + 0.02f) * w, 0.06f, 0.09f * w), bareArms && !female && o != OutfitKind.TankShorts ? skin : torso, 12, 5);
            if (o == OutfitKind.Suit || hero)
            {
                // Lapels / tie or chest emblem.
                Blob(mb, Spine2, new Vector3(0f, 1.33f, 0.1f), new Vector3(0.035f, 0.1f, 0.02f), hero ? s.Accent : s.Accent, 6, 4);
            }
            if (o == OutfitKind.Hoodie)
            {
                Blob(mb, Spine2, new Vector3(0f, 1.45f, -0.08f), new Vector3(0.12f, 0.07f, 0.06f), top, 8, 4);
            }
            if (o == OutfitKind.Dress)
            {
                // Skirt flare from hips to knees.
                mb.CurrentBone = Hips;
                mb.Color = top;
                mb.Tube(new[] { new Vector3(0f, 1.0f, 0f), new Vector3(0f, 0.78f, 0f), new Vector3(0f, 0.55f, 0f) }, new[] { 0.15f * w, 0.2f * w, 0.24f * w }, 12);
            }

            // ---- neck & head ----
            Limb(mb, Neck, j[Neck] + new Vector3(0f, -0.04f, 0f), j[Head] + new Vector3(0f, 0.02f, 0f), 0.052f * (1f + s.Build * 0.2f), 0.048f, skin, 8);
            Vector3 hc = j[Head] + new Vector3(0f, 0.1f, 0.015f);
            Blob(mb, Head, hc, new Vector3(0.078f, 0.105f, 0.094f), skin, 14, 10);
            Blob(mb, Head, hc + new Vector3(0f, -0.06f, 0.035f), new Vector3(0.06f, 0.05f, 0.06f), skin, 10, 6); // jaw
            Blob(mb, Head, hc + new Vector3(0f, -0.005f, 0.095f), new Vector3(0.014f, 0.022f, 0.018f), skin, 6, 4); // nose
            Color32 eye = MeshBuilder.Rgba(0.04f, 0.035f, 0.03f, 0.9f);
            Blob(mb, Head, hc + new Vector3(-0.032f, 0.018f, 0.082f), new Vector3(0.012f, 0.008f, 0.008f), eye, 6, 4);
            Blob(mb, Head, hc + new Vector3(0.032f, 0.018f, 0.082f), new Vector3(0.012f, 0.008f, 0.008f), eye, 6, 4);
            Blob(mb, Head, hc + new Vector3(-0.08f, 0f, 0f), new Vector3(0.012f, 0.025f, 0.018f), skin, 6, 4); // ears
            Blob(mb, Head, hc + new Vector3(0.08f, 0f, 0f), new Vector3(0.012f, 0.025f, 0.018f), skin, 6, 4);
            switch (s.HairStyle)
            {
                case 0:
                    Blob(mb, Head, hc + new Vector3(0f, 0.025f, -0.008f), new Vector3(0.083f, 0.093f, 0.098f), s.Hair, 14, 8);
                    break;
                case 1:
                    Blob(mb, Head, hc + new Vector3(0f, 0.02f, -0.006f), new Vector3(0.0805f, 0.09f, 0.0965f), MeshBuilder.Rgba(s.Hair.r / 255f * 0.8f + s.Skin.r / 255f * 0.2f, s.Hair.g / 255f * 0.8f + s.Skin.g / 255f * 0.2f, s.Hair.b / 255f * 0.8f + s.Skin.b / 255f * 0.2f, 0.2f), 12, 8);
                    break;
                case 2:
                    Blob(mb, Head, hc + new Vector3(0f, 0.022f, -0.012f), new Vector3(0.088f, 0.1f, 0.102f), s.Hair, 14, 8);
                    Blob(mb, Head, hc + new Vector3(0f, -0.1f, -0.06f), new Vector3(0.085f, 0.13f, 0.05f), s.Hair, 10, 6);
                    break;
                default:
                    Blob(mb, Head, hc + new Vector3(0f, 0.04f, -0.005f), new Vector3(0.088f, 0.075f, 0.1f), s.Accent, 12, 6);
                    Blob(mb, Head, hc + new Vector3(0f, 0.035f, 0.1f), new Vector3(0.075f, 0.012f, 0.06f), s.Accent, 10, 4); // brim
                    break;
            }

            // ---- arms ----
            for (int side = 0; side < 2; side++)
            {
                int arm = side == 0 ? LArm : RArm, fore = side == 0 ? LFore : RFore, hand = side == 0 ? LHand : RHand;
                float ux = side == 0 ? -1f : 1f;
                Color32 upperColor = bareArms ? skin : top;
                Color32 foreColor = bareArms || shortSleeves ? skin : top;
                float ra = (female ? 0.042f : 0.05f) * (1f + s.Build * 0.3f) * (hero ? 1.12f : 1f);
                if (shortSleeves)
                {
                    Vector3 mid = Vector3.Lerp(j[arm], j[fore], 0.45f);
                    Limb(mb, arm, j[arm], mid, ra + 0.008f, ra + 0.004f, top, 9);
                    Limb(mb, arm, mid, j[fore], ra - 0.004f, ra * 0.82f, skin, 8);
                }
                else
                {
                    Limb(mb, arm, j[arm], j[fore], ra, ra * 0.82f, upperColor, 9);
                }
                Limb(mb, fore, j[fore], j[hand], ra * 0.82f, ra * 0.64f, foreColor, 8);
                if (o == OutfitKind.Suit) Blob(mb, fore, Vector3.Lerp(j[fore], j[hand], 0.92f), new Vector3(ra * 0.7f, 0.012f, ra * 0.7f), s.Accent, 8, 3);
                Blob(mb, hand, j[hand] + new Vector3(ux * 0.005f, -0.075f, 0.01f), new Vector3(0.026f, 0.075f, 0.045f), hero ? s.Top : skin, 8, 6);
                Blob(mb, hand, j[hand] + new Vector3(-ux * 0.002f, -0.04f, 0.045f), new Vector3(0.014f, 0.035f, 0.014f), hero ? s.Top : skin, 6, 4); // thumb
            }

            // ---- legs ----
            for (int side = 0; side < 2; side++)
            {
                int up = side == 0 ? LUp : RUp, leg = side == 0 ? LLeg : RLeg, foot = side == 0 ? LFoot : RFoot;
                float rt = (female ? 0.072f : 0.075f) * (1f + s.Build * 0.35f) * (hero ? 1.1f : 1f);
                if (shorts)
                {
                    Vector3 mid = Vector3.Lerp(j[up], j[leg], o == OutfitKind.Swim ? 0.2f : 0.55f);
                    Limb(mb, up, j[up], mid, rt + 0.006f, rt * 0.92f + 0.004f, o == OutfitKind.Swim ? (female ? s.Accent : bottom) : bottom, 9);
                    Limb(mb, up, mid, j[leg], rt * 0.9f, rt * 0.7f, skin, 9);
                }
                else
                {
                    Limb(mb, up, j[up], j[leg], rt, rt * 0.7f, o == OutfitKind.Dress ? skin : legColor, 9);
                }
                Limb(mb, leg, j[leg], j[foot], rt * 0.7f, rt * 0.48f, legColor, 8);
                // Shoe: heel at the ankle, toe forward.
                mb.CurrentBone = foot;
                mb.Color = s.Shoes;
                Vector3 ankle = j[foot];
                mb.Ellipsoid(new Vector3(ankle.x, 0.055f, ankle.z + 0.05f), new Vector3(0.05f, 0.05f, 0.125f), 10, 5);
            }

            if (hero)
            {
                // Glowing seams for the fallback hero.
                mb.Param = new Vector2(0.2f, Emit.Neon);
                Blob(mb, Spine2, new Vector3(0f, 1.33f, 0.112f), new Vector3(0.012f, 0.085f, 0.008f), s.Accent, 6, 4);
                mb.Param = Vector2.zero;
            }

            var mesh = mb.ToMesh("Human_" + s.Key, true, true);
            var weights = new BoneWeight[mb.VertexCount];
            for (int i = 0; i < weights.Length; i++) weights[i] = new BoneWeight { boneIndex0 = mb.Bone[i], weight0 = 1f };
            mesh.boneWeights = weights;
            var bindposes = new Matrix4x4[BoneNames.Length];
            for (int i = 0; i < bindposes.Length; i++) bindposes[i] = Matrix4x4.Translate(-j[i]);
            mesh.bindposes = bindposes;
            mesh.UploadMeshData(true);
            return mesh;
        }
    }
}
