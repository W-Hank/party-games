/* 卡卡颂 Carcassonne · 单局引擎（简化版）
   板块拼接 + 城市/道路/修道院计分 + 米宝多数判定
   简化：不做农田（农夫）计分，不做「拆分/接续」以外的特殊规则 */

const SIDES = ['n', 'e', 's', 'w'];
const DIRS = { n: [0, -1], e: [1, 0], s: [0, 1], w: [-1, 0] };
const OPP = { n: 's', s: 'n', e: 'w', w: 'e' };

/* 板块原型：edges 为四边类型（city / road / field），center 决定中心地貌 */
const TILES = [
  { k: 'city1', n: 4, edges: { n: 'city', e: 'field', s: 'road', w: 'field' }, center: 'city', city: [{ sides: ['n'] }], road: [['s']], shield: 0 },
  { k: 'city1s', n: 2, edges: { n: 'city', e: 'field', s: 'road', w: 'field' }, center: 'city', city: [{ sides: ['n'] }], road: [['s']], shield: 1 },
  { k: 'city2', n: 3, edges: { n: 'city', e: 'city', s: 'field', w: 'field' }, center: 'city', city: [{ sides: ['n', 'e'] }], road: [], shield: 0 },
  { k: 'city2s', n: 1, edges: { n: 'city', e: 'city', s: 'field', w: 'field' }, center: 'city', city: [{ sides: ['n', 'e'] }], road: [], shield: 1 },
  { k: 'city2opp', n: 2, edges: { n: 'city', e: 'field', s: 'city', w: 'field' }, center: 'field', city: [{ sides: ['n'] }, { sides: ['s'] }], road: [], shield: 0 },
  { k: 'city3', n: 1, edges: { n: 'city', e: 'city', s: 'city', w: 'field' }, center: 'city', city: [{ sides: ['n', 'e', 's'] }], road: [], shield: 0 },
  { k: 'city4', n: 1, edges: { n: 'city', e: 'city', s: 'city', w: 'city' }, center: 'city', city: [{ sides: ['n', 'e', 's', 'w'] }], road: [], shield: 1 },
  { k: 'roadStraight', n: 8, edges: { n: 'road', e: 'field', s: 'road', w: 'field' }, center: 'road', city: [], road: [['n', 's']], shield: 0 },
  { k: 'roadCurve', n: 9, edges: { n: 'road', e: 'road', s: 'field', w: 'field' }, center: 'road', city: [], road: [['n', 'e']], shield: 0 },
  { k: 'roadT', n: 4, edges: { n: 'road', e: 'road', s: 'road', w: 'field' }, center: 'road', city: [], road: [['n', 'e', 's']], shield: 0 },
  { k: 'road4', n: 1, edges: { n: 'road', e: 'road', s: 'road', w: 'road' }, center: 'road', city: [], road: [['n', 'e', 's', 'w']], shield: 0 },
  { k: 'roadCity', n: 3, edges: { n: 'city', e: 'field', s: 'road', w: 'road' }, center: 'city', city: [{ sides: ['n'] }], road: [['s', 'w']], shield: 0 },
  { k: 'roadCity2', n: 2, edges: { n: 'city', e: 'road', s: 'field', w: 'road' }, center: 'city', city: [{ sides: ['n'] }], road: [['e', 'w']], shield: 0 },
  { k: 'monastery', n: 4, edges: { n: 'field', e: 'field', s: 'field', w: 'field' }, center: 'monastery', city: [], road: [], shield: 0 },
  { k: 'monasteryRoad', n: 2, edges: { n: 'field', e: 'field', s: 'road', w: 'field' }, center: 'monastery', city: [], road: [['s']], shield: 0 },
  { k: 'field', n: 4, edges: { n: 'field', e: 'field', s: 'field', w: 'field' }, center: 'field', city: [], road: [], shield: 0 },
  { k: 'cityField', n: 2, edges: { n: 'city', e: 'field', s: 'field', w: 'field' }, center: 'city', city: [{ sides: ['n'] }], road: [], shield: 0 }
];

function shuffle(a) {
  const x = a.slice();
  for (let i = x.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [x[i], x[j]] = [x[j], x[i]];
  }
  return x;
}

function log(s, t) { s.log.push({ t: Date.now(), text: t }); if (s.log.length > 140) s.log.shift(); }
function key(x, y) { return x + ',' + y; }
function byId(s, id) { return s.players.find(p => p.id === id); }
function cur(s) { return s.players[s.turn]; }

