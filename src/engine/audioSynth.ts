/**
 * Self-contained Web Audio API procedural sound synthesizer for:
 * - Gritty, menacing high-voltage lightning arcs, transformer hum & jagged crackles
 * - One-handed car chassis strain & concussive hurl booms
 * - Thunderclap sonic shockwaves & orbital storm sky-bolts
 */

import type { Technique } from './groundPowers';

const POLICE_SHOT_VOLUME = 0.17;

export type FootstepSurface = 'asphalt' | 'marble' | 'wood' | 'sand' | 'puddle';

export interface AcousticEnvironmentState {
  isIndoors: boolean;
  interiorTheme?: string | null;
  isRaining: boolean;
  isFlying: boolean;
  altitude: number;
  oceanProximity: number;
  speed: number;
}

function clampSample(v: number): number {
  return Math.max(-1, Math.min(1, v));
}

class ProceduralSoundEngine {
  private ctx: AudioContext | null = null;
  private gritCurve: Float32Array<ArrayBuffer> | null = null;
  private masterOut: AudioNode | null = null;
  private worldExternalBus: BiquadFilterNode | null = null;
  private roomReverbSend: GainNode | null = null;
  private ambientBedReady = false;
  private oceanGain: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private windGain: GainNode | null = null;
  private cityGain: GainNode | null = null;
  private vehicleEngineOsc: OscillatorNode | null = null;
  private vehicleEngineGain: GainNode | null = null;
  private vehicleEngineFilter: BiquadFilterNode | null = null;
  private lastZapTime = -10;
  private lastCarPassAt = -10;
  private lastGunshotAt = -10;
  private lastGroanAt = -10;
  private lastSnarlAt = -10;
  private lastDeathAt = -10;
  private lastClawAt = -10;
  private lastFootstepAt = -10;
  private sharedWhiteNoiseBuf: AudioBuffer | null = null;
  public muted = false;

  private isSuspendedOrInterrupted(ctx: AudioContext): boolean {
    const st = ctx.state as string;
    return st === 'suspended' || st === 'interrupted';
  }

