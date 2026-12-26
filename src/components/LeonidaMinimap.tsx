import React, { useEffect, useRef } from 'react';
import type { DistrictMap, FloorMap, MinimapBlip } from '../engine/gameState';

interface LeonidaMinimapProps {
  playerX: number;
  playerZ: number;
  playerHeading: number;
  wantedLevel: number;
  wantedEvading: boolean;
  floorMap?: FloorMap;
  districtMap?: DistrictMap;
  blips: MinimapBlip[];
  streetName: string;
}

const RADAR_LOGICAL_SIZE = 132;
const RADAR_RADIUS_PX = 64;
const RADAR_RANGE_M = 165;

export const LeonidaMinimap: React.FC<LeonidaMinimapProps> = React.memo(({
  playerX,
  playerZ,
  playerHeading,
  wantedLevel,
  wantedEvading,
  floorMap,
  districtMap,
  blips,
  streetName,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const isCoarseTouch =
      typeof window !== 'undefined' && Boolean(window.matchMedia?.('(pointer: coarse)')?.matches);
    const maxRadarDpr = isCoarseTouch ? 1.25 : 2;
    const dpr =
      typeof window !== 'undefined'
        ? Math.min(maxRadarDpr, Math.max(1, window.devicePixelRatio || 1))
        : 1;
    const backingSize = Math.round(RADAR_LOGICAL_SIZE * dpr);
    if (canvas.width !== backingSize || canvas.height !== backingSize) {
      canvas.width = backingSize;
      canvas.height = backingSize;
    }

    const w = RADAR_LOGICAL_SIZE;
    const h = RADAR_LOGICAL_SIZE;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const pxPerM = floorMap
      ? 54 / Math.hypot(floorMap.halfWidth, floorMap.halfDepth)
      : RADAR_RADIUS_PX / RADAR_RANGE_M;
    const offsetX = floorMap ? (playerX - floorMap.cx) * pxPerM : 0;
    const offsetZ = floorMap ? (playerZ - floorMap.cz) * pxPerM : 0;

    ctx.save();
    if (typeof ctx.setTransform === 'function') {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    ctx.clearRect(0, 0, w, h);

    ctx.save();
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(2, 2, w - 4, h - 4, 14);
    } else {
      ctx.rect(2, 2, w - 4, h - 4);
    }
    ctx.clip();

    // Base dark urban slate block fill
    ctx.fillStyle = wantedLevel > 0 && !wantedEvading ? '#121827' : '#0f1623';
    ctx.fillRect(0, 0, w, h);

    // Rotate street grid cleanly so camera-forward faces straight UP on radar
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(playerHeading);

    if (floorMap) {
      const { halfWidth, halfDepth, bays } = floorMap;
      const x = halfWidth * pxPerM, z = halfDepth * pxPerM;
      ctx.fillStyle = '#273d52';
      ctx.fillRect(-x, -z, 2 * x, 2 * z);
      ctx.strokeStyle = '#97b6c8';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(-x, -z, 2 * x, 2 * z);
      ctx.beginPath();
      for (let i = 1; i < bays; i++) {
        const divider = z * (2 * i / bays - 1);
        for (const side of [-1, 1]) {
          ctx.moveTo(side * x, divider);
          ctx.lineTo(side * 1.75 * pxPerM, divider);
        }
      }
      ctx.stroke();
      ctx.translate(offsetX, offsetZ);
    } else if (districtMap) {
      const { x, z, half, block, plots, parks } = districtMap;
      ctx.save();
      ctx.scale(pxPerM, pxPerM);
      ctx.translate(-playerX, -playerZ);
      ctx.fillStyle = '#384758';
      ctx.fillRect(x-half,z-half,2*half,2*half);
      ctx.fillStyle = '#192536';
      const last = Math.floor(half / block) * block;
      for (let offset = -last; offset <= last; offset += block) {
        ctx.fillRect(x+offset-8, z-half, 16, 2*half);
        ctx.fillRect(x-half, z+offset-8, 2*half, 16);
      }
      ctx.fillStyle = '#365e50';
      for (const park of parks) ctx.fillRect(park.x-38,park.z-38,76,76);
      ctx.fillStyle = '#647585';
      for (const lot of plots) {
        if (Math.abs(lot.x-playerX) > 210 || Math.abs(lot.z-playerZ) > 210) continue;
        ctx.fillRect(lot.x-lot.width/2,lot.z-lot.depth/2,lot.width,lot.depth);
      }
      ctx.restore();
    } else {
      // Biscayne Bay & Ocean Drive shoreline shading east of x = 440m
      const oceanScreenX = (440 - playerX) * pxPerM;
      if (oceanScreenX < RADAR_RANGE_M * pxPerM + 40) {
        ctx.fillStyle = 'rgba(14, 116, 144, 0.55)';
        ctx.fillRect(oceanScreenX, -220, 480, 440);
        ctx.fillStyle = 'rgba(235, 212, 173, 0.28)';
        ctx.fillRect(oceanScreenX - 65 * pxPerM, -220, 65 * pxPerM, 440);
      }

      // Major 80m grid roads, 360-degree walkable sidewalk aprons, & inner building footprints around player
      const minGX = Math.floor((playerX - 240) / 80) * 80;
      const maxGX = Math.ceil((playerX + 240) / 80) * 80;
      const minGZ = Math.floor((playerZ - 240) / 80) * 80;
      const maxGZ = Math.ceil((playerZ + 240) / 80) * 80;

      // Batch all sidewalk aprons, building footprints, and avenue lines into 3 composite paths instead of 100+ draw calls
      const swSpan = 53.6 * pxPerM;
      ctx.fillStyle = 'rgba(148, 163, 184, 0.11)';
      ctx.beginPath();
      for (let bx = minGX; bx <= maxGX; bx += 80) {
        const swX = (bx + 13.2 - playerX) * pxPerM;
        for (let bz = minGZ; bz <= maxGZ; bz += 80) {
          ctx.rect(swX, (bz + 13.2 - playerZ) * pxPerM, swSpan, swSpan);
        }
      }
      ctx.fill();

      const bldgSpan = 41.4 * pxPerM;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.09)';
      ctx.beginPath();
      for (let bx = minGX; bx <= maxGX; bx += 80) {
        const bldgX = (bx + 19.3 - playerX) * pxPerM;
        for (let bz = minGZ; bz <= maxGZ; bz += 80) {
          ctx.rect(bldgX, (bz + 19.3 - playerZ) * pxPerM, bldgSpan, bldgSpan);
        }
      }
      ctx.fill();

      ctx.strokeStyle = 'rgba(148, 163, 184, 0.52)';
      ctx.lineWidth = Math.max(2, 18 * pxPerM);
      ctx.beginPath();
      for (let gx = minGX; gx <= maxGX; gx += 80) {
        const sx = (gx - playerX) * pxPerM;
        ctx.moveTo(sx, -240);
        ctx.lineTo(sx, 240);
      }
      for (let gz = minGZ; gz <= maxGZ; gz += 80) {
        const sz = (gz - playerZ) * pxPerM;
        ctx.moveTo(-240, sz);
        ctx.lineTo(240, sz);
      }
      ctx.stroke();
    }

    // World blips: interiors, police & nearby zombies
    for (let i = 0; i < blips.length; i++) {
      const b = blips[i];
      const bx = b.dx * pxPerM;
      const bz = b.dz * pxPerM;
      if (b.kind === 'rescue' || b.kind === 'supply') {
        const scale = floorMap ? 1 : Math.min(1, (RADAR_RADIUS_PX - 7) / Math.max(1, Math.hypot(bx, bz)));
        ctx.save();
        ctx.translate(bx * scale, bz * scale);
        ctx.rotate(Math.PI / 4);
        ctx.fillStyle = b.kind === 'rescue' ? '#ffae56' : '#42f6c0';
        ctx.strokeStyle = '#111b29';
        ctx.lineWidth = 1.5;
        ctx.fillRect(-4, -4, 8, 8);
        ctx.strokeRect(-4, -4, 8, 8);
        ctx.restore();
        continue;
      }
      if (bx * bx + bz * bz > (RADAR_RADIUS_PX + 12) ** 2) continue;

      const isSafeHarbor = b.kind === 'bank' || b.kind === 'hospital' || b.kind === 'city_hall';
      if (isSafeHarbor && wantedLevel > 0) {
        ctx.strokeStyle = 'rgba(0, 229, 255, 0.85)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(bx, bz, 5.6, 0, Math.PI * 2);
        ctx.stroke();
      }

      if (b.kind === 'exit' || b.kind === 'lift') {
        ctx.fillStyle = b.kind === 'exit' ? '#41ebf3' : '#ffb74b';
        ctx.fillRect(bx - 5, bz - 2, 10, 4);
      } else if (b.kind === 'supplies') {
        ctx.fillStyle = '#36ffc0';
        ctx.fillRect(bx - 4, bz - 1.5, 8, 3);
        ctx.fillRect(bx - 1.5, bz - 4, 3, 8);
      } else if (b.kind === 'bank' || b.kind === 'city_hall') {
        ctx.fillStyle = b.kind === 'city_hall' ? '#fcd34d' : '#facc15';
        ctx.fillRect(bx - 3, bz - 3, 6, 6);
      } else if (b.kind === 'club') {
        ctx.fillStyle = '#f43f5e';
        ctx.beginPath();
        ctx.arc(bx, bz, 3.2, 0, Math.PI * 2);
        ctx.fill();
      } else if (b.kind === 'hospital') {
        ctx.fillStyle = '#38bdf8';
        ctx.fillRect(bx - 3, bz - 1.2, 6, 2.4);
        ctx.fillRect(bx - 1.2, bz - 3, 2.4, 6);
      } else if (b.kind === 'precinct') {
        ctx.fillStyle = '#60a5fa';
        ctx.fillRect(bx - 2.6, bz - 2.6, 5.2, 5.2);
      } else if (b.kind === 'bodega' || b.kind === 'lobby') {
        ctx.fillStyle = b.kind === 'bodega' ? '#34d399' : '#e2e8f0';
        ctx.beginPath();
        ctx.arc(bx, bz, 2.3, 0, Math.PI * 2);
        ctx.fill();
      } else if (b.kind === 'police') {
        ctx.fillStyle = wantedLevel > 0 ? '#ef4444' : '#60a5fa';
        ctx.beginPath();
        ctx.arc(bx, bz, 2.8, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = 'rgba(251, 146, 60, 0.85)';
        ctx.fillRect(bx - 1.5, bz - 1.5, 3, 3);
      }
    }
    ctx.restore();

    // Police vision pulse border when actively wanted
    if (wantedLevel > 0) {
      ctx.strokeStyle = wantedEvading
        ? 'rgba(56, 189, 248, 0.7)'
        : 'rgba(239, 68, 68, 0.8)';
      ctx.lineWidth = 3;
      ctx.strokeRect(3, 3, w - 6, h - 6);
    }

    // Forward camera field-of-view cone + Center hero chevron pointing up
    ctx.save();
    ctx.translate(cx, cy);
    if (floorMap) {
      ctx.rotate(playerHeading);
      ctx.translate(offsetX, offsetZ);
      ctx.rotate(-playerHeading);
    }
    ctx.fillStyle = 'rgba(0, 229, 255, 0.09)';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-22, -46);
    ctx.lineTo(22, -46);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#0284c7';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(0, -6.5);
    ctx.lineTo(5, 5);
    ctx.lineTo(0, 2.5);
    ctx.lineTo(-5, 5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Subtle E / S / W perimeter ticks + bold North 'N' indicator riding the perimeter
    const northDist = RADAR_RADIUS_PX - 11;
    ctx.fillStyle = 'rgba(148, 163, 184, 0.55)';
    for (const cardAngle of [Math.PI * 0.5, Math.PI, Math.PI * 1.5]) {
      const tx = cx + Math.sin(playerHeading + cardAngle) * (northDist + 2);
      const ty = cy - Math.cos(playerHeading + cardAngle) * (northDist + 2);
      ctx.beginPath();
      ctx.arc(tx, ty, 1.7, 0, Math.PI * 2);
      ctx.fill();
    }
    const nx = cx + Math.sin(playerHeading) * northDist;
    const ny = cy - Math.cos(playerHeading) * northDist;
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(nx, ny, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 9px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', nx, ny + 0.5);

    ctx.restore();
    ctx.restore();
  }, [playerX, playerZ, playerHeading, wantedLevel, wantedEvading, blips, floorMap, districtMap]);

  return (
    <div className="leonida-minimap" aria-label="Leonida GPS Radar">
      <canvas ref={canvasRef} width={132} height={132} />
      <div className="leonida-street-pill">{streetName}</div>
    </div>
  );
});
