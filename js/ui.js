'use strict';
// ───────── DOM UI + 메인 루프 ─────────

const $ = id => document.getElementById(id);

const DEFAULT_SETTINGS = { sound: true, speed: 1, planTime: 30 };
function loadSettings() {
  const s = { ...DEFAULT_SETTINGS };
  try {
    const raw = JSON.parse(localStorage.getItem('ma_settings') || '{}');
    if (typeof raw.sound === 'boolean') s.sound = raw.sound;
    else if (localStorage.getItem('ma_muted') === '1') s.sound = false;
    if ([1, 2, 4].includes(raw.speed)) s.speed = raw.speed;
    if ([20, 30, 45].includes(raw.planTime)) s.planTime = raw.planTime;
  } catch (e) { /* 기본값 사용 */ }
  return s;
}
function saveSettings(s) { try { localStorage.setItem('ma_settings', JSON.stringify(s)); } catch (e) { /* 무시 */ } }
function loadStats() {
  try {
    const raw = JSON.parse(localStorage.getItem('ma_stats') || '{}');
    return { played: raw.played | 0, wins: raw.wins | 0, top4: raw.top4 | 0, best: raw.best | 0 };
  } catch (e) { return { played: 0, wins: 0, top4: 0, best: 0 }; }
}
function saveStats(st) { try { localStorage.setItem('ma_stats', JSON.stringify(st)); } catch (e) { /* 무시 */ } }
function recordGame(placement) {
  const st = loadStats();
  st.played++;
  if (placement === 1) st.wins++;
  if (placement <= 4) st.top4++;
  st.best = st.best ? Math.min(st.best, placement) : placement;
  saveStats(st);
  return st;
}
function statsLine(st) { return `누적 ${st.played}판 · 우승 ${st.wins}회 · 4위 안 ${st.top4}회 · 최고 #${st.best}`; }

function traitChips(def) {
  return def.traits.map(t => `<span class="chip">${TRAITS[t].icon} ${TRAITS[t].name}</span>`).join('');
}

class UI {
  constructor() {
    this.speed = 1;
    this.resultTimer = 0;
    this.endTimer = 0;
    this.infoUnit = null;
    this.selectedItem = null;
    this.itemHoverUnit = null;
    this.itemDrag = null;
    this.paused = false;
    this.settings = loadSettings();
    SFX.setMuted(!this.settings.sound);
    this.newGame();
    this.view = new BoardView($('board'), this);
    this.bind();
    this.last = performance.now();
    requestAnimationFrame(t => this.loop(t));
    this.showTitle();
  }

  newGame() {
    this.game = new Game((Math.random() * 1e9) | 0);
    this.game.listeners.push((type) => this.onGameEvent(type));
    this.started = false;
    this.paused = false;
    this.selectedItem = null;
    this.game.planTime = this.settings.planTime;
    this.speed = this.settings.speed;
    const sb = document.getElementById('speedBtn');
    if (sb) sb.textContent = this.speed + 'x';
    const car = document.getElementById('carousel');
    if (car) car.classList.add('hidden');
    if (this.view) this.view.clearFx();
  }

