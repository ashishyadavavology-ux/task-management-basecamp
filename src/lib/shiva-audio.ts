import type { EnvironmentPreset } from "@/components/shiva/types";

class ShivaSoundscapeEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private windGain: GainNode | null = null;
  private riverGain: GainNode | null = null;
  private droneGain: GainNode | null = null;
  private birdTimer: number | null = null;
  private isPlaying = false;
  private currentEnv: EnvironmentPreset = "morning";
  private volume = 0.65;

  private createNoiseBuffer(ctx: AudioContext, seconds = 3): AudioBuffer {
    const sampleRate = ctx.sampleRate;
    const length = sampleRate * seconds;
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);

    // Pink-ish noise for natural water & wind
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.05;
      b6 = white * 0.115926;
    }
    return buffer;
  }

  public start(env: EnvironmentPreset, volume = 0.65) {
    if (this.isPlaying) return;
    this.currentEnv = env;
    this.volume = volume;

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    this.ctx = ctx;

    const master = ctx.createGain();
    master.gain.setValueAtTime(0.0001, ctx.currentTime);
    master.gain.exponentialRampToValueAtTime(Math.max(0.01, volume), ctx.currentTime + 1.5);
    master.connect(ctx.destination);
    this.masterGain = master;

    const noiseBuffer = this.createNoiseBuffer(ctx, 4);

    // 1. Flowing River + Waterfall
    const riverSrc = ctx.createBufferSource();
    riverSrc.buffer = noiseBuffer;
    riverSrc.loop = true;
    const riverFilter = ctx.createBiquadFilter();
    riverFilter.type = "lowpass";
    riverFilter.frequency.value = 680;
    const riverGain = ctx.createGain();
    riverGain.gain.value = 0.38;
    riverSrc.connect(riverFilter).connect(riverGain).connect(master);
    riverSrc.start();
    this.riverGain = riverGain;

    // 2. Gentle Mountain Wind
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = noiseBuffer;
    windSrc.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = "bandpass";
    windFilter.frequency.value = 340;
    windFilter.Q.value = 1.6;
    const windGain = ctx.createGain();
    windGain.gain.value = 0.16;
    windSrc.connect(windFilter).connect(windGain).connect(master);
    windSrc.start();
    this.windGain = windGain;

    // 3. Rain layer (modulated by preset)
    const rainSrc = ctx.createBufferSource();
    rainSrc.buffer = noiseBuffer;
    rainSrc.loop = true;
    const rainFilter = ctx.createBiquadFilter();
    rainFilter.type = "highpass";
    rainFilter.frequency.value = 1400;
    const rainGain = ctx.createGain();
    rainGain.gain.value = env === "rain" ? 0.28 : 0.0001;
    rainSrc.connect(rainFilter).connect(rainGain).connect(master);
    rainSrc.start();
    this.rainGain = rainGain;

    // 4. Soft Devotional Ambient Drone (136.1 Hz Om + Fifth + Octave)
    const droneGain = ctx.createGain();
    droneGain.gain.value = 0.12;
    droneGain.connect(master);
    this.droneGain = droneGain;

    const freqs = [136.1, 204.15, 272.2];
    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      osc.type = idx === 0 ? "sine" : "triangle";
      osc.frequency.value = f;

      const oscGain = ctx.createGain();
      oscGain.gain.value = idx === 0 ? 0.55 : idx === 1 ? 0.25 : 0.18;

      const lowpass = ctx.createBiquadFilter();
      lowpass.type = "lowpass";
      lowpass.frequency.value = 420;

      osc.connect(lowpass).connect(oscGain).connect(droneGain);
      osc.start();
    });

    this.isPlaying = true;
    this.scheduleBirdChirp();
  }

  private scheduleBirdChirp() {
    if (!this.isPlaying) return;
    const delay = 3500 + Math.random() * 5500;
    this.birdTimer = window.setTimeout(() => {
      if (this.isPlaying && (this.currentEnv === "morning" || this.currentEnv === "afternoon")) {
        this.playSingleChirp();
      }
      this.scheduleBirdChirp();
    }, delay);
  }

  private playSingleChirp() {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    const baseFreq = 2200 + Math.random() * 1100;
    osc.type = "sine";
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.35, now + 0.07);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.9, now + 0.16);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.032, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);

    osc.connect(gain).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  public setEnvironment(env: EnvironmentPreset) {
    this.currentEnv = env;
    if (!this.ctx || !this.isPlaying) return;
    const now = this.ctx.currentTime;

    if (this.rainGain) {
      this.rainGain.gain.setTargetAtTime(env === "rain" ? 0.28 : 0.0001, now, 0.8);
    }
    if (this.windGain) {
      this.windGain.gain.setTargetAtTime(env === "rain" ? 0.24 : env === "night" ? 0.11 : 0.16, now, 0.8);
    }
    if (this.riverGain) {
      this.riverGain.gain.setTargetAtTime(env === "rain" ? 0.44 : 0.36, now, 0.8);
    }
    if (this.droneGain) {
      this.droneGain.gain.setTargetAtTime(env === "night" ? 0.16 : 0.12, now, 0.8);
    }
  }

  public setVolume(vol: number) {
    this.volume = vol;
    if (this.ctx && this.masterGain && this.isPlaying) {
      this.masterGain.gain.setTargetAtTime(Math.max(0.001, vol), this.ctx.currentTime, 0.15);
    }
  }

  public stop() {
    if (!this.isPlaying) return;
    this.isPlaying = false;
    if (this.birdTimer !== null) {
      clearTimeout(this.birdTimer);
      this.birdTimer = null;
    }
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.masterGain = null;
    this.rainGain = null;
    this.windGain = null;
    this.riverGain = null;
    this.droneGain = null;
  }
}

export const shivaAudio = new ShivaSoundscapeEngine();
