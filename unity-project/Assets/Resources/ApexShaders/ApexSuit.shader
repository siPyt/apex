Shader "Apex/Suit"
{
    Properties
    {
        _SuitTint ("Suit Tint", Color) = (0.035, 0.038, 0.048, 1)
        _EdgeColor ("Plate Edge", Color) = (0.32, 0.34, 0.38, 1)
        _GlowColor ("Energy Glow", Color) = (0.15, 0.75, 1.0, 1)
        _Charge ("Charge", Range(0, 1)) = 0.2
        _PlateScale ("Plate Scale", Float) = 2.2
    }
    SubShader
    {
        Tags { "RenderType" = "Opaque" "RenderPipeline" = "UniversalPipeline" "Queue" = "Geometry" }
        LOD 300

        HLSLINCLUDE
        #include "ApexLighting.hlsl"

        CBUFFER_START(UnityPerMaterial)
            half4 _SuitTint;
            half4 _EdgeColor;
            half4 _GlowColor;
            half _Charge;
            float _PlateScale;
        CBUFFER_END

        struct SuitAttributes
        {
            float4 positionOS : POSITION;
            float3 normalOS   : NORMAL;
            float2 uv0        : TEXCOORD0;
            float2 uv2        : TEXCOORD2;  // x = baked muscle crest (-1 groove .. +1 taut belly; 0 when absent)
            UNITY_VERTEX_INPUT_INSTANCE_ID
        };

        struct SuitVaryings
        {
            float4 positionCS  : SV_POSITION;
            float3 positionWS  : TEXCOORD0;
            half3  normalWS    : TEXCOORD1;
            float2 uv0         : TEXCOORD2;
            half3  vertexLight : TEXCOORD3;
            half   crest       : TEXCOORD4;
            UNITY_VERTEX_INPUT_INSTANCE_ID
            UNITY_VERTEX_OUTPUT_STEREO
        };
        ENDHLSL

        Pass
        {
            Name "ForwardLit"
            Tags { "LightMode" = "UniversalForward" }
            ZWrite On
            Cull Back

            HLSLPROGRAM
            #pragma target 3.0
            #pragma vertex SuitVert
            #pragma fragment SuitFrag
            #pragma multi_compile _ _MAIN_LIGHT_SHADOWS _MAIN_LIGHT_SHADOWS_CASCADE
            #pragma multi_compile _ _ADDITIONAL_LIGHTS_VERTEX _ADDITIONAL_LIGHTS
            #pragma multi_compile_fragment _ _SHADOWS_SOFT _SHADOWS_SOFT_LOW _SHADOWS_SOFT_MEDIUM _SHADOWS_SOFT_HIGH
            #pragma multi_compile_fragment _ _REFLECTION_PROBE_BLENDING
            #pragma multi_compile_fragment _ _REFLECTION_PROBE_BOX_PROJECTION
            #pragma multi_compile_fragment _ _REFLECTION_PROBE_ATLAS
            #pragma multi_compile_fragment _ _SCREEN_SPACE_OCCLUSION
            #pragma multi_compile _ _CLUSTER_LIGHT_LOOP

            SuitVaryings SuitVert(SuitAttributes v)
            {
                SuitVaryings o = (SuitVaryings)0;
                UNITY_SETUP_INSTANCE_ID(v);
                UNITY_TRANSFER_INSTANCE_ID(v, o);
                UNITY_INITIALIZE_VERTEX_OUTPUT_STEREO(o);
                VertexPositionInputs pos = GetVertexPositionInputs(v.positionOS.xyz);
                o.positionCS = pos.positionCS;
                o.positionWS = pos.positionWS;
                o.normalWS = (half3)TransformObjectToWorldNormal(v.normalOS);
                o.uv0 = v.uv0;
                o.crest = (half)v.uv2.x;
                o.vertexLight = ApexVertexLights(pos.positionWS, o.normalWS);
                return o;
            }

            half4 SuitFrag(SuitVaryings i) : SV_Target
            {
                UNITY_SETUP_INSTANCE_ID(i);
                half3 N = normalize(i.normalWS);
                half3 V = GetWorldSpaceNormalizeViewDir(i.positionWS);
                float2 uv = i.uv0 * _PlateScale;
                half4 cell = ApexNoise(uv * 0.9);
                half4 fine = ApexNoise(uv * 7.0);
                // Worley edge distance in the noise B channel: small = plate seam.
                half seam = 1.0h - (half)smoothstep(0.03, 0.08, cell.b);
                half edge = (half)(smoothstep(0.08, 0.12, cell.b) * (1.0 - smoothstep(0.12, 0.2, cell.b)));

                float2 fw = fwidth(i.uv0) * 220.0;
                float2 weaveUv = i.uv0 * 220.0;
                half weave = (half)(abs(frac(weaveUv.x + weaveUv.y * 0.5) - 0.5) * 2.0);
                half weaveFade = (half)saturate(1.0 - max(fw.x, fw.y));

                half3 albedo = _SuitTint.rgb * lerp(0.82h, 1.12h, cell.r) * lerp(1.0h, lerp(0.85h, 1.1h, weave), weaveFade);
                // Form-fitting compression panels: subtle seams so the sculpted anatomy reads first.
                albedo = lerp(albedo, _EdgeColor.rgb, edge * 0.35h);
                albedo *= 1.0h - seam * 0.35h;
                // Muscle definition: carved grooves sink into cavity shadow, taut bellies catch a stretched-fabric sheen.
                half groove = saturate(-i.crest);
                half belly = saturate(i.crest);
                albedo *= lerp(1.0h, 0.4h, groove) * (1.0h + belly * 0.22h);
                half smoothness = saturate(lerp(0.52h, 0.36h, seam) + fine.g * 0.08h + belly * 0.16h - groove * 0.14h);
                half metallic = lerp(0.3h, 0.6h, edge);
                ApexApplyWetness(albedo, smoothness, 0.15h, 0);

                // Energy veins along a subset of the seams, pulsing; brighter while charging.
                half vein = seam * (half)step(0.58, cell.g);
                half pulse = (half)(0.45 + 0.55 * sin(APEX_TIME * 3.2 + i.uv0.y * 24.0 + cell.a * 6.0));
                half charge = saturate(_Charge);
                half3 emission = _GlowColor.rgb * vein * pulse * (0.35h + charge * 3.5h + (half)APEX_NIGHT * 0.6h);
                half rim = pow(1.0h - saturate(dot(N, V)), 4.0h);
                emission += _GlowColor.rgb * rim * (0.08h + charge * 0.6h) * (0.4h + (half)APEX_NIGHT);

                return ApexShadePBR(i.positionWS, N, i.positionCS, i.vertexLight, albedo, metallic, smoothness, 1, emission);
            }
            ENDHLSL
        }

        Pass
        {
            Name "ShadowCaster"
            Tags { "LightMode" = "ShadowCaster" }
            ZWrite On
            ZTest LEqual
            ColorMask 0
            Cull Back

            HLSLPROGRAM
            #pragma target 3.0
            #pragma vertex SuitShadowVert
            #pragma fragment SuitShadowFrag
            #pragma multi_compile_vertex _ _CASTING_PUNCTUAL_LIGHT_SHADOW

            SuitVaryings SuitShadowVert(SuitAttributes v)
            {
                SuitVaryings o = (SuitVaryings)0;
                float3 positionWS = TransformObjectToWorld(v.positionOS.xyz);
                o.positionCS = ApexShadowPositionCS(positionWS, TransformObjectToWorldNormal(v.normalOS));
                return o;
            }

            half4 SuitShadowFrag(SuitVaryings i) : SV_Target { return 0; }
            ENDHLSL
        }

        Pass
        {
            Name "DepthOnly"
            Tags { "LightMode" = "DepthOnly" }
            ZWrite On
            ColorMask R

            HLSLPROGRAM
            #pragma target 3.0
            #pragma vertex SuitDepthVert
            #pragma fragment SuitDepthFrag

            SuitVaryings SuitDepthVert(SuitAttributes v)
            {
                SuitVaryings o = (SuitVaryings)0;
                o.positionCS = TransformObjectToHClip(v.positionOS.xyz);
                o.normalWS = (half3)TransformObjectToWorldNormal(v.normalOS);
                return o;
            }

            half SuitDepthFrag(SuitVaryings i) : SV_Target { return (half)i.positionCS.z; }
            ENDHLSL
        }

        Pass
        {
            Name "DepthNormals"
            Tags { "LightMode" = "DepthNormals" }
            ZWrite On

            HLSLPROGRAM
            #pragma target 3.0
            #pragma vertex SuitDepthNormalsVert
            #pragma fragment SuitDepthNormalsFrag

            SuitVaryings SuitDepthNormalsVert(SuitAttributes v)
            {
                SuitVaryings o = (SuitVaryings)0;
                o.positionCS = TransformObjectToHClip(v.positionOS.xyz);
                o.normalWS = (half3)TransformObjectToWorldNormal(v.normalOS);
                return o;
            }

            half4 SuitDepthNormalsFrag(SuitVaryings i) : SV_Target { return ApexPackDepthNormal(i.normalWS); }
            ENDHLSL
        }
    }
    FallBack Off
}
