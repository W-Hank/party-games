/* UNO · 单局引擎
   规则依据：Mattel 说明书（GDJ85 / HWV18）+ UNO Show 'em No Mercy
   牌组：classic 108 / no-mercy 168
   变体：classic（不叠加）、stack（叠加）、seven-zero、force（抽到就出） */

const COLORS = ['r', 'y', 'g', 'b'];
const CNAME = { r: '红', y: '黄', g: '绿', b: '蓝', w: '万能' };

let uid = 0;
function C(color, kind, val) {
  return { id: 'u' + (++uid), color, kind, val: val == null ? null : val };
}

function buildDeck(deckId) {
  const d = [];
  const mercy = deckId === 'no-mercy';

  if (deckId === 'all-wild') {
    /* 全万能牌：112 张，没有颜色也没有数字 */
    for (let i = 0; i < 48; i++) d.push(C('w', 'wild'));
    for (let i = 0; i < 24; i++) d.push(C('w', 'wd4'));
    for (let i = 0; i < 20; i++) d.push(C('w', 'skip'));
    for (let i = 0; i < 20; i++) d.push(C('w', 'rev'));
    return d;
  }
  const numCopies = 2;                  /* 两种牌组：1-9 每色 2 张 */
  const zeroCopies = mercy ? 2 : 1;     /* 无怜悯的 0 也是 2 张 */

  COLORS.forEach(c => {
    for (let i = 0; i < zeroCopies; i++) d.push(C(c, 'num', 0));
    for (let v = 1; v <= 9; v++) for (let i = 0; i < numCopies; i++) d.push(C(c, 'num', v));
    const actN = mercy ? 3 : 2;   /* 无怜悯每色跳过/反转/+2 各 3 张 */
    for (let i = 0; i < actN; i++) d.push(C(c, 'skip'));
    for (let i = 0; i < actN; i++) d.push(C(c, 'rev'));
    for (let i = 0; i < actN; i++) d.push(C(c, 'd2'));
  });

  if (!mercy) {
    for (let i = 0; i < 4; i++) d.push(C('w', 'wild'));
    for (let i = 0; i < 4; i++) d.push(C('w', 'wd4'));
    return d;
  }

  /* 无怜悯：官方 168 张（数字 0-9 每色 2 张 = 80；跳过/反转/+2/弃同色 每色 3 张；带色 +4、跳过所有人 每色 2 张；
     万能反转+4、轮盘 各 8；+6、+10 各 4） */
  COLORS.forEach(c => {
    for (let i = 0; i < 2; i++) d.push(C(c, 'cd4'));
    for (let i = 0; i < 2; i++) d.push(C(c, 'skipall'));
    for (let i = 0; i < 3; i++) d.push(C(c, 'discard'));
  });
  for (let i = 0; i < 8; i++) d.push(C('w', 'wrev'));
  for (let i = 0; i < 8; i++) d.push(C('w', 'roulette'));
  for (let i = 0; i < 4; i++) d.push(C('w', 'd6'));
  for (let i = 0; i < 4; i++) d.push(C('w', 'd10'));
  return d;
}

const DRAIN = { d2: 2, wd4: 4, cd4: 4, wrev: 4, d6: 6, d10: 10 };

function shuffle(a) {
  const x = a.slice();
  for (let i = x.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [x[i], x[j]] = [x[j], x[i]];
  }
  return x;
}

function label(c) {
  switch (c.kind) {
    case 'num': return String(c.val);
    case 'skip': return '跳过';
    case 'rev': return '反转';
    case 'd2': return '+2';
    case 'wild': return '变色';
    case 'wd4': return '+4';
    case 'd6': return '+6';
    case 'd10': return '+10';
    case 'wrev': return '反转+4';
    case 'skipall': return '跳过所有人';
    case 'discard': return '弃同色';
    case 'cd4': return '+4';
    case 'roulette': return '轮盘';
    default: return '?';
  }
}

function log(s, text) {
  s.log.push({ t: Date.now(), text });
  if (s.log.length > 100) s.log.shift();
}

function normalizeRules(opts) {
  const r = (opts && opts.rules) || {};
  const legacy = opts && opts.variantId;
  return {
    stack: r.stack != null ? !!r.stack : legacy === 'stack',
    sevenZero: r.sevenZero != null ? !!r.sevenZero : legacy === 'seven-zero',
    force: r.force != null ? !!r.force : legacy === 'force',
    jumpIn: r.jumpIn != null ? !!r.jumpIn : false
  };
}

