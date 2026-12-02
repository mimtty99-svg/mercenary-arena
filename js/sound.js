'use strict';
// ───────── 효과음: Web Audio API로 실시간 합성 (음원 파일 없음) ─────────

class Sfx {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
    this.volume = 0.6;
    this.last = {};
    try {
      this.muted = localStorage.getItem('ma_muted') === '1';
      const v = parseFloat(localStorage.getItem('ma_volume'));
      if (!isNaN(v)) this.volume = v;
    } catch (e) { /* 저장소를 못 쓰면 기본값 */ }
  }

  // 브라우저 정책상 첫 사용자 입력 이후에만 소리를 낼 수 있음
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : this.volume;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    return this.ctx;
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.value = m ? 0 : this.volume;
    try { localStorage.setItem('ma_muted', m ? '1' : '0'); } catch (e) { /* 무시 */ }
  }

  tone({ f = 440, f2 = null, type = 'sine', dur = 0.12, vol = 0.25, delay = 0, attack = 0.005 }) {
    const c = this.ctx, t = c.currentTime + delay;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    if (f2) o.frequency.exponentialRampToValueAtTime(Math.max(20, f2), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  noise({ dur = 0.1, vol = 0.2, freq = 1500, q = 1, type = 'bandpass', freq2 = null, delay = 0 }) {
    const c = this.ctx, t = c.currentTime + delay;
    if (!this.noiseBuf) {
      const len = c.sampleRate * 0.6;
      this.noiseBuf = c.createBuffer(1, len, c.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    const src = c.createBufferSource();
    src.buffer = this.noiseBuf;
    const fl = c.createBiquadFilter();
    fl.type = type;
    fl.Q.value = q;
    fl.frequency.setValueAtTime(freq, t);
    if (freq2) fl.frequency.exponentialRampToValueAtTime(freq2, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(fl).connect(g).connect(this.master);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  arp(notes, { type = 'triangle', step = 0.07, dur = 0.16, vol = 0.18, delay = 0 } = {}) {
    notes.forEach((f, i) => this.tone({ f, type, dur, vol, delay: delay + i * step }));
  }

  // 같은 소리가 너무 자주 나지 않게 (전투 중 타격음 등)
  throttled(name, gap) {
    const now = performance.now();
    if (this.last[name] && now - this.last[name] < gap) return true;
    this.last[name] = now;
    return false;
  }

  play(name) {
    if (this.muted || !this.unlock() || this.ctx.state !== 'running') return;
    switch (name) {
      case 'click': this.tone({ f: 880, type: 'square', dur: 0.035, vol: 0.05 }); break;
      case 'error': this.tone({ f: 150, type: 'square', dur: 0.14, vol: 0.08 }); this.tone({ f: 120, type: 'square', dur: 0.14, vol: 0.06, delay: 0.07 }); break;
      case 'buy': this.arp([660, 990], { step: 0.05, dur: 0.12, vol: 0.16 }); break;
      case 'sell':
        this.tone({ f: 1320, type: 'triangle', dur: 0.08, vol: 0.14 });
        this.tone({ f: 1760, type: 'triangle', dur: 0.16, vol: 0.14, delay: 0.06 });
        break;
      case 'reroll':
        this.noise({ dur: 0.22, vol: 0.12, freq: 600, freq2: 4000, type: 'bandpass', q: 2 });
        this.tone({ f: 380, f2: 760, type: 'triangle', dur: 0.2, vol: 0.08 });
        break;
      case 'xp': this.tone({ f: 520, f2: 780, type: 'sine', dur: 0.16, vol: 0.14 }); break;
      case 'levelup': this.arp([523, 659, 784, 1047], { step: 0.08, dur: 0.22, vol: 0.17 }); break;
      case 'star':
        this.arp([784, 988, 1175, 1568], { step: 0.06, dur: 0.25, vol: 0.16 });
        this.noise({ dur: 0.5, vol: 0.05, freq: 6000, type: 'highpass', delay: 0.2 });
        break;
      case 'place': this.tone({ f: 240, f2: 180, type: 'sine', dur: 0.08, vol: 0.18 }); break;
      case 'equip': this.tone({ f: 1400, type: 'triangle', dur: 0.1, vol: 0.12 }); this.tone({ f: 2100, type: 'sine', dur: 0.15, vol: 0.06, delay: 0.03 }); break;
      case 'combine': this.arp([880, 1109, 1319, 1760], { step: 0.05, dur: 0.2, vol: 0.14, type: 'sine' }); break;
      case 'loot': this.arp([1047, 1319, 1568], { step: 0.07, dur: 0.18, vol: 0.12, type: 'sine' }); break;
      case 'fight':
        this.tone({ f: 120, f2: 50, type: 'sine', dur: 0.35, vol: 0.4 });
        this.noise({ dur: 0.25, vol: 0.12, freq: 400, type: 'lowpass' });
        this.tone({ f: 120, f2: 50, type: 'sine', dur: 0.35, vol: 0.3, delay: 0.18 });
        break;
      case 'hit':
        if (this.throttled('hit', 70)) return;
        this.noise({ dur: 0.05, vol: 0.07, freq: 1800 + Math.random() * 800, q: 1.5 });
        break;
      case 'crit':
        if (this.throttled('crit', 120)) return;
        this.noise({ dur: 0.09, vol: 0.12, freq: 2600, q: 2 });
        this.tone({ f: 320, f2: 160, type: 'square', dur: 0.07, vol: 0.05 });
        break;
      case 'magic':
        if (this.throttled('magic', 90)) return;
        this.tone({ f: 900, f2: 420, type: 'sine', dur: 0.12, vol: 0.06 });
        break;
      case 'shoot':
        if (this.throttled('shoot', 80)) return;
        this.noise({ dur: 0.07, vol: 0.04, freq: 3000, freq2: 1200, type: 'bandpass', q: 3 });
        break;
      case 'cast':
        if (this.throttled('cast', 110)) return;
        this.noise({ dur: 0.28, vol: 0.08, freq: 800, freq2: 5000, type: 'bandpass', q: 1.5 });
        this.tone({ f: 600, f2: 1200, type: 'triangle', dur: 0.2, vol: 0.08 });
        break;
      case 'boom':
        if (this.throttled('boom', 150)) return;
        this.noise({ dur: 0.3, vol: 0.14, freq: 900, freq2: 120, type: 'lowpass' });
        this.tone({ f: 90, f2: 40, type: 'sine', dur: 0.3, vol: 0.18 });
        break;
      case 'heal':
        if (this.throttled('heal', 150)) return;
        this.arp([784, 1047], { step: 0.05, dur: 0.18, vol: 0.06, type: 'sine' });
        break;
      case 'shield':
        if (this.throttled('shield', 150)) return;
        this.tone({ f: 500, f2: 700, type: 'triangle', dur: 0.2, vol: 0.07 });
        break;
      case 'death':
        if (this.throttled('death', 90)) return;
        this.tone({ f: 330, f2: 70, type: 'sawtooth', dur: 0.3, vol: 0.06 });
        break;
      case 'win': this.arp([523, 659, 784, 1047, 1319], { step: 0.09, dur: 0.3, vol: 0.16 }); break;
      case 'lose': this.arp([392, 349, 311, 262], { step: 0.13, dur: 0.32, vol: 0.14, type: 'sawtooth' }); break;
      case 'tick': this.tone({ f: 1250, type: 'sine', dur: 0.04, vol: 0.07 }); break;
      case 'turn': this.arp([988, 1319], { step: 0.1, dur: 0.3, vol: 0.14, type: 'sine' }); break;
      case 'round': this.tone({ f: 660, type: 'triangle', dur: 0.18, vol: 0.1 }); this.tone({ f: 880, type: 'triangle', dur: 0.25, vol: 0.1, delay: 0.12 }); break;
      case 'victory': this.arp([523, 659, 784, 1047, 784, 1047, 1319, 1568], { step: 0.11, dur: 0.35, vol: 0.18 }); break;
      case 'gameover': this.arp([523, 466, 415, 349, 262], { step: 0.18, dur: 0.45, vol: 0.14, type: 'triangle' }); break;
    }
  }
}

const SFX = new Sfx();
