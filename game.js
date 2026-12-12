'use strict';
// Okey'li Buraco benzeri kart oyunu — oyun motoru (sunucu tarafı, tek doğru kaynak).
// Kart kimliği: id = deste*52 + takım*13 + (sayı-1); 0..103. Sayı 1=A, 11=J, 12=Q, 13=K.
// 104..107: 4 ayrı OKEY kağıdı (sayısı/takımı yok). Tüm 2'ler de OKEY (joker yerine geçer).

const JOKER0 = 104;
const DECK_SIZE = 108;
const MAX_OKEY = 12; // 8 tane 2 + 4 okey kağıdı
const ASK_MIN = 3; // eşine soru sorabilmek için elde gereken en az okey
const isJoker = (id) => id >= JOKER0;
const rank = (id) => (isJoker(id) ? 0 : (id % 13) + 1);
const suit = (id) => (isJoker(id) ? -1 : Math.floor(id / 13) % 4); // 0♠ 1♥ 2♦ 3♣
const isWild = (id) => isJoker(id) || rank(id) === 2;
const pts = (id) => {
  const r = rank(id);
  if (r === 0) return 30;
  if (r === 2) return 20;
  if (r === 1) return 15;
  if (r >= 8) return 10;
  return 5;
};

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
const newDeck = () => shuffle(Array.from({ length: DECK_SIZE }, (_, i) => i));

// ---------------------------------------------------------------- per doğrulama
// ids: kartlar. Geçerliyse {type:'set'|'run', rank, suit, cards:[{id,as,nat?}], wilds}, değilse null.
// Kurallar: en az 3 kart, en az 2 gerçek kart, bir perde en çok 1 OKEY (joker olarak kullanılan 2).
// Okey sansası: yalnızca okeylerden (2'ler ve okey kağıtları) oluşan per; bunda joker sınırı yoktur.
// İstisna: 2, kendi yerinde (aynı takımın koşusunda 2'nin olması gereken yerde) DOĞAL kart sayılır;
// bu durumda perde ayrıca bir okey daha girebilir. Doğal 2 okey sayılmaz (7'li perde "düz" kalır).
function solveRun(nat, wild) {
  if (wild.length > 1 || nat.length < 2) return null;
  const s0 = suit(nat[0]);
  if (!nat.every((i) => suit(i) === s0)) return null;
  for (const high of [false, true]) {
    const items = nat.map((id) => ({ id, p: rank(id) === 1 && high ? 14 : rank(id) }));
    if (high && !items.some((x) => x.p === 14)) continue;
    items.sort((a, b) => a.p - b.p);
    let dup = false;
    for (let i = 1; i < items.length; i++) if (items[i].p === items[i - 1].p) dup = true;
    if (dup) continue;
    const min = items[0].p;
    const max = items[items.length - 1].p;
    const gaps = max - min + 1 - items.length;
    const cards = items.map((x) => (rank(x.id) === 2 ? { id: x.id, as: 2, nat: true } : { id: x.id, as: x.p }));
    const mk = () => ({ type: 'run', rank: null, suit: s0, cards, wilds: wild.length });
    if (wild.length === 0) {
      if (gaps === 0) return mk();
      continue;
    }
    if (gaps === 0) {
      if (max < 14) cards.push({ id: wild[0], as: max + 1 });
      else if (min > 1) cards.unshift({ id: wild[0], as: min - 1 });
      else continue;
      return mk();
    }
    if (gaps === 1) {
      // okey, eksik olan kartın tam yerine oturur (örn. A K Q [okey] 10 → okey = Bacak)
      const at = cards.findIndex((c, i) => i > 0 && c.as - cards[i - 1].as === 2);
      cards.splice(at, 0, { id: wild[0], as: cards[at - 1].as + 1 });
      return mk();
    }
  }
  return null;
}

