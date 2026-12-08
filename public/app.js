'use strict';
const SY = ['♠', '♥', '♦', '♣'];
const RL = { 1: 'A', 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };
const rk = (id) => (id % 13) + 1;
const su = (id) => Math.floor(id / 13) % 4;
const lab = (r) => RL[r] || r;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const $root = document.getElementById('root');

let ws, S = null /* son state */, sess = JSON.parse(localStorage.getItem('okey_sess') || 'null');
let selected = new Set();
let sortMode = 'suit';
let home = { name: localStorage.getItem('okey_name') || '', mode: 'team', n: 4, target: 3000, code: (new URLSearchParams(location.search).get('r') || '').toUpperCase() };
let connected = false;
let inv = null; // davet edilen oda bilgisi
let lan = null; // sunucunun yerel ağ adresi
fetch('/api/info').then((r) => r.json()).then((j) => { lan = j; if (!S) render(); }).catch(() => {});
function loadInvite(code) {
  fetch('/api/room/' + code).then((r) => r.json()).then((j) => { inv = { ...j, code }; if (!S) render(); }).catch(() => {});
}
function shareLink(code) {
  const local = ['localhost', '127.0.0.1'].includes(location.hostname);
  const base = local && lan && lan.lan.length ? `http://${lan.lan[0]}:${location.port || lan.port}` : location.origin;
  return base + '/?r=' + code;
}
function copyText(t) {
  if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(t).then(() => true, () => false);
  const ta = document.createElement('textarea');
  ta.value = t; ta.style.position = 'fixed'; ta.style.opacity = '0';
  document.body.appendChild(ta); ta.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch (e) {}
  ta.remove();
  return Promise.resolve(ok);
}

// ------------------------------------------------------------ bağlantı
function connect() {
  ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);
  ws.onopen = () => {
    connected = true;
    if (sess && (!home.code || home.code === sess.code)) send({ t: 'resume', code: sess.code, token: sess.token });
    else { if (home.code.length === 4) loadInvite(home.code); render(); }
  };
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.t === 'joined') { inv = null; sess = { code: m.code, token: m.token }; localStorage.setItem('okey_sess', JSON.stringify(sess)); history.replaceState(null, '', '?r=' + m.code); }
    else if (m.t === 'state') { S = m; render(); }
    else if (m.t === 'err') toast(m.msg);
    else if (m.t === 'note') toast(m.msg, true);
    else if (m.t === 'resumeFail') { sess = null; S = null; localStorage.removeItem('okey_sess'); if (home.code.length === 4) loadInvite(home.code); render(); }
    else if (m.t === 'left') { sess = null; S = null; selected.clear(); localStorage.removeItem('okey_sess'); history.replaceState(null, '', '/'); render(); }
    else if (m.t === 'kicked') { S = null; sess = null; localStorage.removeItem('okey_sess'); history.replaceState(null, '', '/'); home.code = ''; toast('Kurucu seni odadan çıkardı.'); render(); }
  };
  ws.onclose = () => { connected = false; setTimeout(connect, 1500); };
}
const send = (o) => ws && ws.readyState === 1 && ws.send(JSON.stringify(o));
setInterval(() => send({ t: 'ping' }), 25000);

let toastT;
function toast(msg, good) {
  const el = document.getElementById('toast');
  el.textContent = msg; el.style.background = good ? '#1b6b3a' : ''; el.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('show'), 2600);
}
// davet ekranı açıkken oda durumunu canlı tut (koltuklar dolunca/boşalınca güncellensin)
setInterval(() => {
  if (!S && inv && inv.exists && home.code === inv.code && !document.hidden) {
    fetch('/api/room/' + inv.code).then((r) => r.json()).then((j) => {
      if (S || !inv) return;
      const changed = JSON.stringify(j.players) !== JSON.stringify(inv.players) || j.started !== inv.started || j.exists !== inv.exists;
      inv = { ...j, code: inv.code, pick: inv.pick };
      if (changed && !document.activeElement?.matches('input')) render();
    }).catch(() => {});
  }
}, 3000);
const waLink = (link, code) => 'https://wa.me/?text=' + encodeURIComponent(`Okey Buraco oynayalım! Oda kodu: ${code}\n${link}`);

// ------------------------------------------------------------ kart çizimi
function card(id, cls = '', as = null) {
  const r = rk(id), s = su(id), wild = r === 2 && !/nat/.test(cls);
  const red = s === 1 || s === 2;
  return `<div class="card ${red ? 'red' : ''} ${wild ? 'wild' : ''} ${cls}" data-id="${id}">
    <div class="tl">${lab(r)}<i>${SY[s]}</i></div><div class="mid">${SY[s]}</div>${wild && as ? `<span class="as">=${lab(as)}</span>` : ''}</div>`;
}
const back = (cls = '') => `<div class="card back ${cls}"></div>`;

function sortedHand(h) {
  const key = (id) => {
    const r = rk(id);
    if (r === 2) return -1;
    return sortMode === 'suit' ? su(id) * 20 + (r === 1 ? 1 : r) : (r === 1 ? 1 : r) * 10 + su(id);
  };
  return h.slice().sort((a, b) => key(a) - key(b));
}

