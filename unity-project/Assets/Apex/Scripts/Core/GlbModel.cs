using System;
using System.Collections.Generic;
using System.Text;
using UnityEngine;

namespace Apex
{
    /// <summary>
    /// Binary glTF 2.0 (.glb) reader. Converts glTF's right-handed space into Unity's left-handed
    /// space by mirroring X (positions, normals, rotations, matrices) and flipping triangle winding.
    /// Pure C#: unit-testable outside Unity.
    /// </summary>
    public sealed class GlbModel
    {
        public sealed class Node
        {
            public string Name;
            public int Index;
            public int Parent = -1;
            public int[] Children = Array.Empty<int>();
            public Vector3 Translation;
            public Quaternion Rotation = Quaternion.identity;
            public Vector3 Scale = Vector3.one;
            public int Mesh = -1;
            public int Skin = -1;
        }

        public sealed class Primitive
        {
            public Vector3[] Positions;
            public Vector3[] Normals;
            public Vector2[] Uvs;
            public int[] Joints;   // 4 per vertex (skin-joint indices)
            public float[] Weights; // 4 per vertex
            public int[] Indices;   // already flipped to Unity winding
            public float[] Crest;   // optional per-vertex muscle crest (-1 groove .. +1 belly), baked into UV2.x
            public int Material = -1;
        }

        public sealed class MeshData
        {
            public string Name;
            public List<Primitive> Primitives = new List<Primitive>();
        }

        public sealed class Skin
        {
            public int[] Joints;
            public Matrix4x4[] InverseBindMatrices;
        }

        public sealed class MaterialData
        {
            public string Name;
            public int BaseColorTexture = -1;
            public Color BaseColor = Color.white;
            public float Metallic = 1f;
            public float Roughness = 1f;
        }

        public readonly List<Node> Nodes = new List<Node>();
        public readonly List<MeshData> Meshes = new List<MeshData>();
        public readonly List<Skin> Skins = new List<Skin>();
        public readonly List<MaterialData> Materials = new List<MaterialData>();
        public readonly List<int> TextureSources = new List<int>();
        public readonly List<int> SceneRoots = new List<int>();

        private Dictionary<string, object> _json;
        private byte[] _data;
        private int _binOffset;
        private int _binLength;

        public static GlbModel Parse(byte[] data)
        {
            var model = new GlbModel();
            model.Load(data);
            return model;
        }

        private void Load(byte[] data)
        {
            if (data == null || data.Length < 20) throw new FormatException("GLB too small");
            if (BitConverter.ToUInt32(data, 0) != 0x46546C67u) throw new FormatException("Not a GLB file");
            int offset = 12;
            string jsonText = null;
            while (offset + 8 <= data.Length)
            {
                int chunkLength = (int)BitConverter.ToUInt32(data, offset);
                uint chunkType = BitConverter.ToUInt32(data, offset + 4);
                int chunkData = offset + 8;
                if (chunkType == 0x4E4F534Au) jsonText = Encoding.UTF8.GetString(data, chunkData, chunkLength);
                else if (chunkType == 0x004E4942u) { _binOffset = chunkData; _binLength = chunkLength; }
                offset = chunkData + chunkLength;
            }
            if (jsonText == null) throw new FormatException("GLB has no JSON chunk");
            _data = data;
            _json = (Dictionary<string, object>)MiniJson.Parse(jsonText);
            ReadNodes();
            ReadMeshes();
            ReadSkins();
            ReadMaterials();
        }

