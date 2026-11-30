'use strict';
// ───────── DOM UI + 메인 루프 ─────────

const $ = id => document.getElementById(id);

function traitChips(def) {
  return def.traits.map(t => `<span class="chip">${TRAITS[t].icon} ${TRAITS[t].name}</span>`).join('');
}

class UI {
  constructor() {
    this.speed = 1;
    this.resultTimer = 0;
    this.endTimer = 0;
    this.infoUnit = null;
    this.newGame();
    this.view = new BoardView($('board'), this);
    this.bind();
    this.last = performance.now();
    requestAnimationFrame(t => this.loop(t));
    this.showStart();
  }

  newGame() {
    this.game = new Game((Math.random() * 1e9) | 0);
    this.game.listeners.push((type) => this.onGameEvent(type));
    this.started = false;
    if (this.view) this.view.clearFx();
  }

  bind() {
    $('readyBtn').onclick = () => { if (this.game.phase === 'planning') this.game.startCombat(); };
    $('speedBtn').onclick = () => { this.speed = this.speed === 1 ? 2 : this.speed === 2 ? 4 : 1; $('speedBtn').textContent = this.speed + 'x'; };
    $('helpBtn').onclick = () => this.showHelp();
    $('xpBtn').onclick = () => {
      if (this.game.phase !== 'planning') return;
      if (!this.game.buyXp(this.game.human)) this.toast(this.game.human.level >= MAX_LEVEL ? '최대 레벨입니다' : '골드가 부족합니다');
      this.refresh();
    };
    $('rerollBtn').onclick = () => {
      if (this.game.phase !== 'planning') return;
      if (!this.game.reroll(this.game.human)) this.toast('골드가 부족합니다');
      this.refresh();
    };
    document.addEventListener('keydown', e => {
      if (e.target.tagName === 'INPUT') return;
      if (e.key === 'd' || e.key === 'D') $('rerollBtn').click();
      else if (e.key === 'f' || e.key === 'F') $('xpBtn').click();
      else if (e.key === ' ') { e.preventDefault(); $('readyBtn').click(); }
    });
    window.addEventListener('resize', () => this.view.resize());
  }

  onGameEvent(type) {
    if (type === 'round') {
      this.view.clearFx();
      this.hideBanner();
      const m = this.game.humanMatch;
      if (m && m.pve) this.banner(`라운드 ${this.game.round} · 몬스터: ${m.pve.name}`, 'info', 1.6);
      else if (m) this.banner(`라운드 ${this.game.round} · 상대: ${m.ghost && m.a === this.game.human ? m.b.name + '의 환영' : m.b.name}`, 'info', 1.6);
    } else if (type === 'combat') {
      this.hideInfo();
      this.view.clearFx();
    } else if (type === 'result') {
      const r = this.game.human.lastResult;
      if (r) {
        if (r.won) this.banner(this.game.humanMatch && this.game.humanMatch.pve ? '승리! 전리품 💰+3' : '승리! 💰+1', 'win');
        else this.banner(`패배… ❤️ -${r.dmg}`, 'lose');
      }
      this.resultTimer = 2.2;
    } else if (type === 'over') {
      this.showGameOver();
    }
    this.refresh();
  }

  loop(now) {
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    const g = this.game;
    if (this.started) {
      if (g.phase === 'planning') {
        g.timer -= dt;
        if (g.timer <= 0) g.startCombat();
      } else if (g.phase === 'combat') {
        const b = g.battle;
        if (!b) g.finishCombat();
        else if (!b.over) {
          this.acc = (this.acc || 0) + dt * this.speed;
          while (this.acc >= TICK && !b.over) { b.step(TICK); this.acc -= TICK; }
          this.view.consume(b);
          this.endTimer = 1.0;
        } else {
          this.view.consume(b);
          this.endTimer -= dt * this.speed;
          if (this.endTimer <= 0) g.finishCombat();
        }
        this.infoTick = (this.infoTick || 0) + dt;
        if (this.infoUnit && this.infoUnit.uid && this.infoTick > 0.25) { this.infoTick = 0; this.showBattleInfo(this.infoUnit); }
      } else if (g.phase === 'result') {
        this.resultTimer -= dt;
        if (this.resultTimer <= 0) g.nextRound();
      }
    }
    this.view.draw(dt * (g.phase === 'combat' ? this.speed : 1));
    this.updateHud();
    requestAnimationFrame(t => this.loop(t));
  }