function analyze(ids) {
  if (ids.length < 3) return null;
  const twos = ids.filter(isWild);
  const non2 = ids.filter((i) => !isWild(i));

  // okey peri: 2'ler ve okey kağıtları istenen sayıda bir arada durabilir
  if (!non2.length) {
    const real = twos.filter((i) => !isJoker(i));
    const jk = twos.filter(isJoker);
    const cards = real.map((id) => ({ id, as: 2, nat: true })).concat(jk.map((id) => ({ id, as: 2 })));
    return { type: 'set', rank: 2, suit: null, cards, wilds: jk.length };
  }

  // 1) Bir 2 kendi yerinde doğal kart olarak (aynı takım koşusu); kalan en çok 1 tanesi okey
  if (twos.length) {
    const s0 = suit(non2[0]);
    const t = non2.every((i) => suit(i) === s0) ? twos.find((i) => suit(i) === s0) : undefined;
    if (t !== undefined) {
      const r = solveRun(non2.concat(t), twos.filter((i) => i !== t));
      if (r) return r;
    }
  }

  // 2) Tüm 2'ler okey
  if (twos.length > 1 || non2.length < 2) return null;
  const r0 = rank(non2[0]);
  if (non2.every((i) => rank(i) === r0)) {
    const cards = non2.map((id) => ({ id, as: r0 })).concat(twos.map((id) => ({ id, as: r0 })));
    return { type: 'set', rank: r0, suit: null, cards, wilds: twos.length };
  }
  return solveRun(non2, twos);
}

// 7+ kartlık per = "7'li per". yerSuit: yer kağıdının takımı.
// Düz (okeysiz) 7'li: yer takımı 400, diğer takım 200, aynı sayı peri (erkek peri) 200.
// Okeyli ise yarısı. Okey sansası (7+ okeylik per) 1500.
const isOkeyMeld = (m) => m.type === 'set' && m.rank === 2;
function canastaBonus(m, groundSuit) {
  if (m.cards.length < 7) return 0;
  if (isOkeyMeld(m)) return 1500;
  const clean = m.wilds === 0;
  if (m.type === 'run' && m.suit === groundSuit) return clean ? 400 : 200;
  return clean ? 200 : 100;
}
const meldPoints = (m) => m.cards.reduce((s, c) => s + pts(c.id), 0);

// ---------------------------------------------------------------- oyun
class Game {
  constructor({ mode = 'team', n = 4, target = 3000, needCanasta = true, strictPile = false } = {}) {
    this.strictPile = strictPile; // true: yığını almak için üst kartı hemen bir perde kullanabilmek şart
    this.mode = mode;
    this.n = mode === 'team' ? 4 : Math.max(2, Math.min(4, n));
    this.target = target;
    this.needCanasta = needCanasta;
    this.sides = mode === 'team' ? 2 : this.n;
    this.scores = Array(this.sides).fill(0);
    this.round = 0;
    this.log = [];
    this.logSeq = 0;
    this.names = Array.from({ length: this.n }, (_, i) => 'Oyuncu ' + (i + 1));
    this.phase = 'idle';
    this.result = null;
    this.winner = null;
  }

  sideOf(seat) { return this.mode === 'team' ? seat % 2 : seat; }
  say(msg) {
    this.log.push({ n: ++this.logSeq, msg });
    if (this.log.length > 40) this.log.shift();
  }
  err(msg) { return { ok: false, err: msg }; }

  startRound() {
    this.round++;
    this.cutter = (this.round - 1) % this.n;
    this.deck = newDeck();
    this.hands = Array.from({ length: this.n }, () => []);
    this.melds = [];
    this.meldSeq = 0;
    this.discardPile = [];
    this.stock = [];
    this.pots = [];
    this.potOwner = [null, null];
    this.potUsed = 0;
    this.potTaken = Array(this.n).fill(false);
    this.mustUse = null;
    this.noDraw = 0; // desteden çekilmeden üst üste yerden alma sayısı
    this.ground = null;
    this.groundSuit = null;
    this.cutInfo = null;
    this.result = null;
    this.discarded = Array(this.n).fill(false); // bu elde kart attı mı (okey sorma hakkı ilk atışa kadar)
    this.asks = Array(this.n).fill(null); // asks[soran] = { claim: null | sayı, answer: null | sayı } — herkese açık
    this.phase = 'cut';
    this.say(`${this.round}. el — ${this.names[this.cutter]} desteyi kesecek.`);
  }