function createState(players, opts) {
  opts = opts || {};
  const deckId = ['no-mercy', 'all-wild'].indexOf(opts.deckId) >= 0 ? opts.deckId : 'classic';
  const rules = normalizeRules(opts);

  const s = {
    kind: 'uno',
    deckId, variant: rules.stack ? 'stack' : 'classic', rules,
    players: players.map((p, i) => ({
      id: p.id, name: p.name, seat: i, hand: [], out: false
    })),
    deck: shuffle(buildDeck(deckId)),
    discard: [],
    color: null,
    turn: 0,
    dir: 1,
    pending: null,
    unoCalled: {},
    unoWindow: null,
    phase: 'playing',
    winnerId: null,
    log: [],
    private: {}
  };

  s.players.forEach(p => { for (let i = 0; i < 7; i++) p.hand.push(s.deck.pop()); });

  /* 起手牌不能是 +4 / +6 / +10 / 反转+4，放回牌堆重抽 */
  let top = s.deck.pop();
  let guard = 0;
  while (['wd4', 'd6', 'd10', 'wrev'].indexOf(top.kind) >= 0 && guard++ < 60) {
    s.deck.unshift(top);
    top = s.deck.pop();
  }
  s.discard.push(top);
  s.color = top.color === 'w' ? COLORS[Math.floor(Math.random() * 4)] : top.color;

  const ruleText = [];
  if (rules.stack) ruleText.push('叠加');
  if (rules.sevenZero) ruleText.push('7-0 换牌');
  if (rules.force) ruleText.push('抽到就出');
  if (rules.jumpIn) ruleText.push('抢出相同牌');
  log(s, '开局。牌组 ' + (deckId === 'no-mercy' ? '无怜悯' : deckId === 'all-wild' ? '全万能' : '经典 108 张') +
    '，规则：' + (ruleText.length ? ruleText.join(' + ') : '官方默认') + '。');

  applyStartEffect(s, top);
  return s;
}

function applyStartEffect(s, top) {
  if (top.kind === 'skip') { log(s, '起手是跳过，第一家被跳过。'); advance(s, 1); }
  else if (top.kind === 'rev') { s.dir = -1; log(s, '起手是反转，出牌方向反了。'); }
  else if (top.kind === 'd2') { s.pending = { kind: 'd2', count: 2, by: null }; log(s, '起手是 +2，第一家要先抽 2 张。'); }
}

function cur(s) { return s.players[s.turn]; }
function alive(s) { return s.players.filter(p => !p.out); }

function step(s, n) {
  const total = s.players.length;
  let idx = s.turn;
  let moved = 0;
  let guard = 0;
  while (moved < n && guard++ < total * 4) {
    idx = (idx + s.dir + total) % total;
    if (s.players[idx].out) continue;
    moved++;
  }
  s.turn = idx;
}

function addPending(s, kind, n, by) {
  if (s.pending && s.rules.stack) {
    s.pending.count += n;
    /* 只往上记：被更小的牌接住时，比较基准仍是最大的那张 */
    if ((DRAIN[kind] || 0) >= (DRAIN[s.pending.kind] || 0)) s.pending.kind = kind;
    s.pending.by = by;
  } else {
    s.pending = { kind, count: n, by };
  }
}

function advance(s, extra) {
  const n = (extra == null ? 1 : extra);
  if (alive(s).length <= 1) return finish(s);
  step(s, n);
}

function finish(s) {
  const a = alive(s).sort((x, y) => x.hand.length - y.hand.length);
  s.phase = 'over';
  s.winnerId = a.length ? a[0].id : null;
  if (s.winnerId) log(s, s.players.find(p => p.id === s.winnerId).name + ' 出完了牌，赢下这一局。');
}

function reseed(s) {
  if (s.deck.length) return true;
  if (s.discard.length <= 1) return false;
  const top = s.discard.pop();
  s.deck = shuffle(s.discard);
  s.discard = [top];
  s.shuffles = (s.shuffles || 0) + 1;
  log(s, '牌堆摸完了，把除台面这张以外的弃牌洗回牌堆（第 ' + s.shuffles + ' 次洗牌）。');
  return true;
}

function drawCards(s, p, n, why) {
  let got = 0;
  for (let i = 0; i < n; i++) {
    if (!reseed(s)) break;
    p.hand.push(s.deck.pop());
    got++;
  }
  if (why) log(s, p.name + ' 抽了 ' + got + ' 张（' + why + '）。');
  if (s.deckId === 'no-mercy' && p.hand.length >= 25) {
    p.out = true;
    log(s, p.name + ' 手牌到 25 张，直接被淘汰。');
    if (alive(s).length <= 1) finish(s);
  }
  return got;
}

