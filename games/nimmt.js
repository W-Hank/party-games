/* 牛头王（6 nimmt! / Take 5）· 单局引擎
   规则依据：Wolfgang Kramer 1994 官方规则
   104 张牌；每张有牛头数：11 的倍数 5 个、10 的倍数 3 个、5 的倍数 2 个、其余 1 个 */

const TOTAL = 104;
const ROWS = 4;

function bulls(n) {
  if (n % 11 === 0) return 5;
  if (n % 10 === 0) return 3;
  if (n % 5 === 0) return 2;
  return 1;
}

function shuffle(a) {
  const x = a.slice();
  for (let i = x.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [x[i], x[j]] = [x[j], x[i]];
  }
  return x;
}

function log(s, text) { s.log.push({ t: Date.now(), text }); if (s.log.length > 120) s.log.shift(); }

function createState(players, opts) {
  opts = opts || {};
  const target = opts.targetScore === 100 ? 100 : 66;
  const deck = shuffle(Array.from({ length: TOTAL }, (_, i) => i + 1));

  const s = {
    kind: 'nimmt',
    players: players.map((p, i) => ({
      id: p.id, name: p.name, seat: i,
      hand: [], picked: null, stack: [], score: 0
    })),
    rows: [[], [], [], []],
    deck,
    phase: 'pick',
    round: 0,
    pending: null,        /* 需要选一行收下时 */
    queue: [],            /* 本轮待结算的出牌，按点数升序 */
    target,
    winnerId: null,
    log: []
  };

  dealRound(s);
  return s;
}

function dealRound(s) {
  s.round++;
  s.deck = shuffle(Array.from({ length: TOTAL }, (_, i) => i + 1));
  s.players.forEach(p => {
    p.hand = [];
    p.picked = null;
    for (let i = 0; i < 10; i++) p.hand.push(s.deck.pop());
    p.hand.sort((a, b) => a - b);
  });
  s.rows = [[], [], [], []];
  for (let r = 0; r < ROWS; r++) s.rows[r].push(s.deck.pop());
  s.phase = 'pick';
  s.pending = null;
  s.queue = [];
  log(s, '第 ' + s.round + ' 轮开始，每人 10 张。起始行：' + s.rows.map(r => r[0]).join(' / '));
}

function byId(s, id) { return s.players.find(p => p.id === id); }
function rowBulls(row) { return row.reduce((a, n) => a + bulls(n), 0); }

function action(s, pid, act) {
  if (!s) return { ok: false, error: '这一局起不来' };
  if (s.phase === 'over') return { ok: false, error: '这一局已经结束了' };
  const p = byId(s, pid);
  if (!p) return { ok: false, error: '你不在这一局里' };
  if (!act || !act.type) return { ok: false, error: '不认识的动作' };

  /* 收行 */
  if (s.pending) {
    if (act.type !== 'takeRow') return { ok: false, error: '先选一行收下' };
    if (s.pending.playerId !== pid) return { ok: false, error: '等 ' + byId(s, s.pending.playerId).name + ' 选' };
    const r = Number(act.row);
    if (!(r >= 0 && r < ROWS)) return { ok: false, error: '选一行' };

    const taken = s.rows[r].slice();
    p.stack = p.stack.concat(taken);
    s.rows[r] = [s.pending.card];
    log(s, p.name + ' 收下第 ' + (r + 1) + ' 行（' + taken.join('、') + '），牛头 ' + taken.reduce((a, n) => a + bulls(n), 0) + ' 个。');
    s.pending = null;
    continueResolve(s);
    return { ok: true };
  }

  if (act.type === 'pick') {
    if (s.phase !== 'pick') return { ok: false, error: '现在不是出牌阶段' };
    if (p.picked) return { ok: false, error: '你已经选过了' };
    const card = Number(act.card);
    if (p.hand.indexOf(card) < 0) return { ok: false, error: '这张牌不在你手里' };
    p.picked = card;
    log(s, p.name + ' 已经选好一张。');

    if (s.players.every(x => x.picked)) startResolve(s);
    return { ok: true };
  }

  return { ok: false, error: '不认识的动作' };
}

