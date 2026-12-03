/* 情书（Love Letter）· 单局引擎
   规则依据 AEG 官方规则（16 张牌 / 2 人扣 3 张、3 人扣 1 张、4 人全用） */

const CARDS = [
  { v: 1, name: '卫兵', n: 5, text: '猜某人的手牌，猜中他出局；不能猜卫兵' },
  { v: 2, name: '神父', n: 2, text: '私下看一个人的手牌' },
  { v: 3, name: '男爵', n: 2, text: '和一个人比点数，小的出局' },
  { v: 4, name: '侍女', n: 2, text: '直到你下回合前，别人不能指向你' },
  { v: 5, name: '王子', n: 2, text: '指定一人弃手牌重抽（可自己）' },
  { v: 6, name: '国王', n: 1, text: '和一个人交换手牌' },
  { v: 7, name: '伯爵夫人', n: 1, text: '手里有她时必须打出' },
  { v: 8, name: '公主', n: 1, text: '弃掉她即出局' }
];

const V2N = {};
CARDS.forEach(c => { V2N[c.v] = c.name; });

function buildDeck() {
  const deck = [];
  CARDS.forEach(c => { for (let i = 0; i < c.n; i++) deck.push({ v: c.v, name: c.name }); });
  return deck;
}

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function dealRound(s) {
  const n = s.players.length;
  const removeCount = n === 2 ? 3 : (n === 3 ? 1 : 0);
  const deck = shuffle(buildDeck());
  s.removed = deck.splice(0, removeCount);
  s.players.forEach(p => {
    p.hand = [deck.pop()];
    p.discard = [];
    p.out = false;
    p.protected = false;
  });
  s.deck = deck;
  s.phase = 'playing';
  s.winnerId = null;
  s.drawn = false;
  s.roundNo++;
  s.turn = (s.roundNo - 1) % s.players.length;
  log(s, '第 ' + s.roundNo + ' 局开始，' + s.players[s.turn].name + ' 先手。');
  drawForCurrent(s);
}

function createState(players, opts) {
  opts = opts || {};
  const tokensMode = opts.variantId === 'tokens';
  const target = players.length === 2 ? 7 : players.length === 3 ? 5 : 4;

  const state = {
    players: players.map((p, i) => ({
      id: p.id,
      name: p.name,
      hand: [],
      discard: [],
      out: false,
      protected: false,
      seat: i,
      tokens: 0
    })),
    deck: [],
    removed: [],
    turn: 0,
    phase: 'playing',
    winnerId: null,
    roundNo: 0,
    tokensMode,
    tokenTarget: target,
    matchWinner: null,
    log: [],
    private: {},
    drawn: false
  };

  log(state, tokensMode
    ? '多局制：先拿到 ' + target + ' 个好感标记的人赢。'
    : '牌局开始。2 人扣 3 张，3 人扣 1 张，4 人全用。');

  state.roundNo = 0;
  dealRound(state);
  return state;
}

function log(state, text) {
  state.log.push({ t: Date.now(), text });
  if (state.log.length > 60) state.log.shift();
}

function priv(state, playerId, text) {
  (state.private[playerId] = state.private[playerId] || []).push(text);
  if (state.private[playerId].length > 20) state.private[playerId].shift();
}

function alive(state) {
  return state.players.filter(p => !p.out);
}

function current(state) {
  return state.players[state.turn];
}

function drawForCurrent(state) {
  const p = current(state);
  if (!p || p.out) return;
  if (!state.deck.length) { endByCompare(state); return; }
  p.hand.push(state.deck.pop());
  state.drawn = true;
}

function nextTurn(state) {
  if (state.phase === 'over') return;
  const n = state.players.length;
  let idx = state.turn;
  for (let i = 0; i < n; i++) {
    idx = (idx + 1) % n;
    const p = state.players[idx];
    if (p.out) continue;
    state.turn = idx;
    p.protected = false;        // 自己的新回合，保护解除
    drawForCurrent(state);
    return;
  }
  endByCompare(state);
}

function endByCompare(state) {
  const aliveOnes = alive(state);
  if (!aliveOnes.length) { state.phase = 'over'; return; }
  let best = null;
  aliveOnes.forEach(p => {
    const top = p.hand.reduce((m, c) => Math.max(m, c.v), 0);
    if (!best || top > best.top) best = { p, top };
  });
  state.phase = 'over';
  state.winnerId = best.p.id;
  log(state, '牌堆抽空，比手牌点数：' + best.p.name + ' 以 ' + best.top + ' 点（' + V2N[best.top] + '）获胜。');
}

function eliminate(state, p, reason) {
  if (p.out) return;
  p.out = true;
  p.discard = p.discard.concat(p.hand);
  p.hand = [];
  log(state, p.name + ' 出局：' + reason);
}

function checkWinner(state) {
  const aliveOnes = alive(state);
  if (aliveOnes.length <= 1) {
    state.phase = 'over';
    state.winnerId = aliveOnes.length ? aliveOnes[0].id : null;
    if (aliveOnes.length) log(state, aliveOnes[0].name + ' 是最后留下的人，赢下这一局。');
    return true;
  }
  return false;
}

