import React from 'react';
import { TelemetrySnapshot } from '../engine/gameState';

interface MinimapRadarProps {
  telemetry: TelemetrySnapshot;
}

export const MinimapRadar: React.FC<MinimapRadarProps> = ({ telemetry }) => {
  const size = 132;
  const half = size / 2;
  const scale = 0.55;

  return (
    <div className="radar-dock">
      <div className="radar-ring">
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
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
          <line
            x1={half}
            y1={0}
            x2={half}
            y2={size}
            stroke="rgba(255,255,255,0.08)"
            strokeWidth="1"
          />
          <line
            x1={0}
            y1={half}
            x2={size}
            y2={half}
            stroke="rgba(255,255,255,0.08)"
            strokeWidth="1"
          />

          {/* Camera FOV Cone */}
          <polygon
            points={`${half},${half} ${half - 24},10 ${half + 24},10`}
            fill="rgba(255, 200, 61, 0.14)"
          />

          {/* Civilians (Cyan), Cars (Gold), and Zombies (Crimson/Orange) */}
          {telemetry.radarBlips.map((blip, idx) => {
            const dx = blip.x - telemetry.playerX;
            const dz = blip.z - telemetry.playerZ;
            const cos = Math.cos(telemetry.playerHeading);
            const sin = Math.sin(telemetry.playerHeading);
            const rx = dx * cos - dz * sin;
            const rz = dx * sin + dz * cos;

            const px = half + rx * scale;
            const py = half + rz * scale;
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

          {/* Sovereign Center Arrow */}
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
