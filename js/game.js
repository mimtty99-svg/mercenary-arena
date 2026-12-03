'use strict';
// ───────── 게임 진행: 경제, 상점, 라운드, AI ─────────

const PLANNING_TIME = 30;

let _uidSeq = 1;

class Player {
  constructor(id, name, isHuman) {
    this.id = id;
    this.name = name;
    this.isHuman = isHuman;
    this.color = PLAYER_COLORS[id % PLAYER_COLORS.length];
    this.hp = 100;
    this.gold = 0;
    this.level = 1;
    this.xp = 0;
    this.units = []; // {id, defId, star, loc:'board'|'bench', r, c, i}
    this.shop = [];
    this.streak = 0;
    this.alive = true;
    this.placement = 0;
    this.prefs = [];
    this.lastOpp = null;
    this.lastResult = null;
    this.items = []; // 아직 장착하지 않은 아이템
  }
  board() { return this.units.filter(u => u.loc === 'board'); }
  bench() { return this.units.filter(u => u.loc === 'bench'); }
  boardCount() { return this.board().length; }
  unitAt(loc) {
    if (loc.type === 'board') return this.units.find(u => u.loc === 'board' && u.r === loc.r && u.c === loc.c) || null;
    return this.units.find(u => u.loc === 'bench' && u.i === loc.i) || null;
  }
  freeBenchSlot() {
    const used = new Set(this.bench().map(u => u.i));
    for (let i = 0; i < BENCH_SIZE; i++) if (!used.has(i)) return i;
    return -1;
  }
  specs() { return this.board().map(u => ({ defId: u.defId, star: u.star, r: u.r, c: u.c, items: u.items.slice() })); }
  traitCounts() { return traitCounts(this.board().map(u => u.defId)); }
}

function unitValue(u) { return DEF(u.defId).cost * Math.pow(3, u.star - 1); }
function unitCopies(star) { return Math.pow(3, star - 1); }

class Game {
  constructor(seed = Date.now()) {
    this.rng = mulberry32(seed);
    this.round = 0;
    this.phase = 'planning';
    this.planTime = PLANNING_TIME;
    this.timer = PLANNING_TIME;
    this.pool = {};
    UNITS.forEach(u => { this.pool[u.id] = POOL_SIZE[u.cost]; });
    this.players = [new Player(0, '나', true)];
    const names = AI_NAMES.slice();
    for (let i = 1; i < 8; i++) {
      const p = new Player(i, names.splice(Math.floor(this.rng() * names.length), 1)[0], false);
      const origins = ['dwarf', 'elf', 'undead'], classes = ['knight', 'ranger', 'mage', 'assassin'];
      p.prefs = [origins[Math.floor(this.rng() * 3)], classes[Math.floor(this.rng() * 4)]];
      this.players.push(p);
    }
    this.human = this.players[0];
    this.matches = [];
    this.battle = null;
    this.humanMatch = null;
    this.listeners = [];
    this.log = [];
  }

  emit(type, data) { for (const fn of this.listeners) fn(type, data); }
  alivePlayers() { return this.players.filter(p => p.alive); }
  isPve(round = this.round) { return !!PVE_ROUNDS[round]; }
  rand(n) { return Math.floor(this.rng() * n); }

  // ───── 상점 ─────
  rollShop(p) {
    const odds = SHOP_ODDS[p.level];
    const shop = [];
    for (let s = 0; s < SHOP_SIZE; s++) {
      let roll = this.rng(), cost = 1;
      for (let i = 0; i < 4; i++) { if (roll < odds[i]) { cost = i + 1; break; } roll -= odds[i]; }
      let candidates = UNITS.filter(u => u.cost === cost && this.pool[u.id] > 0);
      if (!candidates.length) candidates = UNITS.filter(u => this.pool[u.id] > 0);
      if (!candidates.length) { shop.push(null); continue; }
      const total = candidates.reduce((a, u) => a + this.pool[u.id], 0);
      let pick = this.rng() * total, chosen = candidates[0];
      for (const u of candidates) { pick -= this.pool[u.id]; if (pick < 0) { chosen = u; break; } }
      shop.push(chosen.id);
    }
    return shop;
  }