  cut(seat, frac) {
    if (this.phase !== 'cut' || seat !== this.cutter) return this.err('Şu an kesme sırası sende değil.');
    const d = this.deck;
    const f = Math.max(0, Math.min(1, Number.isFinite(frac) ? frac : Math.random()));
    const pos = 6 + Math.floor(f * (d.length - 14));
    const taken = [];
    while (isWild(d[pos])) taken.push(d.splice(pos, 1)[0]); // kesilen yerde okey çıkarsa kesen alır
    this.ground = d.splice(pos, 1)[0]; // yer kağıdı
    this.groundSuit = suit(this.ground);
    this.cutInfo = { seat, taken, ground: this.ground };
    this.hands[seat] = taken.slice();
    for (let s = 0; s < this.n; s++) while (this.hands[s].length < 11) this.hands[s].push(d.pop());
    this.pots = [d.splice(0, 11), d.splice(0, 11)];
    this.stock = d;
    let c;
    for (;;) {
      c = this.stock.pop();
      if (!isWild(c)) break;
      this.stock.unshift(c);
    }
    this.discardPile = [c];
    this.turn = (this.cutter + 1) % this.n;
    this.phase = 'draw';
    const SY = ['♠', '♥', '♦', '♣'];
    this.say(
      taken.length
        ? `${this.names[seat]} kesti: ${taken.length} okey çıktı, aldı! Yer kağıdı ${SY[this.groundSuit]}.`
        : `${this.names[seat]} kesti. Yer kağıdı ${SY[this.groundSuit]}.`
    );
    return { ok: true };
  }

  // -- eşine "kaç okeyin var?" sorusu (eşli oyun, her elde bir kez, soran ilk kartını atmadan)
  // Cevap herkese açıktır ve doğru olmak zorunda değildir: eş blöf yapabilir.
  partnerOf(seat) { return (seat + 2) % 4; }
  // Soran, kendi okey sayısını isterse söyler (claim, en az ASK_MIN; blöf serbest), isterse gizli tutar.
  okeyCount(seat) { return (this.hands[seat] || []).filter(isWild).length; }
  askOpen(seat) {
    return this.mode === 'team' && (this.phase === 'draw' || this.phase === 'act') && !this.discarded[seat] && !this.asks[seat];
  }
  canAsk(seat) { return this.askOpen(seat) && this.okeyCount(seat) >= ASK_MIN; }
  ask(seat, claim = null) {
    if (!this.askOpen(seat)) return this.err('Eşine artık okey soramazsın (her elde bir kez, ilk kartını atmadan).');
    if (this.okeyCount(seat) < ASK_MIN) return this.err(`Soru sorabilmek için elinde en az ${ASK_MIN} okey olmalı.`);
    if (claim != null && (!Number.isInteger(claim) || claim < ASK_MIN || claim > MAX_OKEY)) return this.err('Geçersiz sayı.');
    this.asks[seat] = { claim: claim == null ? null : claim, answer: null };
    const p = this.names[this.partnerOf(seat)];
    this.say(claim == null ? `${this.names[seat]}: "${p}, kaç okeyin var?"` : `${this.names[seat]}: "Bende ${claim} okey var. ${p}, sende kaç tane var?"`);
    return { ok: true };
  }
  answerAsk(seat, n) {
    const q = this.mode === 'team' && this.asks ? this.asks[this.partnerOf(seat)] : null;
    if (!q || q.answer != null) return this.err('Sana sorulmuş bir soru yok.');
    if (!Number.isInteger(n) || n < 0 || n > MAX_OKEY) return this.err('Geçersiz sayı.');
    q.answer = n;
    this.say(`${this.names[seat]}: "${n} okeyim var."`);
    return { ok: true };
  }

