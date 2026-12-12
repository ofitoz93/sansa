'use strict';
const SY = ['♠', '♥', '♦', '♣'];
const RL = { 1: 'A', 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };
const isJk = (id) => id >= 104; // 4 ayrı okey kağıdı
const rk = (id) => (isJk(id) ? 0 : (id % 13) + 1);
const su = (id) => (isJk(id) ? -1 : Math.floor(id / 13) % 4);
const lab = (r) => RL[r] || r;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const $root = document.getElementById('root');

let ws, S = null /* son state */, sess = JSON.parse(localStorage.getItem('okey_sess') || 'null');
let selected = new Set();
let askOpen = false; // "eşine okey sor" paneli açık mı
let sortMode = 'suit';
let home = { name: localStorage.getItem('okey_name') || '', mode: 'team', n: 4, target: 3000, code: (new URLSearchParams(location.search).get('r') || '').toUpperCase() };
let connected = false;
let drag = null, suppress = false, redrawPending = false; // sürükle-bırak durumu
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
const waLink = (link, code) => 'https://wa.me/?text=' + encodeURIComponent(`SANSA oynayalım! Oda kodu: ${code}\n${link}`);

// ------------------------------------------------------------ ikonlar
const svg = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const IC = {
  auto: svg('<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/>'),
  left: svg('<path d="M10 6l-6 6 6 6M4 12h11M20 5v14"/>'),
  right: svg('<path d="M14 6l6 6-6 6M20 12H9M4 5v14"/>'),
  group: svg('<rect x="3" y="5" width="7" height="14" rx="1.5"/><rect x="14" y="5" width="7" height="14" rx="1.5"/>'),
  gather: svg('<path d="M3 12h6M6 9l3 3-3 3M21 12h-6M18 9l-3 3 3 3"/>'),
  spacing: svg('<path d="M4 5v14M20 5v14M8 12h8M10 9.5L7.5 12l2.5 2.5M14 9.5l2.5 2.5-2.5 2.5"/>'),
  sort: svg('<path d="M7 5v14M4 16l3 3 3-3M13 7h8M13 12h6M13 17h4"/>'),
  ask: svg('<path d="M21 12a8 8 0 01-11.6 7.1L4 20l1-4.6A8 8 0 1121 12z"/><path d="M9.8 9.6a2.3 2.3 0 114 1.6c-.7.6-1.8 1-1.8 2.1M12 16.2v.1"/>'),
  menu: svg('<path d="M4 7h16M4 12h16M4 17h16"/>'),
  deck: svg('<rect x="7" y="3" width="12" height="16" rx="2"/><path d="M4 7v12a2 2 0 002 2h9"/>'),
  take: svg('<path d="M12 4v10M8 10l4 4 4-4M4 17v3h16v-3"/>'),
  meld: svg('<path d="M12 5v14M5 12h14"/>'),
  throw: svg('<path d="M12 20V8M8 12l4-4 4 4M5 4h14"/>'),
};
const isBot = (name) => String(name).startsWith('🤖');
const plain = (name) => String(name).replace(/^🤖\s*/, '');
const sideName = (label) => esc(label.split(' & ').map(plain).join(' & '));
const avatar = (name) => `<span class="av ${isBot(name) ? 'bot' : ''}">${isBot(name) ? '🤖' : esc(([...plain(name)][0] || '?').toLocaleUpperCase('tr'))}</span>`;

// ------------------------------------------------------------ kart çizimi
function card(id, cls = '', as = null) {
  if (isJk(id))
    return `<div class="card wild joker ${cls}" data-id="${id}">
    <div class="tl">★</div>
    <div class="jk-art"><span class="jk-star">★</span><span class="jk-brand">SANSA</span><span class="jk-name">JOKER</span></div>${as ? `<span class="as">=${lab(as)}</span>` : ''}</div>`;
  const r = rk(id), s = su(id), wild = r === 2 && !/nat/.test(cls);
  const red = s === 1 || s === 2;
  return `<div class="card ${red ? 'red' : ''} ${wild ? 'wild' : ''} ${cls}" data-id="${id}">
    <div class="tl">${lab(r)}<i>${SY[s]}</i></div><div class="mid">${SY[s]}</div>${wild && as ? `<span class="as">=${lab(as)}</span>` : ''}</div>`;
}
const back = (cls = '') => `<div class="card back ${cls}"></div>`;

