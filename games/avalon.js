/* 阿瓦隆 Avalon · 单局引擎
   规则依据：抵抗组织·阿瓦隆官方规则
   5-10 人；3 次任务成功好人胜（随后刺客暗杀梅林），3 次失败坏人胜，连续 5 次否决坏人胜 */

const QUEST_SIZE = {
  5: [2, 3, 2, 3, 3],
  6: [2, 3, 4, 3, 4],
  7: [2, 3, 3, 4, 4],
  8: [3, 4, 4, 5, 5],
  9: [3, 4, 4, 5, 5],
  10: [3, 4, 5, 5, 5]
};

const SETUP = {
  5: { good: ['merlin', 'percival', 'loyal'], evil: ['assassin', 'morgana'] },
  6: { good: ['merlin', 'percival', 'loyal', 'loyal'], evil: ['assassin', 'morgana'] },
  7: { good: ['merlin', 'percival', 'loyal', 'loyal'], evil: ['assassin', 'morgana', 'oberon'] },
  8: { good: ['merlin', 'percival', 'loyal', 'loyal', 'loyal'], evil: ['assassin', 'morgana', 'mordred'] },
  9: { good: ['merlin', 'percival', 'loyal', 'loyal', 'loyal', 'loyal'], evil: ['assassin', 'morgana', 'mordred'] },
  10: { good: ['merlin', 'percival', 'loyal', 'loyal', 'loyal', 'loyal'], evil: ['assassin', 'morgana', 'mordred', 'oberon'] }
};

const ROLE_NAME = {
  merlin: '梅林', percival: '派西维尔', loyal: '忠臣',
  assassin: '刺客', morgana: '莫甘娜', mordred: '莫德雷德', oberon: '奥伯伦'
};

function shuffle(a) {
  const x = a.slice();
  for (let i = x.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [x[i], x[j]] = [x[j], x[i]];
  }
  return x;
}

function log(s, text) {
  s.log.push({ t: Date.now(), text });
  if (s.log.length > 120) s.log.shift();
}

function createState(players) {
  const n = players.length;
  const setup = SETUP[n];
  if (!setup) return null;

  const roles = shuffle(setup.good.concat(setup.evil));
  const seats = players.map((p, i) => ({
    id: p.id,
    name: p.name,
    seat: i,
    role: roles[i],
    side: setup.good.indexOf(roles[i]) >= 0 ? 'good' : 'evil'
  }));

  const s = {
    kind: 'avalon',
    players: seats,
    sizes: QUEST_SIZE[n].slice(),
    quest: 1,
    results: [],
    leader: Math.floor(Math.random() * n),
    rejected: 0,
    phase: 'propose',
    team: [],
    votes: {},
    cards: {},
    winner: null,
    winReason: null,
    lastFailCount: 0,
    discussUntil: null,
    log: []
  };

  log(s, n + ' 人局。' + s.players[s.leader].name + ' 先做队长，任务需要 ' + s.sizes[0] + ' 人。');
  return s;
}

function cur(s) { return s.players[s.leader]; }
function byId(s, id) { return s.players.find(p => p.id === id); }
function questSize(s) { return s.sizes[s.quest - 1]; }
function failNeeded(s) { return s.players.length >= 7 && s.quest === 4 ? 2 : 1; }

function nextLeader(s) {
  s.leader = (s.leader + 1) % s.players.length;
  s.team = [];
  s.votes = {};
  s.cards = {};
  s.phase = 'propose';
  log(s, '换队长：' + cur(s).name + '，需要 ' + questSize(s) + ' 人。');
}

function allVoted(s) { return s.players.every(p => s.votes[p.id]); }
function allCards(s) { return s.team.every(id => s.cards[id]); }

function tallyVotes(s) {
  let yes = 0, no = 0;
  s.players.forEach(p => { if (s.votes[p.id] === 'yes') yes++; else no++; });
  return { yes, no, pass: yes > no };
}