        private void ReadNodes()
        {
            var nodes = MiniJson.Arr(_json, "nodes") ?? new List<object>();
            for (int i = 0; i < nodes.Count; i++)
            {
                var n = nodes[i];
                var node = new Node { Index = i, Name = MiniJson.Str(n, "name", "node" + i), Mesh = MiniJson.Int(n, "mesh"), Skin = MiniJson.Int(n, "skin") };
                var t = MiniJson.Floats(n, "translation");
                var r = MiniJson.Floats(n, "rotation");
                var s = MiniJson.Floats(n, "scale");
                var m = MiniJson.Floats(n, "matrix");
                if (m != null && m.Length == 16)
                {
                    Matrix4x4 mat = ConvertMatrix(m, 0);
                    node.Translation = new Vector3(mat.m03, mat.m13, mat.m23);
                    Vector3 cx = new Vector3(mat.m00, mat.m10, mat.m20);
                    Vector3 cy = new Vector3(mat.m01, mat.m11, mat.m21);
                    Vector3 cz = new Vector3(mat.m02, mat.m12, mat.m22);
                    node.Scale = new Vector3(cx.magnitude, cy.magnitude, cz.magnitude);
                    node.Rotation = RotationFromAxes(cx / Mathf.Max(node.Scale.x, 1e-8f), cy / Mathf.Max(node.Scale.y, 1e-8f), cz / Mathf.Max(node.Scale.z, 1e-8f));
                }
                else
                {
                    if (t != null && t.Length == 3) node.Translation = new Vector3(-t[0], t[1], t[2]);
                    if (r != null && r.Length == 4) node.Rotation = new Quaternion(r[0], -r[1], -r[2], r[3]);
                    if (s != null && s.Length == 3) node.Scale = new Vector3(s[0], s[1], s[2]);
                }
                var children = MiniJson.Arr(n, "children");
                if (children != null)
                {
                    node.Children = new int[children.Count];
                    for (int c = 0; c < children.Count; c++) node.Children[c] = (int)(double)children[c];
                }
                Nodes.Add(node);
            }
            foreach (var node in Nodes)
                foreach (int c in node.Children)
                    if (c >= 0 && c < Nodes.Count) Nodes[c].Parent = node.Index;

            int sceneIndex = MiniJson.Int(_json, "scene", 0);
            var scenes = MiniJson.Arr(_json, "scenes");
            var roots = scenes != null && sceneIndex < scenes.Count ? MiniJson.Arr(scenes[sceneIndex], "nodes") : null;
            if (roots != null) foreach (var r in roots) SceneRoots.Add((int)(double)r);
            else foreach (var node in Nodes) if (node.Parent < 0) SceneRoots.Add(node.Index);
        }

        private void ReadMeshes()
        {
            var meshes = MiniJson.Arr(_json, "meshes") ?? new List<object>();
            for (int i = 0; i < meshes.Count; i++)
            {
                var md = new MeshData { Name = MiniJson.Str(meshes[i], "name", "mesh" + i) };
                var prims = MiniJson.Arr(meshes[i], "primitives") ?? new List<object>();
                foreach (var p in prims)
                {
                    int mode = MiniJson.Int(p, "mode", 4);
                    if (mode != 4) continue; // triangles only
                    var attrs = MiniJson.Obj(p, "attributes");
                    if (attrs == null) continue;
                    var prim = new Primitive { Material = MiniJson.Int(p, "material") };
                    int posAcc = MiniJson.Int(attrs, "POSITION");
                    if (posAcc < 0) continue;
                    float[] pos = ReadFloats(posAcc, out int pc);
                    int vcount = pos.Length / pc;
                    prim.Positions = new Vector3[vcount];
                    for (int v = 0; v < vcount; v++) prim.Positions[v] = new Vector3(-pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]);

                    int nAcc = MiniJson.Int(attrs, "NORMAL");
                    if (nAcc >= 0)
                    {
                        float[] nrm = ReadFloats(nAcc, out _);
                        prim.Normals = new Vector3[vcount];
                        for (int v = 0; v < vcount; v++) prim.Normals[v] = new Vector3(-nrm[v * 3], nrm[v * 3 + 1], nrm[v * 3 + 2]);
                    }
                    int uvAcc = MiniJson.Int(attrs, "TEXCOORD_0");
                    if (uvAcc >= 0)
                    {
                        float[] uv = ReadFloats(uvAcc, out _);
                        prim.Uvs = new Vector2[vcount];
                        for (int v = 0; v < vcount; v++) prim.Uvs[v] = new Vector2(uv[v * 2], 1f - uv[v * 2 + 1]);
                    }
                    int jAcc = MiniJson.Int(attrs, "JOINTS_0");
                    int wAcc = MiniJson.Int(attrs, "WEIGHTS_0");
                    if (jAcc >= 0 && wAcc >= 0)
                    {
                        prim.Joints = ReadInts(jAcc, out _);
                        prim.Weights = ReadFloats(wAcc, out _);
                    }
                    int iAcc = MiniJson.Int(p, "indices");
                    int[] idx;
                    if (iAcc >= 0) idx = ReadInts(iAcc, out _);
                    else
                    {
                        idx = new int[vcount];
                        for (int v = 0; v < vcount; v++) idx[v] = v;
                    }
                    for (int t = 0; t + 2 < idx.Length; t += 3)
                    {
                        int tmp = idx[t + 1];
                        idx[t + 1] = idx[t + 2];
                        idx[t + 2] = tmp;
                    }
                    prim.Indices = idx;
                    md.Primitives.Add(prim);
                }
                Meshes.Add(md);
            }
        }

