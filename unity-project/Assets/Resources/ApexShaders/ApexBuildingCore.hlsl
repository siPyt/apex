#ifndef APEX_BUILDING_CORE_INCLUDED
#define APEX_BUILDING_CORE_INCLUDED

#include "ApexLighting.hlsl"

CBUFFER_START(UnityPerMaterial)
    float _ApexWindowGlow;
CBUFFER_END

struct BuildingAttributes
{
    float4 positionOS : POSITION;
    float3 normalOS   : NORMAL;
    half4  color      : COLOR;     // rgb: wall/roof albedo (sRGB), a: 1 = facade with windows
    float2 uv0        : TEXCOORD0; // facade: (metres from face centre, metres above street); roofs: world xz
    float2 uv1        : TEXCOORD1; // x: style + 16*storefront + seed, y: face half width
    UNITY_VERTEX_INPUT_INSTANCE_ID
};

struct BuildingVaryings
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

// Style table (index = BStyle in CityGen.cs).
// A: floor height, column spacing, window width, sill height
// B: window height, glassiness, night-lit fraction, frame width
static const float4 kStyleA[12] =
{
    float4(3.8, 1.6, 1.48, 0.0),   // 0 glass curtain wall
    float4(3.8, 1.8, 1.62, 0.95),  // 1 office ribbon windows
    float4(3.0, 3.6, 1.35, 0.85),  // 2 apartment
    float4(3.4, 3.0, 1.25, 0.85),  // 3 art deco
    float4(3.1, 4.4, 1.35, 0.9),   // 4 house
    float4(9.0, 6.0, 3.2, 6.2),    // 5 warehouse clerestory
    float4(4.5, 5.0, 4.4, 0.35),   // 6 shop
    float4(3.1, 3.4, 2.9, 0.08),   // 7 hotel balconies
    float4(3.0, 7.0, 6.4, 0.9),    // 8 parking garage
    float4(2.6, 12.2, 0.0, 0.0),   // 9 shipping container
    float4(3.5, 3.0, 0.0, 0.0),    // 10 plain concrete
    float4(6.0, 2.0, 1.94, 0.5),   // 11 terminal glazing
};

static const float4 kStyleB[12] =
{
    float4(3.0, 1.0, 0.55, 0.05),
    float4(1.9, 0.8, 0.5, 0.06),
    float4(1.5, 0.55, 0.45, 0.1),
    float4(1.7, 0.55, 0.5, 0.1),
    float4(1.35, 0.45, 0.42, 0.1),
    float4(1.2, 0.4, 0.15, 0.08),
    float4(3.1, 0.6, 0.85, 0.08),
    float4(2.6, 0.7, 0.5, 0.06),
    float4(1.7, 0.0, 0.85, 0.0),
    float4(0.0, 0.0, 0.0, 0.0),
    float4(0.0, 0.0, 0.0, 0.0),
    float4(4.6, 0.9, 0.7, 0.05),
};

static const half3 kContainerColors[8] =
{
    half3(0.62, 0.12, 0.08), half3(0.08, 0.22, 0.48), half3(0.12, 0.38, 0.18), half3(0.85, 0.42, 0.08),
    half3(0.40, 0.10, 0.10), half3(0.55, 0.56, 0.58), half3(0.88, 0.88, 0.86), half3(0.85, 0.68, 0.10),
};

