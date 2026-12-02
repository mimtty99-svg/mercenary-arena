'use strict';
// ───────── 캔버스 렌더링 + 드래그 입력 ─────────

const SQ3 = Math.sqrt(3);
const EMOJI_FONT = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';

class BoardView {
  constructor(canvas, ui) {
    this.cv = canvas;
    this.ctx = canvas.getContext('2d');
    this.ui = ui;
    this.drag = null;
    this.texts = [];
    this.projs = [];
    this.fx = [];
    this.lastPos = {};
    this.resize();
    window.addEventListener('resize', () => this.resize());
    // 상단 바 줄바꿈 등으로 캔버스 크기가 바뀌어도 다시 맞춤
    if (window.ResizeObserver) { this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(canvas); }
    canvas.addEventListener('pointerdown', e => this.onDown(e));
    canvas.addEventListener('pointermove', e => this.onMove(e));
    canvas.addEventListener('pointerup', e => this.onUp(e));
    canvas.addEventListener('pointercancel', () => { this.drag = null; this.ui.setSellHint(null); });
  }

  resize() {
    const rect = this.cv.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.W = Math.max(1, rect.width);
    this.H = Math.max(1, rect.height);
    this.cv.width = Math.round(this.W * dpr);
    this.cv.height = Math.round(this.H * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const s = Math.min(this.W / (7.5 * SQ3 + 0.2), this.H / 14.9);
    this.s = s;
    this.hw = SQ3 * s;
    this.boardW = 7.5 * this.hw;
    this.slotW = this.boardW / 9;
    const totalH = 12.5 * s + 0.6 * s + this.slotW;
    this.ox = (this.W - this.boardW) / 2;
    this.oy = Math.max(2, (this.H - totalH) / 2);
    this.benchY = this.oy + 12.5 * s + 0.6 * s;
  }

  cellXY(r, c) {
    return [this.ox + this.hw * (c + 0.5 + ((r & 1) ? 0.5 : 0)), this.oy + this.s + r * 1.5 * this.s];
  }
  benchXY(i) { return [this.ox + this.slotW * (i + 0.5), this.benchY + this.slotW / 2]; }

  pick(x, y) {
    if (y >= this.benchY - 4 && y <= this.benchY + this.slotW + 4) {
      const i = Math.floor((x - this.ox) / this.slotW);
      if (i >= 0 && i < BENCH_SIZE) return { type: 'bench', i };
    }
    let best = null, bd = this.s * 0.95;
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      const [cx, cy] = this.cellXY(r, c);
      const d = Math.hypot(cx - x, cy - y);
      if (d < bd) { bd = d; best = { type: 'cell', r, c }; }
    }
    return best;
  }

  ownUnitAtHit(hit) {
    const p = this.ui.game.human;
    if (!hit) return null;
    if (hit.type === 'bench') return p.unitAt({ type: 'bench', i: hit.i });
    if (hit.r >= 4) return p.unitAt({ type: 'board', r: hit.r - 4, c: hit.c });
    return null;
  }

  ownUnitAtClient(cx, cy) {
    const rect = this.cv.getBoundingClientRect();
    return this.ownUnitAtHit(this.pick(cx - rect.left, cy - rect.top));
  }

  localPos(e) {
    const rect = this.cv.getBoundingClientRect();
    return [e.clientX - rect.left, e.clientY - rect.top];
  }

