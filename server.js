/* 聚会游戏服务端：游戏选择 → 房间、座位、人数上限、断线重连、聊天。
   状态由服务端保管，客户端只发动作。 */
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const express = require('express');
const { Server } = require('socket.io');

const PORT = process.env.PORT || 3200;
const app = express();
app.use(express.static(path.join(__dirname, 'public')));

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

/* ---------- 游戏清单 ---------- */
const { GAMES } = require('./games-info');
const LOVE_LETTER = require('./games/love-letter');

const EXPLODING = require('./games/exploding-cats');
const FLIP7 = require('./games/flip7');
const UNO = require('./games/uno');
const UNDERCOVER = require('./games/undercover');
const CODENAMES = require('./games/codenames');
const AVALON = require('./games/avalon');
const NIMMT = require('./games/nimmt');
const HALLI = require('./games/halli');
const CABO = require('./games/cabo');
const RUMMIKUB = require('./games/rummikub');
const CARCASSONNE = require('./games/carcassonne');
const DRAW = require('./games/draw');
const ONUW = require('./games/onuw');
const CATAN = require('./games/catan');

const ENGINES = { 'love-letter': LOVE_LETTER, 'exploding': EXPLODING, 'flip7': FLIP7, 'uno': UNO, 'undercover': UNDERCOVER, 'codenames': CODENAMES, 'avalon': AVALON, 'draw': DRAW, 'onuw': ONUW, 'catan': CATAN, 'nimmt': NIMMT, 'halli': HALLI, 'cabo': CABO, 'rummikub': RUMMIKUB, 'carcassonne': CARCASSONNE };

/* ---------- 房间 ---------- */
const rooms = new Map();
const byToken = new Map();
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function newCode() {
  for (let i = 0; i < 50; i++) {
    let c = '';
    for (let k = 0; k < 6; k++) c += CODE_CHARS[crypto.randomInt(CODE_CHARS.length)];
    if (!rooms.has(c)) return c;
  }
  return null;
}

function newRoom(code, gameId, maxPlayers, variantId, deckId, rules) {
  const g = GAMES[gameId];
  return {
    code,
    gameId,
    gameName: g ? g.name : gameId,
    maxPlayers: Math.max(g ? g.min : 2, Math.min(g ? g.max : 10, maxPlayers || (g ? g.max : 4))),
    variantId: variantId || (g && g.variants && g.variants[0] ? g.variants[0].id : 'classic'),
    deckId: deckId || (g && g.decks && g.decks[0] ? g.decks[0].id : 'classic'),
    rules: rules || null,
    hostId: null,
    players: [],
    spectators: [],
    chat: [],
    game: null,
    createdAt: Date.now()
  };
}

function transferHost(room, leavingId) {
  if (room.hostId !== leavingId) return;
  const next = room.players.find(x => x.online && x.id !== leavingId);
  room.hostId = next ? next.id : null;
}

function publicRoom(room) {
  return {
    code: room.code,
    gameId: room.gameId,
    gameName: room.gameName,
    variantId: room.variantId,
    deckId: room.deckId,
    maxPlayers: room.maxPlayers,
    hostId: room.hostId,
    players: room.players.map(p => ({
      id: p.id, name: p.name, seat: p.seat, ready: p.ready, online: p.online
    })),
    chat: room.chat.slice(-30),
    game: room.game ? { id: room.game.id } : null
  };
}

function broadcast(code) {
  const room = rooms.get(code);
  if (room) io.to(code).emit('room', publicRoom(room));
  queueSave();
}

function addPlayer(room, name, token) {
  const p = {
    id: crypto.randomUUID(),
    name: (name || '玩家').slice(0, 12),
    seat: room.players.length,
    ready: false,
    online: true
  };
  room.players.push(p);
  if (!room.hostId) room.hostId = p.id;
  byToken.set(token, { code: room.code, playerId: p.id });
  return p;
}

function findPlayerByToken(room, token) {
  const rec = byToken.get(token);
  if (!rec || rec.code !== room.code) return null;
  return room.players.find(p => p.id === rec.playerId) || null;
}

/* ---------- 游戏视图 ---------- */
function sendViews(room) {
  if (room.spectators && room.spectators.length) {
    const st = room.game && room.game.state;
    const pub = {
      phase: st ? st.phase : null,
      log: st && st.log ? st.log.slice(-14).map(l => l.text || '') : [],
      players: room.players.map(p => ({ id: p.id, name: p.name, ready: !!p.ready }))
    };
    room.spectators.forEach(sp => {
      if (sp.socketId) io.to(sp.socketId).emit('spectate', { gameId: room.game ? room.game.id : null, view: pub });
    });
  }

  const engine = ENGINES[room.gameId];
  if (!engine || !room.game || !room.game.state) return;
  room.players.forEach(p => {
    if (!p.socketId) return;
    const v = engine.viewFor(room.game.state, p.id);
    io.to(p.socketId).emit('game', { gameId: room.gameId, view: v });
  });
}

