#ifndef APEX_ROAD_CORE_INCLUDED
#define APEX_ROAD_CORE_INCLUDED

#include "ApexLighting.hlsl"

CBUFFER_START(UnityPerMaterial)
    half _RoadBrightness;
CBUFFER_END

struct RoadAttributes
{
    float4 positionOS : POSITION;
    float3 normalOS   : NORMAL;
    half4  color      : COLOR;     // rgb albedo, a: 1 running surface / 0 concrete structure
    float2 uv0        : TEXCOORD0; // lateral metres, distance along (m)
    float2 uv1        : TEXCOORD1; // x deck kind, y lanes per side (runways: length)
    UNITY_VERTEX_INPUT_INSTANCE_ID
};

struct RoadVaryings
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

RoadVaryings RoadVert(RoadAttributes v)
{
    RoadVaryings o = (RoadVaryings)0;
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

half4 RoadFrag(RoadVaryings i) : SV_Target
{
    UNITY_SETUP_INSTANCE_ID(i);
    float3 posWS = i.positionWS;
    half3 N = normalize(i.normalWS);
    half3 V = GetWorldSpaceNormalizeViewDir(posWS);
    half4 nMid = ApexNoise(posWS.xz * 0.031 + 0.21);
    half4 nFine = ApexNoise(posWS.xz * 0.41);
    half3 albedo;
    half smoothness;
    half3 emission = 0;
    half porosity = 0.8h;
    half puddle = 0;

    if (i.color.a > 0.5h && N.y > 0.5h)
    {
        float lat = i.uv0.x;
        float along = i.uv0.y;
        float al = abs(lat);
        float kind = round(i.uv1.x);
        float lanes = i.uv1.y;
        float w = max(fwidth(lat) * 1.25, 0.02);
        albedo = ApexSrgb(half3(0.2, 0.2, 0.21)) * lerp(0.8h, 1.12h, nMid.g) * lerp(0.92h, 1.05h, nFine.r);
        smoothness = 0.2h + nFine.g * 0.1h;
        float white = 0;
        float yellow = 0;
        if (kind < 0.5)
        {
            // Interstate: yellow median edge, dashed lane lines, white outer edge, rumble shoulders.
            yellow += ApexBand(al, 0.85, 1.0, w);
            for (int k = 1; k < 4; k++)
            {
                if (k >= lanes) break;
                float x = 1.0 + k * 3.6;
                white += ApexBand(al, x - 0.07, x + 0.07, w) * step(frac(along / 12.0), 0.3);
            }
            white += ApexBand(al, 1.0 + lanes * 3.6, 1.15 + lanes * 3.6, w);
        }
        else if (kind < 2.5 || (kind > 4.5 && kind < 5.5))
        {
            yellow += ApexBand(al, 0.1, 0.24, w);
            white += ApexBand(al, 4.5, 4.65, w);
        }
        else if (kind < 3.5)
        {
            // Runway: centreline dashes, side stripes, threshold piano keys, rubber deposits.
            float len = max(lanes, 100.0);
            white += ApexBand(al, 0.0, 0.45, w) * step(frac(along / 50.0), 0.6);
            white += ApexBand(al, 28.4, 29.3, w);
            float threshold = step(along, 70.0) + step(len - 70.0, along);
            white += threshold * ApexBand(frac(lat / 3.6 + 0.5), 0.22, 0.78, w / 3.6) * step(al, 26.0) * step(8.0, abs(along - (along < 70.0 ? 35.0 : len - 35.0)) + 8.0);
            float tdz = (step(150.0, along) * step(along, 450.0) + step(len - 450.0, along) * step(along, len - 150.0));
            white += tdz * ApexBand(al, 9.0, 13.0, w) * step(frac(along / 75.0), 0.3);
            float rubber = tdz * smoothstep(12.0, 3.0, al) * nMid.r;
            albedo *= (half)(1.0 - rubber * 0.55);
        }
        else
        {
            yellow += ApexBand(al, 0.0, 0.15, w);
        }
        half wear = (half)(0.65 + 0.35 * nFine.b);
        half3 mark = ApexSrgb(half3(0.82, 0.82, 0.8)) * (half)saturate(white) + ApexSrgb(half3(0.86, 0.62, 0.12)) * (half)saturate(yellow);
        half markMask = (half)saturate(white + yellow) * wear;
        albedo = lerp(albedo, mark, markMask);
        puddle = (half)(smoothstep(0.62, 0.68, nMid.a) * APEX_WETNESS);
        porosity = 1.0h;

        if (kind < 0.5 && APEX_NIGHT > 0.02)
        {
            // Twin-arm median lamps every 50 m (mirrors TileMesher highway lamps).
            float2 duvdx = ddx(i.uv0), duvdy = ddy(i.uv0);
            float3 dpdx = ddx(posWS), dpdy = ddy(posWS);
            float det = duvdx.x * duvdy.y - duvdx.y * duvdy.x;
            if (abs(det) > 1e-8)
            {
                float3 tLat = normalize((dpdx * duvdy.y - dpdy * duvdx.y) / det);
                float3 tAlong = normalize((dpdy * duvdx.x - dpdx * duvdy.x) / det);
                float nearest = round((along - 25.0) / 50.0) * 50.0 + 25.0;
                half3 ld = 0, ls = 0;
                for (int s = -1; s <= 1; s += 2)
                {
                    for (int j = 0; j < 2; j++)
                    {
                        float a = nearest + (j == 0 ? 0.0 : (along > nearest ? 50.0 : -50.0));
                        float3 lp = posWS + tLat * (s * 3.45 - lat) + tAlong * (a - along) + float3(0, 11.9, 0);
                        ApexPointLight(lp, posWS, N, V, 1.0h - smoothness, 30.0, ld, ls);
                    }
                }
                half3 lampColor = half3(1.0, 0.74, 0.46) * 2.0h * (half)APEX_NIGHT;
                emission += (ld * albedo + ls) * lampColor;
            }
        }
    }
    else
    {
        // Concrete structure: piers, sides, barriers, soffits.
        float along = dot(posWS.xz, float2(0.7071, 0.7071));
        half4 n = ApexNoise(float2(along * 0.09, posWS.y * 0.06));
        albedo = ApexSrgb(i.color.rgb) * lerp(0.78h, 1.08h, n.r);
        half streak = ApexNoise(float2(along * 0.5, posWS.y * 0.025)).g;
        albedo *= lerp(1.0h, 0.7h, (half)smoothstep(0.55, 0.92, streak));
        if (N.y < -0.5h) albedo *= 0.55h;
        smoothness = 0.18h;
        porosity = 0.5h;
    }

    ApexApplyWetness(albedo, smoothness, porosity, puddle);
    albedo *= (half)max(_RoadBrightness, 0.001);
    return ApexShadePBR(posWS, N, i.positionCS, i.vertexLight, albedo, 0, smoothness, 1, emission);
}

struct RoadDepthVaryings
{
    float4 positionCS : SV_POSITION;
    half3 normalWS : TEXCOORD0;
    UNITY_VERTEX_INPUT_INSTANCE_ID
    UNITY_VERTEX_OUTPUT_STEREO
};

RoadDepthVaryings RoadShadowVert(RoadAttributes v)
{
    RoadDepthVaryings o = (RoadDepthVaryings)0;
    UNITY_SETUP_INSTANCE_ID(v);
    float3 positionWS = TransformObjectToWorld(v.positionOS.xyz);
    o.positionCS = ApexShadowPositionCS(positionWS, TransformObjectToWorldNormal(v.normalOS));
    return o;
}

RoadDepthVaryings RoadDepthVert(RoadAttributes v)
{
    RoadDepthVaryings o = (RoadDepthVaryings)0;
    UNITY_SETUP_INSTANCE_ID(v);
    UNITY_TRANSFER_INSTANCE_ID(v, o);
    UNITY_INITIALIZE_VERTEX_OUTPUT_STEREO(o);
    o.positionCS = TransformObjectToHClip(v.positionOS.xyz);
    o.normalWS = (half3)TransformObjectToWorldNormal(v.normalOS);
    return o;
}

half4 RoadShadowFrag(RoadDepthVaryings i) : SV_Target { return 0; }
half RoadDepthFrag(RoadDepthVaryings i) : SV_Target { return (half)i.positionCS.z; }
half4 RoadDepthNormalsFrag(RoadDepthVaryings i) : SV_Target { return ApexPackDepthNormal(i.normalWS); }

#endif