/* ---------- 动作 ---------- */
function action(state, playerId, act) {
  if (state.phase !== 'playing') return { ok: false, error: '这一局已经结束了' };
  const p = current(state);
  if (!p || p.id !== playerId) return { ok: false, error: '还没到你的回合' };
  if (!act || act.type !== 'play') return { ok: false, error: '不认识的动作' };

  const idx = Number(act.cardIndex);
  if (!(idx === 0 || idx === 1) || !p.hand[idx]) return { ok: false, error: '选一张手里的牌' };

  const card = p.hand[idx];
  const other = p.hand[1 - idx];

  /* 伯爵夫人硬规则：同时持有国王或王子，必须打伯爵夫人 */
  if (p.hand.some(c => c.v === 7) && p.hand.some(c => c.v === 6 || c.v === 5) && card.v !== 7) {
    return { ok: false, error: '手里有国王/王子和伯爵夫人时，必须先打伯爵夫人' };
  }

  /* 目标与猜测校验 */
  const targetId = act.targetId || null;
  const needTarget = [1, 2, 3, 5, 6].includes(card.v);
  let target = null;

  if (needTarget) {
    if (!targetId) return { ok: false, error: '这张牌要指定一个人' };
    target = state.players.find(x => x.id === targetId);
    if (!target) return { ok: false, error: '找不到这个玩家' };
    if (target.out) return { ok: false, error: '这个人已经出局了' };
    if (card.v !== 5 && target.id === p.id) return { ok: false, error: '这张牌不能指向自己' };
  }

  /* 侍女：官方原文是「忽略其他玩家牌的效果」，不是不能指向 */
  const blocked = !!(target && target.protected && target.id !== p.id);
  if (blocked) log(state, target.name + ' 有侍女挡着，这张牌对他不起作用。');

  if (card.v === 1) {
    const guess = Number(act.guess);
    if (!(guess >= 2 && guess <= 8)) return { ok: false, error: '卫兵只能猜 2 到 8' };
    if (!blocked) {
      const targetCard = target.hand[0];
      if (targetCard && targetCard.v === guess) {
        eliminate(state, target, '被卫兵猜中是' + V2N[guess]);
      } else {
        log(state, p.name + ' 的卫兵猜错了（猜 ' + V2N[guess] + '）。');
      }
    }
  }

  /* 从手里移除并进弃牌堆 */
  p.hand.splice(idx, 1);
  p.discard.push(card);
  state.drawn = false;

  switch (card.v) {
    case 2: {
      if (!blocked) {
        const c = target.hand[0];
        if (c) priv(state, p.id, '你看到 ' + target.name + ' 的手牌是「' + c.name + '」。');
        log(state, p.name + ' 用神父看了 ' + target.name + ' 的牌。');
      }
      break;
    }
    case 3: {
      if (!blocked) {
        const a = p.hand[0] ? p.hand[0].v : 0;
        const b = target.hand[0] ? target.hand[0].v : 0;
        log(state, p.name + ' 用男爵和 ' + target.name + ' 比牌：' + a + ' 对 ' + b + '。');
        if (a && b) {
          if (a > b) eliminate(state, target, '男爵比牌输了');
          else if (b > a) eliminate(state, p, '男爵比牌输了');
          else log(state, '平手，什么也没发生。');
        }
      }
      break;
    }
    case 4: {
      p.protected = true;
      log(state, p.name + ' 打出侍女，到下回合前不会被指向。');
      break;
    }
    case 5: {
      if (blocked) break;
      const dropped = target.hand[0];
      if (dropped) {
        target.discard.push(dropped);
        target.hand = [];
        if (dropped.v === 8) {
          log(state, p.name + ' 用王子让 ' + target.name + ' 弃掉了公主。');
          eliminate(state, target, '被王子逼弃公主');
        } else {
          log(state, p.name + ' 用王子让 ' + target.name + ' 弃牌重抽。');
          if (state.deck.length) target.hand.push(state.deck.pop());
          else log(state, '牌堆空了，' + target.name + ' 抽不到新牌。');
        }
      }
      break;
    }
    case 6: {
      if (!blocked) {
        const tmp = p.hand;
        p.hand = target.hand;
        target.hand = tmp;
        log(state, p.name + ' 用国王和 ' + target.name + ' 换了手牌。');
      }
      break;
    }
    case 7:
      log(state, p.name + ' 打出伯爵夫人。');
      break;
    case 8:
      eliminate(state, p, '自己打出了公主');
      break;
    default:
      break;
  }

  if (!checkWinner(state)) {
    /* 若牌堆空且手牌也不足以继续，交给 nextTurn 判定 */
    nextTurn(state);
    checkWinner(state);
  }
  awardRound(state);
  return { ok: true };
}

/* ---------- 视图 ---------- */
function viewFor(state, playerId) {
  const me = state.players.find(p => p.id === playerId);
  return {
    phase: state.phase,
    winnerId: state.winnerId,
    turnId: current(state) ? current(state).id : null,
    deckCount: state.deck.length,
    removedCount: state.removed.length,
    hand: me ? me.hand : [],
    players: state.players.map(p => ({
      id: p.id,
      name: p.name,
      seat: p.seat,
      out: p.out,
      protected: p.protected,
      handCount: p.hand.length,
      tokens: p.tokens || 0,
      discard: p.discard,
      isMe: p.id === playerId
    })),
    tokensMode: !!state.tokensMode,
    tokenTarget: state.tokenTarget || 0,
    matchWinner: state.matchWinner || null,
    roundNo: state.roundNo || 1,
    log: state.log.slice(-14),
    notes: (state.private[playerId] || []).slice(-4)
  };
}

function awardRound(s) {
  if (!s.tokensMode || s.phase !== 'over' || !s.winnerId) return false;
  const w = s.players.find(p => p.id === s.winnerId);
  if (!w) return false;
  w.tokens++;
  log(s, w.name + ' 拿到一个好感标记（' + w.tokens + ' / ' + s.tokenTarget + '）。');

  if (w.tokens >= s.tokenTarget) {
    s.matchWinner = w.id;
    log(s, w.name + ' 集满 ' + s.tokenTarget + ' 个标记，赢下整局。');
    return true;
  }
  dealRound(s);
  return true;
}

module.exports = { createState, action, viewFor, V2N };
