/* 行动代号 Codenames · 单局引擎
   规则依据：Czech Games Edition 官方规则（5×5 词阵：先手队 9 张、后手队 8 张、中性 7 张、刺客 1 张） */

const WORDS = [
  '苹果', '火车', '医生', '雪', '钢琴', '河流', '警察', '面包', '月亮', '篮球',
  '沙漠', '电影', '钥匙', '鲸鱼', '图书馆', '风筝', '眼镜', '火山', '骑士', '咖啡',
  '卫星', '地铁', '蚂蚁', '蜡烛', '镜子', '塔', '岛屿', '帽子', '邮票', '铃铛',
  '剧院', '影子', '篮球场', '雨伞', '钟表', '笔记本', '灯塔', '水晶', '蜂蜜', '帐篷',
  '恐龙', '西装', '麻将', '电梯', '彩虹', '密码', '轮胎', '茶叶', '台风', '糖',
  '老虎', '苹果派', '铁轨', '钢笔', '沙漏', '灯笼', '鱼缸', '硬币', '报纸', '肥皂',
  '锅炉', '旗子', '皮带', '风车', '邮筒', '冰箱', '蜘蛛', '橄榄', '剧场', '袜子',
  '口罩', '钟楼', '门槛', '枕头', '汽油', '仙人掌', '印章', '渔网', '铜像', '火苗',
  '音乐盒', '跳棋', '红包', '风铃', '药片', '吊桥', '望远镜', '靴子', '枕头套', '水壶',
  '镜子框', '枪', '雪人', '风筝线', '红绿灯', '剃须刀', '菜刀', '显微镜', '积木', '手套'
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

function createState(players) {
  const n = players.length;
  const teamOf = i => (i % 2 === 0 ? 'r' : 'b');
  const seats = players.map((p, i) => ({
    id: p.id,
    name: p.name,
    seat: i,
    team: teamOf(i),
    role: (i === 0 || i === 1) ? 'spy' : 'agent'
  }));

  /* 队伍人数：优先让先手队不多于后手队 */
  const startTeam = Math.random() < 0.5 ? 'r' : 'b';
  const other = startTeam === 'r' ? 'b' : 'r';

  const words = shuffle(WORDS).slice(0, 25);
  const colors = [];
  for (let i = 0; i < 9; i++) colors.push(startTeam);
  for (let i = 0; i < 8; i++) colors.push(other);
  for (let i = 0; i < 7; i++) colors.push('n');
  colors.push('x');
  const mixed = shuffle(colors);

  const board = words.map((w, i) => ({ word: w, color: mixed[i], revealed: false }));

  const s = {
    kind: 'codenames',
    players: seats,
    board,
    startTeam,
    turnTeam: startTeam,
    phase: 'clue',
    clue: null,
    guessesLeft: 0,
    remaining: { r: board.filter(c => c.color === 'r').length, b: board.filter(c => c.color === 'b').length },
    winner: null,
    log: []
  };

  log(s, n + ' 人局。' + (startTeam === 'r' ? '红队' : '蓝队') + '先手，多一张牌。队长是各自队第一位。');
  log(s, '轮到' + teamName(startTeam) + '队长给提示。');
  return s;
}

function teamName(t) { return t === 'r' ? '红队' : '蓝队'; }
function otherTeam(t) { return t === 'r' ? 'b' : 'r'; }

function playersOf(s, team) { return s.players.filter(p => p.team === team); }
function spyOf(s, team) { return s.players.filter(p => p.team === team && p.role === 'spy'); }

function endTurn(s) {
  s.turnTeam = otherTeam(s.turnTeam);
  s.phase = 'clue';
  s.clue = null;
  s.guessesLeft = 0;
  log(s, '轮到' + teamName(s.turnTeam) + '队长给提示。');
}

function action(s, pid, act) {
  if (s.phase === 'over') return { ok: false, error: '这一局已经结束了' };
  if (!act || !act.type) return { ok: false, error: '不认识的动作' };

  const me = s.players.find(p => p.id === pid);
  if (!me) return { ok: false, error: '你不在这一局里' };

  if (act.type === 'clue') {
    if (me.role !== 'spy') return { ok: false, error: '只有队长能给提示' };
    if (me.team !== s.turnTeam) return { ok: false, error: '现在不是你们队的回合' };
    if (s.phase !== 'clue') return { ok: false, error: '现在不是给提示的阶段' };

    const word = String(act.word || '').trim().slice(0, 12);
    const count = Math.max(1, Math.min(9, Number(act.count) || 1));
    if (!word) return { ok: false, error: '提示不能空着' };

    s.clue = { word, count, by: me.id };
    s.guessesLeft = count + 1;
    s.phase = 'guess';
    log(s, teamName(me.team) + '队长提示「' + word + '」' + count + '。');
    return { ok: true };
  }

  if (act.type === 'guess') {
    if (s.phase !== 'guess') return { ok: false, error: '现在不是猜的阶段' };
    if (me.team !== s.turnTeam) return { ok: false, error: '现在不是你们队的回合' };
    if (me.role === 'spy') return { ok: false, error: '队长不能猜，只能给提示' };

    const i = Number(act.index);
    const c = s.board[i];
    if (!c) return { ok: false, error: '选一张牌' };
    if (c.revealed) return { ok: false, error: '这张已经翻过了' };

    c.revealed = true;

    if (c.color === 'x') {
      s.phase = 'over';
      s.winner = otherTeam(s.turnTeam);
      log(s, '翻到刺客！' + teamName(s.turnTeam) + '直接输，' + teamName(s.winner) + '赢。');
      return { ok: true };
    }

    if (c.color === 'r' || c.color === 'b') {
      s.remaining[c.color] = Math.max(0, s.remaining[c.color] - 1);
      if (s.remaining[c.color] === 0) {
        s.phase = 'over';
        s.winner = c.color;
        log(s, teamName(c.color) + '翻出了自己的最后一张，赢下这一局。');
        return { ok: true };
      }
    }

    const right = c.color === s.turnTeam;
    log(s, me.name + ' 翻「' + c.word + '」，是' + colorName(c.color) + (right ? '，继续。' : '，回合结束。'));

    if (!right) { endTurn(s); return { ok: true }; }

    s.guessesLeft--;
    if (s.guessesLeft <= 0) { log(s, '猜测次数用完。'); endTurn(s); }
    return { ok: true };
  }

  if (act.type === 'stop') {
    if (s.phase !== 'guess') return { ok: false, error: '现在不能结束回合' };
    if (me.team !== s.turnTeam) return { ok: false, error: '现在不是你们队的回合' };
    log(s, teamName(me.team) + '主动结束回合。');
    endTurn(s);
    return { ok: true };
  }

  return { ok: false, error: '不认识的动作' };
}

function colorName(c) {
  return c === 'r' ? '红队牌' : c === 'b' ? '蓝队牌' : c === 'n' ? '中立牌' : '刺客';
}

function viewFor(s, pid) {
  const me = s.players.find(p => p.id === pid);
  const seeAll = !!(me && me.role === 'spy') || s.phase === 'over';
  return {
    kind: 'codenames',
    phase: s.phase,
    turnTeam: s.turnTeam,
    startTeam: s.startTeam,
    winner: s.winner,
    clue: s.clue ? { word: s.clue.word, count: s.clue.count, by: s.clue.by } : null,
    guessesLeft: s.guessesLeft,
    remaining: s.remaining,
    myTeam: me ? me.team : null,
    myRole: me ? me.role : null,
    canClue: !!(me && me.role === 'spy' && me.team === s.turnTeam && s.phase === 'clue'),
    canGuess: !!(me && me.role !== 'spy' && me.team === s.turnTeam && s.phase === 'guess'),
    board: s.board.map((c, i) => ({
      i,
      word: c.word,
      revealed: c.revealed,
      color: (seeAll || c.revealed) ? c.color : null
    })),
    players: s.players.map(p => ({
      id: p.id, name: p.name, team: p.team, role: p.role, isMe: p.id === pid
    })),
    log: s.log.slice(-16)
  };
}

module.exports = { createState, action, viewFor };
