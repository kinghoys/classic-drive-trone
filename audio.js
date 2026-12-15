// Procedural Web Audio Synthesizer with Named Mix Buses, Limiter & Pitch Variation (`audio-design`)
export class CyberAudioEngine {
  constructor() {
    this.ctx = null;
    this.masterBus = null;
    this.engineBus = null;
    this.sfxBus = null;
    this.limiter = null;

    this.engOsc1 = null;
    this.engOsc2 = null;
    this.engFilter = null;
    this.engGain = null;

    this.driftGain = null;
    this.driftFilter = null;
    this.windGain = null;
    this.windFilter = null;

    this.muted = false;
    this.volume = 0.72;
    this.vehicleMode = "ferrari";
    this.railCd = 0;
  }

  setVehicleMode(mode) {
    this.vehicleMode = mode === "tron" ? "tron" : "ferrari";
    if (this.engOsc1 && this.engOsc2) {
      this.engOsc1.type = this.vehicleMode === "tron" ? "triangle" : "sawtooth";
      this.engOsc2.type = this.vehicleMode === "tron" ? "sine" : "triangle";
    }
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === "suspended") this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;

    this.ctx = new AC();

    // Master Limiter (-1 dB headroom) + Named Bus Topology: EngineBus / SFXBus -> MasterBus -> Limiter
    this.limiter = this.ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -4;
    this.limiter.knee.value = 6;
    this.limiter.ratio.value = 12;
    this.limiter.attack.value = 0.003;
    this.limiter.release.value = 0.12;
    this.limiter.connect(this.ctx.destination);

    this.masterBus = this.ctx.createGain();
    this.masterBus.gain.value = this.muted ? 0 : this.volume * this.volume;
    this.masterBus.connect(this.limiter);

    this.engineBus = this.ctx.createGain();
    this.engineBus.gain.value = 0.62;
    this.engineBus.connect(this.masterBus);

    this.sfxBus = this.ctx.createGain();
    this.sfxBus.gain.value = 0.85;
    this.sfxBus.connect(this.masterBus);

    // Dual-oscillator 5-Gear Ferrari Flat-Plane V8 Synth
    this.engFilter = this.ctx.createBiquadFilter();
    this.engFilter.type = "lowpass";
    this.engFilter.frequency.value = 260;
    this.engFilter.Q.value = 2.4;

    this.engGain = this.ctx.createGain();
    this.engGain.gain.value = 0.0;

    this.engOsc1 = this.ctx.createOscillator();
    this.engOsc1.type = "sawtooth";
    this.engOsc1.frequency.value = 54;

    this.engOsc2 = this.ctx.createOscillator();
    this.engOsc2.type = "triangle";
    this.engOsc2.frequency.value = 108;

    this.engOsc1.connect(this.engFilter);
    this.engOsc2.connect(this.engFilter);
    this.engFilter.connect(this.engGain);
    this.engGain.connect(this.engineBus);
    this.engOsc1.start();
    this.engOsc2.start();

    // Shared looping noise buffer for Tire Drift Squeal + High-Speed Wind Rush
    const len = this.ctx.sampleRate * 2;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

    const driftSrc = this.ctx.createBufferSource();
    driftSrc.buffer = buf;
    driftSrc.loop = true;
    this.driftFilter = this.ctx.createBiquadFilter();
    this.driftFilter.type = "bandpass";
    this.driftFilter.frequency.value = 1350;
    this.driftFilter.Q.value = 3.2;
    this.driftGain = this.ctx.createGain();
    this.driftGain.gain.value = 0.0;
    driftSrc.connect(this.driftFilter);
    this.driftFilter.connect(this.driftGain);
    this.driftGain.connect(this.sfxBus);
    driftSrc.start();