/* ---------- socket ---------- */
io.on('connection', socket => {
  let joined = null;

  socket.emit('games', Object.keys(GAMES).map(id => ({ id, ...GAMES[id] })));

  socket.on('hello', ({ token } = {}, ack) => {
    const rec = token && byToken.get(token);
    if (!rec) return ack && ack({ ok: false });
    const room = rooms.get(rec.code);
    if (!room) { byToken.delete(token); return ack && ack({ ok: false }); }
    const p = room.players.find(x => x.id === rec.playerId);
    if (!p) return ack && ack({ ok: false });

    p.online = true;
    p.socketId = socket.id;
    joined = { code: room.code, playerId: p.id };
    socket.join(room.code);
    if (room.game) sendViews(room);
    ack && ack({ ok: true, token, me: p.id, room: publicRoom(room) });
    broadcast(room.code);
  });

  socket.on('create', ({ name, gameId, maxPlayers, variantId, deckId, rules } = {}, ack) => {
    if (!GAMES[gameId]) return ack && ack({ ok: false, error: '没有这个游戏' });
    const code = newCode();
    if (!code) return ack && ack({ ok: false, error: '房间建不出来，稍后再试' });

    const room = newRoom(code, gameId, maxPlayers, variantId, deckId, rules);
    rooms.set(code, room);
    const tk = crypto.randomUUID();
    const p = addPlayer(room, name, tk);
    p.socketId = socket.id;
    joined = { code, playerId: p.id };
    socket.join(code);
    const out = { ok: true, me: p.id, room: publicRoom(room) };
    out["token"] = tk;
    ack && ack(out);
    broadcast(code);
  });

  socket.on('join', ({ code, name, token, spectate } = {}, ack) => {
    const c = String(code || '').toUpperCase().trim();
    const room = rooms.get(c);
    if (!room) return ack && ack({ ok: false, error: '没有这个房间' });

    if (spectate) {
      const sp = { id: 'spec-' + Math.random().toString(36).slice(2, 8), name: String(name || '观众').slice(0, 12), socketId: socket.id };
      room.spectators.push(sp);
      joined = { code: c, playerId: sp.id, spectate: true };
      socket.join(c);
      ack && ack({ ok: true, me: sp.id, spectate: true, room: publicRoom(room) });
      broadcast(code);
      return;
    }

    const exist = token ? findPlayerByToken(room, token) : null;
    if (exist) {
      exist.online = true;
      if (name) exist.name = String(name).slice(0, 12);
      joined = { code: c, playerId: exist.id };
      socket.join(c);
      ack && ack({ ok: true, token, me: exist.id, room: publicRoom(room) });
      broadcast(c);
      return;
    }

    if (room.game) return ack && ack({ ok: false, error: '这局已经开始了' });
    if (room.players.length >= room.maxPlayers) {
      return ack && ack({ ok: false, error: '房间满了（' + room.maxPlayers + ' 人上限）' });
    }

    const tk = token || crypto.randomUUID();
    const p = addPlayer(room, name, tk);
    p.socketId = socket.id;
    joined = { code: c, playerId: p.id };
    socket.join(c);
    ack && ack({ ok: true, token: tk, me: p.id, room: publicRoom(room) });
    broadcast(c);
  });

  socket.on('ready', ({ ready } = {}, ack) => {
    if (!joined) return ack && ack({ ok: false });
    const room = rooms.get(joined.code);
    const p = room && room.players.find(x => x.id === joined.playerId);
    if (!p) return ack && ack({ ok: false });
    p.ready = !!ready;
    broadcast(joined.code);
    ack && ack({ ok: true });
  });

  socket.on('chat', ({ text } = {}, ack) => {
    if (!joined) return ack && ack({ ok: false });
    const room = rooms.get(joined.code);
    const p = room && room.players.find(x => x.id === joined.playerId);
    const t = String(text || '').slice(0, 200).trim();
    if (!p || !t) return ack && ack({ ok: false });
    room.chat.push({ from: p.name, text: t, at: Date.now() });
    if (room.chat.length > 50) room.chat.shift();
    broadcast(joined.code);
    ack && ack({ ok: true });
  });

  socket.on('start', (_, ack) => {
    if (!joined) return ack && ack({ ok: false });
    const room = rooms.get(joined.code);
    if (!room) return ack && ack({ ok: false });
    if (room.hostId !== joined.playerId) return ack && ack({ ok: false, error: '只有房主能开始' });

    const g = GAMES[room.gameId];
    const need = g ? g.min : 2;
    if (room.players.length < need) return ack && ack({ ok: false, error: '至少 ' + need + ' 个人' });
    if (!room.players.every(p => p.ready)) return ack && ack({ ok: false, error: '还有人没准备' });

    const engine = ENGINES[room.gameId];
    if (!engine) {
      room.game = { id: room.gameId, state: { startedAt: Date.now() } };
      broadcast(joined.code);
      return ack && ack({ ok: true, stub: true });
    }
    room.game = { id: room.gameId, state: engine.createState(room.players, { variantId: room.variantId, deckId: room.deckId, rules: room.rules, targetScore: room.variantId === 'quick' ? 100 : 200 }) };
    sendViews(room);
    broadcast(joined.code);
    ack && ack({ ok: true });
  });

  socket.on('restart', (_, ack) => {
    if (!joined) return ack && ack({ ok: false });
    const room = rooms.get(joined.code);
    if (!room || !room.game) return ack && ack({ ok: false, error: '这局还没开始' });
    if (room.hostId !== joined.playerId) return ack && ack({ ok: false, error: '只有房主能重开' });

    const engine = ENGINES[room.gameId];
    if (!engine) return ack && ack({ ok: false, error: '这个游戏还没接引擎' });

    room.players.forEach(p => { p.ready = false; });
    room.game = {
      id: room.gameId,
      state: engine.createState(room.players, {
        variantId: room.variantId,
        deckId: room.deckId,
        rules: room.rules,
        targetScore: room.variantId === 'quick' ? 100 : 200
      })
    };
    sendViews(room);
    broadcast(joined.code);
    ack && ack({ ok: true });
  });

  socket.on('action', (payload, ack) => {
    if (!joined) return ack && ack({ ok: false, error: '不在房间里' });
    const room = rooms.get(joined.code);
    if (!room || !room.game) return ack && ack({ ok: false, error: '这局还没开始' });

    const engine = ENGINES[room.gameId];
    if (!engine) return ack && ack({ ok: false, error: '这个游戏还没接引擎' });

    const res = engine.action(room.game.state, joined.playerId, payload);
    sendViews(room);
    if (room.game.state.phase === 'over') broadcast(joined.code);
    ack && ack(res || { ok: true });
  });

  /* ---------- 语音（WebRTC 信令，音频点对点不过服务器） ---------- */
  socket.on('voice-join', (_, ack) => {
    if (!joined) return ack && ack({ ok: false });
    const room = rooms.get(joined.code);
    if (!room) return ack && ack({ ok: false });
    room.voice = room.voice || {};
    const peers = Object.keys(room.voice).filter(id => id !== joined.playerId);
    room.voice[joined.playerId] = socket.id;
    const me = room.players.find(p => p.id === joined.playerId);
    socket.to(joined.code).emit('voice-joined', { id: joined.playerId, name: me ? me.name : '?' });
    ack && ack({ ok: true, peers });
  });

  socket.on('voice-leave', (_, ack) => {
    if (!joined) return ack && ack({ ok: false });
    const room = rooms.get(joined.code);
    if (!room || !room.voice) return ack && ack({ ok: true });
    delete room.voice[joined.playerId];
    socket.to(joined.code).emit('voice-left', { id: joined.playerId });
    ack && ack({ ok: true });
  });

  socket.on('voice-signal', ({ to, data } = {}, ack) => {
    if (!joined) return ack && ack({ ok: false });
    const room = rooms.get(joined.code);
    if (!room || !room.voice) return ack && ack({ ok: false });
    const targetSocket = room.voice[to];
    if (!targetSocket) return ack && ack({ ok: false, error: '对方不在语音里' });
    io.to(targetSocket).emit('voice-signal', { from: joined.playerId, data });
    ack && ack({ ok: true });
  });

  socket.on('leave', (_, ack) => {
    if (!joined) return ack && ack({ ok: true });
    const room = rooms.get(joined.code);
    if (room) {
      room.players = room.players.filter(x => x.id !== joined.playerId);
      room.players.forEach((x, i) => { x.seat = i; });
      transferHost(room, joined.playerId);
      broadcast(joined.code);
    }
    socket.leave(joined.code);
    joined = null;
    ack && ack({ ok: true });
  });

  socket.on('disconnect', () => {
    if (!joined) return;
    const room = rooms.get(joined.code);
    if (!room) return;
    const p = room.players.find(x => x.id === joined.playerId);
    if (!p) return;
    p.online = false;
    p.ready = false;
    transferHost(room, p.id);

    if (room.players.every(x => !x.online)) {
      setTimeout(() => {
        const r = rooms.get(joined.code);
        if (r && r.players.every(x => !x.online)) {
          rooms.delete(joined.code);
          for (const [k, v] of byToken) if (v.code === joined.code) byToken.delete(k);
        }
      }, 10 * 60 * 1000);
    }
    broadcast(joined.code);
  });
});

