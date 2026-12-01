/**
 * Self-contained Web Audio API procedural sound synthesizer for:
 * - Gritty, menacing high-voltage lightning arcs, transformer hum & jagged crackles
 * - One-handed car chassis strain & concussive hurl booms
 * - Thunderclap sonic shockwaves & orbital storm sky-bolts
 */

class ProceduralSoundEngine {
  private ctx: AudioContext | null = null;
  private gritCurve: Float32Array<ArrayBuffer> | null = null;
  public muted = false;

  private ensureContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private getGritDistortionCurve(): Float32Array<ArrayBuffer> {
    if (this.gritCurve) return this.gritCurve;
    const samples = 1024;
    const curve = new Float32Array(new ArrayBuffer(samples * 4));
    const drive = 9.5;
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / samples - 1;
      curve[i] = Math.tanh(x * drive) * 0.92;
    }
    this.gritCurve = curve;
    return curve;
  }

  public playLightningZap(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const dur = 0.26;
    const bufferSize = Math.floor(ctx.sampleRate * dur);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);

    // Jagged multi-spike arc crackle (simulates violent dielectric air breakdown + re-strikes)
    let env = 1.0;
    for (let i = 0; i < bufferSize; i++) {
      if (i % 680 === 0 && Math.random() < 0.68) {
        env = 0.55 + Math.random() * 0.65;
      }
      env *= 0.9965;
      const white = Math.random() * 2 - 1;
      const snap = Math.abs(white) > 0.82 ? Math.sign(white) * 1.45 : white * 0.55;
      data[i] = snap * env * Math.exp(-i / (bufferSize * 0.58));
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const shaper = ctx.createWaveShaper();
    shaper.curve = this.getGritDistortionCurve();
    shaper.oversample = '2x';

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1450 + Math.random() * 650, now);
    filter.frequency.exponentialRampToValueAtTime(620, now + dur);
    filter.Q.value = 1.35;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.32, now);
    gain.gain.exponentialRampToValueAtTime(0.004, now + dur);

    noise.connect(shaper);
    shaper.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    noise.start(now);

    // Menacing low-end transformer arc rip + sub-bass thump
    const saw = ctx.createOscillator();
    saw.type = 'sawtooth';
    saw.frequency.setValueAtTime(165 + Math.random() * 45, now);
    saw.frequency.exponentialRampToValueAtTime(42, now + 0.21);
    const sawGain = ctx.createGain();
    sawGain.gain.setValueAtTime(0.18, now);
    sawGain.gain.exponentialRampToValueAtTime(0.001, now + 0.21);
    saw.connect(shaper);
    saw.connect(sawGain);
    sawGain.connect(ctx.destination);
    saw.start(now);
    saw.stop(now + 0.21);

    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(98, now);
    sub.frequency.exponentialRampToValueAtTime(28, now + 0.19);
    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(0.28, now);
    subGain.gain.exponentialRampToValueAtTime(0.002, now + 0.19);
    sub.connect(subGain);
    subGain.connect(ctx.destination);
    sub.start(now);
    sub.stop(now + 0.19);
  }

  /** Metallic chassis groan + electric hum when hoisting a car overhead with one hand. */
  public playCarStrain(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(62, now);
    osc.frequency.linearRampToValueAtTime(84, now + 0.28);
    osc.frequency.exponentialRampToValueAtTime(46, now + 0.55);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(340, now);
    filter.Q.value = 4.2;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.003, now + 0.55);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.55);
  }

  public playThunderclap(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(145, now);
    osc.frequency.exponentialRampToValueAtTime(24, now + 0.5);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.48, now);
    gain.gain.exponentialRampToValueAtTime(0.005, now + 0.5);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.5);

    // Sharp pressure-wave crack transient
    const crackLen = Math.floor(ctx.sampleRate * 0.12);
    const buf = ctx.createBuffer(1, crackLen, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < crackLen; i++) {
      ch[i] = (Math.random() * 2 - 1) * Math.exp(-i / (crackLen * 0.22));
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const cg = ctx.createGain();
    cg.gain.setValueAtTime(0.26, now);
    cg.gain.exponentialRampToValueAtTime(0.004, now + 0.12);
    src.connect(cg);
    cg.connect(ctx.destination);
    src.start(now);
  }

  public playCarExplosion(mega = false): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const duration = mega ? 1.25 : 0.72;

    const bufferSize = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / bufferSize, 1.55);
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(mega ? 740 : 520, now);
    filter.frequency.exponentialRampToValueAtTime(48, now + duration);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(mega ? 0.62 : 0.44, now);
    gain.gain.exponentialRampToValueAtTime(0.005, now + duration);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    noise.start(now);
  }

  public playShazamSkyBolt(): void {
    this.playLightningZap();
    this.playCarExplosion(true);
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Dark menacing minor-second / fifth storm rumble instead of bright major triad
    [49.0, 52.0, 73.4, 98.0].forEach((freq) => {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.72, now + 1.35);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.13, now);
      g.gain.exponentialRampToValueAtTime(0.002, now + 1.35);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 1.35);
    });
  }

  public playPlayerHit(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.14);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.16, now);
    g.gain.exponentialRampToValueAtTime(0.004, now + 0.14);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.14);
  }
}

export const soundFX = new ProceduralSoundEngine();
