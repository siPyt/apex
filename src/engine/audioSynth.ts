/**
 * Self-contained Web Audio API procedural sound synthesizer for:
 * - Gritty, menacing high-voltage lightning arcs, transformer hum & jagged crackles
 * - One-handed car chassis strain & concussive hurl booms
 * - Thunderclap sonic shockwaves & orbital storm sky-bolts
 */

const POLICE_SHOT_VOLUME = 0.17;

function clampSample(v: number): number {
  return Math.max(-1, Math.min(1, v));
}

class ProceduralSoundEngine {
  private ctx: AudioContext | null = null;
  private gritCurve: Float32Array<ArrayBuffer> | null = null;
  private masterOut: AudioNode | null = null;
  private lastZapTime = -10;
  public muted = false;

  private ensureContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.masterOut = null;
      this.lastZapTime = -10;
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  /** Shared bus with dynamics limiter so layered thunder crashes never clip output. */
  private getOutputNode(ctx: AudioContext): AudioNode {
    if (this.masterOut) return this.masterOut;
    if (typeof ctx.createDynamicsCompressor === 'function') {
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -10;
      comp.knee.value = 12;
      comp.ratio.value = 6;
      comp.attack.value = 0.003;
      comp.release.value = 0.2;
      comp.connect(ctx.destination);
      this.masterOut = comp;
      return comp;
    }
    this.masterOut = ctx.destination;
    return ctx.destination;
  }