  // ───── 입력 ─────
  onDown(e) {
    const game = this.ui.game;
    const [x, y] = this.localPos(e);
    const hit = this.pick(x, y);
    if (!hit) { this.ui.hideInfo(); return; }
    if (game.phase === 'combat' || game.phase === 'result') {
      if (hit.type === 'cell' && game.battle) {
        const u = game.battle.units.find(u => u.alive && u.r === hit.r && u.c === hit.c);
        if (u) this.ui.showBattleInfo(u); else this.ui.hideInfo();
      }
      return;
    }
    if (game.phase !== 'planning') return;
    if (this.ui.selectedItem !== null) {
      const target = this.ownUnitAtHit(hit);
      if (target) { this.ui.equipSelected(target); return; }
    }
    let unit = null;
    if (hit.type === 'bench') unit = game.human.unitAt({ type: 'bench', i: hit.i });
    else if (hit.r >= 4) unit = game.human.unitAt({ type: 'board', r: hit.r - 4, c: hit.c });
    else {
      // 위쪽: 다음 상대 미리보기 유닛 정보
      const m = game.humanMatch;
      if (m) {
        const spec = game.opponentSpecs(m).find(s => 3 - s.r === hit.r && COLS - 1 - s.c === hit.c);
        if (spec) this.ui.showDefInfo(DEF(spec.defId), spec.star || 1, false);
        else this.ui.hideInfo();
      }
      return;
    }
    if (!unit) { this.ui.hideInfo(); return; }
    this.cv.setPointerCapture(e.pointerId);
    this.drag = { unit, x, y, sx: x, sy: y, moved: false, cx: e.clientX, cy: e.clientY };
  }

  onMove(e) {
    if (!this.drag) return;
    const [x, y] = this.localPos(e);
    this.drag.x = x; this.drag.y = y; this.drag.cx = e.clientX; this.drag.cy = e.clientY;
    if (Math.hypot(x - this.drag.sx, y - this.drag.sy) > 6) this.drag.moved = true;
    if (this.drag.moved) this.ui.setSellHint(this.ui.overShop(e.clientX, e.clientY) ? this.drag.unit : null, true);
  }

  onUp(e) {
    const d = this.drag;
    this.drag = null;
    if (!d) return;
    const game = this.ui.game;
    this.ui.setSellHint(null);
    if (!d.moved) { this.ui.showUnitInfo(d.unit); return; }
    if (game.phase !== 'planning') return;
    if (this.ui.overShop(e.clientX, e.clientY)) { this.ui.sellUnit(d.unit); return; }
    const [x, y] = this.localPos(e);
    const hit = this.pick(x, y);
    if (!hit) return;
    let dest = null;
    if (hit.type === 'bench') dest = { type: 'bench', i: hit.i };
    else if (hit.r >= 4) dest = { type: 'board', r: hit.r - 4, c: hit.c };
    if (!dest) return;
    const res = game.moveUnit(game.human, d.unit, dest);
    SFX.play(res.ok ? 'place' : 'error');
    if (!res.ok && res.reason) this.ui.toast(res.reason);
    this.ui.refresh();
  }

  // ───── 전투 이벤트 → 시각효과 ─────
  unitPos(u) {
    const [x1, y1] = this.cellXY(u.r, u.c);
    if (!u.moving) return [x1, y1];
    const [x0, y0] = this.cellXY(u.fr, u.fc);
    const t = u.moveProg, k = t * t * (3 - 2 * t);
    return [x0 + (x1 - x0) * k, y0 + (y1 - y0) * k];
  }

  consume(battle) {
    for (const ev of battle.events) {
      const u = ev.uid ? battle.byId[ev.uid] : null;
      this.eventSound(ev);
      if (ev.type === 'text' && u) {
        const [x, y] = this.unitPos(u);
        this.texts.push({ x: x + (Math.random() - 0.5) * this.s * 0.6, y: y - this.s * 0.5, text: ev.text, color: ev.color, size: ev.size || 1, t: 0, life: 0.9 });
      } else if (ev.type === 'cast' && u) {
        const [x, y] = this.unitPos(u);
        this.texts.push({ x, y: y - this.s * 1.05, text: ev.name, color: '#ffd76a', size: 0.8, t: 0, life: 1.1, bold: true });
        this.fx.push({ kind: 'ring', x, y, color: '#ffd76a', t: 0, life: 0.45, rad: this.s * 0.9 });
      } else if (ev.type === 'proj') {
        const a = battle.byId[ev.from], b = battle.byId[ev.to];
        if (!a || !b) continue;
        this.projs.push({ a: this.unitPos(a), b: this.unitPos(b), bu: b, color: ev.color, t: 0, life: ev.dur });
      } else if (ev.type === 'aoe') {
        const [x, y] = this.cellXY(ev.r, ev.c);
        this.fx.push({ kind: 'blast', x, y, color: ev.color || '#fff', t: 0, life: 0.5, rad: this.hw * (ev.radius + 0.55) });
      } else if (ev.type === 'ring' && u) {
        const [x, y] = this.unitPos(u);
        this.fx.push({ kind: 'ring', x, y, color: ev.color, t: 0, life: 0.5, rad: this.s * 0.85 });
      } else if (ev.type === 'puff') {
        const [x, y] = this.cellXY(ev.r, ev.c);
        this.fx.push({ kind: 'blast', x, y, color: '#6b6b8f', t: 0, life: 0.4, rad: this.s * 0.8 });
      } else if (ev.type === 'death' && u) {
        const [x, y] = this.unitPos(u);
        this.fx.push({ kind: 'death', x, y, emoji: u.def.emoji, t: 0, life: 0.7, rad: this.s * 0.75, team: u.team });
      }
    }
    battle.events.length = 0;
  }

