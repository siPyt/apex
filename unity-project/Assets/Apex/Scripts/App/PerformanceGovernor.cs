using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

namespace Apex
{
    /// <summary>
    /// Keeps frame times stable: adapts the URP render scale between the tier limits, then trims
    /// shadow distance and streaming detail, and on phones falls back to a steady 30 fps instead of
    /// stuttering (and overheating) at an unreachable 60.
    /// </summary>
    public sealed class PerformanceGovernor
    {
        private readonly ApexQuality _q;
        private readonly UniversalRenderPipelineAsset _urp;
        private readonly WorldStreamer _world;
        private readonly float _originalScale, _originalShadow;
        private float _avg = 1f / 60f;
        private float _timer;
        private float _slowSeconds;
        private float _scale;
        private float _shadow;
        private int _pressure;

        public float RenderScale => _scale;
        public float Fps => 1f / Mathf.Max(_avg, 1e-4f);

        public PerformanceGovernor(ApexQuality quality, WorldStreamer world)
        {
            _q = quality;
            _world = world;
            _urp = GraphicsSettings.currentRenderPipeline as UniversalRenderPipelineAsset;
            _scale = quality.RenderScaleMax;
            if (_urp != null)
            {
                _originalScale = _urp.renderScale;
                _originalShadow = _urp.shadowDistance;
                _shadow = _urp.shadowDistance;
            }
            Apply();
        }

        public void Tick(float unscaledDt)
        {
            _avg = Mathf.Lerp(_avg, Mathf.Clamp(unscaledDt, 0.001f, 0.25f), 0.06f);
            _timer += unscaledDt;
            if (_timer < 1f) return;
            _timer = 0f;
            float fps = Fps;
            // Desktop monitors may refresh at 144 Hz+; anything above 60 fps there is a bonus, not a target.
            float target = Mathf.Min(_q.TargetFps, 60);
            if (fps < target * 0.86f)
            {
                if (_scale > _q.RenderScaleMin + 0.001f)
                {
                    _scale = Mathf.Max(_q.RenderScaleMin, _scale - 0.05f);
                }
                else
                {
                    _slowSeconds += 1f;
                    if (_pressure < 3 && _slowSeconds > 3f)
                    {
                        _pressure++;
                        _slowSeconds = 0f;
                        _shadow = Mathf.Max(35f, _shadow * 0.75f);
                        if (_world != null) _world.LodFactor = Mathf.Max(1.0f, _world.LodFactor - 0.1f);
                    }
                    else if (_q.Mobile && _pressure >= 3 && _slowSeconds > 4f && _q.TargetFps > 30)
                    {
                        // Can't hold the cap: lock to a steady, vsync-paced 30 to stop judder and heat.
                        _q.TargetFps = Mathf.RoundToInt(FramePacing.Apply(30, ApexInput.DisplayRefreshHz));
                        _slowSeconds = 0f;
                        _scale = _q.RenderScaleMax;
                    }
                }
            }
            else if (fps > target * 0.97f)
            {
                _slowSeconds = 0f;
                _scale = Mathf.Min(_q.RenderScaleMax, _scale + 0.025f);
            }
            Apply();
        }

        private void Apply()
        {
            if (_urp == null) return;
            _urp.renderScale = _scale;
            _urp.shadowDistance = _shadow;
        }

        /// <summary>Restores the pipeline asset (matters in the Editor where assets persist).</summary>
        public void Restore()
        {
            if (_urp == null) return;
            _urp.renderScale = _originalScale;
            _urp.shadowDistance = _originalShadow;
        }
    }
}