  private getGritDistortionCurve(): Float32Array<ArrayBuffer> {
    if (this.gritCurve) return this.gritCurve;
    const samples = 1024;
    const curve = new Float32Array(new ArrayBuffer(samples * 4));
    const drive = 7.5;
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / samples - 1;
      curve[i] = Math.tanh(x * drive) * 0.92;
    }
    this.gritCurve = curve;
    return curve;
  }

  /**
   * Stereo N-wave supersonic crack + jittered return-stroke discharges (broadband air rip, zero sci-fi pitch sweep).
   */
  private createThunderCrackBuffer(ctx: AudioContext, dur: number): AudioBuffer {
    const len = Math.max(64, Math.floor(ctx.sampleRate * dur));
    const buffer = ctx.createBuffer(2, len, ctx.sampleRate);
    const L = buffer.getChannelData(0);
    const R = buffer.getChannelData(1);

    // Asymmetric return-stroke peaks mimic lightning leader branches collapsing milliseconds apart.
    const peaks = [0.004, 0.036 + Math.random() * 0.025, 0.095 + Math.random() * 0.045];
    const haasShift = Math.max(12, Math.floor(ctx.sampleRate * 0.0022));

    let pinkL = 0;
    let pinkR = 0;
    for (let i = 0; i < len; i++) {
      const t = i / ctx.sampleRate;
      const u = i / len;
      let env = Math.exp(-u * 6.5) * 0.42;
      for (let p = 0; p < peaks.length; p++) {
        const dt = t - peaks[p];
        if (dt >= 0) {
          env += (p === 0 ? 1.0 : 0.65 - p * 0.14) * Math.exp(-dt * (p === 0 ? 46 : 28));
        }
      }
      const nL = Math.random() * 2 - 1;
      const nR = Math.random() * 2 - 1;
      pinkL = pinkL * 0.58 + nL * 0.42;
      pinkR = pinkR * 0.58 + nR * 0.42;
      // Preserve sharp pressure spikes inside dense crackle.
      const sL = Math.abs(nL) > 0.78 ? Math.sign(nL) * 1.35 : pinkL;
      const sR = Math.abs(nR) > 0.78 ? Math.sign(nR) * 1.35 : pinkR;
      L[i] = clampSample(sL * env);
      const rIdx = Math.min(len - 1, i + (i % 2 === 0 ? 0 : haasShift));
      R[rIdx] = clampSample(sR * env * 0.96);
    }
    return buffer;
  }

  /**
   * Stereo rolling sky-and-skyline thunder boom built from integrated Brownian turbulence
   * with irregular acoustic reflection swells.
   */
  private createRollingThunderBuffer(ctx: AudioContext, dur: number): AudioBuffer {
    const len = Math.max(128, Math.floor(ctx.sampleRate * dur));
    const buffer = ctx.createBuffer(2, len, ctx.sampleRate);
    const L = buffer.getChannelData(0);
    const R = buffer.getChannelData(1);

    const swellOffsetA = Math.random() * Math.PI * 2;
    const swellOffsetB = Math.random() * Math.PI * 2;
    let bL = 0;
    let bR = 0;
    for (let i = 0; i < len; i++) {
      const u = i / len;
      const attack = Math.min(1, u / 0.045);
      const decay = Math.pow(1 - u, 1.35);
      const reflectionSwell =
        0.72 +
        0.28 * Math.sin(u * Math.PI * 5.5 + swellOffsetA) * Math.cos(u * Math.PI * 3.1 + swellOffsetB);
      bL = bL * 0.965 + (Math.random() * 2 - 1) * 0.24;
      bR = bR * 0.965 + (Math.random() * 2 - 1) * 0.24;
      const env = attack * decay * reflectionSwell * 1.45;
      L[i] = clampSample(bL * env);
      R[i] = clampSample(bR * env);
    }
    return buffer;
  }

  /** Multi-layer atmospheric thunder crash (air crack -> plasma tear -> chest sub-boom -> rolling echo). */
  private triggerThunderCrashLayer(
    ctx: AudioContext,
    now: number,
    intensity: number,
    tailScale: number,
  ): void {
    const out = this.getOutputNode(ctx);

    // 1. Instant close-range supersonic crack (broadband snap without resonant sci-fi filter sweep)
    const crackDur = 0.28 + Math.random() * 0.08;
    const crackSrc = ctx.createBufferSource();
    crackSrc.buffer = this.createThunderCrackBuffer(ctx, crackDur);

    const crackShaper = ctx.createWaveShaper();
    crackShaper.curve = this.getGritDistortionCurve();
    crackShaper.oversample = '2x';

    const crackHp = ctx.createBiquadFilter();
    crackHp.type = 'highpass';
    crackHp.frequency.setValueAtTime(160, now);

    const crackGain = ctx.createGain();
    crackGain.gain.setValueAtTime(0.42 * intensity, now);
    crackGain.gain.exponentialRampToValueAtTime(0.004, now + crackDur);

    crackSrc.connect(crackShaper);
    crackShaper.connect(crackHp);
    crackHp.connect(crackGain);
    crackGain.connect(out);
    crackSrc.start(now);

    // 2. Heavy midrange air-collapse crunch (warm descending lowpass across 1900Hz -> 240Hz)
    const crunchDur = Math.max(0.24, 0.42 * (0.65 + tailScale * 0.35));
    const crunchSrc = ctx.createBufferSource();
    crunchSrc.buffer = this.createThunderCrackBuffer(ctx, crunchDur);
    const crunchLp = ctx.createBiquadFilter();
    crunchLp.type = 'lowpass';
    crunchLp.frequency.setValueAtTime(1950 + Math.random() * 450, now);
    crunchLp.frequency.exponentialRampToValueAtTime(210, now + crunchDur);
    crunchLp.Q.value = 0.7;
    const crunchGain = ctx.createGain();
    crunchGain.gain.setValueAtTime(0.32 * intensity, now);
    crunchGain.gain.exponentialRampToValueAtTime(0.004, now + crunchDur);
    crunchSrc.connect(crunchLp);
    crunchLp.connect(crunchGain);
    crunchGain.connect(out);
    crunchSrc.start(now);

    // 3. Chest-thumping sub-bass shockwave displacement (pure sub-sonic thud, never a high laser pitch)
    const sub = ctx.createOscillator();
    sub.type = 'triangle';
    sub.frequency.setValueAtTime(72 + Math.random() * 14, now);
    sub.frequency.exponentialRampToValueAtTime(22, now + 0.28);
    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(0.46 * intensity, now);
    subGain.gain.exponentialRampToValueAtTime(0.003, now + 0.3);
    sub.connect(subGain);
    subGain.connect(out);
    sub.start(now);
    sub.stop(now + 0.3);

    // 4. Rolling atmospheric thunder boom echoing down concrete avenues
    const rollDur = Math.max(0.45, 1.35 * tailScale);
    const rollSrc = ctx.createBufferSource();
    rollSrc.buffer = this.createRollingThunderBuffer(ctx, rollDur);

    const rollLp = ctx.createBiquadFilter();
    rollLp.type = 'lowpass';
    rollLp.frequency.setValueAtTime(380, now);
    rollLp.frequency.exponentialRampToValueAtTime(42, now + rollDur);
    rollLp.Q.value = 0.85;

    const rollGain = ctx.createGain();
    const boomPeak = (0.38 * intensity) * Math.min(1, 0.55 + tailScale * 0.45);
    rollGain.gain.setValueAtTime(0.01, now);
    rollGain.gain.linearRampToValueAtTime(boomPeak, now + 0.055);
    rollGain.gain.exponentialRampToValueAtTime(0.003, now + rollDur);

    rollSrc.connect(rollLp);
    rollLp.connect(rollGain);
    rollGain.connect(out);
    rollSrc.start(now);
  }

  public playLightningZap(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const sinceLast = now - this.lastZapTime;
    this.lastZapTime = now;

    // Rapid clicks stay punchy and non-muddy by shortening consecutive rolling boom tails.
    const isRapid = sinceLast >= 0 && sinceLast < 0.45;
    const intensity = isRapid ? 0.86 : 1.0;
    const tailScale = isRapid ? 0.46 : 1.0;
    this.triggerThunderCrashLayer(ctx, now, intensity, tailScale);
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

    this.triggerThunderCrashLayer(ctx, now, 1.15, 1.25);

    // Extra deep concussive shockwave punch for car throws & orbital shockwaves.
    const slam = ctx.createOscillator();
    slam.type = 'sine';
    slam.frequency.setValueAtTime(92, now);
    slam.frequency.exponentialRampToValueAtTime(22, now + 0.45);
    const slamGain = ctx.createGain();
    slamGain.gain.setValueAtTime(0.36, now);
    slamGain.gain.exponentialRampToValueAtTime(0.004, now + 0.45);
    slam.connect(slamGain);
    slamGain.connect(this.getOutputNode(ctx));
    slam.start(now);
    slam.stop(now + 0.45);
  }

  public playPoliceGunshot(distanceMeters: number): void {
    const ctx = this.ensureContext();
    if (!ctx || distanceMeters > 120) return;
    const now = ctx.currentTime;
    const volume = POLICE_SHOT_VOLUME / (1 + distanceMeters / 18);
    const duration = 0.16;
    const length = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      const t = i / length;
      data[i] =
        (Math.random() * 2 - 1) *
        Math.exp(-t * 16) *
        (0.65 + Math.sin(t * Math.PI * 18) * 0.35);
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 320;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.002, now + duration);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    source.start(now);

    const crack = ctx.createOscillator();
    crack.type = 'square';
    crack.frequency.setValueAtTime(145, now);
    crack.frequency.exponentialRampToValueAtTime(52, now + 0.09);
    const crackGain = ctx.createGain();
    crackGain.gain.setValueAtTime(volume * 0.7, now);
    crackGain.gain.exponentialRampToValueAtTime(0.002, now + 0.09);
    crack.connect(crackGain);
    crackGain.connect(ctx.destination);
    crack.start(now);
    crack.stop(now + 0.09);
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

  /**
   * Deep, hollow, guttural vocal-tract zombie groan with vocal-fry tremor & wet throat rasp.
   * Distance-attenuated so nearby infected sound menacing and heavy without cluttering the mix.
   */
  public playZombieLowGroan(distanceMeters: number, isBrute = false): void {
    const ctx = this.ensureContext();
    if (!ctx || distanceMeters > 42) return;

    const atten = 1 / (1 + (distanceMeters / 13) * (distanceMeters / 13));
    const vol = Math.min(0.28, (isBrute ? 0.28 : 0.21) * atten);
    if (vol < 0.012) return;

    const now = ctx.currentTime;
    const dur = (isBrute ? 1.15 : 0.85) + Math.random() * 0.45;
    const baseFreq = isBrute ? 38 + Math.random() * 11 : 56 + Math.random() * 20;

    const master = ctx.createGain();
    master.gain.setValueAtTime(0.001, now);
    master.gain.linearRampToValueAtTime(vol, now + 0.14);
    master.gain.setValueAtTime(vol * 0.88, now + dur * 0.55);
    master.gain.exponentialRampToValueAtTime(0.001, now + dur);
    master.connect(ctx.destination);

    // Glottal pulse sawtooth + sub-chest octave + irregular vocal-fry pitch rattle
    const glottal = ctx.createOscillator();
    glottal.type = 'sawtooth';
    glottal.frequency.setValueAtTime(baseFreq * 1.06, now);
    glottal.frequency.linearRampToValueAtTime(baseFreq, now + dur * 0.35);
    glottal.frequency.exponentialRampToValueAtTime(baseFreq * 0.74, now + dur);

    const sub = ctx.createOscillator();
    sub.type = 'triangle';
    sub.frequency.setValueAtTime(baseFreq * 0.5, now);
    sub.frequency.exponentialRampToValueAtTime(baseFreq * 0.38, now + dur);

    const fryLfo = ctx.createOscillator();
    fryLfo.type = 'sine';
    fryLfo.frequency.setValueAtTime(7.5 + Math.random() * 5.5, now);
    const fryGain = ctx.createGain();
    fryGain.gain.setValueAtTime(baseFreq * 0.11, now);
    fryLfo.connect(fryGain);
    fryGain.connect(glottal.frequency);

    const shaper = ctx.createWaveShaper();
    shaper.curve = this.getGritDistortionCurve();

    // Two vocal-tract formant resonators (hollow low "uhh / orrr" throat cavity)
    const f1 = ctx.createBiquadFilter();
    f1.type = 'bandpass';
    f1.frequency.setValueAtTime(isBrute ? 185 : 235, now);
    f1.frequency.exponentialRampToValueAtTime(isBrute ? 125 : 155, now + dur);
    f1.Q.value = 3.4;

    const f2 = ctx.createBiquadFilter();
    f2.type = 'bandpass';
    f2.frequency.setValueAtTime(isBrute ? 490 : 620, now);
    f2.frequency.exponentialRampToValueAtTime(isBrute ? 330 : 410, now + dur);
    f2.Q.value = 4.2;

    const f2Mix = ctx.createGain();
    f2Mix.gain.value = 0.45;

    // Wet raspy breath turbulence modulated with glottal envelope
    const raspLen = Math.floor(ctx.sampleRate * dur);
    const raspBuf = ctx.createBuffer(1, raspLen, ctx.sampleRate);
    const rData = raspBuf.getChannelData(0);
    for (let i = 0; i < raspLen; i++) {
      const pulse = 0.45 + 0.55 * Math.sin((i / ctx.sampleRate) * baseFreq * Math.PI * 2);
      rData[i] = (Math.random() * 2 - 1) * pulse * 0.38;
    }
    const rasp = ctx.createBufferSource();
    rasp.buffer = raspBuf;
    const raspFilter = ctx.createBiquadFilter();
    raspFilter.type = 'bandpass';
    raspFilter.frequency.setValueAtTime(420, now);
    raspFilter.Q.value = 1.6;

    glottal.connect(shaper);
    shaper.connect(f1);
    shaper.connect(f2);
    f1.connect(master);
    f2.connect(f2Mix);
    f2Mix.connect(master);

    const subGain = ctx.createGain();
    subGain.gain.value = 0.65;
    sub.connect(subGain);
    subGain.connect(master);

    rasp.connect(raspFilter);
    raspFilter.connect(master);

    glottal.start(now);
    sub.start(now);
    fryLfo.start(now);
    rasp.start(now);
    glottal.stop(now + dur);
    sub.stop(now + dur);
    fryLfo.stop(now + dur);
  }

  /** Short guttural chest snarl when an infected lunges or winds up to claw. */
  public playZombieAggroSnarl(distanceMeters: number): void {
    const ctx = this.ensureContext();
    if (!ctx || distanceMeters > 28) return;

    const atten = 1 / (1 + (distanceMeters / 10) * (distanceMeters / 10));
    const vol = Math.min(0.24, 0.22 * atten);
    if (vol < 0.015) return;

    const now = ctx.currentTime;
    const dur = 0.38;

    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(92 + Math.random() * 22, now);
    osc.frequency.exponentialRampToValueAtTime(46, now + dur);

    const shaper = ctx.createWaveShaper();
    shaper.curve = this.getGritDistortionCurve();

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(360, now);
    bp.frequency.exponentialRampToValueAtTime(190, now + dur);
    bp.Q.value = 2.6;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.002, now);
    g.gain.linearRampToValueAtTime(vol, now + 0.045);
    g.gain.exponentialRampToValueAtTime(0.002, now + dur);

    osc.connect(shaper);
    shaper.connect(bp);
    bp.connect(g);
    g.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + dur);
  }

  public playZombieDeath(distanceMeters: number, isBrute = false): void {
    const ctx = this.ensureContext();
    if (!ctx || distanceMeters > 55) return;
    const attenuation = 1 / (1 + (distanceMeters / 14) ** 2);
    const now = ctx.currentTime;
    const duration = isBrute ? 0.95 : 0.7;
    const master = ctx.createGain();
    master.gain.setValueAtTime(0.25 * attenuation, now);
    master.gain.exponentialRampToValueAtTime(0.003, now + duration);
    master.connect(ctx.destination);

    const vocal = ctx.createOscillator();
    vocal.type = 'sawtooth';
    const startFrequency = (isBrute ? 74 : 118) + Math.random() * 20;
    vocal.frequency.setValueAtTime(startFrequency, now);
    vocal.frequency.exponentialRampToValueAtTime(34, now + duration);

    const formant = ctx.createBiquadFilter();
    formant.type = 'bandpass';
    formant.frequency.setValueAtTime(isBrute ? 180 : 310, now);
    formant.frequency.exponentialRampToValueAtTime(95, now + duration);
    formant.Q.value = 4.5;
    vocal.connect(formant);
    formant.connect(master);
    vocal.start(now);
    vocal.stop(now + duration);

    const breath = ctx.createBufferSource();
    const length = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      const pulse = 0.4 + Math.max(0, Math.sin((i / ctx.sampleRate) * 23)) * 0.6;
      data[i] = (Math.random() * 2 - 1) * pulse * Math.pow(1 - i / length, 0.7);
    }
    breath.buffer = buffer;
    const breathFilter = ctx.createBiquadFilter();
    breathFilter.type = 'bandpass';
    breathFilter.frequency.value = isBrute ? 430 : 720;
    breathFilter.Q.value = 1.8;
    breath.connect(breathFilter);
    breathFilter.connect(master);
    breath.start(now);
  }

  /** Visceral claw slash + gritty kevlar/titanium armor scrape & dull body thud. */
  public playZombieClawSlash(distanceMeters = 2): void {
    const ctx = this.ensureContext();
    if (!ctx || distanceMeters > 24) return;

    const atten = 1 / (1 + (distanceMeters / 9) * (distanceMeters / 9));
    const vol = Math.min(0.3, 0.28 * atten);
    if (vol < 0.015) return;

    const now = ctx.currentTime;
    const dur = 0.22;

    // 1. Tearing claw-swipe + metallic armor scrape noise
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const t = i / len;
      const env = Math.sin(Math.min(1, t * 3.2) * Math.PI * 0.5) * Math.pow(1 - t, 1.4);
      // Multi-claw rake ridges (3 rapid micro-peaks like 3 fingernails scraping across kevlar!)
      const rake = 0.65 + 0.35 * Math.sin(t * Math.PI * 7.0);
      data[i] = (Math.random() * 2 - 1) * env * rake;
    }

    const src = ctx.createBufferSource();
    src.buffer = buf;

    const scrapeFilter = ctx.createBiquadFilter();
    scrapeFilter.type = 'bandpass';
    scrapeFilter.frequency.setValueAtTime(2200 + Math.random() * 400, now);
    scrapeFilter.frequency.exponentialRampToValueAtTime(520, now + dur);
    scrapeFilter.Q.value = 2.4;

    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.003, now + dur);

    src.connect(scrapeFilter);
    scrapeFilter.connect(g);
    g.connect(ctx.destination);
    src.start(now);

    // 2. Heavy physical claw-impact thud against APEX's chest armor
    const thud = ctx.createOscillator();
    thud.type = 'triangle';
    thud.frequency.setValueAtTime(118, now + 0.02);
    thud.frequency.exponentialRampToValueAtTime(34, now + 0.16);
    const tg = ctx.createGain();
    tg.gain.setValueAtTime(vol * 0.85, now + 0.02);
    tg.gain.exponentialRampToValueAtTime(0.002, now + 0.16);
    thud.connect(tg);
    tg.connect(ctx.destination);
    thud.start(now + 0.02);
    thud.stop(now + 0.16);
  }
}

export const soundFX = new ProceduralSoundEngine();
