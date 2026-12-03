/* 拉密 Rummikub · 单局引擎（简化版）
   106 张：4 色 × 1–13 ×2 套 + 2 张百搭
   顺子（同色连续 ≥3）/ 刻子（同数字不同色 ≥3）
   首出必须 ≥30 分（百搭按它替代的牌算分）
   简化：暂不支持「拆已有牌组重组」，只支持「接牌」与「新开牌组」 */

const COLORS = ['r', 'b', 'y', 'k'];
const CNAME = { r: '红', b: '蓝', y: '黄', k: '黑', joker: '百搭' };

function buildPool() {
  const t = [];
  let id = 0;
  COLORS.forEach(c => {
    for (let copy = 0; copy < 2; copy++) {
      for (let n = 1; n <= 13; n++) t.push({ id: 't' + (++id), color: c, num: n });
    }
  });
  t.push({ id: 't' + (++id), color: 'joker', num: 0 });
  t.push({ id: 't' + (++id), color: 'joker', num: 0 });
  return shuffle(t);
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
function tileById(s, id) {
  for (const p of s.players) {
    const t = p.hand.find(x => x.id === id);
    if (t) return { tile: t, from: p };
  }
  for (const m of s.table) {
    const t = m.tiles.find(x => x.id === id);
    if (t) return { tile: t, from: m };
  }
  return null;
}

/* ---------- 牌组校验 ---------- */
function isRun(tiles) {
  if (tiles.length < 3) return null;
  const real = tiles.filter(t => t.color !== 'joker');
  if (!real.length) return null;
  const color = real[0].color;
  if (real.some(t => t.color !== color)) return null;
  const nums = real.map(t => t.num).sort((a, b) => a - b);
  if (new Set(nums).size !== nums.length) return null;
  const jokers = tiles.length - real.length;
  /* 尝试把百搭塞进空缺 */
  const min = nums[0], max = nums[nums.length - 1];
  const spanNeeded = max - min + 1;
  const holes = spanNeeded - nums.length;
  if (holes > jokers) {
    /* 也可能向前后延伸 */
    const extend = jokers - holes;
    if (extend < 0) return null;
    if (min - extend < 1 || max + holes > 13) {
      if (max + extend > 13 && min - holes < 1) return null;
    }
  }
  return { type: 'run', color, points: tiles.reduce((a, t) => a + (t.color === 'joker' ? 0 : t.num), 0) };
}

function isGroup(tiles) {
  if (tiles.length < 3 || tiles.length > 4) return null;
  const real = tiles.filter(t => t.color !== 'joker');
  if (!real.length) return null;
  const num = real[0].num;
  if (real.some(t => t.num !== num)) return null;
  const colors = real.map(t => t.color);
  if (new Set(colors).size !== colors.length) return null;
  if (real.length + 0 > 4) return null;
  return { type: 'group', num, points: tiles.reduce((a, t) => a + (t.color === 'joker' ? 0 : t.num), 0) };
}

function checkMeld(tiles) {
  const g = isGroup(tiles);
  if (g) return g;
  const r = isRun(tiles);
  if (r) return r;
  return null;
}

function meldPoints(m) {
  return m.tiles.reduce((a, t) => a + (t.color === 'joker' ? 0 : t.num), 0);
}

function createState(players) {
  const s = {
    kind: 'rummikub',
    players: players.map((p, i) => ({ id: p.id, name: p.name, seat: i, hand: [], opened: false })),
    pool: buildPool(),
    table: [],
    turn: 0,
    phase: 'turn',
    hasDrawn: false,
    winnerId: null,
    log: []
  };
  s.players.forEach(p => {
    for (let i = 0; i < 14; i++) p.hand.push(s.pool.pop());
  });
  log(s, '开局，每人 14 张。首出需要 ≥30 分。');
  log(s, '轮到 ' + cur(s).name + '。');
  return s;
}

function finish(s, p) {
  s.phase = 'over';
  s.winnerId = p.id;
  log(s, p.name + ' 出完手牌，赢下这一局。');
}

function endTurn(s) {
  s.hasDrawn = false;
  s.turn = (s.turn + 1) % s.players.length;
  s.phase = 'turn';
  log(s, '轮到 ' + cur(s).name + '。');
}

function action(s, pid, act) {
  if (!s) return { ok: false, error: '这一局起不来' };
  if (s.phase === 'over') return { ok: false, error: '已经结束了' };
  const p = byId(s, pid);
  if (!p) return { ok: false, error: '你不在这一局里' };
  if (cur(s).id !== pid) return { ok: false, error: '还没轮到你' };
  if (!act || !act.type) return { ok: false, error: '不认识的动作' };

  if (act.type === 'draw') {
    if (s.hasDrawn) return { ok: false, error: '这一回合已经摸过了' };
    if (!s.pool.length) {
      log(s, '牌池空了，这一局结束。');
      s.phase = 'over';
      const best = s.players.slice().sort((a, b) => a.hand.length - b.hand.length)[0];
      s.winnerId = best.id;
      return { ok: true };
    }
    p.hand.push(s.pool.pop());
    s.hasDrawn = true;
    log(s, p.name + ' 摸了一张。');
    endTurn(s);
    return { ok: true };
  }

  if (act.type === 'play') {
    const ids = (act.tileIds || []).map(String);
    if (!ids.length) return { ok: false, error: '选牌' };
    const tiles = ids.map(id => p.hand.find(t => t.id === id));
    if (tiles.some(t => !t)) return { ok: false, error: '有牌不在你手里' };
    const m = checkMeld(tiles);
    if (!m) return { ok: false, error: '这组不成牌：要同色连号（≥3）或同数字不同色（3–4 张）' };

    if (!p.opened) {
      if (m.points < 30) return { ok: false, error: '首出要 ≥30 分，这组只有 ' + m.points + ' 分' };
      p.opened = true;
      log(s, p.name + ' 首次出牌 ' + m.points + ' 分，正式开牌。');
    }

    ids.forEach(id => {
      const i = p.hand.findIndex(t => t.id === id);
      if (i >= 0) p.hand.splice(i, 1);
    });
    s.table.push({ id: 'm' + Date.now() + Math.floor(Math.random() * 999), tiles });
    log(s, p.name + ' 出了 ' + tiles.length + ' 张（' + (m.type === 'run' ? '顺子' : '刻子') + '）。');
    if (!p.hand.length) { finish(s, p); return { ok: true }; }
    return { ok: true };
  }

  if (act.type === 'addToMeld') {
    const meld = s.table.find(m => m.id === act.meldId);
    if (!meld) return { ok: false, error: '没找到那组牌' };
    const tile = p.hand.find(t => t.id === String(act.tileId));
    if (!tile) return { ok: false, error: '这张牌不在你手里' };
    if (!p.opened) return { ok: false, error: '还没开牌，不能接别人的牌组' };

    const next = meld.tiles.concat([tile]);
    if (!checkMeld(next)) return { ok: false, error: '接上去就不是合法牌组了' };
    meld.tiles = next;
    p.hand = p.hand.filter(t => t.id !== tile.id);
    log(s, p.name + ' 往一组牌上接了一张。');
    if (!p.hand.length) { finish(s, p); return { ok: true }; }
    return { ok: true };
  }

  if (act.type === 'endTurn') {
    endTurn(s);
    return { ok: true };
  }

  return { ok: false, error: '不认识的动作' };
}

function viewFor(s, pid) {
  if (!s) return null;
  const me = byId(s, pid);
  const fmt = t => ({ id: t.id, color: t.color, num: t.num, name: t.color === 'joker' ? '百搭' : (CNAME[t.color] + t.num) });
  return {
    kind: 'rummikub',
    phase: s.phase,
    turnId: cur(s) ? cur(s).id : null,
    isMyTurn: !!(cur(s) && cur(s).id === pid),
    poolCount: s.pool.length,
    myHand: me ? me.hand.map(fmt) : [],
    myOpened: me ? me.opened : false,
    hasDrawn: s.hasDrawn,
    table: s.table.map(m => ({ id: m.id, points: meldPoints(m), tiles: m.tiles.map(fmt) })),
    players: s.players.map(p => ({
      id: p.id, name: p.name, isMe: p.id === pid,
      count: p.hand.length, opened: p.opened
    })),
    winnerId: s.winnerId,
    log: s.log.slice(-14)
  };
}

module.exports = { createState, action, viewFor, checkMeld };
