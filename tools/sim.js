// 헤드리스 테스트: 사람 자리도 AI가 플레이하며 게임 전체를 시뮬레이션
const fs = require('fs'), path = require('path'), vm = require('vm');
const ctx = vm.createContext({ console, Math, Date });
const src = ['data.js', 'engine.js', 'game.js'].map(f => fs.readFileSync(path.join(__dirname, '../js', f), 'utf8')).join('\n');
vm.runInContext(src + `
function runGame(seed){
  const g = new Game(seed); g.start(); let rounds=0;
  while(g.phase!=='over' && rounds<80){
    if(g.phase==='carousel') g.autoCarousel();
    g.simulateHumanAsAi(); g.startCombat();
    if(g.battle){ g.battle.runToEnd(); }
    g.finishCombat(); g.nextRound(); rounds++;
    for(const p of g.players){ for(const u of p.board()) if(u.r<0||u.r>3||u.c<0||u.c>6) throw new Error('bad pos');
      if(p.alive && p.boardCount()>p.level) throw new Error('over board '+p.name);
      if(p.gold<0) throw new Error('neg gold'); }
  }
  return {rounds:g.round, place:g.human.placement, lvl:g.players.map(p=>p.level), winner:g.players.find(p=>p.placement===1)?.name};
}
globalThis.runGame = runGame;
`, ctx);
const t0 = Date.now(); const res = [];
for (let s = 1; s <= 20; s++) res.push(ctx.runGame(s));
console.log(res.slice(0,5), '\navg rounds', res.reduce((a,r)=>a+r.rounds,0)/res.length, 'ms/game', (Date.now()-t0)/20);