// Eldeki alanlar: sol alan / el / sağ alan. Tamamen sana özel (sadece senin ekranında), istediğin düzeni kur.
let zones = { L: [], H: [], R: [] };
let brk = new Set(); // bu kartın solunda grup boşluğu var (yan yana birden fazla per için)
let spacing = localStorage.getItem('okey_spacing') || 'normal'; // tight | normal | wide
function applySpacing() { document.documentElement.dataset.spacing = spacing; }
applySpacing();
let zonesRound = -1;
function syncZones(g) {
  if (zonesRound !== g.round) { zones = { L: [], H: [], R: [] }; brk = new Set(); zonesRound = g.round; }
  const set = new Set(g.hand);
  for (const k of ['L', 'H', 'R']) zones[k] = zones[k].filter((id) => set.has(id));
  brk = new Set([...brk].filter((id) => set.has(id)));
  const have = new Set([...zones.L, ...zones.H, ...zones.R]);
  const fresh = sortedHand(g.hand.filter((id) => !have.has(id)));
  // el gruplara ayrılmışsa yeni gelen kartlar son perin içine karışmasın
  if (fresh.length && zones.H.some((id) => brk.has(id))) brk.add(fresh[0]);
  zones.H.push(...fresh);
}
function groupsOf(k) {
  const out = [];
  zones[k].forEach((id, i) => { if (!i || brk.has(id)) out.push([]); out[out.length - 1].push(id); });
  return out;
}
const sortGroups = (k) => { zones[k] = groupsOf(k).flatMap((gr) => sortedHand(gr)); };
const allOrdered = () => [...zones.L, ...zones.H, ...zones.R];
function zoneHTML(k, g) {
  const name = { L: 'Sol alan', H: 'Elin', R: 'Sağ alan' }[k];
  const label = { L: '◀ kartları buraya sürükle', H: 'Elin', R: 'kartları buraya sürükle ▶' }[k];
  const head = `<div class="zhead"><span>${name} · <b>${zones[k].length}</b></span><button class="zsort" data-a="zsort" data-z="${k}" title="Bu alanı sırala">⇅</button></div>`;
  return `<div class="zcol zc${k}">${head}<div class="hand zone z${k} ${zones[k].length ? '' : 'empty'}" data-zone="${k}" data-label="${label}">${groupsOf(k).map((gr) => `<div class="grp">${gr.map((id) => card(id, (selected.has(id) ? 'sel ' : '') + (g.mustUse === id ? 'must' : ''))).join('')}</div>`).join('')}</div></div>`;
}

// ------------------------------------------------------------ ekranlar
function render() {
  if (!S || !S.lobby) return renderHome();
  if (!S.game) return renderLobby();
  renderGame();
}

// Yeni oyun ayarları (ana sayfada ve lobide ortak). scope: 'home' | 'lobby'
function setupHTML(scope, st) {
  const modes = [['team', '👥 Eşli', '4 kişi · eşler karşılıklı'], ['solo', '🧍 Tek tek', '2–4 kişi · herkes kendine']];
  return `<label>Oyun türü</label>
    <div class="choices">${modes.map(([v, t, d]) => `<button class="choice ${st.mode === v ? 'on' : ''}" data-a="set" data-scope="${scope}" data-k="mode" data-v="${v}"><b>${t}</b><span>${d}</span></button>`).join('')}</div>
    ${st.mode === 'solo' ? `<label>Oyuncu sayısı</label><div class="chips">${[2, 3, 4].map((n) => `<button class="chip ${st.n === n ? 'on' : ''}" data-a="set" data-scope="${scope}" data-k="n" data-v="${n}">${n} kişi</button>`).join('')}</div>` : ''}
    <label>Hedef puan</label>
    <div class="chips">${[1500, 3000, 5000, 10000].map((t) => `<button class="chip ${st.target === t ? 'on' : ''}" data-a="set" data-scope="${scope}" data-k="target" data-v="${t}">${t}</button>`).join('')}
      <input class="chip-in" id="${scope}-target" type="number" min="500" step="500" value="${st.target}" data-scope="${scope}"></div>`;
}

function renderInvite() {
  const I = inv;
  if (!I.exists) {
    return ($root.innerHTML = `<div class="screen"><div class="panel"><h1>😕 Oda bulunamadı</h1><p class="sub"><b>${esc(I.code)}</b> kodlu oda yok ya da kapanmış. Bağlantıyı gönderenden yenisini iste ya da kendin yeni oyun kur.</p><button class="btn wide" data-a="newgame">Yeni oyun kur</button></div></div>`);
  }
  const full = I.free === 0;
  const msg = full ? (I.started ? 'Oyun başladı ve boş koltuk yok.' : 'Oda dolu.') : I.started ? `Oyun sürüyor — bir botun yerine oturabilirsin (${I.free} bot).` : `${I.free} koltuk boş.`;
  $root.innerHTML = `<div class="screen"><div class="panel">
    <h1>🎴 Odaya davetlisin</h1>
    <div class="code">${I.code}</div>
    <p class="sub" style="text-align:center">${I.host ? '<b>' + esc(I.host) + '</b> seni oyuna çağırıyor · ' : ''}${I.mode === 'team' ? 'Eşli' : 'Tek tek'} · hedef ${I.target} puan</p>
    <div class="seatlist">${I.players.map((p, i) => {
      const takeable = p.kind === 'bot' || (!I.started && p.kind === 'empty');
      const team = I.mode === 'team' ? (i % 2 === 0 ? 'Takım A' : 'Takım B') : (i + 1) + '. koltuk';
      return `<div class="seatrow pick ${takeable ? 'free' : ''} ${inv.pick === i ? 'me' : ''}" ${takeable ? `data-a="pick" data-seat="${i}"` : ''}><span class="tm">${team}</span><span class="nm">${p.kind === 'empty' ? '<i style="opacity:.6">boş</i>' : p.kind === 'bot' ? '<i style="opacity:.6">' + esc(p.name) + ' (bot)</i>' : '<span class="dot on"></span>' + esc(p.name)}</span>${takeable ? '<span class="tm">' + (inv.pick === i ? '✓ seçildi' : 'seç') + '</span>' : ''}</div>`;
    }).join('')}</div>
    ${full ? '' : '<p class="help" style="text-align:center">İstersen oturmak istediğin koltuğa dokun; seçmezsen ilk boş koltuk verilir.</p>'}
    <p class="help" style="text-align:center">${msg}</p>
    <label>Adın</label><input id="h-name" maxlength="14" placeholder="Takma adın" value="${esc(home.name)}">
    <button class="btn wide" data-a="join" ${full ? 'disabled' : ''}>Katıl</button>
    <button class="btn ghost wide" data-a="newgame">Kendi oyunumu kurayım</button>
    ${connected ? '' : '<p class="help">Sunucuya bağlanılıyor…</p>'}
  </div></div>`;
}

