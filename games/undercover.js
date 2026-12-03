/* 谁是卧底 · 单局引擎
   规则依据：聚会玩法通行规则（平民拿到同一词，卧底拿到近义词）
   流程：发词 → 依次描述（口述，页面只报顺序）→ 投票 → 出局 → 判定 */

const PAIRS = [
  ['可乐', '雪碧'], ['包子', '饺子'], ['老师', '教授'], ['医生', '护士'],
  ['洗发水', '沐浴露'], ['咖啡', '奶茶'], ['地铁', '公交'], ['西瓜', '哈密瓜'],
  ['苹果', '梨'], ['篮球', '排球'], ['空调', '风扇'], ['牙刷', '牙膏'],
  ['电影院', '剧院'], ['画妆', '卸妆'], ['面膜', '口红'], ['火锅', '烧烤'],
  ['米饭', '面条'], ['月饼', '粽子'], ['鸡蛋', '鸭蛋'], ['奶茶', '奶昔'],
  ['手套', '袜子'], ['雨伞', '雨衣'], ['铅笔', '钢笔'], ['沙发', '床'],
  ['钢琴', '吉他'], ['跑步', '游泳'], ['微博', '微信'], ['抖音', '快手'],
  ['飞机', '高铁'], ['银行', '邮局'], ['警察', '保安'], ['律师', '法官'],
  ['牛奶', '豆浆'], ['蛋糕', '面包'], ['西瓜', '冬瓜'], ['拖鞋', '凉鞋'],
  ['蜡烛', '台灯'], ['枕头', '被子'], ['空调', '冰箱'], ['自行车', '电动车'],
  ['演唱会', '音乐节'], ['望远镜', '显微镜'], ['行李箱', '背包'], ['密码', '指纹'],
  ['请假条', '辞职信'], ['面试', '相亲'], ['红包', '礼物'], ['快递', '外卖']
];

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
  if (s.log.length > 80) s.log.shift();
}

function undercoverCount(n) {
  if (n <= 5) return 1;
  if (n <= 8) return 2;
  return 3;
}

function createState(players) {
  const list = shuffle(players.slice());
  const n = list.length;
  const uCount = undercoverCount(n);
  const pair = PAIRS[Math.floor(Math.random() * PAIRS.length)];
  const flip = Math.random() < 0.5;
  const civilWord = flip ? pair[1] : pair[0];
  const spyWord = flip ? pair[0] : pair[1];

  const spySeats = {};
  const seats = shuffle(list.map((p, i) => i)).slice(0, uCount);
  seats.forEach(i => { spySeats[i] = true; });

  const s = {
    kind: 'undercover',
    players: list.map((p, i) => ({
      id: p.id, name: p.name, seat: i,
      role: spySeats[i] ? 'spy' : 'civil',
      word: spySeats[i] ? spyWord : civilWord,
      alive: true, voted: null, spoke: false
    })),
    civilWord, spyWord,
    round: 1,
    phase: 'describe',
    speakerIdx: 0,
    winnerId: null,
    winnerSide: null,
    revoted: false,
    candidates: null,
    log: [],
    private: {}
  };

  log(s, n + ' 人局，' + uCount + ' 个卧底。按顺序各说一句话，然后投票。');
  log(s, '第 1 轮描述开始，' + s.players[0].name + ' 先说。');
  return s;
}

function alivePlayers(s) { return s.players.filter(p => p.alive); }

function checkWin(s) {
  const alive = alivePlayers(s);
  const spies = alive.filter(p => p.role === 'spy');
  const civils = alive.filter(p => p.role !== 'spy');

  if (spies.length === 0) {
    s.phase = 'over';
    s.winnerSide = 'civil';
    log(s, '卧底全部出局，平民赢。');
    return true;
  }
  if (spies.length >= civils.length) {
    s.phase = 'over';
    s.winnerSide = 'spy';
    log(s, '卧底人数已追平平民，卧底赢。');
    return true;
  }
  return false;
}

function nextSpeaker(s) {
  const n = s.players.length;
  let idx = s.speakerIdx;
  for (let i = 0; i < n; i++) {
    idx = (idx + 1) % n;
    if (s.players[idx].alive) {
      s.speakerIdx = idx;
      log(s, '轮到 ' + s.players[idx].name + ' 说。');
      return true;
    }
  }
  return false;
}

function startVote(s) {
  s.phase = 'vote';
  s.players.forEach(p => { p.voted = null; });
  log(s, '描述结束，开始投票。');
}

function tally(s) {
  const counts = {};
  alivePlayers(s).forEach(p => {
    if (p.voted) counts[p.voted] = (counts[p.voted] || 0) + 1;
  });
  let best = null, bestN = 0, tie = false;
  Object.keys(counts).forEach(k => {
    if (counts[k] > bestN) { best = k; bestN = counts[k]; tie = false; }
    else if (counts[k] === bestN) tie = true;
  });
  return { best, bestN, tie, counts };
}