  canBuy(p, slot) {
    const id = p.shop[slot];
    if (!id) return { ok: false };
    const def = UNIT_MAP[id];
    if (p.gold < def.cost) return { ok: false, reason: '골드가 부족합니다' };
    if (this.pool[id] <= 0) return { ok: false, reason: '남은 유닛이 없습니다' };
    if (p.freeBenchSlot() < 0) {
      const same = p.units.filter(u => u.defId === id && u.star === 1).length;
      if (same < 2) return { ok: false, reason: '대기석이 가득 찼습니다' };
    }
    return { ok: true };
  }

  buy(p, slot) {
    const chk = this.canBuy(p, slot);
    if (!chk.ok) return chk;
    const id = p.shop[slot];
    p.gold -= UNIT_MAP[id].cost;
    this.pool[id]--;
    p.shop[slot] = null;
    p.units.push({ id: _uidSeq++, defId: id, star: 1, loc: 'bench', i: p.freeBenchSlot(), items: [] });
    const merged = this.merge(p);
    return { ok: true, merged };
  }

  merge(p) {
    const merged = [];
    for (;;) {
      let found = false;
      for (const star of [1, 2]) {
        const groups = {};
        for (const u of p.units) if (u.star === star) (groups[u.defId] = groups[u.defId] || []).push(u);
        for (const id in groups) {
          const g = groups[id];
          if (g.length < 3) continue;
          g.sort((a, b) => (a.loc === 'board' ? 0 : 1) - (b.loc === 'board' ? 0 : 1) || (a.i < 0) - (b.i < 0));
          const [keep, x, y] = g;
          p.units = p.units.filter(u => u !== x && u !== y);
          keep.star++;
          for (const id of [...x.items, ...y.items]) if (!this.tryEquip(keep, id).ok) p.items.push(id);
          if (keep.loc === 'bench' && keep.i < 0) keep.i = p.freeBenchSlot();
          merged.push(keep);
          found = true;
          break;
        }
        if (found) break;
      }
      if (!found) break;
    }
    return merged;
  }

  sell(p, unit) {
    p.units = p.units.filter(u => u !== unit);
    p.items.push(...unit.items);
    p.gold += unitValue(unit);
    this.pool[unit.defId] += unitCopies(unit.star);
  }

  // ───── 아이템 ─────
  // 기본 아이템을 이미 기본 아이템을 가진 유닛에게 주면 완성 아이템으로 조합됩니다.
  tryEquip(unit, id) {
    const it = ITEMS[id];
    if (it.comp) {
      const idx = unit.items.findIndex(x => ITEMS[x].comp);
      if (idx >= 0) {
        const made = combineItems(unit.items[idx], id);
        unit.items[idx] = made;
        return { ok: true, combined: made };
      }
    }
    if (unit.items.length >= MAX_UNIT_ITEMS) return { ok: false, reason: '아이템은 유닛당 최대 3개까지 장착할 수 있습니다' };
    unit.items.push(id);
    return { ok: true };
  }

  equip(p, invIdx, unit) {
    const id = p.items[invIdx];
    if (!id || !p.units.includes(unit)) return { ok: false };
    const res = this.tryEquip(unit, id);
    if (res.ok) p.items.splice(invIdx, 1);
    return res;
  }

  randomComponent() { return COMPONENTS[this.rand(COMPONENTS.length)]; }

  grantLoot(p) {
    const n = PVE_LOOT[this.round] || 0;
    const got = [];
    for (let i = 0; i < n; i++) {
      const id = this.randomComponent();
      p.items.push(id);
      got.push(id);
    }
    p.lastLoot = got;
    return got;
  }

  buyXp(p) {
    if (p.gold < XP_COST || p.level >= MAX_LEVEL) return false;
    p.gold -= XP_COST;
    this.addXp(p, 4);
    return true;
  }

  addXp(p, n) {
    if (p.level >= MAX_LEVEL) return;
    p.xp += n;
    while (p.level < MAX_LEVEL && p.xp >= XP_TO_LEVEL[p.level]) {
      p.xp -= XP_TO_LEVEL[p.level];
      p.level++;
    }
    if (p.level >= MAX_LEVEL) p.xp = 0;
  }

