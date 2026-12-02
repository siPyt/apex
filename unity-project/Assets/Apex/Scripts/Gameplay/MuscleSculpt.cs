using System.Collections.Generic;
using UnityEngine;

namespace Apex
{
    /// <summary>
    /// Sculpts a form-fitting superhero physique into the hero's suit meshes (ReadyPlayerMe bind pose, metres,
    /// +Y up, +Z front; symmetric in X so glTF's X-mirror does not matter): split shelf pectorals, six-pack,
    /// serratus & obliques, V-taper lats over a cinched waist, capped deltoids, biceps/triceps, quad sweep,
    /// glutes and calves. Port of the Three.js <c>sculptMuscularApexPhysique</c>.
    /// </summary>
    public static class MuscleSculpt
    {
        public enum Part { Top, Bottom, Body }

        private static float Bell(float v, float lo, float hi)
        {
            if (v <= lo || v >= hi) return 0f;
            return Mathf.Sin((v - lo) / (hi - lo) * Mathf.PI);
        }

        /// <summary>
        /// Deforms the primitive in place, recomputes seam-welded normals and returns per-vertex crest values
        /// (-1 = carved anatomical groove, +1 = taut muscle belly) for cavity shading.
        /// </summary>
        public static float[] Apply(GlbModel.Primitive prim, Part part)
        {
            var pos = prim.Positions;
            int count = pos.Length;
            if (prim.Normals == null || prim.Normals.Length != count) prim.Normals = ComputeNormals(pos, prim.Indices, null);
            var nrm = prim.Normals;
            var crests = new float[count];
            bool upper = part == Part.Top || part == Part.Body;

            for (int i = 0; i < count; i++)
            {
                float x = pos[i].x, y = pos[i].y, z = pos[i].z;
                Vector3 n = nrm[i];
                float ax = Mathf.Abs(x);
                float sx = x >= 0f ? 1f : -1f;
                float push = 0f, crest = 0f;

                if (upper)
                {
                    // Thick neck & sloping upper trapezius
                    if (y > 1.44f && y < 1.57f && ax > 0.048f && ax < 0.178f)
                    {
                        float trap = Bell(y, 1.44f, 1.57f) * Bell(ax, 0.048f, 0.178f);
                        push += 0.018f * trap;
                        y += 0.012f * trap;
                        crest += 0.65f * trap;
                    }
                    if (y > 1.5f && y < 1.61f && ax < 0.085f) push += 0.008f * Bell(y, 1.5f, 1.61f);

                    // Cinched waist under broad V-taper lats & sculpted back erectors
                    if (y > 1.0f && y < 1.12f && ax > 0.08f) x -= sx * 0.012f * Bell(y, 1.0f, 1.12f);
                    if (y > 1.13f && y < 1.46f && ax < 0.22f)
                    {
                        float latV = Bell(y, 1.13f, 1.46f);
                        if (ax > 0.092f)
                        {
                            float wing = latV * Bell(ax, 0.092f, 0.22f);
                            x += sx * 0.032f * wing;
                            push += 0.017f * wing;
                            crest += 0.7f * wing;
                        }
                        if (z < -0.04f)
                        {
                            if (ax < 0.016f)
                            {
                                float groove = latV * (1f - ax / 0.016f);
                                push -= 0.006f * groove;
                                crest -= 0.85f * groove;
                            }
                            else if (ax < 0.145f)
                            {
                                float slab = latV * Bell(ax, 0.016f, 0.145f);
                                push += 0.018f * slab;
                                crest += 0.6f * slab;
                            }
                        }
                    }

                    // Heavy split shelf pectorals, sternal cleavage & lower-pec undercut
                    if (y > 1.275f && y < 1.468f && z > 0.03f && ax < 0.165f)
                    {
                        float pecY = Bell(y, 1.285f, 1.465f);
                        if (ax < 0.014f)
                        {
                            float sternal = pecY * (1f - ax / 0.014f);
                            z -= 0.006f * sternal;
                            crest -= 0.98f * sternal;
                        }
                        else
                        {
                            float belly = Bell(ax, 0.013f, 0.158f) * pecY * (y < 1.355f ? 1.26f : 1f);
                            z += 0.028f * belly;
                            push += 0.01f * belly;
                            crest += 0.98f * belly;
                        }
                        float under = Mathf.Exp(-Mathf.Pow((y - 1.288f) * 145f, 2f)) * Bell(ax, 0.012f, 0.15f);
                        z -= 0.006f * under;
                        crest -= 0.98f * under;
                    }

                    // Six-pack rectus abdominis, linea alba, semilunaris, serratus & obliques
                    if (y > 1.02f && y <= 1.285f && z > 0.035f && ax < 0.165f)
                    {
                        float abY = Bell(y, 1.01f, 1.29f);
                        if (ax < 0.01f)
                        {
                            float linea = abY * (1f - ax / 0.01f);
                            z -= 0.0045f * linea;
                            crest -= 0.9f * linea;
                        }
                        else if (ax < 0.072f)
                        {
                            float row = Mathf.Sin((y - 1.035f) / 0.078f * Mathf.PI);
                            float horiz = Bell(ax, 0.01f, 0.072f);
                            if (row > 0.15f)
                            {
                                float block = Mathf.Pow(row, 0.75f) * horiz * abY;
                                z += 0.0145f * block;
                                push += 0.005f * block;
                                crest += 0.88f * block;
                            }
                            else
                            {
                                float groove = (1f - Mathf.Max(0f, row) / 0.15f) * horiz * abY;
                                z -= 0.0035f * groove;
                                crest -= 0.85f * groove;
                            }
                        }
                        else
                        {
                            float semi = Mathf.Exp(-Mathf.Pow((ax - 0.075f) * 130f, 2f)) * abY;
                            z -= 0.004f * semi;
                            crest -= 0.8f * semi;
                            float serratus = Mathf.Sin(y * 78f + ax * 46f);
                            float flank = Bell(ax, 0.08f, 0.16f) * abY;
                            push += (0.007f + 0.0045f * serratus) * flank;
                            crest += 0.65f * serratus * flank;
                        }
                    }

                    // Capped deltoids, peaked biceps, horseshoe triceps & thick forearms (A-pose arms)
                    if (ax > 0.152f)
                    {
                        float armS = Mathf.Sqrt((ax - 0.152f) * (ax - 0.152f) + Mathf.Pow(Mathf.Max(0f, 1.468f - y), 2f));
                        if (armS < 0.145f)
                        {
                            float delt = Bell(armS, 0f, 0.148f);
                            push += 0.027f * delt;
                            y += 0.007f * delt * Mathf.Max(0f, n.y);
                            crest += 0.9f * delt;
                        }
                        else if (armS < 0.162f)
                        {
                            float tie = Bell(armS, 0.135f, 0.162f);
                            push -= 0.004f * tie;
                            crest -= 0.9f * tie;
                        }
                        else if (armS < 0.32f)
                        {
                            float arm = Bell(armS, 0.155f, 0.32f);
                            push += 0.024f * arm * (z > 0.005f ? 1.18f : 0.98f);
                            crest += 0.88f * arm;
                            float brach = Mathf.Exp(-Mathf.Pow(z * 65f, 2f)) * arm;
                            push -= 0.0045f * brach;
                            crest -= 0.8f * brach;
                        }
                        else if (armS >= 0.33f && armS < 0.52f)
                        {
                            float fore = Bell(armS, 0.32f, 0.53f);
                            push += 0.017f * fore;
                            crest += 0.6f * fore;
                        }
                    }
                }

                if (part == Part.Bottom || (part == Part.Body && y < 1.05f))
                {
                    // Quad sweep, vastus medialis teardrop, glutes, hamstrings & IT-band separation
                    if (y > 0.55f && y < 1.03f)
                    {
                        float thighY = Bell(y, 0.55f, 1.02f);
                        if (ax > 0.105f)
                        {
                            float sweep = thighY * Bell(ax, 0.105f, 0.21f);
                            x += sx * 0.019f * sweep;
                            push += 0.015f * sweep;
                            crest += 0.75f * sweep;
                        }
                        if (z > 0.02f)
                        {
                            push += 0.016f * thighY;
                            crest += 0.7f * thighY;
                            if (y > 0.56f && y < 0.72f && ax < 0.095f)
                            {
                                float tear = Bell(y, 0.56f, 0.72f) * (1f - ax / 0.095f);
                                push += 0.012f * tear;
                                crest += 0.65f * tear;
                            }
                        }
                        if (z < -0.02f)
                        {
                            push += 0.017f * Bell(y, 0.58f, 1.03f);
                            crest += 0.5f * thighY;
                        }
                        if (ax > 0.135f && Mathf.Abs(z) < 0.022f)
                        {
                            float it = thighY * (1f - Mathf.Abs(z) / 0.022f);
                            push -= 0.0045f * it;
                            crest -= 0.85f * it;
                        }
                    }
                    // High diamond calves
                    if (y > 0.23f && y < 0.51f && z < 0.025f)
                    {
                        float calf = Bell(y, 0.25f, 0.5f);
                        push += 0.016f * calf;
                        crest += 0.65f * calf;
                    }
                }

                pos[i] = new Vector3(x + n.x * push, y + n.y * push, z + n.z * push);
                crests[i] = Mathf.Clamp(crest, -1f, 1f);
            }

            prim.Normals = ComputeNormals(pos, prim.Indices, nrm);
            return crests;
        }

