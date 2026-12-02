using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;

namespace Apex
{
    /// <summary>Creates Unity objects (transforms, skinned meshes) from a parsed <see cref="GlbModel"/>.</summary>
    public static class GlbInstantiator
    {
        public sealed class Result
        {
            public GameObject Root;
            public Transform[] Nodes;
            public readonly Dictionary<string, Transform> ByName = new Dictionary<string, Transform>();
            public readonly List<Renderer> Renderers = new List<Renderer>();
        }

        public struct PrimitiveStyle
        {
            public Material Material;
            public Color32 VertexColor;
            public Vector2 Param;
        }

        public static Result Instantiate(GlbModel model, Transform parent, Func<GlbModel.Node, bool> includeMesh, Func<GlbModel.Node, GlbModel.Primitive, PrimitiveStyle> styleFor)
        {
            var result = new Result();
            var root = new GameObject("Model");
            root.transform.SetParent(parent, false);
            result.Root = root;
            var nodes = new Transform[model.Nodes.Count];
            for (int i = 0; i < nodes.Length; i++)
            {
                nodes[i] = new GameObject(model.Nodes[i].Name).transform;
                if (!result.ByName.ContainsKey(model.Nodes[i].Name)) result.ByName[model.Nodes[i].Name] = nodes[i];
            }
            for (int i = 0; i < nodes.Length; i++)
            {
                var n = model.Nodes[i];
                nodes[i].SetParent(n.Parent >= 0 ? nodes[n.Parent] : root.transform, false);
                nodes[i].localPosition = n.Translation;
                nodes[i].localRotation = n.Rotation;
                nodes[i].localScale = n.Scale;
            }
            result.Nodes = nodes;
            for (int i = 0; i < nodes.Length; i++)
            {
                var n = model.Nodes[i];
                if (n.Mesh < 0 || !includeMesh(n)) continue;
                var r = BuildRenderer(model, n, nodes, styleFor);
                if (r != null) result.Renderers.Add(r);
            }
            return result;
        }

        public static Mesh BuildMesh(GlbModel model, IList<GlbModel.Primitive> prims, IList<PrimitiveStyle> styles, GlbModel.Skin skin, string name)
        {
            var pos = new List<Vector3>();
            var nrm = new List<Vector3>();
            var uv = new List<Vector2>();
            var uv1 = new List<Vector2>();
            var uv2 = new List<Vector2>();
            bool anyCrest = false;
            var col = new List<Color32>();
            var weights = new List<BoneWeight>();
            var subs = new List<List<int>>();
            for (int p = 0; p < prims.Count; p++)
            {
                var prim = prims[p];
                anyCrest |= prim.Crest != null;
                int baseIndex = pos.Count;
                var style = styles[p];
                for (int v = 0; v < prim.Positions.Length; v++)
                {
                    pos.Add(prim.Positions[v]);
                    nrm.Add(prim.Normals != null ? prim.Normals[v] : Vector3.up);
                    uv.Add(prim.Uvs != null ? prim.Uvs[v] : Vector2.zero);
                    uv1.Add(style.Param);
                    col.Add(style.VertexColor);
                    uv2.Add(new Vector2(prim.Crest != null && v < prim.Crest.Length ? prim.Crest[v] : 0f, 0f));
                    if (skin != null)
                    {
                        var bw = new BoneWeight();
                        if (prim.Joints != null && prim.Weights != null)
                        {
                            float w0 = prim.Weights[v * 4], w1 = prim.Weights[v * 4 + 1], w2 = prim.Weights[v * 4 + 2], w3 = prim.Weights[v * 4 + 3];
                            float sum = w0 + w1 + w2 + w3;
                            if (sum < 1e-6f) { w0 = 1f; sum = 1f; }
                            bw.boneIndex0 = prim.Joints[v * 4]; bw.weight0 = w0 / sum;
                            bw.boneIndex1 = prim.Joints[v * 4 + 1]; bw.weight1 = w1 / sum;
                            bw.boneIndex2 = prim.Joints[v * 4 + 2]; bw.weight2 = w2 / sum;
                            bw.boneIndex3 = prim.Joints[v * 4 + 3]; bw.weight3 = w3 / sum;
                        }
                        else
                        {
                            bw.boneIndex0 = 0;
                            bw.weight0 = 1f;
                        }
                        weights.Add(bw);
                    }
                }
                var idx = new List<int>(prim.Indices.Length);
                for (int t = 0; t < prim.Indices.Length; t++) idx.Add(prim.Indices[t] + baseIndex);
                subs.Add(idx);
            }
            var mesh = new Mesh { name = name };
            if (pos.Count > 65000) mesh.indexFormat = IndexFormat.UInt32;
            mesh.SetVertices(pos);
            mesh.SetNormals(nrm);
            mesh.SetUVs(0, uv);
            mesh.SetUVs(1, uv1);
            if (anyCrest) mesh.SetUVs(2, uv2);
            mesh.SetColors(col);
            mesh.subMeshCount = subs.Count;
            for (int s = 0; s < subs.Count; s++) mesh.SetTriangles(subs[s], s, false);
            if (skin != null)
            {
                mesh.boneWeights = weights.ToArray();
                mesh.bindposes = skin.InverseBindMatrices;
            }
            mesh.RecalculateBounds();
            return mesh;
        }

        private static Renderer BuildRenderer(GlbModel model, GlbModel.Node node, Transform[] nodes, Func<GlbModel.Node, GlbModel.Primitive, PrimitiveStyle> styleFor)
        {
            var md = model.Meshes[node.Mesh];
            if (md.Primitives.Count == 0) return null;
            var styles = new List<PrimitiveStyle>();
            foreach (var prim in md.Primitives) styles.Add(styleFor(node, prim));
            var skin = node.Skin >= 0 && node.Skin < model.Skins.Count ? model.Skins[node.Skin] : null;
            var mesh = BuildMesh(model, md.Primitives, styles, skin, md.Name);
            var go = nodes[node.Index].gameObject;
            var mats = new Material[styles.Count];
            for (int i = 0; i < mats.Length; i++) mats[i] = styles[i].Material;
            if (skin != null)
            {
                var smr = go.AddComponent<SkinnedMeshRenderer>();
                var bones = new Transform[skin.Joints.Length];
                for (int j = 0; j < bones.Length; j++) bones[j] = nodes[skin.Joints[j]];
                smr.bones = bones;
                smr.sharedMesh = mesh;
                smr.sharedMaterials = mats;
                Transform hips = null;
                foreach (var b in bones) if (b.name.EndsWith("Hips", StringComparison.Ordinal)) { hips = b; break; }
                smr.rootBone = hips != null ? hips : bones[0];
                smr.localBounds = new Bounds(Vector3.zero, new Vector3(2.6f, 2.6f, 2.6f));
                smr.updateWhenOffscreen = false;
                smr.shadowCastingMode = ShadowCastingMode.On;
                smr.receiveShadows = true;
                return smr;
            }
            go.AddComponent<MeshFilter>().sharedMesh = mesh;
            var mr = go.AddComponent<MeshRenderer>();
            mr.sharedMaterials = mats;
            return mr;
        }
    }
}