function resolveVote(s) {
  const t = tallyVotes(s);
  if (t.pass) {
    log(s, '组队通过（' + t.yes + ' 同意 / ' + t.no + ' 反对）。');
    s.phase = 'quest';
    s.cards = {};
    return;
  }
  s.rejected++;
  log(s, '组队被否（' + t.yes + ' 同意 / ' + t.no + ' 反对），连续否决 ' + s.rejected + ' 次。');
  if (s.rejected >= 5) {
    s.phase = 'over';
    s.winner = 'evil';
    s.winReason = '连续五次否决';
    log(s, '连续五次否决，坏人赢。');
    return;
  }
  nextLeader(s);
}

function resolveQuest(s) {
  const fails = s.team.filter(id => s.cards[id] === 'fail').length;
  const need = failNeeded(s);
  const success = fails < need;
  s.results.push({ success, fails, team: s.team.slice(), quest: s.quest });
  log(s, '第 ' + s.quest + ' 次任务' + (success ? '成功' : '失败') + '（' + fails + ' 张失败牌）。');

  const succ = s.results.filter(r => r.success).length;
  const fail = s.results.length - succ;

  if (succ >= 3) {
    s.phase = 'assassinate';
    log(s, '好人完成三次任务。刺客现在可以暗杀梅林。');
    return;
  }
  if (fail >= 3) {
    s.phase = 'over';
    s.winner = 'evil';
    s.winReason = '三次任务失败';
    log(s, '三次任务失败，坏人赢。');
    return;
  }
  s.quest++;
  s.rejected = 0;
  s.leader = (s.leader + 1) % s.players.length;
  s.team = [];
  s.votes = {};
  s.cards = {};
  s.phase = 'propose';
  log(s, '第 ' + s.quest + ' 次任务开始，队长 ' + cur(s).name + '，需要 ' + questSize(s) + ' 人。');
}

function action(s, pid, act) {
  if (!s) return { ok: false, error: '这一局起不来' };
  if (s.phase === 'over') return { ok: false, error: '这一局已经结束了' };
  const me = byId(s, pid);
  if (!me) return { ok: false, error: '你不在这一局里' };
  if (!act || !act.type) return { ok: false, error: '不认识的动作' };

  if (act.type === 'propose') {
    if (s.phase !== 'propose') return { ok: false, error: '现在不是组队阶段' };
    if (s.leader !== me.seat) return { ok: false, error: '只有队长能组队' };
    const ids = Array.isArray(act.teamIds) ? act.teamIds : [];
    const uniq = Array.from(new Set(ids));
    if (uniq.length !== questSize(s)) return { ok: false, error: '要选 ' + questSize(s) + ' 个人' };
    if (uniq.some(id => !byId(s, id))) return { ok: false, error: '选了不存在的人' };

    s.team = uniq;
    s.votes = {};
    s.phase = 'vote';
    log(s, me.name + ' 提议：' + uniq.map(id => byId(s, id).name).join('、') + '。');
    return { ok: true };
  }

  if (act.type === 'vote') {
    if (s.phase !== 'vote') return { ok: false, error: '现在不是投票阶段' };
    if (s.votes[me.id]) return { ok: false, error: '你已经投过了' };
    const c = act.choice === 'yes' ? 'yes' : 'no';
    s.votes[me.id] = c;
    if (allVoted(s)) resolveVote(s);
    return { ok: true };
  }

  if (act.type === 'quest') {
    if (s.phase !== 'quest') return { ok: false, error: '现在不是任务阶段' };
    if (s.team.indexOf(me.id) < 0) return { ok: false, error: '你不在这次任务队伍里' };
    if (s.cards[me.id]) return { ok: false, error: '你已经出过牌了' };
    if (act.card === 'fail' && me.side === 'good') return { ok: false, error: '好人只能出成功牌' };
    s.cards[me.id] = act.card === 'fail' ? 'fail' : 'success';
    if (allCards(s)) resolveQuest(s);
    return { ok: true };
  }

  if (act.type === 'startTimer') {
    s.discussUntil = Date.now() + 180000;
    log(s, me.name + ' 开始 3 分钟讨论计时。');
    return { ok: true };
  }

  if (act.type === 'assassinate') {
    if (s.phase !== 'assassinate') return { ok: false, error: '现在不是暗杀阶段' };
    if (me.role !== 'assassin') return { ok: false, error: '只有刺客能暗杀' };
    const t = byId(s, act.targetId);
    if (!t) return { ok: false, error: '选一个人' };
    s.phase = 'over';
    if (t.role === 'merlin') {
      s.winner = 'evil';
      s.winReason = '刺客刺中梅林';
      log(s, '刺客刺中了梅林，坏人翻盘赢。');
    } else {
      s.winner = 'good';
      s.winReason = '刺客刺错了';
      log(s, '刺客刺的是 ' + t.name + '（' + ROLE_NAME[t.role] + '），好人赢。');
    }
    return { ok: true };
  }

  return { ok: false, error: '不认识的动作' };
}

