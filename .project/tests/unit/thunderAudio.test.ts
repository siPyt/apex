import { afterEach, describe, expect, it, vi } from 'vitest';

interface CreatedBufferRecord {
  numberOfChannels: number;
  length: number;
  durationSec: number;
  channels: Float32Array[];
}

function installMockAudioContext() {
  const sampleRate = 48000;
  let mockTime = 1.0;

  const buffers: CreatedBufferRecord[] = [];
  const oscillators: Array<{ type: OscillatorType; startFreq: number; endFreq: number }> = [];
  const filters: Array<{ type: BiquadFilterType; startFreq: number; endFreq?: number }> = [];
  let compressorCount = 0;

  const makeParam = (initial = 0, onRamp?: (val: number) => void) => ({
    value: initial,
    setValueAtTime: vi.fn((val: number) => {
      onRamp?.(val);
    }),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn((val: number) => {
      onRamp?.(val);
    }),
  });

  const makeNode = () => ({
    connect: vi.fn(),
    disconnect: vi.fn(),
  });

  class MockAudioContext {
    public sampleRate = sampleRate;
    public state = 'running';
    public destination = makeNode();
    public get currentTime() {
      return mockTime;
    }
    public resume = vi.fn(async () => {});
    public createDynamicsCompressor = vi.fn(() => {
      compressorCount++;
      return {
        ...makeNode(),
        threshold: makeParam(-10),
        knee: makeParam(12),
        ratio: makeParam(6),
        attack: makeParam(0.003),
        release: makeParam(0.2),
      };
    });
    public createBuffer = vi.fn((channels: number, length: number, rate: number) => {
      const arrays = Array.from({ length: channels }, () => new Float32Array(length));
      buffers.push({
        numberOfChannels: channels,
        length,
        durationSec: length / rate,
        channels: arrays,
      });
      return {
        numberOfChannels: channels,
        length,
        sampleRate: rate,
        duration: length / rate,
        getChannelData: (idx: number) => arrays[idx],
      };
    });
    public createBufferSource = vi.fn(() => ({
      ...makeNode(),
      buffer: null,
      start: vi.fn(),
      stop: vi.fn(),
    }));
    public createWaveShaper = vi.fn(() => ({
      ...makeNode(),
      curve: null,
      oversample: 'none',
    }));
    public createBiquadFilter = vi.fn(() => {
      const rec: { type: BiquadFilterType; startFreq: number; endFreq?: number } = {
        type: 'lowpass',
        startFreq: 350,
      };
      filters.push(rec);
      return {
        ...makeNode(),
        get type() {
          return rec.type;
        },
        set type(t: BiquadFilterType) {
          rec.type = t;
        },
        frequency: makeParam(350, (v) => {
          if (rec.startFreq === 350) rec.startFreq = v;
          else rec.endFreq = v;
        }),
        Q: makeParam(1),
      };
    });
    public createGain = vi.fn(() => ({
      ...makeNode(),
      gain: makeParam(1),
    }));
    public createOscillator = vi.fn(() => {
      const rec: { type: OscillatorType; startFreq: number; endFreq: number } = {
        type: 'sine',
        startFreq: 0,
        endFreq: 0,
      };
      oscillators.push(rec);
      return {
        ...makeNode(),
        get type() {
          return rec.type;
        },
        set type(t: OscillatorType) {
          rec.type = t;
        },
        frequency: makeParam(0, (v) => {
          if (rec.startFreq === 0) rec.startFreq = v;
          else rec.endFreq = v;
        }),
        start: vi.fn(),
        stop: vi.fn(),
      };
    });
  }

  Object.defineProperty(window, 'AudioContext', {
    configurable: true,
    writable: true,
    value: MockAudioContext,
  });

  return {
    advanceTime: (sec: number) => {
      mockTime += sec;
    },
    getBuffers: () => buffers,
    getOscillators: () => oscillators,
    getFilters: () => filters,
    getCompressorCount: () => compressorCount,
  };
}

describe('Lightning thunder-crash audio synthesis', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.resetModules();
  });

  it('builds a stereo multi-layer thunder crash (crack + crunch + sub shock + long rolling boom) with compressor protection', async () => {
    const mock = installMockAudioContext();
    const { soundFX } = await import('../../../src/engine/audioSynth');

    soundFX.playLightningZap();

    const bufs = mock.getBuffers();
    expect(mock.getCompressorCount()).toBe(1);
    expect(bufs.length).toBeGreaterThanOrEqual(3);
    expect(bufs.every((b) => b.numberOfChannels === 2)).toBe(true);

    // Long rolling atmospheric thunder tail > 1.0s
    const longest = Math.max(...bufs.map((b) => b.durationSec));
    expect(longest).toBeGreaterThan(1.1);

    // Every sample must remain safely within [-1, 1] and non-NaN
    for (const b of bufs) {
      for (const ch of b.channels) {
        for (let i = 0; i < ch.length; i += 64) {
          expect(Number.isFinite(ch[i])).toBe(true);
          expect(Math.abs(ch[i])).toBeLessThanOrEqual(1);
        }
      }
    }

    // Sub-sonic chest boom only (no high sci-fi sawtooth zap oscillators)
    const oscs = mock.getOscillators();
    expect(oscs.length).toBe(1);
    expect(oscs[0].startFreq).toBeLessThan(100);
    expect(oscs[0].endFreq).toBeLessThanOrEqual(25);
  });

  it('shortens rapid-fire rolling tails cleanly when bolts trigger back-to-back within 200ms', async () => {
    const mock = installMockAudioContext();
    const { soundFX } = await import('../../../src/engine/audioSynth');

    soundFX.playLightningZap();
    const firstMax = Math.max(...mock.getBuffers().map((b) => b.durationSec));

    mock.advanceTime(0.2);
    const beforeSecondCount = mock.getBuffers().length;
    soundFX.playLightningZap();
    const rapidMax = Math.max(
      ...mock.getBuffers().slice(beforeSecondCount).map((b) => b.durationSec),
    );

    expect(firstMax).toBeGreaterThan(1.1);
    expect(rapidMax).toBeLessThan(firstMax * 0.65);

    // Works safely on playThunderclap & playShazamSkyBolt as well
    soundFX.playThunderclap();
    soundFX.playShazamSkyBolt();
    expect(mock.getCompressorCount()).toBe(1);
  });
});
