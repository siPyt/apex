#ifndef APEX_COMMON_INCLUDED
#define APEX_COMMON_INCLUDED

#include "Packages/com.unity.render-pipelines.core/ShaderLibrary/Color.hlsl"

// Global world state written every frame by Atmosphere.cs (Shader.SetGlobal*).
TEXTURE2D(_ApexNoiseTex);       SAMPLER(sampler_ApexNoiseTex);
TEXTURE2D(_ApexWaterNormalTex); SAMPLER(sampler_ApexWaterNormalTex);
TEXTURE2D(_ApexBathyTex);       SAMPLER(sampler_ApexBathyTex);

float4 _ApexSunDir;      // xyz: direction towards the sun, w: sun visibility 0..1
float4 _ApexSunColor;    // rgb: sun radiance (linear)
float4 _ApexMoonDir;     // xyz: direction towards the moon, w: moon visibility
float4 _ApexSkyZenith;   // rgb linear
float4 _ApexSkyHorizon;  // rgb linear
float4 _ApexFogColor;    // rgb: horizon haze colour
float4 _ApexFogSunColor; // rgb: in-scattering colour looking towards the sun
float4 _ApexFogParams;   // x: density, y: height falloff, z: start distance, w: max opacity
float4 _ApexWorldParams; // x: night 0..1, y: wetness 0..1, z: time (s), w: rain 0..1
float4 _ApexCloudParams; // x: coverage, y: wind x, z: wind z, w: lightning flash
float4 _ApexWind;        // xy: wind direction (xz), z: strength 0..1, w: gust
float4 _ApexBathyParams; // x: 1/worldSize (uv scale), y: 0.5 (uv offset)

#define APEX_NIGHT     (_ApexWorldParams.x)
#define APEX_WETNESS   (_ApexWorldParams.y)
#define APEX_TIME      (_ApexWorldParams.z)
#define APEX_RAIN      (_ApexWorldParams.w)

