import type { QualityMode } from './qualityGovernor';

/**
 * Control surface shared by the Three.js engine and the Unity WebGL host.
 * The touch deck (MobileTouchDeck) only talks to this interface, so it drives either renderer.
 */
export interface GameControls {
  /** Stick position: x right, y down (screen space), each -1..1. */
  setMobileMove(x: number, y: number): void;
  /** Look drag in CSS pixels since the last call. */
  rotateCameraByTouch(dx: number, dy: number): void;
  /** Positive zooms out. */
  zoomCameraByDelta(delta: number): void;
  setMobileFiring(active: boolean): void;
  triggerPunch?(): void;
  triggerCarGrabOrThrow(): void;
  triggerMeteorSlam(): void;
  toggleFlight(): void;
  /** -1 descend, 0 hold, 1 climb. */
  setMobileAscend(dir: number): void;
  setBoost(active: boolean): void;
  toggleEnterExitVehicle?(): void;
  setMobileBrake?(active: boolean): void;
  triggerCarHorn?(): void;
  triggerInteriorInteraction?(): void;
  triggerJumpOrVault?(): void;
  cycleAtmosphereMode?(): void;
  toggleRain?(): void;
  toggleAudioMute?(): boolean;
  setQualityMode?(mode: QualityMode): void;
  cycleQualityMode?(): QualityMode;
  setPaused?(paused: boolean): void;
  dispose(): void;
}
