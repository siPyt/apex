#ifndef APEX_GROUND_CORE_INCLUDED
#define APEX_GROUND_CORE_INCLUDED

#include "ApexLighting.hlsl"

CBUFFER_START(UnityPerMaterial)
    float _ApexGroundBrightness;
CBUFFER_END

struct GroundAttributes
{
    float4 positionOS : POSITION;
    float3 normalOS   : NORMAL;
    half4  color      : COLOR;     // r: street grid, g: paved lots, b: sand, a: wild (forest/rock)
    float2 uv1        : TEXCOORD1; // x: arterials-only (port), y: marsh
    UNITY_VERTEX_INPUT_INSTANCE_ID
};

struct GroundVaryings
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

GroundVaryings GroundVert(GroundAttributes v)
{
    GroundVaryings o = (GroundVaryings)0;
    UNITY_SETUP_INSTANCE_ID(v);
    UNITY_TRANSFER_INSTANCE_ID(v, o);
    UNITY_INITIALIZE_VERTEX_OUTPUT_STEREO(o);
    VertexPositionInputs pos = GetVertexPositionInputs(v.positionOS.xyz);
    o.positionCS = pos.positionCS;
    o.positionWS = pos.positionWS;
    o.normalWS = (half3)TransformObjectToWorldNormal(v.normalOS);
    o.color = v.color;
    o.uv1 = v.uv1;
    o.vertexLight = ApexVertexLights(pos.positionWS, o.normalWS);
    return o;
}

struct GroundSurface
{
    half3 albedo;
    half smoothness;
    half3 normal;
    half grid;
};

