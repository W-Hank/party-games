/* Cabo · 单局引擎（简化版）
   4 张手牌，抽牌/换牌，功能牌：7/8 看自己、9/10 看别人、J/Q 盲换、K 看后换
   喊 Cabo 后其他人各再走一轮，比总点数，最小者胜；喊的人不是最小则 +10 */

const SUITS = ['♠', '♥', '♣', '♦'];

function buildDeck() {
  const d = [];
  let id = 0;
  SUITS.forEach(s => {
    for (let v = 1; v <= 13; v++) d.push({ id: 'k' + (++id), v, suit: s });
  });
  return d;
}

function shuffle(a) {
  const x = a.slice();
  for (let i = x.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [x[i], x[j]] = [x[j], x[i]];
  }
  return x;
}

function log(s, t) { s.log.push({ t: Date.now(), text: t }); if (s.log.length > 120) s.log.shift(); }
function byId(s, id) { return s.players.find(p => p.id === id); }
function cur(s) { return s.players[s.turn]; }
function power(v) {
  if (v === 7 || v === 8) return 'peekSelf';
  if (v === 9 || v === 10) return 'peekOther';
  if (v === 11 || v === 12) return 'blindSwap';
  if (v === 13) return 'lookSwap';
  return null;
}

function createState(players) {
  const s = {
    kind: 'cabo',
    players: players.map((p, i) => ({ id: p.id, name: p.name, seat: i, cards: [], score: 0, called: false })),
    deck: shuffle(buildDeck()),
    discard: [],
    turn: 0,
    round: 0,
    phase: 'look',          /* look → turn → final → over */
    drawn: null,            /* 本轮摸到还没处理的牌 */
    pending: null,
    caboBy: null,
    finalTurns: 0,
    winnerId: null,
    log: []
  };
  dealRound(s);
  return s;
}

function dealRound(s) {
  s.round++;
  s.deck = shuffle(buildDeck());
  s.discard = [];
  s.players.forEach(p => {
    p.cards = [];
    p.called = false;
    for (let i = 0; i < 4; i++) p.cards.push(s.deck.pop());
  });
  s.discard.push(s.deck.pop());
  s.turn = (s.round - 1) % s.players.length;
  s.phase = 'look';
  s.lookLeft = 2;
  s.lookSeat = s.turn;
  s.caboBy = null;
  s.finalTurns = 0;
  log(s, '第 ' + s.round + ' 轮开始。先各自看自己两张牌。');
}

function total(p) { return p.cards.reduce((a, c) => a + c.v, 0); }

