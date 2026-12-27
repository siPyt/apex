import { Capacitor } from '@capacitor/core';

export function canEnterGameFullscreen(touchUi: boolean): boolean {
  return touchUi && !Capacitor.isNativePlatform() &&
    !document.fullscreenElement && document.fullscreenEnabled !== false &&
    typeof document.documentElement.requestFullscreen === 'function' &&
    !window.matchMedia?.('(display-mode: fullscreen)').matches;
}

export async function lockGameLandscape(): Promise<void> {
  const orientation = window.screen.orientation as ScreenOrientation & {
    lock?: (mode: 'landscape') => Promise<void>;
  };
  try {
    await orientation?.lock?.('landscape');
  } catch {
    // The existing rotate prompt remains usable if orientation lock is unavailable.
  }
}

/** The root keeps the canvas and controls together when the menu closes. */
export async function enterGameFullscreen(touchUi: boolean): Promise<void> {
  if (!canEnterGameFullscreen(touchUi)) return;
  try {
    await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
  } catch {
    // An embedded browser or a permissions policy can decline the request.
    return;
  }
  await lockGameLandscape();
}