function renderHome() {
  if (inv && inv.code === home.code) return renderInvite();
  $root.innerHTML = `<div class="screen"><div class="panel">
    <h1>🃏 Okey Buraco</h1>
    <p class="sub">2 deste, tüm 2'ler okey. Arkadaşlarınla ya da botlarla oyna.</p>
    <label>Adın</label><input id="h-name" maxlength="14" placeholder="Takma adın" value="${esc(home.name)}">
    <div class="sect"><h3>🆕 Yeni oyun</h3>
    ${setupHTML('home', home)}
    <button class="btn wide" data-a="create">Oda kur</button>
    <p class="help">Odayı kurunca arkadaşlarına kod/bağlantı göndereceksin; boş koltuklar başlayınca bot olur.</p></div>
    <div class="sect"><h3>🔑 Odaya katıl</h3>
    <div class="row"><input id="h-code" maxlength="4" placeholder="ODA KODU" value="${esc(home.code)}" style="text-transform:uppercase;letter-spacing:4px;text-align:center">
    <button class="btn ghost" data-a="join" style="flex:none">Katıl</button></div></div>
    ${connected ? '' : '<p class="help">Sunucuya bağlanılıyor…</p>'}
  </div></div>`;
}

function renderLobby() {
  const L = S.lobby, me = S.seat;
  const link = shareLink(L.code);
  const local = ['localhost', '127.0.0.1'].includes(location.hostname);
  const humans = L.seats.filter((s) => s.kind === 'human').length;
  const rows = L.seats.map((s, i) => {
    const mine = i === me;
    const team = L.settings.mode === 'team' ? (i % 2 === 0 ? 'Takım A' : 'Takım B') : (i + 1) + '. koltuk';
    let act = '';
    if (s.kind === 'empty') act = (L.host ? `<button class="btn small ghost" data-a="bot" data-seat="${i}" data-on="1">+ Bot</button>` : '') + `<button class="btn small" data-a="sit" data-seat="${i}">Otur</button>`;
    else if (s.kind === 'bot') act = (L.host ? `<button class="btn small ghost" data-a="bot" data-seat="${i}" data-on="0">Kaldır</button>` : '') + `<button class="btn small" data-a="sit" data-seat="${i}">Otur</button>`;
    else if (L.host && !mine) act = `<button class="btn small ghost" data-a="kick" data-seat="${i}">At</button>`;
    const who = s.kind === 'empty' ? '<i style="opacity:.5">boş (başlayınca bot)</i>'
      : (s.kind === 'human' ? `<span class="dot ${s.online ? 'on' : ''}"></span>` : '') + (i === L.hostSeat ? '👑 ' : '') + esc(s.name) + (mine ? ' (sen)' : '');
    return `<div class="seatrow ${mine ? 'me' : ''}"><span class="tm">${team}</span><span class="nm">${who}</span>${act}</div>`;
  }).join('');
  $root.innerHTML = `<div class="screen"><div class="panel">
    <h1>Oda</h1><div class="code">${L.code}</div>
    <div class="invite">
      <div class="linkbox">${esc(link)}</div>
      <div class="row"><button class="btn small" data-a="copy" data-link="${esc(link)}">🔗 Bağlantıyı kopyala</button>
        <button class="btn small ghost" data-a="copy" data-link="${L.code}">Kodu kopyala</button>
        <a class="btn small ghost" style="text-decoration:none;text-align:center" target="_blank" rel="noopener" href="${esc(waLink(link, L.code))}">💬 WhatsApp</a>
        ${navigator.share ? `<button class="btn small ghost" data-a="share" data-link="${esc(link)}">📤 Paylaş</button>` : ''}</div>
      ${local && !(lan && lan.lan.length) ? '<p class="help">Arkadaşların bu adrese erişemez: sunucuyu herkesin erişebildiği bir adreste çalıştır ya da aynı Wi-Fi\'deki IP adresini kullan.</p>' : local ? '<p class="help">Bağlantı, aynı Wi-Fi/ağdaki arkadaşların için hazırlandı. İnternetten oynayacaksan sunucuyu internete açık bir yere kurman gerekir.</p>' : ''}
    </div>
    <h3 style="margin:14px 0 0">Oyuncular · ${humans}/${L.n}</h3>
    <div class="seatlist">${rows}</div>
    ${L.settings.mode === 'team' ? '<p class="help">Karşılıklı oturanlar eştir: Takım A = 1. ve 3. koltuk, Takım B = 2. ve 4. koltuk.</p>' : ''}
    ${L.host ? `<div class="sect"><h3>⚙️ Ayarlar</h3>${setupHTML('lobby', L.settings)}</div>
      <button class="btn wide" data-a="start">▶ Oyunu başlat${humans < L.n ? ' (boşlar bot olur)' : ''}</button>` :
      `<p class="help" style="text-align:center;margin-top:16px">${L.settings.mode === 'team' ? 'Eşli' : 'Tek tek'} · hedef ${L.settings.target} puan · Kurucunun başlatması bekleniyor…</p>`}
    <button class="btn ghost wide" data-a="leave">← Odadan çık</button>
  </div></div>`;
}

