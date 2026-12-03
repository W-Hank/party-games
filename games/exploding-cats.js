/* 爆炸猫 Exploding Kittens · 单局引擎
   规则依据：Exploding Kittens 官方说明书（2015）
   Nope：出牌后 8 秒抢答窗口，牌堆里放 5 张，可互相 Nope */

const NAME = {
  kitten: '爆炸猫', defuse: '拆解', nope: 'Nope', attack: '攻击', skip: '跳过',
  favor: '帮助', shuffle: '洗牌', future: '先知', bottom: '摸底',
  c1: '玉米饼猫', c2: '彩虹呕吐猫', c3: '西瓜猫', c4: '胡子猫', c5: '土豆猫'
};

const DESC = {
  kitten: '抽到它而没有拆解就出局',
  nope: '取消刚才那张牌的效果（可以 Nope 别人的 Nope）',
  defuse: '抽到爆炸猫时打出，把猫放回牌堆',
  attack: '不抽牌结束回合，下家连走两回合',
  skip: '不抽牌直接结束这一回合',
  favor: '指定一人，他给你一张牌（他选）',
  shuffle: '把牌堆洗乱',
  future: '偷看牌堆顶三张',
  bottom: '从牌堆底部抽一张，然后结束回合',
  c1: '猫牌，同类两张随机拿对手一张；同类三张要点名',
  c2: '猫牌，同类两张随机拿对手一张；同类三张要点名',
  c3: '猫牌，同类两张随机拿对手一张；同类三张要点名',
  c4: '猫牌，同类两张随机拿对手一张；同类三张要点名',
  c5: '猫牌，同类两张随机拿对手一张；同类三张要点名'
};

const BASIC = { attack: 4, skip: 4, favor: 4, shuffle: 4, future: 5, bottom: 4 };
const CATS = ['c1', 'c2', 'c3', 'c4', 'c5'];

function shuffle(a) {
  const x = a.slice();
  for (let i = x.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [x[i], x[j]] = [x[j], x[i]];
  }
  return x;
}

let seq = 0;
function card(t) { return { id: 'c' + (++seq), t, name: NAME[t] }; }

function log(s, text) {
  s.log.push({ t: Date.now(), text });
  if (s.log.length > 80) s.log.shift();
}
function priv(s, pid, text) {
  (s.private[pid] = s.private[pid] || []).push(text);
  if (s.private[pid].length > 12) s.private[pid].shift();
}

function createState(players, opts) {
  const n = players.length;
  const party = !!(opts && opts.variantId === 'party');

  /* 每人 1 张拆解 + 6 张随机；剩下的拆解回牌堆 */
  const pool = [];
  Object.keys(BASIC).forEach(t => { for (let i = 0; i < BASIC[t]; i++) pool.push(card(t)); });
  for (let i = 0; i < 5; i++) pool.push(card('nope'));
  CATS.forEach(t => { for (let i = 0; i < 4; i++) pool.push(card(t)); });

  let deck = shuffle(pool);
  const seats = players.map((p, i) => {
    const hand = party ? [] : [card('defuse')];
    while (hand.length < 7) hand.push(deck.pop());
    return { id: p.id, name: p.name, seat: i, hand, out: false };
  });

  const defuses = party ? 0 : (6 - n);
  for (let i = 0; i < defuses; i++) deck.push(card('defuse'));
  deck = shuffle(deck);

  /* 爆炸猫：人数减一，随机塞进牌堆 */
  for (let i = 0; i < n - 1; i++) {
    const at = Math.floor(Math.random() * (deck.length + 1));
    deck.splice(at, 0, card('kitten'));
  }

  const s = {
    kind: 'exploding',
    players: seats,
    deck,
    discard: [],
    turn: 0,
    queue: 1,          /* 当前玩家还要走几个回合（攻击叠加） */
    phase: 'playing',
    winnerId: null,
    pending: null,     /* {type:'favor'|'defuse', ...} */
    log: [],
    private: {}
  };

  log(s, party ? '派对版：全场没有拆解，抽到爆炸猫就出局。' : '牌局开始。每人 1 张拆解 + 6 张手牌，牌堆里藏了 ' + (n - 1) + ' 张爆炸猫。');
  return s;
}