  // -- yardımcılar
  canTakePot() { return this.potUsed < this.pots.length; } // aynı oyuncu iki ölü desteyi de alabilir
  sideHasCanasta(side, extraLen = 0) {
    return extraLen >= 7 || this.melds.some((m) => m.side === side && m.cards.length >= 7);
  }
  takePot(seat) {
    this.hands[seat] = this.pots[this.potUsed];
    this.pots[this.potUsed] = [];
    this.potOwner[this.potUsed] = seat;
    this.potUsed++;
    this.potTaken[seat] = true;
    this.say(`${this.names[seat]} ${this.potUsed}. yer kağıdını aldı!`);
  }
  // kartı kullanma seçeneği: mevcut perlere ekleme ya da elden 2 kartla yeni per
  useOptions(card, hand, side, seat) {
    for (const m of this.melds) {
      if (m.side !== side) continue;
      const a = analyze(m.cards.map((c) => c.id).concat(card));
      if (a && a.type === m.type && a.rank === m.rank && a.suit === m.suit && this.remainingOk(seat, hand.length - 1, a.cards.length))
        return { t: 'meld', ids: [card], meldId: m.id };
    }
    const rest = hand.filter((x) => x !== card);
    for (let i = 0; i < rest.length; i++)
      for (let j = i + 1; j < rest.length; j++)
        if (analyze([card, rest[i], rest[j]]) && this.remainingOk(seat, hand.length - 3, 3))
          return { t: 'meld', ids: [card, rest[i], rest[j]] };
    return null;
  }
  // Hamleden sonra elde 'remaining' kart kalırsa oyun kilitlenmez mi? (0-1 kart: ölü deste ya da 7'li per şart)
  remainingOk(seat, remaining, newMeldLen = 0) {
    if (remaining >= 2) return true;
    return this.canTakePot(seat) || !this.needCanasta || this.sideHasCanasta(this.sideOf(seat), newMeldLen);
  }

  // -- hamleler
  draw(seat) {
    if (this.phase !== 'draw' || this.turn !== seat) return this.err('Sıra sende değil.');
    if (!this.stock.length) return this.err('Deste bitti.');
    this.hands[seat].push(this.stock.pop());
    this.noDraw = 0;
    this.phase = 'act';
    this.mustUse = null;
    this.snapshot(seat);
    return { ok: true };
  }

  // yığın elden ele dönüp el kilitlenmesin: bir süre sonra desteden çekmek şart
  mustDraw() { return this.stock.length > 0 && this.noDraw >= 3 * this.n; }

  takePile(seat) {
    if (this.phase !== 'draw' || this.turn !== seat) return this.err('Sıra sende değil.');
    const top = this.discardPile[this.discardPile.length - 1];
    if (top === undefined) return this.err('Yerde kart yok.');
    if (this.mustDraw()) return this.err('Uzun süredir desteden kart çekilmedi, bu sefer desteden çekmelisin.');
    if (this.strictPile) {
      if (isWild(top)) return this.err('Üstte okey varsa yığın alınamaz.');
      if (!this.useOptions(top, this.hands[seat].concat(this.discardPile), this.sideOf(seat), seat))
        return this.err('Üstteki kartı hemen bir perde kullanamıyorsun.');
    }
    const free = this.locked() || !this.strictPile; // ilk ölü alınmadan per açılamaz: kullanma zorunluluğu yok
    const n = this.discardPile.length;
    this.hands[seat].push(...this.discardPile);
    this.discardPile = [];
    this.noDraw = (this.noDraw || 0) + 1;
    this.mustUse = free ? null : top;
    this.phase = 'act';
    this.snapshot(seat);
    this.say(`${this.names[seat]} yerden ${n} kart aldı.`);
    return { ok: true };
  }

  // alınacak yer destesi kalmadıysa (hepsi desteye döndüyse) kilit kalkar
  locked() { return this.potUsed === 0 && this.pots.length > 0; }

  // İlk ölü deste alınana kadar açılan perler geçicidir: el tamamen bitmezse geri alınır.
  snapshot(seat) { this.snap = this.locked() ? this.hands[seat].slice() : null; }
  rollback(seat) {
    if (!this.locked() || !this.snap || !this.melds.length) return false;
    this.hands[seat] = this.snap.slice();
    this.melds = [];
    this.meldSeq = 0;
    this.say(`${this.names[seat]} elini bitiremedi, açtığı perler geri alındı.`);
    return true;
  }

