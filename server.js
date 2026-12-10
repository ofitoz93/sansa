'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');
const { WebSocketServer } = require('ws');
const { Game, botAction, botAnswer, applyAction } = require('./game');

const PORT = process.env.PORT || 3000;
const PUB = path.join(__dirname, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };

const lanRank = (ip) => (ip.startsWith('192.168.') && !ip.startsWith('192.168.56.') ? 0 : ip.startsWith('10.') ? 1 : /^172\.(1[6-9]|2\d|3[01])\./.test(ip) ? 2 : 3);
const lanAddrs = () => Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => i.address).sort((a, b) => lanRank(a) - lanRank(b));
const json = (res, o) => { res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(o)); };

const server = http.createServer((req, res) => {
  if (req.url.split('?')[0] === '/rules.js') {
    return fs.readFile(path.join(__dirname, 'game.js'), 'utf8', (e, src) => {
      if (e) { res.writeHead(500); return res.end(); }
      res.writeHead(200, { 'Content-Type': MIME['.js'], 'Cache-Control': 'no-cache' });
      res.end('(function(){var module={exports:{}};' + src + '\n;window.GameRules=module.exports;})();');
    });
  }
  if (req.url.startsWith('/api/info')) return json(res, { lan: lanAddrs(), port: Number(PORT) });
  if (req.url.startsWith('/api/room/')) {
    const code = decodeURIComponent(req.url.slice(10).split('?')[0]).toUpperCase();
    const r = rooms.get(code);
    if (!r) return json(res, { exists: false });
    const seats = r.seats.slice(0, r.n);
    const host = seats.find((x) => x.token && x.token === r.hostToken);
    return json(res, {
      exists: true, code, started: !!r.game, mode: r.settings.mode, n: r.n, target: r.settings.target,
      host: host ? host.name : null,
      players: seats.map((x) => ({ kind: x.kind, name: x.name || null })),
      free: seats.filter((x) => (r.game ? x.kind === 'bot' : x.kind === 'empty' || x.kind === 'bot')).length,
    });
  }
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/') p = '/index.html';
  const file = path.join(PUB, path.normalize(p));
  if (!file.startsWith(PUB)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (e, data) => {
    if (e) { res.writeHead(404); return res.end('Bulunamadı'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
});
const wss = new WebSocketServer({ server });

const LOBBY_GRACE = 60 * 1000;
const BOT_NAMES = ['Ali', 'Ayşe', 'Mehmet', 'Zeynep', 'Can', 'Elif', 'Burak', 'Selin'];
const rooms = new Map();
const send = (ws, o) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); };

class Room {
  constructor(code, settings) {
    this.code = code;
    this.settings = settings; // {mode, n, target}
    this.seats = Array.from({ length: 4 }, () => ({ kind: 'empty' }));
    this.game = null;
    this.timer = null;
    this.hostToken = null;
    this.touched = Date.now();
    this.gameNo = 0;
    this.rematch = new Set(); // rövanş isteyenlerin token'ları
    this.swaps = new Map(); // yer değiştirme isteği: isteyen token -> istenen token
  }
  seatOf(token) { return token ? this.seats.findIndex((s) => s.kind === 'human' && s.token === token) : -1; }
  // ayrılıp giden oyuncuların koltukları boşalsın
  dropLeft() {
    for (let i = 0; i < 4; i++) if (this.seats[i].kind === 'human' && !this.seats[i].token) this.seats[i] = { kind: 'empty' };
  }
  // oyundaki herkes (botlar ve uzun süredir kopuk olanlar hariç) isteyince rövanş başlar
  checkRematch() {
    if (!this.game || this.game.phase !== 'over' || !this.rematch.size) return false;
    const waiting = this.seats.slice(0, this.n).some((s, i) => s.kind === 'human' && s.token && !this.isAuto(i) && !this.rematch.has(s.token));
    if (waiting) return false;
    this.dropLeft();
    this.startGame();
    this.notify('Rövanş başladı!');
    return true;
  }
  get n() { return this.settings.mode === 'team' ? 4 : this.settings.n; }
  humanCount() { return this.seats.filter((s) => s.kind === 'human' && s.ws).length; }
  isAuto(i) {
    const s = this.seats[i];
    if (!s) return false;
    if (s.kind === 'bot') return true;
    return s.kind === 'human' && !s.ws && Date.now() - (s.discAt || 0) > 12000;
  }

  lobbyView(seat) {
    return {
      code: this.code, settings: this.settings, n: this.n, started: !!this.game,
      seats: this.seats.slice(0, this.n).map((s) => ({ kind: s.kind, name: s.name || null, online: !!s.ws })),
      hostSeat: this.seats.findIndex((s) => s.token && s.token === this.hostToken),
      host: seat >= 0 && this.seats[seat].token === this.hostToken,
      gameNo: this.gameNo,
      rematch: [...this.rematch].map((t) => this.seatOf(t)).filter((i) => i >= 0),
      swaps: [...this.swaps].map(([a, b]) => ({ from: this.seatOf(a), to: this.seatOf(b) })).filter((x) => x.from >= 0 && x.to >= 0),
    };
  }
  notify(msg) {
    this.seats.forEach((s) => { if (s.kind === 'human' && s.ws) send(s.ws, { t: 'note', msg }); });
  }
  // lobide bağlantısı kopan oyuncunun koltuğu kısa süre korunur (WhatsApp'a geçip dönen kaybetmesin)
  vacateIfGone(s) {
    const i = this.seats.indexOf(s);
    if (this.game || i < 0 || s.ws || s.kind !== 'human') return;
    const wasHost = s.token === this.hostToken;
    this.seats[i] = { kind: 'empty' };
    if (wasHost) {
      const nh = this.seats.find((x) => x.kind === 'human');
      this.hostToken = nh ? nh.token : null;
    }
    this.notify(`${s.name} odadan ayrıldı.`);
    this.broadcast();
  }
  broadcast() {
    this.touched = Date.now();
    this.seats.forEach((s, i) => {
      if (s.kind !== 'human' || !s.ws) return;
      send(s.ws, { t: 'state', seat: i, lobby: this.lobbyView(i), game: this.game ? this.game.view(i) : null });
    });
    this.schedule();
  }

  // botun (ya da uzun süredir kopuk oyuncunun) yerine eşinin okey sorusunu cevapla
  scheduleAnswer() {
    const g = this.game;
    if (this.askTimer || !g || g.mode !== 'team' || !g.asks) return;
    const asker = g.asks.findIndex((q, i) => q && q.answer == null && this.isAuto(g.partnerOf(i)));
    if (asker < 0) return;
    const q = g.asks[asker];
    this.askTimer = setTimeout(() => {
      this.askTimer = null;
      const who = g.partnerOf(asker);
      if (this.game === g && g.asks[asker] === q && q.answer == null && this.isAuto(who)) {
        g.answerAsk(who, botAnswer(g, who));
        this.broadcast();
      } else this.scheduleAnswer();
    }, 1800);
  }

  schedule() {
    clearTimeout(this.timer);
    this.timer = null;
    const g = this.game;
    if (!g) return;
    this.scheduleAnswer();
    let who = null;
    let delay = 900;
    if (g.phase === 'cut') { who = g.cutter; delay = 1500; }
    else if (g.phase === 'draw' || g.phase === 'act') { who = g.turn; delay = g.phase === 'draw' ? 1200 : 850; }
    else return;
    const s = this.seats[who];
    if (s.kind === 'human' && !s.ws) delay = Math.max(1000, 12500 - (Date.now() - (s.discAt || 0)));
    else if (s.kind === 'human') return;
    this.timer = setTimeout(() => this.autoStep(who), delay);
  }

  autoStep(who) {
    this.timer = null;
    const g = this.game;
    if (!g || !this.isAuto(who)) return this.schedule();
    const cur = g.phase === 'cut' ? g.cutter : g.turn;
    if (cur !== who) return this.schedule();
    // bot ilk çekişinde bazen eşine kaç okeyi olduğunu sorar
    if (g.phase === 'draw' && g.canAsk(who) && Math.random() < 0.5) g.ask(who, Math.random() < 0.5 ? g.okeyCount(who) : null);
    const a = botAction(g, who);
    let r = applyAction(g, who, a);
    if (!r.ok) {
      // emniyet: bot takılırsa atılabilecek bir kart at
      console.warn('bot hamlesi reddedildi', a, r.err);
      const h = g.hands[who];
      if (g.phase === 'act') for (const id of h) if ((r = g.discard(who, id)).ok) break;
    }
    this.broadcast();
  }

  // iki koltuğun sahibi (oyuncu, bot ya da boş) yer değiştirir
  swapSeats(a, b) {
    [this.seats[a], this.seats[b]] = [this.seats[b], this.seats[a]];
    for (const i of [a, b]) {
      const s = this.seats[i];
      if (s.token) this.swaps.delete(s.token);
      if (s.ws) { s.ws.seat = i; send(s.ws, { t: 'joined', code: this.code, token: s.token, seat: i }); }
    }
  }

  startGame() {
    this.gameNo++;
    this.rematch.clear();
    this.swaps.clear();
    for (let i = 0; i < this.n; i++) {
      const s = this.seats[i];
      if (s.kind === 'empty') {
        const used = new Set(this.seats.map((x) => x.name));
        const name = BOT_NAMES.find((x) => !used.has('🤖 ' + x) && !used.has(x)) || 'Bot' + i;
        this.seats[i] = { kind: 'bot', name: '🤖 ' + name };
      }
    }
    this.game = new Game({ mode: this.settings.mode, n: this.n, target: this.settings.target });
    this.game.names = this.seats.slice(0, this.n).map((s) => s.name);
    this.game.startRound();
  }
}

function makeCode() {
  const A = 'ABCDEFGHJKLMNPRSTUVYZ';
  for (;;) {
    const c = Array.from({ length: 4 }, () => A[Math.floor(Math.random() * A.length)]).join('');
    if (!rooms.has(c)) return c;
  }
}
const uniqueName = (room, name) => {
  const used = new Set(room.seats.map((x) => x.name));
  let n = name, k = 2;
  while (used.has(n)) n = name.slice(0, 12) + ' ' + k++;
  return n;
};
const cleanName = (s) => String(s || '').replace(/[<>]/g, '').trim().slice(0, 14) || 'Oyuncu';
function cleanSettings(m, old) {
  const mode = m.mode === 'solo' ? 'solo' : 'team';
  const n = mode === 'team' ? 4 : Math.max(2, Math.min(4, parseInt(m.n) || (old && old.n) || 4));
  const target = Math.max(500, Math.min(20000, parseInt(m.target) || (old && old.target) || 3000));
  return { mode, n, target };
}

function attach(ws, room, seat) {
  const s = room.seats[seat];
  if (s.ws && s.ws !== ws) { s.ws.room = null; send(s.ws, { t: 'kicked' }); s.ws.close(); }
  s.ws = ws;
  s.discAt = null;
  ws.room = room;
  ws.seat = seat;
  send(ws, { t: 'joined', code: room.code, token: s.token, seat });
  room.broadcast();
}

wss.on('connection', (ws) => {
  ws.on('message', (raw) => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    try { handle(ws, m); } catch (e) { console.error(e); send(ws, { t: 'err', msg: 'Sunucu hatası' }); }
  });
  ws.on('close', () => {
    const room = ws.room;
    if (!room) return;
    const s = room.seats[ws.seat];
    if (s && s.ws === ws) {
      s.ws = null;
      s.discAt = Date.now();
      if (!room.game && s.kind === 'human') setTimeout(() => room.vacateIfGone(s), LOBBY_GRACE);
      // kopan oyuncu dönmezse rövanş onu beklemesin
      setTimeout(() => { if (room.checkRematch()) room.broadcast(); }, 13000);
      room.broadcast();
    }
  });
});

function handle(ws, m) {
  const err = (msg) => send(ws, { t: 'err', msg });
  if (m.t === 'ping') return send(ws, { t: 'pong' });

  if (m.t === 'create') {
    const room = new Room(makeCode(), cleanSettings(m));
    rooms.set(room.code, room);
    const token = crypto.randomBytes(12).toString('hex');
    room.seats[0] = { kind: 'human', name: cleanName(m.name), token };
    room.hostToken = token;
    return attach(ws, room, 0);
  }
  if (m.t === 'join') {
    const room = rooms.get(String(m.code || '').toUpperCase().trim());
    if (!room) return err('Oda bulunamadı — kodu kontrol et.');
    const act = room.seats.slice(0, room.n);
    // oyun sürerken yalnızca bir botun yerine oturulabilir
    const want = Number.isInteger(m.seat) ? m.seat : -1;
    let seat = -1;
    if (want >= 0 && want < act.length && (act[want].kind === 'bot' || (!room.game && act[want].kind === 'empty'))) seat = want;
    if (seat < 0) seat = room.game ? -1 : act.findIndex((x) => x.kind === 'empty');
    if (seat < 0) seat = act.findIndex((x) => x.kind === 'bot');
    if (seat < 0) return err(room.game ? 'Oyun başladı ve boş koltuk yok.' : 'Oda dolu.');
    const name = uniqueName(room, cleanName(m.name));
    room.seats[seat] = { kind: 'human', name, token: crypto.randomBytes(12).toString('hex') };
    if (room.game) {
      room.game.names[seat] = name;
      room.game.say(`${name} oyuna katıldı (botun yerine).`);
    }
    attach(ws, room, seat);
    return room.notify(`${name} odaya katıldı 👋`);
  }
  if (m.t === 'resume') {
    const room = rooms.get(String(m.code || '').toUpperCase());
    const seat = room ? room.seats.findIndex((s) => s.kind === 'human' && s.token === m.token) : -1;
    if (seat < 0) return send(ws, { t: 'resumeFail' });
    return attach(ws, room, seat);
  }

  const room = ws.room;
  if (!room) return err('Bir odada değilsin.');
  const seat = ws.seat;
  const isHost = room.seats[seat].token === room.hostToken;
  const g = room.game;

  switch (m.t) {
    case 'settings': {
      if (g || !isHost) return;
      const st = cleanSettings(m, room.settings);
      const newN = st.mode === 'team' ? 4 : st.n;
      if (room.seats.slice(newN).some((s) => s.kind === 'human')) return err('Önce fazla koltuklardaki oyuncular otursun.');
      for (let i = newN; i < 4; i++) room.seats[i] = { kind: 'empty' };
      room.settings = st;
      return room.broadcast();
    }
    case 'kick': {
      if (g || !isHost) return;
      const i = m.seat | 0;
      const t = room.seats[i];
      if (i === seat || !t || t.kind !== 'human') return;
      if (t.ws) { t.ws.room = null; send(t.ws, { t: 'kicked' }); }
      room.seats[i] = { kind: 'empty' };
      return room.broadcast();
    }
    case 'sit': {
      if (g) return;
      const to = m.seat | 0;
      if (to < 0 || to >= room.n || to === seat) return;
      const other = room.seats[to];
      if (other.kind === 'human') {
        // dolu koltuk: karşı tarafın onayı gerekir
        if (!other.ws) return err(`${other.name} şu an bağlı değil.`);
        room.swaps.set(room.seats[seat].token, other.token);
        return room.broadcast();
      }
      room.swapSeats(seat, to);
      return room.broadcast();
    }
    case 'swapReply': {
      if (g) return;
      const from = m.from | 0;
      const asker = room.seats[from];
      const me = room.seats[seat];
      if (!asker || asker.kind !== 'human' || room.swaps.get(asker.token) !== me.token) return;
      room.swaps.delete(asker.token);
      if (m.ok) {
        room.swapSeats(seat, from);
        room.notify(`${asker.name} ve ${me.name} yer değiştirdi.`);
      } else send(asker.ws, { t: 'note', msg: `${me.name} yer değiştirmek istemedi.` });
      return room.broadcast();
    }
    case 'rematch': {
      if (!g || g.phase !== 'over') return;
      room.rematch.add(room.seats[seat].token);
      room.checkRematch();
      return room.broadcast();
    }
    case 'rematchNo': {
      if (!g || g.phase !== 'over' || !room.rematch.size) return;
      room.rematch.clear();
      room.notify(`${room.seats[seat].name} rövanşı kabul etmedi.`);
      return room.broadcast();
    }
    case 'bot': {
      if (g || !isHost) return;
      const i = m.seat | 0;
      if (i < 0 || i >= room.n || room.seats[i].kind === 'human') return;
      room.seats[i] = m.on ? { kind: 'bot', name: '🤖 ' + BOT_NAMES[(i * 2 + room.code.charCodeAt(0)) % BOT_NAMES.length] } : { kind: 'empty' };
      return room.broadcast();
    }
    case 'start':
      if (g || !isHost) return;
      room.startGame();
      return room.broadcast();
    case 'next':
      if (!g) return;
      if (g.phase === 'roundEnd') g.nextRound();
      return room.broadcast();
    case 'lobby': {
      if (!g || !isHost) return;
      room.game = null;
      room.rematch.clear();
      room.dropLeft();
      for (let i = 0; i < 4; i++) if (room.seats[i].kind === 'bot') room.seats[i] = { kind: 'empty' };
      return room.broadcast();
    }
    case 'leave': {
      const me = room.seats[seat];
      const wasHost = me.token === room.hostToken;
      ws.room = null;
      if (!g) room.seats[seat] = { kind: 'empty' };
      else { me.ws = null; me.discAt = 0; me.token = null; } // yerine bot oynar
      if (wasHost) {
        const nh = room.seats.find((x) => x.kind === 'human' && x.token);
        room.hostToken = nh ? nh.token : null;
      }
      send(ws, { t: 'left' });
      room.checkRematch();
      return room.broadcast();
    }
    case 'ask': case 'answer': {
      if (!g) return;
      const r = m.t === 'ask' ? g.ask(seat, m.claim == null ? null : m.claim) : g.answerAsk(seat, m.n);
      if (!r.ok) return err(r.err);
      return room.broadcast();
    }
    case 'cut': case 'draw': case 'take': case 'meld': case 'discard': {
      if (!g) return;
      const r = applyAction(g, seat, m.t === 'meld' ? { t: 'meld', ids: m.ids, meldId: m.meldId } : m);
      if (!r.ok) return err(r.err);
      return room.broadcast();
    }
  }
}

setInterval(() => {
  for (const [c, r] of rooms) if (!r.humanCount() && Date.now() - r.touched > 30 * 60 * 1000) { clearTimeout(r.timer); rooms.delete(c); }
}, 5 * 60 * 1000);

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Oyun hazır: http://localhost:${PORT}`);
  lanAddrs().forEach((a) => console.log(`  Aynı ağdaki arkadaşların için: http://${a}:${PORT}`));
});
