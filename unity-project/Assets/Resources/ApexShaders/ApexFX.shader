Shader "Apex/FX"
{
    Properties
    {
        _TintColor ("Tint", Color) = (1, 1, 1, 1)
        _Intensity ("Intensity", Float) = 1
        _Mode ("Shape (0 line, 1 soft dot, 2 ring, 3 raw, 4 streak)", Float) = 0
        [Enum(UnityEngine.Rendering.BlendMode)] _SrcBlend ("Src Blend", Float) = 1
        [Enum(UnityEngine.Rendering.BlendMode)] _DstBlend ("Dst Blend", Float) = 1
    }
    SubShader
    {
        Tags { "Queue" = "Transparent" "RenderType" = "Transparent" "RenderPipeline" = "UniversalPipeline" "IgnoreProjector" = "True" }
        Blend [_SrcBlend] [_DstBlend]
        ZWrite Off
        Cull Off

        Pass
        {
            Name "Unlit"
            Tags { "LightMode" = "UniversalForward" }

            HLSLPROGRAM
            #pragma target 3.0
            #pragma vertex FxVert
            #pragma fragment FxFrag
            #pragma multi_compile_instancing

            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "ApexCommon.hlsl"

            CBUFFER_START(UnityPerMaterial)
                half4 _TintColor;
                half _Intensity;
                half _Mode;
                half _SrcBlend;
                half _DstBlend;
            CBUFFER_END

            struct FxAttributes
            {
                float4 positionOS : POSITION;
                half4 color : COLOR;
                float2 uv : TEXCOORD0;
                UNITY_VERTEX_INPUT_INSTANCE_ID
            };

            struct FxVaryings
            {
                float4 positionCS : SV_POSITION;
                half4 color : COLOR;
                float2 uv : TEXCOORD0;
                float3 positionWS : TEXCOORD1;
                UNITY_VERTEX_OUTPUT_STEREO
            };

            FxVaryings FxVert(FxAttributes v)
            {
                FxVaryings o;
                UNITY_SETUP_INSTANCE_ID(v);
                UNITY_INITIALIZE_VERTEX_OUTPUT_STEREO(o);
                VertexPositionInputs pos = GetVertexPositionInputs(v.positionOS.xyz);
                o.positionCS = pos.positionCS;
                o.positionWS = pos.positionWS;
                o.color = v.color;
                o.uv = v.uv;
                return o;
            }

            half4 FxFrag(FxVaryings i) : SV_Target
            {
                half shape = 1.0h;
                if (_Mode < 0.5h)
                {
                    half across = abs(i.uv.y * 2.0h - 1.0h);
                    shape = pow(saturate(1.0h - across), 1.6h);
                }
                else if (_Mode < 1.5h)
                {
                    half r = length(i.uv * 2.0h - 1.0h);
                    shape = pow(saturate(1.0h - r), 2.0h);
                }
                else if (_Mode < 2.5h)
                {
                    half r = length(i.uv * 2.0h - 1.0h);
                    shape = saturate(1.0h - abs(r - 0.8h) * 6.0h) * saturate(1.0h - r);
                }
                else if (_Mode > 3.5h)
                {
                    half across = abs(i.uv.x * 2.0h - 1.0h);
                    shape = saturate(1.0h - across) * saturate(i.uv.y * 3.0h);
                }
                half4 c = i.color * _TintColor;
                half a = saturate(c.a * shape);
                half3 rgb = c.rgb * _Intensity;
                // Additive (One One) uses premultiplied output; alpha blending uses straight alpha.
                if (_DstBlend > 0.5h && _DstBlend < 1.5h) return half4(rgb * a, a);
                return half4(rgb, a);
            }
            ENDHLSL
        }
    }
    FallBack Off
}
