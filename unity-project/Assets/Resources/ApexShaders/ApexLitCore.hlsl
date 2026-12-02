#ifndef APEX_LIT_CORE_INCLUDED
#define APEX_LIT_CORE_INCLUDED

#include "ApexLighting.hlsl"

TEXTURE2D(_BaseMap); SAMPLER(sampler_BaseMap);

CBUFFER_START(UnityPerMaterial)
    float4 _BaseMap_ST;
    half4 _BaseColor;
    half _Smoothness;
    half _Wetness;
    half _EmissionBoost;
    half _LampLit;
CBUFFER_END

struct LitAttributes
{
    float4 positionOS : POSITION;
    float3 normalOS   : NORMAL;
    half4  color      : COLOR;     // rgb albedo (sRGB), a smoothness
    float2 uv0        : TEXCOORD0;
    float2 uv1        : TEXCOORD1; // x metallic, y emission code (see PropFactory.Emit)
    UNITY_VERTEX_INPUT_INSTANCE_ID
};

struct LitVaryings
{
    float4 positionCS  : SV_POSITION;
    float3 positionWS  : TEXCOORD0;
    half3  normalWS    : TEXCOORD1;
    half4  color       : TEXCOORD2;
    float2 uv0         : TEXCOORD3;
    float2 uv1         : TEXCOORD4;
    half3  vertexLight : TEXCOORD5;
    UNITY_VERTEX_INPUT_INSTANCE_ID
    UNITY_VERTEX_OUTPUT_STEREO
};

LitVaryings LitVert(LitAttributes v)
{
    LitVaryings o = (LitVaryings)0;
    UNITY_SETUP_INSTANCE_ID(v);
    UNITY_TRANSFER_INSTANCE_ID(v, o);
    UNITY_INITIALIZE_VERTEX_OUTPUT_STEREO(o);
    VertexPositionInputs pos = GetVertexPositionInputs(v.positionOS.xyz);
    o.positionCS = pos.positionCS;
    o.positionWS = pos.positionWS;
    o.normalWS = (half3)TransformObjectToWorldNormal(v.normalOS);
    o.color = v.color;
    o.uv0 = v.uv0;
    o.uv1 = v.uv1;
    o.vertexLight = ApexVertexLights(pos.positionWS, o.normalWS);
    return o;
}

// Must match WorldMap.SignalState: 0 green, 1 amber, 2 red.
int ApexSignalState(float3 posWS, float axis)
{
    float ix = round(posWS.x / 100.0);
    float iz = round(posWS.z / 100.0);
    const float cycle = 26.0;
    float offset = frac(ix * 0.6180339 + iz * 0.4142135) * cycle;
    float p = frac((APEX_TIME + offset) / cycle);
    if (axis > 0.5) p = frac(p + 0.5);
    if (p < 0.43) return 0;
    if (p < 0.5) return 1;
    return 2;
}

half3 ApexEmission(float code, half3 raw, float3 posWS, inout half3 albedo, inout half smoothness, inout half3 N)
{
    half night = (half)APEX_NIGHT;
    half3 e = 0;
    if (code < 0.5) return e;
    if (code < 1.5) e = raw * (0.25h + 5.5h * night);                         // headlights
    else if (code < 2.5) e = raw * (0.35h + 2.8h * night);                    // taillights
    else if (code < 3.5) e = raw * (0.03h + 9.0h * night);                    // warm lamps / signs
    else if (code < 4.5)
    {
        half flicker = (half)(0.93 + 0.07 * sin(APEX_TIME * 50.0 + ApexHash12(floor(posWS.xz)) * 100.0));
        e = raw * (0.6h + 7.5h * night) * flicker;                             // neon
    }
    else if (code < 6.5)
    {
        int state = ApexSignalState(posWS, code > 5.5 ? 1.0 : 0.0);
        int bulb = raw.r > 0.8h && raw.g < 0.5h ? 2 : (raw.g > 0.8h && raw.r < 0.5h ? 0 : 1);
        half on = state == bulb ? 1.0h : 0.0h;
        e = raw * on * (3.0h + 5.0h * night);
        albedo = lerp(albedo * 0.15h, albedo, on);
    }
    else if (code < 7.5)
    {
        half scan = (half)(0.9 + 0.1 * sin(APEX_TIME * 3.0 + posWS.x * 0.7 + posWS.z * 0.3));
        e = raw * (1.3h + 3.8h * night) * scan;                                // billboards / screens
    }
    else if (code < 8.5)
    {
        float phase = frac(APEX_TIME * 2.2 + ApexHash12(floor(posWS.xz * 0.2)));
        half on = raw.r > raw.b ? (phase < 0.5 ? 1.0h : 0.0h) : (phase >= 0.5 ? 1.0h : 0.0h);
        e = raw * on * (4.0h + 6.0h * night);                                  // police light bar
    }
    else if (code < 9.5)
    {
        float2 p = posWS.xz;
        half4 n1 = ApexNoise(p * 0.35 + APEX_TIME * float2(0.03, 0.02));
        half4 n2 = ApexNoise(p * 0.55 - APEX_TIME * float2(0.02, 0.035));
        N = normalize(N + half3(n1.r + n2.g - 1.0h, 0, n1.g + n2.r - 1.0h) * 0.08h);
        smoothness = 0.98h;
        e = raw * (0.02h + 1.8h * night);                                       // pool water + underwater lights
    }
    else
    {
        half blink = frac(APEX_TIME * 0.75 + ApexHash12(floor(posWS.xz))) < 0.12 ? 1.0h : 0.0h;
        e = raw * blink * (3.0h + 9.0h * night);                                // aviation beacons
    }
    return e * (half)max(_EmissionBoost, 0.0);
}