  /** Cached 1.6s white-noise AudioBuffer so rapid combat SFX never run 60k-sample JS loops on the main render thread. */
  private getSharedWhiteNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.sharedWhiteNoiseBuf && this.sharedWhiteNoiseBuf.sampleRate === ctx.sampleRate) {
      return this.sharedWhiteNoiseBuf;
    }
    const len = Math.floor(ctx.sampleRate * 1.6);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.sharedWhiteNoiseBuf = buf;
    return buf;
  }

  private ensureContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.masterOut = null;
      this.worldExternalBus = null;
      this.roomReverbSend = null;
      this.ambientBedReady = false;
      this.oceanGain = null;
      this.rainGain = null;
      this.windGain = null;
      this.cityGain = null;
      this.vehicleEngineOsc = null;
      this.vehicleEngineGain = null;
      this.vehicleEngineFilter = null;
      this.sharedWhiteNoiseBuf = null;
      this.lastZapTime = -10;
      this.lastCarPassAt = -10;
      this.lastGunshotAt = -10;
      this.lastGroanAt = -10;
      this.lastSnarlAt = -10;
      this.lastDeathAt = -10;
      this.lastClawAt = -10;
      this.lastFootstepAt = -10;
    }
    if (this.isSuspendedOrInterrupted(this.ctx)) {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  /** Synchronously unlocks WebAudio inside direct touch/pointer handlers (required by iOS WKWebView & Safari). */
  public unlock(): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (ctx && this.isSuspendedOrInterrupted(ctx)) {
      ctx.resume().catch(() => {});
    }
  }

  /** Suspends WebAudio cleanly when app moves to background so ambient loops do not drain battery. */
  public suspend(): void {
    if (this.ctx && this.ctx.state === 'running') {
      this.ctx.suspend().catch(() => {});
    }
  }

  public resumeIfUnmuted(): void {
    if (!this.muted && this.ctx && this.isSuspendedOrInterrupted(this.ctx)) {
      this.ctx.resume().catch(() => {});
    }
  }

  public setMuted(muted: boolean): boolean {
    this.muted = muted;
    if (muted) {
      this.suspend();
    } else {
      this.unlock();
    }
    return this.muted;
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

  /** Outdoor soundscape bus muffled smoothly behind glass/concrete walls when inside interiors. */
  private getWorldExternalBus(ctx: AudioContext): AudioNode {
    if (this.worldExternalBus) return this.worldExternalBus;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 18000;
    filter.Q.value = 0.65;
    filter.connect(this.getOutputNode(ctx));
    this.worldExternalBus = filter;
    return filter;
  }

  /** Procedural room-reflection convolver bus ramped up inside banks, clubs, and lobbies. */
  private getRoomReverbSend(ctx: AudioContext): GainNode | null {
    if (this.roomReverbSend) return this.roomReverbSend;
    if (typeof ctx.createConvolver !== 'function') return null;

    const irDur = 0.72;
    const irLen = Math.max(128, Math.floor(ctx.sampleRate * irDur));
    const irBuf = ctx.createBuffer(2, irLen, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = irBuf.getChannelData(ch);
      for (let i = 0; i < irLen; i++) {
        const env = Math.pow(1 - i / irLen, 2.6);
        data[i] = (Math.random() * 2 - 1) * env * 0.48;
      }
    }
    const convolver = ctx.createConvolver();
    convolver.buffer = irBuf;

    const wetGain = ctx.createGain();
    wetGain.gain.value = 0.0;
    wetGain.connect(convolver);
    convolver.connect(this.getOutputNode(ctx));
    this.roomReverbSend = wetGain;
    return wetGain;
  }

  private ensureAmbientBeds(ctx: AudioContext): void {
    if (this.ambientBedReady || ctx.state === 'suspended') return;
    this.ambientBedReady = true;

    // Only synthesize a gentle rain bed (kept at 0.0 gain unless the player explicitly toggles RAIN on);
    // no continuous ocean/wind/city static noise loops play over the game!
    const dur = 2.4;
    const len = Math.floor(ctx.sampleRate * dur);
    const bedBuf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const out = bedBuf.getChannelData(ch);
      let b0 = 0;
      let b1 = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.98 * b0 + w * 0.12;
        b1 = 0.72 * b1 + w * 0.28;
        out[i] = clampSample((b0 + b1) * 0.12);
      }
    }

    const extBus = this.getWorldExternalBus(ctx);
    const src = ctx.createBufferSource();
    src.buffer = bedBuf;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 2200;
    filter.Q.value = 0.6;
    const gain = ctx.createGain();
    gain.gain.value = 0.0;
    src.connect(filter);
    filter.connect(gain);
    gain.connect(extBus);
    src.start();
    this.rainGain = gain;
    this.oceanGain = null;
    this.cityGain = null;
    this.windGain = null;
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

  /** A rising intake of air, steel edge, electric sweep or growl at contact. */
  public playTechnique(move: Technique, windup: boolean, cut = 0): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const dark = move === 'Frenzy' || move === 'Claws';
    const saber = move === 'Saber' || move === 'Blitz';
    const quick = move === 'Katana' || move === 'Flurry' || move === 'Saber' || (move === 'Breath' && cut<5);
    const duration = windup ? .37 : quick ? .17 :
      move === 'Frenzy' && cut < 6 ? .15 : .46;
    const end = now + duration;
    const envelope = ctx.createGain();
    envelope.gain.setValueAtTime(.001, now);
    envelope.gain.linearRampToValueAtTime(dark || saber ? .19 : .38, now + (windup ? .29 : .023));
    envelope.gain.exponentialRampToValueAtTime(.001, end);
    envelope.connect(this.getOutputNode(ctx));
    const air = ctx.createBufferSource();
    air.buffer = this.getSharedWhiteNoiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = dark ? 2 : 1.1;
    filter.frequency.setValueAtTime(windup ? 280 : saber ? 1250 : dark ? 2100 : 5100 - cut*580, now);
    filter.frequency.exponentialRampToValueAtTime(windup ? 2300 : dark ? 130 : 380, end);
    air.connect(filter).connect(envelope);
    air.start(now);
    air.stop(end);
    if (dark || saber) {
      for (const start of saber ? [143+cut*21, 146+cut*21] : [93, 108, 192]) {
        const voice = ctx.createOscillator();
        voice.type = 'sawtooth';
        voice.frequency.setValueAtTime(start * (windup ? .49 : 1.7), now);
        voice.frequency.exponentialRampToValueAtTime(start * (windup ? 1.4 : .46), end);
        voice.connect(filter);
        voice.start(now);
        voice.stop(end);
      }
    }
  }

  public playSuperPunch(hit: boolean): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const out = this.getOutputNode(ctx);

    const whooshDur = hit ? 0.16 : 0.21;
    const wLen = Math.floor(ctx.sampleRate * whooshDur);
    const wBuf = ctx.createBuffer(1, wLen, ctx.sampleRate);
    const wData = wBuf.getChannelData(0);
    for (let i = 0; i < wLen; i++) {
      const t = i / wLen;
      wData[i] = (Math.random() * 2 - 1) * Math.sin(t * Math.PI) * (1 - t * 0.45);
    }
    const wSrc = ctx.createBufferSource();
    wSrc.buffer = wBuf;
    const wBp = ctx.createBiquadFilter();
    wBp.type = 'bandpass';
    wBp.frequency.setValueAtTime(hit ? 1750 : 720, now);
    wBp.frequency.exponentialRampToValueAtTime(240, now + whooshDur);
    wBp.Q.value = hit ? 0.85 : 1.15;
    const wGain = ctx.createGain();
    wGain.gain.setValueAtTime(hit ? 0.64 : 0.24, now);
    wGain.gain.exponentialRampToValueAtTime(0.003, now + whooshDur);
    wSrc.connect(wBp);
    wBp.connect(wGain);
    wGain.connect(out);
    wSrc.start(now);

    if (!hit) return;

    // 2. Heavy chest-cavitation supersonic thump
    const thud = ctx.createOscillator();
    thud.type = 'triangle';
    thud.frequency.setValueAtTime(168, now);
    thud.frequency.exponentialRampToValueAtTime(22, now + 0.4);
    const thudGain = ctx.createGain();
    thudGain.gain.setValueAtTime(0.78, now);
    thudGain.gain.exponentialRampToValueAtTime(0.004, now + 0.42);
    thud.connect(thudGain);
    thudGain.connect(out);
    thud.start(now);
    thud.stop(now + 0.42);

    // 3. Trailing pressure-wave boom
    const boomDur = 0.48;
    const bLen = Math.floor(ctx.sampleRate * boomDur);
    const bBuf = ctx.createBuffer(1, bLen, ctx.sampleRate);
    const bData = bBuf.getChannelData(0);
    for (let i = 0; i < bLen; i++) {
      const t = i / bLen;
      bData[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, 1.35);
    }
    const bSrc = ctx.createBufferSource();
    bSrc.buffer = bBuf;
    const bLp = ctx.createBiquadFilter();
    bLp.type = 'lowpass';
    bLp.frequency.setValueAtTime(360, now);
    bLp.frequency.exponentialRampToValueAtTime(55, now + boomDur);
    const bGain = ctx.createGain();
    bGain.gain.setValueAtTime(0.52, now);
    bGain.gain.exponentialRampToValueAtTime(0.003, now + boomDur);
    bSrc.connect(bLp);
    bLp.connect(bGain);
    bGain.connect(out);
    bSrc.start(now);
  }

  public playPoliceGunshot(distanceMeters: number, automatic = false): void {
    const ctx = this.ensureContext();
    if (!ctx || distanceMeters > 120) return;
    const now = ctx.currentTime;
    if (!automatic && now - this.lastGunshotAt < 0.065) return;
    this.lastGunshotAt = now;
    const volume = POLICE_SHOT_VOLUME * (automatic ? .68 : 1) / (1 + distanceMeters / 18);
    const duration = automatic ? .067 : .16;
    const source = ctx.createBufferSource();
    source.buffer = this.getSharedWhiteNoiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 320;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.002, now + duration);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.getOutputNode(ctx));
    source.start(now, Math.random() * 0.8, duration);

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
    if (now - this.lastGroanAt < 0.28) return;
    this.lastGroanAt = now;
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

    // Wet raspy breath turbulence sourced from shared white-noise buffer (zero main-thread Float32Array allocation!)
    const rasp = ctx.createBufferSource();
    rasp.buffer = this.getSharedWhiteNoiseBuffer(ctx);
    rasp.loop = true;
    const raspFilter = ctx.createBiquadFilter();
    raspFilter.type = 'bandpass';
    raspFilter.frequency.setValueAtTime(420, now);
    raspFilter.Q.value = 1.6;
    const raspGain = ctx.createGain();
    raspGain.gain.value = 0.26;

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
    raspFilter.connect(raspGain);
    raspGain.connect(master);

    glottal.start(now);
    sub.start(now);
    fryLfo.start(now);
    rasp.start(now, Math.random() * 0.5);
    glottal.stop(now + dur);
    sub.stop(now + dur);
    fryLfo.stop(now + dur);
    rasp.stop(now + dur);
  }

  /** Short guttural chest snarl when an infected lunges or winds up to claw. */
  public playZombieAggroSnarl(distanceMeters: number): void {
    const ctx = this.ensureContext();
    if (!ctx || distanceMeters > 28) return;

    const atten = 1 / (1 + (distanceMeters / 10) * (distanceMeters / 10));
    const vol = Math.min(0.24, 0.22 * atten);
    if (vol < 0.015) return;

    const now = ctx.currentTime;
    if (now - this.lastSnarlAt < 0.14) return;
    this.lastSnarlAt = now;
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
    if (now - this.lastDeathAt < 0.08) return;
    this.lastDeathAt = now;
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
    breath.buffer = this.getSharedWhiteNoiseBuffer(ctx);
    const breathFilter = ctx.createBiquadFilter();
    breathFilter.type = 'bandpass';
    breathFilter.frequency.value = isBrute ? 430 : 720;
    breathFilter.Q.value = 1.8;
    breath.connect(breathFilter);
    breathFilter.connect(master);
    breath.start(now, Math.random() * 0.4, duration);
  }

  /** Visceral claw slash + gritty kevlar/titanium armor scrape & dull body thud. */
  public playZombieClawSlash(distanceMeters = 2): void {
    const ctx = this.ensureContext();
    if (!ctx || distanceMeters > 24) return;

    const atten = 1 / (1 + (distanceMeters / 9) * (distanceMeters / 9));
    const vol = Math.min(0.3, 0.28 * atten);
    if (vol < 0.015) return;

    const now = ctx.currentTime;
    if (now - this.lastClawAt < 0.09) return;
    this.lastClawAt = now;
    const dur = 0.22;

    // 1. Tearing claw-swipe + metallic armor scrape noise (shared buffer, zero main-thread buffer allocation)
    const src = ctx.createBufferSource();
    src.buffer = this.getSharedWhiteNoiseBuffer(ctx);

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
    g.connect(this.getOutputNode(ctx));
    src.start(now, Math.random() * 0.8, dur);

    // 2. Heavy physical claw-impact thud against APEX's chest armor
    const thud = ctx.createOscillator();
    thud.type = 'triangle';
    thud.frequency.setValueAtTime(118, now + 0.02);
    thud.frequency.exponentialRampToValueAtTime(34, now + 0.16);
    const tg = ctx.createGain();
    tg.gain.setValueAtTime(vol * 0.85, now + 0.02);
    tg.gain.exponentialRampToValueAtTime(0.002, now + 0.16);
    thud.connect(tg);
    tg.connect(this.getOutputNode(ctx));
    thud.start(now + 0.02);
    thud.stop(now + 0.16);
  }

  /**
   * Updates continuous world soundscape beds (ocean surf, rain hiss, skyline wind, city hum),
   * indoor wall low-pass muffling, and room reverb reflection send.
   */
  public updateAmbientEnvironment(state: AcousticEnvironmentState): void {
    const ctx = this.ctx;
    if (!ctx) return;

    const now = ctx.currentTime;
    const smoothRamp = (param: AudioParam | undefined, target: number, tc = 0.18) => {
      if (!param) return;
      if (typeof param.setTargetAtTime === 'function') {
        param.setTargetAtTime(target, now, tc);
      } else {
        param.value = target;
      }
    };

    if (this.muted) {
      smoothRamp(this.rainGain?.gain, 0, 0.05);
      return;
    }

    const ext = this.getWorldExternalBus(ctx) as BiquadFilterNode;
    const reverb = this.getRoomReverbSend(ctx);

    // Stepping into a building gently muffles outside sounds and adds subtle room tail.
    const cutoffTarget = state.isIndoors ? 640 : 18500;
    smoothRamp(ext.frequency, cutoffTarget, 0.16);

    const reverbTarget = state.isIndoors
      ? state.interiorTheme === 'club' || state.interiorTheme === 'bank'
        ? 0.36
        : 0.22
      : 0.0;
    smoothRamp(reverb?.gain, reverbTarget, 0.14);

    if (state.isRaining) {
      this.ensureAmbientBeds(ctx);
    }
    if (!this.ambientBedReady) return;

    const rainTarget = (state.isRaining ? 0.036 : 0.0) * (state.isIndoors ? 0.25 : 1.0);
    smoothRamp(this.rainGain?.gain, rainTarget, 0.25);
  }

  /**
   * Surface-aware procedural footsteps & landings across asphalt, marble interiors, boardwalks, sand & puddles.
   */
  public playFootstep(
    surface: FootstepSurface,
    sprinting = false,
    isLanding = false,
  ): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    if (!isLanding && now - this.lastFootstepAt < 0.065) return;
    this.lastFootstepAt = now;
    const out = this.getOutputNode(ctx);
    const reverb = this.getRoomReverbSend(ctx);
    const intensity = (sprinting ? 1.15 : 0.78) * (isLanding ? 1.45 : 1.0);

    // 1. Sole/grit contact noise burst shaped per ground surface (shared buffer, zero per-step allocation)
    const dur = surface === 'sand' ? 0.095 : surface === 'puddle' ? 0.12 : 0.055;
    const src = ctx.createBufferSource();
    src.buffer = this.getSharedWhiteNoiseBuffer(ctx);

    const filter = ctx.createBiquadFilter();
    filter.type = surface === 'puddle' ? 'highpass' : 'bandpass';
    filter.frequency.value =
      surface === 'marble'
        ? 2500 + Math.random() * 400
        : surface === 'wood'
          ? 760 + Math.random() * 140
          : surface === 'sand'
            ? 1450 + Math.random() * 320
            : surface === 'puddle'
              ? 1850
              : 1200 + Math.random() * 280;
    filter.Q.value = surface === 'marble' ? 1.8 : 1.1;

    const gain = ctx.createGain();
    const vol = (surface === 'marble' ? 0.11 : surface === 'puddle' ? 0.13 : 0.09) * intensity;
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.002, now + dur);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(out);
    if (reverb) gain.connect(reverb);
    src.start(now, Math.random() * 0.8, dur);

    // 2. Heel weight body thud (deeper on hollow wood boardwalks & heavy landings)
    if (surface !== 'sand') {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      const fStart = surface === 'wood' ? 142 : surface === 'marble' ? 168 : 108;
      osc.frequency.setValueAtTime(fStart * (0.95 + Math.random() * 0.1), now);
      osc.frequency.exponentialRampToValueAtTime(surface === 'wood' ? 68 : 42, now + 0.065);
      const tg = ctx.createGain();
      tg.gain.setValueAtTime(0.08 * intensity, now);
      tg.gain.exponentialRampToValueAtTime(0.002, now + 0.07);
      osc.connect(tg);
      tg.connect(out);
      if (reverb && surface === 'marble') tg.connect(reverb);
      osc.start(now);
      osc.stop(now + 0.07);
    }
  }

  /** Stereo passing-car tire whoosh with subtle Doppler downward sweep (only high-speed very close passes). */
  public playCarPassWhoosh(pan: number, speed: number, distanceMeters: number): void {
    if (distanceMeters > 8 || speed < 19) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (now - this.lastCarPassAt < 3.5) return;
    this.lastCarPassAt = now;

    const dur = 0.42;
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const u = i / len;
      data[i] = (Math.random() * 2 - 1) * Math.sin(u * Math.PI);
    }

    const src = ctx.createBufferSource();
    src.buffer = buf;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    const startHz = 520 + Math.min(480, speed * 14);
    filter.frequency.setValueAtTime(startHz, now);
    filter.frequency.exponentialRampToValueAtTime(startHz * 0.42, now + dur);
    filter.Q.value = 1.2;

    const g = ctx.createGain();
    const vol = Math.min(0.16, (0.14 * Math.min(1.3, speed / 22)) / (1 + distanceMeters / 8));
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.002, now + dur);

    src.connect(filter);
    filter.connect(g);
    const ext = this.getWorldExternalBus(ctx);
    if (typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      panner.pan.setValueAtTime(clampSample(pan), now);
      g.connect(panner);
      panner.connect(ext);
    } else {
      g.connect(ext);
    }
    src.start(now);
  }

  /** Shattering tempered glass burst for storefront doors and windows. */
  public playGlassShatter(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const out = this.getOutputNode(ctx);

    for (let shard = 0; shard < 4; shard++) {
      const delay = shard * 0.042 + Math.random() * 0.025;
      const dur = 0.14;
      const len = Math.floor(ctx.sampleRate * dur);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp((-i / len) * 6.5);
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(2600 + shard * 950 + Math.random() * 650, now + delay);
      bp.Q.value = 3.2;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.18 - shard * 0.03, now + delay);
      g.gain.exponentialRampToValueAtTime(0.002, now + delay + dur);
      src.connect(bp);
      bp.connect(g);
      g.connect(out);
      src.start(now + delay);
    }
  }

  /** Dual-tone Leonida street horn for drivable vehicles (`[H]`). */
  public playCarHorn(shortTap = false): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const dur = shortTap ? 0.16 : 0.38;
    const out = this.getOutputNode(ctx);

    for (const freq of [392, 493.88]) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, now);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1450;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.09, now);
      g.gain.setValueAtTime(0.09, now + dur * 0.8);
      g.gain.exponentialRampToValueAtTime(0.002, now + dur);
      osc.connect(lp);
      lp.connect(g);
      g.connect(out);
      osc.start(now);
      osc.stop(now + dur);
    }
  }

  /** Continuous subtle vehicle engine hum while driving (`speedRatio` in [0, 1]). */
  public updateVehicleEngine(isDriving: boolean, speedRatio: number): void {
    const ctx = this.ctx;
    if (!ctx || this.muted || !isDriving) {
      if (this.vehicleEngineGain && ctx) {
        if (typeof this.vehicleEngineGain.gain.setTargetAtTime === 'function') {
          this.vehicleEngineGain.gain.setTargetAtTime(0, ctx.currentTime, 0.08);
        } else {
          this.vehicleEngineGain.gain.value = 0;
        }
      }
      return;
    }

    if (!this.vehicleEngineOsc) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = 54;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 240;
      const g = ctx.createGain();
      g.gain.value = 0;
      osc.connect(lp);
      lp.connect(g);
      g.connect(this.getOutputNode(ctx));
      osc.start();
      this.vehicleEngineOsc = osc;
      this.vehicleEngineFilter = lp;
      this.vehicleEngineGain = g;
    }

    const now = ctx.currentTime;
    const clamped = Math.max(0, Math.min(1, speedRatio));
    const targetHz = 52 + clamped * 92;
    const filterHz = 210 + clamped * 520;
    const targetVol = 0.055 + clamped * 0.065;
    if (typeof this.vehicleEngineOsc.frequency.setTargetAtTime === 'function') {
      this.vehicleEngineOsc.frequency.setTargetAtTime(targetHz, now, 0.08);
      this.vehicleEngineFilter?.frequency.setTargetAtTime(filterHz, now, 0.08);
      this.vehicleEngineGain?.gain.setTargetAtTime(targetVol, now, 0.08);
    } else {
      this.vehicleEngineOsc.frequency.value = targetHz;
      if (this.vehicleEngineFilter) this.vehicleEngineFilter.frequency.value = filterHz;
      if (this.vehicleEngineGain) this.vehicleEngineGain.gain.value = targetVol;
    }
  }

  /** Warm dual-tone lobby elevator arrival bell (`[Q]`). */
  public playElevatorDing(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const out = this.getOutputNode(ctx);
    const reverb = this.getRoomReverbSend(ctx);
    for (const [idx, freq] of [784, 1046.5].entries()) {
      const t = now + idx * 0.14;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.11, t);
      g.gain.exponentialRampToValueAtTime(0.002, t + 0.55);
      osc.connect(g);
      g.connect(out);
      if (reverb) g.connect(reverb);
      osc.start(t);
      osc.stop(t + 0.56);
    }
  }

  /** Crisp interactive counter purchase / heal chime inside bodegas, bars & hospitals (`[Q]`). */
  public playCounterPurchase(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const out = this.getOutputNode(ctx);
    for (const [idx, freq] of [587.33, 880, 1174.66].entries()) {
      const t = now + idx * 0.065;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.09, t);
      g.gain.exponentialRampToValueAtTime(0.002, t + 0.24);
      osc.connect(g);
      g.connect(out);
      osc.start(t);
      osc.stop(t + 0.25);
    }
  }

  /** Distant atmospheric VCPD canyon siren wail routed through outside muffled bus & reverb. */
  public playDistantSirenEcho(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const ext = this.getWorldExternalBus(ctx);
    const rev = this.getRoomReverbSend(ctx);
    const dur = 2.6;

    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(560, now);
    osc.frequency.linearRampToValueAtTime(920, now + 0.65);
    osc.frequency.linearRampToValueAtTime(540, now + 1.35);
    osc.frequency.linearRampToValueAtTime(900, now + 2.0);
    osc.frequency.linearRampToValueAtTime(510, now + dur);

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 780;
    bp.Q.value = 1.4;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.038, now + 0.35);
    g.gain.setValueAtTime(0.032, now + 1.9);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);

    osc.connect(bp);
    bp.connect(g);
    g.connect(ext);
    if (rev) g.connect(rev);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }
}

export const soundFX = new ProceduralSoundEngine();