function seatHTML(g, seat, pos) {
  const turn = g.turn === seat && (g.phase === 'draw' || g.phase === 'act') || (g.phase === 'cut' && g.cutter === seat);
  const rel = (seat - g.me + g.n) % g.n;
  const partner = g.mode === 'team' && rel === 2;
  const fan = Math.min(g.counts[seat], 8);
  const pots = g.potTaken[seat] ? '<div class="tag">ölü desteyi aldı</div>' : '';
  return `<div class="seat s-${pos} ${turn ? 'turn' : ''}"><div class="badge">
    <div class="nm">${esc(g.names[seat])}</div><div class="ct">${partner ? 'eşin · ' : ''}${g.counts[seat]} kart</div>${pots}
    <div class="fan">${Array(fan).fill(back()).join('')}</div></div></div>`;
}

function meldHTML(m, mine, hot) {
  const cards = m.cards.slice();
  return `<div class="meld ${mine ? 'mine' : ''} ${hot ? 'hot' : ''} ${m.cards.length >= 7 ? 'canasta' : ''}" ${mine ? `data-a="extend" data-meld="${m.id}"` : ''}>
    ${cards.map((c) => card(c.id, 'mini' + (c.nat ? ' nat' : ''), m.type === 'run' ? c.as : m.rank)).join('')}
    ${m.bonus ? `<span class="bn">+${m.bonus}</span>` : ''}</div>`;
}