half4 LitFrag(LitVaryings i) : SV_Target
{
    UNITY_SETUP_INSTANCE_ID(i);
    float3 posWS = i.positionWS;
    half3 N = normalize(i.normalWS);
    half3 V = GetWorldSpaceNormalizeViewDir(posWS);
    half4 tex = SAMPLE_TEXTURE2D(_BaseMap, sampler_BaseMap, i.uv0 * _BaseMap_ST.xy + _BaseMap_ST.zw);
    half3 raw = ApexSrgb(i.color.rgb);
    half3 albedo = raw * tex.rgb * _BaseColor.rgb;
    half smoothness = saturate(i.color.a * _Smoothness);
    half metallic = (half)saturate(i.uv1.x);
    half3 emission = ApexEmission(round(i.uv1.y), raw * _BaseColor.rgb, posWS, albedo, smoothness, N);

    half upFacing = saturate(N.y * 2.0h);
    ApexApplyWetness(albedo, smoothness, 0.3h * _Wetness * upFacing, 0);

    if (_LampLit > 0.5 && posWS.y < 14.0 && APEX_NIGHT > 0.02)
    {
        half3 lampDiffuse, lampSpecular;
        ApexStreetLamps(posWS, N, V, 1.0h - smoothness, 1.0h, lampDiffuse, lampSpecular);
        emission += lampDiffuse * albedo * 0.8h + lampSpecular * 0.6h;
    }
    return ApexShadePBR(posWS, N, i.positionCS, i.vertexLight, albedo, metallic, smoothness, 1, emission);
}

// ---- shadow + depth passes -------------------------------------------------------------------

struct LitDepthVaryings
{
    float4 positionCS : SV_POSITION;
    half3 normalWS : TEXCOORD0;
    UNITY_VERTEX_INPUT_INSTANCE_ID
    UNITY_VERTEX_OUTPUT_STEREO
};

LitDepthVaryings LitShadowVert(LitAttributes v)
{
    LitDepthVaryings o = (LitDepthVaryings)0;
    UNITY_SETUP_INSTANCE_ID(v);
    float3 positionWS = TransformObjectToWorld(v.positionOS.xyz);
    float3 normalWS = TransformObjectToWorldNormal(v.normalOS);
    o.positionCS = ApexShadowPositionCS(positionWS, normalWS);
    return o;
}

LitDepthVaryings LitDepthVert(LitAttributes v)
{
    LitDepthVaryings o = (LitDepthVaryings)0;
    UNITY_SETUP_INSTANCE_ID(v);
    UNITY_TRANSFER_INSTANCE_ID(v, o);
    UNITY_INITIALIZE_VERTEX_OUTPUT_STEREO(o);
    o.positionCS = TransformObjectToHClip(v.positionOS.xyz);
    o.normalWS = (half3)TransformObjectToWorldNormal(v.normalOS);
    return o;
}

half4 LitShadowFrag(LitDepthVaryings i) : SV_Target { return 0; }
half LitDepthFrag(LitDepthVaryings i) : SV_Target { return (half)i.positionCS.z; }
half4 LitDepthNormalsFrag(LitDepthVaryings i) : SV_Target { return ApexPackDepthNormal(i.normalWS); }

#endif
