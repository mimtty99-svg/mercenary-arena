'use strict';
// ───────── 게임 데이터: 시너지, 유닛, 몬스터, 경제 수치 ─────────

const COST_COLORS = { 1: '#8b96a5', 2: '#3fb27f', 3: '#3d8bfd', 4: '#b26bff' };

const TRAITS = {
  dwarf:    { name: '드워프', icon: '⛰️', tiers: [2, 4],    desc: ['드워프 최대 체력 +250', '드워프 최대 체력 +600'] },
  elf:      { name: '엘프',   icon: '🍃', tiers: [2, 4],    desc: ['엘프가 기본 공격을 20% 확률로 회피', '엘프가 기본 공격을 40% 확률로 회피'] },
  undead:   { name: '망자',   icon: '🦴', tiers: [2, 4, 6], desc: ['망자가 입힌 피해의 15%만큼 회복', '망자가 입힌 피해의 30%만큼 회복', '망자가 입힌 피해의 50%만큼 회복'] },
  knight:   { name: '기사',   icon: '🛡️', tiers: [2, 4],    desc: ['기사가 받는 피해 15% 감소', '기사가 받는 피해 35% 감소'] },
  ranger:   { name: '궁수',   icon: '🏹', tiers: [2, 4],    desc: ['궁수 공격 속도 +25%', '궁수 공격 속도 +60%'] },
  mage:     { name: '마법사', icon: '🔮', tiers: [2, 4],    desc: ['마법사 스킬 위력 +30%', '마법사 스킬 위력 +70%'] },
  assassin: { name: '암살자', icon: '🗡️', tiers: [2, 3],    desc: ['암살자 치명타 확률 +25%', '암살자 치명타 확률 +45%'], note: '암살자는 전투 시작 시 적 후방으로 도약합니다.' },
};