function buildDeck() {
  const d = [];
  let id = 0;
  TILES.forEach(t => {
    for (let i = 0; i < t.n; i++) {
      d.push({
        id: 'c' + (++id), k: t.k,
        edges: { n: t.edges.n, e: t.edges.e, s: t.edges.s, w: t.edges.w },
        center: t.center,
        city: t.city.map(c => ({ sides: c.sides.slice() })),
        road: t.road.map(r => r.slice()),
        shield: t.shield || 0
      });
    }
  });
  return shuffle(d);
}

function createState(players) {
  const deck = buildDeck();
  const start = deck.pop();
  const s = {
    kind: 'carcassonne',
    players: players.map((p, i) => ({ id: p.id, name: p.name, seat: i, meeple: 7, score: 0 })),
    deck,
    board: {},
    startTile: start,
    turn: 0,
    phase: 'place',
    pending: null,
    placedCount: 1,
    winnerId: null,
    log: []
  };
  start.x = 0; start.y = 0; start.rot = 0;
  s.board[key(0, 0)] = start;
  log(s, '开局。每人 7 个米宝，起始板块放在中央。');
  log(s, '轮到 ' + cur(s).name + ' 放板块。');
  return s;
}

/* ---------- 旋转与合法位置 ---------- */
function rotEdges(tile, rot) {
  const out = {};
  SIDES.forEach((sd, i) => {
    out[SIDES[(i + rot) % 4]] = tile.edges[sd];
  });
  return out;
}

function fitsAt(s, tile, rot, x, y) {
  const e = rotEdges(tile, rot);
  let touches = 0;
  for (const sd of SIDES) {
    const [dx, dy] = DIRS[sd];
    const nb = s.board[key(x + dx, y + dy)];
    if (!nb) continue;
    touches++;
    const nbE = rotEdges(nb, nb.rot || 0);
    if (nbE[OPP[sd]] !== e[sd]) return null;
  }
  if (!touches) return null;
  return e;
}

function legalSpots(s, tile) {
  const spots = [];
  const occupied = Object.keys(s.board).map(k => k.split(',').map(Number));
  const seen = new Set();
  for (const [x, y] of occupied) {
    for (const sd of SIDES) {
      const [dx, dy] = DIRS[sd];
      const nx = x + dx, ny = y + dy;
      const kk = key(nx, ny);
      if (s.board[kk] || seen.has(kk)) continue;
      seen.add(kk);
      for (let rot = 0; rot < 4; rot++) {
        if (fitsAt(s, tile, rot, nx, ny)) { spots.push({ x: nx, y: ny, rot }); break; }
      }
    }
  }
  return spots;
}

/* ---------- 计分（放置后立即结算受影响的已完成地形） ---------- */
function neighborCount(s, x, y) {
  let n = 0;
  for (const sd of SIDES) {
    const [dx, dy] = DIRS[sd];
    if (s.board[key(x + dx, y + dy)]) n++;
  }
  return n;
}

function scoreMonastery(s, x, y, tile) {
  if (tile.center !== 'monastery') return 0;
  const near = neighborCount(s, x, y);
  if (near < 8) return 0;
  return 9;
}

function action(s, pid, act) {
  if (!s) return { ok: false, error: '这一局起不来' };
  if (s.phase === 'over') return { ok: false, error: '已经结束了' };
  const p = byId(s, pid);
  if (!p) return { ok: false, error: '你不在这一局里' };
  if (cur(s).id !== pid) return { ok: false, error: '还没轮到你' };
  if (!act || !act.type) return { ok: false, error: '不认识的动作' };

  /* 选米宝 */
  if (s.pending) {
    if (act.type === 'skipMeeple') {
      s.pending = null;
      scoreCompleted(s);
      endTurn(s);
      return { ok: true };
    }
    if (act.type === 'meeple') {
      if (act.skip || !act.slot) {
        s.pending = null;
        endTurn(s);
        return { ok: true };
      }
      if (p.meeple <= 0) return { ok: false, error: '你没有米宝了' };
      p.meeple--;
      s.pending.placed.meeple = { owner: p.id, slot: act.slot };
      log(s, p.name + ' 放了一个米宝（' + slotName(act.slot) + '）。');
      scoreCompleted(s);
      s.pending = null;
      endTurn(s);
      return { ok: true };
    }
    return { ok: false, error: '先决定要不要放米宝' };
  }

  if (act.type === 'place') {
    const tile = s.deck[s.deck.length - 1];
    if (!tile) return { ok: false, error: '牌堆空了' };
    const x = Number(act.x), y = Number(act.y), rot = Number(act.rot) || 0;
    const e = fitsAt(s, tile, rot, x, y);
    if (!e) return { ok: false, error: '这里放不了：要么不挨着，要么边不匹配' };

    s.deck.pop();
    tile.x = x; tile.y = y; tile.rot = rot; tile.edgesNow = e;
    s.board[key(x, y)] = tile;
    s.placedCount++;
    log(s, p.name + ' 放了一块板块。');

    const auto = scoreMonastery(s, x, y, tile);
    if (auto && p.meeple >= 0) {
      p.score += auto;
      log(s, p.name + ' 的修道院周围 8 格已满，+9 分。');
    }

    s.pending = { placed: tile, playerId: p.id };
    return { ok: true };
  }

  return { ok: false, error: '不认识的动作' };
}