  // yeni per (meldId yok) ya da mevcut pere ekleme (meldId var)
  meld(seat, ids, meldId) {
    if (this.phase !== 'act' || this.turn !== seat) return this.err('Önce kart çekmelisin.');
    const hand = this.hands[seat];
    if (!Array.isArray(ids) || !ids.length || new Set(ids).size !== ids.length || !ids.every((i) => hand.includes(i)))
      return this.err('Geçersiz kart seçimi.');
    const side = this.sideOf(seat);
    let target = null;
    let base = [];
    if (meldId != null) {
      target = this.melds.find((m) => m.id === meldId && m.side === side);
      if (!target) return this.err('O pere ekleyemezsin.');
      base = target.cards.map((c) => c.id);
    } else if (ids.length < 3) return this.err('Per en az 3 kart olmalı.');
    const a = analyze(base.concat(ids));
    if (!a || (target && (a.type !== target.type || a.rank !== target.rank || a.suit !== target.suit)))
      return this.err('Bu kartlar geçerli bir per oluşturmuyor.');
    const remaining = hand.length - ids.length;
    if (!this.remainingOk(seat, remaining, a.cards.length))
      return this.err("Elinde en az 2 kart kalmalı — bitirmek için önce 7'li per açmalısın.");

    this.hands[seat] = hand.filter((i) => !ids.includes(i));
    if (target) {
      target.cards = a.cards;
      target.wilds = a.wilds;
    } else {
      this.melds.push({ id: ++this.meldSeq, side, owner: seat, type: a.type, rank: a.rank, suit: a.suit, cards: a.cards, wilds: a.wilds });
    }
    if (this.mustUse != null && ids.includes(this.mustUse)) this.mustUse = null;
    const m = target || this.melds[this.melds.length - 1];
    if (m.cards.length === 7 && (!target || target.cards.length - ids.length < 7))
      this.say(`${this.names[seat]} 7'li per yaptı! (+${canastaBonus(m, this.groundSuit)})`);
    if (remaining === 0) {
      if (this.canTakePot(seat)) this.takePot(seat);
      else this.endRound('out', seat);
    }
    return { ok: true };
  }

  discard(seat, id) {
    if (this.phase !== 'act' || this.turn !== seat) return this.err('Önce kart çekmelisin.');
    const hand = this.hands[seat];
    if (!hand.includes(id)) return this.err('Bu kart elinde yok.');
    if (this.mustUse != null && hand.includes(this.mustUse))
      return this.err('Yerden aldığın üstteki kartı bir perde kullanmalısın.');
    if (hand.length > 1) this.rollback(seat);
    const side = this.sideOf(seat);
    if (this.hands[seat].length === 1 && !this.canTakePot(seat) && this.needCanasta && !this.sideHasCanasta(side))
      return this.err("Bitirmek için önce en az bir 7'li per açmalısın.");
    this.hands[seat] = this.hands[seat].filter((i) => i !== id);
    this.discardPile.push(id);
    this.discarded[seat] = true;
    if (this.hands[seat].length === 0) {
      if (this.canTakePot(seat)) this.takePot(seat);
      else {
        this.endRound('out', seat);
        return { ok: true };
      }
    }
    this.mustUse = null;
    this.turn = (this.turn + 1) % this.n;
    this.phase = 'draw';
    if (!this.stock.length) {
      // alınmamış yer destesi varsa yeni deste olur; yoksa kartlar gerçekten bitmiştir
      if (this.canTakePot()) {
        this.stock = this.pots.pop();
        this.say('Deste bitti: alınmayan yer destesi yeni deste oldu.');
      } else this.endRound('stock', null);
    }
    return { ok: true };
  }

