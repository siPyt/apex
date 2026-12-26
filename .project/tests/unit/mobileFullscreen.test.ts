import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Capacitor } from '@capacitor/core';
import { canEnterGameFullscreen, enterGameFullscreen } from '../../../src/mobileFullscreen';

describe('Mobile web fullscreen', () => {
  const request = vi.fn();
  const lock = vi.fn();
  const root = document.documentElement;
  const original = Object.getOwnPropertyDescriptor(root, 'requestFullscreen');

  beforeEach(() => {
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(false);
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    vi.stubGlobal('screen', { orientation: { lock } });
    request.mockReset().mockResolvedValue(undefined);
    lock.mockReset().mockResolvedValue(undefined);
    Object.defineProperty(root, 'requestFullscreen', { configurable: true, value: request });
  });

  afterEach(() => {
    if (original) Object.defineProperty(root, 'requestFullscreen', original);
    else Reflect.deleteProperty(root, 'requestFullscreen');
    Reflect.deleteProperty(document, 'fullscreenEnabled');
    Reflect.deleteProperty(document, 'fullscreenElement');
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('requests the entire page in the tap handler and waits for fullscreen before locking landscape', async () => {
    let accept!: () => void;
    request.mockReturnValue(new Promise<void>(resolve => { accept = resolve; }));
    const opening = enterGameFullscreen(true);
    expect(request.mock.contexts[0]).toBe(root);
    expect(request).toHaveBeenCalledWith({ navigationUI: 'hide' });
    expect(lock).not.toHaveBeenCalled();
    accept();
    await opening;
    expect(lock).toHaveBeenCalledWith('landscape');
  });

  it('allows a fresh request on Resume after Android exits fullscreen', async () => {
    await enterGameFullscreen(true);
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: root });
    await enterGameFullscreen(true);
    expect(request).toHaveBeenCalledOnce();
    Reflect.deleteProperty(document, 'fullscreenElement');
    await enterGameFullscreen(true);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('skips desktop controls, native apps and already fullscreen web apps', async () => {
    await enterGameFullscreen(false);
    vi.mocked(Capacitor.isNativePlatform).mockReturnValue(true);
    await enterGameFullscreen(true);
    vi.mocked(Capacitor.isNativePlatform).mockReturnValue(false);
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(display-mode: fullscreen)' }));
    await enterGameFullscreen(true);
    expect(request).not.toHaveBeenCalled();
    expect(lock).not.toHaveBeenCalled();
  });

  it('keeps the rotation prompt usable when fullscreen is missing or disabled', async () => {
    Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, value: false });
    expect(canEnterGameFullscreen(true)).toBe(false);
    await enterGameFullscreen(true);
    Reflect.deleteProperty(document, 'fullscreenEnabled');
    Reflect.deleteProperty(root, 'requestFullscreen');
    expect(canEnterGameFullscreen(true)).toBe(false);
    await enterGameFullscreen(true);
    expect(request).not.toHaveBeenCalled();
  });

  it('keeps play available after denied fullscreen and unsupported rotation', async () => {
    request.mockRejectedValueOnce(new DOMException('Blocked', 'NotAllowedError'))
      .mockImplementationOnce(() => { throw new TypeError('Unsupported'); });
    await enterGameFullscreen(true);
    await enterGameFullscreen(true);
    expect(lock).not.toHaveBeenCalled();
    lock.mockRejectedValueOnce(new Error('Orientation unavailable'));
    await expect(enterGameFullscreen(true)).resolves.toBeUndefined();
    expect(lock).toHaveBeenCalledOnce();
  });
});
