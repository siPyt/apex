#ifndef APEX_FOLIAGE_CORE_INCLUDED
#define APEX_FOLIAGE_CORE_INCLUDED

#include "ApexLighting.hlsl"

CBUFFER_START(UnityPerMaterial)
    half _WindScale;
CBUFFER_END

struct FoliageAttributes
{
    float4 positionOS : POSITION;
    float3 normalOS   : NORMAL;
    half4  color      : COLOR;     // rgb albedo (sRGB), a wind weight
    float2 uv0        : TEXCOORD0;
    float2 uv1        : TEXCOORD1; // x translucency
    UNITY_VERTEX_INPUT_INSTANCE_ID
};

struct FoliageVaryings
{
    float4 positionCS  : SV_POSITION;
    float3 positionWS  : TEXCOORD0;
    half3  normalWS    : TEXCOORD1;
    half4  color       : TEXCOORD2;
    float2 uv1         : TEXCOORD3;
    half3  vertexLight : TEXCOORD4;
    UNITY_VERTEX_INPUT_INSTANCE_ID
    UNITY_VERTEX_OUTPUT_STEREO
};

float3 ApexWindOffset(float3 posWS, half weight)
{
    float w = weight * weight * _WindScale;
    float strength = _ApexWind.z;
    float phase = dot(posWS.xz, float2(0.071, 0.053));
    float sway = sin(APEX_TIME * (1.1 + strength) + phase) * 0.5 + sin(APEX_TIME * 2.3 + phase * 1.7) * 0.25;
    float3 windDir = float3(_ApexWind.x, 0.0, _ApexWind.y);
    float3 offset = windDir * (sway * (0.15 + 0.65 * strength) + _ApexWind.w * 0.45) * w * 1.2;
    offset += float3(sin(APEX_TIME * 7.0 + phase * 13.0), 0.0, cos(APEX_TIME * 6.3 + phase * 11.0)) * 0.05 * w * (0.3 + strength);
    offset.y -= w * strength * 0.18;
    return offset;
}

FoliageVaryings FoliageVert(FoliageAttributes v)
{
    FoliageVaryings o = (FoliageVaryings)0;
    UNITY_SETUP_INSTANCE_ID(v);
    UNITY_TRANSFER_INSTANCE_ID(v, o);
    UNITY_INITIALIZE_VERTEX_OUTPUT_STEREO(o);
    float3 positionWS = TransformObjectToWorld(v.positionOS.xyz);
    positionWS += ApexWindOffset(positionWS, v.color.a);
    o.positionWS = positionWS;
    o.positionCS = TransformWorldToHClip(positionWS);
    o.normalWS = (half3)TransformObjectToWorldNormal(v.normalOS);
    o.color = v.color;
    o.uv1 = v.uv1;
    o.vertexLight = ApexVertexLights(positionWS, o.normalWS);
    return o;
}

half4 FoliageFrag(FoliageVaryings i, FRONT_FACE_TYPE facing : FRONT_FACE_SEMANTIC) : SV_Target
{
    UNITY_SETUP_INSTANCE_ID(i);
    float3 posWS = i.positionWS;
    half3 N = normalize(i.normalWS) * (IS_FRONT_VFACE(facing, 1.0h, -1.0h));
    half3 V = GetWorldSpaceNormalizeViewDir(posWS);
    half4 n = ApexNoise(posWS.xz * 0.45 + posWS.y * 0.3);
    half3 albedo = ApexSrgb(i.color.rgb) * lerp(0.82h, 1.12h, n.r);
    half smoothness = 0.3h;
    ApexApplyWetness(albedo, smoothness, 0.2h, 0);

    // Sun shining through leaves (palm fronds glow at golden hour).
    half3 L = (half3)_ApexSunDir.xyz;
    half back = pow(saturate(dot(V, -L)), 3.0h) * (half)i.uv1.x * (half)_ApexSunDir.w;
    half3 emission = albedo * (half3)_ApexSunColor.rgb * back * 0.55h;

    if (posWS.y < 14.0 && APEX_NIGHT > 0.02)
    {
        half3 lampDiffuse, lampSpecular;
        ApexStreetLamps(posWS, N, V, 0.7h, 1.0h, lampDiffuse, lampSpecular);
        emission += lampDiffuse * albedo * 0.9h;
    }
    return ApexShadePBR(posWS, N, i.positionCS, i.vertexLight, albedo, 0, smoothness, 1, emission);
}

struct FoliageDepthVaryings
{
    float4 positionCS : SV_POSITION;
    half3 normalWS : TEXCOORD0;
    UNITY_VERTEX_INPUT_INSTANCE_ID
    UNITY_VERTEX_OUTPUT_STEREO
};

FoliageDepthVaryings FoliageShadowVert(FoliageAttributes v)
{
    FoliageDepthVaryings o = (FoliageDepthVaryings)0;
    UNITY_SETUP_INSTANCE_ID(v);
    float3 positionWS = TransformObjectToWorld(v.positionOS.xyz);
    positionWS += ApexWindOffset(positionWS, v.color.a);
    o.positionCS = ApexShadowPositionCS(positionWS, TransformObjectToWorldNormal(v.normalOS));
    return o;
}

FoliageDepthVaryings FoliageDepthVert(FoliageAttributes v)
{
    FoliageDepthVaryings o = (FoliageDepthVaryings)0;
    UNITY_SETUP_INSTANCE_ID(v);
    UNITY_TRANSFER_INSTANCE_ID(v, o);
    UNITY_INITIALIZE_VERTEX_OUTPUT_STEREO(o);
    float3 positionWS = TransformObjectToWorld(v.positionOS.xyz);
    positionWS += ApexWindOffset(positionWS, v.color.a);
    o.positionCS = TransformWorldToHClip(positionWS);
    o.normalWS = (half3)TransformObjectToWorldNormal(v.normalOS);
    return o;
}

half4 FoliageShadowFrag(FoliageDepthVaryings i) : SV_Target { return 0; }
half FoliageDepthFrag(FoliageDepthVaryings i) : SV_Target { return (half)i.positionCS.z; }

half4 FoliageDepthNormalsFrag(FoliageDepthVaryings i, FRONT_FACE_TYPE facing : FRONT_FACE_SEMANTIC) : SV_Target
{
    return ApexPackDepthNormal(i.normalWS * IS_FRONT_VFACE(facing, 1.0h, -1.0h));
}

#endif
