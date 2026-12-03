/* 一夜狼人 One Night Ultimate Werewolf · 单局引擎（简化版）
   保留角色：狼人 / 爪牙 / 预言家 / 强盗 / 捣蛋鬼 / 村民
   不含扩展：皮匠、猎人、酒鬼、失眠者、守夜人 */

const ROLE_NAME = {
  werewolf: '狼人', minion: '爪牙', seer: '预言家',
  robber: '强盗', trouble: '捣蛋鬼', villager: '村民'
};

/* 人数 → 角色池（多出来的 3 张进中央） */
function rolePool(n) {
  const base = ['werewolf', 'werewolf', 'seer', 'robber', 'trouble', 'villager'];
  if (n <= 3) return base;
  if (n === 4) return base.concat(['villager']);
  if (n === 5) return base.concat(['villager', 'villager']);
  if (n === 6) return base.concat(['villager', 'villager', 'minion']);
  if (n === 7) return base.concat(['villager', 'villager', 'minion', 'villager']);
  return base.concat(['werewolf', 'villager', 'villager', 'minion', 'villager']);
}

/* 夜晚行动顺序 */
const NIGHT_ORDER = ['werewolf', 'minion', 'seer', 'robber', 'trouble'];

function shuffle(a) {
  const x = a.slice();
  for (let i = x.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [x[i], x[j]] = [x[j], x[i]];
  }
  return x;
}

function log(s, text) { s.log.push({ t: Date.now(), text }); if (s.log.length > 120) s.log.shift(); }

function createState(players) {
  const n = players.length;
  if (n < 3) return null;
  const cards = shuffle(rolePool(n));
  const seats = players.map((p, i) => ({ id: p.id, name: p.name, seat: i, card: cards[i], initial: cards[i] }));
  const center = cards.slice(n, n + 3);

  const s = {
    kind: 'onuw',
    players: seats,
    center,
    phase: 'night',
    step: 0,
    order: NIGHT_ORDER.slice(),
    acted: {},
    dead: null,
    lynched: null,
    winner: null,
    winReason: null,
    votes: {},
    log: []
  };

  log(s, n + ' 人局开始。夜里请按提示操作。');
  advanceNight(s);
  return s;
}

function byId(s, id) { return s.players.find(p => p.id === id); }
function cardOf(s, id) { const p = byId(s, id); return p ? p.card : null; }
function rolePlayers(s, role) { return s.players.filter(p => p.card === role); }

function teammatesOf(s, me) {
  if (me.card === 'werewolf') return s.players.filter(p => p.id !== me.id && p.card === 'werewolf').map(p => ({ id: p.id, name: p.name, hint: '狼队友' }));
  if (me.card === 'minion') return s.players.filter(p => p.card === 'werewolf').map(p => ({ id: p.id, name: p.name, hint: '狼人' }));
  return [];
}

/* 当前该行动的角色 */
function currentRole(s) {
  for (let i = s.step; i < s.order.length; i++) {
    const r = s.order[i];
    if (s.acted[r]) continue;
    const ps = rolePlayers(s, r);
    if (!ps.length) { s.acted[r] = true; continue; }
    if (r === 'werewolf' && ps.length >= 2) { s.acted[r] = true; continue; } /* 多狼只是互看，不用操作 */
    return r;
  }
  return null;
}

function advanceNight(s) {
  let guard = 0;
  while (guard++ < 20) {
    const r = currentRole(s);
    if (!r) break;
    const actor = rolePlayers(s, r).find(p => !s.acted[r + ':' + p.id]);
    if (!actor) { s.acted[r] = true; continue; }
    s.pendingRole = r;
    s.pendingActor = actor.id;
    return;
  }
  s.phase = 'day';
  s.pendingRole = null;
  s.pendingActor = null;
  log(s, '天亮了。讨论后投票，票最多的人被处决。');
}

function resolveNightAction(s, me, act) {
  const role = s.pendingRole;

  if (role === 'seer') {
    if (act.targetId) {
      const t = byId(s, act.targetId);
      if (!t) return { ok: false, error: '选一个人' };
      s.seerSaw = { kind: 'player', name: t.name, role: t.card };
    } else if (Array.isArray(act.center) && act.center.length) {
      const idxs = act.center.map(Number).filter(i => i >= 0 && i <= 2);
      if (!idxs.length) return { ok: false, error: '选中央的牌' };
      s.seerSaw = { kind: 'center', cards: idxs.map(i => s.center[i]) };
    } else {
      return { ok: false, error: '看一个人，或者看两张中央牌' };
    }
    s.acted['seer'] = true;
    log(s, me.name + ' 用预言家看过了。');
    return { ok: true };
  }

  if (role === 'robber') {
    const t = byId(s, act.targetId);
    if (!t || t.id === me.id) return { ok: false, error: '选一个人换牌' };
    const mine = me.card;
    me.card = t.card;
    t.card = mine;
    s.robberSaw = me.card;
    s.acted['robber'] = true;
    log(s, me.name + ' 用强盗换了 ' + t.name + ' 的牌。');
    return { ok: true };
  }

  if (role === 'trouble') {
    const a = byId(s, act.a);
    const b = byId(s, act.b);
    if (!a || !b || a.id === b.id) return { ok: false, error: '选两个不同的人' };
    const tmp = a.card;
    a.card = b.card;
    b.card = tmp;
    s.acted['trouble'] = true;
    log(s, me.name + ' 用捣蛋鬼交换了 ' + a.name + ' 和 ' + b.name + '。');
    return { ok: true };
  }

  if (role === 'werewolf') {
    const i = Number(act.centerIndex);
    if (!(i >= 0 && i <= 2)) return { ok: false, error: '选中央一张牌' };
    s.wolfSaw = s.center[i];
    s.acted['werewolf'] = true;
    s.acted['werewolf:' + me.id] = true;
    log(s, me.name + '（独狼）看了中央一张牌。');
    return { ok: true };
  }

  if (role === 'minion') {
    s.acted['minion'] = true;
    log(s, me.name + ' 是爪牙，已经看过狼人。');
    return { ok: true };
  }

  return { ok: false, error: '这个身份现在没有操作' };
}

