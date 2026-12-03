/* 画猜 Draw & Guess · 单局引擎
   玩法：一人画，其他人猜；猜中得分，画的人按猜中人数得分 */

const WORDS = [
  '太阳', '月亮', '星星', '雨伞', '眼镜', '苹果', '香蕉', '西瓜', '草莓', '鸡蛋',
  '猫', '狗', '鱼', '鸟', '乌龟', '蝴蝶', '大象', '长颈鹿', '企鹅', '螃蟹',
  '房子', '桥', '火车', '飞机', '自行车', '船', '火箭', '汽车', '红绿灯', '热气球',
  '树', '花', '仙人掌', '蘑菇', '雪人', '山', '海浪', '彩虹', '云', '火山',
  '蛋糕', '咖啡', '面条', '汉堡', '冰淇淋', '西瓜刀', '茶杯', '筷子', '火锅', '棒棒糖',
  '手机', '电脑', '电视', '相机', '吉他', '钢琴', '话筒', '雨靴', '拖鞋', '书包',
  '医生', '警察', '厨师', '宇航员', '消防员', '木乃伊', '机器人', '外星人', '僵尸', '雪人跳舞',
  '跑步', '游泳', '跳绳', '睡觉', '打喷嚏', '哭', '笑', '握手', '拥抱', '踢球'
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
  if (s.log.length > 60) s.log.shift();
}

function createState(players) {
  const pool = shuffle(WORDS);
  const s = {
    kind: 'draw',
    players: players.map((p, i) => ({ id: p.id, name: p.name, seat: i, score: 0 })),
    round: 0,
    drawerIdx: -1,
    word: null,
    phase: 'drawing',
    strokes: [],
    guessed: {},
    revealed: false,
    usedWords: [],
    log: [],
    pool
  };
  nextRound(s, true);
  return s;
}

function cur(s) { return s.players[s.drawerIdx]; }
function byId(s, id) { return s.players.find(p => p.id === id); }

function pickWord(s) {
  if (!s.pool.length) s.pool = shuffle(WORDS);
  const w = s.pool.pop();
  s.usedWords.push(w);
  return w;
}

function nextRound(s, first) {
  s.round++;
  s.drawerIdx = (s.drawerIdx + 1) % s.players.length;
  s.word = pickWord(s);
  s.strokes = [];
  s.guessed = {};
  s.phase = 'drawing';
  s.revealed = false;
  s.skipped = false;
  s.deadline = Date.now() + 90000;
  if (!first) log(s, '第 ' + s.round + ' 轮，' + cur(s).name + ' 来画。');
  else log(s, '第 ' + s.round + ' 轮，' + cur(s).name + ' 先画。');
}

