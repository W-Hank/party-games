/* 卡坦岛 Catan · 基础版引擎
   含：19 格棋盘、初始放置、掷骰产资源、建造（路/村/城）、银行 4:1、强盗、最长路
   含：发展卡（25 张，每回合限购 1）、港口 3:1/2:1、最大军队、玩家打包交易 */

const TERRAIN = {
  wood: { name: '木材', res: 'wood' },
  brick: { name: '砖', res: 'brick' },
  sheep: { name: '羊毛', res: 'sheep' },
  wheat: { name: '麦子', res: 'wheat' },
  ore: { name: '矿石', res: 'ore' },
  desert: { name: '沙漠', res: null }
};

const RES = ['wood', 'brick', 'sheep', 'wheat', 'ore'];
const RES_NAME = { wood: '木', brick: '砖', sheep: '羊', wheat: '麦', ore: '矿' };

const COST = {
  road: { wood: 1, brick: 1 },
  settle: { wood: 1, brick: 1, sheep: 1, wheat: 1 },
  city: { wheat: 2, ore: 3 }
};

function key(x, y) { return Math.round(x * 100) + '_' + Math.round(y * 100); }

/* 19 格六边形棋盘 */
function buildBoard() {
  const hexes = [];
  for (let q = -2; q <= 2; q++) {
    for (let r = -2; r <= 2; r++) {
      if (Math.abs(q + r) > 2) continue;
      hexes.push({ q, r, x: Math.sqrt(3) * (q + r / 2), y: 1.5 * r });
    }
  }

  const verts = new Map();
  const edges = new Map();
  const hexList = [];

  hexes.forEach((h, hi) => {
    const corners = [];
    for (let k = 0; k < 6; k++) {
      const a = Math.PI / 180 * (60 * k + 30);
      const vx = h.x + Math.cos(a);
      const vy = h.y + Math.sin(a);
      const vk = key(vx, vy);
      if (!verts.has(vk)) verts.set(vk, { id: vk, x: vx, y: vy, hexes: [], edges: [] });
      const v = verts.get(vk);
      if (v.hexes.indexOf(hi) < 0) v.hexes.push(hi);
      corners.push(vk);
    }
    for (let k = 0; k < 6; k++) {
      const a = corners[k], b = corners[(k + 1) % 6];
      const ek = [a, b].sort().join('|');
      if (!edges.has(ek)) edges.set(ek, { id: ek, a: [a, b].sort()[0], b: [a, b].sort()[1], hexes: [], owner: null });
      const e = edges.get(ek);
      if (e.hexes.indexOf(hi) < 0) e.hexes.push(hi);
      [a, b].forEach(vk => {
        const v = verts.get(vk);
        if (v.edges.indexOf(ek) < 0) v.edges.push(ek);
      });
    }
    hexList.push({ i: hi, q: h.q, r: h.r, x: h.x, y: h.y, verts: corners, terrain: null, num: null, robber: false });
  });

  return { hexes: hexList, verts: Array.from(verts.values()), edges: Array.from(edges.values()) };
}

function buildDevDeck() {
  const d = [];
  for (let i = 0; i < 14; i++) d.push({ t: 'knight' });
  for (let i = 0; i < 5; i++) d.push({ t: 'vp' });
  for (let i = 0; i < 2; i++) d.push({ t: 'road' });
  for (let i = 0; i < 2; i++) d.push({ t: 'plenty' });
  for (let i = 0; i < 2; i++) d.push({ t: 'monopoly' });
  return shuffle(d);
}

