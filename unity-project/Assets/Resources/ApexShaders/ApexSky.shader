Shader "Apex/Sky"
{
    Properties
    {
        _StarDensity ("Star Density", Float) = 1
    }
    SubShader
    {
        Tags { "Queue" = "Background" "RenderType" = "Background" "RenderPipeline" = "UniversalPipeline" "PreviewType" = "Skybox" }
        Cull Off
        ZWrite Off

        Pass
        {
            HLSLPROGRAM
            #pragma target 3.0
            #pragma vertex SkyVert
            #pragma fragment SkyFrag

            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "ApexCommon.hlsl"

            CBUFFER_START(UnityPerMaterial)
                float _StarDensity;
            CBUFFER_END

            struct SkyAttributes
            {
                float4 positionOS : POSITION;
            };

            struct SkyVaryings
            {
                float4 positionCS : SV_POSITION;
                float3 dir : TEXCOORD0;
            };

            SkyVaryings SkyVert(SkyAttributes v)
            {
                SkyVaryings o;
                o.positionCS = TransformObjectToHClip(v.positionOS.xyz);
                o.dir = v.positionOS.xyz;
                return o;
            }

            half CloudDensity(float2 uv, float coverage)
            {
                half n = ApexNoise(uv * 0.55).r * 0.55h + ApexNoise(uv * 1.7 + 3.1).g * 0.3h + ApexNoise(uv * 4.3 - 1.7).a * 0.15h;
                return (half)smoothstep(1.0 - coverage - 0.08, 1.0 - coverage + 0.32, n);
            }

            half4 SkyFrag(SkyVaryings i) : SV_Target
            {
                float3 d = normalize(i.dir);
                float3 sun = _ApexSunDir.xyz;
                float mu = dot(d, sun);
                float h = d.y;
                float night = APEX_NIGHT;
                float flash = _ApexCloudParams.w;

                // Base gradient + horizon haze brighter towards the sun.
                float t = pow(saturate(h), 0.42);
                half3 sky = lerp(_ApexSkyHorizon.rgb, _ApexSkyZenith.rgb, (half)t);
                float az = saturate(dot(normalize(d.xz + 1e-5), normalize(sun.xz + 1e-5)) * 0.5 + 0.5);
                half haze = (half)(exp(-max(h, 0.0) * 9.0) * (0.35 + 0.65 * az * az));
                sky += _ApexFogSunColor.rgb * haze * 0.6h * (half)_ApexSunDir.w;
                if (h < 0.0) sky = lerp(sky, _ApexFogColor.rgb * 0.75h, (half)saturate(-h * 5.0));

                // Mie glow and sun disc.
                half mieA = (half)pow(saturate(mu), 8.0);
                half mieB = (half)pow(saturate(mu), 120.0);
                sky += _ApexSunColor.rgb * (mieA * 0.12h + mieB * 0.9h) * (half)_ApexSunDir.w;
                half disc = (half)smoothstep(0.99982, 0.99992, mu) * (half)smoothstep(-0.02, 0.01, h);
                sky += _ApexSunColor.rgb * disc * 26.0h;

                // Moon and stars.
                float moonMu = dot(d, _ApexMoonDir.xyz);
                half moon = (half)smoothstep(0.99955, 0.9997, moonMu);
                half moonGlow = (half)pow(saturate(moonMu), 60.0) * 0.12h;
                sky += half3(0.75, 0.82, 1.0) * (moon * 2.2h + moonGlow) * (half)_ApexMoonDir.w;
                if (night > 0.05 && h > 0.0)
                {
                    float3 sp = d * 320.0;
                    float3 cell = floor(sp);
                    float hash = ApexHash13(cell);
                    float star = step(1.0 - 0.0035 * _StarDensity, hash);
                    float3 local = frac(sp) - 0.5;
                    float shape = saturate(1.0 - length(local) * 3.2);
                    half twinkle = (half)(0.6 + 0.4 * sin(APEX_TIME * 3.0 + hash * 200.0));
                    sky += (half)(star * shape * shape) * twinkle * (half)(night * smoothstep(0.0, 0.25, h)) * 1.6h;
                    // City light pollution near the horizon.
                    sky += half3(0.32, 0.17, 0.09) * (half)(night * exp(-max(h, 0.0) * 14.0)) * 0.45h;
                }

                // Clouds: curved layer, self-shadowed, lit by the sun (orange underbellies at dusk).
                if (h > -0.02)
                {
                    float coverage = _ApexCloudParams.x;
                    float2 wind = _ApexCloudParams.yz * APEX_TIME;
                    float2 uv = d.xz / (h + 0.12) * 0.42 + wind;
                    half dens = CloudDensity(uv, coverage);
                    half densSun = CloudDensity(uv + sun.xz * 0.06, coverage);
                    half lit = saturate(0.55h + (dens - densSun) * 2.6h);
                    half3 ambientCloud = lerp(_ApexSkyHorizon.rgb, _ApexSkyZenith.rgb, 0.4h) * 1.1h;
                    half silver = (half)pow(saturate(mu), 5.0) * (1.0h - dens) * 2.2h;
                    half3 cloudCol = ambientCloud * lerp(0.55h, 1.0h, lit) + _ApexSunColor.rgb * (lit * 0.55h + silver) * (half)_ApexSunDir.w;
                    cloudCol = lerp(cloudCol, cloudCol * 0.35h, (half)saturate(coverage * 1.4 - 0.6));
                    cloudCol += half3(0.75, 0.8, 1.0) * (half)flash * 3.0h * dens;
                    cloudCol += half3(0.06, 0.05, 0.05) * (half)night;
                    half fade = (half)smoothstep(-0.02, 0.16, h);
                    sky = lerp(sky, cloudCol, dens * fade * 0.92h);
                }
                sky += half3(0.7, 0.75, 0.9) * (half)flash * 0.35h;
                return half4(max(sky, 0.0h), 1.0h);
            }
            ENDHLSL
        }
    }
    FallBack Off
}
