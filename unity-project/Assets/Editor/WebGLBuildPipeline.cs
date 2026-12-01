#if UNITY_EDITOR
using UnityEditor;
using UnityEditor.Build;
using UnityEditor.Build.Reporting;
using UnityEngine;

namespace ApexSovereign.EditorTools
{
    public static class WebGLBuildPipeline
    {
        [MenuItem("ApexSovereign/Build WebGL Into Ionic Public")]
        public static void BuildWebGLForIonic()
        {
            string outputPath = "../public/unity-build";
            PlayerSettings.WebGL.compressionFormat = WebGLCompressionFormat.Disabled;
            // NamedBuildTarget overload: the BuildTargetGroup overload is obsolete in Unity 6.
            PlayerSettings.SetScriptingBackend(NamedBuildTarget.WebGL, ScriptingImplementation.IL2CPP);

            var options = new BuildPlayerOptions
            {
                scenes = EditorBuildSettingsScene.GetActiveSceneList(EditorBuildSettings.scenes),
                locationPathName = outputPath,
                target = BuildTarget.WebGL,
                options = BuildOptions.None
            };

            BuildReport report = BuildPipeline.BuildPlayer(options);
            if (report.summary.result != BuildResult.Succeeded)
            {
                Debug.LogError($"WebGL Build Failed: {report.summary.totalErrors} errors.");
                EditorApplication.Exit(1);
            }
            else
            {
                Debug.Log("Successfully built Unity WebGL bundle into Ionic public/unity-build!");
            }
        }
    }
}
#endif