function alive(s) { return s.players.filter(p => !p.out); }
function cur(s) { return s.players[s.turn]; }
function handOf(s, pid) { const p = s.players.find(x => x.id === pid); return p ? p.hand : null; }

function toNext(s, skipCount) {
  const n = s.players.length;
  let idx = s.turn;
  for (let i = 0; i < n; i++) {
    idx = (idx + 1) % n;
    if (!s.players[idx].out) break;
  }
  s.turn = idx;
  s.queue = skipCount || 1;
}

function deathEndTurn(s) {
  if (cur(s) && cur(s).out) { s.queue = 1; toNext(s, 1); return; }
  endTurn(s);
}

function endTurn(s, extraTurns) {
  s.queue -= 1;
  if (s.queue > 0) return;              /* 攻击堆叠，同一个玩家继续走 */
  toNext(s, extraTurns || 1);
}

function checkOver(s) {
  const a = alive(s);
  if (a.length <= 1) {
    s.phase = 'over';
    s.winnerId = a.length ? a[0].id : null;
    if (a.length) log(s, a[0].name + ' 是唯一没被炸掉的人，赢下这一局。');
    return true;
  }
  return false;
}

function drawCard(s, p, fromBottom) {
  if (!s.deck.length) {
    log(s, '牌堆空了，这一局按存活结算。');
    checkOver(s);
    return null;
  }
  const c = fromBottom ? s.deck.shift() : s.deck.pop();
  if (c.t === 'kitten') {
    s.drawnKitten = c;
    return c;
  }
  p.hand.push(c);
  return c;
}

/* ---------- 动作 ---------- */
function action(s, pid, act) {
  if (s.phase !== 'playing') return { ok: false, error: '这一局已经结束了' };
  if (!act || !act.type) return { ok: false, error: '不认识的动作' };

  /* Nope：可以在任何时候打断，只要窗口开着 */
  if (act.type === 'nope') {
    if (!s.nope) return { ok: false, error: '现在没有可以 Nope 的牌' };
    const me0 = s.players.find(x => x.id === pid);
    if (!me0) return { ok: false, error: '你不在这一局里' };
    const ni = me0.hand.findIndex(c => c.t === 'nope');
    if (ni < 0) return { ok: false, error: '你手里没有 Nope' };
    me0.hand.splice(ni, 1);
    s.discard.push({ id: 'nope' + Date.now(), t: 'nope', name: 'Nope' });
    s.nope.level++;
    s.nope.deadline = Date.now() + 6000;
    log(s, me0.name + ' 打出 Nope（第 ' + s.nope.level + ' 层）。');
    return { ok: true };
  }

  if (s.nope) return { ok: false, error: '等这张牌结算，别人可能 Nope' };

  /* 待处理：被帮助 / 拆解放回 */
  if (s.pending) {
    if (s.pending.type === 'favor') {
      if (pid !== s.pending.targetId) return { ok: false, error: '等 ' + nameOf(s, s.pending.targetId) + ' 选一张牌给你' };
      if (act.type !== 'give') return { ok: false, error: '现在要选一张牌交出去' };
      return resolveGive(s, pid, Number(act.cardIndex), act.guessType || null);
    }
    if (s.pending.type === 'defuse') {
      if (pid !== s.pending.playerId) return { ok: false, error: '等抽到猫的人处理' };
      if (act.type !== 'defuse') return { ok: false, error: '先决定爆炸猫放哪' };
      return resolveDefuse(s, pid, act.where);
    }
  }

  const p = cur(s);
  if (p.id !== pid) return { ok: false, error: '还没到你的回合' };
  if (p.out) return { ok: false, error: '你已经出局了' };

  if (act.type === 'draw') return doDraw(s, p);
  if (act.type === 'play') return doPlay(s, p, act);

  return { ok: false, error: '不认识的动作' };
}

function nameOf(s, pid) {
  const p = s.players.find(x => x.id === pid);
  return p ? p.name : '某人';
}

function doDraw(s, p) {
  const c = drawCard(s, p, false);
  if (!c) return { ok: false, error: '牌堆空了' };

  if (c.t === 'kitten') {
    log(s, p.name + ' 抽到了爆炸猫。');
    const hasDefuse = p.hand.some(x => x.t === 'defuse');
    if (!hasDefuse) {
      p.out = true;
      s.discard.push(c);
      s.drawnKitten = null;
      log(s, p.name + ' 手里没有拆解，出局。');
      if (!checkOver(s)) deathEndTurn(s);
      return { ok: true };
    }
    s.pending = { type: 'defuse', playerId: p.id };
    return { ok: true };
  }

  log(s, p.name + ' 抽了一张牌' + (c.t === 'kitten' ? '' : '。'));
  endTurn(s);
  return { ok: true };
}