  endRound(reason, outSeat) {
    const sides = Array.from({ length: this.sides }, () => ({ table: 0, bonus: 0, out: 0, hand: 0, pot: 0, total: 0 }));
    for (const m of this.melds) {
      sides[m.side].table += meldPoints(m);
      sides[m.side].bonus += canastaBonus(m, this.groundSuit);
    }
    if (outSeat != null) sides[this.sideOf(outSeat)].out = 100;
    // Eli bitiren takım eldeki kartları düşmez (eşinin elinde kalanlar dahil); yalnızca kaybeden takım(lar) düşer.
    // Deste bitip kimse bitirmediyse herkes düşer.
    const winSide = outSeat != null ? this.sideOf(outSeat) : -1;
    for (let s = 0; s < this.n; s++) if (this.sideOf(s) !== winSide) sides[this.sideOf(s)].hand += this.hands[s].reduce((x, id) => x + pts(id), 0);
    for (let sd = 0; sd < this.sides; sd++) {
      const has = Array.from({ length: this.n }, (_, s) => s).some((s) => this.sideOf(s) === sd && this.potTaken[s]);
      if (!has) sides[sd].pot = 100;
    }
    sides.forEach((r, i) => {
      r.total = r.table + r.bonus + r.out - r.hand - r.pot;
      this.scores[i] += r.total;
    });
    this.phase = 'roundEnd';
    this.result = { reason, outSeat, sides, scores: this.scores.slice() };
    this.say(reason === 'out' ? `${this.names[outSeat]} eli bitirdi!` : 'Deste bitti, el sona erdi.');
    const sorted = this.scores.map((s, i) => [s, i]).sort((a, b) => b[0] - a[0]);
    if (sorted[0][0] >= this.target && sorted[0][0] > sorted[1][0]) {
      this.phase = 'over';
      this.winner = sorted[0][1];
    }
  }

  nextRound() {
    if (this.phase !== 'roundEnd') return this.err('El henüz bitmedi.');
    this.startRound();
    return { ok: true };
  }

  sideLabel(side) {
    const seats = Array.from({ length: this.n }, (_, s) => s).filter((s) => this.sideOf(s) === side);
    return seats.map((s) => this.names[s]).join(' & ');
  }

  // -- oyuncuya özel görünüm (başkalarının eli gizli)
  view(seat) {
    return {
      mode: this.mode, n: this.n, target: this.target, round: this.round, phase: this.phase,
      turn: this.turn, cutter: this.cutter, scores: this.scores, names: this.names,
      sideLabels: Array.from({ length: this.sides }, (_, i) => this.sideLabel(i)),
      me: seat, mySide: this.sideOf(seat),
      hand: this.hands[seat] || [], counts: this.hands.map((h) => h.length),
      melds: this.melds.map((m) => ({
        id: m.id, side: m.side, type: m.type, suit: m.suit, rank: m.rank, cards: m.cards, wilds: m.wilds,
        bonus: canastaBonus(m, this.groundSuit), points: meldPoints(m),
      })),
      discard: { count: this.discardPile.length, top: this.discardPile.slice(-4) },
      stock: this.stock.length,
      pots: [0, 1].map((i) => ({ owner: this.potOwner[i], size: this.pots[i] ? this.pots[i].length : 0 })),
      potTaken: this.potTaken,
      ground: this.ground, groundSuit: this.groundSuit,
      cutInfo: this.cutInfo || null,
      mustUse: seat === this.turn ? this.mustUse : null,
      locked: this.locked(), // ilk ölü alınmadı: per ancak eli bitirerek açılır
      asks: this.asks || [], canAsk: this.canAsk(seat), maxOkey: MAX_OKEY, askMin: ASK_MIN,
      askState: this.askOpen(seat) ? (this.okeyCount(seat) >= ASK_MIN ? 'ok' : 'few') : null,
      result: this.result, winner: this.winner,
      log: this.log.slice(-6),
    };
  }
}

