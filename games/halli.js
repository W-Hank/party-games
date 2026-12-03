/* 德国心脏病（Halli Galli）· 单局引擎
   规则依据：Haim Shafir 官方规则
   56 张牌、4 种水果，每张牌 1–5 个同种水果；桌上某种水果正好 5 个时拍铃 */

const FRUITS = ['banana', 'strawberry', 'lime', 'plum'];
const FNAME = { banana: '香蕉', strawberry: '草莓', lime: '青柠', plum: '李子' };

function shuffle(a) {
  const x = a.slice();
  for (let i = x.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [x[i], x[j]] = [x[j], x[i]];
  }
  return x;
}

function log(s, t) { s.log.push({ t: Date.now(), text: t }); if (s.log.length > 100) s.log.shift(); }

function buildDeck() {
  const d = [];
  let id = 0;
  /* 4 种水果 × 14 张 = 56；每张 1–5 个 */
  FRUITS.forEach(f => {
    const counts = [1, 1, 1, 2, 2, 2, 3, 3, 3, 4, 4, 5, 5, 5];
    counts.forEach(c => d.push({ id: 'c' + (++id), fruit: f, n: c }));
  });
  return shuffle(d);
}

function createState(players) {
  const deck = buildDeck();
  const n = players.length;
  const s = {
    kind: 'halli',
    players: players.map((p, i) => ({ id: p.id, name: p.name, seat: i, stack: [], out: false })),
    table: [],
    turn: 0,
    phase: 'playing',
    lastFlipper: null,
    winnerId: null,
    log: []
  };

  /* 平均发牌 */
  let i = 0;
  while (deck.length) {
    s.players[i % n].stack.push(deck.pop());
    i++;
  }

  log(s, n + ' 人开局，每人 ' + s.players.map(p => p.stack.length).join('/') + ' 张。');
  log(s, '轮到 ' + s.players[0].name + ' 翻牌。');
  return s;
}

function byId(s, id) { return s.players.find(p => p.id === id); }
function cur(s) { return s.players[s.turn]; }
function alive(s) { return s.players.filter(p => !p.out); }

function totals(s) {
  const t = { banana: 0, strawberry: 0, lime: 0, plum: 0 };
  s.table.forEach(c => { t[c.fruit] += c.n; });
  return t;
}

function exactlyFive(s) {
  const t = totals(s);
  return FRUITS.filter(f => t[f] === 5);
}

function nextTurn(s) {
  const n = s.players.length;
  for (let k = 0; k < n; k++) {
    s.turn = (s.turn + 1) % n;
    if (!s.players[s.turn].out) return;
  }
}

function action(s, pid, act) {
  if (!s) return { ok: false, error: '这一局起不来' };
  if (s.phase === 'over') return { ok: false, error: '已经结束了' };
  const p = byId(s, pid);
  if (!p) return { ok: false, error: '你不在这一局里' };
  if (p.out) return { ok: false, error: '你已经没有牌了' };
  if (!act || !act.type) return { ok: false, error: '不认识的动作' };

  if (act.type === 'flip') {
    if (cur(s).id !== pid) return { ok: false, error: '还没轮到你' };
    if (!p.stack.length) { p.out = true; return { ok: false, error: '你没有牌了' }; }

    const card = p.stack.pop();
    s.table.push(card);
    s.lastFlipper = p.id;
    log(s, p.name + ' 翻出 ' + card.n + ' 个' + FNAME[card.fruit] + '。');

    const five = exactlyFive(s);
    if (five.length) log(s, '桌上' + five.map(f => FNAME[f]).join('、') + '正好 5 个——可以拍铃！');

    if (!p.stack.length) {
      p.out = true;
      log(s, p.name + ' 的牌翻完了。');
      if (alive(s).length <= 1) {
        s.phase = 'over';
        s.winnerId = alive(s)[0] ? alive(s)[0].id : null;
        log(s, (s.winnerId ? byId(s, s.winnerId).name : '没人') + ' 收走全部，赢下这一局。');
        return { ok: true };
      }
    }
    nextTurn(s);
    return { ok: true };
  }

  if (act.type === 'ring') {
    const five = exactlyFive(s);
    if (five.length) {
      /* 抢到：桌上全部收走 */
      const got = s.table.length;
      p.stack = s.table.concat(p.stack);
      s.table = [];
      log(s, p.name + ' 拍铃成功，收走 ' + got + ' 张。');
      if (p.out) { p.out = false; }
      if (!cur(s).stack.length) {
        /* 该翻牌的人没牌了，顺延 */
        cur(s).out = true;
        if (alive(s).length <= 1) {
          s.phase = 'over';
          s.winnerId = alive(s)[0] ? alive(s)[0].id : null;
          return { ok: true };
        }
        nextTurn(s);
      }
      return { ok: true };
    }

    /* 拍错：给自己一张牌给对方 */
    if (p.stack.length) {
      const penalty = p.stack.pop();
      const target = s.lastFlipper ? byId(s, s.lastFlipper) : cur(s);
      if (target && target.id !== p.id) {
        target.stack.push(penalty);
        log(s, p.name + ' 拍错了，赔给 ' + target.name + ' 一张。');
      } else {
        s.table.push(penalty);
        log(s, p.name + ' 拍错了，那张牌留在桌上。');
      }
      if (!p.stack.length) {
        p.out = true;
        log(s, p.name + ' 没牌了，出局。');
        if (alive(s).length <= 1) {
          s.phase = 'over';
          s.winnerId = alive(s)[0] ? alive(s)[0].id : null;
          return { ok: true };
        }
        if (cur(s).out) nextTurn(s);
      }
    }
    return { ok: true };
  }

  return { ok: false, error: '不认识的动作' };
}

function viewFor(s, pid) {
  if (!s) return null;
  const t = totals(s);
  return {
    kind: 'halli',
    phase: s.phase,
    turnId: cur(s) ? cur(s).id : null,
    isMyTurn: !!(cur(s) && cur(s).id === pid),
    table: s.table.map(c => ({ fruit: c.fruit, name: FNAME[c.fruit], n: c.n })),
    totals: t,
    five: exactlyFive(s).map(f => FNAME[f]),
    myCount: (byId(s, pid) || {}).stack ? byId(s, pid).stack.length : 0,
    players: s.players.map(p => ({
      id: p.id, name: p.name, isMe: p.id === pid,
      count: p.stack.length, out: p.out
    })),
    winnerId: s.winnerId,
    log: s.log.slice(-14)
  };
}

module.exports = { createState, action, viewFor, FRUITS, FNAME };