function action(s, pid, act) {
  if (!s) return { ok: false, error: '这一局起不来' };
  if (s.phase === 'over') return { ok: false, error: '这一局已经结束了' };
  const me = byId(s, pid);
  if (!me) return { ok: false, error: '你不在这一局里' };
  if (!act || !act.type) return { ok: false, error: '不认识的动作' };

  if (s.phase === 'night') {
    if (act.type === 'nightDone') {
      if (s.pendingActor !== me.id) return { ok: false, error: '现在不是你操作' };
      const r = resolveNightAction(s, me, act);
      if (!r.ok) return r;
      advanceNight(s);
      return { ok: true };
    }
    if (act.type === 'skip') {
      if (s.pendingActor !== me.id) return { ok: false, error: '现在不是你操作' };
      s.acted[s.pendingRole] = true;
      s.acted[s.pendingRole + ':' + me.id] = true;
      log(s, me.name + ' 放弃了夜间操作。');
      advanceNight(s);
      return { ok: true };
    }
    return { ok: false, error: '夜里只能执行身份动作' };
  }

  if (s.phase === 'day') {
    if (act.type === 'startVote') {
      s.phase = 'vote';
      s.votes = {};
      log(s, '开始投票。');
      return { ok: true };
    }
    return { ok: false, error: '先讨论，再开始投票' };
  }

  if (s.phase === 'vote') {
    if (act.type !== 'vote') return { ok: false, error: '现在只能投票' };
    if (s.votes[me.id]) return { ok: false, error: '你已经投过了' };
    const t = byId(s, act.targetId);
    if (!t) return { ok: false, error: '选一个人' };
    s.votes[me.id] = t.id;
    if (s.players.every(p => s.votes[p.id])) resolveVote(s);
    return { ok: true };
  }

  return { ok: false, error: '不认识的动作' };
}

function resolveVote(s) {
  const counts = {};
  s.players.forEach(p => { const t = s.votes[p.id]; counts[t] = (counts[t] || 0) + 1; });
  let best = null, bestN = 0, tie = false;
  Object.keys(counts).forEach(k => {
    if (counts[k] > bestN) { best = k; bestN = counts[k]; tie = false; }
    else if (counts[k] === bestN) tie = true;
  });

  s.phase = 'over';
  if (tie) {
    s.lynched = null;
    log(s, '平票，没人被处决。');
  } else {
    s.lynched = best;
    log(s, byId(s, best).name + ' 被处决。');
  }

  const lynchedRole = best ? cardOf(s, best) : null;
  const wolfInPlay = s.players.some(p => p.card === 'werewolf');

  if (!wolfInPlay) {
    /* 狼全在中央：处决爪牙算狼人一方赢，否则好人赢 */
    if (lynchedRole === 'minion') {
      s.winner = 'wolf';
      s.winReason = '场上没有狼人，但处决了爪牙';
    } else {
      s.winner = 'village';
      s.winReason = '狼人都不在场';
    }
  } else if (lynchedRole === 'werewolf') {
    s.winner = 'village';
    s.winReason = '处决了狼人';
  } else if (!best) {
    s.winner = 'wolf';
    s.winReason = '平票，没人被处决';
  } else {
    s.winner = 'wolf';
    s.winReason = '被处决的 ' + byId(s, best).name + ' 不是狼人';
  }
  log(s, s.winner === 'village' ? '好人赢。' : '狼人一方赢。');
}

function viewFor(s, pid) {
  if (!s) return null;
  const me = byId(s, pid);
  const over = s.phase === 'over';
  return {
    kind: 'onuw',
    phase: s.phase,
    myCard: me ? me.card : null,
    myCardName: me ? ROLE_NAME[me.card] : null,
    myTeammates: me ? teammatesOf(s, me) : [],
    pendingRole: s.pendingRole || null,
    isMyNight: !!(me && s.pendingActor === me.id),
    seerSaw: s.seerSaw && me && me.card === 'seer' ? s.seerSaw : null,
    robberSaw: s.robberSaw && me && me.card === 'robber' ? { role: s.robberSaw, name: ROLE_NAME[s.robberSaw] } : null,
    wolfSaw: s.wolfSaw && me && me.card === 'werewolf' ? { role: s.wolfSaw, name: ROLE_NAME[s.wolfSaw] } : null,
    voteCount: Object.keys(s.votes || {}).length,
    myVote: me ? (s.votes[me.id] || null) : null,
    lynched: s.lynched,
    winner: s.winner,
    winReason: s.winReason,
    players: s.players.map(p => ({
      id: p.id, name: p.name, isMe: p.id === pid,
      voted: !!(s.votes && s.votes[p.id]),
      finalRole: over ? ROLE_NAME[p.card] : null
    })),
    log: s.log.slice(-18)
  };
}

module.exports = { createState, action, viewFor, ROLE_NAME, rolePool };
