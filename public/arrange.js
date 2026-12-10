'use strict';
// Eli otomatik dizme: hazır perler, sonra pere yakın kartlar, sonra tekler.
// Yalnızca ekrandaki dizilişi etkiler; kuralları sunucu (game.js) denetler.
(function (root) {
  // 104+ = okey kağıdı: sayısı/takımı yok, her zaman okey
  const rank = (id) => (id >= 104 ? 0 : (id % 13) + 1);
  const suit = (id) => (id >= 104 ? -1 : Math.floor(id / 13) % 4);
  const isTwo = (id) => id >= 104 || rank(id) === 2;

  // Eldeki kartlarla kurulabilecek perler: aynı sayı ya da aynı takımdan sıralı, en çok 1 okey
  function candidates(hand) {
    const out = [];
    const twos = hand.filter(isTwo);

    for (let r = 1; r <= 13; r++) {
      if (r === 2) continue;
      const g = hand.filter((id) => rank(id) === r);
      if (g.length >= 3) out.push({ ids: g, wilds: 0, run: false });
      else if (g.length === 2 && twos.length) out.push({ ids: [...g, twos[0]], wilds: 1, run: false });
    }

    for (let s = 0; s < 4; s++) {
      const at = (p) => hand.find((id) => suit(id) === s && rank(id) === (p === 14 ? 1 : p));
      for (let start = 1; start <= 12; start++) {
        for (const useWild of [false, true]) {
          const ids = [];
          let wild = null, nat = 0;
          for (let p = start; p <= 14; p++) {
            const c = at(p);
            if (c !== undefined && !ids.includes(c)) { ids.push(c); nat++; continue; }
            // koşunun kendi 2'si doğal yerinde durabilsin diye okeyi başka bir 2'den seç
            const w = useWild && wild === null ? twos.find((t) => !ids.includes(t) && !(p < 2 && suit(t) === s)) : undefined;
            if (w === undefined) break;
            wild = w;
            ids.push(w);
          }
          // 2 hem okey hem doğal olarak iki kez girmesin
          if (new Set(ids).size !== ids.length) continue;
          if (ids.length >= 3 && nat >= 2) out.push({ ids, wilds: wild === null ? 0 : 1, run: true });
        }
      }
    }
    return out;
  }

  // Açgözlü seçim; score farklı öncelikleri dener
  function pickMelds(hand, score) {
    let rest = hand.slice();
    const melds = [];
    for (;;) {
      const c = candidates(rest).sort((a, b) => score(b) - score(a))[0];
      if (!c) return { melds, rest };
      melds.push(c);
      rest = rest.filter((id) => !c.ids.includes(id));
    }
  }

  function autoArrange(hand) {
    const strategies = [
      (c) => c.ids.length - c.wilds * 2.5,
      (c) => c.ids.length - c.wilds * 2.5 + (c.run ? 3 : 0),
      (c) => c.ids.length - c.wilds * 2.5 + (c.run ? 0 : 3),
    ];
    const used = (p) => p.melds.reduce((n, m) => n + m.ids.length - m.wilds * 0.5, 0);
    const best = strategies.map((s) => pickMelds(hand, s)).sort((a, b) => used(b) - used(a))[0];

    const groups = best.melds.map((m) => m.ids).sort((a, b) => b.length - a.length);
    const wilds = best.rest.filter(isTwo);
    let rest = best.rest.filter((id) => !isTwo(id));

    const take = (ids) => { groups.push(ids); rest = rest.filter((id) => !ids.includes(id)); };
    // pere yakın: aynı takımdan ardışık ya da bir boşluklu
    for (let s = 0; s < 4; s++) {
      const line = rest.filter((id) => suit(id) === s).sort((a, b) => rank(a) - rank(b));
      let chain = [];
      for (const id of line) {
        const d = chain.length ? rank(id) - rank(chain[chain.length - 1]) : 0;
        if (d === 0 && chain.length) continue;
        if (d > 2) { if (chain.length > 1) take(chain); chain = []; }
        chain.push(id);
      }
      if (chain.length > 1) take(chain);
    }
    // pere yakın: aynı sayıdan çiftler
    for (let r = 1; r <= 13; r++) {
      const g = rest.filter((id) => rank(id) === r);
      if (g.length > 1) take(g);
    }
    if (rest.length) groups.push(rest.sort((a, b) => suit(a) - suit(b) || rank(a) - rank(b)));
    if (wilds.length) groups.unshift(wilds);
    return { groups, melds: best.melds.length };
  }

  root.autoArrange = autoArrange;
})(typeof module !== 'undefined' ? module.exports : window);