function top(s) { return s.discard[s.discard.length - 1]; }

function playable(s, p, c) {
  const t = top(s);
  if (s.pending) {
    if (!s.rules.stack) return false;
    /* 按抽牌张数比较：数字大的能压住小的，相同才能互相压 */
    const my = DRAIN[c.kind];
    if (!my) return false;
    return my >= (DRAIN[s.pending.kind] || 99);
  }
  if (c.kind === 'wd4' && !s.rules.stack) {
    const hasColor = p.hand.some(x => x.color === s.color);
    if (hasColor) return false;
  }
  if (c.color === 'w') return true;
  if (c.color === s.color) return true;
  if (t.kind === 'num' && c.kind === 'num' && c.val === t.val) return true;
  if (t.kind !== 'num' && c.kind === t.kind) return true;
  return false;
}

function hasAny(s, p) {
  return p.hand.some(c => playable(s, p, c));
}

function chooseColor(p, act) {
  if (act && COLORS.indexOf(act.choseColor) >= 0) return act.choseColor;
  const counts = { r: 0, y: 0, g: 0, b: 0 };
  p.hand.forEach(c => { if (counts[c.color] != null) counts[c.color]++; });
  let best = 'r';
  Object.keys(counts).forEach(k => { if (counts[k] > counts[best]) best = k; });
  return best;
}