  reroll(p) {
    if (p.gold < REROLL_COST) return false;
    p.gold -= REROLL_COST;
    p.shop = this.rollShop(p);
    return true;
  }

  // 유닛 이동: 빈칸이면 이동, 다른 유닛이 있으면 자리 교환
  moveUnit(p, unit, dest) {
    if (dest.type === 'board' && (dest.r < 0 || dest.r > 3)) return { ok: false };
    const other = p.unitAt(dest);
    if (other === unit) return { ok: true };
    if (!other && dest.type === 'board' && unit.loc === 'bench' && p.boardCount() >= p.level) {
      return { ok: false, reason: `레벨 ${p.level}: 전장에 최대 ${p.level}명까지 배치할 수 있습니다` };
    }
    const from = unit.loc === 'board' ? { type: 'board', r: unit.r, c: unit.c } : { type: 'bench', i: unit.i };
    this.setLoc(unit, dest);
    if (other) this.setLoc(other, from);
    return { ok: true };
  }

  setLoc(u, loc) {
    if (loc.type === 'board') { u.loc = 'board'; u.r = loc.r; u.c = loc.c; delete u.i; }
    else { u.loc = 'bench'; u.i = loc.i; delete u.r; delete u.c; }
  }

  // ───── 라운드 진행 ─────
  start() { this.startRound(); }

  income(p) {
    const base = this.round <= 2 ? 3 : 5;
    const interest = Math.min(5, Math.floor(p.gold / 10));
    const s = Math.abs(p.streak);
    const streak = s >= 5 ? 3 : s >= 4 ? 2 : s >= 2 ? 1 : 0;
    return { base, interest, streak, total: base + interest + streak };
  }

  startRound() {
    this.round++;
    for (const p of this.alivePlayers()) {
      if (this.round > 1) {
        p.gold += this.income(p).total;
        this.addXp(p, 2);
      } else {
        p.gold = 3;
      }
      p.shop = this.rollShop(p);
    }
    this.makeMatches();
    if (CAROUSEL_ROUNDS[this.round]) {
      this.setupCarousel();
      this.phase = 'carousel';
      this.emit('carousel');
      return;
    }
    this.beginPlanning();
  }

  beginPlanning() {
    this.carousel = null;
    for (const p of this.alivePlayers()) if (!p.isHuman) this.aiPlan(p);
    this.phase = 'planning';
    this.timer = this.round === 1 ? Math.min(20, this.planTime) : this.planTime;
    this.emit('round');
  }

  // ───── 캐러셀(공유 선택) ─────
  setupCarousel() {
    const [lo, hi] = CAROUSEL_ROUNDS[this.round];
    const alive = this.alivePlayers();
    const count = Math.min(9, alive.length + 1);
    const options = [];
    const reserved = {};
    for (let k = 0; k < count; k++) {
      const cost = lo + this.rand(hi - lo + 1);
      let cands = UNITS.filter(u => u.cost === cost && this.pool[u.id] - (reserved[u.id] || 0) > 0);
      if (!cands.length) cands = UNITS.filter(u => u.cost >= lo && this.pool[u.id] - (reserved[u.id] || 0) > 0);
      if (!cands.length) break;
      const def = cands[this.rand(cands.length)];
      reserved[def.id] = (reserved[def.id] || 0) + 1;
      options.push({ defId: def.id, item: this.randomComponent(), takenBy: null });
    }
    // 체력이 낮은 사람이 먼저, 같으면 무작위
    const order = alive.map(p => ({ p, k: p.hp + this.rng() * 0.5 })).sort((a, b) => a.k - b.k).map(x => x.p);
    this.carousel = { options, order, turn: 0 };
  }

  carouselPicker() {
    const c = this.carousel;
    return c && c.turn < c.order.length ? c.order[c.turn] : null;
  }

  carouselPick(p, idx) {
    const c = this.carousel;
    if (!c || this.carouselPicker() !== p) return { ok: false };
    const opt = c.options[idx];
    if (!opt || opt.takenBy) return { ok: false };
    opt.takenBy = p;
    const res = this.giveUnit(p, opt.defId, [opt.item]);
    c.turn++;
    return { ok: true, opt, ...res };
  }