        private void ReadSkins()
        {
            var skins = MiniJson.Arr(_json, "skins") ?? new List<object>();
            foreach (var s in skins)
            {
                var jointsList = MiniJson.Arr(s, "joints") ?? new List<object>();
                var skin = new Skin { Joints = new int[jointsList.Count] };
                for (int j = 0; j < jointsList.Count; j++) skin.Joints[j] = (int)(double)jointsList[j];
                int ibmAcc = MiniJson.Int(s, "inverseBindMatrices");
                skin.InverseBindMatrices = new Matrix4x4[skin.Joints.Length];
                if (ibmAcc >= 0)
                {
                    float[] m = ReadFloats(ibmAcc, out _);
                    for (int j = 0; j < skin.Joints.Length; j++) skin.InverseBindMatrices[j] = ConvertMatrix(m, j * 16);
                }
                else
                {
                    for (int j = 0; j < skin.Joints.Length; j++) skin.InverseBindMatrices[j] = Matrix4x4.identity;
                }
                Skins.Add(skin);
            }
        }

        private void ReadMaterials()
        {
            var mats = MiniJson.Arr(_json, "materials") ?? new List<object>();
            foreach (var m in mats)
            {
                var md = new MaterialData { Name = MiniJson.Str(m, "name", "material") };
                var pbr = MiniJson.Obj(m, "pbrMetallicRoughness");
                if (pbr != null)
                {
                    var bct = MiniJson.Obj(pbr, "baseColorTexture");
                    if (bct != null) md.BaseColorTexture = MiniJson.Int(bct, "index");
                    var f = MiniJson.Floats(pbr, "baseColorFactor");
                    if (f != null && f.Length == 4) md.BaseColor = new Color(f[0], f[1], f[2], f[3]);
                    md.Metallic = MiniJson.Float(pbr, "metallicFactor", 1f);
                    md.Roughness = MiniJson.Float(pbr, "roughnessFactor", 1f);
                }
                Materials.Add(md);
            }
            var textures = MiniJson.Arr(_json, "textures") ?? new List<object>();
            foreach (var t in textures) TextureSources.Add(MiniJson.Int(t, "source"));
        }

        /// <summary>Returns the encoded (PNG/JPEG) bytes of a glTF image, or null.</summary>
        public byte[] GetImageBytes(int imageIndex)
        {
            var images = MiniJson.Arr(_json, "images");
            if (images == null || imageIndex < 0 || imageIndex >= images.Count) return null;
            int bv = MiniJson.Int(images[imageIndex], "bufferView");
            if (bv < 0) return null;
            GetBufferView(bv, out int start, out int length, out _);
            var bytes = new byte[length];
            Buffer.BlockCopy(_data, start, bytes, 0, length);
            return bytes;
        }

        /// <summary>Image index used as base colour by a material (via textures[].source), or -1.</summary>
        public int GetBaseColorImage(int materialIndex)
        {
            if (materialIndex < 0 || materialIndex >= Materials.Count) return -1;
            int tex = Materials[materialIndex].BaseColorTexture;
            return tex >= 0 && tex < TextureSources.Count ? TextureSources[tex] : -1;
        }

        public int FindNode(string name)
        {
            for (int i = 0; i < Nodes.Count; i++) if (Nodes[i].Name == name) return i;
            return -1;
        }

        // ---- accessors ---------------------------------------------------------------------

        private void GetBufferView(int index, out int start, out int length, out int stride)
        {
            var views = MiniJson.Arr(_json, "bufferViews");
            var v = views[index];
            int buffer = MiniJson.Int(v, "buffer", 0);
            if (buffer != 0) throw new FormatException("Only the embedded GLB buffer is supported");
            start = _binOffset + MiniJson.Int(v, "byteOffset", 0);
            length = MiniJson.Int(v, "byteLength", 0);
            stride = MiniJson.Int(v, "byteStride", 0);
            if (start < _binOffset || start + length > _binOffset + _binLength) throw new FormatException("bufferView out of range");
        }

        private static int ComponentCount(string type)
        {
            switch (type)
            {
                case "SCALAR": return 1;
                case "VEC2": return 2;
                case "VEC3": return 3;
                case "VEC4": return 4;
                case "MAT4": return 16;
                default: throw new FormatException("Unsupported accessor type " + type);
            }
        }

        private static int ComponentSize(int componentType)
        {
            switch (componentType)
            {
                case 5120: case 5121: return 1;
                case 5122: case 5123: return 2;
                case 5125: case 5126: return 4;
                default: throw new FormatException("Unsupported component type " + componentType);
            }
        }

        private void AccessorLayout(int accessor, out int start, out int count, out int comps, out int compType, out int stride, out bool normalized)
        {
            var acc = MiniJson.Arr(_json, "accessors")[accessor];
            int bv = MiniJson.Int(acc, "bufferView");
            if (bv < 0) throw new FormatException("Sparse/empty accessors are not supported");
            count = MiniJson.Int(acc, "count", 0);
            comps = ComponentCount(MiniJson.Str(acc, "type", "SCALAR"));
            compType = MiniJson.Int(acc, "componentType", 5126);
            normalized = MiniJson.Bool(acc, "normalized");
            GetBufferView(bv, out int viewStart, out int viewLength, out int viewStride);
            start = viewStart + MiniJson.Int(acc, "byteOffset", 0);
            int elementSize = comps * ComponentSize(compType);
            stride = viewStride > 0 ? viewStride : elementSize;
            if (count > 0 && start + stride * (count - 1) + elementSize > viewStart + viewLength) throw new FormatException("Accessor out of range");
        }