function addPorts(board) {
  /* 外圈的边 = 只挨着一个格子的边，按角度均匀挑 9 个当港口 */
  const outer = board.edges
    .map(e => {
      if (e.hexes.length !== 1) return null;
      const va = board.verts.find(v => v.id === e.a);
      const vb = board.verts.find(v => v.id === e.b);
      if (!va || !vb) return null;
      return { e, ang: Math.atan2((va.y + vb.y) / 2, (va.x + vb.x) / 2) };
    })
    .filter(Boolean)
    .sort((x, y) => x.ang - y.ang);

  const kinds = ['any', 'any', 'any', 'any', 'wood', 'brick', 'sheep', 'wheat', 'ore'];
  const ports = [];
  for (let i = 0; i < 9; i++) {
    const pick = outer[Math.round(i * (outer.length - 1) / 8)];
    if (!pick) continue;
    const kind = kinds[i];
    ports.push({
      edge: pick.e.id,
      verts: [pick.e.a, pick.e.b],
      kind,
      ratio: kind === 'any' ? 3 : 2,
      x: (board.verts.find(v => v.id === pick.e.a).x + board.verts.find(v => v.id === pick.e.b).x) / 2,
      y: (board.verts.find(v => v.id === pick.e.a).y + board.verts.find(v => v.id === pick.e.b).y) / 2
    });
  }
  return ports;
}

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
  if (n < 3 || n > 4) return null;
  const board = buildBoard();

  const terrains = shuffle(['wood', 'wood', 'wood', 'wood', 'brick', 'brick', 'brick',
    'sheep', 'sheep', 'sheep', 'sheep', 'wheat', 'wheat', 'wheat', 'wheat',
    'ore', 'ore', 'ore', 'desert']);
  const nums = shuffle([2, 3, 3, 4, 4, 5, 5, 6, 6, 8, 8, 9, 9, 10, 10, 11, 11, 12]);

  let ni = 0;
  board.hexes.forEach((h, i) => {
    h.terrain = terrains[i];
    if (h.terrain !== 'desert') { h.num = nums[ni++]; }
    else h.robber = true;
  });

  const s = {
    kind: 'catan',
    board,
    players: players.map((p, i) => ({
      id: p.id, name: p.name, seat: i,
      res: { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 0 },
      build: { settle: [], city: [], road: [] },
      dev: [],
      knights: 0,
      bonusVP: 0,
      vp: 0
    })),
    phase: 'setup',
    setupQueue: [],
    setupStep: 0,
    turn: 0,
    dice: null,
    robberHex: board.hexes.find(h => h.robber).i,
    longestRoad: { owner: null, len: 0 },
    largestArmy: { owner: null, count: 0 },
    devDeck: buildDevDeck(),
    ports: addPorts(board),
    freeRoads: 0,
    devBoughtTurn: null,
    pick: null,
    trade: null,
    turnNo: 0,
    winner: null,
    log: []
  };

  /* 初始放置顺序：正着来一遍，倒着再来一遍 */
  const order = players.map((_, i) => i);
  s.setupQueue = order.concat(order.slice().reverse());
  s.setupStep = 0;
  s.turn = s.setupQueue[0];

  log(s, n + ' 人局开始。初始放置：每人两村两路，按顺序来。');
  log(s, '轮到 ' + s.players[s.turn].name + ' 放第一个村庄。');
  return s;
}

function byId(s, id) { return s.players.find(p => p.id === id); }
function cur(s) { return s.players[s.turn]; }
function vertexOf(s, vid) { return s.board.verts.find(v => v.id === vid); }
function edgeOf(s, eid) { return s.board.edges.find(e => e.id === eid); }

function resFor(s, p) {
  return RES.map(r => RES_NAME[r] + p.res[r]).join(' ');
}

function bankRatio(s, p, res) {
  let best = 4;
  (s.ports || []).forEach(port => {
    const owns = port.verts.some(vid => ownerSettle(s, vid) === p || ownerCity(s, vid) === p);
    if (!owns) return;
    if (port.kind === 'any') best = Math.min(best, port.ratio);
    else if (port.kind === res) best = Math.min(best, port.ratio);
  });
  return best;
}

function canAfford(p, cost) {
  return Object.keys(cost).every(r => p.res[r] >= cost[r]);
}

function pay(p, cost) {
  Object.keys(cost).forEach(r => { p.res[r] -= cost[r]; });
}

function neighborsOfVertex(s, vid) {
  const v = vertexOf(s, vid);
  if (!v) return [];
  return v.edges.map(eid => {
    const e = edgeOf(s, eid);
    return e.a === vid ? e.b : e.a;
  });
}

/* 村庄能不能放：距离规则 + 空位 */
function canPlaceSettle(s, p, vid, needRoad) {
  const v = vertexOf(s, vid);
  if (!v) return { ok: false, error: '没有这个点' };
  if (s.board.verts.some(x => x.id === vid && ownerSettle(s, vid))) return { ok: false, error: '这里已经有村庄' };
  const nb = neighborsOfVertex(s, vid);
  if (nb.some(x => ownerSettle(s, x) || ownerCity(s, x))) return { ok: false, error: '离别的村庄太近' };
  if (needRoad) {
    const hasRoad = v.edges.some(eid => edgeOf(s, eid).owner === p.id);
    if (!hasRoad) return { ok: false, error: '必须挨着自己的路' };
  }
  return { ok: true };
}