  bind() {
    $('readyBtn').onclick = () => { if (this.game.phase === 'planning') this.game.startCombat(); };
    $('speedBtn').onclick = () => { SFX.play('click'); this.speed = this.speed === 1 ? 2 : this.speed === 2 ? 4 : 1; $('speedBtn').textContent = this.speed + 'x'; };
    $('pauseBtn').onclick = () => { SFX.play('click'); this.pause(); };
    $('startBtn').onclick = () => { SFX.unlock(); this.startGame(); };
    $('titleHelpBtn').onclick = () => { SFX.unlock(); SFX.play('click'); this.showHelp(); };
    $('titleSettingsBtn').onclick = () => { SFX.unlock(); SFX.play('click'); this.showSettings(); };
    // 다른 탭으로 가거나 앱을 내리면 자동으로 멈춤
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.pause(); });
    $('muteBtn').textContent = SFX.muted ? '🔇' : '🔊';
    $('muteBtn').onclick = () => {
      SFX.setMuted(!SFX.muted);
      this.settings.sound = !SFX.muted;
      saveSettings(this.settings);
      $('muteBtn').textContent = SFX.muted ? '🔇' : '🔊';
      SFX.play('click');
      this.toast(SFX.muted ? '효과음 끔' : '효과음 켬', 1.2);
    };
    // 브라우저는 첫 입력 이후에만 소리를 허용
    document.addEventListener('pointerdown', () => SFX.unlock());
    document.addEventListener('keydown', () => SFX.unlock());
    $('xpBtn').onclick = () => {
      if (this.game.phase !== 'planning') return;
      const before = this.game.human.level;
      if (!this.game.buyXp(this.game.human)) {
        SFX.play('error');
        this.toast(this.game.human.level >= MAX_LEVEL ? '최대 레벨입니다' : '골드가 부족합니다');
      } else {
        SFX.play(this.game.human.level > before ? 'levelup' : 'xp');
        if (this.game.human.level > before) this.toast(`레벨 ${this.game.human.level}! 배치 가능 인원 +1`);
      }
      this.refresh();
    };
    $('rerollBtn').onclick = () => {
      if (this.game.phase !== 'planning') return;
      if (!this.game.reroll(this.game.human)) { SFX.play('error'); this.toast('골드가 부족합니다'); }
      else SFX.play('reroll');
      this.refresh();
    };
    document.addEventListener('keydown', e => {
      if (e.target.tagName === 'INPUT') return;
      if (e.key === 'Escape' || e.key === 'p' || e.key === 'P') {
        if (this.paused) this.resume();
        else if (!$('modal').classList.contains('hidden') && !this.started) this.closeModal();
        else this.pause();
        return;
      }
      if (!this.started || this.paused || !$('modal').classList.contains('hidden')) return;
      if (e.key === 'd' || e.key === 'D') $('rerollBtn').click();
      else if (e.key === 'f' || e.key === 'F') $('xpBtn').click();
      else if (e.key === ' ') { e.preventDefault(); $('readyBtn').click(); }
    });
    window.addEventListener('resize', () => this.view.resize());
    // 아이템 드래그 (DOM → 캔버스)
    document.addEventListener('pointermove', e => this.onItemMove(e));
    document.addEventListener('pointerup', e => this.onItemUp(e));
    document.addEventListener('pointercancel', () => this.endItemDrag());
  }

  // ───── 캐러셀 ─────
  tickCarousel(dt) {
    const g = this.game;
    if (g.carouselDone()) {
      this.carEnd += dt;
      if (this.carEnd > 1.2) g.endCarousel();
      return;
    }
    const picker = g.carouselPicker();
    if (picker.isHuman) {
      if (!this.turnAnnounced) { this.turnAnnounced = true; SFX.play('turn'); }
      const before = Math.ceil(this.pickTimer);
      this.pickTimer -= dt;
      if (Math.ceil(this.pickTimer) < before && before <= 4 && this.pickTimer > 0) SFX.play('tick');
      if (this.pickTimer <= 0) this.pickCarousel(g.carouselDefaultChoice(), true);
      return;
    }
    this.carTimer -= dt;
    if (this.carTimer <= 0) {
      g.carouselPick(picker, g.carouselAiChoice(picker));
      this.carTimer = 0.55;
      this.renderCarousel();
    }
  }

  pickCarousel(idx, auto) {
    const g = this.game;
    const res = g.carouselPick(g.human, idx);
    if (!res.ok) return;
    const def = UNIT_MAP[res.opt.defId], it = ITEMS[res.opt.item];
    SFX.play(res.merged && res.merged.length ? 'star' : 'buy');
    if (res.converted) this.toast(`대기석이 가득 차서 💰${def.cost}와 ${it.icon} ${it.name}을(를) 받았습니다`, 3);
    else if (res.merged && res.merged.length) this.toast(`${def.name} ${'★'.repeat(res.merged[res.merged.length - 1].star)} 승급! (${it.icon} 포함)`, 3);
    else this.toast(`${auto ? '시간 초과 · ' : ''}${def.emoji} ${def.name} + ${it.icon} ${it.name} 획득`, 2.5);
    this.carTimer = 0.7;
    this.renderCarousel();
    this.refresh();
  }

  renderCarousel() {
    const g = this.game, c = g.carousel, el = $('carousel');
    if (!c) { el.classList.add('hidden'); return; }
    const picker = g.carouselPicker();
    const mine = picker === g.human;
    const myTurnIdx = c.order.indexOf(g.human);
    let status;
    if (!picker) status = '선택이 끝났습니다';
    else if (mine) status = '<b class="you">내 차례!</b> 원하는 용병을 고르세요';
    else if (myTurnIdx > c.turn) status = `${picker.name} 선택 중… <span class="muted">(내 차례까지 ${myTurnIdx - c.turn}명)</span>`;
    else status = `${picker.name} 선택 중…`;
    const order = c.order.map((p, i) => `<span class="co${i === c.turn ? ' now' : ''}${i < c.turn ? ' done' : ''}${p.isHuman ? ' me' : ''}" style="--pc:${p.color}">${i + 1}. ${p.name} <small>❤️${p.hp}</small></span>`).join('');
    const cards = c.options.map((o, i) => {
      const d = UNIT_MAP[o.defId], it = ITEMS[o.item];
      const taken = o.takenBy;
      return `<button class="cc${taken ? ' taken' : ''}${mine && !taken ? ' pickable' : ''}" data-i="${i}" style="--cost:${COST_COLORS[d.cost]}${taken ? ';--pc:' + taken.color : ''}" ${mine && !taken ? '' : 'disabled'}>
        <span class="cemoji">${d.emoji}</span>
        <span class="citem" title="${it.name}: ${it.desc}">${it.icon}</span>
        <span class="cn">${d.name}</span>
        <span class="ct">${d.traits.map(t => TRAITS[t].icon).join(' ')} · 💰${d.cost}</span>
        <span class="ci">${it.name}</span>
        ${taken ? `<span class="tk">${taken.name}</span>` : ''}
      </button>`;
    }).join('');
    el.innerHTML = `<div class="cbox">
      <div class="chead"><h3>🎠 공유 선택</h3><div class="cstatus">${status}</div></div>
      <div class="corder">${order}</div>
      <div class="cgrid">${cards}</div>
      <div class="small muted">체력이 낮은 사람부터 고릅니다. 고른 용병은 아이템을 든 채 대기석으로 갑니다.</div>
    </div>`;
    el.classList.remove('hidden');
    el.querySelectorAll('.cc.pickable').forEach(b => { b.onclick = () => this.pickCarousel(+b.dataset.i, false); });
  }

  // ───── 아이템 ─────
  renderItems() {
    const p = this.game.human, wrap = $('items');
    if (this.selectedItem !== null && this.selectedItem >= p.items.length) this.selectedItem = null;
    if (!p.items.length) { wrap.innerHTML = '<span class="none">몬스터 라운드 전리품으로 얻습니다</span>'; return; }
    wrap.innerHTML = '';
    p.items.forEach((id, idx) => {
      const it = ITEMS[id];
      const el = document.createElement('button');
      el.className = 'item' + (it.comp ? '' : ' full') + (this.selectedItem === idx ? ' sel' : '');
      el.textContent = it.icon;
      el.title = `${it.name}: ${it.desc}`;
      el.setAttribute('aria-label', it.name);
      el.addEventListener('pointerdown', e => {
        e.preventDefault();
        this.itemDrag = { idx, sx: e.clientX, sy: e.clientY, moved: false };
      });
      wrap.appendChild(el);
    });
  }

  onItemMove(e) {
    const d = this.itemDrag;
    if (!d) return;
    if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) > 6) {
      if (this.game.phase !== 'planning') { this.toast('준비 단계에서만 장착할 수 있습니다'); this.itemDrag = null; return; }
      d.moved = true;
      const g = $('itemGhost');
      g.textContent = ITEMS[this.game.human.items[d.idx]].icon;
      g.classList.remove('hidden');
    }
    if (d.moved) {
      const g = $('itemGhost');
      g.style.left = e.clientX + 'px';
      g.style.top = e.clientY + 'px';
      this.itemHoverUnit = this.view.ownUnitAtClient(e.clientX, e.clientY);
    }
  }

  onItemUp(e) {
    const d = this.itemDrag;
    if (!d) return;
    if (d.moved) {
      const unit = this.view.ownUnitAtClient(e.clientX, e.clientY);
      if (unit) { this.selectedItem = d.idx; this.equipSelected(unit); }
    } else {
      this.selectedItem = this.selectedItem === d.idx ? null : d.idx;
      if (this.selectedItem !== null) this.showItemInfo(this.game.human.items[d.idx], true);
      else this.hideInfo();
      this.renderItems();
    }
    this.endItemDrag();
  }

  endItemDrag() {
    this.itemDrag = null;
    this.itemHoverUnit = null;
    $('itemGhost').classList.add('hidden');
  }

  equipSelected(unit) {
    const idx = this.selectedItem;
    if (idx === null) return;
    if (this.game.phase !== 'planning') { this.toast('준비 단계에서만 장착할 수 있습니다'); return; }
    const res = this.game.equip(this.game.human, idx, unit);
    if (!res.ok) { SFX.play('error'); if (res.reason) this.toast(res.reason); return; }
    SFX.play(res.combined ? 'combine' : 'equip');
    this.selectedItem = null;
    const name = DEF(unit.defId).name;
    if (res.combined) this.toast(`조합 완성! ${ITEMS[res.combined].icon} ${ITEMS[res.combined].name} → ${name}`, 2.5);
    else this.toast(`${name}에게 장착했습니다`);
    this.refresh();
    this.showUnitInfo(unit);
  }

  showItemInfo(id, selecting) {
    const it = ITEMS[id], el = $('info');
    let extra = '';
    if (it.comp) {
      const rows = COMPONENTS.map(c => { const r = ITEMS[combineItems(id, c)]; return `<span>+ ${ITEMS[c].icon} → ${r.icon} ${r.name}</span>`; }).join('');
      extra = `<div class="small muted" style="margin:6px 0 4px">조합법</div><div class="recipes">${rows}</div>`;
    } else {
      extra = `<div class="small muted" style="margin-top:6px">${it.recipe.map(c => ITEMS[c].icon + ' ' + ITEMS[c].name).join(' + ')}</div>`;
    }
    el.innerHTML = `<button class="x" aria-label="닫기">✕</button>
      <div class="ih"><span class="emoji" style="border-radius:10px;--cost:${it.comp ? '#7a7299' : '#ffd23f'}">${it.icon}</span>
      <div><div class="iname">${it.name}</div><div><span class="chip">${it.comp ? '기본 아이템' : '완성 아이템'}</span></div></div></div>
      <div class="skill">${it.desc}</div>${extra}
      ${selecting ? '<div class="small muted" style="margin-top:8px">장착할 유닛을 탭하거나, 아이템을 유닛에게 끌어다 놓으세요.</div>' : ''}`;
    el.classList.remove('hidden');
    this.placeInfo();
    this.infoUnit = null;
    el.querySelector('.x').onclick = () => { this.selectedItem = null; this.renderItems(); this.hideInfo(); };
  }

  onGameEvent(type) {
    if (type === 'carousel') {
      this.hideInfo();
      this.view.clearFx();
      this.carTimer = 1.4;
      this.carEnd = 0;
      this.pickTimer = CAROUSEL_PICK_TIME;
      this.banner(`라운드 ${this.game.round} · 공유 선택`, 'info', 1.3);
      SFX.play('round');
      this.turnAnnounced = false;
      this.renderCarousel();
    } else if (type === 'round') {
      $('carousel').classList.add('hidden');
      this.view.clearFx();
      this.hideBanner();
      if (this.game.round > 1) SFX.play(this.game.human.level > (this.prevLevel || 1) ? 'levelup' : 'round');
      this.prevLevel = this.game.human.level;
      const m = this.game.humanMatch;
      if (m && m.pve) this.banner(`라운드 ${this.game.round} · 몬스터: ${m.pve.name}`, 'info', 1.6);
      else if (m) this.banner(`라운드 ${this.game.round} · 상대: ${m.ghost && m.a === this.game.human ? m.b.name + '의 환영' : m.b.name}`, 'info', 1.6);
    } else if (type === 'combat') {
      SFX.play('fight');
      this.hideInfo();
      this.view.clearFx();
    } else if (type === 'result') {
      const r = this.game.human.lastResult;
      const loot = (this.game.human.lastLoot || []).map(id => ITEMS[id].icon).join('');
      if (r) SFX.play(r.won ? 'win' : 'lose');
      if (loot) setTimeout(() => SFX.play('loot'), 600);
      if (r) {
        if (r.won) this.banner(this.game.humanMatch && this.game.humanMatch.pve ? `승리! 💰+3 ${loot}` : '승리! 💰+1', 'win');
        else this.banner(`패배… ❤️ -${r.dmg}${loot ? ' · 전리품 ' + loot : ''}`, 'lose');
      }
      if (loot) this.toast(`전리품 획득: ${this.game.human.lastLoot.map(id => ITEMS[id].icon + ' ' + ITEMS[id].name).join(', ')}`, 3);
      this.resultTimer = 2.2;
    } else if (type === 'over') {
      SFX.play(this.game.human.placement === 1 ? 'victory' : 'gameover');
      this.showGameOver();
    }
    this.refresh();
  }

  loop(now) {
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    const g = this.game;
    if (this.started && !this.paused) {
      if (g.phase === 'planning') {
        const before = Math.ceil(g.timer);
        g.timer -= dt;
        if (Math.ceil(g.timer) < before && before <= 5 && g.timer > 0) SFX.play('tick');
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
      } else if (g.phase === 'carousel') {
        this.tickCarousel(dt);
      }
    }
    this.view.draw(this.paused ? 0 : dt * (g.phase === 'combat' ? this.speed : 1));
    this.updateHud();
    requestAnimationFrame(t => this.loop(t));
  }

  // ───── HUD ─────
  updateHud() {
    const g = this.game, p = g.human;
    $('roundLabel').textContent = `라운드 ${g.round}`;
    const phaseText = { planning: '준비', combat: '전투', result: '결과', over: '종료', carousel: '공유 선택' }[g.phase];
    $('phaseLabel').textContent = phaseText;
    $('phaseLabel').className = 'phase ' + g.phase;
    $('hpVal').textContent = Math.max(0, p.hp);
    $('goldVal').textContent = p.gold;
    $('lvVal').textContent = p.level;
    $('xpVal').textContent = p.level >= MAX_LEVEL ? 'MAX' : `${p.xp}/${XP_TO_LEVEL[p.level]}`;
    const myPick = g.phase === 'carousel' && g.carouselPicker() === p;
    $('timer').textContent = g.phase === 'planning' ? Math.ceil(Math.max(0, g.timer)) : myPick ? Math.ceil(Math.max(0, this.pickTimer)) : '';
    $('readyBtn').disabled = g.phase !== 'planning';
  }

  refresh() {
    this.renderItems();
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
        if (!res.ok) { SFX.play('error'); if (res.reason) this.toast(res.reason); return; }
        SFX.play(res.merged && res.merged.length ? 'star' : 'buy');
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
      <span>⏱️ 공속 <b>${as}</b></span><span>🎯 사거리 <b>${live ? live.range : def.range}</b></span>
      <span>🛡️ 방어력 <b>${live ? Math.round(live.armor) : def.armor}</b></span><span>✨ 마저 <b>${live ? Math.round(live.mr) : def.mr}</b></span>
      ${def.mana ? `<span>💧 마나 <b>${live ? Math.round(live.mana) + ' / ' : def.startMana + ' / '}${def.mana}</b></span>` : ''}
    </div>`;
  }

  showDefInfo(def, star, ownUnit, live, items) {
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
      ${items && items.length ? `<div class="iitems">${items.map(id => `<div class="iitem"><span class="ic">${ITEMS[id].icon}</span><span><b>${ITEMS[id].name}</b> ${ITEMS[id].desc}</span></div>`).join('')}</div>` : ''}
      ${def.skill ? `<div class="skill"><b>${def.skill.name}</b> — ${skillDesc(def)}</div>` : ''}
      ${ownUnit && this.game.phase === 'planning' ? `<button class="sell">판매 (💰${unitValue(ownUnit)})</button>` : ''}`;
    el.classList.remove('hidden');
    this.placeInfo();
    el.querySelector('.x').onclick = () => this.hideInfo();
    const sb = el.querySelector('.sell');
    if (sb) sb.onclick = () => this.sellUnit(ownUnit);
  }

  showUnitInfo(u) { this.infoUnit = u; this.showDefInfo(DEF(u.defId), u.star, u, null, u.items); }
  showBattleInfo(bu) {
    if (!bu.alive) { this.hideInfo(); return; }
    this.infoUnit = bu;
    this.showDefInfo(bu.def, bu.star, null, bu, bu.items);
  }
  // 모바일에서는 아이템 줄 바로 아래(상대 진영 위)에 띄워 내 유닛과 아이템을 가리지 않게
  placeInfo() {
    const el = $('info');
    if (window.innerWidth <= 860) el.style.top = Math.round($('left').getBoundingClientRect().bottom + 6) + 'px';
    else el.style.top = '';
  }
  hideInfo() { this.infoUnit = null; $('info').classList.add('hidden'); }

  sellUnit(u) {
    if (this.game.phase !== 'planning') return;
    const v = unitValue(u);
    this.game.sell(this.game.human, u);
    SFX.play('sell');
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

  // ───── 타이틀 / 설정 / 멈춤 ─────
  showTitle() {
    this.closeModal();
    this.hideInfo();
    this.hideBanner();
    this.started = false;
    this.paused = false;
    const parade = ['lich', 'queen', 'reaper', 'warden', 'frost'].map(id => UNIT_MAP[id]);
    $('titleParade').innerHTML = parade.map((u, i) => `
      <div class="t-unit" style="--cost:${COST_COLORS[u.cost]};--d:${i * 0.35}s">
        <span class="t-token">${u.emoji}</span><span class="t-base"></span>
      </div>`).join('');
    const st = loadStats();
    $('titleRecord').textContent = st.played
      ? `내 기록 · ${st.played}판 · 우승 ${st.wins}회 · 4위 안 ${st.top4}회 · 최고 #${st.best}`
      : '첫 게임을 시작해 보세요. 7명의 AI 용병단이 기다리고 있어요.';
    $('title').classList.remove('hidden');
  }

  startGame() {
    SFX.play('round');
    this.closeModal();
    this.hideInfo();
    this.hideBanner();
    $('title').classList.add('hidden');
    this.newGame();
    this.started = true;
    this.game.start();
    this.refresh();
  }

  pause() {
    if (!this.started || this.paused || this.game.phase === 'over') return;
    this.paused = true;
    this.endItemDrag();
    this.showPauseMenu();
  }

  resume() {
    if (!this.paused) return;
    this.paused = false;
    this.last = performance.now();
    this.closeModal();
  }

  showPauseMenu() {
    const g = this.game, p = g.human;
    const m = this.modal(`
      <h2>⏸ 일시 정지</h2>
      <p class="muted">라운드 ${g.round} · ❤️ ${Math.max(0, p.hp)} · 💰 ${p.gold} · Lv ${p.level}</p>
      <div class="menu">
        <button class="primary" id="pmResume">계속하기</button>
        <button id="pmSettings">설정</button>
        <button id="pmHelp">게임 방법</button>
        <button id="pmRestart" class="warn">처음부터 다시</button>
        <button id="pmTitle" class="warn">타이틀로</button>
      </div>
      <p class="small muted">Esc 또는 P로 멈추고 다시 시작할 수 있어요.</p>`);
    m.querySelector('#pmResume').onclick = () => { SFX.play('click'); this.resume(); };
    m.querySelector('#pmSettings').onclick = () => { SFX.play('click'); this.showSettings(() => this.showPauseMenu()); };
    m.querySelector('#pmHelp').onclick = () => { SFX.play('click'); this.showHelp(() => this.showPauseMenu()); };
    // 진행 중인 게임이 사라지므로 한 번 더 눌러야 실행
    const confirmBtn = (id, label, fn) => {
      const b = m.querySelector(id);
      b.onclick = () => {
        if (b.dataset.armed) { fn(); return; }
        b.dataset.armed = '1';
        b.textContent = `${label}: 한 번 더 누르면 지금 게임이 끝나요`;
        SFX.play('error');
      };
    };
    confirmBtn('#pmRestart', '처음부터 다시', () => this.startGame());
    confirmBtn('#pmTitle', '타이틀로', () => this.showTitle());
  }

  showSettings(onClose) {
    const st = this.settings;
    const seg = (key, opts, fmt) => `<div class="seg" data-key="${key}">${opts.map(v =>
      `<button data-v="${v}" class="${st[key] === v ? 'on' : ''}">${fmt(v)}</button>`).join('')}</div>`;
    const m = this.modal(`
      <h2>설정</h2>
      <div class="setting"><span>효과음</span>${seg('sound', [true, false], v => v ? '켬' : '끔')}</div>
      <div class="setting"><span>기본 전투 속도</span>${seg('speed', [1, 2, 4], v => v + 'x')}</div>
      <div class="setting"><span>준비 시간</span>${seg('planTime', [20, 30, 45], v => v + '초')}</div>
      <p class="small muted">준비 시간은 다음 라운드부터 적용돼요. 1라운드는 최대 20초입니다.</p>
      <div class="setting"><span>내 기록</span><button id="resetStats" class="warn small-btn">기록 초기화</button></div>
      <button class="primary" id="closeSettings">완료</button>`);
    m.querySelectorAll('.seg').forEach(group => {
      group.querySelectorAll('button').forEach(btn => {
        btn.onclick = () => {
          const key = group.dataset.key;
          const raw = btn.dataset.v;
          st[key] = raw === 'true' ? true : raw === 'false' ? false : Number(raw);
          group.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === btn));
          saveSettings(st);
          this.applySettings();
          SFX.play('click');
        };
      });
    });
    const rs = m.querySelector('#resetStats');
    rs.onclick = () => {
      if (!rs.dataset.armed) { rs.dataset.armed = '1'; rs.textContent = '한 번 더 누르면 초기화'; return; }
      saveStats({ played: 0, wins: 0, top4: 0, best: 0 });
      rs.textContent = '초기화했어요';
      rs.disabled = true;
      if (!this.started) this.showTitle();
    };
    m.querySelector('#closeSettings').onclick = () => {
      SFX.play('click');
      if (onClose) onClose(); else this.closeModal();
    };
  }

  applySettings() {
    SFX.setMuted(!this.settings.sound);
    $('muteBtn').textContent = SFX.muted ? '🔇' : '🔊';
    this.game.planTime = this.settings.planTime;
    this.speed = this.settings.speed;
    $('speedBtn').textContent = this.speed + 'x';
  }

  showHelp(onClose) {
    const traits = Object.entries(TRAITS).map(([, T]) => `<div class="hrow"><b>${T.icon} ${T.name}</b> ${T.desc.map((d, i) => `(${T.tiers[i]}) ${d}`).join(' · ')}${T.note ? ' — ' + T.note : ''}</div>`).join('');
    const units = [1, 2, 3, 4].map(c => `<div class="hcost" style="--cost:${COST_COLORS[c]}"><b>💰${c}</b> ${UNITS.filter(u => u.cost === c).map(u => `${u.emoji} ${u.name}`).join(', ')}</div>`).join('');
    const m = this.modal(`
      <h2>게임 방법</h2>
      <ul class="rules">
        <li>상점에서 용병을 사서 <b>육각 전장</b>에 끌어다 놓으세요. 전투는 자동으로 진행돼요.</li>
        <li>같은 용병 3명이 모이면 <b>★ 승급</b>합니다.</li>
        <li>같은 시너지를 가진 용병을 모으면 <b>시너지 효과</b>가 켜집니다.</li>
        <li>6·12·18·24라운드는 <b>공유 선택</b>: 체력이 낮은 사람부터 아이템을 든 용병을 하나씩 고릅니다.</li>
        <li>몬스터를 잡으면 <b>아이템</b>을 얻어요. 기본 아이템 2개를 한 유닛에 주면 완성 아이템이 됩니다.</li>
        <li>10골드마다 이자 +1. 레벨이 오르면 더 많이 배치할 수 있어요.</li>
        <li>8명 중 마지막 1인이 되면 승리!</li>
      </ul>
      <p class="small">드래그: 배치/교환 · 상점으로 끌기: 판매 · 탭: 정보 보기<br>단축키: <kbd>D</kbd> 새로고침 · <kbd>F</kbd> 경험치 · <kbd>Space</kbd> 전투 시작 · <kbd>Esc</kbd> 일시 정지</p>
      <h3>시너지</h3>${traits}
      <h3>용병</h3>${units}
      <h3>아이템 조합</h3>
      <p class="small">기본: ${COMPONENTS.map(c => `${ITEMS[c].icon} ${ITEMS[c].name}(${ITEMS[c].desc})`).join(' · ')}</p>
      <div class="rgrid">${Object.values(ITEMS).filter(it => it.recipe).map(it => `<div>${ITEMS[it.recipe[0]].icon}+${ITEMS[it.recipe[1]].icon} → <b>${it.icon} ${it.name}</b> <span class="muted">${it.desc}</span></div>`).join('')}</div>
      <p class="small muted">6·12·18·24라운드 시작 시 공유 선택이 열립니다. 라운드 1~3, 9, 15, 21은 몬스터 라운드입니다. 패배하면 남은 적 유닛 수와 라운드에 비례한 피해를 받습니다.</p>
      <button class="primary" id="closeHelp">닫기</button>`);
    m.querySelector('#closeHelp').onclick = () => { SFX.play('click'); if (onClose) onClose(); else this.closeModal(); };
  }

  showGameOver() {
    const p = this.game.human;
    const win = p.placement === 1;
    const m = this.modal(`
      <h1>${win ? '🏆 우승!' : '게임 종료'}</h1>
      <p class="lead">최종 순위 <b class="big">#${p.placement}</b> / 8</p>
      <p class="muted">라운드 ${this.game.round}까지 버텼습니다.</p>
      <p class="small muted">${statsLine(recordGame(p.placement))}</p>
      <div class="menu">
        <button class="primary" id="againBtn">다시 하기</button>
        <button id="toTitleBtn">타이틀로</button>
      </div>`);
    m.querySelector('#againBtn').onclick = () => this.startGame();
    m.querySelector('#toTitleBtn').onclick = () => { SFX.play('click'); this.showTitle(); };
  }
}

function boot() { window.ui = new UI(); }
if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', boot); else boot();