    const windSrc = this.ctx.createBufferSource();
    windSrc.buffer = buf;
    windSrc.loop = true;
    this.windFilter = this.ctx.createBiquadFilter();
    this.windFilter.type = "lowpass";
    this.windFilter.frequency.value = 420;
    this.windGain = this.ctx.createGain();
    this.windGain.gain.value = 0.0;
    windSrc.connect(this.windFilter);
    this.windFilter.connect(this.windGain);
    this.windGain.connect(this.sfxBus);
    windSrc.start();
  }

  setMuted(mute) {
    this.muted = !!mute;
    if (this.masterBus && this.ctx) {
      const g = this.muted ? 0 : this.volume * this.volume;
      this.masterBus.gain.setTargetAtTime(g, this.ctx.currentTime, 0.03);
    }
    return this.muted;
  }

  update(dt, phys, throttling) {
    if (this.railCd > 0) this.railCd = Math.max(0, this.railCd - dt);
    if (!this.ctx || this.ctx.state !== "running") return;
    const t = this.ctx.currentTime;

    // Smooth 5-gear RPM mapping cleanly across speed bands
    const kmh = Math.abs(phys.speed) * 3.6;
    let gearNorm = 0.08;
    if (phys.speed < -0.3) {
      gearNorm = Math.min(1, kmh / 45);
    } else if (kmh >= 1.5) {
      const band = Math.min(4, Math.floor(kmh / 36));
      const bandBase = band * 36;
      gearNorm = 0.25 + ((kmh - bandBase) / 36) * 0.75;
    }
    const isTron = this.vehicleMode === "tron";
    const baseHz = isTron
      ? 92 + (kmh / 175) * 245 + (throttling ? 18 : 0)
      : 48 + gearNorm * 128 + (throttling ? 12 : 0);
    this.engOsc1.frequency.setTargetAtTime(baseHz, t, 0.045);
    this.engOsc2.frequency.setTargetAtTime(baseHz * (isTron ? 2.5 : 2.01), t, 0.045);
    this.engFilter.frequency.setTargetAtTime((isTron ? 520 : 240) + gearNorm * 1150 + (throttling ? 280 : 0), t, 0.05);
    this.engGain.gain.setTargetAtTime((isTron ? 0.065 : 0.075) + gearNorm * 0.095 + (throttling ? 0.03 : 0), t, 0.05);

    // Tire drift squeal / hiss
    const driftVol = (phys.slipFactor || 0) * Math.min(1, kmh / 55) * 0.16;
    this.driftGain.gain.setTargetAtTime(driftVol, t, 0.04);
    this.driftFilter.frequency.setTargetAtTime(1150 + (phys.slipFactor || 0) * 650, t, 0.05);

    // Speed wind rush above 70 KM/H
    const windAmt = Math.max(0, (kmh - 65) / 115);
    this.windGain.gain.setTargetAtTime(windAmt * 0.085, t, 0.08);
    this.windFilter.frequency.setTargetAtTime(320 + windAmt * 980, t, 0.08);
  }

  playLanding(strength = 0.5) {
    if (!this.ctx || this.ctx.state !== "running" || this.muted) return;
    const t = this.ctx.currentTime;
    const jitter = 0.94 + Math.random() * 0.12;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(115 * jitter, t);
    osc.frequency.exponentialRampToValueAtTime(38, t + 0.16);
    g.gain.setValueAtTime(0.28 * Math.max(0.25, strength), t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    osc.connect(g);
    g.connect(this.sfxBus);
    osc.start(t);
    osc.stop(t + 0.19);
  }

  playRailScrape(strength = 0.4) {
    if (!this.ctx || this.ctx.state !== "running" || this.muted || this.railCd > 0) return;
    this.railCd = 0.14;
    const t = this.ctx.currentTime;
    const jitter = 0.92 + Math.random() * 0.16;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(280 * jitter, t);
    osc.frequency.exponentialRampToValueAtTime(95, t + 0.09);
    g.gain.setValueAtTime(0.14 * Math.max(0.25, strength), t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
    osc.connect(g);
    g.connect(this.sfxBus);
    osc.start(t);
    osc.stop(t + 0.11);
  }

  playMagFlip(deckSide = -1) {
    if (!this.ctx || this.ctx.state !== "running" || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = "triangle";
    osc2.type = "sine";
    const f0 = deckSide < 0 ? 220 : 620;
    const f1 = deckSide < 0 ? 640 : 210;
    osc.frequency.setValueAtTime(f0, t);
    osc.frequency.exponentialRampToValueAtTime(f1, t + 0.24);
    osc2.frequency.setValueAtTime(f0 * 1.5, t);
    osc2.frequency.exponentialRampToValueAtTime(f1 * 1.5, t + 0.24);
    g.gain.setValueAtTime(0.18, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.27);
    osc.connect(g);
    osc2.connect(g);
    g.connect(this.sfxBus);
    osc.start(t);
    osc2.start(t);
    osc.stop(t + 0.28);
    osc2.stop(t + 0.28);
  }

  playTakedown(isPlayerCrash = false) {
    if (!this.ctx || this.ctx.state !== "running" || this.muted) return;
    const t = this.ctx.currentTime;
    // Sub-bass explosion impact
    const sub = this.ctx.createOscillator();
    const subG = this.ctx.createGain();
    sub.type = "sawtooth";
    sub.frequency.setValueAtTime(isPlayerCrash ? 140 : 190, t);
    sub.frequency.exponentialRampToValueAtTime(32, t + 0.34);
    subG.gain.setValueAtTime(0.32, t);
    subG.gain.exponentialRampToValueAtTime(0.001, t + 0.36);
    sub.connect(subG);
    subG.connect(this.sfxBus);
    sub.start(t);
    sub.stop(t + 0.38);

    // Digital crystalline shatter chimes
    const freqs = isPlayerCrash ? [440, 310, 210] : [680, 960, 1280];
    freqs.forEach((f, idx) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(f, t + idx * 0.035);
      osc.frequency.exponentialRampToValueAtTime(f * 0.45, t + idx * 0.035 + 0.16);
      g.gain.setValueAtTime(0.14, t + idx * 0.035);
      g.gain.exponentialRampToValueAtTime(0.001, t + idx * 0.035 + 0.18);
      osc.connect(g);
      g.connect(this.sfxBus);
      osc.start(t + idx * 0.035);
      osc.stop(t + idx * 0.035 + 0.2);
    });
  }

  playGridTurn() {
    if (!this.ctx || this.ctx.state !== "running" || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(520, t);
    osc.frequency.exponentialRampToValueAtTime(840, t + 0.055);
    g.gain.setValueAtTime(0.10, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.065);
    osc.connect(g);
    g.connect(this.sfxBus);
    osc.start(t);
    osc.stop(t + 0.07);
  }

  playHop() {
    if (!this.ctx || this.ctx.state !== "running" || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(240, t);
    osc.frequency.exponentialRampToValueAtTime(760, t + 0.18);
    g.gain.setValueAtTime(0.15, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
    osc.connect(g);
    g.connect(this.sfxBus);
    osc.start(t);
    osc.stop(t + 0.21);
  }
}