  carouselAiChoice(p) {
    const c = this.carousel;
    let best = -1, bs = -Infinity;
    c.options.forEach((o, i) => {
      if (o.takenBy) return;
      const lone = p.units.some(u => u.items.some(x => ITEMS[x].comp)) || p.items.length;
      const sc = this.aiScore(p, UNIT_MAP[o.defId]) + (lone ? 0.5 : 0) + this.rng() * 0.8;
      if (sc > bs) { bs = sc; best = i; }
    });
    return best;
  }

  // 시간 초과 시 사람 대신 고르기: 가장 비싼 유닛
  carouselDefaultChoice() {
    const c = this.carousel;
    let best = -1;
    c.options.forEach((o, i) => {
      if (o.takenBy) return;
      if (best < 0 || UNIT_MAP[o.defId].cost > UNIT_MAP[c.options[best].defId].cost) best = i;
    });
    return best;
  }

  carouselDone() { return !this.carouselPicker(); }

  endCarousel() {
    if (this.phase !== 'carousel') return;
    this.beginPlanning();
  }

  // 헤드리스 시뮬레이션용
  autoCarousel() {
    while (this.phase === 'carousel' && !this.carouselDone()) {
      const p = this.carouselPicker();
      this.carouselPick(p, p.isHuman ? this.carouselDefaultChoice() : this.carouselAiChoice(p));
    }
    this.endCarousel();
  }

  // 대기석에 유닛 추가. 자리가 없으면 골드와 아이템으로 바꿔 줌
  giveUnit(p, defId, items) {
    if (this.pool[defId] > 0) this.pool[defId]--;
    const u = { id: _uidSeq++, defId, star: 1, loc: 'bench', i: p.freeBenchSlot(), items: items.slice() };
    p.units.push(u);
    const merged = this.merge(p);
    if (p.units.includes(u) && u.loc === 'bench' && u.i < 0) {
      p.units = p.units.filter(x => x !== u);
      p.gold += UNIT_MAP[defId].cost;
      p.items.push(...u.items);
      this.pool[defId]++;
      return { converted: true, merged };
    }
    return { converted: false, merged };
  }

  makeMatches() {
    this.matches = [];
    const alive = this.alivePlayers();
    if (this.isPve()) {
      for (const p of alive) this.matches.push({ a: p, b: null, pve: PVE_ROUNDS[this.round] });
    } else {
      let order;
      for (let tries = 0; tries < 8; tries++) {
        order = alive.slice();
        for (let i = order.length - 1; i > 0; i--) { const j = this.rand(i + 1); [order[i], order[j]] = [order[j], order[i]]; }
        let repeat = false;
        for (let i = 0; i + 1 < order.length; i += 2) if (order[i].lastOpp === order[i + 1].id && alive.length > 2) repeat = true;
        if (!repeat) break;
      }
      for (let i = 0; i + 1 < order.length; i += 2) this.matches.push({ a: order[i], b: order[i + 1] });
      if (order.length % 2 === 1) {
        const solo = order[order.length - 1];
        const others = alive.filter(p => p !== solo);
        this.matches.push({ a: solo, b: others[this.rand(others.length)], ghost: true });
      }
    }
    // 사람이 항상 아래쪽(팀 0)에 오도록
    for (const m of this.matches) {
      if (m.b === this.human && !m.ghost) { const t = m.a; m.a = m.b; m.b = t; }
    }
    this.humanMatch = this.matches.find(m => m.a === this.human || (m.b === this.human && !m.ghost)) || null;
  }

  opponentSpecs(m) {
    if (m.pve) return m.pve.units.map(u => ({ defId: u.defId, star: 1, r: u.r, c: u.c, scale: u.scale || 1 }));
    return m.b.specs();
  }

  autoFill(p) {
    // 전장이 레벨보다 적게 차 있으면 대기석 유닛을 자동 배치
    let bench = p.bench().sort((a, b) => unitValue(b) - unitValue(a));
    while (p.boardCount() < p.level && bench.length) {
      const u = bench.shift();
      const cell = this.freeCellFor(p, u);
      if (!cell) break;
      this.setLoc(u, { type: 'board', r: cell[0], c: cell[1] });
    }
  }