/* ---------- 信息可见性 ---------- */
function knowledge(s, me) {
  const out = [];
  const isEvil = me.side === 'evil';

  if (me.role === 'merlin') {
    s.players.forEach(p => {
      if (p.side === 'evil' && p.role !== 'mordred' && p.id !== me.id) {
        out.push({ id: p.id, name: p.name, hint: '坏人' });
      }
    });
  } else if (me.role === 'percival') {
    s.players.forEach(p => {
      if (p.role === 'merlin' || p.role === 'morgana') out.push({ id: p.id, name: p.name, hint: '梅林或莫甘娜' });
    });
  } else if (isEvil && me.role !== 'oberon') {
    s.players.forEach(p => {
      if (p.side === 'evil' && p.role !== 'oberon' && p.id !== me.id) {
        out.push({ id: p.id, name: p.name, hint: '同伙' });
      }
    });
  }
  return out;
}

function viewFor(s, pid) {
  if (!s) return null;
  const me = byId(s, pid);
  const over = s.phase === 'over';
  const t = s.phase === 'vote' ? tallyVotes(s) : null;

  return {
    kind: 'avalon',
    phase: s.phase,
    quest: s.quest,
    questSize: questSize(s),
    failNeeded: failNeeded(s),
    results: s.results.map(r => ({ success: r.success, fails: r.fails, quest: r.quest })),
    leaderId: cur(s) ? cur(s).id : null,
    leaderIsMe: !!(me && cur(s) && cur(s).id === me.id),
    rejected: s.rejected,
    discussUntil: s.discussUntil || null,
    team: s.team.slice(),
    myRole: me ? me.role : null,
    myRoleName: me ? ROLE_NAME[me.role] : null,
    mySide: me ? me.side : null,
    myKnowledge: me ? knowledge(s, me) : [],
    votedCount: Object.keys(s.votes || {}).length,
    myVote: me ? (s.votes[me.id] || null) : null,
    cardsDone: Object.keys(s.cards || {}).length,
    myCard: me ? (s.cards[me.id] || null) : null,
    iAmOnTeam: !!(me && s.team.indexOf(me.id) >= 0),
    canPropose: !!(me && s.phase === 'propose' && s.leader === me.seat),
    canVote: !!(me && s.phase === 'vote' && !s.votes[me.id]),
    canQuest: !!(me && s.phase === 'quest' && s.team.indexOf(me.id) >= 0 && !s.cards[me.id]),
    canAssassinate: !!(me && s.phase === 'assassinate' && me.role === 'assassin'),
    voteTally: t,
    winner: s.winner,
    winReason: s.winReason,
    players: s.players.map(p => ({
      id: p.id, name: p.name, seat: p.seat, isMe: p.id === pid,
      onTeam: s.team.indexOf(p.id) >= 0,
      voted: !!(s.votes && s.votes[p.id]),
      revealedRole: over ? ROLE_NAME[p.role] : null,
      revealedSide: over ? p.side : null
    })),
    log: s.log.slice(-18)
  };
}

module.exports = { createState, action, viewFor, ROLE_NAME, QUEST_SIZE, SETUP };