function startResolve(s) {
  s.queue = s.players
    .map(p => ({ playerId: p.id, card: p.picked }))
    .sort((a, b) => a.card - b.card);
  s.players.forEach(p => { p.picked = null; });
  s.phase = 'resolve';
  log(s, '同时亮牌：' + s.queue.map(x => x.card).join(' → '));
  continueResolve(s);
}

function continueResolve(s) {
  while (s.queue.length) {
    const item = s.queue.shift();
    const p = byId(s, item.playerId);
    const card = item.card;

    /* 从手里移除 */
    const hi = p.hand.indexOf(card);
    if (hi >= 0) p.hand.splice(hi, 1);

    /* 找出比这张小的最大牌头所在行 */
    let bestRow = -1, bestTop = -1;
    for (let r = 0; r < ROWS; r++) {
      const top = s.rows[r][s.rows[r].length - 1];
      if (top < card && top > bestTop) { bestTop = top; bestRow = r; }
    }

    if (bestRow < 0) {
      /* 比所有行首都小 → 必须收一行 */
      s.pending = { playerId: p.id, card };
      s.phase = 'chooseRow';
      log(s, p.name + ' 的 ' + card + ' 比所有行首都小，必须收一行。');
      return;
    }

    s.rows[bestRow].push(card);
    if (s.rows[bestRow].length === 6) {
      const taken = s.rows[bestRow].slice(0, 5);
      p.stack = p.stack.concat(taken);
      s.rows[bestRow] = [card];
      log(s, p.name + ' 的 ' + card + ' 撑爆第 ' + (bestRow + 1) + ' 行，收下 ' + taken.join('、') +
        '（' + taken.reduce((a, n) => a + bulls(n), 0) + ' 个牛头）。');
    } else {
      log(s, p.name + ' 的 ' + card + ' 接到第 ' + (bestRow + 1) + ' 行。');
    }
  }

  /* 本轮结束 */
  if (s.players.every(p => !p.hand.length)) {
    s.players.forEach(p => { p.score += p.stack.reduce((a, n) => a + bulls(n), 0); });
    log(s, '第 ' + s.round + ' 轮结束，总分：' + s.players.map(p => p.name + ' ' + p.score).join('，') + '。');
    const top = s.players.slice().sort((a, b) => b.score - a.score)[0];
    if (top.score >= s.target) {
      s.phase = 'over';
      const win = s.players.slice().sort((a, b) => a.score - b.score)[0];
      s.winnerId = win.id;
      log(s, win.name + ' 分数最低，赢下这一局。');
      return;
    }
    s.players.forEach(p => { p.stack = []; });
    dealRound(s);
    return;
  }

  s.phase = 'pick';
}

function viewFor(s, pid) {
  if (!s) return null;
  const me = byId(s, pid);
  return {
    kind: 'nimmt',
    phase: s.phase,
    round: s.round,
    target: s.target,
    myHand: me ? me.hand.slice() : [],
    myPicked: me ? me.picked : null,
    myStack: me ? me.stack.slice() : [],
    pending: s.pending ? { mine: s.pending.playerId === pid, name: byId(s, s.pending.playerId).name, card: s.pending.card } : null,
    rows: s.rows.map(r => ({ cards: r.slice(), bulls: rowBulls(r) })),
    players: s.players.map(p => ({
      id: p.id, name: p.name, isMe: p.id === pid,
      score: p.score, handCount: p.hand.length,
      picked: !!p.picked,
      stackCount: p.stack.length,
      stackBulls: p.stack.reduce((a, n) => a + bulls(n), 0)
    })),
    winnerId: s.winnerId,
    log: s.log.slice(-16)
  };
}

module.exports = { createState, action, viewFor, bulls };