function action(s, pid, act) {
  if (!act || !act.type) return { ok: false, error: '不认识的动作' };
  const me = byId(s, pid);
  if (!me) return { ok: false, error: '你不在这一局里' };
  const isDrawer = me.seat === s.drawerIdx;

  if (act.type === 'stroke') {
    if (!isDrawer) return { ok: false, error: '只有画的人能画' };
    if (s.phase !== 'drawing') return { ok: false, error: '这一轮已经结束' };
    const pts = Array.isArray(act.points) ? act.points.slice(0, 400) : [];
    if (!pts.length) return { ok: false, error: '空的笔画' };
    const clean = pts.map(p => ({
      x: Math.max(0, Math.min(1, Number(p[0]) || 0)),
      y: Math.max(0, Math.min(1, Number(p[1]) || 0))
    }));
    if (s.strokes.length > 500) return { ok: false, error: '画得太多了' };
    s.strokes.push({ c: act.color === 'erase' ? 'erase' : (act.color || 'ink'), p: clean });
    return { ok: true };
  }

  if (act.type === 'undo') {
    if (!isDrawer) return { ok: false, error: '只有画的人能撤销' };
    s.strokes.pop();
    return { ok: true };
  }

  if (act.type === 'clear') {
    if (!isDrawer) return { ok: false, error: '只有画的人能清空' };
    s.strokes = [];
    return { ok: true };
  }

  if (act.type === 'guess') {
    if (isDrawer) return { ok: false, error: '画的人不能猜' };
    if (s.phase !== 'drawing') return { ok: false, error: '这一轮已经结束' };
    if (s.guessed[me.id]) return { ok: false, error: '你已经猜中了' };
    const t = String(act.text || '').trim().slice(0, 20);
    if (!t) return { ok: false, error: '写点什么' };

    const hit = t === s.word || t.replace(/\s/g, '') === s.word;
    if (!hit) {
      s.lastWrong = { name: me.name, text: t };
      log(s, me.name + ' 猜「' + t + '」，不对。');
      return { ok: true, wrong: true };
    }

    const order = Object.keys(s.guessed).length;
    const pts = order === 0 ? 100 : 50;
    s.guessed[me.id] = pts;
    me.score += pts;
    log(s, me.name + ' 猜中了，+' + pts + '。');

    const guessers = s.players.length - 1;
    if (Object.keys(s.guessed).length >= guessers) endRound(s);
    return { ok: true, correct: true };
  }

  if (act.type === 'skipWord') {
    if (!isDrawer) return { ok: false, error: '只有画手能换词' };
    if (s.phase !== 'drawing') return { ok: false, error: '这一轮已经结束' };
    if (s.skipped) return { ok: false, error: '这一轮已经换过一次了' };
    s.skipped = true;
    s.word = pickWord(s);
    s.strokes = [];
    s.deadline = Date.now() + 90000;
    log(s, cur(s).name + ' 换了一个词，重新开始画。');
    return { ok: true };
  }

  if (act.type === 'end') {
    if (!isDrawer) return { ok: false, error: '只有画的人能结束这轮' };
    if (s.phase !== 'drawing') return { ok: false, error: '已经结束了' };
    endRound(s);
    return { ok: true };
  }

  if (act.type === 'next') {
    if (s.phase !== 'reveal') return { ok: false, error: '还没到下一轮' };
    nextRound(s);
    return { ok: true };
  }

  return { ok: false, error: '不认识的动作' };
}

function endRound(s) {
  s.phase = 'reveal';
  s.revealed = true;
  const n = Object.keys(s.guessed).length;
  const bonus = Math.min(n, 3) * 50;
  byId(s, cur(s).id).score += bonus;
  s.roundBonus = bonus;
  log(s, '答案是「' + s.word + '」。' + cur(s).name + ' 得 ' + bonus + ' 分。');
}

function tick(s, now) {
  if (s.phase !== 'drawing') return false;
  if (s.deadline && now >= s.deadline) {
    log(s, '时间到，这一轮结束。');
    endRound(s);
    return true;
  }
  return false;
}

function viewFor(s, pid) {
  const me = byId(s, pid);
  const isDrawer = me && me.seat === s.drawerIdx;
  const showWord = isDrawer || s.phase === 'reveal';
  return {
    kind: 'draw',
    phase: s.phase,
    round: s.round,
    drawerId: cur(s) ? cur(s).id : null,
    isDrawer: !!isDrawer,
    word: showWord ? s.word : null,
    wordLen: s.word ? s.word.length : 0,
    strokes: s.strokes.slice(-260),
    guessedCount: Object.keys(s.guessed).length,
    myGuessed: !!(me && s.guessed[me.id]),
    myScore: me ? me.score : 0,
    deadline: s.deadline || null,
    lastWrong: s.lastWrong || null,
    roundBonus: s.roundBonus || 0,
    players: s.players.map(p => ({
      id: p.id, name: p.name, isMe: p.id === pid,
      score: p.score,
      isDrawer: p.seat === s.drawerIdx,
      guessed: !!s.guessed[p.id]
    })),
    log: s.log.slice(-12)
  };
}

module.exports = { createState, action, viewFor, tick, WORDS };
