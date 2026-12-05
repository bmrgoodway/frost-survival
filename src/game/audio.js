// Web Audio 로 만드는 효과음 — 외부 음원 파일 없이 합성합니다.
export class Sfx {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
    this.stormNodes = null;
    this.noiseBuf = null;
  }

  // 브라우저는 사용자가 누른 뒤에만 소리를 허락합니다 → 첫 입력에서 부릅니다.
  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return this.ctx;
    }
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AC) return null;
    try {
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.55;
      this.master.connect(this.ctx.destination);
    } catch {
      this.ctx = null;
      return null;
    }
    return this.ctx;
  }

  setMuted(m) {
    this.muted = !!m;
    if (this.master) this.master.gain.value = m ? 0 : 0.55;
  }

  now() { return this.ctx ? this.ctx.currentTime : 0; }

  tone({ freq = 440, dur = 0.16, type = 'sine', gain = 0.2, to = null, delay = 0, attack = 0.005 }) {
    const ctx = this.ensure();
    if (!ctx || this.muted) return;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (to) osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g); g.connect(this.master);
    osc.start(t0); osc.stop(t0 + dur + 0.02);
  }

  noise({ dur = 0.18, gain = 0.25, freq = 900, q = 1, type = 'bandpass', delay = 0 }) {
    const ctx = this.ensure();
    if (!ctx || this.muted) return;
    if (!this.noiseBuf) {
      const len = Math.floor(ctx.sampleRate * 1.2);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.noiseBuf = buf;
    }
    const t0 = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t0); src.stop(t0 + dur + 0.02);
  }

  chop() {
    this.noise({ dur: 0.13, gain: 0.3, freq: 420, q: 0.9 });
    this.tone({ freq: 150, to: 70, dur: 0.13, type: 'triangle', gain: 0.22 });
  }

  mine() {
    this.noise({ dur: 0.1, gain: 0.22, freq: 2400, q: 2 });
    this.tone({ freq: 620, to: 380, dur: 0.12, type: 'square', gain: 0.08 });
  }

  pickup() {
    this.tone({ freq: 780, dur: 0.09, type: 'sine', gain: 0.13 });
    this.tone({ freq: 1180, dur: 0.12, type: 'sine', gain: 0.11, delay: 0.06 });
  }

  coin() {
    this.tone({ freq: 1320, dur: 0.08, type: 'triangle', gain: 0.12 });
    this.tone({ freq: 1760, dur: 0.14, type: 'triangle', gain: 0.1, delay: 0.05 });
  }

  tick() {
    this.tone({ freq: 520, to: 660, dur: 0.06, type: 'square', gain: 0.05 });
  }

  build() {
    [392, 523, 659, 784].forEach((f, i) => {
      this.tone({ freq: f, dur: 0.3, type: 'triangle', gain: 0.16, delay: i * 0.09 });
    });
    this.noise({ dur: 0.4, gain: 0.16, freq: 300, type: 'lowpass', delay: 0.03 });
  }

  upgrade() {
    [523, 659, 880, 1046].forEach((f, i) => {
      this.tone({ freq: f, dur: 0.2, type: 'sine', gain: 0.14, delay: i * 0.06 });
    });
  }

  deny() {
    this.tone({ freq: 220, to: 150, dur: 0.16, type: 'sawtooth', gain: 0.08 });
  }

  hunt() {
    this.noise({ dur: 0.2, gain: 0.24, freq: 700, q: 0.6 });
    this.tone({ freq: 190, to: 90, dur: 0.22, type: 'triangle', gain: 0.18 });
  }

  // 눈보라 소리: 거친 바람 (켜고 끄는 소리)
  storm(on) {
    const ctx = this.ensure();
    if (!ctx) return;
    if (!on) {
      if (this.stormNodes) {
        const { src, g } = this.stormNodes;
        try {
          g.gain.cancelScheduledValues(ctx.currentTime);
          g.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.4);
          src.stop(ctx.currentTime + 1.6);
        } catch { /* 이미 멈춤 */ }
        this.stormNodes = null;
      }
      return;
    }
    if (this.stormNodes) return;
    if (!this.noiseBuf) {
      const len = Math.floor(ctx.sampleRate * 2);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.noiseBuf = buf;
    }
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf; src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass'; f.frequency.value = 480; f.Q.value = 0.7;
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.frequency.value = 0.24; lfoGain.gain.value = 260;
    lfo.connect(lfoGain); lfoGain.connect(f.frequency);
    const g = ctx.createGain();
    g.gain.value = 0.0001;
    g.gain.setTargetAtTime(0.14, ctx.currentTime, 1.2);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(); lfo.start();
    this.stormNodes = { src, g, lfo };
  }
}