function action(s, pid, act) {
  if (s.phase !== 'playing') return { ok: false, error: '这一局已经结束了' };
  if (!act || !act.type) return { ok: false, error: '不认识的动作' };

  const p = s.players.find(x => x.id === pid);
  if (!p) return { ok: false, error: '你不在这一局里' };
  if (p.out) return { ok: false, error: '你已经被淘汰了' };

  /* 抢出：不需要轮到自己，但必须和台面那张完全一样 */
  if (act.type === 'jump') {
    if (!s.rules.jumpIn) return { ok: false, error: '这局没开抢出' };
    if (cur(s).id === p.id) return { ok: false, error: '已经轮到你，直接出牌' };
    const t = top(s);
    if (!t || t.color === 'w') return { ok: false, error: '万能牌不能抢' };
    const idx0 = Number(act.cardIndex);
    const cc = p.hand[idx0];
    if (!cc) return { ok: false, error: '选一张手里的牌' };
    if (cc.color !== t.color || cc.kind !== t.kind || cc.val !== t.val) {
      return { ok: false, error: '要跟台面那张一模一样' };
    }
    p.hand.splice(idx0, 1);
    s.discard.push(cc);
    s.color = cc.color;
    (s.history = s.history || []).push({ name: p.name, color: cc.color, kind: cc.kind, val: cc.val, label: label(cc), by: p.id });
    if (s.history.length > 8) s.history.shift();
    log(s, p.name + ' 抢出了同样的 ' + label(cc) + '！');
    if (!p.hand.length) { finish(s); return { ok: true }; }

    /* 抢出之后从抢的人往下走 */
    s.turn = p.seat;
    s.dir = s.dir || 1;
    if (cc.kind === 'rev') s.dir *= -1;
    advance(s, cc.kind === 'skip' ? 2 : 1);
    return { ok: true };
  }

  if (act.type === 'callUno') {
    if (p.hand.length > 2) return { ok: false, error: '手牌超过 2 张不用喊' };
    s.unoCalled[p.id] = true;
    if (s.unoWindow && s.unoWindow.playerId === p.id) {
      s.unoWindow = null;
      log(s, p.name + ' 补喊了 UNO。');
    } else {
      log(s, p.name + ' 先喊了 UNO。');
    }
    return { ok: true };
  }

  if (act.type === 'report') {
    if (!s.unoWindow) return { ok: false, error: '现在没人漏喊 UNO' };
    const target = s.players.find(x => x.id === act.targetId);
    if (!target || target.id !== s.unoWindow.playerId) return { ok: false, error: '举报对象不对' };

    if (s.unoCalled[target.id]) {
      s.unoCalled[target.id] = false;
      s.unoWindow = null;
      drawCards(s, p, 1, '错报 UNO');
      log(s, p.name + ' 错报 ' + target.name + '，自己罚抽 1 张。');
      return { ok: true };
    }

    s.unoWindow = null;
    drawCards(s, target, 2, '漏喊 UNO 被举报');
    log(s, p.name + ' 举报 ' + target.name + ' 没喊 UNO，' + target.name + ' 罚抽 2 张。');
    return { ok: true };
  }

  if (s.turn !== p.seat || cur(s).id !== p.id) return { ok: false, error: '还没到你的回合' };

  if (s.pending && s.pending.kind === 'roulette' && act.type === 'rouletteColor') {
    if (s.pending.victimId && s.pending.victimId !== p.id) return { ok: false, error: '轮盘由被点的人选颜色' };
    const col = COLORS.indexOf(act.color) >= 0 ? act.color : null;
    if (!col) return { ok: false, error: '选一个颜色' };

    let drawn = 0;
    s.pending = null;
    for (let i = 0; i < 40; i++) {
      if (!reseed(s)) break;
      const cd = s.deck.pop();
      p.hand.push(cd);
      drawn++;
      if (cd.color === col) break;
    }
    log(s, '轮盘落在' + CNAME[col] + '，' + p.name + ' 一共抽了 ' + drawn + ' 张。');
    if (s.deckId === 'no-mercy' && p.hand.length >= 25) {
      p.out = true;
      log(s, p.name + ' 手牌到 25 张，被淘汰。');
      if (alive(s).length <= 1) { finish(s); return { ok: true }; }
    }
    advance(s);
    return { ok: true };
  }

  if (act.type === 'draw') {
    s.unoWindow = null;
    if (s.pending) {
      const n = s.pending.count;
      s.pending = null;
      drawCards(s, p, n, '被罚');
      if (s.phase === 'over') return { ok: true };
      advance(s);
      return { ok: true };
    }
    if (hasAny(s, p)) {
      /* 还有牌能出，官方允许抽一张（抽完仍可以出），这里按「抽了就过」简化 */
      drawCards(s, p, 1, '主动抽牌');
      advance(s);
      return { ok: true };
    }
    drawCards(s, p, 1, '没有能出的牌');
    advance(s);
    return { ok: true };
  }

  if (act.type !== 'play') return { ok: false, error: '不认识的动作' };

  const idx = Number(act.cardIndex);
  const c = p.hand[idx];
  if (!c) return { ok: false, error: '选一张手里的牌' };
  if (!playable(s, p, c)) return { ok: false, error: '这张牌现在出不了' };

  p.hand.splice(idx, 1);
  s.discard.push(c);
  s.color = c.color === 'w' ? chooseColor(p, act) : c.color;
  (s.history = s.history || []).push({ name: p.name, color: c.color, kind: c.kind, val: c.val, label: label(c), by: p.id });
  if (s.history.length > 8) s.history.shift();

  let extra = 1;

  switch (c.kind) {
    case 'num':
      if (c.val === 7 && (s.rules.sevenZero || s.deckId === 'no-mercy')) {
        const t = s.players.find(x => x.id === act.targetId);
        if (t && t.id !== p.id && !t.out) {
          const tmp = p.hand; p.hand = t.hand; t.hand = tmp;
          log(s, p.name + ' 出 7，和 ' + t.name + ' 换了手牌。');
        } else log(s, p.name + ' 出 7，没换手牌。');
      }
      if (c.val === 0 && (s.rules.sevenZero || s.deckId === 'no-mercy')) {
        const hands = s.players.map(x => x.hand.slice());
        const n = s.players.length;
        for (let i = 0; i < n; i++) {
          const from = (i - s.dir + n) % n;
          if (!s.players[i].out) s.players[i].hand = hands[from];
        }
        log(s, p.name + ' 出 0，所有人按顺序把手牌传了出去。');
      }
      break;

    case 'skip':
      log(s, p.name + ' 出跳过。');
      extra = 2;
      break;

    case 'rev':
      if (s.players.length === 2) { log(s, p.name + ' 出反转（两人局等于跳过）。'); extra = 2; }
      else { s.dir *= -1; log(s, p.name + ' 出反转。'); }
      break;

    case 'd2':
      addPending(s, 'd2', 2, p.id);
      log(s, p.name + ' 出 +2。');
      break;

    case 'wd4':
      addPending(s, 'wd4', 4, p.id);
      log(s, p.name + ' 出 +4，改成 ' + CNAME[s.color] + '。');
      break;

    case 'wild':
      log(s, p.name + ' 出变色，改成 ' + CNAME[s.color] + '。');
      break;

    case 'd6':
      addPending(s, 'd6', 6, p.id);
      log(s, p.name + ' 出 +6，改成 ' + CNAME[s.color] + '。');
      break;

    case 'd10':
      addPending(s, 'd10', 10, p.id);
      log(s, p.name + ' 出 +10，改成 ' + CNAME[s.color] + '。');
      break;

    case 'wrev':
      s.dir *= -1;
      addPending(s, 'wrev', 4, p.id);
      log(s, p.name + ' 出反转+4，方向反了，下家抽 4。');
      break;

    case 'discard': {
      /* 弃掉手里所有同色牌 */
      const same = p.hand.filter(x => x.color === c.color);
      p.hand = p.hand.filter(x => x.color !== c.color);
      same.forEach(x => s.discard.push(x));
      log(s, p.name + ' 打出弃同色，一次扔掉 ' + same.length + ' 张' + CNAME[c.color] + '。');
      if (!p.hand.length) { finish(s); return { ok: true }; }
      break;
    }

    case 'cd4':
      addPending(s, 'cd4', 4, p.id);
      log(s, p.name + ' 打出带色 +4（保持' + CNAME[c.color] + '）。');
      break;

    case 'roulette':
      {
        let nxt = s.turn;
        const total = s.players.length;
        for (let k = 0; k < total; k++) {
          nxt = (nxt + s.dir + total) % total;
          if (!s.players[nxt].out) break;
        }
        s.pending = { kind: 'roulette', count: 0, by: p.id, victimId: s.players[nxt].id };
      }
      log(s, p.name + ' 打出轮盘，由下家自己选颜色。');
      break;

    case 'skipall':
      log(s, p.name + ' 出跳过所有人，其他人全被跳过。');
      extra = 0;
      break;
  }

  if (!p.hand.length) { finish(s); return { ok: true }; }

  /* 只剩一张：喊过就清标记，没喊就开一个举报窗口 */
  s.unoWindow = null;
  if (p.hand.length === 1) {
    if (s.unoCalled[p.id]) {
      s.unoCalled[p.id] = false;
      log(s, p.name + ' 喊了 UNO。');
    } else {
      s.unoWindow = { playerId: p.id, name: p.name, at: Date.now() };
      log(s, p.name + ' 只剩一张牌，没喊 UNO——其他人可以举报。');
    }
  } else if (p.hand.length > 1) {
    s.unoCalled[p.id] = false;
  }

  /* 单张特殊牌打完也要换人 */
  advance(s, extra);
  return { ok: true };
}