float ApexHash12(float2 p)
{
    float3 p3 = frac(float3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return frac((p3.x + p3.y) * p3.z);
}

float ApexHash13(float3 p)
{
    p = frac(p * 0.1031);
    p += dot(p, p.zyx + 31.32);
    return frac((p.x + p.y) * p.z);
}

half4 ApexNoise(float2 uv)
{
    return SAMPLE_TEXTURE2D(_ApexNoiseTex, sampler_ApexNoiseTex, uv);
}

half4 ApexNoiseLod(float2 uv, float lod)
{
    return SAMPLE_TEXTURE2D_LOD(_ApexNoiseTex, sampler_ApexNoiseTex, uv, lod);
}

half3 ApexSrgb(half3 c)
{
    return SRGBToLinear(c);
}

// Anti-aliased band mask: 1 inside [a, b], filter width w (prevents shimmer/moire on phones).
float ApexBand(float x, float a, float b, float w)
{
    w = max(w, 0.0001);
    return saturate((x - a) / w + 0.5) * saturate((b - x) / w + 0.5);
}

// Analytic exponential height fog with directional sun in-scattering (coastal golden-hour haze).
half3 ApexApplyFog(half3 color, float3 positionWS)
{
    float3 v = positionWS - _WorldSpaceCameraPos.xyz;
    float dist = length(v);
    float3 dir = v / max(dist, 0.001);
    float falloff = max(_ApexFogParams.y, 0.00001);
    float density = _ApexFogParams.x * exp(-falloff * max(_WorldSpaceCameraPos.y, 0.0));
    float dy = v.y * falloff;
    float heightTerm = abs(dy) > 0.0001 ? (1.0 - exp(-dy)) / dy : 1.0;
    float fogAmount = 1.0 - exp(-density * max(dist - _ApexFogParams.z, 0.0) * heightTerm);
    fogAmount = saturate(min(fogAmount, _ApexFogParams.w));
    float sunAmt = pow(saturate(dot(dir, _ApexSunDir.xyz)), 6.0) * _ApexSunDir.w;
    float3 fogCol = lerp(_ApexFogColor.rgb, _ApexFogSunColor.rgb, sunAmt);
    return lerp(color, (half3)fogCol, (half)fogAmount);
}

// Is the street grid line `index` an arterial (every 4th line)?
float ApexIsArterial(float index)
{
    return frac(index * 0.25 + 0.001) < 0.01 ? 1.0 : 0.0;
}

// One analytic point light (street lamps, highway lamps). Accumulates diffuse and GGX specular factors.
void ApexPointLight(float3 lightPos, float3 posWS, half3 N, half3 V, half roughness, float range,
                    inout half3 diffuse, inout half3 specular)
{
    float3 Lv = lightPos - posWS;
    float d2 = dot(Lv, Lv);
    float r2 = range * range;
    if (d2 > r2) return;
    float d = sqrt(d2);
    half3 L = (half3)(Lv / max(d, 0.001));
    float window = saturate(1.0 - d2 / r2);
    window *= window;
    half atten = (half)(window * 60.0 / (d2 + 4.0));
    half NdotL = saturate(dot(N, L));
    diffuse += atten * NdotL;
    half3 H = SafeNormalize(L + V);
    half NdotH = saturate(dot(N, H));
    half a = max(roughness * roughness, 0.002h);
    half a2 = a * a;
    half denom = NdotH * NdotH * (a2 - 1.0h) + 1.0h;
    half D = a2 / (PI * denom * denom + 1e-4h);
    specular += atten * NdotL * min(D, 60.0h) * 0.25h;
}

// Street lamps along the 100 m grid (positions mirror TileMesher.BuildStreetFurniture).
// Outputs lamp radiance: diffuse is multiplied by albedo, specular is added.
void ApexStreetLamps(float3 posWS, half3 N, half3 V, half roughness, half gridMask, out half3 diffuse, out half3 specular)
{
    diffuse = 0;
    specular = 0;
    if (APEX_NIGHT < 0.02 || gridMask < 0.01) return;
    const float spacing = 100.0 / 3.0;
    const float offset = 100.0 / 6.0;
    const float lampY = 0.95 + 8.6;

    // Road running north (constant x).
    float ix = floor(posWS.x / 100.0 + 0.5);
    float lx = ix * 100.0;
    float halfX = lerp(6.5, 11.0, ApexIsArterial(ix));
    float latX = halfX - 2.05;
    float zl = round((posWS.z - offset) / spacing) * spacing + offset;
    float zn = zl + (posWS.z > zl ? spacing : -spacing);
    ApexPointLight(float3(lx + latX, lampY, zl), posWS, N, V, roughness, 26.0, diffuse, specular);
    ApexPointLight(float3(lx - latX, lampY, zl), posWS, N, V, roughness, 26.0, diffuse, specular);
    ApexPointLight(float3(lx + latX, lampY, zn), posWS, N, V, roughness, 26.0, diffuse, specular);
    ApexPointLight(float3(lx - latX, lampY, zn), posWS, N, V, roughness, 26.0, diffuse, specular);

    // Road running east (constant z).
    float iz = floor(posWS.z / 100.0 + 0.5);
    float lz = iz * 100.0;
    float halfZ = lerp(6.5, 11.0, ApexIsArterial(iz));
    float latZ = halfZ - 2.05;
    float xl = round((posWS.x - offset) / spacing) * spacing + offset;
    float xn = xl + (posWS.x > xl ? spacing : -spacing);
    ApexPointLight(float3(xl, lampY, lz + latZ), posWS, N, V, roughness, 26.0, diffuse, specular);
    ApexPointLight(float3(xl, lampY, lz - latZ), posWS, N, V, roughness, 26.0, diffuse, specular);
    ApexPointLight(float3(xn, lampY, lz + latZ), posWS, N, V, roughness, 26.0, diffuse, specular);
    ApexPointLight(float3(xn, lampY, lz - latZ), posWS, N, V, roughness, 26.0, diffuse, specular);

    half3 lampColor = half3(1.0, 0.68, 0.38) * 2.2;
    half k = (half)(APEX_NIGHT * gridMask);
    diffuse *= lampColor * k;
    specular *= lampColor * k;
}

// Wet surfaces: darken porous albedo and raise smoothness; puddles become mirror-flat.
void ApexApplyWetness(inout half3 albedo, inout half smoothness, half porosity, half puddle)
{
    half wet = (half)APEX_WETNESS;
    albedo *= lerp(1.0h, 0.55h, wet * porosity);
    smoothness = lerp(smoothness, max(smoothness, 0.78h), wet * 0.85h);
    albedo *= lerp(1.0h, 0.6h, puddle);
    smoothness = lerp(smoothness, 0.96h, puddle);
}

#endif