  // ───── HUD ─────
  updateHud() {
    const g = this.game, p = g.human;
    $('roundLabel').textContent = `라운드 ${g.round}`;
    const phaseText = { planning: '준비', combat: '전투', result: '결과', over: '종료' }[g.phase];
    $('phaseLabel').textContent = phaseText;
    $('phaseLabel').className = 'phase ' + g.phase;
    $('hpVal').textContent = Math.max(0, p.hp);
    $('goldVal').textContent = p.gold;
    $('lvVal').textContent = p.level;
    $('xpVal').textContent = p.level >= MAX_LEVEL ? 'MAX' : `${p.xp}/${XP_TO_LEVEL[p.level]}`;
    $('timer').textContent = g.phase === 'planning' ? Math.ceil(Math.max(0, g.timer)) : '';
    $('readyBtn').disabled = g.phase !== 'planning';
  }

  refresh() {
    this.renderShop();
    this.renderTraits();
    this.renderPlayers();
    if (this.infoUnit && !this.infoUnit.uid) {
      if (this.game.human.units.includes(this.infoUnit)) this.showUnitInfo(this.infoUnit);
      else this.hideInfo();
    }
  }

  renderShop() {
    const g = this.game, p = g.human;
    const planning = g.phase === 'planning';
    const wrap = $('shopCards');
    wrap.innerHTML = '';
    const inc = g.income(p);
    $('incomeInfo').textContent = `이자 +${inc.interest}` + (inc.streak ? ` · ${p.streak > 0 ? '연승' : '연패'} +${inc.streak}` : '');
    p.shop.forEach((id, slot) => {
      const el = document.createElement('button');
      el.className = 'card';
      if (!id) { el.classList.add('empty'); el.disabled = true; wrap.appendChild(el); return; }
      const def = UNIT_MAP[id];
      const owned = p.units.filter(u => u.defId === id).length;
      el.style.setProperty('--cost', COST_COLORS[def.cost]);
      el.innerHTML = `<span class="emoji">${def.emoji}</span><span class="nm">${def.name}</span><span class="tr">${def.traits.map(t => TRAITS[t].icon + TRAITS[t].name).join(' ')}</span><span class="cost">💰${def.cost}</span>${owned ? `<span class="owned">보유 ${owned}</span>` : ''}`;
      const ok = g.canBuy(p, slot).ok;
      if (!ok || !planning) el.classList.add('dim');
      el.onclick = () => {
        if (!planning) { this.toast('준비 단계에서만 구매할 수 있습니다'); return; }
        const res = g.buy(p, slot);
        if (!res.ok) { if (res.reason) this.toast(res.reason); return; }
        if (res.merged && res.merged.length) {
          const m = res.merged[res.merged.length - 1];
          this.toast(`${DEF(m.defId).name} ${'★'.repeat(m.star)} 승급!`);
        }
        this.refresh();
      };
      wrap.appendChild(el);
    });
    $('xpBtn').disabled = !planning || p.gold < XP_COST || p.level >= MAX_LEVEL;
    $('rerollBtn').disabled = !planning || p.gold < REROLL_COST;
  }

  renderTraits() {
    const counts = this.game.human.traitCounts();
    const keys = Object.keys(counts).sort((a, b) => traitTier(b, counts[b]) - traitTier(a, counts[a]) || counts[b] - counts[a]);
    const wrap = $('traits');
    if (!keys.length) { wrap.innerHTML = '<div class="muted small">유닛을 배치하면 시너지가 표시됩니다</div>'; return; }
    wrap.innerHTML = '';
    for (const k of keys) {
      const T = TRAITS[k], n = counts[k], tier = traitTier(k, n);
      const next = T.tiers.find(x => x > n);
      const el = document.createElement('div');
      el.className = 'trait' + (tier ? ' on t' + tier : '');
      el.innerHTML = `<span class="ti">${T.icon}</span><span class="tn">${T.name}</span><span class="tc">${n}${next ? ' / ' + next : ''}</span><span class="tiers">${T.tiers.map((x, i) => `<i class="${i < tier ? 'a' : ''}">${x}</i>`).join('')}</span>`;
      el.title = T.desc.map((d, i) => `(${T.tiers[i]}) ${d}`).join('\n') + (T.note ? '\n' + T.note : '');
      el.onclick = () => this.toast(`${T.icon} ${T.name}: ` + T.desc.map((d, i) => `(${T.tiers[i]}) ${d}`).join(' · ') + (T.note ? ' — ' + T.note : ''), 4);
      wrap.appendChild(el);
    }
  }