function slotName(slot) {
  return { city: '城市', road: '道路', monastery: '修道院', field: '农田' }[slot] || slot;
}

function meepleOwner(s, comp) {
  const count = {};
  comp.meeples.forEach(m => { count[m.owner] = (count[m.owner] || 0) + 1; });
  let best = null, bestN = 0, tie = false;
  Object.keys(count).forEach(o => {
    if (count[o] > bestN) { best = o; bestN = count[o]; tie = false; }
    else if (count[o] === bestN) tie = true;
  });
  return tie ? null : best;
}

/* 全盘重算城市/道路的连通分量，返回已完成（无开口）的分量 */
function components(s) {
  const parent = {};
  function find(a) { while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; } return a; }
  function union(a, b) {
    if (!(a in parent)) parent[a] = a;
    if (!(b in parent)) parent[b] = b;
    const ra = find(a), rb = find(b);
    if (ra !== rb) parent[ra] = rb;
  }

  const nodes = [];
  Object.keys(s.board).forEach(k => {
    const t = s.board[k];
    const e = t.edgesNow || rotEdges(t, t.rot || 0);
    const citySides = SIDES.filter(sd => e[sd] === 'city');
    const roadSides = SIDES.filter(sd => e[sd] === 'road');
    citySides.forEach(sd => { const id = k + ':' + sd; parent[id] = parent[id] || id; nodes.push({ id, k, sd, type: 'city', t }); });
    roadSides.forEach(sd => { const id = k + ':' + sd; parent[id] = parent[id] || id; nodes.push({ id, k, sd, type: 'road', t }); });
  });

  /* 同一块牌上同类型边视为同一地形 */
  const byTile = {};
  nodes.forEach(nd => {
    const kk = nd.k + ':' + nd.type;
    (byTile[kk] = byTile[kk] || []).push(nd.id);
  });
  Object.keys(byTile).forEach(kk => {
    const arr = byTile[kk];
    for (let i = 1; i < arr.length; i++) union(arr[0], arr[i]);
  });

  /* 相邻边相连 */
  nodes.forEach(nd => {
    const [x, y] = nd.k.split(',').map(Number);
    const [dx, dy] = DIRS[nd.sd];
    const nk = key(x + dx, y + dy);
    const other = nodes.find(o => o.k === nk && o.sd === OPP[nd.sd] && o.type === nd.type);
    if (other) union(nd.id, other.id);
  });

  /* 汇总 */
  const groups = {};
  nodes.forEach(nd => {
    const r = find(nd.id);
    (groups[r] = groups[r] || { type: nd.type, tiles: new Set(), open: 0, meeples: [], shields: 0 });
    groups[r].tiles.add(nd.k);
    const [x, y] = nd.k.split(',').map(Number);
    const [dx, dy] = DIRS[nd.sd];
    if (!s.board[key(x + dx, y + dy)]) groups[r].open++;
    if (nd.type === 'city' && s.board[nd.k].shield) groups[r].shields = Math.max(groups[r].shields, 1);
  });

  Object.keys(s.board).forEach(k => {
    const t = s.board[k];
    if (!t.meeple) return;
    const e = t.edgesNow || rotEdges(t, t.rot || 0);
    const nd = nodes.find(o => o.k === k && o.type === (t.meeple.slot === 'city' ? 'city' : 'road'));
    if (nd) groups[find(nd.id)].meeples.push({ owner: t.meeple.owner, k });
  });

  return Object.keys(groups).map(k => ({ key: k, ...groups[k] }));
}