function ownerSettle(s, vid) {
  for (const p of s.players) if (p.build.settle.indexOf(vid) >= 0) return p;
  return null;
}
function ownerCity(s, vid) {
  for (const p of s.players) if (p.build.city.indexOf(vid) >= 0) return p;
  return null;
}

function addVP(p) {
  const settle = p.build.settle.filter(v => p.build.city.indexOf(v) < 0).length;
  p.vp = settle + p.build.city.length * 2 + (p.bonusVP || 0);
}

function longestRoadLen(s, pid) {
  const mine = s.board.edges.filter(e => e.owner === pid);
  if (!mine.length) return 0;

  const adj = {};
  mine.forEach(e => {
    (adj[e.a] = adj[e.a] || []).push({ to: e.b, id: e.id });
    (adj[e.b] = adj[e.b] || []).push({ to: e.a, id: e.id });
  });

  /* 对手的村庄或城市会截断这条路：能走到它，但不能穿过去 */
  const blocked = (vid) => {
    const other = ownerCity(s, vid) || ownerSettle(s, vid);
    return !!(other && other.id !== pid);
  };

  let best = 0;
  const used = new Set();

  function dfs(v, len) {
    if (len > best) best = len;
    if (blocked(v)) return;
    (adj[v] || []).forEach(step => {
      if (used.has(step.id)) return;
      used.add(step.id);
      dfs(step.to, len + 1);
      used.delete(step.id);
    });
  }

  Object.keys(adj).forEach(v => dfs(v, 0));
  return best;
}

