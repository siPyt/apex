using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;

namespace Apex
{
    /// <summary>Ocean surface: a radial grid that follows the camera (dense near, sparse to the horizon).</summary>
    public sealed class WaterSystem : MonoBehaviour
    {
        private Transform _camera;

        public void Init(Material material, Transform cameraTransform, bool mobile)
        {
            _camera = cameraTransform;
            var mesh = BuildMesh(mobile ? 64 : 96, mobile ? 70 : 96, 30000f);
            gameObject.AddComponent<MeshFilter>().sharedMesh = mesh;
            var mr = gameObject.AddComponent<MeshRenderer>();
            mr.sharedMaterial = material;
            mr.shadowCastingMode = ShadowCastingMode.Off;
            mr.receiveShadows = true;
            mr.lightProbeUsage = LightProbeUsage.Off;
            mr.reflectionProbeUsage = ReflectionProbeUsage.BlendProbesAndSkybox;
        }

        public static Mesh BuildMesh(int segments, int rings, float radius)
        {
            var pos = new List<Vector3> { Vector3.zero };
            var idx = new List<int>();
            // Ring radii grow geometrically from ~1.2 m to the horizon.
            float first = 1.2f;
            float growth = Mathf.Pow(radius / first, 1f / (rings - 1));
            for (int r = 0; r < rings; r++)
            {
                float rad = first * Mathf.Pow(growth, r);
                for (int s = 0; s < segments; s++)
                {
                    float a = s / (float)segments * Mathf.PI * 2f;
                    pos.Add(new Vector3(Mathf.Sin(a) * rad, 0f, Mathf.Cos(a) * rad));
                }
            }
            for (int s = 0; s < segments; s++)
            {
                int a = 1 + s, b = 1 + (s + 1) % segments;
                idx.Add(0); idx.Add(a); idx.Add(b);
            }
            for (int r = 0; r < rings - 1; r++)
            {
                int inner = 1 + r * segments, outer = 1 + (r + 1) * segments;
                for (int s = 0; s < segments; s++)
                {
                    int s1 = (s + 1) % segments;
                    int i0 = inner + s, i1 = inner + s1, o0 = outer + s, o1 = outer + s1;
                    idx.Add(i0); idx.Add(o0); idx.Add(o1);
                    idx.Add(i0); idx.Add(o1); idx.Add(i1);
                }
            }
            var mesh = new Mesh { name = "Ocean" };
            if (pos.Count > 65000) mesh.indexFormat = IndexFormat.UInt32;
            mesh.SetVertices(pos);
            mesh.SetTriangles(idx, 0, false);
            mesh.bounds = new Bounds(Vector3.zero, new Vector3(radius * 2.2f, 200f, radius * 2.2f));
            mesh.UploadMeshData(true);
            return mesh;
        }

        private void LateUpdate()
        {
            if (_camera == null) return;
            Vector3 c = _camera.position;
            const float snap = 16f;
            transform.position = new Vector3(Mathf.Round(c.x / snap) * snap, 0f, Mathf.Round(c.z / snap) * snap);
        }
    }
}