// 스킬 설명의 {v}는 1성/2성/3성 수치로 바뀝니다.
const UNITS = [
  // ── 1코스트 ──
  { id: 'bran', name: '강철방패 브란', emoji: '🛡️', cost: 1, traits: ['dwarf', 'knight'],
    hp: 650, ad: 50, as: 0.6, range: 1, armor: 40, mr: 30, mana: 70, startMana: 30,
    skill: { name: '철벽', kind: 'selfShield', vals: [250, 400, 650], dur: 4, desc: '4초 동안 {v}의 보호막을 얻습니다.' } },
  { id: 'lien', name: '숲 정찰병 리엔', emoji: '🏹', cost: 1, traits: ['elf', 'ranger'],
    hp: 450, ad: 55, as: 0.75, range: 4, armor: 15, mr: 15, mana: 60, startMana: 0,
    skill: { name: '관통 화살', kind: 'nuke', dmgType: 'phys', vals: [200, 320, 500], color: '#9be36b', desc: '대상에게 {v}의 물리 피해를 입힙니다.' } },
  { id: 'bones', name: '해골 병사', emoji: '💀', cost: 1, traits: ['undead', 'knight'],
    hp: 600, ad: 50, as: 0.6, range: 1, armor: 35, mr: 25, mana: 80, startMana: 30,
    skill: { name: '뼈 강타', kind: 'nuke', dmgType: 'magic', vals: [150, 250, 400], stun: 1, color: '#d9d4c7', desc: '대상에게 {v}의 마법 피해를 입히고 1초 기절시킵니다.' } },
  { id: 'dora', name: '화염술사 도라', emoji: '🔥', cost: 1, traits: ['dwarf', 'mage'],
    hp: 450, ad: 40, as: 0.65, range: 3, armor: 15, mr: 20, mana: 60, startMana: 10,
    skill: { name: '화염구', kind: 'nuke', dmgType: 'magic', vals: [220, 340, 550], color: '#ff7a2f', desc: '대상에게 {v}의 마법 피해를 입힙니다.' } },
  { id: 'thief', name: '그림자 도둑', emoji: '🗡️', cost: 1, traits: ['undead', 'assassin'],
    hp: 500, ad: 60, as: 0.75, range: 1, armor: 20, mr: 20, mana: 50, startMana: 0,
    skill: { name: '기습', kind: 'nuke', dmgType: 'phys', vals: [180, 280, 450], color: '#a78bfa', desc: '대상에게 {v}의 물리 피해를 입힙니다.' } },

  // ── 2코스트 ──
  { id: 'blade', name: '엘프 검무사', emoji: '⚔️', cost: 2, traits: ['elf', 'assassin'],
    hp: 600, ad: 65, as: 0.8, range: 1, armor: 25, mr: 20, mana: 60, startMana: 0,
    skill: { name: '칼날 회오리', kind: 'spin', vals: [160, 250, 400], color: '#7dd3fc', desc: '주변 1칸의 모든 적에게 {v}의 마법 피해를 입힙니다.' } },
  { id: 'wraith', name: '망령 궁수', emoji: '👻', cost: 2, traits: ['undead', 'ranger'],
    hp: 550, ad: 60, as: 0.75, range: 4, armor: 15, mr: 20, mana: 70, startMana: 0,
    skill: { name: '연발 사격', kind: 'multi', count: 3, vals: [130, 200, 320], color: '#c4b5fd', desc: '가장 가까운 적 3명에게 {v}의 물리 피해를 입힙니다.' } },
  { id: 'smith', name: '룬 대장장이', emoji: '🔨', cost: 2, traits: ['dwarf', 'knight'],
    hp: 750, ad: 55, as: 0.6, range: 1, armor: 45, mr: 30, mana: 90, startMana: 40,
    skill: { name: '룬 망치', kind: 'nuke', dmgType: 'magic', vals: [200, 300, 480], stun: [1.5, 2, 2.5], color: '#fbbf24', desc: '대상에게 {v}의 마법 피해를 입히고 1.5/2/2.5초 기절시킵니다.' } },
  { id: 'witch', name: '달빛 마녀', emoji: '🌙', cost: 2, traits: ['elf', 'mage'],
    hp: 500, ad: 40, as: 0.65, range: 3, armor: 15, mr: 25, mana: 70, startMana: 20,
    skill: { name: '달의 축복', kind: 'heal', vals: [300, 450, 700], desc: '체력 비율이 가장 낮은 아군을 {v} 회복시킵니다.' } },
  { id: 'necro', name: '해골 마도사', emoji: '☠️', cost: 2, traits: ['undead', 'mage'],
    hp: 500, ad: 40, as: 0.65, range: 3, armor: 15, mr: 25, mana: 80, startMana: 20,
    skill: { name: '죽음의 파동', kind: 'aoe', radius: 1, vals: [180, 280, 450], color: '#86efac', desc: '대상과 주변 1칸의 적에게 {v}의 마법 피해를 입힙니다.' } },

  // ── 3코스트 ──
  { id: 'hunter', name: '산악 사냥꾼', emoji: '🎯', cost: 3, traits: ['dwarf', 'ranger'],
    hp: 700, ad: 75, as: 0.75, range: 4, armor: 25, mr: 25, mana: 70, startMana: 0,
    skill: { name: '폭발 화살', kind: 'aoe', radius: 1, dmgType: 'phys', vals: [260, 400, 650], color: '#fb923c', desc: '대상과 주변 1칸의 적에게 {v}의 물리 피해를 입힙니다.' } },
  { id: 'warden', name: '숲의 수호기사', emoji: '🌳', cost: 3, traits: ['elf', 'knight'],
    hp: 900, ad: 65, as: 0.65, range: 1, armor: 50, mr: 40, mana: 100, startMana: 50,
    skill: { name: '숲의 가호', kind: 'groupShield', radius: 2, dur: 4, vals: [250, 380, 600], desc: '자신과 2칸 내 아군에게 4초 동안 {v}의 보호막을 씌웁니다.' } },
  { id: 'reaper', name: '사신', emoji: '🌑', cost: 3, traits: ['undead', 'assassin'],
    hp: 750, ad: 85, as: 0.8, range: 1, armor: 30, mr: 30, mana: 60, startMana: 0,
    skill: { name: '영혼 수확', kind: 'execute', vals: [350, 520, 850], color: '#a78bfa', desc: '체력이 가장 낮은 적에게 순간이동해 {v}의 마법 피해를 입힙니다.' } },
  { id: 'frost', name: '서리 대마법사', emoji: '❄️', cost: 3, traits: ['dwarf', 'mage'],
    hp: 650, ad: 45, as: 0.7, range: 3, armor: 20, mr: 35, mana: 90, startMana: 30,
    skill: { name: '눈보라', kind: 'aoe', radius: 1, vals: [220, 330, 550], stun: 1.5, color: '#93c5fd', desc: '대상과 주변 1칸의 적에게 {v}의 마법 피해를 입히고 1.5초 얼립니다.' } },

  // ── 4코스트 ──
  { id: 'lich', name: '리치 왕', emoji: '👑', cost: 4, traits: ['undead', 'mage'],
    hp: 850, ad: 55, as: 0.7, range: 3, armor: 25, mr: 45, mana: 100, startMana: 30,
    skill: { name: '망령 폭풍', kind: 'aoe', radius: 2, vals: [300, 450, 1200], color: '#4ade80', desc: '대상 주변 2칸의 모든 적에게 {v}의 마법 피해를 입힙니다.' } },
  { id: 'queen', name: '바람의 여왕', emoji: '🌪️', cost: 4, traits: ['elf', 'ranger'],
    hp: 800, ad: 90, as: 0.85, range: 4, armor: 25, mr: 30, mana: 80, startMana: 0,
    skill: { name: '화살비', kind: 'aoe', radius: 2, dmgType: 'phys', vals: [200, 300, 900], color: '#bef264', desc: '대상 주변 2칸의 모든 적에게 {v}의 물리 피해를 입힙니다.' } },
];