function sortedHand(h) {
  const key = (id) => {
    const r = rk(id);
    if (r === 0) return -2;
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
let freshIds = new Set(); // son çekilen kartlar, elde işaretli görünür
function syncZones(g) {
  const key = S.lobby.gameNo + ':' + g.round;
  if (zonesRound !== key) { zones = { L: [], H: [], R: [] }; brk = new Set(); freshIds = new Set(); selected.clear(); zonesRound = key; }
  const set = new Set(g.hand);
  removeCards(new Set(allOrdered().filter((id) => !set.has(id))));
  const have = new Set([...zones.L, ...zones.H, ...zones.R]);
  const fresh = sortedHand(g.hand.filter((id) => !have.has(id)));
  // el gruplara ayrılmışsa yeni gelen kartlar son perin içine karışmasın
  if (fresh.length && zones.H.some((id) => brk.has(id))) brk.add(fresh[0]);
  zones.H.push(...fresh);
  if (fresh.length) freshIds = fresh.length === g.hand.length ? new Set() : new Set(fresh);
}
function groupsOf(k) {
  const out = [];
  zones[k].forEach((id, i) => { if (!i || brk.has(id)) out.push([]); out[out.length - 1].push(id); });
  return out;
}
// Grup işaretlerini (brk) baştan yazar; boşalan gruplar kaybolur
function setGroups(k, groups) {
  const gs = groups.filter((gr) => gr.length);
  gs.forEach((gr, i) => { gr.forEach((id) => brk.delete(id)); if (i) brk.add(gr[0]); });
  zones[k] = gs.flat();
}
// Kartları alanlardan çıkarır; grubun ilk kartı gitse de grup soldakine yapışmaz
function removeCards(ids) {
  for (const k of ['L', 'H', 'R']) setGroups(k, groupsOf(k).map((gr) => gr.filter((id) => !ids.has(id))));
  ids.forEach((id) => brk.delete(id));
}
const sortGroups = (k) => setGroups(k, groupsOf(k).map((gr) => sortedHand(gr)));
const allOrdered = () => [...zones.L, ...zones.H, ...zones.R];
function zoneHTML(k, g, canOpen) {
  const rules = window.GameRules;
  const grps = groupsOf(k).map((gr) => {
    const ok = canOpen && gr.length >= 3 && rules && rules.analyze(gr);
    const open = ok ? `<button class="gopen" data-a="openGroup" data-ids="${gr.join(',')}" title="Bu peri aç">Per aç ▲</button>` : '';
    return `<div class="grp ${ok ? 'valid' : ''}">${open}${gr.map((id) => card(id, (selected.has(id) ? 'sel ' : '') + (g.mustUse === id ? 'must ' : '') + (freshIds.has(id) ? 'fresh' : ''))).join('')}</div>`;
  }).join('');
  return `<div class="zcol zc${k}"><div class="hand zone z${k}" data-zone="${k}">${grps}</div></div>`;
}

// ------------------------------------------------------------ ekranlar
function render() {
  syncEndScreen();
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
    <div class="logo"><div class="logocards">${card(0)}${card(25)}${card(1)}</div><h1>SANSA</h1><span class="version">Mursel Version</span></div>
    <p class="sub">2 deste + 4 okey kağıdı, tüm 2'ler de okey. Arkadaşlarınla ya da botlarla oyna.</p>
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

// Masayı oyundaki gibi gösterir: sen altta, sıra sağa döner. Koltuğa dokununca oraya geçilir.
function lobbyTableHTML(L, me) {
  const pos = { 4: ['bottom', 'right', 'top', 'left'], 3: ['bottom', 'right', 'left'], 2: ['bottom', 'top'] }[L.n];
  const chairs = L.seats.map((s, i) => {
    const mine = i === me;
    const team = L.settings.mode === 'team' ? (i % 2 === 0 ? 'A' : 'B') : '';
    const name = s.kind === 'empty' ? 'Boş' : plain(s.name);
    const note = mine ? 'sen' : team && i % 2 === me % 2 ? 'eşin' : s.kind === 'bot' ? 'bot' : 'geç';
    return `<button class="chair c-${pos[(i - me + L.n) % L.n]} ${mine ? 'mine' : ''} ${team}" ${mine ? 'disabled' : `data-a="sit" data-seat="${i}"`}>
      <b>${esc(name)}</b><span>${team ? 'Takım ' + team + ' · ' : ''}${note}</span></button>`;
  }).join('');
  return `<div class="ltable"><div class="felt">SANSA</div>${chairs}</div><p class="help" style="text-align:center">Yerini değiştirmek için masada bir koltuğa dokun.</p>`;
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
    else if (!mine) act = (L.host ? `<button class="btn small ghost" data-a="kick" data-seat="${i}">At</button>` : '')
      + (L.swaps.some((x) => x.from === me && x.to === i) ? '<span class="tm">onay bekleniyor…</span>' : `<button class="btn small" data-a="sit" data-seat="${i}">Yer değiştir</button>`);
    const who = s.kind === 'empty' ? '<i style="opacity:.5">boş (başlayınca bot)</i>'
      : (s.kind === 'human' ? `<span class="dot ${s.online ? 'on' : ''}"></span>` : '') + (i === L.hostSeat ? '👑 ' : '') + esc(s.name) + (mine ? ' (sen)' : '');
    return `<div class="seatrow ${mine ? 'me' : ''}"><span class="tm">${team}</span><span class="nm">${who}</span>${act}</div>`;
  }).join('');
  $root.innerHTML = `<div class="screen"><div class="panel">
    <h1>Oda</h1><div class="code">${L.code}</div>
    ${L.swaps.filter((x) => x.to === me).map((x) => `<div class="swapask"><span><b>${esc(L.seats[x.from].name)}</b> seninle yer değiştirmek istiyor.</span>
      <button class="btn small" data-a="swapYes" data-seat="${x.from}">Kabul et</button><button class="btn small ghost" data-a="swapNo" data-seat="${x.from}">Hayır</button></div>`).join('')}
    <div class="invite">
      <div class="linkbox">${esc(link)}</div>
      <div class="row"><button class="btn small" data-a="copy" data-link="${esc(link)}">🔗 Bağlantıyı kopyala</button>
        <button class="btn small ghost" data-a="copy" data-link="${L.code}">Kodu kopyala</button>
        <a class="btn small ghost" style="text-decoration:none;text-align:center" target="_blank" rel="noopener" href="${esc(waLink(link, L.code))}">💬 WhatsApp</a>
        ${navigator.share ? `<button class="btn small ghost" data-a="share" data-link="${esc(link)}">📤 Paylaş</button>` : ''}</div>
      ${local && !(lan && lan.lan.length) ? '<p class="help">Arkadaşların bu adrese erişemez: sunucuyu herkesin erişebildiği bir adreste çalıştır ya da aynı Wi-Fi\'deki IP adresini kullan.</p>' : local ? '<p class="help">Bağlantı, aynı Wi-Fi/ağdaki arkadaşların için hazırlandı. İnternetten oynayacaksan sunucuyu internete açık bir yere kurman gerekir.</p>' : ''}
    </div>
    <h3 style="margin:14px 0 0">Oyuncular · ${humans}/${L.n}</h3>
    ${lobbyTableHTML(L, me)}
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
  const pots = g.potTaken[seat] ? '<span class="tag">yer ✓</span>' : '';
  const ask = askBubble(g, seat);
  return `<div class="seat s-${pos} ${turn ? 'turn' : ''} ${partner ? 'partner' : ''}"><div class="badge">
    ${avatar(g.names[seat])}<div class="who"><div class="nm">${esc(plain(g.names[seat]))}</div>
    <div class="ct"><span class="mini-back"></span>${g.counts[seat]}${partner ? ' · eşin' : ''}${pots}</div></div></div>${ask}</div>`;
}

// "Kaç okeyin var?" — soran ve cevap veren için herkese açık balon
function askBubble(g, seat) {
  if (g.mode !== 'team' || !g.asks) return '';
  const mine = g.asks[seat], fromPartner = g.asks[(seat + 2) % 4];
  let out = '';
  // bu oyuncunun sorusu (isterse kendi okey sayısını da söyledi)
  if (mine && mine.answer == null) out += `<div class="askb q">❓ "${mine.claim != null ? `Bende ${mine.claim} okey var. Sende kaç?` : 'Kaç okeyin var?'}"</div>`;
  else if (mine && mine.claim != null) out += `<div class="askb ans">🃏 "${mine.claim} okeyim var"</div>`;
  // eşinin sorusuna verdiği cevap
  if (fromPartner && fromPartner.answer != null) out += `<div class="askb ans">🃏 "${fromPartner.answer} okeyim var"</div>`;
  else if (fromPartner) out += '<div class="askb wait">düşünüyor…</div>';
  return out;
}

function meldHTML(m, mine, hot) {
  const cards = m.cards.slice();
  return `<div class="meld ${mine ? 'mine' : ''} ${hot ? 'hot' : ''} ${m.cards.length >= 7 ? 'canasta' : ''}" ${mine ? `data-a="extend" data-meld="${m.id}"` : ''}>
    ${cards.map((c) => card(c.id, 'mini' + (c.nat ? ' nat' : ''), m.type === 'run' ? c.as : m.rank)).join('')}
    ${m.bonus ? `<span class="bn">+${m.bonus}</span>` : ''}</div>`;
}

function renderGame() {
  // parmak karttayken (ör. bot oynayınca) ekran yenilenirse sürükleme kopuyor: bırakınca çiz
  if (drag) { redrawPending = true; return; }
  redrawPending = false;
  const g = S.game;
  const me = g.me;
  const myTurn = g.turn === me && (g.phase === 'draw' || g.phase === 'act');
  selected = new Set([...selected].filter((id) => g.hand.includes(id)));
  const posMap = { 4: ['bottom', 'right', 'top', 'left'], 3: ['bottom', 'right', 'left'], 2: ['bottom', 'top'] }[g.n];
  const seatsAt = {};
  for (let r = 1; r < g.n; r++) seatsAt[posMap[r]] = (me + r) % g.n;

  const scoreBar = g.sideLabels.map((l, i) => `<div class="sc ${i === g.mySide ? 'mine' : ''}" style="--p:${Math.max(0, Math.min(100, (g.scores[i] / g.target) * 100))}%"><span>${sideName(l)}</span><b>${g.scores[i]}</b></div>`).join('');
  const top = g.discard.top;
  const topCard = top[top.length - 1];
  const sides = [g.mySide, ...g.sideLabels.map((_, i) => i).filter((i) => i !== g.mySide)];
  const meldZones = sides.map((sd) => {
    const ms = g.melds.filter((m) => m.side === sd);
    const mine = sd === g.mySide;
    return `<div class="meldzone ${mine ? 'ours' : ''}"><h4>${mine ? 'Perlerimiz' : sideName(g.sideLabels[sd])}</h4>
      <div class="melds">${ms.map((m) => meldHTML(m, mine, mine && g.phase === 'act' && myTurn)).join('') || '<span class="none">henüz per yok</span>'}</div></div>`;
  }).join('');

  syncZones(g);
  let hint = '';
  if (g.phase === 'draw' && myTurn) hint = '<b>Sıra sende.</b> Desteden çek ya da yığını al.';
  else if (g.phase === 'act' && myTurn) hint = g.mustUse != null ? '❗ Yerden aldığın üst kartı (!) bir perde kullanmalısın.' : g.locked ? '🔒 İlk yer kağıdı alınmadı: per açarsan eli bu turda bitirmelisin, yoksa geri alınır.' : '<b>Sıra sende.</b> Per aç ya da pere ekle, sonra bir kart at.';
  else if (g.phase === 'cut') hint = '';
  else hint = `${esc(plain(g.names[g.turn]))} oynuyor…`;

  const keep = ['.meldarea', '.me'].map((q) => [q, document.querySelector(q)?.scrollTop || 0]);
  const drawing = myTurn && g.phase === 'draw';
  const acting = myTurn && g.phase === 'act';
  const tool = (cls, a, icon, text, extra = '', title = text) => `<button class="tool ${cls}" data-a="${a}" ${extra} title="${title}">${IC[icon]}<span>${text}</span></button>`;
  const act = (a, icon, text, on) => `<button class="act" data-a="${a}" ${on ? '' : 'disabled'}>${IC[icon]}<span>${text}</span></button>`;
  const lastLog = g.log[g.log.length - 1];

  $root.innerHTML = `<div id="game">
    <header class="topbar">
      <div class="room"><b>${S.lobby.code}</b><span>El ${g.round} · ${g.target}</span></div>
      <div class="scores">${scoreBar}</div>
      <button class="iconbtn" data-a="menu" aria-label="Menü">${IC.menu}</button>
    </header>
    <div class="board">
      ${seatsAt.top != null ? seatHTML(g, seatsAt.top, 'top') : '<div class="s-top"></div>'}
      ${seatsAt.left != null ? seatHTML(g, seatsAt.left, 'left') : '<div class="s-left"></div>'}
      <div class="center">
        <div class="piles">
          <div class="pile click deck ${drawing ? 'glow' : ''}" data-a="draw"><div class="stack">${g.stock ? back() : '<div class="card slot"></div>'}<span class="count">${g.stock}</span></div><div class="lbl">Deste</div></div>
          <div class="pile click ${drawing ? 'glow' : ''}" data-a="take"><div class="stack disc">${top.length ? top.map((id) => card(id)).join('') : '<div class="card slot"></div>'}</div><div class="lbl">Yer · ${g.discard.count}</div></div>
          ${g.ground != null ? `<div class="pile ground"><div class="stack">${card(g.ground)}</div><div class="lbl">Yer kağıdı ${SY[g.groundSuit]}</div></div>` : ''}
          <div class="pile"><div class="pots">${g.pots.map((p, i) => `<div class="pot ${p.owner != null || !p.size ? 'gone' : ''}">${p.owner != null ? esc(plain(g.names[p.owner])) : p.size ? 'Yer ' + (i + 1) : 'Desteye'}</div>`).join('')}</div><div class="lbl">Yer kağıtları</div></div>
        </div>
        <div class="log">${lastLog ? `<div>${esc(lastLog.msg)}</div>` : ''}</div>
        <div class="meldarea ${g.melds.length > 12 ? 'dense' : ''}">${meldZones}</div>
      </div>
      ${seatsAt.right != null ? seatHTML(g, seatsAt.right, 'right') : '<div class="s-right"></div>'}
    </div>
    <div class="me ${myTurn ? 'turn' : ''} ${g.hand.length > 18 ? 'many' : ''}">
      <div class="info">
        <div class="status">${avatar(g.names[me])}${askBubble(g, me)}<span class="hint">${hint}</span></div>
        <div class="tools">
          ${g.askState === 'ok' ? tool('ask', 'ask', 'ask', 'Eşine okey sor', '', 'Eşine kaç okeyi olduğunu sor (her elde bir kez, ilk kartını atmadan). Cevabı herkes görür.')
            : g.askState === 'few' ? tool('ask off', 'askFew', 'ask', `Eşine sor (en az ${g.askMin} okey)`, '', `Eşine soru sorabilmek için elinde en az ${g.askMin} okey olmalı.`) : ''}
          ${tool('auto', 'auto', 'auto', 'Diz', '', 'Perleri bulup eli otomatik dizer')}
        </div>
      </div>
      <div class="zones">${zoneHTML('H', g, acting)}</div>
      <div class="actions">
        ${act('draw', 'deck', 'Desteden çek', drawing)}
        ${act('take', 'take', 'Yığını al', drawing && g.discard.count)}
        ${act('meld', 'meld', `Per aç${selected.size ? ' (' + selected.size + ')' : ''}`, acting && selected.size >= 3)}
        ${act('discard', 'throw', 'At', acting && selected.size === 1)}
      </div>
    </div>
    ${overlay(g)}
  </div>`;
  for (const [q, y] of keep) document.querySelector(q).scrollTop = y;
  showReveal(g);
}

let revealRound = 0;
function showReveal(g) {
  const ci = g.cutInfo;
  const key = S.lobby.gameNo + ':' + g.round;
  if (!ci || revealRound === key || g.phase === 'cut' || g.phase === 'over') return;
  revealRound = key;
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
        <p class="sub">Desteyi istediğin yerden kes: bir karta dokun. Kestiğin kart <b>yer kağıdı</b> olur ve herkese açılır. Okey (okey kağıdı ya da 2) çıkarsa sen alırsın, altındaki kart yer kağıdı olur.</p>
        <div class="cutfan">${Array.from({ length: N }, (_, k) => `<div class="card back" data-a="cutAt" data-f="${(k / (N - 1)).toFixed(3)}"></div>`).join('')}</div></div></div>`;
    }
    return `<div class="overlay"><div class="panel"><h1>Deste kesiliyor…</h1><p class="sub">${esc(g.names[g.cutter])} desteyi kesiyor.</p></div></div>`;
  }
  const real = g.hand.filter((id) => isJk(id) || rk(id) === 2).length;
  if (g.askState !== 'ok') askOpen = false;
  if (askOpen) {
    const nums = Array.from({ length: g.maxOkey - g.askMin + 1 }, (_, k) => k + g.askMin).map((i) => `<button class="btn small ${i === real ? '' : 'ghost'}" data-a="askSend" data-n="${i}">${i}</button>`).join('');
    return `<div class="overlay"><div class="panel askpanel"><h1 style="font-size:22px">❓ Eşine sor · ${esc(plain(g.names[(me + 2) % 4]))}</h1>
      <p class="sub"><b>"Kaç okeyin var?"</b> — Soruyu ve cevabı masadaki herkes görecek.</p>
      <button class="btn wide" data-a="askSend">🤫 Benimkini gizli tut, sadece sor</button>
      <p class="help" style="margin:12px 0 6px">ya da kendi okey sayını söyleyerek sor:</p>
      <div class="asknums">${nums}</div>
      <p class="help">Elinde gerçekte <b>${real}</b> okey var. Farklı bir sayı seçip blöf yapabilirsin, ama eşin de bu sayıyı görecek.</p>
      <button class="btn ghost wide" data-a="askCancel">Vazgeç</button>
    </div></div>`;
  }
  const q = g.mode === 'team' && g.asks && g.asks[(me + 2) % 4];
  if (q && q.answer == null && (g.phase === 'draw' || g.phase === 'act')) {
    const nums = Array.from({ length: g.maxOkey + 1 }, (_, i) => `<button class="btn small ${i === real ? '' : 'ghost'}" data-a="answer" data-n="${i}">${i}</button>`).join('');
    return `<div class="overlay"><div class="panel askpanel"><h1 style="font-size:22px">❓ ${esc(plain(g.names[(me + 2) % 4]))} soruyor</h1>
      <p class="sub">${q.claim != null ? `<b>"Bende ${q.claim} okey var. Sende kaç tane var?"</b>` : '<b>"Kaç okeyin var?"</b>'} — Cevabını masadaki herkes görecek.</p>
      <div class="asknums">${nums}</div>
      <p class="help">Elinde gerçekte <b>${real}</b> okey var. İstersen blöf yapabilirsin, ama eşin de bu cevabı görecek.</p>
    </div></div>`;
  }
  if (g.phase === 'roundEnd') {
    const title = g.result.reason === 'out' ? `${esc(plain(g.names[g.result.outSeat]))} eli bitirdi` : 'Deste bitti';
    return `<div class="overlay"><div class="panel"><h1 style="font-size:22px">${title}</h1>
      ${resultTable(g)}
      <p class="help">Hedef: ${g.target} puan</p>
      <button class="btn wide" data-a="next">Sonraki el ▶</button>
    </div></div>`;
  }
  return '';
}