        public float[] ReadFloats(int accessor, out int comps)
        {
            AccessorLayout(accessor, out int start, out int count, out comps, out int compType, out int stride, out bool normalized);
            var result = new float[count * comps];
            int csize = ComponentSize(compType);
            for (int e = 0; e < count; e++)
            {
                int o = start + e * stride;
                for (int c = 0; c < comps; c++)
                {
                    int p = o + c * csize;
                    float v;
                    switch (compType)
                    {
                        case 5126: v = BitConverter.ToSingle(_data, p); break;
                        case 5121: v = _data[p]; if (normalized) v /= 255f; break;
                        case 5123: v = BitConverter.ToUInt16(_data, p); if (normalized) v /= 65535f; break;
                        case 5120: v = (sbyte)_data[p]; if (normalized) v = Mathf.Max(v / 127f, -1f); break;
                        case 5122: v = BitConverter.ToInt16(_data, p); if (normalized) v = Mathf.Max(v / 32767f, -1f); break;
                        default: v = BitConverter.ToUInt32(_data, p); break;
                    }
                    result[e * comps + c] = v;
                }
            }
            return result;
        }

        public int[] ReadInts(int accessor, out int comps)
        {
            AccessorLayout(accessor, out int start, out int count, out comps, out int compType, out int stride, out _);
            var result = new int[count * comps];
            int csize = ComponentSize(compType);
            for (int e = 0; e < count; e++)
            {
                int o = start + e * stride;
                for (int c = 0; c < comps; c++)
                {
                    int p = o + c * csize;
                    int v;
                    switch (compType)
                    {
                        case 5121: v = _data[p]; break;
                        case 5123: v = BitConverter.ToUInt16(_data, p); break;
                        case 5125: v = (int)BitConverter.ToUInt32(_data, p); break;
                        case 5120: v = (sbyte)_data[p]; break;
                        case 5122: v = BitConverter.ToInt16(_data, p); break;
                        default: v = (int)BitConverter.ToSingle(_data, p); break;
                    }
                    result[e * comps + c] = v;
                }
            }
            return result;
        }

        /// <summary>Reads a column-major glTF matrix and mirrors it into Unity space (S * M * S, S = diag(-1,1,1,1)).</summary>
        public static Matrix4x4 ConvertMatrix(float[] f, int o)
        {
            var m = new Matrix4x4();
            m.m00 = f[o + 0]; m.m10 = f[o + 1]; m.m20 = f[o + 2]; m.m30 = f[o + 3];
            m.m01 = f[o + 4]; m.m11 = f[o + 5]; m.m21 = f[o + 6]; m.m31 = f[o + 7];
            m.m02 = f[o + 8]; m.m12 = f[o + 9]; m.m22 = f[o + 10]; m.m32 = f[o + 11];
            m.m03 = f[o + 12]; m.m13 = f[o + 13]; m.m23 = f[o + 14]; m.m33 = f[o + 15];
            m.m01 = -m.m01; m.m02 = -m.m02; m.m03 = -m.m03;
            m.m10 = -m.m10; m.m20 = -m.m20; m.m30 = -m.m30;
            return m;
        }

        private static Quaternion RotationFromAxes(Vector3 x, Vector3 y, Vector3 z)
        {
            float trace = x.x + y.y + z.z;
            Quaternion q;
            if (trace > 0f)
            {
                float s = Mathf.Sqrt(trace + 1f) * 2f;
                q = new Quaternion((y.z - z.y) / s, (z.x - x.z) / s, (x.y - y.x) / s, 0.25f * s);
            }
            else if (x.x > y.y && x.x > z.z)
            {
                float s = Mathf.Sqrt(1f + x.x - y.y - z.z) * 2f;
                q = new Quaternion(0.25f * s, (y.x + x.y) / s, (z.x + x.z) / s, (y.z - z.y) / s);
            }
            else if (y.y > z.z)
            {
                float s = Mathf.Sqrt(1f + y.y - x.x - z.z) * 2f;
                q = new Quaternion((y.x + x.y) / s, 0.25f * s, (z.y + y.z) / s, (z.x - x.z) / s);
            }
            else
            {
                float s = Mathf.Sqrt(1f + z.z - x.x - y.y) * 2f;
                q = new Quaternion((z.x + x.z) / s, (z.y + y.z) / s, 0.25f * s, (x.y - y.x) / s);
            }
            return q;
        }
    }
}