        /// <summary>Area-weighted normals averaged across coincident (UV-seam) vertices, oriented like the source.</summary>
        private static Vector3[] ComputeNormals(Vector3[] pos, int[] indices, Vector3[] reference)
        {
            var acc = new Vector3[pos.Length];
            for (int t = 0; t + 2 < indices.Length; t += 3)
            {
                int a = indices[t], b = indices[t + 1], c = indices[t + 2];
                Vector3 fn = Vector3.Cross(pos[b] - pos[a], pos[c] - pos[a]);
                acc[a] += fn;
                acc[b] += fn;
                acc[c] += fn;
            }
            var groups = new Dictionary<Vector3Int, Vector3>();
            for (int i = 0; i < pos.Length; i++)
            {
                var key = Vector3Int.RoundToInt(pos[i] * 20000f);
                groups[key] = groups.TryGetValue(key, out var sum) ? sum + acc[i] : acc[i];
            }
            float orient = 0f;
            var result = new Vector3[pos.Length];
            for (int i = 0; i < pos.Length; i++)
            {
                result[i] = groups[Vector3Int.RoundToInt(pos[i] * 20000f)].normalized;
                if (reference != null) orient += Vector3.Dot(result[i], reference[i]);
            }
            // Winding is already flipped for Unity; keep whichever orientation agrees with the authored normals.
            if (reference != null && orient < 0f)
            {
                for (int i = 0; i < result.Length; i++) result[i] = -result[i];
            }
            return result;
        }
    }
}