function resolveDefuse(s, pid, where) {
  const p = s.players.find(x => x.id === pid);
  const di = p.hand.findIndex(c => c.t === 'defuse');
  if (di < 0) { s.pending = null; return { ok: false, error: '你手里没有拆解' }; }

  const taken = p.hand.splice(di, 1)[0];
  s.discard.push(taken);
  const kitten = s.drawnKitten || card('kitten');
  s.drawnKitten = null;

  if (where === 'top') s.deck.push(kitten);
  else if (where === 'bottom') s.deck.unshift(kitten);
  else {
    const at = Math.floor(Math.random() * (s.deck.length + 1));
    s.deck.splice(at, 0, kitten);
  }

  log(s, p.name + ' 用拆解活了下来，爆炸猫放回了牌堆' +
    (where === 'top' ? '顶部' : where === 'bottom' ? '底部' : '里'));

  s.pending = null;
  if (!checkOver(s)) endTurn(s);
  return { ok: true };
}

function doPlay(s, p, act) {
  const idxs = Array.isArray(act.cards) ? act.cards.map(Number) : [Number(act.cardIndex)];
  if (!idxs.length || idxs.some(i => !p.hand[i])) return { ok: false, error: '选的牌不在手里' };
  if (new Set(idxs).size !== idxs.length) return { ok: false, error: '同一张牌选了两次' };

  const cards = idxs.map(i => p.hand[i]);
  const t0 = cards[0].t;
  const same = cards.every(c => c.t === t0);
  const isCat = CATS.includes(t0);

  if (isCat && cards.length === 1) return { ok: false, error: '猫牌要凑齐同款 2 张或 3 张才能出' };
  if (cards.length > 1 && (!isCat || !same)) return { ok: false, error: '只有同类猫牌可以一起出' };
  if (cards.length === 5) return { ok: false, error: '五张不同猫换弃牌堆这张先没做' };

  let target = null;
  if (['favor'].includes(t0) || (isCat && cards.length >= 2)) {
    target = s.players.find(x => x.id === act.targetId);
    if (!target) return { ok: false, error: '要指定一个人' };
    if (target.out) return { ok: false, error: '这个人已经出局了' };
    if (target.id === p.id) return { ok: false, error: '不能指向自己' };
  }

  /* 校验通过后才移除并进弃牌堆 */
  idxs.sort((a, b) => b - a).forEach(i => { s.discard.push(p.hand.splice(i, 1)[0]); });
  const label = cards.length > 1 ? cards.length + ' 张' + NAME[t0] : NAME[t0];

  /* 猫牌对子/三张也要过 Nope */
  if (isCat && cards.length >= 2 && s.players.some(x => x.hand.some(c => c.t === 'nope'))) {
    s.nope = {
      t0: cards.length === 2 ? 'cat2' : 'cat3',
      byId: p.id,
      byName: p.name,
      targetId: target ? target.id : null,
      guessType: act.guessType || null,
      level: 0,
      deadline: Date.now() + 8000
    };
    log(s, p.name + ' 出' + cards.length + '张' + NAME[t0] + '，8 秒内有人可以 Nope。');
    return { ok: true };
  }

  /* 可被 Nope 的牌：先挂起 8 秒，等别人反应 */
  const NOPABLE = ['attack', 'skip', 'favor', 'shuffle', 'future', 'bottom'];
  if (NOPABLE.indexOf(t0) >= 0 && s.players.some(x => x.hand.some(c => c.t === 'nope'))) {
    s.nope = {
      t0: t0,
      byId: p.id,
      byName: p.name,
      targetId: target ? target.id : null,
      level: 0,
      deadline: Date.now() + 8000
    };
    log(s, p.name + ' 打出' + NAME[t0] + '，8 秒内有人可以 Nope。');
    return { ok: true };
  }

  switch (t0) {
    case 'attack':
      log(s, p.name + ' 打出攻击，下家要连走两回合。');
      endTurn(s, 2);
      return { ok: true };

    case 'skip':
      log(s, p.name + ' 打出跳过，不抽牌。');
      endTurn(s);
      return { ok: true };

    case 'shuffle':
      s.deck = shuffle(s.deck);
      log(s, p.name + ' 把牌堆洗了。');
      return { ok: true };

    case 'future': {
      const top = s.deck.slice(-3).reverse();
      priv(s, p.id, '牌堆顶往下：' + top.map(c => NAME[c.t]).join(' / ') + (s.deck.length > 3 ? ' …' : ''));
      log(s, p.name + ' 看了牌堆顶三张。');
      return { ok: true };
    }

    case 'bottom': {
      const c = drawCard(s, p, true);
      if (c && c.t === 'kitten') {
        const hasDefuse = p.hand.some(x => x.t === 'defuse');
        if (!hasDefuse) {
          p.out = true;
          s.discard.push(c);
          s.drawnKitten = null;
          log(s, p.name + ' 从底部摸到爆炸猫，没有拆解，出局。');
          if (!checkOver(s)) deathEndTurn(s);
          return { ok: true };
        }
        s.pending = { type: 'defuse', playerId: p.id };
        return { ok: true };
      }
      log(s, p.name + ' 从牌堆底部摸了一张。');
      endTurn(s);
      return { ok: true };
    }

    case 'favor': {
      log(s, p.name + ' 向 ' + target.name + ' 帮助一张牌。');
      s.pending = { type: 'favor', fromId: p.id, targetId: target.id, mode: 'choose' };
      return { ok: true };
    }

    case 'defuse':
      log(s, p.name + ' 白白打出了一张拆解。');
      return { ok: true };

    case 'kitten':
      return { ok: false, error: '爆炸猫抽到就炸，不能主动打出' };

    default: {
      if (!isCat) return { ok: false, error: '这张牌不能这么出' };
      if (cards.length === 2) {
        s.pending = { type: 'favor', fromId: p.id, targetId: target.id, mode: 'random' };
        log(s, p.name + ' 出对子 ' + NAME[t0] + '，从 ' + target.name + ' 手里随机拿一张。');
        return { ok: true };
      }
      if (cards.length === 3) {
        s.pending = { type: 'favor', fromId: p.id, targetId: target.id, mode: 'name' };
        log(s, p.name + ' 出三张 ' + NAME[t0] + '，指定 ' + target.name + ' 交出一张牌。');
        return { ok: true };
      }
      return { ok: false, error: '猫牌要 2 张或 3 张一起出' };
    }
  }
}