function viewFor(s, pid) {
  const me = s.players.find(x => x.id === pid);
  const fmt = c => ({ id: c.id, color: c.color, kind: c.kind, val: c.val, label: label(c) });
  const t = top(s);
  return {
    kind: 'uno',
    phase: s.phase,
    winnerId: s.winnerId,
    deckId: s.deckId,
    variant: s.variant,
    turnId: cur(s) ? cur(s).id : null,
    dir: s.dir,
    color: s.color,
    top: t ? fmt(t) : null,
    deckCount: s.deck.length,
    pending: s.pending ? {
      kind: s.pending.kind, count: s.pending.count,
      victimId: s.pending.victimId || null,
      mine: !!(me && s.pending.victimId === me.id)
    } : null,
    drawCardsLeft: s.pending && s.pending.kind !== 'roulette' ? s.pending.count : 0,
    hand: me ? me.hand.map(fmt) : [],
    canPlay: me ? me.hand.map(c => playable(s, me, c)) : [],
    canJump: me ? me.hand.map(c => {
      const t = top(s);
      return !!(s.rules.jumpIn && t && t.color !== 'w' && cur(s).id !== me.id &&
        c.color === t.color && c.kind === t.kind && c.val === t.val);
    }) : [],
    rules: s.rules,
    canCallUno: !!(me && me.hand.length <= 2 && me.hand.length > 0 && !s.unoCalled[me.id]),
    unoWindow: s.unoWindow ? { playerId: s.unoWindow.playerId, name: s.unoWindow.name } : null,
    canReport: !!(me && s.unoWindow && s.unoWindow.playerId !== me.id),
    history: (s.history || []).slice(-6),
    players: s.players.map(p => ({
      id: p.id, name: p.name, seat: p.seat, out: p.out, isMe: p.id === pid,
      handCount: p.hand.length
    })),
    log: s.log.slice(-18),
    notes: (s.private[pid] || []).slice(-3)
  };
}

module.exports = { createState, action, viewFor };