  eventSound(ev) {
    switch (ev.type) {
      case 'text':
        if (ev.kind === 'heal') SFX.play('heal');
        else if (ev.kind === 'magic') SFX.play('magic');
        else if (ev.kind) SFX.play(ev.crit ? 'crit' : 'hit');
        break;
      case 'proj': SFX.play('shoot'); break;
      case 'cast': SFX.play('cast'); break;
      case 'aoe': if (ev.radius > 0) SFX.play('boom'); break;
      case 'ring': SFX.play('shield'); break;
      case 'death': SFX.play('death'); break;
    }
  }

  clearFx() { this.texts = []; this.projs = []; this.fx = []; }

  // ───── 그리기 ─────
  draw(dt) {
    const ctx = this.ctx, game = this.ui.game, s = this.s;
    ctx.clearRect(0, 0, this.W, this.H);
    const planning = game.phase === 'planning';

    // 육각 칸
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      const [x, y] = this.cellXY(r, c);
      const mine = r >= 4;
      ctx.fillStyle = mine ? 'rgba(90,120,200,0.16)' : 'rgba(200,90,100,0.12)';
      ctx.strokeStyle = mine ? 'rgba(140,170,255,0.28)' : 'rgba(255,140,150,0.22)';
      if (this.drag && this.drag.moved && mine) {
        const h = this.pick(this.drag.x, this.drag.y);
        if (h && h.type === 'cell' && h.r === r && h.c === c) ctx.fillStyle = 'rgba(255,215,110,0.35)';
      }
      this.hexPath(x, y, s * 0.96);
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    // 가운데 선
    const midY = this.oy + this.s + 3.75 * 1.5 * this.s;
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.setLineDash([4, 6]);
    ctx.beginPath(); ctx.moveTo(this.ox, midY); ctx.lineTo(this.ox + this.boardW, midY); ctx.stroke();
    ctx.setLineDash([]);

    // 대기석
    for (let i = 0; i < BENCH_SIZE; i++) {
      const x0 = this.ox + this.slotW * i + 2, y0 = this.benchY;
      ctx.fillStyle = 'rgba(255,255,255,0.05)';
      if (this.drag && this.drag.moved) {
        const h = this.pick(this.drag.x, this.drag.y);
        if (h && h.type === 'bench' && h.i === i) ctx.fillStyle = 'rgba(255,215,110,0.3)';
      }
      this.roundRect(x0, y0, this.slotW - 4, this.slotW, 8);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.1)';
      ctx.stroke();
    }

