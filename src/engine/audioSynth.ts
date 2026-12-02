/**
 * Self-contained Web Audio API procedural sound synthesizer for:
 * - Gritty, menacing high-voltage lightning arcs, transformer hum & jagged crackles
 * - One-handed car chassis strain & concussive hurl booms
 * - Thunderclap sonic shockwaves & orbital storm sky-bolts
 */

const POLICE_SHOT_VOLUME = 0.17;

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

    // A delayed, broad-band rolling tail makes the crack feel like it traveled through the skyline.
    const rollLen = Math.floor(ctx.sampleRate * 1.25);
    const rollBuffer = ctx.createBuffer(1, rollLen, ctx.sampleRate);
    const rollData = rollBuffer.getChannelData(0);
    let rumble = 0;
    for (let i = 0; i < rollLen; i++) {
      rumble = rumble * 0.985 + (Math.random() * 2 - 1) * 0.12;
      rollData[i] = rumble * Math.pow(1 - i / rollLen, 1.1);
    }
    const rollSource = ctx.createBufferSource();
    rollSource.buffer = rollBuffer;
    const rollFilter = ctx.createBiquadFilter();
    rollFilter.type = 'lowpass';
    rollFilter.frequency.setValueAtTime(180, now);
    rollFilter.frequency.exponentialRampToValueAtTime(38, now + 1.2);
    const rollGain = ctx.createGain();
    rollGain.gain.setValueAtTime(0.12, now + 0.18);
    rollGain.gain.exponentialRampToValueAtTime(0.002, now + 1.25);
    rollSource.connect(rollFilter);
    rollFilter.connect(rollGain);
    rollGain.connect(ctx.destination);
    rollSource.start(now + 0.18);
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