function renderGame() {
  const g = S.game;
  const me = g.me;
  const myTurn = g.turn === me && (g.phase === 'draw' || g.phase === 'act');
  selected = new Set([...selected].filter((id) => g.hand.includes(id)));
  const posMap = { 4: ['bottom', 'left', 'top', 'right'], 3: ['bottom', 'left', 'right'], 2: ['bottom', 'top'] }[g.n];
  const seatsAt = {};
  for (let r = 1; r < g.n; r++) seatsAt[posMap[r]] = (me + r) % g.n;

  const scoreBar = g.sideLabels.map((l, i) => `<div class="sc ${i === g.mySide ? 'mine' : ''}">${esc(l)} <b>${g.scores[i]}</b></div>`).join('');
  const top = g.discard.top;
  const topCard = top[top.length - 1];
  const sides = [g.mySide, ...g.sideLabels.map((_, i) => i).filter((i) => i !== g.mySide)];
  const meldZones = sides.map((sd) => {
    const ms = g.melds.filter((m) => m.side === sd);
    const mine = sd === g.mySide;
    return `<div class="meldzone"><h4>${mine ? 'Perlerimiz' : esc(g.sideLabels[sd]) + ' — perleri'}</h4>
      <div class="melds">${ms.map((m) => meldHTML(m, mine, mine && g.phase === 'act' && myTurn)).join('') || '<span style="opacity:.35;font-size:12px">henüz per yok</span>'}</div></div>`;
  }).join('');

  syncZones(g);
  let hint = '';
  if (g.phase === 'draw' && myTurn) hint = 'Sıra sende: desteden çek ya da yerdeki yığını al.';
  else if (g.phase === 'act' && myTurn) hint = g.mustUse != null ? '❗ Yerden aldığın üst kartı (!) bir perde kullanmalısın.' : g.locked ? '🔒 İlk ölü deste alınana kadar per açılmaz: elini TEK turda bitirmelisin (bitiremezsen açtıkların geri alınır).' : 'Kartları seç → "Per aç" · perine dokunarak ekle · sonra bir kart at. Kartları sürükleyip sol/sağ alana ayırabilirsin.';
  else if (g.phase === 'cut') hint = '';
  else hint = `${esc(g.names[g.turn])} oynuyor…`;

  const toolsX = document.querySelector('.tools')?.scrollLeft || 0;
  $root.innerHTML = `<div id="game">
    <div class="topbar"><span>Oda <b>${S.lobby.code}</b></span><span>El ${g.round}</span><span>Hedef ${g.target}</span>${scoreBar}<span class="sp"></span>
      <button class="btn small ghost" data-a="menu">☰ Menü</button>
      <span class="ground">Yer kağıdı: ${g.ground != null ? card(g.ground, 'mini') : ''}</span></div>
    <div class="board">
      ${seatsAt.top != null ? seatHTML(g, seatsAt.top, 'top') : '<div class="s-top"></div>'}
      ${seatsAt.left != null ? seatHTML(g, seatsAt.left, 'left') : '<div class="s-left"></div>'}
      <div class="center">
        <div class="piles">
          <div class="pile click ${myTurn && g.phase === 'draw' ? 'glow' : ''}" data-a="draw"><div class="stack">${g.stock ? back() : '<div class="card" style="opacity:.2"></div>'}</div><div class="lbl">Deste (${g.stock})</div></div>
          <div class="pile click ${myTurn && g.phase === 'draw' ? 'glow' : ''}" data-a="take"><div class="stack disc">${top.length ? top.map((id) => card(id)).join('') : '<div class="card" style="opacity:.2"></div>'}</div><div class="lbl">Yer (${g.discard.count})</div></div>
          ${g.ground != null ? `<div class="pile"><div class="stack">${card(g.ground)}</div><div class="lbl">Yer kağıdı ${SY[g.groundSuit]}</div></div>` : ''}
          <div class="pile"><div class="pots">${g.pots.map((p, i) => `<div class="pot ${p.owner != null ? 'gone' : ''}">${p.owner != null ? esc(g.names[p.owner]) + ' aldı' : 'Ölü ' + (i + 1) + '<br>11 kart'}</div>`).join('')}</div><div class="lbl">Ölü desteler</div></div>
        </div>
        <div class="meldarea ${g.melds.length > 12 ? 'dense' : ''}">${meldZones}</div>
      </div>
      ${seatsAt.right != null ? seatHTML(g, seatsAt.right, 'right') : '<div class="s-right"></div>'}
    </div>
    <div class="log">${g.log.slice(-3).map((l) => `<div>${esc(l.msg)}</div>`).join('')}</div>
    <div class="me ${myTurn ? 'turn' : ''} ${g.hand.length > 18 ? 'many' : ''}">
      <div class="info"><b>${esc(g.names[me])}</b><span class="grow help" style="margin:0;opacity:.85">${hint}</span>
        <div class="tools"><button class="btn small" data-a="auto" title="Perleri bulup eli otomatik dizer">✨ Otomatik diz</button>
        <button class="btn small ghost" data-a="toZone" data-z="L" title="Seçili kartları sol alana ayır">◀ Sola ayır</button>
        <button class="btn small ghost" data-a="toZone" data-z="R" title="Seçili kartları sağ alana ayır">Sağa ayır ▶</button>
        <button class="btn small ghost" data-a="group" title="Seçili kartları ayrı per olarak yan yana ayır / birleştir">▮▮ Per ayır</button>
        <button class="btn small ghost" data-a="gather">Topla</button>
        <button class="btn small ghost" data-a="spacing" title="Kartlar arası boşluk">↔ ${{ tight: 'Sıkı', normal: 'Normal', wide: 'Geniş' }[spacing]}</button>
        <button class="btn small ghost" data-a="sort">Sırala: ${sortMode === 'suit' ? 'takıma göre' : 'sayıya göre'}</button></div></div>
      <div class="zones">${zoneHTML('L', g)}${zoneHTML('H', g)}${zoneHTML('R', g)}</div>
      <div class="actions">
        <button class="btn" data-a="draw" ${myTurn && g.phase === 'draw' ? '' : 'disabled'}>Desteden çek</button>
        <button class="btn" data-a="take" ${myTurn && g.phase === 'draw' && g.discard.count ? '' : 'disabled'}>Yığını al</button>
        <button class="btn" data-a="meld" ${myTurn && g.phase === 'act' && selected.size >= 3 ? '' : 'disabled'}>Per aç (${selected.size})</button>
        <button class="btn" data-a="discard" ${myTurn && g.phase === 'act' && selected.size === 1 ? '' : 'disabled'}>At</button>
      </div>
    </div>
    ${overlay(g)}
  </div>`;
  document.querySelector('.tools').scrollLeft = toolsX;
  showReveal(g);
}

let revealRound = 0;
function showReveal(g) {
  const ci = g.cutInfo;
  if (!ci || revealRound === g.round || g.phase === 'cut') return;
  revealRound = g.round;
  const d = document.createElement('div');
  d.className = 'overlay menu';
  d.innerHTML = `<div class="panel" style="text-align:center"><h1 style="font-size:20px">✂️ ${esc(g.names[ci.seat])} desteyi kesti</h1>
    ${ci.taken.length ? `<p class="sub">Okey çıktı, kesen aldı:</p><div style="display:flex;justify-content:center;gap:6px">${ci.taken.map((id) => card(id)).join('')}</div>` : ''}
    <p class="sub" style="margin-top:14px">Yer kağıdı — oyun bitene kadar masada kalır:</p>
    <div style="display:flex;justify-content:center">${card(ci.ground)}</div>
    <p class="help">Kapatmak için dokun</p></div>`;
  d.onclick = () => d.remove();
  document.body.appendChild(d);
  setTimeout(() => d.remove(), 4500);
}