    if (planning || game.phase === 'over' || !game.battle) {
      // 상대 미리보기
      const m = game.humanMatch;
      if (m && planning) {
        ctx.globalAlpha = 0.55;
        for (const sp of game.opponentSpecs(m)) {
          const [x, y] = this.cellXY(3 - sp.r, COLS - 1 - sp.c);
          this.drawToken(x, y, DEF(sp.defId), sp.star || 1, 1, 1, 0, 0, sp.scale > 1, false, sp.items);
        }
        ctx.globalAlpha = 1;
      }
      for (const u of game.human.units) {
        if (this.drag && this.drag.moved && this.drag.unit === u) continue;
        const [x, y] = u.loc === 'board' ? this.cellXY(u.r + 4, u.c) : this.benchXY(u.i);
        this.drawToken(x, y, DEF(u.defId), u.star, 0, 1, 0, null, false, false, u.items);
        if (this.ui.itemHoverUnit === u) {
          ctx.strokeStyle = '#ffd76a'; ctx.lineWidth = 3;
          ctx.beginPath(); ctx.arc(x, y, s * 0.85, 0, Math.PI * 2); ctx.stroke();
        }
      }
      this.drawBoardCount();
    } else {
      const b = game.battle;
      for (const u of game.human.bench()) {
        const [x, y] = this.benchXY(u.i);
        ctx.globalAlpha = 0.6;
        this.drawToken(x, y, DEF(u.defId), u.star, 0, 1, 0, null, false, false, u.items);
        ctx.globalAlpha = 1;
      }
      for (const u of b.units) {
        if (!u.alive) continue;
        let [x, y] = this.unitPos(u);
        if (u.lunge > 0 && u.target && u.target.alive) {
          const [tx, ty] = this.unitPos(u.target);
          const k = Math.sin((u.lunge / 0.15) * Math.PI) * 0.18 * (u.range <= 1 ? 1 : 0.35);
          x += (tx - x) * k; y += (ty - y) * k;
        }
        this.drawToken(x, y, u.def, u.star, u.team, u.hp / u.maxHp, u.shield / u.maxHp, u.maxMana ? u.mana / u.maxMana : null, false, u.stunT > 0, u.items);
      }
    }