function resolveGive(s, pid, cardIndex, guessType) {
  const pend = s.pending;
  const from = s.players.find(x => x.id === pend.fromId);
  const target = s.players.find(x => x.id === pend.targetId);
  if (!from || !target) { s.pending = null; return { ok: false, error: '状态异常' }; }

  if (pend.mode === 'random') {
    if (!target.hand.length) {
      log(s, target.name + ' 手里没牌，什么也没拿到。');
      s.pending = null;
      return { ok: true };
    }
    const i = Math.floor(Math.random() * target.hand.length);
    const c = target.hand.splice(i, 1)[0];
    from.hand.push(c);
    priv(s, from.id, '你拿到 ' + target.name + ' 的「' + NAME[c.t] + '」。');
    priv(s, target.id, '「' + NAME[c.t] + '」被 ' + from.name + ' 拿走了。');
    log(s, from.name + ' 从 ' + target.name + ' 手里拿到一张牌。');
    s.pending = null;
    return { ok: true };
  }

  if (pend.mode === 'name') {
    const want = guessType;
    const i = target.hand.findIndex(c => c.t === want);
    if (i < 0) {
      log(s, target.name + ' 手里没有这张，什么也没给。');
      s.pending = null;
      return { ok: true };
    }
    const c = target.hand.splice(i, 1)[0];
    from.hand.push(c);
    log(s, from.name + ' 赌中了，从 ' + target.name + ' 手里拿走一张。');
    s.pending = null;
    return { ok: true };
  }

  /* 普通帮助：目标自己选一张 */
  if (!target.hand[cardIndex]) return { ok: false, error: '选一张手里的牌' };
  const c = target.hand.splice(cardIndex, 1)[0];
  from.hand.push(c);
  log(s, target.name + ' 交给了 ' + from.name + ' 一张牌。');
  s.pending = null;
  return { ok: true };
}