function overlay(g) {
  const me = g.me;
  if (g.phase === 'cut') {
    if (g.cutter === me) {
      const N = 26;
      return `<div class="overlay"><div class="panel cutbox" style="width:min(820px,100%)"><h1>Desteyi kes ✂️</h1>
        <p class="sub">Desteyi istediğin yerden kes: bir karta dokun. Kestiğin kart <b>yer kağıdı</b> olur ve herkese açılır. Okey (2) çıkarsa sen alırsın, altındaki kart yer kağıdı olur.</p>
        <div class="cutfan">${Array.from({ length: N }, (_, k) => `<div class="card back" data-a="cutAt" data-f="${(k / (N - 1)).toFixed(3)}"></div>`).join('')}</div></div></div>`;
    }
    return `<div class="overlay"><div class="panel"><h1>Deste kesiliyor…</h1><p class="sub">${esc(g.names[g.cutter])} desteyi kesiyor.</p></div></div>`;
  }
  if (g.phase === 'roundEnd' || g.phase === 'over') {
    const R = g.result;
    const cell = (v, neg) => `<td class="${v ? (neg ? 'neg' : 'pos') : ''}">${v ? (neg ? '−' : '+') + v : '0'}</td>`;
    const rows = R.sides.map((s, i) => `<tr><td>${esc(g.sideLabels[i])}</td>${cell(s.table)}${cell(s.bonus)}${cell(s.out)}${cell(s.hand, 1)}${cell(s.pot, 1)}<td><b>${s.total >= 0 ? '+' : ''}${s.total}</b></td><td><b>${R.scores[i]}</b></td></tr>`).join('');
    const title = g.phase === 'over' ? `🏆 Oyun bitti — ${esc(g.sideLabels[g.winner])} kazandı!` : (R.reason === 'out' ? `${esc(g.names[R.outSeat])} eli bitirdi` : 'Deste bitti');
    const host = S.lobby.host;
    return `<div class="overlay"><div class="panel"><h1 style="font-size:22px">${title}</h1>
      <table class="res"><tr><th></th><th>Per</th><th>7'li</th><th>Bitiş</th><th>Elde</th><th>Ölü</th><th>El</th><th>Toplam</th></tr>${rows}</table>
      <p class="help">Hedef: ${g.target} puan</p>
      ${g.phase === 'over' ? (host ? '<button class="btn wide" data-a="lobby">Yeni oyun (lobiye dön)</button>' : '<p class="help">Kurucunun yeni oyunu başlatması bekleniyor…</p>') : '<button class="btn wide" data-a="next">Sonraki el ▶</button>'}
    </div></div>`;
  }
  return '';
}

// ------------------------------------------------------------ olaylar
function applySetting(scope, k, v) {
  if (scope === 'home') { home[k] = v; if (k === 'mode') home.n = v === 'team' ? 4 : Math.min(home.n, 4); return renderHome(); }
  const L = S.lobby.settings;
  send({ t: 'settings', mode: L.mode, n: L.n, target: L.target, [k]: v });
}
document.addEventListener('input', (e) => {
  if (e.target.id === 'h-name') { home.name = e.target.value; localStorage.setItem('okey_name', home.name); }
  if (e.target.id === 'h-code') home.code = e.target.value.toUpperCase();
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  const id = e.target.id;
  if (id === 'h-code') document.querySelector('[data-a="join"]')?.click();
  else if (id === 'h-name') (document.querySelector('[data-a="join"]') && inv && inv.code === home.code ? document.querySelector('[data-a="join"]') : document.querySelector('[data-a="create"]'))?.click();
});
document.addEventListener('change', (e) => {
  if (e.target.classList.contains('chip-in')) {
    const v = Math.max(500, +e.target.value || 3000);
    applySetting(e.target.dataset.scope, 'target', v);
  }
});