const CREEPS = [
  { id: 'goblin', name: '고블린', emoji: '👺', hp: 320, ad: 30, as: 0.6, range: 1, armor: 10, mr: 10, mana: 0 },
  { id: 'wolf',   name: '굶주린 늑대', emoji: '🐺', hp: 550, ad: 45, as: 0.8, range: 1, armor: 15, mr: 10, mana: 0 },
  { id: 'golem',  name: '바위 골렘', emoji: '🗿', hp: 1500, ad: 70, as: 0.5, range: 1, armor: 60, mr: 30, mana: 0 },
  { id: 'drake',  name: '어린 드레이크', emoji: '🐉', hp: 1300, ad: 90, as: 0.7, range: 2, armor: 40, mr: 40, mana: 0 },
];

// 몬스터 라운드: 라운드 번호 → 적 배치 (r: 0=앞줄 ~ 3=뒷줄)
const PVE_ROUNDS = {
  1: { name: '고블린 정찰대', units: [{ defId: 'goblin', r: 0, c: 2 }, { defId: 'goblin', r: 0, c: 4 }] },
  2: { name: '고블린 무리', units: [{ defId: 'goblin', r: 0, c: 2 }, { defId: 'goblin', r: 0, c: 3 }, { defId: 'goblin', r: 0, c: 4 }] },
  3: { name: '늑대 사냥터', units: [{ defId: 'wolf', r: 0, c: 2 }, { defId: 'wolf', r: 0, c: 4 }, { defId: 'goblin', r: 1, c: 3 }] },
  9: { name: '바위 골렘', units: [{ defId: 'golem', r: 0, c: 3, scale: 1.3 }, { defId: 'wolf', r: 0, c: 1, scale: 1.5 }, { defId: 'wolf', r: 0, c: 5, scale: 1.5 }] },
  15: { name: '드레이크 둥지', units: [{ defId: 'drake', r: 1, c: 2, scale: 1.8 }, { defId: 'drake', r: 1, c: 4, scale: 1.8 }, { defId: 'golem', r: 0, c: 3, scale: 2 }] },
  21: { name: '고대 용의 둥지', units: [{ defId: 'drake', r: 1, c: 2, scale: 3 }, { defId: 'drake', r: 1, c: 4, scale: 3 }, { defId: 'golem', r: 0, c: 2, scale: 3 }, { defId: 'golem', r: 0, c: 4, scale: 3 }] },
};

