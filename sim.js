const { Game, botAction, applyAction, analyze, DECK_SIZE } = require('./game');
// birim testler
const id=(s,r,d=0)=>d*52+s*13+(r-1);
const t=(n,c)=>{ if(!c) {console.log('FAIL',n); process.exitCode=1;} };
t('düz run', analyze([id(0,3),id(0,4),id(0,5)]).type==='run');
t('okeyli run', analyze([id(0,3),id(0,5),id(1,2)]).cards.map(c=>c.as).join()==='3,4,5');
t('A-2-3', analyze([id(0,1),id(0,3),id(2,2)]).cards.map(c=>c.as).join()==='1,2,3');
t('Q K A', analyze([id(0,12),id(0,13),id(0,1)]).cards.map(c=>c.as).join()==='12,13,14');
t('2♠ doğal + 2♥ okey geçerli', analyze([id(0,3),id(0,4),id(0,2),id(1,2)]).wilds===1); t('iki okey yok', !analyze([id(0,3),id(0,4),id(1,2),id(2,2)]));
t('okey kağıdıyla run', analyze([id(0,3),id(0,5),104]).cards.map(c=>c.as).join()==='3,4,5');
t('okey kağıdıyla set', analyze([id(0,9),id(1,9),105]).wilds===1);
t('okey kağıdı + 2 okey yok', !analyze([id(0,9),id(1,9),105,id(2,2)]));
t('2♠ doğal + okey kağıdı', analyze([id(0,3),id(0,4),id(0,2),106]).wilds===1);
t('iki okey kağıdı yok', !analyze([id(0,9),id(1,9),104,105]));
t('2\'ler + okey kağıdı', analyze([id(0,2),id(1,2),107]).wilds===1);
t('set', analyze([id(0,7),id(1,7),id(2,7,1)]).type==='set');
t('karışık takım run yok', !analyze([id(0,3),id(1,4),id(0,5)]));
t('aynı sayı run yok', !analyze([id(0,3),id(0,3,1),id(0,4)]));
let stats={rounds:0,games:0,out:0,stock:0,steps:0,rej:0};
for(let g=0; g<300; g++){
  const mode = g%3===0?'solo':'team'; const n=mode==='solo'?2+(g%3):4;
  const game=new Game({mode,n,target:1000}); game.startRound(); stats.games++;
  let guard=0;
  while(game.phase!=='over'){
    if(++guard>20000) throw new Error('takıldı '+JSON.stringify(game.view(0)).slice(0,300));
    if(game.phase==='roundEnd'){ stats.rounds++; stats.out+=game.result.reason==='out'; stats.stock+=game.result.reason==='stock'; game.nextRound(); continue;}
    const seat = game.phase==='cut'?game.cutter:game.turn;
    const a=botAction(game,seat); let r=applyAction(game,seat,a); stats.steps++;
    if(!r.ok){ stats.rej++; if(stats.rej<3) console.log('red',a,r.err,'seat',seat,'hand',game.hands[seat].length,'phase',game.phase,'must',game.mustUse,'taken',game.potTaken,'mode',mode); 
      const h=game.hands[seat]; r=applyAction(game,seat,{t:'discard',id:h[0]}); if(!r.ok) throw new Error('kilit '+r.err); }
    // tutarlılık: tüm kartlar
    const all=[...game.stock,...game.discardPile,...game.hands.flat(),...game.pots.flat(),...game.melds.flatMap(m=>m.cards.map(c=>c.id)),game.ground];
    if(all.length!==DECK_SIZE||new Set(all).size!==DECK_SIZE) throw new Error('kart sayısı '+all.length);
  }
}
console.log(stats, 'ort el/oyun', (stats.rounds/stats.games).toFixed(1));