  freeCellFor(p, u) {
    const def = DEF(u.defId);
    const front = def.range <= 1 && !def.traits.includes('assassin');
    const rows = front ? [0, 1, 2, 3] : [3, 2, 1, 0];
    const cols = [3, 2, 4, 1, 5, 0, 6];
    for (const r of rows) for (const c of cols) if (!p.unitAt({ type: 'board', r, c })) return [r, c];
    return null;
  }

  startCombat() {
    if (this.phase !== 'planning') return;
    this.autoFill(this.human);
    this.phase = 'combat';
    for (const m of this.matches) {
      const seed = (this.rng() * 1e9) | 0;
      const battle = new Battle(m.a.specs(), this.opponentSpecs(m), seed, m === this.humanMatch);
      m.battle = battle;
      if (m !== this.humanMatch) m.result = battle.runToEnd();
    }
    this.battle = this.humanMatch ? this.humanMatch.battle : null;
    this.emit('combat');
  }

  lossDamage(survivors, pve) {
    const base = pve ? 2 : 2 + Math.floor((this.round - 1) / 4);
    return base + survivors.reduce((s, u) => s + u.star, 0);
  }

  applyResult(p, won, dmg, pve) {
    p.lastResult = { won, dmg };
    p.lastLoot = [];
    if (pve) this.grantLoot(p);
    if (won) {
      if (pve) p.gold += 3;
      else { p.gold += 1; p.streak = p.streak > 0 ? p.streak + 1 : 1; }
    } else {
      p.hp -= dmg;
      if (!pve) p.streak = p.streak < 0 ? p.streak - 1 : -1;
    }
  }

  finishCombat() {
    if (this.phase !== 'combat') return;
    if (this.humanMatch && !this.humanMatch.result) this.humanMatch.result = this.humanMatch.battle.result();
    for (const m of this.matches) {
      const res = m.result;
      const pve = !!m.pve;
      if (res.winner === 0) {
        this.applyResult(m.a, true, 0, pve);
        if (!pve && !m.ghost) this.applyResult(m.b, false, this.lossDamage(res.survivors[0], false), false);
      } else if (res.winner === 1) {
        this.applyResult(m.a, false, this.lossDamage(res.survivors[1], pve), pve);
        if (!pve && !m.ghost) this.applyResult(m.b, true, 0, false);
      } else {
        this.applyResult(m.a, false, this.lossDamage(res.survivors[1], pve), pve);
        if (!pve && !m.ghost) this.applyResult(m.b, false, this.lossDamage(res.survivors[0], false), false);
      }
      if (!pve) { m.a.lastOpp = m.b.id; if (!m.ghost) m.b.lastOpp = m.a.id; }
    }
    // 탈락 처리
    const dead = this.players.filter(p => p.alive && p.hp <= 0).sort((a, b) => b.hp - a.hp);
    const aliveAfter = this.players.filter(p => p.alive && p.hp > 0).length;
    dead.forEach((p, idx) => {
      p.alive = false;
      p.placement = aliveAfter + 1 + idx;
      for (const u of p.units) this.pool[u.defId] += unitCopies(u.star);
      p.units = [];
    });
    if (aliveAfter === 1) {
      const w = this.players.find(p => p.alive);
      w.placement = 1;
    }
    if (aliveAfter === 0 && dead.length) dead[0].placement = 1;
    this.phase = 'result';
    this.emit('result');
  }

  isOver() {
    return !this.human.alive || this.alivePlayers().length <= 1;
  }

  nextRound() {
    if (this.isOver()) { this.phase = 'over'; this.emit('over'); return; }
    this.battle = null;
    this.startRound();
  }

  // 사람이 끝까지 지켜보지 않아도 되는 테스트/관전용
  simulateHumanAsAi() { this.aiPlan(this.human); }

  // ───── AI ─────
  aiScore(p, def) {
    const copies = p.units.filter(u => u.defId === def.id).length;
    const pref = def.traits.filter(t => p.prefs.includes(t)).length;
    const counts = p.traitCounts();
    let synergy = 0;
    for (const t of def.traits) if (counts[t]) synergy += 0.5;
    return copies * 3 + pref * 2 + synergy + def.cost * 0.3;
  }