document.addEventListener('click', (e) => {
  if (suppress) return;
  const cardEl = e.target.closest('.hand .card');
  if (cardEl) {
    const id = +cardEl.dataset.id;
    selected.has(id) ? selected.delete(id) : selected.add(id);
    return renderGame();
  }
  const el = e.target.closest('[data-a]');
  if (!el) return;
  const a = el.dataset.a;
  const g = S && S.game;
  switch (a) {
    case 'set': { const v = el.dataset.k === 'mode' ? el.dataset.v : +el.dataset.v; return applySetting(el.dataset.scope, el.dataset.k, v); }
    case 'menu': return openMenu();
    case 'leave': if (confirm('Odadan çıkmak istiyor musun?')) send({ t: 'leave' }); return;
    case 'create':
      if (!home.name.trim()) return toast('Önce bir ad yaz.');
      return send({ t: 'create', name: home.name, mode: home.mode, n: home.n, target: home.target });
    case 'join':
      if (!home.name.trim()) return toast('Önce bir ad yaz.');
      if (home.code.length !== 4) return toast('Oda kodu 4 harfli.');
      return send({ t: 'join', name: home.name, code: home.code, seat: inv && inv.code === home.code && inv.pick != null ? inv.pick : undefined });
    case 'copy': copyText(el.dataset.link).then((ok) => { const t = document.getElementById('toast'); t.style.background = ok ? '#1b6b3a' : '#b3261e'; toast(ok ? 'Kopyalandı ✓' : 'Kopyalanamadı — elle seç'); setTimeout(() => (t.style.background = ''), 3000); }); return;
    case 'pick': inv.pick = inv.pick === +el.dataset.seat ? null : +el.dataset.seat; return renderInvite();
    case 'bot': return send({ t: 'bot', seat: +el.dataset.seat, on: el.dataset.on === '1' });
    case 'sit': return send({ t: 'sit', seat: +el.dataset.seat });
    case 'start': return send({ t: 'start' });
    case 'auto': {
      const r = autoArrange(g.hand);
      zones = { L: [], H: r.groups.flat(), R: [] };
      brk = new Set(r.groups.slice(1).map((gr) => gr[0]));
      toast(r.melds ? `${r.melds} hazır per dizildi ✓` : 'Hazır per yok; yakın kartlar yan yana dizildi.', true);
      return renderGame();
    }
    case 'sort': for (const id of zones.H) brk.delete(id); zones.H = sortedHand(zones.H); sortMode = sortMode === 'suit' ? 'rank' : 'suit'; return renderGame();
    case 'toZone': {
      if (!selected.size) return toast('Önce ayırmak istediğin kartları seç.');
      const ids = allOrdered().filter((id) => selected.has(id));
      for (const k of ['L', 'H', 'R']) zones[k] = zones[k].filter((id) => !ids.includes(id));
      if (zones[el.dataset.z].length) brk.add(ids[0]);
      for (const id of ids.slice(1)) brk.delete(id);
      zones[el.dataset.z].push(...ids);
      selected.clear();
      return renderGame();
    }
    case 'zsort': sortGroups(el.dataset.z); return renderGame();
    case 'group': {
      // seçili kartları bulundukları alanda ayrı grup (per) yap; zaten ayrıysa boşlukları kaldır
      if (!selected.size) return toast('Önce bir per oluşturacak kartları seç.');
      for (const k of ['L', 'H', 'R']) {
        const z = zones[k], idx = z.map((id, i) => (selected.has(id) ? i : -1)).filter((i) => i >= 0);
        if (!idx.length) continue;
        const first = z[idx[0]], after = z[idx[idx.length - 1] + 1];
        const apart = (idx[0] === 0 || brk.has(first)) && (after == null || brk.has(after));
        if (apart) { brk.delete(first); if (after != null) brk.delete(after); continue; }
        const picked = z.filter((id) => selected.has(id));
        zones[k] = [...z.filter((id) => !selected.has(id) && z.indexOf(id) < idx[0]), ...picked, ...z.filter((id) => !selected.has(id) && z.indexOf(id) >= idx[0])];
        const f = zones[k].indexOf(picked[0]);
        if (f > 0) brk.add(picked[0]);
        for (const id of picked.slice(1)) brk.delete(id);
        const nx = zones[k][f + picked.length];
        if (nx != null) brk.add(nx);
      }
      return renderGame();
    }
    case 'spacing': spacing = { tight: 'normal', normal: 'wide', wide: 'tight' }[spacing]; localStorage.setItem('okey_spacing', spacing); applySpacing(); return renderGame();
    case 'gather': {
      zones.H = sortedHand([...zones.L, ...zones.H, ...zones.R]); zones.L = []; zones.R = []; brk.clear(); sortMode = 'suit';
      return renderGame();
    }
    case 'kick': if (confirm('Bu oyuncuyu odadan çıkarmak istiyor musun?')) send({ t: 'kick', seat: +el.dataset.seat }); return;
    case 'newgame': inv = null; home.code = ''; history.replaceState(null, '', '/'); return render();
    case 'share':
      if (navigator.share) navigator.share({ title: 'Okey Buraco', text: 'Okey Buraco oynayalım! Odaya katıl:', url: el.dataset.link }).catch(() => {});
      return;
    case 'draw': return send({ t: 'draw' });
    case 'take': return send({ t: 'take' });
    case 'cutAt': return send({ t: 'cut', frac: +el.dataset.f });
    case 'next': return send({ t: 'next' });
    case 'lobby': return send({ t: 'lobby' });
    case 'meld': { const ids = [...selected]; selected.clear(); return send({ t: 'meld', ids }); }
    case 'discard': { const id = [...selected][0]; selected.clear(); return send({ t: 'discard', id }); }
    case 'extend':
      if (!selected.size) return toast('Önce eklemek istediğin kartları seç.');
      { const ids = [...selected]; selected.clear(); return send({ t: 'meld', ids, meldId: +el.dataset.meld }); }
  }
});

function openMenu() {
  const host = S.lobby.host;
  const d = document.createElement('div');
  d.className = 'overlay menu';
  d.innerHTML = `<div class="panel"><h1 style="font-size:22px">Menü</h1>
    <p class="sub">Oda <b>${S.lobby.code}</b> · hedef ${S.game.target} puan</p>
    <div class="invite"><div class="linkbox">${esc(shareLink(S.lobby.code))}</div>
      <div class="row"><button class="btn small" data-m="copy">🔗 Davet bağlantısını kopyala</button>
      <a class="btn small ghost" style="text-decoration:none;text-align:center" target="_blank" rel="noopener" href="${esc(waLink(shareLink(S.lobby.code), S.lobby.code))}">💬 WhatsApp</a></div>
      <p class="help">Arkadaşın bağlantıyla gelip bir botun yerine oturabilir.</p></div>
    ${host ? '<button class="btn wide" data-m="new">🆕 Yeni oyun (lobiye dön)</button>' : '<p class="help">Yeni oyunu yalnızca oda kurucusu başlatabilir.</p>'}
    <button class="btn ghost wide" data-m="leave">🚪 Odadan çık</button>
    <button class="btn ghost wide" data-m="close">Oyuna dön</button></div>`;
  d.onclick = (e) => {
    const m = e.target.dataset.m;
    if (e.target === d || m === 'close') return d.remove();
    if (m === 'copy') return copyText(shareLink(S.lobby.code)).then((ok) => toast(ok ? 'Kopyalandı ✓' : 'Kopyalanamadı — elle seç', ok));
    if (m === 'new' && confirm('Bu oyun bitirilip herkes lobiye dönecek. Emin misin?')) { send({ t: 'lobby' }); d.remove(); }
    if (m === 'leave' && confirm('Odadan çıkmak istiyor musun? Yerine bot oynar.')) { send({ t: 'leave' }); d.remove(); }
  };
  document.body.appendChild(d);
}

