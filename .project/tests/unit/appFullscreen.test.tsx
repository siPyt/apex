import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { App } from '../../../src/App';
import type { EngineCallbacks } from '../../../src/engine/openWorldEngine';
import { WEB_SESSION_STORAGE_KEY } from '../../../src/components/VercelLoginGate';
import { WALKTHROUGH_STORAGE_KEY } from '../../../src/components/UiWalkthroughOverlay';

vi.mock('@ionic/react', () => ({
  IonApp: 'div', IonPage: 'div', IonContent: 'ion-content', setupIonicReact: vi.fn(),
}));
vi.mock('../../../src/components/LeonidaMinimap', () => ({ LeonidaMinimap: () => null }));
vi.mock('../../../src/components/MobileTouchDeck', () => ({ MobileTouchDeck: () => null }));
vi.mock('../../../src/engine/openWorldEngine', () => ({
  ApexOpenWorldEngine: class {
    constructor(_viewport: HTMLElement, callbacks: EngineCallbacks) {
      callbacks.onLoadProgress?.({ ready: true, progress: 1, stage: 'Ready' });
    }
    dispose() {}
  },
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.removeItem(WEB_SESSION_STORAGE_KEY);
  localStorage.removeItem(WALKTHROUGH_STORAGE_KEY);
  document.documentElement.classList.remove('is-touch-ui');
  Reflect.deleteProperty(document.documentElement, 'requestFullscreen');
});

it('only requests fullscreen when the player taps Full Screen', async () => {
  sessionStorage.setItem(WEB_SESSION_STORAGE_KEY, 'authenticated');
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(pointer: coarse)' }));
  const request = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(document.documentElement, 'requestFullscreen', {
    configurable: true, value: request,
  });

  render(<App />);
  fireEvent.click(screen.getByRole('button', { name: /Start game/i }));
  const skip = await screen.findByRole('button', { name: /Skip walkthrough/i }, { timeout: 3000 });
  fireEvent.click(skip);
  fireEvent.keyDown(window, { code: 'KeyP' });
  fireEvent.click(screen.getByRole('button', { name: 'RESUME' }));
  expect(request).not.toHaveBeenCalled();

  fireEvent.keyDown(window, { code: 'KeyP' });
  fireEvent.click(screen.getByRole('button', { name: 'FULL SCREEN' }));
  expect(request).toHaveBeenCalledOnce();
});