GroundSurface EvaluateGround(GroundVaryings i)
{
    GroundSurface s;
    float3 posWS = i.positionWS;
    float2 p = posWS.xz;
    half3 N = normalize(i.normalWS);
    half4 m = i.color;
    half gridMask = saturate(m.r * 1.2h);
    float2 fw = fwidth(p);
    float w = max(max(fw.x, fw.y) * 1.25, 0.02);
    bool detail = w < 0.6;

    half4 nLarge = ApexNoise(p * 0.0031);
    half4 nMid = ApexNoise(p * 0.031 + 0.37);
    half4 nFine = ApexNoise(p * 0.37 + 0.11);

    // ---------------- street grid geometry ----------------
    float2 idx = floor(p / 100.0 + 0.5);
    float2 off = p - idx * 100.0;
    float artX = ApexIsArterial(idx.x);
    float artZ = ApexIsArterial(idx.y);
    float halfX = lerp(6.5, 11.0, artX);
    float halfZ = lerp(6.5, 11.0, artZ);
    if (i.uv1.x > 0.5)
    {
        if (artX < 0.5) halfX = -60.0;
        if (artZ < 0.5) halfZ = -60.0;
    }
    float swX = lerp(3.5, 4.0, artX);
    float swZ = lerp(3.5, 4.0, artZ);
    float ax = abs(off.x);
    float az = abs(off.y);
    float roadX = 1.0 - smoothstep(halfX - w, halfX + w, ax);
    float roadZ = 1.0 - smoothstep(halfZ - w, halfZ + w, az);
    float road = max(roadX, roadZ) * gridMask;
    float walkX = 1.0 - smoothstep(halfX + swX - w, halfX + swX + w, ax);
    float walkZ = 1.0 - smoothstep(halfZ + swZ - w, halfZ + swZ + w, az);
    float sidewalk = saturate(max(walkX, walkZ) * gridMask - road);
    float lot = saturate(1.0 - road - sidewalk);

    // ---------------- asphalt ----------------
    half3 asphalt = ApexSrgb(half3(0.19, 0.19, 0.2)) * lerp(0.75h, 1.2h, nLarge.g) * lerp(0.9h, 1.08h, nMid.r);
    half asphaltSmooth = 0.18h + 0.1h * nFine.g;
    half3 mark = 0;
    half markMask = 0;
    if (detail && road > 0.001)
    {
        float patchMask = smoothstep(0.72, 0.75, nMid.b);
        asphalt = lerp(asphalt, ApexSrgb(half3(0.12, 0.12, 0.13)), (half)(patchMask * 0.8));
        float crack = (1.0 - smoothstep(0.0, 0.03, abs(nMid.a - 0.5))) * smoothstep(0.55, 0.75, nLarge.b);
        asphalt *= (half)(1.0 - crack * 0.5);
        // Oil/tyre wear darkening along lane centres.
        float laneX = 1.0 - abs(frac(ax / 3.5) - 0.5) * 2.0;
        float laneZ = 1.0 - abs(frac(az / 3.5) - 0.5) * 2.0;
        asphalt *= (half)(1.0 - 0.12 * smoothstep(0.75, 1.0, roadZ > 0.5 ? laneZ : laneX) * nMid.g);

        float white = 0;
        float yellow = 0;
        // Road along Z (constant x) - outside the intersection box.
        float outsideZ = 1.0 - roadZ;
        yellow += ApexBand(ax, 0.10, 0.24, w) * outsideZ * roadX;
        if (artX > 0.5)
        {
            float dash = step(frac(p.y / 9.0), 0.34);
            white += ApexBand(ax, 4.0, 4.14, w) * dash * outsideZ * roadX;
            white += ApexBand(ax, 7.5, 7.64, w) * outsideZ * roadX;
        }
        float cwZ = ApexBand(az, halfZ + 0.6, halfZ + 3.6, w) * step(ax, halfX - 0.4);
        white += cwZ * ApexBand(frac(off.x / 1.1), 0.05, 0.55, w / 1.1) * roadX;
        float approachZ = step(off.x * off.y, 0.0);
        white += ApexBand(az, halfZ + 4.0, halfZ + 4.45, w) * approachZ * step(0.35, ax) * step(ax, halfX - 0.5) * roadX;

        // Road along X (constant z).
        float outsideX = 1.0 - roadX;
        yellow += ApexBand(az, 0.10, 0.24, w) * outsideX * roadZ;
        if (artZ > 0.5)
        {
            float dash = step(frac(p.x / 9.0), 0.34);
            white += ApexBand(az, 4.0, 4.14, w) * dash * outsideX * roadZ;
            white += ApexBand(az, 7.5, 7.64, w) * outsideX * roadZ;
        }
        float cwX = ApexBand(ax, halfX + 0.6, halfX + 3.6, w) * step(az, halfZ - 0.4);
        white += cwX * ApexBand(frac(off.y / 1.1), 0.05, 0.55, w / 1.1) * roadZ;
        float approachX = step(0.0, off.x * off.y);
        white += ApexBand(ax, halfX + 4.0, halfX + 4.45, w) * approachX * step(0.35, az) * step(az, halfZ - 0.5) * roadZ;

        half wear = (half)(0.65 + 0.35 * nFine.r);
        white = saturate(white) * wear;
        yellow = saturate(yellow) * wear;
        mark = ApexSrgb(half3(0.82, 0.82, 0.8)) * (half)white + ApexSrgb(half3(0.86, 0.62, 0.12)) * (half)yellow;
        markMask = (half)saturate(white + yellow);
    }
    asphalt = lerp(asphalt, mark, markMask);
    asphaltSmooth = lerp(asphaltSmooth, 0.35h, markMask);

    // ---------------- sidewalk ----------------
    half3 concrete = ApexSrgb(half3(0.57, 0.56, 0.53)) * lerp(0.84h, 1.08h, nMid.g);
    if (detail && sidewalk > 0.001)
    {
        float2 tile = abs(frac(p / 1.5) - 0.5);
        float groove = smoothstep(0.46, 0.5, max(tile.x, tile.y)) * saturate(1.0 - w * 3.0);
        concrete *= (half)(1.0 - groove * 0.35);
        float curb = max(ApexBand(ax, halfX, halfX + 0.32, w) * (1.0 - roadZ), ApexBand(az, halfZ, halfZ + 0.32, w) * (1.0 - roadX));
        concrete = lerp(concrete, ApexSrgb(half3(0.68, 0.67, 0.64)), (half)curb);
        float gum = smoothstep(0.86, 0.9, nFine.b);
        concrete *= (half)(1.0 - gum * 0.4);
    }

    // ---------------- lots / natural ground ----------------
    half3 grassA = ApexSrgb(half3(0.22, 0.35, 0.12));
    half3 grassB = ApexSrgb(half3(0.42, 0.42, 0.22));
    half3 grass = lerp(grassA, grassB, (half)smoothstep(0.55, 0.85, nLarge.r)) * lerp(0.8h, 1.15h, nFine.g);
    half3 paved = ApexSrgb(half3(0.5, 0.48, 0.45)) * lerp(0.82h, 1.06h, nMid.r);
    if (detail)
    {
        float2 slab = abs(frac(p / 6.0) - 0.5);
        paved *= (half)(1.0 - smoothstep(0.485, 0.5, max(slab.x, slab.y)) * 0.25 * saturate(1.0 - w * 2.0));
    }
    half3 lotAlb = lerp(grass, paved, m.g);
    half lotSmooth = lerp(0.12h, 0.25h, m.g);

    // Sand with wet swash zone and animated surf foam.
    half3 sand = ApexSrgb(half3(0.88, 0.80, 0.64)) * lerp(0.9h, 1.06h, nMid.g);
    half sandSmooth = 0.15h;
    float swash = 0.14 + 0.12 * sin(APEX_TIME * 0.6 + (p.x + p.y) * 0.011 + nLarge.r * 6.0);
    float wetSand = 1.0 - smoothstep(swash - 0.02, swash + 0.25, posWS.y);
    sand = lerp(sand, ApexSrgb(half3(0.55, 0.47, 0.36)), (half)wetSand);
    sandSmooth = lerp(sandSmooth, 0.82h, (half)wetSand);
    float foam = ApexBand(posWS.y, swash - 0.05, swash + 0.02, 0.025) * step(0.32, nFine.r);
    sand = lerp(sand, half3(0.85, 0.87, 0.88), (half)(foam * 0.9));

    // Forest / rock on slopes for wild land, sawgrass and mud for marsh.
    half3 forest = ApexSrgb(half3(0.13, 0.21, 0.09)) * lerp(0.75h, 1.2h, nMid.r);
    half3 rock = ApexSrgb(half3(0.46, 0.43, 0.39)) * lerp(0.8h, 1.1h, nFine.r);
    half slope = (half)smoothstep(0.9, 0.7, N.y);
    half3 wild = lerp(forest, rock, slope);
    half3 marsh = lerp(ApexSrgb(half3(0.40, 0.37, 0.18)), ApexSrgb(half3(0.20, 0.17, 0.11)), (half)smoothstep(0.4, 0.7, nMid.b));
    lotAlb = lerp(lotAlb, wild, m.a);
    lotAlb = lerp(lotAlb, marsh, (half)saturate(i.uv1.y));
    lotAlb = lerp(lotAlb, sand, m.b);
    lotSmooth = lerp(lotSmooth, 0.1h, m.a);
    lotSmooth = lerp(lotSmooth, sandSmooth, m.b);

    half3 albedo = asphalt * (half)road + concrete * (half)sidewalk + lotAlb * (half)lot;
    half smoothness = asphaltSmooth * (half)road + 0.22h * (half)sidewalk + lotSmooth * (half)lot;
    half porosity = (half)(road + sidewalk * 0.8 + lot * lerp(0.35, 0.8, m.g));

    // Curb faces and terrain skirts.
    if (N.y < 0.55)
    {
        albedo = ApexSrgb(half3(0.66, 0.65, 0.62)) * lerp(0.8h, 1.05h, nFine.r);
        smoothness = 0.2h;
    }

    float puddleNoise = nLarge.a + (nMid.a - 0.5) * 0.2;
    half puddle = (half)(smoothstep(0.6, 0.66, puddleNoise) * APEX_WETNESS * saturate(road + sidewalk + lot * m.g) * (1.0 - m.b));
    ApexApplyWetness(albedo, smoothness, porosity, puddle);
    if (detail && road > 0.01)
    {
        half3 bump = half3(nFine.r - 0.5h, 0.0h, nFine.g - 0.5h) * 0.1h * (1.0h - puddle);
        N = normalize(N + bump);
    }
    if (puddle > 0.01 && APEX_RAIN > 0.05)
    {
        // Rain ripples in puddles.
        float2 cellUv = p * 2.0;
        float2 cell = floor(cellUv);
        float t = frac(APEX_TIME * 1.3 + ApexHash12(cell) * 7.0);
        float r = length(frac(cellUv) - 0.5) * 2.0;
        float ring = sin((r - t) * 18.0) * (1.0 - t) * saturate(1.0 - abs(r - t) * 3.0);
        N = normalize(N + half3(ring, 0, ring) * 0.12h * puddle * (half)APEX_RAIN);
    }

    s.albedo = albedo * (half)max(_ApexGroundBrightness, 0.001);
    s.smoothness = saturate(smoothness);
    s.normal = N;
    s.grid = gridMask;
    return s;
}

