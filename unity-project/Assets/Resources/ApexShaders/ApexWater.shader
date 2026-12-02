Shader "Apex/Water"
{
    Properties
    {
        _DeepColor ("Deep Colour", Color) = (0.0, 0.05, 0.09, 1)
        _ShallowColor ("Shallow Colour", Color) = (0.04, 0.42, 0.40, 1)
        _MurkColor ("Marsh Colour", Color) = (0.08, 0.09, 0.04, 1)
        _WaveAmplitude ("Wave Amplitude", Float) = 1
    }
    SubShader
    {
        Tags { "RenderType" = "Opaque" "RenderPipeline" = "UniversalPipeline" "Queue" = "Geometry+10" }
        LOD 300

        Pass
        {
            Name "ForwardLit"
            Tags { "LightMode" = "UniversalForward" }
            ZWrite On
            Cull Back

            HLSLPROGRAM
            #pragma target 3.0
            #pragma vertex WaterVert
            #pragma fragment WaterFrag
            #pragma multi_compile _ _MAIN_LIGHT_SHADOWS _MAIN_LIGHT_SHADOWS_CASCADE
            #pragma multi_compile_fragment _ _SHADOWS_SOFT _SHADOWS_SOFT_LOW _SHADOWS_SOFT_MEDIUM _SHADOWS_SOFT_HIGH
            #pragma multi_compile_fragment _ _REFLECTION_PROBE_BLENDING
            #pragma multi_compile_fragment _ _REFLECTION_PROBE_BOX_PROJECTION
            #pragma multi_compile_fragment _ _REFLECTION_PROBE_ATLAS
            #pragma multi_compile _ _CLUSTER_LIGHT_LOOP

            #include "ApexLighting.hlsl"

            CBUFFER_START(UnityPerMaterial)
                half4 _DeepColor;
                half4 _ShallowColor;
                half4 _MurkColor;
                float _WaveAmplitude;
            CBUFFER_END

            struct WaterAttributes
            {
                float4 positionOS : POSITION;
            };

            struct WaterVaryings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                float3 normalWS   : TEXCOORD1;
                float4 info       : TEXCOORD2; // x crest, y shallow, z murk, w distance fade
            };

            void Gerstner(float2 p, float2 dir, float wavelength, float steepness, float amp, inout float3 offset, inout float3 tangent, inout float3 binormal)
            {
                float k = 6.28318 / wavelength;
                float c = sqrt(9.8 / k);
                float f = k * (dot(dir, p) - c * APEX_TIME);
                float a = amp;
                float q = steepness / max(k * a * 4.0, 0.0001);
                q = min(q, 1.0);
                float s = sin(f), co = cos(f);
                offset += float3(dir.x * q * a * co, a * s, dir.y * q * a * co);
                tangent += float3(-dir.x * dir.x * q * a * k * s, dir.x * a * k * co, -dir.x * dir.y * q * a * k * s);
                binormal += float3(-dir.x * dir.y * q * a * k * s, dir.y * a * k * co, -dir.y * dir.y * q * a * k * s);
            }

            WaterVaryings WaterVert(WaterAttributes v)
            {
                WaterVaryings o = (WaterVaryings)0;
                float3 positionWS = TransformObjectToWorld(v.positionOS.xyz);
                float dist = length(positionWS.xz - _WorldSpaceCameraPos.xz);
                float fade = saturate(1.0 - dist / 2200.0);
                float2 bathyUv = positionWS.xz * _ApexBathyParams.x + _ApexBathyParams.y;
                half4 bathy = SAMPLE_TEXTURE2D_LOD(_ApexBathyTex, sampler_ApexBathyTex, bathyUv, 0);
                float shallow = bathy.r;
                float wind = _ApexWind.z;
                float amp = _WaveAmplitude * fade * lerp(1.0, 0.25, shallow) * (0.55 + 0.9 * wind) * (1.0 - bathy.g * 0.9);
                float3 offset = 0;
                float3 tangent = float3(1, 0, 0);
                float3 binormal = float3(0, 0, 1);
                float2 wd = normalize(float2(_ApexWind.x, _ApexWind.y) + float2(0.001, 0.0));
                float2 wd2 = float2(wd.y, -wd.x);
                Gerstner(positionWS.xz, wd, 38.0, 0.35, 0.42 * amp, offset, tangent, binormal);
                Gerstner(positionWS.xz, normalize(wd + wd2 * 0.6), 21.0, 0.3, 0.22 * amp, offset, tangent, binormal);
                Gerstner(positionWS.xz, normalize(wd - wd2 * 0.8), 12.0, 0.25, 0.12 * amp, offset, tangent, binormal);
                Gerstner(positionWS.xz, normalize(wd2 - wd * 0.3), 6.5, 0.2, 0.05 * amp, offset, tangent, binormal);
                positionWS += offset;
                o.positionWS = positionWS;
                o.positionCS = TransformWorldToHClip(positionWS);
                o.normalWS = normalize(cross(binormal, tangent));
                o.info = float4(saturate(offset.y / max(0.6 * amp, 0.05) * 0.5 + 0.5), shallow, bathy.g, fade);
                return o;
            }

            half4 WaterFrag(WaterVaryings i) : SV_Target
            {
                float3 posWS = i.positionWS;
                half3 V = GetWorldSpaceNormalizeViewDir(posWS);
                float dist = length(posWS - _WorldSpaceCameraPos.xyz);
                float2 p = posWS.xz;
                float2 wind = float2(_ApexWind.x, _ApexWind.y);
                half3 n1 = SAMPLE_TEXTURE2D(_ApexWaterNormalTex, sampler_ApexWaterNormalTex, p * 0.031 + wind * APEX_TIME * 0.011).xyz * 2.0h - 1.0h;
                half3 n2 = SAMPLE_TEXTURE2D(_ApexWaterNormalTex, sampler_ApexWaterNormalTex, p * 0.093 - wind.yx * APEX_TIME * 0.019).xyz * 2.0h - 1.0h;
                half3 n3 = SAMPLE_TEXTURE2D(_ApexWaterNormalTex, sampler_ApexWaterNormalTex, p * 0.0045 + APEX_TIME * 0.002).xyz * 2.0h - 1.0h;
                half detail = (half)lerp(0.55, 0.12, saturate(dist / 1800.0)) * (half)(1.0 - i.info.z * 0.7);
                half3 Ng = normalize((half3)i.normalWS);
                half2 slope = (n1.xy + n2.xy * 0.6h) * detail + n3.xy * 0.18h;
                half3 N = normalize(half3(Ng.x + slope.x, Ng.y, Ng.z + slope.y));

                half NdotV = saturate(dot(N, V));
                half fresnel = 0.02h + 0.98h * pow(1.0h - NdotV, 5.0h);
                half3 R = reflect(-V, N);
                R.y = abs(R.y);
                float2 screenUv = GetNormalizedScreenSpaceUV(i.positionCS);
                half3 reflection = GlossyEnvironmentReflection(R, posWS, 0.05h, 1.0h, screenUv);

                Light mainLight = GetMainLight(TransformWorldToShadowCoord(posWS));
                half shadow = mainLight.shadowAttenuation;
                half3 L = mainLight.direction;
                half3 sunCol = mainLight.color;
                half3 H = normalize(L + V);
                half NdotH = saturate(dot(N, H));
                half3 spec = sunCol * (pow(NdotH, 900.0h) * 45.0h + pow(NdotH, 80.0h) * 0.5h) * shadow * (half)_ApexSunDir.w;

                half shallow = (half)i.info.y;
                half3 body = lerp(_DeepColor.rgb, _ShallowColor.rgb, shallow * shallow);
                body = lerp(body, _MurkColor.rgb, (half)i.info.z);
                half3 ambient = SampleSH(half3(0, 1, 0));
                half3 bodyLit = body * (ambient + sunCol * saturate(L.y) * 0.55h * lerp(0.5h, 1.0h, shadow));
                half sss = pow(saturate(dot(V, -L + N * 0.35h)), 4.0h) * (half)i.info.x;
                bodyLit += sunCol * _ShallowColor.rgb * sss * 1.4h * (half)_ApexSunDir.w;

                half4 nFoam = ApexNoise(p * 0.22 + APEX_TIME * 0.03);
                half crestFoam = (half)(smoothstep(0.72, 0.95, i.info.x) * smoothstep(0.45, 0.8, nFoam.r) * i.info.w * (0.3 + _ApexWind.z));
                half shoreFoam = (half)(smoothstep(0.86, 1.0, shallow) * smoothstep(0.35, 0.75, ApexNoise(p * 0.08 - APEX_TIME * 0.05).g) * (1.0 - i.info.z));
                half foam = saturate(crestFoam + shoreFoam);

                half3 color = lerp(bodyLit, reflection, fresnel) + spec * (1.0h - foam);
                color = lerp(color, (ambient + sunCol * saturate(L.y) * shadow) * 0.85h, foam);

                // Night: city light glitter on the water.
                half glitter = pow(ApexNoise(p * 0.9 + APEX_TIME * float2(0.07, -0.05)).a, 12.0h) * (half)APEX_NIGHT * (half)(0.3 + shallow);
                color += half3(1.0, 0.72, 0.45) * glitter * 2.5h;

                color = ApexApplyFog(color, posWS);
                return half4(color, 1);
            }
            ENDHLSL
        }
    }
    FallBack Off
}
