'use strict';
// ───────── 전투 엔진: 결정론적 틱 기반 시뮬레이션 ─────────
// 전장은 8행 x 7열의 육각 격자(odd-r offset). 0~3행은 위쪽 팀(1), 4~7행은 아래쪽 팀(0).

const ROWS = 8, COLS = 7;
const TICK = 0.05;
const MOVE_TIME = 0.45;
const TIME_LIMIT = 40;
const STAR_HP = [0, 1, 1.8, 3.24];
const STAR_AD = [0, 1, 1.6, 2.56];

const DIRS_EVEN = [[0, 1], [0, -1], [-1, -1], [-1, 0], [1, -1], [1, 0]];
const DIRS_ODD = [[0, 1], [0, -1], [-1, 0], [-1, 1], [1, 0], [1, 1]];

function hexNeighbors(r, c) {
  const dirs = (r & 1) ? DIRS_ODD : DIRS_EVEN;
  const out = [];
  for (const [dr, dc] of dirs) {
    const nr = r + dr, nc = c + dc;
    if (nr >= 0 && nr < ROWS && nc >= 0 && nc < COLS) out.push([nr, nc]);
  }
  return out;
}

function hexDist(r1, c1, r2, c2) {
  const x1 = c1 - (r1 - (r1 & 1)) / 2, x2 = c2 - (r2 - (r2 & 1)) / 2;
  const y1 = -x1 - r1, y2 = -x2 - r2;
  return Math.max(Math.abs(x1 - x2), Math.abs(r1 - r2), Math.abs(y1 - y2));
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function traitCounts(defIds) {
  const counts = {};
  for (const id of new Set(defIds)) {
    const d = UNIT_MAP[id];
    if (!d) continue;
    for (const t of d.traits) counts[t] = (counts[t] || 0) + 1;
  }
  return counts;
}

function traitTier(key, count) {
  const tiers = TRAITS[key].tiers;
  let t = 0;
  for (let i = 0; i < tiers.length; i++) if (count >= tiers[i]) t = i + 1;
  return t;
}

const TRAIT_FX = {
  dwarf: { hp: [0, 250, 600] },
  elf: { dodge: [0, 0.2, 0.4] },
  undead: { lifesteal: [0, 0.15, 0.3, 0.5] },
  knight: { dr: [0, 0.15, 0.35] },
  ranger: { as: [0, 0.25, 0.6] },
  mage: { amp: [0, 0.3, 0.7] },
  assassin: { crit: [0, 0.25, 0.45] },
};

function starVal(v, star) { return Array.isArray(v) ? v[star - 1] : v; }

class Battle {
  // specA/specB: [{defId, star, r, c, scale?}] — r,c는 각 팀 기준 로컬 좌표 (r 0 = 앞줄)
  constructor(specA, specB, seed, record = true) {
    this.rng = mulberry32(seed);
    this.record = record;
    this.time = 0;
    this.units = [];
    this.byId = {};
    this.occ = new Array(ROWS * COLS).fill(null);
    this.events = [];
    this.pending = [];
    this.over = false;
    this.winner = null;
    this.started = false;
    this.nextUid = 1;
    this.traits = [traitCounts(specA.map(s => s.defId)), traitCounts(specB.map(s => s.defId))];
    specA.forEach(s => this.addUnit(s, 0));
    specB.forEach(s => this.addUnit(s, 1));
  }

  ev(e) { if (this.record) this.events.push(e); }

  addUnit(spec, team) {
    const def = DEF(spec.defId);
    const star = spec.star || 1;
    const sc = spec.scale || 1;
    const r = team === 0 ? 4 + spec.r : 3 - spec.r;
    const c = team === 0 ? spec.c : COLS - 1 - spec.c;
    if (this.occ[r * COLS + c]) return;
    const u = {
      uid: this.nextUid++, team, def, star, r, c, fr: r, fc: c, moving: false, moveProg: 1,
      maxHp: def.hp * STAR_HP[star] * sc, ad: def.ad * STAR_AD[star] * sc, as: def.as,
      range: def.range, armor: def.armor, mr: def.mr,
      maxMana: def.mana || 0, mana: def.startMana || 0,
      shield: 0, shieldT: 0, stunT: 0, atkCd: 0.15 + this.rng() * 0.35,
      target: null, alive: true, dodge: 0, lifesteal: 0, dr: 0, amp: 0, crit: 0.05,
      dmgDealt: 0, assassin: !!(def.traits && def.traits.includes('assassin')), lunge: 0,
    };
    if (def.traits) {
      const tc = this.traits[team];
      for (const t of def.traits) {
        const tier = traitTier(t, tc[t] || 0);
        if (!tier) continue;
        const fx = TRAIT_FX[t];
        if (fx.hp) u.maxHp += fx.hp[tier];
        if (fx.dodge) u.dodge = fx.dodge[tier];
        if (fx.lifesteal) u.lifesteal = fx.lifesteal[tier];
        if (fx.dr) u.dr = fx.dr[tier];
        if (fx.as) u.as *= 1 + fx.as[tier];
        if (fx.amp) u.amp = fx.amp[tier];
        if (fx.crit) u.crit += fx.crit[tier];
      }
    }
    // 아이템
    u.items = (spec.items || []).slice();
    u.fx = {};
    u.hasteT = 0; u.burnT = 2; u.angelT = 3; u.rageN = 0; u.grailUsed = false;
    let asBonus = 0;
    for (const id of u.items) {
      const it = ITEMS[id];
      if (!it) continue;
      const st = it.stats || {};
      u.ad += st.ad || 0;
      asBonus += st.as || 0;
      u.amp += st.amp || 0;
      u.armor += st.armor || 0;
      u.mr += st.mr || 0;
      if (u.maxMana > 0) u.mana += st.mana || 0;
      if (it.fx) u.fx[it.fx] = (u.fx[it.fx] || 0) + 1;
    }
    u.as *= 1 + asBonus;
    u.baseAs = u.as;
    if (u.fx.range) u.range += u.fx.range;
    if (u.fx.vamp) u.lifesteal += 0.2 * u.fx.vamp;
    if (u.maxMana > 0) u.mana = Math.min(u.maxMana, u.mana);
    u.hp = u.maxHp;
    this.units.push(u);
    this.byId[u.uid] = u;
    this.occ[r * COLS + c] = u;
  }

  enemiesOf(u) { return this.units.filter(e => e.alive && e.team !== u.team); }
  alliesOf(u) { return this.units.filter(e => e.alive && e.team === u.team); }

  place(u, r, c) {
    this.occ[u.r * COLS + u.c] = null;
    u.r = r; u.c = c; u.fr = r; u.fc = c;
    u.moving = false; u.moveProg = 1;
    this.occ[r * COLS + c] = u;
  }

  emptyNeighborOf(t, from) {
    let best = null, bd = Infinity;
    for (const [nr, nc] of hexNeighbors(t.r, t.c)) {
      if (this.occ[nr * COLS + nc]) continue;
      const d = from ? hexDist(nr, nc, from.r, from.c) : 0;
      // 암살자/사신은 대상의 "뒤쪽" 칸을 선호
      const score = -d;
      if (score < bd) { bd = score; best = [nr, nc]; }
    }
    return best;
  }

  doLeaps() {
    for (const u of this.units) {
      if (!u.alive || !u.assassin) continue;
      const enemies = this.enemiesOf(u);
      if (!enemies.length) continue;
      let far = null, fd = -1;
      for (const e of enemies) {
        const d = hexDist(u.r, u.c, e.r, e.c);
        if (d > fd || (d === fd && e.uid < far.uid)) { fd = d; far = e; }
      }
      const cell = this.emptyNeighborOf(far, u);
      if (!cell) continue;
      this.ev({ type: 'puff', r: u.r, c: u.c });
      this.place(u, cell[0], cell[1]);
      u.target = far;
      this.ev({ type: 'puff', r: u.r, c: u.c });
    }
  }

  step(dt = TICK) {
    if (this.over) return;
    if (!this.started) {
      this.started = true;
      for (const u of this.units) if (u.fx.guard) this.giveShield(u, u.maxHp * 0.25 * u.fx.guard, 8);
      this.doLeaps();
      this.checkEnd();
      if (this.over) return;
    }
    this.time += dt;
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const p = this.pending[i];
      if (p.at <= this.time) { this.pending.splice(i, 1); p.fn(); }
    }
    for (const u of this.units) {
      if (!u.alive) continue;
      if (u.shieldT > 0) { u.shieldT -= dt; if (u.shieldT <= 0) u.shield = 0; }
      if (u.lunge > 0) u.lunge = Math.max(0, u.lunge - dt);
      if (u.hasteT > 0) u.hasteT -= dt;
      u.atkCd -= dt;
      this.tickItems(u, dt);
      if (!u.alive) continue;
      if (u.moving) {
        u.moveProg += dt / MOVE_TIME;
        if (u.moveProg >= 1) { u.moveProg = 1; u.moving = false; u.fr = u.r; u.fc = u.c; } else continue;
      }
      if (u.stunT > 0) { u.stunT -= dt; continue; }
      const t = this.pickTarget(u);
      if (!t) continue;
      const d = hexDist(u.r, u.c, t.r, t.c);
      if (d <= u.range) {
        if (u.maxMana > 0 && u.mana >= u.maxMana) {
          u.mana = 0;
          this.cast(u, t);
          if (u.fx.manaReturn) u.mana = Math.min(u.maxMana - 1, 20 * u.fx.manaReturn);
          if (u.fx.haste) u.hasteT = 3;
          u.atkCd = Math.max(u.atkCd, 0.3);
        } else if (u.atkCd <= 0) {
          this.attack(u, t);
          u.atkCd = 1 / (u.as * (u.hasteT > 0 ? 1 + 0.5 * u.fx.haste : 1));
        }
      } else {
        this.moveToward(u, t);
      }
    }
    this.checkEnd();
    if (!this.over && this.time >= TIME_LIMIT) { this.over = true; this.winner = -1; }
  }

  checkEnd() {
    let a = 0, b = 0;
    for (const u of this.units) if (u.alive) { if (u.team === 0) a++; else b++; }
    if (a === 0 || b === 0) {
      this.over = true;
      this.winner = a === 0 && b === 0 ? -1 : (a === 0 ? 1 : 0);
    }
  }

  runToEnd() {
    let guard = 0;
    while (!this.over && guard++ < 5000) this.step(TICK);
    if (!this.over) { this.over = true; this.winner = -1; }
    return this.result();
  }

  result() {
    return {
      winner: this.winner,
      survivors: [this.units.filter(u => u.alive && u.team === 0), this.units.filter(u => u.alive && u.team === 1)],
    };
  }

  pickTarget(u) {
    const t = u.target;
    if (t && t.alive && hexDist(u.r, u.c, t.r, t.c) <= u.range) return t;
    let best = null, bd = Infinity;
    for (const e of this.units) {
      if (!e.alive || e.team === u.team) continue;
      const d = hexDist(u.r, u.c, e.r, e.c);
      if (d < bd || (d === bd && e.uid < best.uid)) { bd = d; best = e; }
    }
    u.target = best;
    return best;
  }

  moveToward(u, t) {
    const step = this.findStep(u, t);
    if (!step) return;
    this.occ[u.r * COLS + u.c] = null;
    u.fr = u.r; u.fc = u.c;
    u.r = step[0]; u.c = step[1];
    this.occ[u.r * COLS + u.c] = u;
    u.moving = true; u.moveProg = 0;
  }

  findStep(u, t) {
    const N = ROWS * COLS;
    const start = u.r * COLS + u.c;
    const prev = new Int16Array(N).fill(-1);
    prev[start] = start;
    const q = [start];
    let goal = -1;
    for (let qi = 0; qi < q.length; qi++) {
      const cur = q[qi];
      const r = (cur / COLS) | 0, c = cur % COLS;
      if (cur !== start && hexDist(r, c, t.r, t.c) <= u.range) { goal = cur; break; }
      for (const [nr, nc] of hexNeighbors(r, c)) {
        const ni = nr * COLS + nc;
        if (prev[ni] !== -1 || this.occ[ni]) continue;
        prev[ni] = cur;
        q.push(ni);
      }
    }
    if (goal < 0) {
      // 경로가 막혔다면 조금이라도 가까워지는 칸으로
      let best = null, bd = hexDist(u.r, u.c, t.r, t.c);
      for (const [nr, nc] of hexNeighbors(u.r, u.c)) {
        if (this.occ[nr * COLS + nc]) continue;
        const d = hexDist(nr, nc, t.r, t.c);
        if (d < bd) { bd = d; best = [nr, nc]; }
      }
      return best;
    }
    let cur = goal;
    while (prev[cur] !== start) cur = prev[cur];
    return [(cur / COLS) | 0, cur % COLS];
  }

  // 원거리면 투사체를 날리고 도착 시 효과 적용
  shoot(u, t, color, fn) {
    const d = hexDist(u.r, u.c, t.r, t.c);
    if (d <= 1) { fn(); return; }
    const dur = 0.12 + d * 0.04;
    this.ev({ type: 'proj', from: u.uid, to: t.uid, color, dur });
    this.pending.push({ at: this.time + dur, fn: () => { if (t.alive) fn(); } });
  }

  attack(u, t) {
    u.lunge = 0.15;
    const crit = this.rng() < u.crit;
    const dmg = u.ad * (crit ? 1.5 : 1);
    if (u.maxMana > 0) u.mana = Math.min(u.maxMana, u.mana + 10 + 5 * (u.fx.manaHit || 0));
    if (u.fx.rage && u.rageN < 10) { u.rageN++; u.as += u.baseAs * 0.06 * u.fx.rage; }
    this.shoot(u, t, u.team === 0 ? '#ffe08a' : '#ff9a9a', () => {
      this.damage(u, t, dmg, 'phys', { attack: true, crit });
      if (u.fx.onHit && t.alive && u.alive) this.damage(u, t, 50 * u.fx.onHit, 'magic');
    });
  }

  // 시간에 따라 발동하는 아이템 효과
  tickItems(u, dt) {
    if (u.fx.burn) {
      u.burnT -= dt;
      if (u.burnT <= 0) {
        u.burnT = 2;
        const near = this.enemiesNear(u.team, u.r, u.c, 1);
        if (near.length) this.ev({ type: 'aoe', r: u.r, c: u.c, radius: 1, color: '#ff7a2f' });
        for (const e of near) this.damage(u, e, 60 * u.fx.burn, 'magic');
      }
    }
    if (u.fx.angel) {
      u.angelT -= dt;
      if (u.angelT <= 0) { u.angelT = 3; u.amp += 0.12 * u.fx.angel; }
    }
  }

  damage(src, tgt, amount, type, opts = {}) {
    if (!tgt.alive) return 0;
    if (opts.attack && tgt.dodge > 0 && this.rng() < tgt.dodge) {
      this.ev({ type: 'text', uid: tgt.uid, text: '회피', color: '#b7f7c6', size: 0.8 });
      return 0;
    }
    let dmg = amount;
    if (type === 'phys') dmg *= 100 / (100 + tgt.armor);
    else if (type === 'magic') dmg *= 100 / (100 + tgt.mr);
    dmg *= 1 - tgt.dr;
    const absorbed = Math.min(tgt.shield, dmg);
    tgt.shield -= absorbed;
    tgt.hp -= dmg - absorbed;
    if (tgt.maxMana > 0) tgt.mana = Math.min(tgt.maxMana, tgt.mana + Math.min(20, amount * 0.01 + dmg * 0.06));
    src.dmgDealt += dmg;
    if (src.lifesteal > 0 && src.alive) src.hp = Math.min(src.maxHp, src.hp + dmg * src.lifesteal);
    this.ev({
      type: 'text', kind: type, crit: !!opts.crit, uid: tgt.uid, text: String(Math.round(dmg)) + (opts.crit ? '!' : ''),
      color: type === 'magic' ? '#c9a7ff' : (opts.crit ? '#ffd23f' : '#ffffff'), size: opts.crit ? 1.15 : 0.85,
    });
    if (tgt.hp <= 0) { this.kill(tgt); return dmg; }
    if (tgt.fx.grail && !tgt.grailUsed && tgt.hp < tgt.maxHp * 0.4) {
      tgt.grailUsed = true;
      this.heal(tgt, tgt.maxHp * 0.35);
      this.ev({ type: 'ring', uid: tgt.uid, color: '#ffd76a' });
    }
    if (opts.attack && tgt.fx.thorns && src.alive) this.damage(tgt, src, 30 * tgt.fx.thorns, 'magic');
    return dmg;
  }

  kill(u) {
    u.hp = 0;
    u.alive = false;
    if (this.occ[u.r * COLS + u.c] === u) this.occ[u.r * COLS + u.c] = null;
    this.ev({ type: 'death', uid: u.uid });
  }

  heal(u, amt) {
    if (!u.alive) return;
    u.hp = Math.min(u.maxHp, u.hp + amt);
    this.ev({ type: 'text', kind: 'heal', uid: u.uid, text: '+' + Math.round(amt), color: '#6ee787', size: 0.9 });
  }

  giveShield(u, amt, dur) {
    u.shield = Math.max(u.shield, amt);
    u.shieldT = Math.max(u.shieldT, dur);
    this.ev({ type: 'ring', uid: u.uid, color: '#e8f1ff' });
  }

  stun(u, sec) {
    if (!u.alive) return;
    u.stunT = Math.max(u.stunT, sec);
    u.moving = false; u.moveProg = 1; u.fr = u.r; u.fc = u.c;
    this.ev({ type: 'text', uid: u.uid, text: '기절', color: '#ffe66d', size: 0.75 });
  }

  enemiesNear(team, r, c, radius) {
    return this.units.filter(e => e.alive && e.team !== team && hexDist(r, c, e.r, e.c) <= radius);
  }

  cast(u, t) {
    const sk = u.def.skill;
    const v = starVal(sk.vals, u.star) * (1 + u.amp);
    const type = sk.dmgType || 'magic';
    this.ev({ type: 'cast', uid: u.uid, name: sk.name });
    switch (sk.kind) {
      case 'selfShield':
        this.giveShield(u, v, sk.dur);
        break;
      case 'nuke':
        this.shoot(u, t, sk.color, () => {
          this.damage(u, t, v, type);
          if (sk.stun) this.stun(t, starVal(sk.stun, u.star));
        });
        this.ev({ type: 'aoe', r: t.r, c: t.c, radius: 0, color: sk.color });
        break;
      case 'spin':
        this.ev({ type: 'aoe', r: u.r, c: u.c, radius: 1, color: sk.color });
        for (const e of this.enemiesNear(u.team, u.r, u.c, 1)) this.damage(u, e, v, type);
        break;
      case 'multi': {
        const targets = this.enemiesOf(u)
          .sort((a, b) => hexDist(u.r, u.c, a.r, a.c) - hexDist(u.r, u.c, b.r, b.c) || a.uid - b.uid)
          .slice(0, sk.count);
        for (const e of targets) this.shoot(u, e, sk.color, () => this.damage(u, e, v, 'phys'));
        break;
      }
      case 'heal': {
        const allies = this.alliesOf(u).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp);
        if (allies[0]) { this.heal(allies[0], v); this.ev({ type: 'ring', uid: allies[0].uid, color: '#9cf6b0' }); }
        break;
      }
      case 'aoe': {
        const cr = t.r, cc = t.c;
        this.shoot(u, t, sk.color, () => {
          this.ev({ type: 'aoe', r: cr, c: cc, radius: sk.radius, color: sk.color });
          for (const e of this.enemiesNear(u.team, cr, cc, sk.radius)) {
            this.damage(u, e, v, type);
            if (sk.stun && e.alive) this.stun(e, starVal(sk.stun, u.star));
          }
        });
        break;
      }
      case 'groupShield':
        for (const a of this.alliesOf(u)) if (hexDist(u.r, u.c, a.r, a.c) <= sk.radius) this.giveShield(a, v, sk.dur);
        this.ev({ type: 'aoe', r: u.r, c: u.c, radius: sk.radius, color: '#9be36b' });
        break;
      case 'execute': {
        const victim = this.enemiesOf(u).sort((a, b) => a.hp - b.hp || a.uid - b.uid)[0];
        if (!victim) break;
        const cell = this.emptyNeighborOf(victim, null);
        if (cell && hexDist(u.r, u.c, victim.r, victim.c) > 1) {
          this.ev({ type: 'puff', r: u.r, c: u.c });
          this.place(u, cell[0], cell[1]);
          this.ev({ type: 'puff', r: u.r, c: u.c });
        }
        u.target = victim;
        this.ev({ type: 'aoe', r: victim.r, c: victim.c, radius: 0, color: sk.color });
        this.damage(u, victim, v, 'magic');
        break;
      }
    }
  }
}