/* ---------- 房间持久化：只存大厅里的房间 ----------
   对局中的状态里有 Map/Set（卡坦棋盘、卡卡颂连通块），JSON 存不了，
   所以重启只保住「房间和座位」，正在打的那局会没。 */
const fs = require('fs');
const STORE_DIR = path.join(__dirname, 'store');
const STORE_FILE = path.join(STORE_DIR, 'rooms.json');
let __saveTimer = null;

function snapshotRooms() {
  const tokenOf = new Map();
  for (const [tk, rec] of byToken) tokenOf.set(rec.code + '|' + rec.playerId, tk);

  const out = [];
  rooms.forEach(room => {
    if (room.game) return;
    out.push({
      code: room.code,
      gameId: room.gameId,
      maxPlayers: room.maxPlayers,
      variantId: room.variantId,
      deckId: room.deckId,
      rules: room.rules || null,
      hostId: room.hostId,
      createdAt: room.createdAt,
      chat: (room.chat || []).slice(-30),
      players: room.players.map(p => ({
        id: p.id,
        name: p.name,
        seat: p.seat,
        ready: !!p.ready,
        token: tokenOf.get(room.code + '|' + p.id) || null
      }))
    });
  });
  return { v: 1, savedAt: Date.now(), rooms: out };
}

