// All sound is synthesized with WebAudio — no audio files, no network.
// Short one-shots (chop, pickup, growl) plus two looping beds (wind, fire).
export class SoundBank {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.windGain = null;
    this.fireGain = null;
    this.enabled = false;
  }

  // Browsers only allow audio after a gesture; call from the play button.
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(this.ctx.destination);
      this.enabled = true;
      this.startWind();
      this.startFire();
    } catch (e) { /* headless or silent: the game plays on without sound */ }
  }

  noiseBuffer(seconds) {
    const len = Math.floor(this.ctx.sampleRate * seconds);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return buf;
  }

  startWind() {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer(3);
    src.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass'; filter.frequency.value = 320;
    this.windGain = this.ctx.createGain();
    this.windGain.gain.value = 0.05;
    src.connect(filter); filter.connect(this.windGain); this.windGain.connect(this.master);
    src.start();
  }

  startFire() {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer(2);
    src.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass'; filter.frequency.value = 900; filter.Q.value = 0.6;
    this.fireGain = this.ctx.createGain();
    this.fireGain.gain.value = 0.0;
    src.connect(filter); filter.connect(this.fireGain); this.fireGain.connect(this.master);
    src.start();
  }

  setFireLevel(level) { if (this.fireGain) this.fireGain.gain.linearRampToValueAtTime(level, this.ctx.currentTime + 0.4); }
  setWindLevel(level) { if (this.windGain) this.windGain.gain.linearRampToValueAtTime(level, this.ctx.currentTime + 0.4); }

  blip(freq, dur, type = 'sine', vol = 0.2, slideTo = null) {
    if (!this.enabled) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type; osc.frequency.setValueAtTime(freq, t);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g); g.connect(this.master);
    osc.start(t); osc.stop(t + dur + 0.02);
  }

  thump(freq = 90, dur = 0.18, vol = 0.35) {
    if (!this.enabled) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(38, t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g); g.connect(this.master);
    osc.start(t); osc.stop(t + dur + 0.02);
  }

  noiseBurst(dur = 0.12, freq = 1800, vol = 0.25) {
    if (!this.enabled) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer(dur + 0.05);
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass'; filter.frequency.value = freq; filter.Q.value = 1.1;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(filter); filter.connect(g); g.connect(this.master);
    src.start(t); src.stop(t + dur + 0.05);
  }

  chop() { this.noiseBurst(0.09, 2400, 0.3); this.thump(120, 0.12, 0.3); }
  pickup() { this.blip(660, 0.12, 'sine', 0.18, 990); }
  eat() { this.blip(300, 0.08, 'triangle', 0.2, 180); setTimeout(() => this.blip(260, 0.08, 'triangle', 0.18, 150), 110); }
  craft() { this.blip(520, 0.1, 'square', 0.1, 780); setTimeout(() => this.thump(160, 0.14, 0.25), 90); }
  hurt() { this.thump(70, 0.3, 0.4); this.blip(140, 0.25, 'sawtooth', 0.12, 70); }
  wolfHit() { this.noiseBurst(0.15, 900, 0.3); this.thump(100, 0.15, 0.3); }
  wolfDie() { this.blip(220, 0.5, 'sawtooth', 0.14, 55); }
  growl() { this.blip(75, 0.9, 'sawtooth', 0.1, 55); }
  thunder() { this.noiseBurst(1.4, 120, 0.4); this.thump(48, 1.2, 0.35); }
  dawn() { this.blip(392, 0.3, 'sine', 0.14, 523); setTimeout(() => this.blip(523, 0.4, 'sine', 0.14, 659), 180); }
  build() { this.thump(140, 0.2, 0.3); setTimeout(() => this.thump(120, 0.2, 0.3), 160); setTimeout(() => this.blip(660, 0.15, 'sine', 0.12, 880), 320); }
}