  aiPlan(p) {
    const want = Math.min(MAX_LEVEL, 2 + Math.floor(this.round / 3) + (p.gold >= 40 ? 1 : 0));
    const reserve = () => (this.round >= 6 ? Math.min(30, 10 * Math.floor(Math.min(p.gold, 50) / 20) + 10) : 0);
    while (p.level < want && p.gold >= XP_COST + Math.min(reserve(), 10)) this.buyXp(p);

    for (let pass = 0; pass < 8; pass++) {
      for (let s = 0; s < SHOP_SIZE; s++) {
        const id = p.shop[s];
        if (!id) continue;
        const def = UNIT_MAP[id];
        const copies = p.units.filter(u => u.defId === id && u.star === 1).length;
        const score = this.aiScore(p, def);
        const needBodies = p.units.length < p.level + 1;
        const afford = p.gold - def.cost >= (copies >= 2 ? 0 : reserve());
        if (!afford) continue;
        if (score < 2.5 && !needBodies) continue;
        if (p.freeBenchSlot() < 0 && copies < 2) {
          // 대기석이 꽉 찼으면 가장 약한 대기 유닛을 팔고 산다
          const weakest = p.bench().sort((a, b) => this.aiKeepScore(p, a) - this.aiKeepScore(p, b))[0];
          if (!weakest || this.aiKeepScore(p, weakest) >= score) continue;
          this.sell(p, weakest);
        }
        this.buy(p, s);
      }
      const rich = p.gold >= 50 + REROLL_COST;
      const weak = p.boardCount() < p.level && p.gold >= 10 && this.round > 3;
      const lowHp = p.hp < 40 && p.gold >= REROLL_COST + 2;
      if ((rich || weak || lowHp) && pass < 7) this.reroll(p); else break;
    }
    this.aiArrange(p);
    this.aiEquip(p);
  }

  // AI: 가장 강한 유닛에게 아이템을 몰아줌. 기본 아이템 2개가 있으면 같은 유닛에게 줘서 조합
  aiEquip(p) {
    const carriers = p.board().sort((a, b) => this.aiKeepScore(p, b) - this.aiKeepScore(p, a));
    if (!carriers.length) return;
    for (let guard = 0; guard < 20 && p.items.length; guard++) {
      const id = p.items[0];
      let target = null;
      if (ITEMS[id].comp) target = carriers.find(u => u.items.some(x => ITEMS[x].comp));
      if (!target) target = carriers.find(u => u.items.length < MAX_UNIT_ITEMS);
      if (!target) break;
      if (!this.equip(p, 0, target).ok) break;
    }
  }

  aiKeepScore(p, u) {
    const def = DEF(u.defId);
    return unitValue(u) * 1.5 + def.traits.filter(t => p.prefs.includes(t)).length * 1.5
      + p.units.filter(x => x.defId === u.defId).length * 1.5;
  }

  aiArrange(p) {
    const sorted = p.units.slice().sort((a, b) => this.aiKeepScore(p, b) - this.aiKeepScore(p, a));
    // 같은 유닛 중복 배치 대신 다양한 시너지 우선
    const boardPick = [], rest = [], seen = new Set();
    for (const u of sorted) {
      if (boardPick.length < p.level && !seen.has(u.defId)) { boardPick.push(u); seen.add(u.defId); } else rest.push(u);
    }
    while (boardPick.length < p.level && rest.length) boardPick.push(rest.shift());
    for (const u of p.units) { u.loc = 'limbo'; }
    const front = boardPick.filter(u => DEF(u.defId).range <= 1 && !DEF(u.defId).traits.includes('assassin'));
    const back = boardPick.filter(u => !front.includes(u));
    const cols = [3, 2, 4, 1, 5, 0, 6];
    front.forEach((u, k) => this.setLoc(u, { type: 'board', r: k < 7 ? 0 : 1, c: cols[k % 7] }));
    back.forEach((u, k) => this.setLoc(u, { type: 'board', r: k < 7 ? 3 : 2, c: cols[k % 7] }));
    let i = 0;
    for (const u of rest) {
      if (i < BENCH_SIZE) this.setLoc(u, { type: 'bench', i: i++ });
      else { u.loc = 'bench'; this.sell(p, u); }
    }
  }
}
