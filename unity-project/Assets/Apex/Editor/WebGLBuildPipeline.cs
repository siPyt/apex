#if UNITY_EDITOR
using System;
using System.IO;
using System.Linq;
using UnityEditor;
using UnityEditor.Build;
using UnityEditor.Build.Reporting;
using UnityEngine;
using UnityEngine.Rendering;

namespace ApexSovereign.EditorTools
{
    /// <summary>
    /// Builds the Unity WebGL player into the Ionic app's public/unity-build folder and writes
    /// apex-build.json so the React host (src/unity/unityBridge.ts) can find the loader and files.
    /// Run from the menu (APEX > Build WebGL Into Ionic Public) or via `npm run build:unity`.
    /// </summary>
    public static class WebGLBuildPipeline
    {
        private const string OutputRelative = "../public/unity-build";

        [MenuItem("APEX/Build WebGL Into Ionic Public")]
        public static void BuildWebGLForIonic()
        {
            Configure();
            string output = Path.GetFullPath(Path.Combine(Application.dataPath, "..", OutputRelative));
            if (Directory.Exists(output)) Directory.Delete(output, true);

            var scenes = EditorBuildSettings.scenes.Where(s => s.enabled).Select(s => s.path).ToArray();
            if (scenes.Length == 0) scenes = new[] { "Assets/Scenes/SampleScene.unity" };

            var options = new BuildPlayerOptions
            {
                scenes = scenes,
                locationPathName = output,
                target = BuildTarget.WebGL,
                targetGroup = BuildTargetGroup.WebGL,
                options = BuildOptions.None,
            };

            BuildReport report = BuildPipeline.BuildPlayer(options);
            if (report.summary.result != BuildResult.Succeeded)
            {
                Debug.LogError($"[APEX] WebGL build failed: {report.summary.totalErrors} errors.");
                if (Application.isBatchMode) EditorApplication.Exit(1);
                return;
            }

            WriteManifest(output);
            Debug.Log($"[APEX] WebGL build written to {output} ({report.summary.totalSize / (1024 * 1024)} MB).");
        }

        private static void Configure()
        {
            PlayerSettings.SetScriptingBackend(NamedBuildTarget.WebGL, ScriptingImplementation.IL2CPP);
            PlayerSettings.colorSpace = ColorSpace.Linear;
            PlayerSettings.SetUseDefaultGraphicsAPIs(BuildTarget.WebGL, false);
            PlayerSettings.SetGraphicsAPIs(BuildTarget.WebGL, new[] { GraphicsDeviceType.OpenGLES3 });
            // Gzip + JS decompression fallback works on any static host (Vercel, Capacitor, file servers)
            // without special Content-Encoding headers.
            PlayerSettings.WebGL.compressionFormat = WebGLCompressionFormat.Gzip;
            PlayerSettings.WebGL.decompressionFallback = true;
            PlayerSettings.WebGL.dataCaching = true;
            PlayerSettings.WebGL.nameFilesAsHashes = false;
            PlayerSettings.WebGL.exceptionSupport = WebGLExceptionSupport.ExplicitlyThrownExceptionsOnly;
            PlayerSettings.WebGL.initialMemorySize = 256;
            PlayerSettings.WebGL.maximumMemorySize = 2048;
            PlayerSettings.WebGL.memoryGrowthMode = WebGLMemoryGrowthMode.Geometric;
            PlayerSettings.WebGL.powerPreference = WebGLPowerPreference.HighPerformance;
            PlayerSettings.runInBackground = false;
            EditorUserBuildSettings.development = false;
        }

        private static void WriteManifest(string output)
        {
            string buildDir = Path.Combine(output, "Build");
            if (!Directory.Exists(buildDir)) throw new DirectoryNotFoundException(buildDir);
            var files = Directory.GetFiles(buildDir).Select(Path.GetFileName).ToArray();

            string Find(string marker)
            {
                var name = files.FirstOrDefault(f => f.IndexOf(marker, StringComparison.OrdinalIgnoreCase) >= 0);
                if (name == null) throw new FileNotFoundException($"No build file containing '{marker}' in {buildDir}");
                return "Build/" + name;
            }

            string json = "{\n" +
                $"  \"loaderUrl\": \"{Find(".loader.js")}\",\n" +
                $"  \"dataUrl\": \"{Find(".data")}\",\n" +
                $"  \"frameworkUrl\": \"{Find(".framework.js")}\",\n" +
                $"  \"codeUrl\": \"{Find(".wasm")}\",\n" +
                $"  \"companyName\": \"{PlayerSettings.companyName}\",\n" +
                $"  \"productName\": \"{PlayerSettings.productName}\",\n" +
                $"  \"productVersion\": \"{PlayerSettings.bundleVersion}\",\n" +
                $"  \"unityVersion\": \"{Application.unityVersion}\",\n" +
                $"  \"builtAt\": \"{DateTime.UtcNow:O}\"\n" +
                "}\n";
            File.WriteAllText(Path.Combine(output, "apex-build.json"), json);
        }
    }
}
#endif