// ---------------------------------------------------------------- bot
function findNewMeld(hand, minKeep) {
  const nat = hand.filter((id) => !isWild(id));
  const wilds = hand.filter(isWild);
  const cands = [];
  const byRank = {};
  for (const id of nat) (byRank[rank(id)] || (byRank[rank(id)] = [])).push(id);
  for (const r in byRank) {
    const g = byRank[r];
    if (g.length >= 3) cands.push({ ids: g.slice(), score: g.length });
    else if (g.length === 2 && wilds.length) cands.push({ ids: [...g, wilds[0]], score: 0.5 });
  }
  for (let s = 0; s < 4; s++)
    for (const high of [false, true]) {
      const present = Array(16).fill(null);
      for (const id of nat) {
        if (suit(id) !== s) continue;
        const p = rank(id) === 1 && high ? 14 : rank(id);
        if (!present[p]) present[p] = id;
      }
      for (let p0 = 1; p0 <= 14; p0++) {
        if (!present[p0]) continue;
        const list = [];
        let used = false;
        let p = p0;
        while (p <= 14) {
          if (present[p]) list.push(present[p]);
          else if (!used && wilds.length && p + 1 <= 14 && present[p + 1]) { list.push(wilds[0]); used = true; }
          else break;
          p++;
        }
        if (list.length === 2 && !used && wilds.length) { list.push(wilds[0]); used = true; }
        if (list.length >= 3) cands.push({ ids: list, score: list.length - (used ? 2.5 : 0) });
      }
    }
  cands.sort((a, b) => b.score - a.score);
  for (const c of cands) {
    let ids = c.ids;
    if (hand.length - ids.length < minKeep) {
      // kartların bir kısmını elde tut
      const drop = ids.findIndex((i) => !isWild(i));
      ids = ids.slice(); ids.splice(ids.length - 1, 1);
      if (hand.length - ids.length < minKeep) continue;
    }
    if (analyze(ids)) return ids;
  }
  return null;
}

// Okey sansası 1500 puan: bot takımın okey perini besler, şans varsa okeylerini başka perde harcamaz.
// meld: takımın açık okey peri, open: perini bot açmalı, hold: okeyleri sakla
function sansaPlan(game, seat) {
  const meld = game.melds.find((m) => m.side === game.sideOf(seat) && isOkeyMeld(m));
  const own = game.okeyCount(seat);
  let partner = 0; // eşin masada söylediği okey sayısı
  if (game.mode === 'team') {
    const asked = game.asks[game.partnerOf(seat)];
    const mine = game.asks[seat];
    if (asked) partner = asked.claim ?? ASK_MIN; // soru sorabilmek için en az ASK_MIN okey gerekir
    if (mine && mine.answer != null) partner = Math.max(partner, mine.answer);
  }
  return {
    meld,
    open: !meld && own >= 3 && own + partner >= 7,
    hold: !!meld || (own > 0 && own + partner >= 5),
  };
}

// İlk ölü alınmadan: eli tek turda bitirecek bir plan var mı? Varsa ilk hamleyi döndürür.
function planOut(game, seat) {
  const h = game.hands[seat].slice();
  const side = game.sideOf(seat);
  const tables = game.melds.filter((m) => m.side === side)
    .map((m) => ({ id: m.id, type: m.type, rank: m.rank, suit: m.suit, ids: m.cards.map((c) => c.id) }));
  let first = null;
  while (h.length > 1) {
    let act = null;
    outer: for (const t of tables)
      for (const id of h) {
        const a = analyze(t.ids.concat(id));
        if (a && a.type === t.type && a.rank === t.rank && a.suit === t.suit) {
          t.ids.push(id); h.splice(h.indexOf(id), 1);
          act = { t: 'meld', ids: [id], meldId: t.id };
          break outer;
        }
      }
    if (!act) {
      const ids = findNewMeld(h, 0);
      if (!ids) return null;
      const a = analyze(ids);
      tables.push({ id: null, type: a.type, rank: a.rank, suit: a.suit, ids: ids.slice() });
      for (const id of ids) h.splice(h.indexOf(id), 1);
      act = { t: 'meld', ids };
    }
    first = first || act;
  }
  return first || { t: 'discard', id: h[0] };
}

function chooseDiscard(game, seat) {
  const hand = game.hands[seat];
  const side = game.sideOf(seat);
  let pool = hand.filter((id) => !isWild(id));
  if (!pool.length) pool = hand.slice();
  let best = null;
  let bestScore = Infinity;
  for (const id of pool) {
    let s = 0;
    for (const o of hand) {
      if (o === id || isWild(o)) continue;
      if (rank(o) === rank(id)) s += 2;
      if (suit(o) === suit(id)) {
        const d = Math.abs(rank(o) - rank(id));
        const dd = Math.min(d, 13 - d);
        if (dd === 1) s += 3;
        else if (dd === 2) s += 1.5;
      }
    }
    for (const m of game.melds) {
      if (m.side !== side) continue;
      const a = analyze(m.cards.map((c) => c.id).concat(id));
      if (a && a.type === m.type) s += 10;
    }
    s -= pts(id) * 0.05;
    s += Math.random() * 0.3;
    if (s < bestScore) { bestScore = s; best = id; }
  }
  return best;
}