function scoreCompleted(s) {
  const comps = components(s);
  comps.forEach(c => {
    if (c.open > 0 || !c.meeples.length) return;
    const owner = meepleOwner(s, c);
    const pts = c.type === 'city'
      ? c.tiles.size * 2 + (c.shields ? 2 : 0)
      : c.tiles.size;
    if (owner) {
      const pl = byId(s, owner);
      pl.score += pts;
      log(s, pl.name + ' 完成一' + (c.type === 'city' ? '座城市' : '段道路') + '（' + c.tiles.size + ' 块），+' + pts + ' 分。');
    }
    /* 收回米宝 */
    c.meeples.forEach(m => {
      const t = s.board[m.k];
      if (t && t.meeple && t.meeple.owner === m.owner) {
        const pl = byId(s, m.owner);
        if (pl) pl.meeple = Math.min(7, pl.meeple + 1);
        t.meeple = null;
      }
    });
  });
}

function resolveScores(s, tile) {
  scoreCompleted(s);
}

function endGameScoring(s) {
  /* 收尾：未完成的地形按每块 1 分算给米宝主人；修道院按 自身+邻居 计分 */
  const comps = components(s);
  comps.forEach(c => {
    if (!c.meeples.length) return;
    const owner = meepleOwner(s, c);
    if (!owner) return;
    const pl = byId(s, owner);
    pl.score += c.tiles.size;
    c.meeples.forEach(m => {
      const t = s.board[m.k];
      if (t && t.meeple && t.meeple.owner === m.owner) { pl.meeple = Math.min(7, pl.meeple + 1); t.meeple = null; }
    });
  });

  Object.keys(s.board).forEach(k => {
    const t = s.board[k];
    if (!t.meeple || t.meeple.slot !== 'monastery') return;
    const [x, y] = k.split(',').map(Number);
    let n = 1;
    for (const sd of SIDES) {
      const [dx, dy] = DIRS[sd];
      if (s.board[(x + dx) + ',' + (y + dy)]) n++;
    }
    const pl = byId(s, t.meeple.owner);
    if (pl) { pl.score += n; pl.meeple = Math.min(7, pl.meeple + 1); }
    t.meeple = null;
  });
}

function endTurn(s) {
  s.turn = (s.turn + 1) % s.players.length;
  s.phase = 'place';
  if (!s.deck.length) {
    endGameScoring(s);
    s.phase = 'over';
    const best = s.players.slice().sort((a, b) => b.score - a.score)[0];
    s.winnerId = best.id;
    log(s, '牌堆用完，' + best.name + ' 以 ' + best.score + ' 分赢下这一局。');
    return;
  }
  log(s, '轮到 ' + cur(s).name + '。');
}

function viewFor(s, pid) {
  if (!s) return null;
  const me = byId(s, pid);
  const next = s.deck[s.deck.length - 1] || null;
  const fmt = t => t ? {
    id: t.id, k: t.k, edges: rotEdges(t, t.rot || 0), center: t.center,
    shield: t.shield || 0, city: t.city, road: t.road
  } : null;

  return {
    kind: 'carcassonne',
    phase: s.phase,
    turnId: cur(s).id,
    isMyTurn: cur(s).id === pid,
    deckCount: s.deck.length,
    nextTile: fmt(next),
    spots: next ? legalSpots(s, next) : [],
    myMeeple: me ? me.meeple : 0,
    myScore: me ? me.score : 0,
    waitingMeeple: s.pending ? s.pending.playerId === pid : false,
    placed: s.pending && s.pending.placed ? { x: s.pending.placed.x, y: s.pending.placed.y } : null,
    board: Object.keys(s.board).map(k => {
      const t = s.board[k];
      return {
        x: t.x, y: t.y, rot: t.rot || 0, center: t.center, shield: t.shield || 0,
        edges: rotEdges(t, t.rot || 0), meeple: t.meeple || null
      };
    }),
    players: s.players.map(p => ({
      id: p.id, name: p.name, isMe: p.id === pid, score: p.score, meeple: p.meeple
    })),
    winnerId: s.winnerId,
    log: s.log.slice(-16)
  };
}

module.exports = { createState, action, viewFor, legalSpots, TILES };