function revealVote(s) {
  const t = tally(s);

  if (t.tie && !s.revoted) {
    s.revoted = true;
    s.candidates = Object.keys(t.counts).filter(k => t.counts[k] === t.bestN);
    s.phase = 'vote';
    s.players.forEach(p => { p.voted = null; });
    log(s, '平票（' + s.candidates.map(id => s.players.find(p => p.id === id).name).join('、') +
      '），只在这几个人里重投一次。');
    return;
  }

  if (!t.best || t.tie) {
    log(s, '又平票，这一轮没人出局。');
  } else {
    const p = s.players.find(x => x.id === t.best);
    p.alive = false;
    log(s, p.name + ' 以 ' + t.bestN + ' 票被投出局，身份是' + (p.role === 'spy' ? '卧底' : '平民') + '。');
  }
  if (checkWin(s)) { s.phase = 'over'; return; }
  s.revoted = false;
  s.candidates = null;
  s.round++;
  s.phase = 'describe';
  s.players.forEach(p => { p.spoke = false; p.voted = null; });
  const alive = alivePlayers(s);
  s.speakerIdx = alive[0].seat;
  log(s, '第 ' + s.round + ' 轮描述开始，' + alive[0].name + ' 先说。');
}

function action(s, pid, act) {
  if (s.phase === 'over') return { ok: false, error: '这一局已经结束了' };
  const p = s.players.find(x => x.id === pid);
  if (!p) return { ok: false, error: '你不在这一局里' };
  if (!p.alive) return { ok: false, error: '你已经出局了' };
  if (!act || !act.type) return { ok: false, error: '不认识的动作' };

  if (act.type === 'done') {
    if (s.phase !== 'describe') return { ok: false, error: '现在不是描述阶段' };
    if (s.players[s.speakerIdx].id !== pid) return { ok: false, error: '还没轮到你' };
    p.spoke = true;

    /* 找下一个还没说的存活玩家 */
    const start = s.speakerIdx;
    const n = s.players.length;
    for (let i = 1; i <= n; i++) {
      const idx = (start + i) % n;
      const q = s.players[idx];
      if (!q.alive || q.spoke) continue;
      s.speakerIdx = idx;
      log(s, '轮到 ' + q.name + ' 说。');
      return { ok: true };
    }
    startVote(s);
    return { ok: true };
  }

  if (act.type === 'vote') {
    if (s.phase !== 'vote') return { ok: false, error: '现在不是投票阶段' };
    const t = s.players.find(x => x.id === act.targetId);
    if (!t) return { ok: false, error: '选一个人' };
    if (!t.alive) return { ok: false, error: '这个人已经出局了' };
    if (s.candidates && s.candidates.indexOf(t.id) < 0) return { ok: false, error: '重投只能投平票的那几个人' };
    if (t.id === pid) return { ok: false, error: '不能投自己' };
    p.voted = t.id;

    const alive = alivePlayers(s);
    if (alive.every(x => x.voted)) revealVote(s);
    return { ok: true };
  }

  /* 房主手动推进（有人掉线时用） */
  if (act.type === 'force') {
    if (s.phase === 'describe') { startVote(s); return { ok: true }; }
    if (s.phase === 'vote') { revealVote(s); return { ok: true }; }
  }

  return { ok: false, error: '不认识的动作' };
}

function viewFor(s, pid) {
  const me = s.players.find(x => x.id === pid);
  const t = s.phase === 'vote' ? tally(s) : null;
  return {
    kind: 'undercover',
    phase: s.phase,
    round: s.round,
    winnerId: s.winnerId,
    winnerSide: s.winnerSide,
    myWord: me ? me.word : null,
    myRole: s.phase === 'over' && me ? me.role : null,
    speakerId: s.phase === 'describe' && s.players[s.speakerIdx] ? s.players[s.speakerIdx].id : null,
    myVote: me ? me.voted : null,
    votersDone: alivePlayers(s).filter(p => p.voted).length,
    revoted: !!s.revoted,
    candidates: s.candidates || null,
    aliveCount: alivePlayers(s).length,
    players: s.players.map(p => ({
      id: p.id, name: p.name, seat: p.seat, alive: p.alive, isMe: p.id === pid,
      spoke: p.spoke,
      voted: !!p.voted,
      votes: t && t.counts ? (t.counts[p.id] || 0) : 0,
      role: s.phase === 'over' ? p.role : null,
      word: s.phase === 'over' ? p.word : null
    })),
    log: s.log.slice(-16)
  };
}

module.exports = { createState, action, viewFor, PAIRS };