    // 효과
    for (const p of this.projs) {
      p.t += dt;
      const k = Math.min(1, p.t / p.life);
      const x = p.a[0] + (p.b[0] - p.a[0]) * k, y = p.a[1] + (p.b[1] - p.a[1]) * k;
      ctx.fillStyle = p.color;
      ctx.shadowColor = p.color; ctx.shadowBlur = 8;
      ctx.beginPath(); ctx.arc(x, y, s * 0.13, 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0;
    }
    this.projs = this.projs.filter(p => p.t < p.life);
    for (const f of this.fx) {
      f.t += dt;
      const k = f.t / f.life;
      if (f.kind === 'blast') {
        ctx.globalAlpha = Math.max(0, 0.5 * (1 - k));
        ctx.fillStyle = f.color;
        ctx.beginPath(); ctx.arc(f.x, f.y, f.rad * (0.5 + 0.5 * k), 0, Math.PI * 2); ctx.fill();
      } else if (f.kind === 'ring') {
        ctx.globalAlpha = Math.max(0, 1 - k);
        ctx.strokeStyle = f.color; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(f.x, f.y, f.rad * (0.8 + 0.5 * k), 0, Math.PI * 2); ctx.stroke();
      } else if (f.kind === 'death') {
        ctx.globalAlpha = Math.max(0, 1 - k);
        ctx.font = `${f.rad}px ${EMOJI_FONT}`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(f.emoji, f.x, f.y - k * s * 0.6);
      }
      ctx.globalAlpha = 1;
    }
    this.fx = this.fx.filter(f => f.t < f.life);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const t of this.texts) {
      t.t += dt;
      const k = t.t / t.life;
      ctx.globalAlpha = Math.max(0, 1 - k * k);
      ctx.font = `${t.bold ? 800 : 700} ${Math.round(s * 0.42 * t.size)}px system-ui,sans-serif`;
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.75)';
      ctx.strokeText(t.text, t.x, t.y - k * s * 0.7);
      ctx.fillStyle = t.color;
      ctx.fillText(t.text, t.x, t.y - k * s * 0.7);
    }
    ctx.globalAlpha = 1;
    this.texts = this.texts.filter(t => t.t < t.life);

    // 드래그 중인 유닛
    if (this.drag && this.drag.moved) {
      const u = this.drag.unit;
      this.drawToken(this.drag.x, this.drag.y - s * 0.3, DEF(u.defId), u.star, 0, 1, 0, null, false, false, u.items);
    }
  }

  drawBoardCount() {
    const game = this.ui.game, ctx = this.ctx, s = this.s;
    const n = game.human.boardCount(), lv = game.human.level;
    const text = `배치 ${n}/${lv}`;
    ctx.font = `700 ${Math.round(s * 0.42)}px system-ui,sans-serif`;
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillStyle = n < lv ? '#ffd76a' : 'rgba(255,255,255,0.65)';
    const [, y] = this.cellXY(4, 0);
    ctx.fillText(text, this.ox + 2, y - s * 1.05);
  }

  hexPath(x, y, r) {
    const ctx = this.ctx;
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = Math.PI / 180 * (60 * i - 30);
      const px = x + r * Math.cos(a), py = y + r * Math.sin(a);
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
  }

  roundRect(x, y, w, h, r) {
    const ctx = this.ctx;
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  drawToken(x, y, def, star, team, hpFrac, shieldFrac, manaFrac, big, stunned, items) {
    const ctx = this.ctx, s = this.s;
    const R = s * (big ? 0.82 : 0.7);
    const ring = def.cost ? COST_COLORS[def.cost] : '#c0504d';
    ctx.fillStyle = team === 0 ? '#1d2a44' : '#3a1d26';
    ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = Math.max(2, s * 0.1);
    ctx.strokeStyle = ring;
    ctx.stroke();
    ctx.font = `${Math.round(R * 1.15)}px ${EMOJI_FONT}`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(def.emoji, x, y + R * 0.06);
    if (stunned) {
      ctx.font = `${Math.round(R * 0.6)}px ${EMOJI_FONT}`;
      ctx.fillText('💫', x + R * 0.7, y - R * 0.7);
    }
    // 장착 아이템
    if (items && items.length) {
      const sz = Math.max(11, s * 0.36), gap = 1.5;
      const total = items.length * sz + (items.length - 1) * gap;
      let ix = x - total / 2;
      const iy = y + R - sz * 0.75;
      for (const id of items) {
        const it = ITEMS[id];
        ctx.fillStyle = it.comp ? '#2a2542' : '#4a3a14';
        ctx.strokeStyle = it.comp ? '#7a7299' : '#ffd23f';
        ctx.lineWidth = 1.5;
        this.roundRect(ix, iy, sz, sz, 3);
        ctx.fill(); ctx.stroke();
        ctx.font = `${Math.round(sz * 0.72)}px ${EMOJI_FONT}`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(it.icon, ix + sz / 2, iy + sz / 2 + 1);
        ix += sz + gap;
      }
    }
    // 별
    if (def.cost) {
      ctx.font = `900 ${Math.round(s * 0.34)}px system-ui,sans-serif`;
      ctx.fillStyle = star === 3 ? '#ffd23f' : star === 2 ? '#e2e8f0' : '#c08a5a';
      ctx.lineWidth = 2.5; ctx.strokeStyle = 'rgba(0,0,0,0.8)';
      const st = '★'.repeat(star);
      ctx.strokeText(st, x, y - R - s * 0.12);
      ctx.fillText(st, x, y - R - s * 0.12);
    }
    // 체력/마나 바
    if (hpFrac !== null) {
      const bw = R * 2, bh = Math.max(3, s * 0.13), bx = x - R, by = y + R + 2;
      ctx.fillStyle = 'rgba(0,0,0,0.65)';
      ctx.fillRect(bx - 1, by - 1, bw + 2, bh + 2);
      ctx.fillStyle = team === 0 ? '#4ade80' : '#f87171';
      ctx.fillRect(bx, by, bw * Math.max(0, hpFrac), bh);
      if (shieldFrac > 0) {
        ctx.fillStyle = 'rgba(240,245,255,0.85)';
        ctx.fillRect(bx, by, bw * Math.min(1, shieldFrac), bh * 0.5);
      }
      if (manaFrac !== null && manaFrac !== undefined) {
        ctx.fillStyle = 'rgba(0,0,0,0.65)';
        ctx.fillRect(bx - 1, by + bh + 1, bw + 2, bh * 0.7 + 1);
        ctx.fillStyle = '#60a5fa';
        ctx.fillRect(bx, by + bh + 1, bw * Math.min(1, manaFrac), bh * 0.7);
      }
    }
  }
}