half4 GroundFrag(GroundVaryings i) : SV_Target
{
    UNITY_SETUP_INSTANCE_ID(i);
    GroundSurface s = EvaluateGround(i);
    half3 V = GetWorldSpaceNormalizeViewDir(i.positionWS);
    half3 lampDiffuse, lampSpecular;
    ApexStreetLamps(i.positionWS, s.normal, V, 1.0h - s.smoothness, s.grid, lampDiffuse, lampSpecular);
    half3 emission = lampDiffuse * s.albedo + lampSpecular;
    return ApexShadePBR(i.positionWS, s.normal, i.positionCS, i.vertexLight, s.albedo, 0, s.smoothness, 1, emission);
}

// ---- depth passes ---------------------------------------------------------------------------

struct GroundDepthVaryings
{
    float4 positionCS : SV_POSITION;
    half3 normalWS : TEXCOORD0;
    UNITY_VERTEX_INPUT_INSTANCE_ID
    UNITY_VERTEX_OUTPUT_STEREO
};

GroundDepthVaryings GroundDepthVert(GroundAttributes v)
{
    GroundDepthVaryings o = (GroundDepthVaryings)0;
    UNITY_SETUP_INSTANCE_ID(v);
    UNITY_TRANSFER_INSTANCE_ID(v, o);
    UNITY_INITIALIZE_VERTEX_OUTPUT_STEREO(o);
    o.positionCS = TransformObjectToHClip(v.positionOS.xyz);
    o.normalWS = (half3)TransformObjectToWorldNormal(v.normalOS);
    return o;
}

half GroundDepthFrag(GroundDepthVaryings i) : SV_Target
{
    return (half)i.positionCS.z;
}

half4 GroundDepthNormalsFrag(GroundDepthVaryings i) : SV_Target
{
    return ApexPackDepthNormal(i.normalWS);
}

#endif