function action(s, pid, act) {
  if (!s) return { ok: false, error: '这一局起不来' };
  if (s.phase === 'over') return { ok: false, error: '已经结束了' };
  const p = byId(s, pid);
  if (!p) return { ok: false, error: '你不在这一局里' };
  const me = cur(s);

  /* 开局看牌 */
  if (s.phase === 'look') {
    if (p.id !== me.id) return { ok: false, error: '等 ' + me.name + ' 看牌' };
    const i = Number(act.index);
    if (!(i >= 0 && i < 4)) return { ok: false, error: '选一张自己的牌' };
    s.peek = { playerId: p.id, index: i, card: p.cards[i] };
    s.lookLeft--;
    if (s.lookLeft <= 0) {
      s.peek = null;
      s.phase = 'turn';
      log(s, '第 ' + s.round + ' 轮开始，' + me.name + ' 先手。');
    }
    return { ok: true };
  }

  if (s.phase === 'final' && p.id !== me.id) return { ok: false, error: '还没轮到你' };

  /* 功能牌待处理 */
  if (s.pending) {
    if (s.pending.playerId !== pid) return { ok: false, error: '等 ' + byId(s, s.pending.playerId).name + ' 处理' };
    return resolvePending(s, p, act);
  }

  if (p.id !== me.id) return { ok: false, error: '还没轮到你' };

  if (act.type === 'draw') {
    if (s.drawn) return { ok: false, error: '先把这张处理掉' };
    if (!s.deck.length) { reshuffle(s); }
    s.drawn = s.deck.pop();
    return { ok: true };
  }

  if (act.type === 'takeDiscard') {
    if (s.drawn) return { ok: false, error: '先把这张处理掉' };
    if (!s.discard.length) return { ok: false, error: '弃牌堆是空的' };
    const i = Number(act.index);
    if (!(i >= 0 && i < 4)) return { ok: false, error: '选一张自己的牌换掉' };
    const card = s.discard.pop();
    s.discard.push(p.cards[i]);
    p.cards[i] = card;
    log(s, p.name + ' 拿走弃牌堆的 ' + card.v + '，换掉一张。');
    endTurn(s);
    return { ok: true };
  }

  if (act.type === 'swap') {
    if (!s.drawn) return { ok: false, error: '先摸一张牌' };
    const i = Number(act.index);
    if (!(i >= 0 && i < 4)) return { ok: false, error: '选一张自己的牌换掉' };
    s.discard.push(p.cards[i]);
    p.cards[i] = s.drawn;
    log(s, p.name + ' 把摸到的牌换进手里。');
    s.drawn = null;
    endTurn(s);
    return { ok: true };
  }

  if (act.type === 'discardDrawn') {
    if (!s.drawn) return { ok: false, error: '先摸一张牌' };
    const c = s.drawn;
    s.discard.push(c);
    s.drawn = null;
    const pw = power(c.v);
    log(s, p.name + ' 弃掉 ' + c.v + (pw ? '，触发功能：' + pwName(pw) : '') + '。');

    if (!pw) { endTurn(s); return { ok: true }; }

    s.pending = { playerId: p.id, type: pw };
    return { ok: true };
  }

  if (act.type === 'callCabo') {
    if (s.drawn) return { ok: false, error: '先把牌处理完' };
    if (s.caboBy) return { ok: false, error: '已经有人喊了' };
    s.caboBy = p.id;
    s.phase = 'final';
    s.finalTurns = s.players.length - 1;
    log(s, p.name + ' 喊 Cabo！其他人各还有一轮。');
    advance(s);
    return { ok: true };
  }

  return { ok: false, error: '不认识的动作' };
}

function pwName(pw) {
  return { peekSelf: '看自己一张', peekOther: '看别人一张', blindSwap: '盲换两张', lookSwap: '看一张后可换' }[pw] || pw;
}

function resolvePending(s, p, act) {
  const t = s.pending.type;

  if (t === 'peekSelf') {
    const i = Number(act.index);
    if (!(i >= 0 && i < 4)) return { ok: false, error: '选自己一张牌' };
    s.peek = { playerId: p.id, index: i, card: p.cards[i] };
    s.pending = null;
    log(s, p.name + ' 看了自己一张牌。');
    endTurn(s);
    return { ok: true };
  }

  if (t === 'peekOther') {
    const target = s.players.find(x => x.id === act.targetId);
    const i = Number(act.index);
    if (!target || target.id === p.id) return { ok: false, error: '选别人一张牌' };
    if (!(i >= 0 && i < 4)) return { ok: false, error: '选第几张' };
    s.peek = { playerId: p.id, target: target.name, index: i, card: target.cards[i] };
    s.pending = null;
    log(s, p.name + ' 看了 ' + target.name + ' 一张牌。');
    endTurn(s);
    return { ok: true };
  }

  if (t === 'blindSwap') {
    const a = s.players.find(x => x.id === act.a);
    const b = s.players.find(x => x.id === act.b);
    if (!a || !b) return { ok: false, error: '选两个人' };
    const ai = Number(act.ai), bi = Number(act.bi);
    if (!(ai >= 0 && ai < 4) || !(bi >= 0 && bi < 4)) return { ok: false, error: '选第几张' };
    const tmp = a.cards[ai];
    a.cards[ai] = b.cards[bi];
    b.cards[bi] = tmp;
    s.pending = null;
    log(s, p.name + ' 盲换了两张牌。');
    endTurn(s);
    return { ok: true };
  }

  if (t === 'lookSwap') {
    if (act.step === 'look') {
      const target = s.players.find(x => x.id === act.targetId) || p;
      const i = Number(act.index);
      if (!(i >= 0 && i < 4)) return { ok: false, error: '选一张牌' };
      s.peek = { playerId: p.id, target: target.name, index: i, card: target.cards[i] };
      s.pending = { playerId: p.id, type: 'lookSwap', looked: { targetId: target.id, index: i } };
      log(s, p.name + ' 用国王看了一张牌。');
      return { ok: true };
    }
    /* 看完了：可换可不换 */
    const looked = s.pending.looked;
    if (act.swapWith) {
      const other = s.players.find(x => x.id === act.swapWith);
      const oi = Number(act.oi);
      const mine = Number(act.mi);
      if (!other || !(oi >= 0 && oi < 4) || !(mine >= 0 && mine < 4)) return { ok: false, error: '选两张牌' };
      const tmp = p.cards[mine];
      p.cards[mine] = other.cards[oi];
      other.cards[oi] = tmp;
      log(s, p.name + ' 用国王换了一张牌。');
    } else {
      log(s, p.name + ' 用国王看完不换。');
    }
    s.pending = null;
    s.peek = null;
    endTurn(s);
    return { ok: true };
  }

  return { ok: false, error: '不认识的功能' };
}

