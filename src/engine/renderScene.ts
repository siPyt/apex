import type { Camera, Scene } from 'three';

interface DirectRenderer {
  info: { render: { frame: number } };
  shadowMap: { enabled: boolean; autoUpdate: boolean; needsUpdate: boolean };
  render(scene: Scene, camera: Camera): void;
}

/** Draw the world when postprocessing is off. In Three r170 the shadow
 * pass caches skeletons and dynamic geometry *after* the renderer advances
 * its frame counter. Without a subsequent fullscreen pass, the next draw
 * reuses that cache key and skips uploads for moving shadow casters.
 * Keep the shadow key separate without adding a draw or forcing shadows. */
export function renderDirectScene(renderer: DirectRenderer, scene: Scene, camera: Camera): void {
  const shadows = renderer.shadowMap;
  const refresh = shadows.enabled && (shadows.autoUpdate || shadows.needsUpdate);
  renderer.render(scene, camera);
  if (refresh) renderer.info.render.frame++;
}
