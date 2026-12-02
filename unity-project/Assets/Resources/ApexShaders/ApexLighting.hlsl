#ifndef APEX_LIGHTING_INCLUDED
#define APEX_LIGHTING_INCLUDED

#include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
#include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"
#include "ApexCommon.hlsl"

half3 ApexVertexLights(float3 positionWS, half3 normalWS)
{
#ifdef _ADDITIONAL_LIGHTS_VERTEX
    return VertexLighting(positionWS, normalWS);
#else
    return half3(0, 0, 0);
#endif
}

// Full URP PBR lighting (main light + cascaded shadows, additional lights, SH ambient,
// reflection probes, SSAO) followed by the Apex height fog.
half4 ApexShadePBR(float3 positionWS, half3 normalWS, float4 positionCS, half3 vertexLight,
                   half3 albedo, half metallic, half smoothness, half occlusion, half3 emission)
{
    InputData inputData = (InputData)0;
    inputData.positionWS = positionWS;
    inputData.positionCS = positionCS;
    inputData.normalWS = normalWS;
    inputData.viewDirectionWS = GetWorldSpaceNormalizeViewDir(positionWS);
    inputData.shadowCoord = TransformWorldToShadowCoord(positionWS);
    inputData.fogCoord = 0;
    inputData.vertexLighting = vertexLight;
    inputData.bakedGI = SampleSH(normalWS);
    inputData.normalizedScreenSpaceUV = GetNormalizedScreenSpaceUV(positionCS);
    inputData.shadowMask = half4(1, 1, 1, 1);

    SurfaceData surface = (SurfaceData)0;
    surface.albedo = albedo;
    surface.metallic = metallic;
    surface.specular = half3(0, 0, 0);
    surface.smoothness = smoothness;
    surface.normalTS = half3(0, 0, 1);
    surface.emission = emission;
    surface.occlusion = occlusion;
    surface.alpha = 1;

    half4 color = UniversalFragmentPBR(inputData, surface);
    color.rgb = ApexApplyFog(color.rgb, positionWS);
    color.a = 1;
    return color;
}

// ---- shadow caster / depth helpers ---------------------------------------------------------

float3 _LightDirection;
float3 _LightPosition;

float4 ApexShadowPositionCS(float3 positionWS, float3 normalWS)
{
#if _CASTING_PUNCTUAL_LIGHT_SHADOW
    float3 lightDirectionWS = normalize(_LightPosition - positionWS);
#else
    float3 lightDirectionWS = _LightDirection;
#endif
    float4 positionCS = TransformWorldToHClip(ApplyShadowBias(positionWS, normalWS, lightDirectionWS));
    positionCS = ApplyShadowClamping(positionCS);
    return positionCS;
}

half4 ApexPackDepthNormal(half3 normalWS)
{
    return half4(NormalizeNormalPerPixel(normalWS), 0.0);
}

#endif