function action(s, pid, act) {
  if (!s) return { ok: false, error: '这一局起不来' };
  if (s.phase === 'over') return { ok: false, error: '已经结束了' };
  const me = byId(s, pid);
  if (!me) return { ok: false, error: '你不在这一局里' };

  /* 交易：谁都可以接单，不受回合限制 */
  if (act.type === 'cancelTrade') {
    if (!s.trade) return { ok: false, error: '没有进行中的交易' };
    if (s.trade.fromId !== me.id) return { ok: false, error: '这单不是你发的' };
    log(s, me.name + ' 撤回了交易。');
    s.trade = null;
    return { ok: true };
  }

  if (act.type === 'acceptTrade') {
    if (!s.trade) return { ok: false, error: '没有进行中的交易' };
    const t = s.trade;
    if (t.fromId === me.id) return { ok: false, error: '不能接受自己的交易' };
    const from = s.players.find(x => x.id === t.fromId);
    const gk = Object.keys(t.give), tk = Object.keys(t.get);

    if (!from || gk.some(r => from.res[r] < t.give[r])) {
      s.trade = null;
      return { ok: false, error: '对方资源不够了，交易取消' };
    }
    const short = tk.find(r => me.res[r] < t.get[r]);
    if (short) return { ok: false, error: '你的' + RES_NAME[short] + '不够' };

    gk.forEach(r => { from.res[r] -= t.give[r]; me.res[r] += t.give[r]; });
    tk.forEach(r => { me.res[r] -= t.get[r]; from.res[r] += t.get[r]; });

    const fmt = (o) => Object.keys(o).map(r => o[r] + RES_NAME[r]).join('+');
    log(s, me.name + ' 接受了交易：' + fmt(t.give) + ' ↔ ' + fmt(t.get) + '。');
    s.trade = null;
    return { ok: true };
  }

  if (!act || !act.type) return { ok: false, error: '不认识的动作' };

  /* ---------- 初始放置 ---------- */
  if (s.phase === 'setup') {
    if (s.turn !== me.seat) return { ok: false, error: '还没轮到你' };
    const v = vertexOf(s, act.vid);
    if (!v) return { ok: false, error: '选一个交叉点' };

    const free = s.setupStep < s.players.length * 2 && me.build.road.length === 0 ? true : false;
    const chk = canPlaceSettle(s, me, act.vid, false);
    if (!chk.ok) return chk;

    me.build.settle.push(act.vid);
    addVP(me);
    log(s, me.name + ' 放了一个村庄。');

    /* 给初始资源（第二个村庄才给） */
    if (s.setupQueue.slice(0, s.setupStep).filter(x => x === me.seat).length >= 1) {
      const hexIdx = v.hexes;
      hexIdx.forEach(hi => {
        const h = s.board.hexes[hi];
        if (h.terrain !== 'desert' && h.terrain) me.res[TERRAIN[h.terrain].res]++;
      });
    }

    s.phase = 'setupRoad';
    return { ok: true };
  }

  if (s.phase === 'setupRoad') {
    if (s.turn !== me.seat) return { ok: false, error: '还没轮到你' };
    const e = edgeOf(s, act.eid);
    if (!e) return { ok: false, error: '选一条边' };
    if (e.owner) return { ok: false, error: '这条路已经有人了' };
    const myVerts = me.build.settle.concat(me.build.city);
    if (myVerts.indexOf(e.a) < 0 && myVerts.indexOf(e.b) < 0) return { ok: false, error: '必须接自己的村庄' };

    e.owner = me.id;
    me.build.road.push(e.id);
    log(s, me.name + ' 放了一条路。');

    s.setupStep++;
    if (s.setupStep >= s.setupQueue.length) {
      s.phase = 'roll';
      s.turn = 0;
      log(s, '初始放置完成。轮到 ' + cur(s).name + ' 掷骰子。');
    } else {
      s.turn = s.setupQueue[s.setupStep];
      s.phase = 'setup';
      log(s, '轮到 ' + cur(s).name + ' 放村庄。');
    }
    return { ok: true };
  }

  /* ---------- 正式回合 ---------- */
  if (s.turn !== me.seat) return { ok: false, error: '还没轮到你' };

  /* 丰收到手后逐张挑资源 */
  if (s.pick && s.pick.who === me.id) {
    if (act.type !== 'pickRes') return { ok: false, error: '先把丰收的 2 张资源挑完' };
    if (RES.indexOf(act.res) < 0) return { ok: false, error: '选一种资源' };
    me.res[act.res]++;
    s.pick.n--;
    if (s.pick.n <= 0) { s.pick = null; log(s, me.name + ' 用丰收拿了 2 张资源。'); }
    return { ok: true };
  }

  if (act.type === 'buyDev') {
    if (s.phase !== 'act') return { ok: false, error: '现在不能买卡' };
    if (s.devBoughtTurn === me.id + ':' + s.turnNo) return { ok: false, error: '这一回合已经买过一张了' };
    if (!s.devDeck.length) return { ok: false, error: '发展卡已经摸完了' };
    if (!canAfford(me, { sheep: 1, wheat: 1, ore: 1 })) return { ok: false, error: '资源不够（羊1 麦1 矿1）' };
    pay(me, { sheep: 1, wheat: 1, ore: 1 });
    const card = s.devDeck.pop();
    card.born = s.turnNo;
    me.dev.push(card);
    s.devBoughtTurn = me.id + ':' + s.turnNo;
    log(s, me.name + ' 买了一张发展卡。');
    return { ok: true };
  }

  if (act.type === 'playDev') {
    if (s.phase !== 'act') return { ok: false, error: '现在不能出发展卡' };
    const idx = me.dev.findIndex(c => c.t === act.kind && c.born !== s.turnNo);
    if (idx < 0) return { ok: false, error: '这张卡现在用不了（刚买的要等下一回合）' };
    const card = me.dev.splice(idx, 1)[0];

    if (card.t === 'knight') {
      me.knights++;
      s.phase = 'robber';
      log(s, me.name + ' 打出骑士，移动强盗。');
      checkLargestArmy(s);
      return { ok: true };
    }

    if (card.t === 'vp') {
      me.bonusVP = (me.bonusVP || 0) + 1;
      me.vp += 1;
      log(s, me.name + ' 用了一张胜利点卡。');
      checkWin(s);
      return { ok: true };
    }

    if (card.t === 'road') {
      s.freeRoads = 2;
      log(s, me.name + ' 打出「修路」，可以免费修两条路。');
      return { ok: true };
    }

    if (card.t === 'plenty') {
      s.pick = { who: me.id, n: 2 };
      log(s, me.name + ' 打出「丰收」，选两张资源。');
      return { ok: true };
    }

    if (card.t === 'monopoly') {
      if (RES.indexOf(act.res) < 0) {
        me.dev.push(card);
        return { ok: false, error: '垄断要指定一种资源' };
      }
      let total = 0;
      s.players.forEach(o => {
        if (o.id === me.id) return;
        total += o.res[act.res];
        me.res[act.res] += o.res[act.res];
        o.res[act.res] = 0;
      });
      log(s, me.name + ' 打出「垄断」，收走全部' + RES_NAME[act.res] + '（' + total + ' 张）。');
      return { ok: true };
    }

    return { ok: false, error: '不认识的发展卡' };
  }

  if (act.type === 'roll') {
    if (s.phase !== 'roll') return { ok: false, error: '现在不用掷骰子' };
    const d1 = 1 + Math.floor(Math.random() * 6);
    const d2 = 1 + Math.floor(Math.random() * 6);
    const sum = d1 + d2;
    s.dice = [d1, d2];
    log(s, me.name + ' 掷出 ' + d1 + '+' + d2 + '=' + sum + '。');

    if (sum === 7) {
      s.phase = 'robber';
      log(s, '掷出 7：手牌超过 7 张的要弃一半，然后移动强盗。');
      return { ok: true };
    }

    /* 产资源 */
    const gain = {};
    s.players.forEach(p => { gain[p.id] = { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 0 }; });
    s.board.hexes.forEach(h => {
      if (h.num !== sum || h.robber) return;
      const res = TERRAIN[h.terrain].res;
      if (!res) return;
      h.verts.forEach(vid => {
        const sp = ownerSettle(s, vid);
        const cp = ownerCity(s, vid);
        if (cp) gain[cp.id][res] += 2;
        else if (sp) gain[sp.id][res] += 1;
      });
    });
    Object.keys(gain).forEach(id => {
      const p = byId(s, id);
      RES.forEach(r => { p.res[r] += gain[id][r]; });
      const line = RES.filter(r => gain[id][r]).map(r => RES_NAME[r] + '+' + gain[id][r]).join(' ');
      if (line) log(s, p.name + ' 得到 ' + line + '。');
    });

    s.phase = 'act';
    return { ok: true };
  }

  if (act.type === 'moveRobber') {
    if (s.phase !== 'robber') return { ok: false, error: '现在不是移动强盗的时候' };
    const h = s.board.hexes[Number(act.hex)];
    if (!h) return { ok: false, error: '选一格' };
    if (h.robber) return { ok: false, error: '强盗已经在这' };
    s.board.hexes.forEach(x => { x.robber = false; });
    h.robber = true;
    s.robberHex = h.i;

    const victims = [];
    h.verts.forEach(vid => {
      const sp = ownerSettle(s, vid) || ownerCity(s, vid);
      if (sp && sp.id !== me.id && victims.indexOf(sp.id) < 0) victims.push(sp.id);
    });
    let stealLine = '这格附近没人可抢。';
    if (victims.length) {
      const vid = victims[Math.floor(Math.random() * victims.length)];
      const v = byId(s, vid);
      const pool = [];
      RES.forEach(r => { for (let i = 0; i < v.res[r]; i++) pool.push(r); });
      if (pool.length) {
        const r = pool[Math.floor(Math.random() * pool.length)];
        v.res[r]--;
        me.res[r]++;
        stealLine = '从 ' + v.name + ' 手里抽走一张。';
      }
    }
    log(s, me.name + ' 移动了强盗。' + stealLine);
    s.phase = 'act';
    return { ok: true };
  }

  if (act.type === 'build') {
    if (s.phase !== 'act') return { ok: false, error: '现在不能建造' };
    const what = act.what;

    if (what === 'road') {
      const e = edgeOf(s, act.eid);
      if (!e) return { ok: false, error: '选一条边' };
      if (e.owner) return { ok: false, error: '这条路已经有人了' };
      const mine = me.build.settle.concat(me.build.city);
      const throughRoad = s.board.edges.some(x => x.owner === me.id && (x.a === e.a || x.a === e.b || x.b === e.a || x.b === e.b));
      if (mine.indexOf(e.a) < 0 && mine.indexOf(e.b) < 0 && !throughRoad) return { ok: false, error: '必须接自己的路或村庄' };
      if (s.freeRoads > 0) {
        s.freeRoads--;
      } else {
        if (!canAfford(me, COST.road)) return { ok: false, error: '资源不够（木1 砖1）' };
        pay(me, COST.road);
      }
      e.owner = me.id;
      me.build.road.push(e.id);
      log(s, me.name + ' 建了一条路。');
      checkLongest(s);
      return { ok: true };
    }

    if (what === 'settle') {
      const chk = canPlaceSettle(s, me, act.vid, true);
      if (!chk.ok) return chk;
      if (!canAfford(me, COST.settle)) return { ok: false, error: '资源不够（木1 砖1 羊1 麦1）' };
      pay(me, COST.settle);
      me.build.settle.push(act.vid);
      addVP(me);
      log(s, me.name + ' 建了一个村庄。');
      checkWin(s);
      return { ok: true };
    }

    if (what === 'city') {
      const idx = me.build.settle.indexOf(act.vid);
      if (idx < 0) return { ok: false, error: '只能升级自己的村庄' };
      if (!canAfford(me, COST.city)) return { ok: false, error: '资源不够（麦2 矿3）' };
      pay(me, COST.city);
      me.build.settle.splice(idx, 1);
      me.build.city.push(act.vid);
      addVP(me);
      log(s, me.name + ' 把村庄升级成城市。');
      checkWin(s);
      return { ok: true };
    }

    return { ok: false, error: '不认识的建筑' };
  }

  if (act.type === 'offerTrade') {
    if (s.phase !== 'act') return { ok: false, error: '现在不能发起交易' };

    const clean = (obj) => {
      const out = {};
      if (!obj || typeof obj !== 'object') return out;
      RES.forEach(r => {
        const n = Math.floor(Number(obj[r]) || 0);
        if (n > 0) out[r] = Math.min(5, n);
      });
      return out;
    };
    const give = clean(act.give);
    const get = clean(act.get);
    const gk = Object.keys(give), tk = Object.keys(get);
    if (!gk.length || !tk.length) return { ok: false, error: '两边都要选资源' };
    if (gk.length > 3 || tk.length > 3) return { ok: false, error: '一边最多 3 种资源' };
    if (gk.some(r => get[r])) return { ok: false, error: '同一种资源不能两边都要' };
    if (gk.some(r => me.res[r] < give[r])) {
      const bad = gk.find(r => me.res[r] < give[r]);
      return { ok: false, error: '你手里的' + RES_NAME[bad] + '不够' };
    }

    s.trade = { fromId: me.id, fromName: me.name, give, get };
    const fmt = (o) => Object.keys(o).map(r => o[r] + RES_NAME[r]).join('+');
    log(s, me.name + ' 发起交易：' + fmt(give) + ' 换 ' + fmt(get) + '。');
    return { ok: true };
  }

  if (act.type === 'tradeBank') {
    if (s.phase !== 'act') return { ok: false, error: '现在不能交易' };
    const give = act.give, get = act.get;
    if (RES.indexOf(give) < 0 || RES.indexOf(get) < 0 || give === get) return { ok: false, error: '选两种不同资源' };
    const ratio = bankRatio(s, me, give);
    if (me.res[give] < ratio) return { ok: false, error: '要 ' + ratio + ' 张' + RES_NAME[give] + ' 才能换 1 张' };
    me.res[give] -= ratio;
    me.res[get] += 1;
    log(s, me.name + ' 用 ' + ratio + ' 张' + RES_NAME[give] + ' 换了 1 张' + RES_NAME[get] + '。');
    return { ok: true };
  }

  if (act.type === 'endTurn') {
    if (s.phase !== 'act') return { ok: false, error: '现在不能结束回合' };
    s.freeRoads = 0;
    s.pick = null;
    s.trade = null;
    s.turnNo++;
    s.dice = null;
    s.turn = (s.turn + 1) % s.players.length;
    s.phase = 'roll';
    log(s, '轮到 ' + cur(s).name + ' 掷骰子。');
    return { ok: true };
  }

  return { ok: false, error: '不认识的动作' };
}