BuildingVaryings BuildingVert(BuildingAttributes v)
{
    BuildingVaryings o = (BuildingVaryings)0;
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

half4 BuildingFrag(BuildingVaryings i) : SV_Target
{
    UNITY_SETUP_INSTANCE_ID(i);
    float3 posWS = i.positionWS;
    half3 N = normalize(i.normalWS);
    half3 V = GetWorldSpaceNormalizeViewDir(posWS);
    float code = i.uv1.x;
    float styleRaw = floor(code + 0.0005);
    float seed = frac(code);
    bool storefront = styleRaw > 15.5;
    int style = clamp((int)(styleRaw - (storefront ? 16.0 : 0.0)), 0, 11);
    float halfW = i.uv1.y;
    half3 baseCol = ApexSrgb(i.color.rgb);
    half4 nLarge = ApexNoise(posWS.xz * 0.0045 + posWS.y * 0.0021 + seed);

    half3 albedo;
    half smoothness;
    half metallic = 0;
    half3 emission = 0;
    half puddle = 0;
    half porosity = 0.45h;

    if (N.y > 0.3)
    {
        // ---------------- roofs ----------------
        float2 rp = posWS.xz;
        half4 n1 = ApexNoise(rp * 0.07 + seed * 3.1);
        half4 n2 = ApexNoise(rp * 0.6);
        if (N.y < 0.97)
        {
            float courses = posWS.y * 3.3;
            float rows = frac(courses);
            float tileEdge = smoothstep(0.82, 1.0, rows);
            float joints = smoothstep(0.9, 1.0, frac((rp.x + rp.y) * 1.6 + floor(courses) * 0.5));
            albedo = baseCol * lerp(0.82h, 1.1h, n2.r) * (half)(1.0 - tileEdge * 0.35 - joints * 0.2);
            smoothness = 0.28h;
            porosity = 0.3h;
        }
        else
        {
            albedo = baseCol * lerp(0.72h, 1.1h, n1.r) * lerp(0.9h, 1.06h, n2.g);
            smoothness = 0.14h + n2.b * 0.1h;
            puddle = (half)(smoothstep(0.62, 0.67, n1.a) * APEX_WETNESS);
            porosity = 0.8h;
        }
    }
    else if (i.color.a < 0.5h)
    {
        // ---------------- plain surfaces (parapets, trims, awnings, rooftop rooms) ----------------
        float along = dot(posWS.xz, float2(0.7071, 0.7071));
        half4 n = ApexNoise(float2(along * 0.08, posWS.y * 0.05) + seed);
        albedo = baseCol * lerp(0.82h, 1.08h, n.r);
        half streak = ApexNoise(float2(along * 0.4 + seed * 7.0, posWS.y * 0.02)).g;
        albedo *= lerp(1.0h, 0.78h, (half)smoothstep(0.5, 0.9, streak));
        smoothness = 0.2h;
    }
    else
    {
        // ---------------- facades ----------------
        float4 A = kStyleA[style];
        float4 B = kStyleB[style];
        float floorH = A.x * (1.0 + (seed - 0.5) * 0.08);
        float colSp = A.y * (1.0 + (frac(seed * 7.13) - 0.5) * 0.22);
        float winW = min(A.z, colSp - 0.25);
        float sill = A.w;
        float winH = B.x;
        float glassiness = B.y;
        float litFrac = B.z;
        float frameW = B.w;
        float2 uv = i.uv0;
        float u = uv.x;
        float v = uv.y;
        float2 fwUv = max(fwidth(uv), 1e-4);
        float wU = fwUv.x * 1.25;
        float wV = fwUv.y * 1.25;

        float gfH = 4.6;
        bool inGF = storefront && v < gfH;
        float vv = v;
        if (storefront && !inGF) vv = v - gfH;
        if (inGF)
        {
            colSp = 5.0;
            winW = 4.3;
            sill = 0.35;
            winH = 3.0;
            floorH = gfH;
            glassiness = 0.6;
            litFrac = 0.92;
            frameW = 0.08;
        }
        bool curtain = (style == 0 || style == 11) && !inGF;
        float floorIdx = floor(vv / floorH);
        float fv = vv - floorIdx * floorH;
        float colIdx = floor(u / colSp + 0.5);
        float fu = u - colIdx * colSp;
        float edgeOk = curtain ? 1.0 : step(abs(colIdx * colSp) + winW * 0.5 + 0.35, halfW);

        float win = 0;
        float frame = 0;
        if (style == 9 || style == 10)
        {
            win = 0;
        }
        else if (curtain)
        {
            float mullion = 1.0 - ApexBand(abs(fu), -1.0, colSp * 0.5 - 0.05, wU);
            float spandrel = 1.0 - ApexBand(fv, 0.0, winH, wV);
            win = (1.0 - mullion) * step(0.2, v);
            frame = mullion;
            glassiness = lerp(glassiness, glassiness * 0.8, spandrel);
            litFrac *= 1.0 - spandrel;
        }
        else
        {
            float inX = ApexBand(fu, -winW * 0.5, winW * 0.5, wU);
            float inY = ApexBand(fv, sill, sill + winH, wV);
            win = inX * inY * edgeOk * step(0.2, v);
            float fX = ApexBand(fu, -winW * 0.5 - frameW, winW * 0.5 + frameW, wU);
            float fY = ApexBand(fv, sill - frameW, sill + winH + frameW, wV);
            frame = saturate(fX * fY * edgeOk - win);
        }

        // Wall material.
        half3 wall = baseCol * lerp(0.86h, 1.08h, nLarge.r);
        half streak = ApexNoise(float2(u * 0.35 + seed * 9.0, v * 0.035)).g;
        wall *= lerp(1.0h, 0.72h, (half)smoothstep(0.55, 0.95, streak) * (curtain ? 0.15h : 0.7h));
        wall *= lerp(0.6h, 1.0h, (half)saturate(v / 2.4));
        if (!curtain) wall *= (half)(1.0 - ApexBand(fv, 0.0, 0.14, wV) * 0.22);
        if (halfW > 0.5) wall *= lerp(0.7h, 1.0h, (half)saturate((halfW - abs(u)) / 1.2));
        smoothness = 0.2h;

        if (style == 3)
        {
            // Art deco: eyebrow shadow over each window and racing stripes near the corners.
            wall *= (half)(1.0 - ApexBand(fv, sill + winH, sill + winH + 0.28, wV) * 0.32 * edgeOk);
            float stripes = ApexBand(abs(u), halfW - 1.35, halfW - 1.2, wU) + ApexBand(abs(u), halfW - 1.0, halfW - 0.85, wU);
            wall = lerp(wall, wall * 1.15h + 0.05h, (half)saturate(stripes));
        }
        else if (style == 7)
        {
            // Hotel: thick white slab edges between floors.
            wall = lerp(wall, ApexSrgb(half3(0.93, 0.92, 0.9)), (half)ApexBand(fv, 0.0, 0.32, wV));
        }
        else if (style == 5 || style == 9)
        {
            // Corrugated metal.
            half3 T = normalize(cross(half3(0, 1, 0), N));
            float corr = sin(u * 6.2831 / 0.24);
            N = normalize(N + T * (half)(corr * 0.22));
            smoothness = 0.32h;
            metallic = 0.35h;
            if (style == 9)
            {
                float unitU = floor((u + halfW) / 12.2);
                float unitV = floor(v / 2.6);
                float h = ApexHash12(float2(unitU + seed * 57.0, unitV + seed * 13.0));
                int ci = clamp((int)(h * 8.0), 0, 7);
                wall = ApexSrgb(kContainerColors[ci]) * lerp(0.75h, 1.05h, (half)frac(h * 17.0));
                float seam = 1.0 - ApexBand(frac((u + halfW) / 12.2), 0.01, 0.99, wU / 12.2);
                seam = max(seam, 1.0 - ApexBand(frac(v / 2.6), 0.03, 0.97, wV / 2.6));
                wall *= (half)(1.0 - seam * 0.6);
                wall *= lerp(0.8h, 1.0h, (half)smoothstep(0.3, 0.7, streak));
            }
            else if (v < 4.6)
            {
                // Roll-up loading doors.
                float door = ApexBand(fu, -2.2, 2.2, wU) * ApexBand(v, 0.0, 4.2, wV) * step(0.5, frac(colIdx * 0.5)) * edgeOk;
                half3 doorCol = ApexSrgb(half3(0.42, 0.44, 0.46)) * (half)(0.85 + 0.15 * step(0.5, frac(v * 3.0)));
                wall = lerp(wall, doorCol, (half)door);
            }
        }
        else if (style == 10)
        {
            wall *= (half)(1.0 - ApexBand(frac(u / 3.0), 0.0, 0.02, wU / 3.0) * 0.2);
        }

        // Glass and interiors.
        half3 glassTint = curtain ? baseCol : half3(0.55, 0.6, 0.66);
        half3 glassAlb = glassTint * (half)(0.14 * glassiness) + 0.012h;
        half glassMetal = (half)lerp(0.08, 0.65, glassiness);
        half glassSmooth = 0.94h;
        if (style == 8 && !inGF)
        {
            glassAlb = half3(0.02, 0.02, 0.02);
            glassMetal = 0;
            glassSmooth = 0.2h;
        }

        float winId = ApexHash12(float2(colIdx + seed * 131.0, floorIdx + (inGF ? 500.0 : 0.0) + seed * 71.0));
        float nightBoost = 0.55 + 0.45 * APEX_NIGHT;
        float lit = step(winId, litFrac * nightBoost);
        float pick = frac(winId * 13.7);
        half3 interiorCol = pick < 0.62 ? half3(1.0, 0.72, 0.42) : (pick < 0.9 ? half3(0.74, 0.86, 1.0) : half3(0.35, 0.5, 1.0) * (half)(0.7 + 0.3 * sin(APEX_TIME * 9.0 + winId * 40.0)));
        if (style == 0 || style == 1 || style == 11) interiorCol = lerp(interiorCol, half3(0.8, 0.9, 1.0), 0.65h);
        if (style == 8) interiorCol = half3(0.9, 1.0, 0.85);
        float blinds = step(frac(winId * 7.31), 0.45) * smoothstep(sill + winH * (0.35 + 0.55 * frac(winId * 3.7)), sill + winH, fv + 0.3);
        float inner = curtain ? 1.0 : smoothstep(0.0, 0.35, min(winW * 0.5 - abs(fu), min(fv - sill, sill + winH - fv)));
        half glow = (half)((0.04 + 3.4 * APEX_NIGHT) * max(_ApexWindowGlow, 0.0));
        half3 interior = interiorCol * (half)(lit * (0.55 + 0.45 * inner) * (1.0 - blinds * 0.7)) * glow;
        if (inGF) interior *= 1.35h;

        if (curtain)
        {
            // Slightly warped panels break up reflections like real curtain walls.
            float panel = ApexHash12(float2(colIdx * 1.7 + seed * 11.0, floorIdx * 3.1));
            half3 T = normalize(cross(half3(0, 1, 0), N));
            N = normalize(N + T * (half)((panel - 0.5) * 0.035) + half3(0, (half)((frac(panel * 7.0) - 0.5) * 0.03), 0));
        }

        half3 frameCol = (style == 2 || style == 3 || style == 4 || style == 7) ? ApexSrgb(half3(0.86, 0.85, 0.82)) : ApexSrgb(half3(0.09, 0.095, 0.1));
        albedo = lerp(wall, frameCol, (half)frame);
        smoothness = lerp(smoothness, 0.45h, (half)frame);
        metallic = lerp(metallic, curtain ? 0.6h : 0.2h, (half)frame);
        albedo = lerp(albedo, glassAlb, (half)win);
        smoothness = lerp(smoothness, glassSmooth, (half)win);
        metallic = lerp(metallic, glassMetal, (half)win);
        emission += interior * (half)win;
        porosity = (half)(0.45 * (1.0 - win));
    }

    ApexApplyWetness(albedo, smoothness, porosity, puddle);

    if (posWS.y < 16.0 && APEX_NIGHT > 0.02)
    {
        half3 lampDiffuse, lampSpecular;
        ApexStreetLamps(posWS, N, V, 1.0h - smoothness, 1.0h, lampDiffuse, lampSpecular);
        emission += lampDiffuse * albedo * 0.7h + lampSpecular * 0.5h;
    }

    return ApexShadePBR(posWS, N, i.positionCS, i.vertexLight, albedo, metallic, smoothness, 1, emission);
}

// ---- shadow + depth passes -------------------------------------------------------------------

struct BuildingDepthVaryings
{
    float4 positionCS : SV_POSITION;
    half3 normalWS : TEXCOORD0;
    UNITY_VERTEX_INPUT_INSTANCE_ID
    UNITY_VERTEX_OUTPUT_STEREO
};

BuildingDepthVaryings BuildingShadowVert(BuildingAttributes v)
{
    BuildingDepthVaryings o = (BuildingDepthVaryings)0;
    UNITY_SETUP_INSTANCE_ID(v);
    float3 positionWS = TransformObjectToWorld(v.positionOS.xyz);
    float3 normalWS = TransformObjectToWorldNormal(v.normalOS);
    o.positionCS = ApexShadowPositionCS(positionWS, normalWS);
    return o;
}

BuildingDepthVaryings BuildingDepthVert(BuildingAttributes v)
{
    BuildingDepthVaryings o = (BuildingDepthVaryings)0;
    UNITY_SETUP_INSTANCE_ID(v);
    UNITY_TRANSFER_INSTANCE_ID(v, o);
    UNITY_INITIALIZE_VERTEX_OUTPUT_STEREO(o);
    o.positionCS = TransformObjectToHClip(v.positionOS.xyz);
    o.normalWS = (half3)TransformObjectToWorldNormal(v.normalOS);
    return o;
}

half4 BuildingShadowFrag(BuildingDepthVaryings i) : SV_Target
{
    return 0;
}

half BuildingDepthFrag(BuildingDepthVaryings i) : SV_Target
{
    return (half)i.positionCS.z;
}

half4 BuildingDepthNormalsFrag(BuildingDepthVaryings i) : SV_Target
{
    return ApexPackDepthNormal(i.normalWS);
}

#endif