function resultTable(g) {
  const R = g.result;
  const cell = (v, neg) => `<td class="${v ? (neg ? 'neg' : 'pos') : ''}">${v ? (neg ? '−' : '+') + v : '0'}</td>`;
  const rows = R.sides.map((s, i) => `<tr><td>${sideName(g.sideLabels[i])}</td>${cell(s.table)}${cell(s.bonus)}${cell(s.out)}${cell(s.hand, 1)}${cell(s.pot, 1)}<td><b>${s.total >= 0 ? '+' : ''}${s.total}</b></td><td><b>${R.scores[i]}</b></td></tr>`).join('');
  return `<table class="res"><tr><th></th><th>Per</th><th>7'li</th><th>Bitiş</th><th>Elde</th><th>Yer</th><th>El</th><th>Toplam</th></tr>${rows}</table>`;
}

// Kazanana konfeti, kaybedene yağmur
function syncEndScreen() {
  let el = document.getElementById('end');
  const g = S && S.game;
  if (!g || g.phase !== 'over') { el?.remove(); return; }
  const key = S.lobby.code + ':' + S.lobby.gameNo;
  if (!el || el.dataset.key !== key) {
    el?.remove();
    document.querySelectorAll('.overlay.menu').forEach((x) => x.remove());
    const won = g.winner === g.mySide;
    const team = g.mode === 'team';
    const colors = ['#f2c14e', '#ff6b6b', '#4ade80', '#60a5fa', '#f472b6', '#fff'];
    const bits = Array.from({ length: won ? 90 : 60 }, (_, i) => `<i style="left:${(Math.random() * 100).toFixed(1)}%;animation-delay:-${(Math.random() * 4).toFixed(2)}s;animation-duration:${(won ? 2.6 + Math.random() * 2 : 0.9 + Math.random() * 0.8).toFixed(2)}s${won ? ';background:' + colors[i % colors.length] : ''}"></i>`).join('');
    el = document.createElement('div');
    el.id = 'end';
    el.className = 'overlay end ' + (won ? 'won' : 'lost');
    el.dataset.key = key;
    el.innerHTML = `<div class="bits">${bits}</div><div class="panel">
      <div class="emoji">${won ? '🏆' : '😔'}</div>
      <h1>${won ? (team ? 'Tebrikler, kazandınız!' : 'Tebrikler, kazandın!') : (team ? 'Kaybettiniz' : 'Kaybettin')}</h1>
      <p class="sub">${won ? 'Harika oynadın.' : sideName(g.sideLabels[g.winner]) + ' kazandı. Rövanşta görüşürüz!'}</p>
      ${resultTable(g)}
      <div class="rematch"></div></div>`;
    document.body.appendChild(el);
  }
  const L = S.lobby;
  const mine = L.rematch.includes(S.seat);
  const askers = L.rematch.filter((i) => i !== S.seat).map((i) => esc(g.names[i])).join(', ');
  const need = L.seats.filter((s) => s.kind === 'human' && s.online).length;
  el.querySelector('.rematch').innerHTML = `
    ${mine ? `<p class="waiting">Rövanş isteğin gönderildi, bekleniyor… (${L.rematch.length}/${need})</p>`
      : askers ? `<p class="waiting"><b>${askers}</b> rövanş istiyor!</p><div class="row"><button class="btn" data-a="rematch">Kabul et</button><button class="btn ghost" data-a="rematchNo">Hayır</button></div>`
      : '<button class="btn wide" data-a="rematch">🔁 Rövanş iste</button>'}
    ${L.host ? '<button class="btn ghost wide" data-a="lobby">🪑 Masaya dön (koltuk değiştir)</button>' : '<p class="help">Koltuk değiştirmek için kurucu masaya dönebilir.</p>'}
    <button class="btn ghost wide" data-a="leave">Odadan çık</button>`;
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
    case 'swapYes': return send({ t: 'swapReply', from: +el.dataset.seat, ok: true });
    case 'swapNo': return send({ t: 'swapReply', from: +el.dataset.seat, ok: false });
    case 'rematch': return send({ t: 'rematch' });
    case 'rematchNo': return send({ t: 'rematchNo' });
    case 'start': return send({ t: 'start' });
    case 'auto': {
      const r = autoArrange(g.hand);
      zones = { L: [], H: r.groups.flat(), R: [] };
      brk = new Set(r.groups.slice(1).map((gr) => gr[0]));
      toast(r.melds ? `${r.melds} hazır per dizildi ✓` : 'Hazır per yok; yakın kartlar yan yana dizildi.', true);
      return renderGame();
    }
    case 'openGroup': { const ids = el.dataset.ids.split(',').map(Number); selected.clear(); return send({ t: 'meld', ids }); }
    case 'sort': for (const id of zones.H) brk.delete(id); zones.H = sortedHand(zones.H); sortMode = sortMode === 'suit' ? 'rank' : 'suit'; return renderGame();
    case 'toZone': {
      if (!selected.size) return toast('Önce ayırmak istediğin kartları seç.');
      const ids = allOrdered().filter((id) => selected.has(id));
      removeCards(new Set(ids));
      setGroups(el.dataset.z, [...groupsOf(el.dataset.z), ids]);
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
      if (navigator.share) navigator.share({ title: 'SANSA', text: 'SANSA oynayalım! Odaya katıl:', url: el.dataset.link }).catch(() => {});
      return;
    case 'draw': return send({ t: 'draw' });
    case 'take': return send({ t: 'take' });
    case 'cutAt': return send({ t: 'cut', frac: +el.dataset.f });
    case 'next': return send({ t: 'next' });
    case 'ask': askOpen = true; return renderGame();
    case 'askCancel': askOpen = false; return renderGame();
    case 'askSend': askOpen = false; return send({ t: 'ask', claim: el.dataset.n != null ? +el.dataset.n : null });
    case 'askFew': return toast(`Eşine soru sorabilmek için elinde en az ${g.askMin} okey olmalı.`);
    case 'answer': return send({ t: 'answer', n: +el.dataset.n });
    case 'lobby': return send({ t: 'lobby' });
    case 'meld': { const ids = [...selected]; selected.clear(); return send({ t: 'meld', ids }); }
    case 'discard': { const id = [...selected][0]; selected.clear(); freshIds.clear(); return send({ t: 'discard', id }); }
    case 'extend':
      if (!selected.size) return toast('Önce eklemek istediğin kartları seç.');
      { const ids = [...selected]; selected.clear(); return send({ t: 'meld', ids, meldId: +el.dataset.meld }); }
  }
});