function checkLongest(s) {
  let best = null, bestLen = 0;
  s.players.forEach(p => {
    const len = longestRoadLen(s, p.id);
    if (len >= 5 && len > bestLen) { best = p; bestLen = len; }
  });
  const prev = s.longestRoad.owner;
  if (best && best.id !== prev) {
    s.longestRoad = { owner: best.id, len: bestLen };
    log(s, best.name + ' 拿到最长路（' + bestLen + ' 段），+2 分。');
    recalcVP(s);
  }
}

function checkLargestArmy(s) {
  let best = null, bestN = 0;
  s.players.forEach(p => {
    if (p.knights >= 3 && p.knights > bestN) { best = p; bestN = p.knights; }
  });
  if (best && best.id !== s.largestArmy.owner) {
    s.largestArmy = { owner: best.id, count: bestN };
    log(s, best.name + ' 拿到最大军队（' + bestN + ' 个骑士），+2 分。');
    recalcVP(s);
  }
}

function recalcVP(s) {
  s.players.forEach(p => addVP(p));
  const lr = s.players.find(p => p.id === s.longestRoad.owner);
  if (lr) lr.vp += 2;
  const la = s.players.find(p => p.id === s.largestArmy.owner);
  if (la) la.vp += 2;
  checkWin(s);
}