// 상점 확률 (레벨별 1~4코스트)
const SHOP_ODDS = {
  1: [1, 0, 0, 0], 2: [1, 0, 0, 0], 3: [0.75, 0.25, 0, 0], 4: [0.55, 0.35, 0.10, 0],
  5: [0.40, 0.40, 0.18, 0.02], 6: [0.28, 0.40, 0.27, 0.05], 7: [0.20, 0.33, 0.35, 0.12],
  8: [0.15, 0.25, 0.38, 0.22], 9: [0.10, 0.20, 0.38, 0.32],
};
const POOL_SIZE = { 1: 22, 2: 18, 3: 13, 4: 10 };
const XP_TO_LEVEL = { 1: 2, 2: 2, 3: 6, 4: 10, 5: 20, 6: 36, 7: 56, 8: 80 };
const MAX_LEVEL = 9;
const BENCH_SIZE = 9;
const SHOP_SIZE = 5;
const XP_COST = 4;
const REROLL_COST = 2;

const AI_NAMES = ['붉은 늑대단', '은빛 기사단', '안개 마녀회', '철망치 일족', '밤의 군주', '황금 사자단', '별빛 궁수대'];
const PLAYER_COLORS = ['#ffd166', '#ef476f', '#06d6a0', '#118ab2', '#c77dff', '#f78c6b', '#83c5be', '#e9c46a'];

const UNIT_MAP = {};
UNITS.forEach(u => { UNIT_MAP[u.id] = u; });
const CREEP_MAP = {};
CREEPS.forEach(u => { CREEP_MAP[u.id] = u; });
function DEF(id) { return UNIT_MAP[id] || CREEP_MAP[id]; }

function skillDesc(def) {
  const s = def.skill;
  if (!s) return '';
  return s.desc.replace('{v}', s.vals.join('/'));
}