// ------------------------------------------------------------ sürükle-bırak
let drag = null, suppress = false;
const myTurnAct = () => S && S.game && S.game.turn === S.game.me && S.game.phase === 'act';

document.addEventListener('pointerdown', (e) => {
  const el = e.target.closest('.hand .card');
  if (!el || (e.button && e.button > 0)) return;
  drag = { id: +el.dataset.id, x: e.clientX, y: e.clientY, active: false, ghost: null, ids: [] };
});
document.addEventListener('pointermove', (e) => {
  if (!drag) return;
  if (!drag.active) {
    if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 8) return;
    drag.active = true;
    drag.ids = selected.has(drag.id) && selected.size > 1 ? allOrdered().filter((id) => selected.has(id)) : [drag.id];
    drag.ghost = document.createElement('div');
    drag.ghost.className = 'dragghost';
    drag.ghost.innerHTML = drag.ids.slice(0, 6).map((id) => card(id)).join('') + (drag.ids.length > 1 ? `<span class="gn">${drag.ids.length}</span>` : '');
    document.body.appendChild(drag.ghost);
    document.querySelectorAll('.hand .card').forEach((c) => drag.ids.includes(+c.dataset.id) && c.classList.add('dragging'));
  }
  drag.ghost.style.left = e.clientX + 'px';
  drag.ghost.style.top = e.clientY + 'px';
  e.preventDefault();
  markDrop(e);
});

function dropTarget(e) {
  const el = document.elementFromPoint(e.clientX, e.clientY);
  if (!el) return null;
  const meld = el.closest('.meld.mine');
  if (meld && myTurnAct()) return { kind: 'meld', el: meld, meldId: +meld.dataset.meld };
  const pile = el.closest('.pile[data-a="take"]');
  if (pile && myTurnAct() && drag.ids.length === 1) return { kind: 'discard', el: pile };
  const zoneEl = el.closest('.zone') || (el.closest('.me') ? document.querySelector('.zone.zH') : null);
  if (zoneEl) {
    const cards = [...zoneEl.querySelectorAll('.card:not(.dragging)')];
    let before = null;
    for (let i = 0; i < cards.length; i++) {
      const r = cards[i].getBoundingClientRect();
      const vis = i + 1 < cards.length ? cards[i + 1].getBoundingClientRect().left - r.left : r.width;
      if (e.clientX < r.left + Math.max(8, vis) / 2) { before = cards[i]; break; }
    }
    return { kind: 'hand', zone: zoneEl.dataset.zone, before: before ? +before.dataset.id : null, el: before || zoneEl };
  }
  return null;
}
function markDrop(e) {
  document.querySelectorAll('.drop-before,.drop-end,.drop-hot').forEach((x) => x.classList.remove('drop-before', 'drop-end', 'drop-hot'));
  const t = dropTarget(e);
  if (!t || !t.el) return;
  if (t.kind === 'hand') t.el.classList.add(t.before == null ? 'drop-end' : 'drop-before');
  else t.el.classList.add('drop-hot');
}
function endDrag(e, drop) {
  if (!drag) return;
  const d = drag;
  drag = null;
  if (!d.active) return;
  suppress = true;
  setTimeout(() => (suppress = false), 60);
  d.ghost.remove();
  document.querySelectorAll('.drop-before,.drop-end,.drop-hot,.dragging').forEach((x) => x.classList.remove('drop-before', 'drop-end', 'drop-hot', 'dragging'));
  if (!drop) return renderGame();
  drag = d; // dropTarget d.ids'e bakıyor
  const t = dropTarget(e);
  drag = null;
  if (!t) return renderGame();
  if (t.kind === 'hand') {
    for (const k of ['L', 'H', 'R']) zones[k] = zones[k].filter((id) => !d.ids.includes(id));
    const z = zones[t.zone];
    for (const id of d.ids) brk.delete(id);
    const at = t.before == null ? z.length : z.indexOf(t.before);
    // grubun ortasına bırakılırsa o gruba katılır; uca/grup başına bırakılırsa yeni per olur
    const mid = t.before != null && at > 0 && !brk.has(t.before);
    z.splice(at, 0, ...d.ids);
    if (!mid && t.zone !== 'H') {
      if (at > 0) brk.add(d.ids[0]);
      const nx = z[at + d.ids.length];
      if (nx != null) brk.add(nx);
    }
    return renderGame();
  }
  selected.clear();
  if (t.kind === 'meld') send({ t: 'meld', ids: d.ids, meldId: t.meldId });
  else send({ t: 'discard', id: d.ids[0] });
  renderGame();
}
document.addEventListener('pointerup', (e) => endDrag(e, true));
document.addEventListener('pointercancel', (e) => endDrag(e, false));

connect();
render();