function checkWin(s) {
  const w = s.players.find(p => p.vp >= 10);
  if (w) {
    s.phase = 'over';
    s.winner = w.id;
    log(s, w.name + ' 到 10 分，赢下这一局。');
  }
}

function viewFor(s, pid) {
  if (!s) return null;
  const me = byId(s, pid);
  const over = s.phase === 'over';
  return {
    kind: 'catan',
    phase: s.phase,
    turnId: cur(s) ? cur(s).id : null,
    isMyTurn: !!(me && cur(s) && cur(s).id === me.id),
    dice: s.dice,
    robberHex: s.robberHex,
    myRes: me ? me.res : null,
    myBuild: me ? me.build : null,
    myVP: me ? me.vp : 0,
    myDev: me ? me.dev.map(c => c.t) : [],
    largestArmy: s.largestArmy,
    freeRoads: s.freeRoads,
    ports: (s.ports || []).map(pt => ({
      x: pt.x, y: pt.y, kind: pt.kind, ratio: pt.ratio,
      mine: pt.verts.some(vid => ownerSettle(s, vid) ? ownerSettle(s, vid).id === pid : (ownerCity(s, vid) ? ownerCity(s, vid).id === pid : false))
    })),
    myRatios: me ? RES.reduce((acc, r) => { acc[r] = bankRatio(s, me, r); return acc; }, {}) : null,
    trade: s.trade ? {
      fromId: s.trade.fromId, fromName: s.trade.fromName,
      give: s.trade.give, get: s.trade.get,
      giveText: Object.keys(s.trade.give).map(r => s.trade.give[r] + RES_NAME[r]).join('+'),
      getText: Object.keys(s.trade.get).map(r => s.trade.get[r] + RES_NAME[r]).join('+'),
      mine: s.trade.fromId === pid
    } : null,
    pick: s.pick ? { mine: s.pick.who === pid, n: s.pick.n } : null,
    longestRoad: s.longestRoad,
    winner: s.winner,
    setupHint: s.phase === 'setup' ? '放村庄' : s.phase === 'setupRoad' ? '放路' : null,
    players: s.players.map(p => ({
      id: p.id, name: p.name, isMe: p.id === pid, vp: p.vp,
      cards: RES.reduce((a, r) => a + p.res[r], 0),
      devCount: p.dev.length,
      knights: p.knights,
      settle: p.build.settle.length, city: p.build.city.length, road: p.build.road.length
    })),
    board: {
      hexes: s.board.hexes.map(h => ({
        i: h.i, x: h.x, y: h.y, terrain: h.terrain, num: h.num, robber: h.robber
      })),
      verts: s.board.verts.map(v => {
        const sp = ownerSettle(s, v.id);
        const cp = ownerCity(s, v.id);
        return { id: v.id, x: v.x, y: v.y, owner: cp ? cp.id : sp ? sp.id : null, city: !!cp };
      }),
      edges: s.board.edges.map(e => {
        const va = s.board.verts.find(v => v.id === e.a);
        const vb = s.board.verts.find(v => v.id === e.b);
        return { id: e.id, a: e.a, b: e.b, owner: e.owner,
          x1: va ? va.x : 0, y1: va ? va.y : 0, x2: vb ? vb.x : 0, y2: vb ? vb.y : 0 };
      })
    },
    log: s.log.slice(-16)
  };
}

module.exports = { createState, action, viewFor, RES, RES_NAME, COST, TERRAIN, longestRoadLen, checkLongest };