// ───────── 아이템 ─────────
// 기본 아이템 2개가 한 유닛에 모이면 완성 아이템으로 자동 조합됩니다.
const COMPONENTS = ['blade', 'bow', 'rod', 'mail', 'tear'];
const ITEMS = {
  // 기본 아이템
  blade: { name: '무쇠 검', icon: '🗡️', comp: true, stats: { ad: 15 }, desc: '공격력 +15' },
  bow:   { name: '사냥꾼의 활', icon: '🏹', comp: true, stats: { as: 0.15 }, desc: '공격 속도 +15%' },
  rod:   { name: '마법 지팡이', icon: '🪄', comp: true, stats: { amp: 0.15 }, desc: '스킬 위력 +15%' },
  mail:  { name: '수호의 갑옷', icon: '🦺', comp: true, stats: { armor: 20, mr: 20 }, desc: '방어력 +20, 마법 저항력 +20' },
  tear:  { name: '정령의 눈물', icon: '💧', comp: true, stats: { mana: 15 }, desc: '시작 마나 +15' },

  // 완성 아이템
  greatsword: { name: '피의 대검', icon: '⚔️', recipe: ['blade', 'blade'], stats: { ad: 45 }, desc: '공격력 +45' },
  axe:        { name: '광전사의 도끼', icon: '🪓', recipe: ['blade', 'bow'], stats: { ad: 15, as: 0.15 }, fx: 'rage', desc: '기본 공격할 때마다 공격 속도 +6% (최대 10회 중첩)' },
  scythe:     { name: '흡혈의 낫', icon: '🦇', recipe: ['blade', 'rod'], stats: { ad: 15, amp: 0.15 }, fx: 'vamp', desc: '모든 피해의 20%만큼 체력 회복' },
  oath:       { name: '수호자의 맹세', icon: '🛡️', recipe: ['blade', 'mail'], stats: { ad: 15, armor: 20, mr: 20 }, fx: 'guard', desc: '전투 시작 시 8초 동안 최대 체력 25%의 보호막' },
  spiritblade:{ name: '정령검', icon: '✨', recipe: ['blade', 'tear'], stats: { ad: 15, mana: 15 }, fx: 'manaHit', desc: '기본 공격 시 마나 +5 추가 획득' },
  gale:       { name: '질풍의 활', icon: '🌬️', recipe: ['bow', 'bow'], stats: { as: 0.5 }, desc: '공격 속도 +50%' },
  spark:      { name: '번개 장갑', icon: '⚡', recipe: ['bow', 'rod'], stats: { as: 0.15, amp: 0.15 }, fx: 'onHit', desc: '기본 공격 시 50의 마법 피해 추가' },
  hawkeye:    { name: '매의 눈', icon: '🦅', recipe: ['bow', 'mail'], stats: { as: 0.15, armor: 20, mr: 20 }, fx: 'range', desc: '사거리 +1' },
  charm:      { name: '쾌속 부적', icon: '🍀', recipe: ['bow', 'tear'], stats: { as: 0.15, mana: 15 }, fx: 'haste', desc: '스킬 사용 후 3초 동안 공격 속도 +50%' },
  tome:       { name: '대마법서', icon: '📕', recipe: ['rod', 'rod'], stats: { amp: 0.5 }, desc: '스킬 위력 +50%' },
  sunfire:    { name: '화염 망토', icon: '🔥', recipe: ['rod', 'mail'], stats: { amp: 0.15, armor: 20, mr: 20 }, fx: 'burn', desc: '2초마다 주변 1칸의 적에게 60의 마법 피해' },
  archangel:  { name: '대천사의 지팡이', icon: '👼', recipe: ['rod', 'tear'], stats: { amp: 0.15, mana: 15 }, fx: 'angel', desc: '전투 중 3초마다 스킬 위력 +12%' },
  thorns:     { name: '가시 갑옷', icon: '🌵', recipe: ['mail', 'mail'], stats: { armor: 50, mr: 50 }, fx: 'thorns', desc: '기본 공격을 받으면 공격자에게 30의 마법 피해' },
  grail:      { name: '구원의 성배', icon: '🏆', recipe: ['mail', 'tear'], stats: { armor: 20, mr: 20, mana: 15 }, fx: 'grail', desc: '체력이 처음으로 40% 아래가 되면 최대 체력의 35% 회복' },
  crystal:    { name: '푸른 수정', icon: '💎', recipe: ['tear', 'tear'], stats: { mana: 30 }, fx: 'manaReturn', desc: '스킬 사용 후 마나 20을 돌려받음' },
};
const RECIPES = {};
for (const id in ITEMS) {
  const it = ITEMS[id];
  if (it.recipe) RECIPES[it.recipe.slice().sort().join('+')] = id;
}
function combineItems(a, b) { return RECIPES[[a, b].sort().join('+')] || null; }
const MAX_UNIT_ITEMS = 3;
const MAX_INVENTORY = 10;
// 몬스터 라운드 전리품 (기본 아이템 개수)
const PVE_LOOT = { 1: 1, 2: 1, 3: 1, 9: 2, 15: 2, 21: 2 };

// ───────── 캐러셀(공유 선택) 라운드 ─────────
// 라운드 시작 시 체력이 낮은 순서로 아이템을 든 유닛을 하나씩 고릅니다. 값은 등장하는 코스트 범위.
const CAROUSEL_ROUNDS = { 6: [1, 2], 12: [2, 3], 18: [3, 4], 24: [3, 4] };
const CAROUSEL_PICK_TIME = 12;