  renderPlayers() {
    const g = this.game;
    const m = g.humanMatch;
    const opp = m && !m.pve ? m.b : null;
    const list = g.players.slice().sort((a, b) => (b.alive - a.alive) || b.hp - a.hp || a.placement - b.placement);
    $('players').innerHTML = list.map(p => `
      <div class="pl${p.isHuman ? ' me' : ''}${p.alive ? '' : ' dead'}${p === opp ? ' opp' : ''}" style="--pc:${p.color}">
        <span class="pn">${p.name}</span>
        <span class="ph">${p.alive ? '❤️' + Math.max(0, p.hp) : '#' + p.placement}</span>
        <span class="pbar"><i style="width:${Math.max(0, p.hp)}%"></i></span>
        <span class="plv">Lv${p.level}${p === opp ? ' · 상대' : ''}</span>
      </div>`).join('');
  }

  // ───── 정보 패널 ─────
  statRows(def, star, live) {
    const hpM = STAR_HP[star], adM = STAR_AD[star];
    const hp = live ? `${Math.round(live.hp)} / ${Math.round(live.maxHp)}` : Math.round(def.hp * hpM);
    const ad = live ? Math.round(live.ad) : Math.round(def.ad * adM);
    const as = live ? live.as.toFixed(2) : def.as.toFixed(2);
    return `<div class="stats">
      <span>❤️ 체력 <b>${hp}</b></span><span>⚔️ 공격력 <b>${ad}</b></span>
      <span>⏱️ 공속 <b>${as}</b></span><span>🎯 사거리 <b>${def.range}</b></span>
      <span>🛡️ 방어력 <b>${def.armor}</b></span><span>✨ 마저 <b>${def.mr}</b></span>
      ${def.mana ? `<span>💧 마나 <b>${live ? Math.round(live.mana) + ' / ' : def.startMana + ' / '}${def.mana}</b></span>` : ''}
    </div>`;
  }

  showDefInfo(def, star, ownUnit, live) {
    const el = $('info');
    const isUnit = !!def.cost;
    el.innerHTML = `
      <button class="x" aria-label="닫기">✕</button>
      <div class="ih" style="--cost:${isUnit ? COST_COLORS[def.cost] : '#c0504d'}">
        <span class="emoji">${def.emoji}</span>
        <div><div class="iname">${def.name} <span class="stars">${isUnit ? '★'.repeat(star) : ''}</span></div>
        <div>${isUnit ? traitChips(def) + ` <span class="chip">💰${def.cost}</span>` : '<span class="chip">몬스터</span>'}</div></div>
      </div>
      ${this.statRows(def, star, live)}
      ${def.skill ? `<div class="skill"><b>${def.skill.name}</b> — ${skillDesc(def)}</div>` : ''}
      ${ownUnit && this.game.phase === 'planning' ? `<button class="sell">판매 (💰${unitValue(ownUnit)})</button>` : ''}`;
    el.classList.remove('hidden');
    el.querySelector('.x').onclick = () => this.hideInfo();
    const sb = el.querySelector('.sell');
    if (sb) sb.onclick = () => this.sellUnit(ownUnit);
  }

  showUnitInfo(u) { this.infoUnit = u; this.showDefInfo(DEF(u.defId), u.star, u); }
  showBattleInfo(bu) {
    if (!bu.alive) { this.hideInfo(); return; }
    this.infoUnit = bu;
    this.showDefInfo(bu.def, bu.star, null, bu);
  }
  hideInfo() { this.infoUnit = null; $('info').classList.add('hidden'); }

  sellUnit(u) {
    if (this.game.phase !== 'planning') return;
    const v = unitValue(u);
    this.game.sell(this.game.human, u);
    this.toast(`${DEF(u.defId).name} 판매 +💰${v}`);
    this.hideInfo();
    this.refresh();
  }

