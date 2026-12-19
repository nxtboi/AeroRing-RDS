/**
 * Zero-dependency Web Audio synthesizer for realistic drone propeller harmonics,
 * wind rush, metallic cage collisions, ball strikes, boost whoosh, and goal airhorn.
 */
export class DroneAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private motorOscA: OscillatorNode | null = null;
  private motorOscB: OscillatorNode | null = null;
  private motorGain: GainNode | null = null;
  private windNoiseFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private muted = false;
  private unlocked = false;

  public unlock(): void {
    if (this.unlocked) {
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      this.ctx = ctx;

      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 0.4;
      master.connect(ctx.destination);
      this.masterGain = master;

      // Dual harmonic rotor synth (sounds like a real high-RPM 5" quadcopter buzz)
      const motorGain = ctx.createGain();
      motorGain.gain.value = 0;
      const motorFilter = ctx.createBiquadFilter();
      motorFilter.type = 'bandpass';
      motorFilter.frequency.value = 420;
      motorFilter.Q.value = 1.6;
      motorFilter.connect(motorGain);
      motorGain.connect(master);

      const oscA = ctx.createOscillator();
      oscA.type = 'sawtooth';
      oscA.frequency.value = 165;
      oscA.connect(motorFilter);
      oscA.start();

      const oscB = ctx.createOscillator();
      oscB.type = 'triangle';
      oscB.frequency.value = 334;
      oscB.connect(motorFilter);
      oscB.start();

      this.motorOscA = oscA;
      this.motorOscB = oscB;
      this.motorGain = motorGain;

      // Continuous bandpass white noise for wind rush & prop wash
      const bufferSize = ctx.sampleRate * 2;
      const noiseBuf = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      const noiseSrc = ctx.createBufferSource();
      noiseSrc.buffer = noiseBuf;
      noiseSrc.loop = true;

      const wFilter = ctx.createBiquadFilter();
      wFilter.type = 'bandpass';
      wFilter.frequency.value = 500;
      wFilter.Q.value = 0.85;

      const wGain = ctx.createGain();
      wGain.gain.value = 0;

      noiseSrc.connect(wFilter);
      wFilter.connect(wGain);
      wGain.connect(master);
      noiseSrc.start();

      this.windNoiseFilter = wFilter;
      this.windGain = wGain;
      this.unlocked = true;
    } catch {
      // Audio unsupported gracefully
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.4, this.ctx.currentTime, 0.05);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public updateContinuous(params: {
    active: boolean;
    throttle: number;
    airspeedMs: number;
    windSpeedMs: number;
    boost: boolean;
  }): void {
    if (!this.ctx || !this.motorGain || !this.motorOscA || !this.motorOscB || !this.windGain || !this.windNoiseFilter) {
      return;
    }
    const now = this.ctx.currentTime;
    if (!params.active) {
      this.motorGain.gain.setTargetAtTime(0, now, 0.12);
      this.windGain.gain.setTargetAtTime(0, now, 0.12);
      return;
    }
    const baseFreq = 125 + params.throttle * 265 + (params.boost ? 95 : 0) + params.airspeedMs * 3.5;
    this.motorOscA.frequency.setTargetAtTime(baseFreq, now, 0.04);
    this.motorOscB.frequency.setTargetAtTime(baseFreq * 2.02, now, 0.04);
    this.motorGain.gain.setTargetAtTime(0.06 + params.throttle * 0.11 + (params.boost ? 0.05 : 0), now, 0.06);

    const airEnergy = Math.min(1, (params.windSpeedMs + params.airspeedMs * 0.65) / 28);
    this.windNoiseFilter.frequency.setTargetAtTime(280 + airEnergy * 1100, now, 0.08);
    this.windGain.gain.setTargetAtTime(airEnergy * 0.18 + (params.boost ? 0.09 : 0), now, 0.08);
  }

  public playCollision(type: 'drone-drone' | 'drone-ball' | 'rim', intensity: number): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const vol = Math.min(0.8, Math.max(0.08, intensity * 0.55));
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.connect(gain);
    gain.connect(this.masterGain);

    if (type === 'drone-ball') {
      // Crisp pressurized leather thump
      osc.type = 'sine';
      osc.frequency.setValueAtTime(165 + Math.random() * 25, now);
      osc.frequency.exponentialRampToValueAtTime(52, now + 0.11);
      gain.gain.setValueAtTime(vol, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
      osc.start(now);
      osc.stop(now + 0.14);
    } else if (type === 'rim') {
      // Metallic ring clang
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(620 + Math.random() * 40, now);
      osc.frequency.exponentialRampToValueAtTime(290, now + 0.28);
      gain.gain.setValueAtTime(vol * 0.7, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
      osc.start(now);
      osc.stop(now + 0.32);
    } else {
      // Carbon cage clack
      osc.type = 'square';
      osc.frequency.setValueAtTime(280 + Math.random() * 80, now);
      osc.frequency.exponentialRampToValueAtTime(95, now + 0.08);
      gain.gain.setValueAtTime(vol * 0.45, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
      osc.start(now);
      osc.stop(now + 0.11);
    }
  }

  public playGoalFanfare(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const chord = [261.63, 329.63, 392.0, 523.25];
    chord.forEach((freq, idx) => {
      const osc = this.ctx!.createOscillator();
      const gain = this.ctx!.createGain();
      osc.type = 'sawtooth';
      const filt = this.ctx!.createBiquadFilter();
      filt.type = 'lowpass';
      filt.frequency.value = 1600;
      osc.frequency.setValueAtTime(freq, now + idx * 0.045);
      gain.gain.setValueAtTime(0.001, now + idx * 0.045);
      gain.gain.linearRampToValueAtTime(0.14, now + idx * 0.045 + 0.05);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.045 + 0.95);
      osc.connect(filt);
      filt.connect(gain);
      gain.connect(this.masterGain!);
      osc.start(now + idx * 0.045);
      osc.stop(now + idx * 0.045 + 1.0);
    });
  }

  public playCountdownBeep(isGo: boolean): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(isGo ? 880 : 440, now);
    gain.gain.setValueAtTime(0.2, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (isGo ? 0.36 : 0.16));
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + (isGo ? 0.4 : 0.18));
  }

  public dispose(): void {
    try {
      this.ctx?.close();
    } catch {
      // ignore
    }
    this.ctx = null;
    this.unlocked = false;
  }
}
