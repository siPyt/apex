import React from 'react';
import { TelemetrySnapshot } from '../engine/gameState';

interface MinimapRadarProps {
  telemetry: TelemetrySnapshot;
}

export const MinimapRadar: React.FC<MinimapRadarProps> = ({ telemetry }) => {
  const size = 132;
  const half = size / 2;
  // Adaptive zoom: wider tactical overview when soaring at high altitude across Greater Leonida
  const scale = telemetry.altitude > 220 ? 0.24 : telemetry.altitude > 80 ? 0.38 : 0.52;

  const cos = Math.cos(telemetry.playerHeading);
  const sin = Math.sin(telemetry.playerHeading);

  const worldToRadar = (wx: number, wz: number): [number, number] => {
    const dx = wx - telemetry.playerX;
    const dz = wz - telemetry.playerZ;
    const rx = dx * cos - dz * sin;
    const rz = dx * sin + dz * cos;
    return [half + rx * scale, half + rz * scale];
  };

  // Nearby 80m world-space avenue grid lines for authentic GTA street radar orientation
  const gridSpan = Math.ceil(half / scale / 80) * 80;
  const baseAveX = Math.round(telemetry.playerX / 80) * 80;
  const baseAveZ = Math.round(telemetry.playerZ / 80) * 80;
  const gridLines: Array<{ x1: number; y1: number; x2: number; y2: number; highway?: boolean }> = [];

  for (let gx = baseAveX - gridSpan; gx <= baseAveX + gridSpan; gx += 80) {
    const [x1, y1] = worldToRadar(gx, telemetry.playerZ - gridSpan - 80);
    const [x2, y2] = worldToRadar(gx, telemetry.playerZ + gridSpan + 80);
    gridLines.push({ x1, y1, x2, y2 });
  }
  for (let gz = baseAveZ - gridSpan; gz <= baseAveZ + gridSpan; gz += 80) {
    const [x1, y1] = worldToRadar(telemetry.playerX - gridSpan - 80, gz);
    const [x2, y2] = worldToRadar(telemetry.playerX + gridSpan + 80, gz);
    gridLines.push({ x1, y1, x2, y2, highway: gz === 0 || gz === -640 });
  }

  // Rotating North (-Z) compass badge along outer bezel
  const northRadius = half - 9;
  const northX = half + sin * northRadius;
  const northY = half - cos * northRadius;

  return (
    <div className="radar-dock">
      <div className="radar-ring">
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
          <defs>
            <clipPath id="leonida-radar-clip">
              <circle cx={half} cy={half} r={half - 3} />
            </clipPath>
          </defs>

          <g clipPath="url(#leonida-radar-clip)">
            {/* Rotating 80m Leonida Avenue & Causeway Grid */}
            {gridLines.map((ln, idx) => (
              <line
                key={`g-${idx}`}
                x1={ln.x1}
                y1={ln.y1}
                x2={ln.x2}
                y2={ln.y2}
                stroke={ln.highway ? 'rgba(0, 245, 212, 0.28)' : 'rgba(255, 255, 255, 0.11)'}
                strokeWidth={ln.highway ? '2' : '1.3'}
              />
            ))}

            <circle
              cx={half}
              cy={half}
              r={half - 18}
              fill="none"
              stroke="rgba(0,245,212,0.16)"
              strokeWidth="1"
            />
            <circle
              cx={half}
              cy={half}
              r={half - 40}
              fill="none"
              stroke="rgba(255,42,133,0.16)"
              strokeWidth="1"
            />

            {/* Camera FOV Cone */}
            <polygon
              points={`${half},${half} ${half - 24},10 ${half + 24},10`}
              fill="rgba(255, 200, 61, 0.14)"
            />

            {/* Civilians (Cyan), Cars (Gold), and Zombies (Crimson/Orange) */}
            {telemetry.radarBlips.map((blip, idx) => {
              const [px, py] = worldToRadar(blip.x, blip.z);
              if (px < 6 || px > size - 6 || py < 6 || py > size - 6) return null;

              const color =
                blip.kind === 'civilian'
                  ? '#00f5d4'
                  : blip.kind === 'car'
                    ? '#ffd166'
                    : blip.kind === 'brute'
                      ? '#ff8800'
                      : '#ff2a6d';
              const r =
                blip.kind === 'civilian' ? 3.8 : blip.kind === 'brute' ? 4 : 2.8;

              return <circle key={idx} cx={px} cy={py} r={r} fill={color} />;
            })}
          </g>

          {/* North Indicator */}
          <circle cx={northX} cy={northY} r={6.5} fill="rgba(9, 12, 24, 0.92)" stroke="#ff2a85" strokeWidth="1" />
          <text
            x={northX}
            y={northY + 3}
            textAnchor="middle"
            fill="#ffffff"
            fontSize="8"
            fontWeight="800"
            fontFamily="sans-serif"
          >
            N
          </text>

          {/* APEX Center Arrow */}
          <polygon
            points={`${half},${half - 6} ${half - 5},${half + 5} ${half + 5},${half + 5}`}
            fill="#ffc83d"
          />
        </svg>
      </div>

      <div className="district-tag">
        {telemetry.districtName} • {telemetry.speedKmh} KM/H • ALT {telemetry.altitude}M
      </div>
    </div>
  );
};