function saveRoomsNow() {
  try {
    fs.mkdirSync(STORE_DIR, { recursive: true });
    const tmp = STORE_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(snapshotRooms()), 'utf8');
    fs.renameSync(tmp, STORE_FILE);
  } catch (e) {}
}

function queueSave() {
  if (__saveTimer) return;
  __saveTimer = setTimeout(() => { __saveTimer = null; saveRoomsNow(); }, 800);
}

function loadRooms() {
  try {
    if (!fs.existsSync(STORE_FILE)) return;
    const data = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8'));
    const now = Date.now();
    (data.rooms || []).forEach(r => {
      if (!r || !r.code || rooms.has(r.code) || !GAMES[r.gameId]) return;
      if (now - (r.createdAt || 0) > 6 * 60 * 60 * 1000) return;

      const room = newRoom(r.code, r.gameId, r.maxPlayers, r.variantId, r.deckId, r.rules);
      room.createdAt = r.createdAt || now;
      room.chat = Array.isArray(r.chat) ? r.chat.slice(-30) : [];

      (r.players || []).forEach((pl, i) => {
        if (!pl || !pl.id) return;
        room.players.push({
          id: pl.id,
          name: pl.name,
          seat: typeof pl.seat === 'number' ? pl.seat : i,
          ready: false,
          online: false,
          socketId: null
        });
        if (pl.token) byToken.set(pl.token, { code: room.code, playerId: pl.id });
      });

      room.hostId = r.hostId && room.players.some(x => x.id === r.hostId)
        ? r.hostId
        : (room.players[0] ? room.players[0].id : null);

      rooms.set(room.code, room);
    });
    console.log('restored rooms: ' + rooms.size);
  } catch (e) {
    console.log('restore failed: ' + e.message);
  }
}

loadRooms();
process.on('SIGINT', () => { saveRoomsNow(); process.exit(0); });
process.on('SIGTERM', () => { saveRoomsNow(); process.exit(0); });
const SAVE_INTERVAL = setInterval(saveRoomsNow, 30000);
if (SAVE_INTERVAL.unref) SAVE_INTERVAL.unref();

server.listen(PORT, () => {
  console.log('party-games listening on http://127.0.0.1:' + PORT);
});

/* ---------- 定时器：给需要倒计时的引擎每秒推一次 ---------- */
const TICK_INTERVAL = setInterval(() => {
  const now = Date.now();
  rooms.forEach(room => {
    if (!room.game || !room.game.state) return;
    const engine = ENGINES[room.gameId];
    if (!engine || typeof engine.tick !== 'function') return;
    let changed = false;
    try { changed = engine.tick(room.game.state, now); } catch (e) { return; }
    if (changed) sendViews(room);
  });
}, 1000);
if (TICK_INTERVAL.unref) TICK_INTERVAL.unref();