function reshuffle(s) {
  if (s.discard.length <= 1) return;
  const top = s.discard.pop();
  s.deck = shuffle(s.discard);
  s.discard = [top];
  log(s, '牌堆摸完，弃牌洗回牌堆。');
}

function endTurn(s) {
  if (s.phase === 'final') {
    s.finalTurns--;
    if (s.finalTurns <= 0) return finishRound(s);
  }
  advance(s);
}

function advance(s) {
  const n = s.players.length;
  s.turn = (s.turn + 1) % n;
  s.peek = null;
}

function finishRound(s) {
  s.phase = 'over';
  s.players.forEach(p => { p.total = total(p); });
  const caller = s.caboBy ? byId(s, s.caboBy) : null;
  let best = s.players[0];
  s.players.forEach(p => { if (p.total < best.total) best = p; });

  if (caller && caller.id !== best.id) {
    caller.total += 10;
    log(s, caller.name + ' 喊了 Cabo 但不是最小，罚 +10。');
  }
  s.players.forEach(p => { p.score += p.total; });
  s.winnerId = s.players.slice().sort((a, b) => a.total - b.total)[0].id;
  log(s, '本轮结束：' + s.players.map(p => p.name + ' ' + p.total).join('，') + '。');
}

function viewFor(s, pid) {
  if (!s) return null;
  const me = byId(s, pid);
  return {
    kind: 'cabo',
    phase: s.phase,
    round: s.round,
    turnId: cur(s) ? cur(s).id : null,
    isMyTurn: !!(cur(s) && cur(s).id === pid),
    drawn: s.drawn ? { id: s.drawn.id, v: s.drawn.v, suit: s.drawn.suit } : null,
    topDiscard: s.discard.length ? { v: s.discard[s.discard.length - 1].v, suit: s.discard[s.discard.length - 1].suit } : null,
    myCards: me ? me.cards.map((c, i) => ({ i, v: c.v, suit: c.suit, known: s.peek && s.peek.playerId === pid && s.peek.index === i && !s.peek.target })) : [],
    peek: s.peek && s.peek.playerId === pid ? s.peek : null,
    pending: s.pending ? { mine: s.pending.playerId === pid, type: s.pending.type, name: pwName(s.pending.type) } : null,
    caboBy: s.caboBy,
    lookLeft: s.phase === 'look' ? s.lookLeft : 0,
    players: s.players.map(p => ({
      id: p.id, name: p.name, isMe: p.id === pid,
      count: p.cards.length,
      score: p.score,
      total: s.phase === 'over' ? p.total : null,
      cards: s.phase === 'over' ? p.cards.map(c => ({ v: c.v, suit: c.suit })) : null
    })),
    winnerId: s.winnerId,
    log: s.log.slice(-14)
  };
}

module.exports = { createState, action, viewFor, power };
