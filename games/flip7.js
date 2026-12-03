/* Flip 7 · 单局引擎
   规则依据：The Op 官方规则
   牌堆按官方 94 张：0 和 1 各 1 张，2–12 张数等于自身（共 79）、加分牌 +2/+4/+6/+8/+10 各 1、×2 一张、Freeze / Flip Three / Second Chance 各 3 */

const VALUES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

function buildDeck() {
  const d = [];
  let uid = 0;
  const push = (t, v, extra) => d.push(Object.assign({ id: 'f' + (++uid), t, v }, extra || {}));

  /* 官方分布：0 和 1 各一张，2–12 的张数等于它自己的数字（2 有两张…12 有十二张） */
  VALUES.forEach(v => {
    const copies = v <= 1 ? 1 : v;
    for (let i = 0; i < copies; i++) push('num', v);
  });

  [2, 4, 6, 8, 10].forEach(n => push('plus', 0, { add: n, name: '+' + n }));
  push('x2', 0, { name: '×2' });

  for (let i = 0; i < 3; i++) push('freeze', 0, { name: 'Freeze' });
  for (let i = 0; i < 3; i++) push('flipthree', 0, { name: 'Flip Three' });
  for (let i = 0; i < 3; i++) push('second', 0, { name: 'Second Chance' });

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

function label(c) {
  if (c.t === 'num') return String(c.v);
  return c.name;
}

function log(s, text) {
  s.log.push({ t: Date.now(), text });
  if (s.log.length > 90) s.log.shift();
}

function createState(players, opts) {
  const target = (opts && opts.targetScore) || 200;
  const s = {
    kind: 'flip7',
    players: players.map((p, i) => ({
      id: p.id, name: p.name, seat: i, total: 0,
      live: { nums: [], mods: 0, mult: 1, second: 0, status: 'active', score: 0 }
    })),
    deck: shuffle(buildDeck()),
    discard: [],
    round: 0,
    targetScore: target,
    turn: 0,
    phase: 'playing',
    winnerId: null,
    log: [],
    private: {}
  };
  log(s, '开局，先到 ' + target + ' 分的人赢。');
  startRound(s);
  return s;
}

function startRound(s) {
  s.round++;
  s.deck = shuffle(s.deck.concat(s.discard));
  s.discard = [];
  s.players.forEach(p => {
    p.live = { nums: [], mods: 0, mult: 1, second: 0, status: 'active', score: 0 };
  });
  s.pending = null;
  s.turn = (s.round - 1) % s.players.length;
  log(s, '第 ' + s.round + ' 轮开始，' + s.players[s.turn].name + ' 先手。');
}

function cur(s) { return s.players[s.turn]; }

function scoreLive(live) {
  if (live.status === 'busted') return 0;
  const base = live.nums.reduce((a, b) => a + b, 0) + live.mods;
  let sc = base * live.mult;
  if (live.status === 'flipped') sc += 15;
  return sc;
}

function drawOne(s) {
  if (!s.deck.length) {
    s.deck = shuffle(s.discard);
    s.discard = [];
    if (!s.deck.length) return null;
  }
  return s.deck.pop();
}

function drawFor(s, p, forced) {
  const c = drawOne(s);
  if (!c) { p.live.status = 'stayed'; return null; }

  const live = p.live;

  switch (c.t) {
    case 'num': {
      if (live.nums.indexOf(c.v) >= 0) {
        if (live.second > 0) {
          live.second--;
          s.discard.push(c);
          log(s, p.name + ' 抽到重复的 ' + c.v + '，用掉 Second Chance 躲过一劫（重复的牌和这张一起弃掉）。');
          return c;
        }
        live.status = 'busted';
        s.discard.push(c);
        log(s, p.name + ' 抽到重复的 ' + c.v + '（手里已有 ' + c.v + '），爆了，这轮 0 分。');
        return c;
      }
      live.nums.push(c.v);
      s.discard.push(c);
      if (live.nums.length === 7) {
        live.status = 'flipped';
        log(s, p.name + ' 凑齐七张，Flip 7！+15 分。');
      }
      return c;
    }
    case 'plus':
      live.mods += c.add;
      s.discard.push(c);
      log(s, p.name + ' 抽到 +' + c.add + '。');
      return c;
    case 'x2':
      live.mult *= 2;
      s.discard.push(c);
      log(s, p.name + ' 抽到 ×2，这轮分数翻倍。');
      return c;
    case 'second':
      if (live.second > 0) {
        s.discard.push(c);
        log(s, p.name + ' 已有一张 Second Chance，这张作废。');
      } else {
        live.second++;
        s.discard.push(c);
        log(s, p.name + ' 拿到 Second Chance。');
      }
      return c;
    case 'freeze': {
      s.discard.push(c);
      if (forced) {
        live.status = 'frozen';
        log(s, p.name + ' 连抽抽到 Freeze，直接停手。');
        return c;
      }
      s.pending = { type: 'freeze', byId: p.id, name: 'Freeze' };
      log(s, p.name + ' 抽到 Freeze，要选一个人停手。');
      return c;
    }
    case 'flipthree': {
      s.discard.push(c);
      if (forced) { log(s, p.name + ' 连抽抽到 Flip Three，这张作废。'); return c; }
      s.pending = { type: 'flipthree', byId: p.id, name: 'Flip Three' };
      log(s, p.name + ' 抽到 Flip Three，要选一个人连抽三张。');
      return c;
    }
    default:
      s.discard.push(c);
      return c;
  }
}

function allDone(s) {
  return s.players.every(p => p.live.status !== 'active');
}

function nextPlayer(s) {
  const n = s.players.length;
  for (let i = 0; i < n; i++) {
    s.turn = (s.turn + 1) % n;
    if (s.players[s.turn].live.status === 'active') return true;
  }
  return false;
}

function endRound(s) {
  s.players.forEach(p => {
    p.live.score = scoreLive(p.live);
    p.total += p.live.score;
  });
  log(s, '第 ' + s.round + ' 轮结算：' + s.players.map(p => p.name + ' +' + p.live.score).join('，'));

  const top = s.players.slice().sort((a, b) => b.total - a.total)[0];
  if (top.total >= s.targetScore) {
    s.phase = 'over';
    s.winnerId = top.id;
    log(s, top.name + ' 达到 ' + s.targetScore + ' 分，赢下这一局。');
    return;
  }
  startRound(s);
}

/* ---------- 动作 ---------- */
function action(s, pid, act) {
  if (s.phase !== 'playing') return { ok: false, error: '这一局已经结束了' };

  /* 待处理：Freeze / Flip Three 选目标 */
  if (s.pending) {
    if (pid !== s.pending.byId) return { ok: false, error: '等 ' + nameOf(s, s.pending.byId) + ' 选目标' };
    if (act.type !== 'choose') return { ok: false, error: '先选一个人' };
    const victim = s.players.find(x => x.id === act.targetId);
    if (!victim) return { ok: false, error: '选一个人' };
    if (victim.live.status !== 'active') return { ok: false, error: victim.name + ' 这一轮已经结束了' };

    const kind = s.pending.type;
    s.pending = null;

    if (kind === 'freeze') {
      victim.live.status = 'frozen';
      log(s, victim.name + ' 被 Freeze，停手。');
    } else {
      log(s, victim.name + ' 要连抽三张。');
      for (let i = 0; i < 3; i++) {
        if (victim.live.status !== 'active') break;
        drawFor(s, victim, { forced: true });
      }
    }
    advance(s);
    return { ok: true };
  }

  const p = cur(s);
  if (!p || p.id !== pid) return { ok: false, error: '还没到你的回合' };
  if (p.live.status !== 'active') return { ok: false, error: '你这一轮已经结束了' };

  if (act.type === 'hit') {
    drawFor(s, p, null);
    if (s.pending) return { ok: true };
    advance(s);
    return { ok: true };
  }

  if (act.type === 'stay') {
    p.live.status = 'stayed';
    log(s, p.name + ' 停手。');
    advance(s);
    return { ok: true };
  }

  return { ok: false, error: '不认识的动作' };
}

function advance(s) {
  if (!nextPlayer(s)) endRound(s);
}

function nameOf(s, pid) {
  const p = s.players.find(x => x.id === pid);
  return p ? p.name : '某人';
}

/* 用于测试与调试：直接结算当前状态 */
function remainingOf(s) {
  const num = {};
  for (let v = 0; v <= 12; v++) num[v] = 0;
  const other = { plus: 0, x2: 0, freeze: 0, flipthree: 0, second: 0 };
  s.deck.forEach(c => {
    if (c.t === 'num') num[c.v]++;
    else other[c.t] = (other[c.t] || 0) + 1;
  });
  return { num, other };
}

function viewFor(s, pid) {
  const me = s.players.find(x => x.id === pid);
  const left = remainingOf(s);
  return {
    kind: 'flip7',
    phase: s.phase,
    winnerId: s.winnerId,
    round: s.round,
    targetScore: s.targetScore,
    turnId: cur(s) ? cur(s).id : null,
    deckCount: s.deck.length,
    remaining: left,
    mine: me ? {
      nums: me.live.nums.slice(),
      mods: me.live.mods,
      mult: me.live.mult,
      second: me.live.second,
      status: me.live.status,
      roundScore: scoreLive(me.live),
      total: me.total
    } : null,
    players: s.players.map(p => ({
      id: p.id, name: p.name, seat: p.seat, isMe: p.id === pid,
      total: p.total,
      nums: p.live.nums.slice(),
      mods: p.live.mods,
      mult: p.live.mult,
      second: p.live.second,
      status: p.live.status,
      roundScore: scoreLive(p.live)
    })),
    pending: s.pending ? {
      type: s.pending.type,
      mine: s.pending.byId === pid,
      name: s.pending.name
    } : null,
    log: s.log.slice(-16),
    notes: (s.private[pid] || []).slice(-3)
  };
}

module.exports = { createState, action, viewFor };