// Sıradaki tek hamleyi döndürür. Oda, bu hamleleri aralıklı uygular.
function botAction(game, seat) {
  const side = game.sideOf(seat);
  if (game.phase === 'cut') return { t: 'cut', frac: Math.random() };
  if (game.phase === 'draw') {
    const top = game.discardPile[game.discardPile.length - 1];
    if (game.mustDraw()) return { t: 'draw' };
    // takımın okey peri açıksa yerdeki okey kaçırılmaz
    if (top !== undefined && isWild(top) && !game.strictPile && sansaPlan(game, seat).meld) return { t: 'take' };
    if (top !== undefined && !isWild(top) && game.discardPile.length >= 1) {
      const opt = game.useOptions(top, game.hands[seat].concat(game.discardPile), side, seat);
      const n = game.discardPile.length;
      if (opt && (opt.meldId || (n >= 3 && n <= 9) || Math.random() < 0.15)) return { t: 'take' };
    }
    return game.stock.length ? { t: 'draw' } : { t: 'take' };
  }
  if (game.locked()) return planOut(game, seat) || { t: 'discard', id: chooseDiscard(game, seat) };
  const hand = game.hands[seat];
  const free = game.canTakePot(seat) || !game.needCanasta || game.sideHasCanasta(side);
  const minKeep = free ? 1 : 2;
  if (game.mustUse != null && hand.includes(game.mustUse)) {
    const opt = game.useOptions(game.mustUse, hand, side, seat);
    if (opt) return opt;
  }
  const sansa = sansaPlan(game, seat);
  if (sansa.meld || sansa.open) {
    const base = sansa.meld ? sansa.meld.cards.length : 0;
    const wilds = hand.filter(isWild);
    const keep = free || base + wilds.length >= 7 ? 1 : 2;
    const ids = wilds.slice(0, Math.max(0, hand.length - keep));
    if (ids.length >= (sansa.meld ? 1 : 3))
      return sansa.meld ? { t: 'meld', ids, meldId: sansa.meld.id } : { t: 'meld', ids };
  }
  if (hand.length > minKeep) {
    for (const m of game.melds) {
      if (m.side !== side) continue;
      for (const id of hand) {
        if (isWild(id) && (sansa.hold || !(m.wilds === 0 && m.cards.length === 6))) continue;
        const a = analyze(m.cards.map((c) => c.id).concat(id));
        if (a && a.type === m.type && a.rank === m.rank && a.suit === m.suit && hand.length - 1 >= minKeep)
          return { t: 'meld', ids: [id], meldId: m.id };
      }
    }
    const spend = sansa.hold ? hand.filter((id) => !isWild(id)) : hand;
    const ids = findNewMeld(spend, Math.max(0, minKeep - (hand.length - spend.length)));
    if (ids) return { t: 'meld', ids };
  }
  return { t: 'discard', id: chooseDiscard(game, seat) };
}

// Bot, eşinin "kaç okeyin var?" sorusuna çoğunlukla doğru söyler, bazen blöf yapar.
function botAnswer(game, seat) {
  const real = game.hands[seat].filter(isWild).length;
  if (Math.random() < 0.7) return real;
  const d = [-2, -1, 1, 2][Math.floor(Math.random() * 4)];
  return Math.max(0, Math.min(MAX_OKEY, real + d));
}

function applyAction(game, seat, a) {
  switch (a.t) {
    case 'cut': return game.cut(seat, a.frac);
    case 'draw': return game.draw(seat);
    case 'take': return game.takePile(seat);
    case 'meld': return game.meld(seat, a.ids, a.meldId);
    case 'discard': return game.discard(seat, a.id);
    default: return { ok: false, err: 'Bilinmeyen hamle' };
  }
}

module.exports = { Game, analyze, botAction, botAnswer, applyAction, rank, suit, isWild, isJoker, pts, canastaBonus, DECK_SIZE };