function openMenu() {
  const host = S.lobby.host;
  const d = document.createElement('div');
  d.className = 'overlay menu';
  d.innerHTML = `<div class="panel"><h1 style="font-size:22px">SANSA</h1><span class="version">Mursel Version</span>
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
// drag, suppress ve redrawPending dosyanın başında tanımlı
const myTurnAct = () => S && S.game && S.game.turn === S.game.me && S.game.phase === 'act';

document.addEventListener('pointerdown', (e) => {
  const el = e.target.closest('.hand .card');
  if (!el || (e.button && e.button > 0) || !e.isPrimary) return;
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
  const zoneEl = el.closest('.zcol')?.querySelector('.zone') || (el.closest('.me') ? document.querySelector('.zone.zH') : null);
  if (zoneEl) return handTarget(zoneEl, e.clientX, e.clientY);
  return null;
}
// En yakın kartı satır satır bulur. Karta yakın bırakılırsa o gruba girer, boşluğa bırakılırsa ayrı grup olur.
function handTarget(zoneEl, x, y) {
  let best = null;
  for (const grp of zoneEl.querySelectorAll('.grp')) {
    const cards = [...grp.children].filter((c) => !drag.ids.includes(+c.dataset.id));
    const rects = cards.map((c) => c.getBoundingClientRect());
    cards.forEach((c, i) => {
      const r = rects[i], next = rects[i + 1];
      const right = next && Math.abs(next.top - r.top) < r.height / 2 ? next.left : r.right; // kartın görünen kısmı
      const dx = Math.max(r.left - x, 0, x - right);
      const dy = Math.max(r.top - y, 0, y - r.bottom);
      const dist = dx + dy * 4; // önce aynı satır
      if (!best || dist < best.dist) best = { dist, dx, dy, w: r.width, el: c, next: cards[i + 1], after: x > (r.left + right) / 2 };
    });
  }
  const zone = zoneEl.dataset.zone;
  if (!best) return { kind: 'hand', zone, anchor: null, el: zoneEl };
  const alone = best.dx > best.w * 0.6 || best.dy > 16;
  return { kind: 'hand', zone, anchor: +best.el.dataset.id, after: best.after, alone, el: best.el, next: best.next };
}
function placeCards(ids, t) {
  removeCards(new Set(ids));
  const gs = groupsOf(t.zone);
  const gi = gs.findIndex((gr) => gr.includes(t.anchor));
  if (gi < 0) gs.push(ids.slice());
  else if (t.alone) gs.splice(gi + (t.after ? 1 : 0), 0, ids.slice());
  else gs[gi].splice(gs[gi].indexOf(t.anchor) + (t.after ? 1 : 0), 0, ...ids);
  setGroups(t.zone, gs);
}
function markDrop(e) {
  const marks = ['drop-before', 'drop-after', 'drop-end', 'drop-hot'];
  document.querySelectorAll(marks.map((c) => '.' + c).join()).forEach((x) => x.classList.remove(...marks));
  const t = dropTarget(e);
  if (!t || !t.el) return;
  if (t.kind !== 'hand') return t.el.classList.add('drop-hot');
  if (t.anchor == null || t.alone) return t.el.closest('.zone').classList.add('drop-end');
  if (!t.after) t.el.classList.add('drop-before');
  else if (t.next) t.next.classList.add('drop-before');
  else t.el.classList.add('drop-after');
}
function endDrag(e, drop) {
  if (!drag) return;
  const d = drag;
  drag = null;
  if (!d.active) {
    // dokunma (click) işlendikten sonra bekleyen çizimi yap
    if (redrawPending) setTimeout(() => redrawPending && S?.game && renderGame(), 0);
    return;
  }
  suppress = true;
  setTimeout(() => (suppress = false), 60);
  d.ghost.remove();
  document.querySelectorAll('.drop-before,.drop-after,.drop-end,.drop-hot,.dragging').forEach((x) => x.classList.remove('drop-before', 'drop-after', 'drop-end', 'drop-hot', 'dragging'));
  if (!drop) return renderGame();
  drag = d; // dropTarget d.ids'e bakıyor
  const t = dropTarget(e);
  drag = null;
  if (!t) return renderGame();
  if (t.kind === 'hand') {
    placeCards(d.ids, t);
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
