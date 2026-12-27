export type AmbiencePreset = 'rain' | 'library' | 'white-noise' | 'fireplace' | '40hz';

type SourceNode = AudioBufferSourceNode | OscillatorNode;

export class AmbienceEngine {
  private context?: AudioContext;
  private master?: GainNode;
  private sources: SourceNode[] = [];
  private intervals: number[] = [];
  private preset: AmbiencePreset = 'rain';
  private volume = 0.35;

  async play(preset: string, volume: number) {
    this.stop();
    this.preset = normalizePreset(preset);
    this.volume = normalizeVolume(volume);

    const context = this.ensureContext();
    await context.resume();

    this.master = context.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(context.destination);

    if (this.preset === 'rain') this.buildRain(context);
    if (this.preset === 'library') this.buildLibrary(context);
    if (this.preset === 'white-noise') this.buildWhiteNoise(context);
    if (this.preset === 'fireplace') this.buildFireplace(context);
    if (this.preset === '40hz') this.buildFortyHz(context);
  }

  setVolume(volume: number) {
    this.volume = normalizeVolume(volume);
    if (!this.master || !this.context) return;
    this.master.gain.cancelScheduledValues(this.context.currentTime);
    this.master.gain.setTargetAtTime(this.volume, this.context.currentTime, 0.08);
  }

  stop() {
    for (const interval of this.intervals) window.clearInterval(interval);
    this.intervals = [];

    for (const source of this.sources) {
      try {
        source.stop();
      } catch {
        // The source may already have ended.
      }
      source.disconnect();
    }

    this.sources = [];
    this.master?.disconnect();
    this.master = undefined;
  }

  private ensureContext() {
    if (!this.context) this.context = new AudioContext();
    return this.context;
  }

  private buildRain(context: AudioContext) {
    const noise = this.createBrownNoiseSource(context, 4);
    const highpass = context.createBiquadFilter();
    const lowpass = context.createBiquadFilter();
    const gain = context.createGain();

    highpass.type = 'highpass';
    highpass.frequency.value = 260;
    lowpass.type = 'lowpass';
    lowpass.frequency.value = 2600;
    gain.gain.value = 0.3;

    noise.connect(highpass).connect(lowpass).connect(gain).connect(this.master!);
    this.startLoop(noise);

    this.intervals.push(window.setInterval(() => this.rainDrop(context), 180));
  }

  private buildLibrary(context: AudioContext) {
    const hum = this.createBrownNoiseSource(context, 4);
    const lowpass = context.createBiquadFilter();
    const gain = context.createGain();

    lowpass.type = 'lowpass';
    lowpass.frequency.value = 520;
    gain.gain.value = 0.14;
    hum.connect(lowpass).connect(gain).connect(this.master!);
    this.startLoop(hum);

    this.intervals.push(window.setInterval(() => this.pageFlip(context), 9000));
    this.intervals.push(window.setInterval(() => this.softTap(context), 1700));
  }

  private buildWhiteNoise(context: AudioContext) {
    const noise = this.createPinkNoiseSource(context, 4);
    const lowpass = context.createBiquadFilter();
    const gain = context.createGain();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = 3100;
    gain.gain.value = 0.24;
    noise.connect(lowpass).connect(gain).connect(this.master!);
    this.startLoop(noise);
  }

  private buildFireplace(context: AudioContext) {
    const bed = this.createBrownNoiseSource(context, 4);
    const lowpass = context.createBiquadFilter();
    const gain = context.createGain();

    lowpass.type = 'lowpass';
    lowpass.frequency.value = 360;
    gain.gain.value = 0.18;
    bed.connect(lowpass).connect(gain).connect(this.master!);
    this.startLoop(bed);

    this.intervals.push(window.setInterval(() => this.crackle(context), 260));
  }

  private buildFortyHz(context: AudioContext) {
    const oscillator = context.createOscillator();
    const oscillatorGain = context.createGain();
    oscillator.type = 'sine';
    oscillator.frequency.value = 40;
    oscillatorGain.gain.value = 0.045;
    oscillator.connect(oscillatorGain).connect(this.master!);
    oscillator.start();
    this.sources.push(oscillator);

    const air = this.createPinkNoiseSource(context, 4);
    const airFilter = context.createBiquadFilter();
    const airGain = context.createGain();
    airFilter.type = 'bandpass';
    airFilter.frequency.value = 120;
    airFilter.Q.value = 0.55;
    airGain.gain.value = 0.1;
    air.connect(airFilter).connect(airGain).connect(this.master!);
    this.startLoop(air);
  }