/* ---------- 视图 ---------- */
function applyNopeEffect(s, rec) {
  if (!rec) return;
  const actor = s.players.find(p => p.id === rec.byId);
  const target = rec.targetId ? s.players.find(p => p.id === rec.targetId) : null;
  if (!actor) return;

  switch (rec.t0) {
    case 'cat2':
    case 'cat3': {
      if (!target) { log(s, '没有目标，猫牌作废。'); return; }
      s.pending = {
        type: 'favor',
        fromId: actor.id,
        targetId: target.id,
        mode: rec.t0 === 'cat2' ? 'random' : 'name'
      };
      log(s, actor.name + ' 的猫牌生效，向 ' + target.name + (rec.t0 === 'cat2' ? ' 随机拿一张。' : ' 指定要一张。'));
      return;
    }
    case 'attack':
      log(s, actor.name + ' 的攻击生效，下家要连走两回合。');
      endTurn(s, 2);
      break;
    case 'skip':
      log(s, actor.name + ' 的跳过生效。');
      endTurn(s);
      break;
    case 'favor':
      if (target) {
        s.pending = { type: 'favor', fromId: actor.id, targetId: target.id, mode: 'choose' };
        log(s, actor.name + ' 向 ' + target.name + ' 帮助一张牌。');
      } else endTurn(s);
      break;
    case 'shuffle':
      s.deck = shuffle(s.deck);
      log(s, actor.name + ' 把牌堆洗了。');
      break;
    case 'future': {
      const tp = s.deck.slice(-3).reverse();
      priv(s, actor.id, '牌堆顶往下：' + tp.map(c => NAME[c.t]).join(' / ') + (s.deck.length > 3 ? ' …' : ''));
      log(s, actor.name + ' 看了牌堆顶三张。');
      break;
    }
    case 'bottom': {
      const c = drawCard(s, actor, true);
      if (c && c.t === 'kitten') {
        const hasDefuse = actor.hand.some(x => x.t === 'defuse');
        if (!hasDefuse) {
          actor.out = true;
          s.discard.push(c);
          s.drawnKitten = null;
          log(s, actor.name + ' 从底部摸到爆炸猫，没有拆解，出局。');
          if (!checkOver(s)) deathEndTurn(s);
          break;
        }
        s.pending = { type: 'defuse', playerId: actor.id };
        break;
      }
      log(s, actor.name + ' 从牌堆底部摸了一张。');
      endTurn(s);
      break;
    }
  }
}

function resolveNope(s) {
  const rec = s.nope;
  if (!rec) return false;
  s.nope = null;
  if (rec.level % 2 === 0) {
    applyNopeEffect(s, rec);
  } else {
    log(s, '效果的 Nope 生效，这张牌被取消。');
    endTurn(s);
  }
  return true;
}

function tick(s, now) {
  if (!s.nope) return false;
  if (now < s.nope.deadline) return false;
  return resolveNope(s);
}

function viewFor(s, pid) {
  const me = s.players.find(p => p.id === pid);
  const pend = s.pending;
  return {
    kind: 'exploding',
    phase: s.phase,
    winnerId: s.winnerId,
    turnId: cur(s) ? cur(s).id : null,
    queue: s.queue,
    deckCount: s.deck.length,
    hand: me ? me.hand.map(c => ({ id: c.id, t: c.t, name: NAME[c.t], desc: DESC[c.t] })) : [],
    players: s.players.map(p => ({
      id: p.id, name: p.name, seat: p.seat, out: p.out,
      handCount: p.hand.length, isMe: p.id === pid
    })),
    pending: pend ? {
      type: pend.type,
      mine: pend.type === 'defuse' ? pend.playerId === pid : pend.targetId === pid,
      actorName: pend.type === 'defuse' ? nameOf(s, pend.playerId) : nameOf(s, pend.targetId),
      mode: pend.mode || null
    } : null,
    nope: s.nope ? {
      byName: s.nope.byName,
      level: s.nope.level,
      deadline: s.nope.deadline,
      canNope: !!(me && me.hand.some(c => c.t === 'nope'))
    } : null,
    log: s.log.slice(-16),
    notes: (s.private[pid] || []).slice(-3)
  };
}

module.exports = { createState, action, viewFor, tick, resolveNope };