  overShop(cx, cy) {
    const r = $('shop').getBoundingClientRect();
    return cx >= r.left && cx <= r.right && cy >= r.top && cy <= r.bottom;
  }

  setSellHint(unit, dragging) {
    const z = $('sellZone');
    $('shop').classList.toggle('dragging', !!dragging || !!unit);
    $('shop').classList.toggle('sell-hover', !!unit);
    z.textContent = unit ? `놓으면 판매 +💰${unitValue(unit)}` : '여기로 끌어와 판매';
    if (!dragging && !unit) $('shop').classList.remove('dragging');
  }

  // ───── 알림 ─────
  toast(msg, sec = 2) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(this._tt);
    this._tt = setTimeout(() => t.classList.remove('show'), sec * 1000);
  }

  banner(text, kind, sec) {
    const b = $('banner');
    b.textContent = text;
    b.className = 'banner ' + kind;
    clearTimeout(this._bt);
    if (sec) this._bt = setTimeout(() => this.hideBanner(), sec * 1000);
  }
  hideBanner() { $('banner').className = 'banner hidden'; }

  modal(html) {
    const m = $('modal');
    m.innerHTML = `<div class="box">${html}</div>`;
    m.classList.remove('hidden');
    return m;
  }
  closeModal() { $('modal').classList.add('hidden'); }

  showStart() {
    const m = this.modal(`
      <h1>⚔️ 용병 전장</h1>
      <p class="lead">용병을 모집하고, 배치하고, 자동 전투로 마지막까지 살아남으세요.</p>
      <ul class="rules">
        <li>상점에서 용병을 사서 <b>육각 전장</b>에 끌어다 놓으세요.</li>
        <li>같은 용병 3명이 모이면 <b>★ 승급</b>합니다.</li>
        <li>같은 시너지를 가진 용병을 모으면 <b>시너지 효과</b>가 켜집니다.</li>
        <li>10골드마다 이자 +1. 레벨이 오르면 더 많이 배치할 수 있어요.</li>
        <li>8명 중 마지막 1인이 되면 승리!</li>
      </ul>
      <button class="primary" id="startBtn">시작하기</button>`);
    m.querySelector('#startBtn').onclick = () => {
      this.closeModal();
      this.started = true;
      this.game.start();
    };
  }

  showHelp() {
    const traits = Object.entries(TRAITS).map(([, T]) => `<div class="hrow"><b>${T.icon} ${T.name}</b> ${T.desc.map((d, i) => `(${T.tiers[i]}) ${d}`).join(' · ')}${T.note ? ' — ' + T.note : ''}</div>`).join('');
    const units = [1, 2, 3, 4].map(c => `<div class="hcost" style="--cost:${COST_COLORS[c]}"><b>💰${c}</b> ${UNITS.filter(u => u.cost === c).map(u => `${u.emoji} ${u.name}`).join(', ')}</div>`).join('');
    const m = this.modal(`
      <h2>도움말</h2>
      <p class="small">드래그: 배치/교환 · 상점으로 끌기: 판매 · 탭: 정보 보기<br>단축키: <kbd>D</kbd> 새로고침 · <kbd>F</kbd> 경험치 · <kbd>Space</kbd> 전투 시작</p>
      <h3>시너지</h3>${traits}
      <h3>용병</h3>${units}
      <p class="small muted">라운드 1~3, 9, 15, 21은 몬스터 라운드입니다. 패배하면 남은 적 유닛 수와 라운드에 비례한 피해를 받습니다.</p>
      <button class="primary" id="closeHelp">닫기</button>`);
    m.querySelector('#closeHelp').onclick = () => this.closeModal();
  }

  showGameOver() {
    const p = this.game.human;
    const win = p.placement === 1;
    const m = this.modal(`
      <h1>${win ? '🏆 우승!' : '게임 종료'}</h1>
      <p class="lead">최종 순위 <b class="big">#${p.placement}</b> / 8</p>
      <p class="muted">라운드 ${this.game.round}까지 버텼습니다.</p>
      <button class="primary" id="againBtn">다시 하기</button>`);
    m.querySelector('#againBtn').onclick = () => {
      this.closeModal();
      this.newGame();
      this.started = true;
      this.game.start();
      this.refresh();
    };
  }
}

function boot() { window.ui = new UI(); }
if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', boot); else boot();