  private rainDrop(context: AudioContext) {
    if (Math.random() < 0.72) return;
    const source = this.createNoiseSource(context, 0.08);
    const filter = context.createBiquadFilter();
    const gain = context.createGain();
    const now = context.currentTime;

    filter.type = 'bandpass';
    filter.frequency.value = 900 + Math.random() * 1500;
    filter.Q.value = 3.2;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.025 + Math.random() * 0.018, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);

    source.connect(filter).connect(gain).connect(this.master!);
    source.start(now);
    source.stop(now + 0.09);
    this.trackOneShot(source);
  }

  private pageFlip(context: AudioContext) {
    const source = this.createNoiseSource(context, 0.22);
    const filter = context.createBiquadFilter();
    const gain = context.createGain();
    const now = context.currentTime;

    filter.type = 'bandpass';
    filter.frequency.value = 950;
    filter.Q.value = 0.9;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.025, now + 0.05);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.26);

    source.connect(filter).connect(gain).connect(this.master!);
    source.start(now);
    source.stop(now + 0.28);
    this.trackOneShot(source);
  }

  private softTap(context: AudioContext) {
    if (Math.random() < 0.86) return;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    const now = context.currentTime;

    oscillator.type = 'triangle';
    oscillator.frequency.value = 140 + Math.random() * 70;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.012, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.1);

    oscillator.connect(gain).connect(this.master!);
    oscillator.start(now);
    oscillator.stop(now + 0.09);
    this.trackOneShot(oscillator);
  }

  private crackle(context: AudioContext) {
    if (Math.random() < 0.78) return;
    const source = this.createNoiseSource(context, 0.055);
    const filter = context.createBiquadFilter();
    const gain = context.createGain();
    const now = context.currentTime;

    filter.type = 'bandpass';
    filter.frequency.value = 750 + Math.random() * 1900;
    filter.Q.value = 5;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.035 + Math.random() * 0.035, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.06);

    source.connect(filter).connect(gain).connect(this.master!);
    source.start(now);
    source.stop(now + 0.07);
    this.trackOneShot(source);
  }

  private createNoiseSource(context: AudioContext, seconds: number) {
    const buffer = context.createBuffer(1, Math.floor(context.sampleRate * seconds), context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let index = 0; index < data.length; index += 1) {
      data[index] = Math.random() * 2 - 1;
    }

    const source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    return source;
  }

  private createBrownNoiseSource(context: AudioContext, seconds: number) {
    const buffer = context.createBuffer(1, Math.floor(context.sampleRate * seconds), context.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let index = 0; index < data.length; index += 1) {
      last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      data[index] = last * 3.5;
    }

    const source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    return source;
  }

  private createPinkNoiseSource(context: AudioContext, seconds: number) {
    const buffer = context.createBuffer(1, Math.floor(context.sampleRate * seconds), context.sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;
    for (let index = 0; index < data.length; index += 1) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.969 * b2 + white * 0.153852;
      b3 = 0.8665 * b3 + white * 0.3104856;
      b4 = 0.55 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.016898;
      data[index] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
      b6 = white * 0.115926;
    }

    const source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    return source;
  }

  private startLoop(source: AudioBufferSourceNode) {
    source.start();
    this.sources.push(source);
  }

  private trackOneShot(source: SourceNode) {
    this.sources.push(source);
    source.onended = () => {
      source.disconnect();
      this.sources = this.sources.filter((item) => item !== source);
    };
  }
}

export function normalizePreset(value: string): AmbiencePreset {
  if (value === 'library' || value === 'white-noise' || value === 'fireplace' || value === '40hz') return value;
  return 'rain';
}

function normalizeVolume(value: number) {
  if (!Number.isFinite(value)) return 0.35;
  return Math.max(0, Math.min(1, value / 100));
}
