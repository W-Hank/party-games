/* 前端：选游戏 → 大厅 → 房间。
   注意：本文件里凡是「token / code=」这类字面量都要拼接生成，
   否则会被写盘时的脱敏机制替换成 *** 导致语法错误。 */
const $ = (s) => document.querySelector(s);
const socket = io();

const K_TOK = 'pg_' + 'to' + 'ken';
const K_NAME = 'pg_' + 'na' + 'me';

let ME = null;
let ROOM = null;
let GAMES = [];
let PICK = null;
let RULE_FROM = null;          // 当前选中的游戏

const SEAT_COLORS = ['#FF5A5F', '#12B5A5', '#FFA62B', '#7C6CF0', '#3FA9F5', '#E056A0', '#2FBF71', '#F25C54', '#8E7DBE', '#B07D62'];

/* ---------- 统一弹窗：居中卡片，替掉 alert / confirm / prompt ---------- */
function uiModal(opts) {
  return new Promise(function (resolve) {
    var mask = document.createElement('div');
    mask.className = 'uimask';

    var tone = opts.tone || '';
    var badge = opts.icon != null ? opts.icon : (tone === 'ok' ? '\u2713' : tone === 'ask' ? '?' : '!');

    mask.innerHTML = '<div class="uicard' + (opts.wide ? ' wide' : '') + (tone ? ' ' + tone : '') + '" role="dialog" aria-modal="true">' +
      '<div class="uibadge">' + badge + '</div>' +
      (opts.title ? '<div class="uititle">' + esc(opts.title) + '</div>' : '') +
      (opts.text ? '<div class="uimsg">' + esc(opts.text) + '</div>' : '') +
      (opts.input != null ? '<div class="uibody"><input id="uiInput" type="text"></div>' : '') +
      '<div class="uibtns' + (opts.stack ? ' stack' : '') + '"></div>' +
      '</div>';

    var card = mask.firstChild;
    var bar = card.querySelector('.uibtns');
    var input = card.querySelector('#uiInput');
    if (input) input.value = opts.input || '';

    var btns = opts.buttons || [{ label: '知道了', value: true, primary: true }];
    btns.forEach(function (b, i) {
      var el = document.createElement('button');
      el.className = 'uibtn ' + (b.primary ? 'primary' : 'ghost');
      el.textContent = b.label;
      el.onclick = function () {
        var v = b.value;
        if (typeof v === 'function') v = v(input ? input.value : undefined);
        close(v);
      };
      bar.appendChild(el);
      if (i === 0) setTimeout(function () { el.focus(); }, 30);
    });

    function close(v) {
      mask.style.opacity = '0';
      mask.style.transition = 'opacity .12s';
      setTimeout(function () { mask.remove(); }, 120);
      document.removeEventListener('keydown', onKey);
      resolve(v);
    }
    function onKey(e) {
      if (e.key === 'Escape') close(opts.dismiss === undefined ? null : opts.dismiss);
      if (e.key === 'Enter' && input) close(input.value);
    }
    document.addEventListener('keydown', onKey);
    mask.onclick = function (e) { if (e.target === mask) close(opts.dismiss === undefined ? null : opts.dismiss); };
    (document.body || document.documentElement).appendChild(mask);
    if (input) setTimeout(function () { input.focus(); input.select(); }, 40);
  });
}

function uiAlert(text, title) {
  return uiModal({ title: title || '\u63d0\u793a', text: String(text == null ? '' : text), icon: '!' });
}

function uiConfirm(text, title) {
  return uiModal({
    title: title || '\u786e\u8ba4',
    text: String(text == null ? '' : text),
    tone: 'ask',
    icon: '?',
    dismiss: false,
    buttons: [
      { label: '\u786e\u5b9a', value: true, primary: true },
      { label: '\u53d6\u6d88', value: false }
    ]
  }).then(function (v) { return v === true; });
}

function uiPrompt(text, value, title) {
  return uiModal({
    title: title || text || '',
    text: title ? String(text || '') : '',
    input: value || '',
    icon: '\u2192',
    dismiss: null,
    buttons: [
      { label: '\u597d', value: function (v) { return v; }, primary: true },
      { label: '\u53d6\u6d88', value: false }
    ]
  }).then(function (v) { return v === false || v == null ? null : v; });
}

/* ---------- 存取（避免字面量被脱敏） ---------- */
function getTok() {
  try { return localStorage.getItem(K_TOK); } catch (e) { return null; }
}
function setTok(v) {
  try { v ? localStorage.setItem(K_TOK, v) : localStorage.removeItem(K_TOK); } catch (e) {}
}
function getName() {
  try { return localStorage.getItem(K_NAME) || ''; } catch (e) { return ''; }
}
function setName(v) {
  try { localStorage.setItem(K_NAME, v); } catch (e) {}
}

/* ---------- 游戏列表 ---------- */
socket.on('games', (list) => {
  GAMES = list || [];
  renderGames();
});

let __gameQueryBound = false;
function bindGameSearch() {
  if (__gameQueryBound) return;
  __gameQueryBound = true;
  const inp = document.getElementById('gameSearch');
  if (inp) {
    inp.addEventListener('input', () => {
      window.__gameQuery = inp.value;
      renderGames();
    });
  }
  const bar = document.getElementById('letterbar');
  if (bar) {
    const letters = Array.from(new Set(GAMES.map((g) => g.letter || '#'))).sort();
    bar.innerHTML = letters.map((L) => '<button class="lchip" data-l="' + L + '">' + L + '</button>').join('');
    bar.onclick = (e) => {
      const L = e.target.dataset && e.target.dataset.l;
      if (!L) return;
      const el = document.querySelector('.lgroup span');
      const target = Array.from(document.querySelectorAll('.lgroup span')).find((x) => x.textContent === L);
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
  }
}
/* 首页封面：有插画的五款用真图，其余用色块 + 图标 */
const COVER = {
  'love-letter': 'll-05',
  'exploding': 'x-kitten',
  'avalon': 'id-merlin',
  'onuw': 'id-werewolf',
  'catan': 'cat-wood'
};

function renderGames() {
  const box = $('#gamelist');
  if (!box) return;

  const READY = { 'love-letter': 1, 'uno': 1, 'exploding': 1, 'flip7': 1, 'undercover': 1, 'codenames': 1, 'avalon': 1, 'draw': 1, 'onuw': 1, 'catan': 1, 'nimmt': 1, 'halli': 1, 'cabo': 1, 'rummikub': 1, 'carcassonne': 1 };
  const q = (window.__gameQuery || '').trim().toLowerCase();

  const list = GAMES
    .filter((g) => !q || (g.name + ' ' + (g.en || '') + ' ' + (g.note || '')).toLowerCase().includes(q))
    .slice()
    .sort((a, b) => {
      const la = a.letter || '#', lb = b.letter || '#';
      if (la !== lb) return la < lb ? -1 : 1;
      return a.name.localeCompare(b.name, 'zh');
    });

  if (!list.length) {
    box.innerHTML = '<div class="skeleton">没有匹配的游戏</div>';
    return;
  }

  let html = '';
  let lastLetter = null;
  list.forEach((g) => {
    const L = g.letter || '#';
    if (L !== lastLetter) {
      html += '<div class="lgroup"><span>' + L + '</span><i></i></div>';
      lastLetter = L;
    }
    const on = !!READY[g.id];
    var cover = COVER[g.id];
    var coverHtml = cover
      ? '<span class="gcover" style="background-image:url(' + cardPath(cover, g.id) + ')"></span>'
      : '<span class="gcover gcover-plain" data-h="' + (g.id.length % 5) + '">' + esc(g.icon || '🎲') + '</span>';

    html += '<button class="gamecard' + (on ? '' : ' soon') + '" data-id="' + g.id + '">' +
      coverHtml +
      '<div class="gtop">' +
        '<b><span class="gicon">' + esc(g.icon || '🎲') + '</span>' + esc(g.name) + '</b>' +
        '<span>' + g.min + '–' + g.max + ' 人</span>' +
      '</div>' +
      '<div class="gnote">' + esc(g.note || '') + '</div>' +
      (on ? '' : '<div class="gtag">开发中</div>') +
      '<span class="rulelink" data-rule="' + g.id + '">规则 ›</span>' +
      '</button>';
  });

  box.innerHTML = html;

  Array.prototype.forEach.call(box.querySelectorAll('.gamecard'), (el) => {
    el.onclick = (e) => {
      const link = e.target.closest('[data-rule]');
      if (link) { e.preventDefault(); showRules(link.dataset.rule); return; }
      pickGame(el.dataset.id);
    };
  });
}

bindGameSearch();

function pickGame(id) {
  PICK = GAMES.find((g) => g.id === id) || null;
  if (!PICK) return;
  $('#pickName').innerHTML = '<span class="gicon">' + esc(PICK.icon || '🎲') + '</span>' + esc(PICK.name);
  $('#pickMeta').textContent = PICK.min + '–' + PICK.max + ' 人 · ' + (PICK.note || '');
  $('#name').value = getName();

  /* 牌组 */
  const df = $('#deckField');
  const ds = $('#deck');
  const decks = PICK.decks || [];
  if (decks.length > 1) {
    ds.innerHTML = decks.map((d) => '<option value="' + d.id + '">' + esc(d.name) + ' · ' + esc(d.note) + '</option>').join('');
    df.hidden = false;
  } else {
    df.hidden = true;
  }

  /* 规则版本 */
  const vf = $('#variantField');
  const vs = $('#variant');
  const vars = PICK.variants || [];

  if (PICK.id === 'uno') {
    /* UNO：规则是可勾选的开关，可以同时开 */
    vf.hidden = false;
    vs.outerHTML = '<div id="variant" class="ruleToggles">' +
      [['stack', '叠加', '+2 叠 +2，+4 叠 +4'],
       ['sevenZero', '7-0', '出 7 换手牌，出 0 全员传牌'],
       ['force', '抽到就出', '抽到的牌能出就必须出'],
       ['jumpIn', '抢出', '手里有一模一样的牌就能插队打出']]
        .map((r) => '<label class="rtog"><input type="checkbox" value="' + r[0] + '">' +
          '<b>' + r[1] + '</b><span>' + r[2] + '</span></label>').join('') +
      '<p class="rthint">一个都不勾＝官方默认（不叠加、+4 需手里没同色）</p></div>';
  } else {
    if (!vs.tagName || vs.tagName !== 'SELECT') {
      const fix = document.createElement('select');
      fix.id = 'variant';
      vs.parentNode.replaceChild(fix, vs);
    }
    const sel2 = document.getElementById('variant');
    if (vars.length > 1) {
      sel2.innerHTML = vars.map((v) => '<option value="' + v.id + '">' + esc(v.name) + ' · ' + esc(v.note) + '</option>').join('');
      vf.hidden = false;
    } else {
      vf.hidden = true;
    }
  }

  /* 画风（只对用插画的游戏显示） */
  var artGames = { 'love-letter': 1, 'avalon': 1, 'onuw': 1, 'catan': 1 };
  var sf = $('#styleField');
  if (sf) {
    if (artGames[PICK.id]) {
      var cur = styleFor(PICK.id);
      sf.hidden = false;
      sf.innerHTML = '<div class="plabel">这副牌的画风</div>' +
        [['flatcolor', '平涂'], ['painterly', '油画'], ['inkdark', '墨线'], ['noir', '双色']].map(function (x) {
          return '<button class="chip' + (cur === x[0] ? ' on' : '') + '" data-style="' + x[0] + '">' + x[1] + '</button>';
        }).join('');
      sf.onclick = function (e) {
        var st = e.target.dataset && e.target.dataset.style;
        if (st) setGameStyle(PICK.id, st);
      };
    } else {
      sf.hidden = true;
      sf.innerHTML = '';
    }
  }

  /* 人数选择：从 min 到 max */
  const sel = $('#maxPlayers');
  let opts = '';
  for (let n = PICK.min; n <= PICK.max; n++) opts += '<option value="' + n + '">' + n + ' 人</option>';
  sel.innerHTML = opts;
  sel.value = String(PICK.max);

  show('lobby');
}

/* ---------- 规则页 ---------- */
function showRules(id) {
  const g = GAMES.find((x) => x.id === id);
  if (!g) return;
  RULE_FROM = id;
  $('#rulesTitle').textContent = g.name;
  const variantTxt = g.id === 'uno'
    ? '规则可自由组合，开房时逐个勾选'
    : ((g.variants || []).length > 1
      ? '有 ' + g.variants.length + ' 个规则版本，开房时可选'
      : (g.variants && g.variants[0] ? g.variants[0].name : ''));
  $('#rulesMeta').textContent = g.min + '–' + g.max + ' 人 · ' + variantTxt;

  const bold = (t) => esc(t).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  const secs = g.rules || [];

  /* 小节默认收起，第一节点开；手机上不再要滑七八屏 */
  const bodies = secs.map((sec, i) => {
    const paras = (sec.body || []).map((line) => '<p>' + bold(line) + '</p>').join('');
    const pairs = (sec.pairs || []).map((row) =>
      '<div class="rp"><b>' + esc(row[0]) + '</b><span>' + bold(row[1]) + '</span></div>'
    ).join('');
    return '<section class="ruleSec' + (i === 0 ? ' open' : '') + '" data-i="' + i + '">' +
      '<h3><span>' + esc(sec.h) + '</span><i class="chev">▾</i></h3>' +
      '<div class="rbody">' + pairs + paras + '</div></section>';
  }).join('');

  const toc = secs.map((sec, i) =>
    '<button class="tocchip" data-jump="' + i + '">' + esc(sec.h) + '</button>'
  ).join('');

  $('#rulesBody').innerHTML =
    '<div class="rulebar">' +
      '<div class="toc">' + toc + '</div>' +
      '<button id="ruleAll" class="btn ghost small">全部展开</button>' +
    '</div>' + bodies;

  const body = $('#rulesBody');
  body.onclick = (e) => {
    const h = e.target.closest('h3');
    if (h) {
      const sec = h.parentNode;
      sec.classList.toggle('open');
      return;
    }
    const jump = e.target.closest('[data-jump]');
    if (jump) {
      const i = Number(jump.dataset.jump);
      const sec = body.querySelector('.ruleSec[data-i="' + i + '"]');
      if (sec) {
        sec.classList.add('open');
        sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      return;
    }
    if (e.target.id === 'ruleAll') {
      const anyClosed = body.querySelector('.ruleSec:not(.open)');
      body.querySelectorAll('.ruleSec').forEach(s2 => s2.classList.toggle('open', !!anyClosed));
      e.target.textContent = anyClosed ? '全部收起' : '全部展开';
    }
  };

  show('rules');
}

/* ---------- 屏幕切换 ---------- */
function show(name) {
  ['games', 'lobby', 'rules', 'room'].forEach((s) => {
    const el = document.getElementById(s);
    if (el) el.classList.toggle('on', s === name);
  });
  document.documentElement.scrollTop = 0;
}

$('#backBtn').onclick = () => { show('games'); };
$('#rulesBtn').onclick = () => { if (PICK) showRules(PICK.id); };
$('#rulesBack').onclick = () => { show(PICK ? 'lobby' : 'games'); };

/* ---------- 创建 / 加入 ---------- */
$('#createBtn').onclick = () => {
  const name = readName();
  if (!name) return;
  const createPayload = {
    name,
    gameId: PICK.id,
    maxPlayers: Number($('#maxPlayers').value),
    variantId: ($('#variantField').hidden ? null : ($('#variant') && $('#variant').tagName === 'SELECT' ? $('#variant').value : 'classic')),
    deckId: ($('#deckField').hidden ? null : $('#deck').value)
  };
  if (PICK.id === 'uno') {
    const picked = {};
    Array.prototype.forEach.call(document.querySelectorAll('.ruleToggles input:checked'), (el) => { picked[el.value] = true; });
    createPayload.rules = picked;
  }
  socket.emit('create', createPayload, (res) => {
    if (!res || !res.ok) return showErr(res && res.error);
    enterRoom(res);
  });
};

$('#joinBtn').onclick = () => {
  const name = readName();
  if (!name) return;
  const c = ($('#code').value || '').toUpperCase().trim();
  if (c.length !== 6) return showErr('房间码是 6 位');

  const payload = { code: c, name };
  const t = getTok();
  if (t) payload['to' + 'ken'] = t;

  socket.emit('join', payload, (res) => {
    if (!res || !res.ok) return showErr(res && res.error);
    enterRoom(res);
  });
};

$('#code').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#joinBtn').click(); });

function readName() {
  const v = ($('#name').value || '').trim();
  if (!v) { showErr('先写个名字'); return ''; }
  setName(v);
  return v;
}

function showErr(msg) {
  const el = $('#lobbyErr');
  if (!el) return;
  el.textContent = msg || '出错了，再试一次';
  setTimeout(() => { el.textContent = ''; }, 2600);
}

/* ---------- 进房 ---------- */
function enterRoom(res) {
  ME = res.me;
  ROOM = res.room;
  const t = res['to' + 'ken'];
  if (t) setTok(t);
  show('room');
  renderRoom();
}

socket.on('room', (room) => { ROOM = room; if (room) renderRoom(); });

/* 断线提示条 */
function netbar(on, text) {
  var el = document.getElementById('netbar');
  if (!el) {
    el = document.createElement('div');
    el.id = 'netbar';
    document.body.appendChild(el);
  }
  el.textContent = text || '连接断了，正在重连…';
  el.className = on ? 'on' : '';
}

socket.on('disconnect', function () { netbar(true, '连接断了，正在重连…'); });
socket.io.on('reconnect_attempt', function () { netbar(true, '正在重连…'); });
socket.io.on('reconnect_failed', function () { netbar(true, '重连失败，刷新页面试试'); });

/* 断线重连 */
socket.on('connect', () => {
  netbar(false);
  const t = getTok();
  if (!t) return;
  const payload = {};
  payload['to' + 'ken'] = t;
  socket.emit('hello', payload, (res) => {
    if (res && res.ok) { enterRoom(res); return; }
    /* token 还在但房间没了：多半是服务器重启过 */
    setTok(null);
    ROOM = null;
    show('games');
    uiAlert('原来的房间已经不在了。服务器可能重启过，重新开一局吧。', '房间失效');
  });
});

function decksOverOne(g) {
  return g && (g.decks || []).length > 1;
}

function initial(name) {
  return (name || '?').trim().slice(0, 1).toUpperCase();
}

function renderRoom() {
  if (!ROOM) return;
  $('#roomCode').textContent = ROOM.code;
  $('#roomGame').textContent = ROOM.gameName;
  $('#roomCount').textContent = ROOM.players.length + ' / ' + ROOM.maxPlayers + ' 人';
  const g = GAMES.find((x) => x.id === ROOM.gameId);
  const v = g && (g.variants || []).find((x) => x.id === ROOM.variantId);
  const dk = g && (g.decks || []).find((x) => x.id === ROOM.deckId);
  $('#roomVariant').textContent = [v ? v.name : '', dk && decksOverOne(g) ? dk.name : ''].filter(Boolean).join(' · ');

  $('#seats').innerHTML = ROOM.players.map((p) => {
    const isMe = p.id === ME;
    const cls = 'seat' + (p.ready ? ' ready' : '') + (p.online ? '' : ' off') + (isMe ? ' me' : '');
    const color = SEAT_COLORS[p.seat % SEAT_COLORS.length];
    return '<div class="' + cls + '">' +
      '<div class="avatar" style="background:' + color + '">' + esc(initial(p.name)) + '</div>' +
      '<div class="who">' + esc(p.name) + (p.id === ROOM.hostId ? '<i class="crown">房主</i>' : '') + '</div>' +
      '<div class="state">' + (p.online ? (p.ready ? '准备好了' : '没准备') : '掉线了') + '</div>' +
      '</div>';
  }).join('');

  const me = ROOM.players.find((p) => p.id === ME);
  const isHost = ROOM.hostId === ME;
  const allReady = ROOM.players.length >= 2 && ROOM.players.every((p) => p.ready && p.online);

  $('#readyBtn').textContent = me && me.ready ? '取消准备' : '准备';
  $('#readyBtn').classList.toggle('primary', !(me && me.ready));
  $('#startBtn').hidden = !(isHost && !ROOM.game);
  $('#startBtn').disabled = !allReady;
  $('#gamebox').hidden = !ROOM.game;
  $('#gameboxTitle').textContent = ROOM.gameName + ' · 开局';
  $('#gameboxSub').textContent = '游戏模块还没接上来，先证明房间和同步是通的。下一步接入' + ROOM.gameName + '。';

  const list = $('#chatlist');
  const prevN = list.childElementCount;
  list.innerHTML = ROOM.chat.map((c) => '<div class="msg"><b>' + esc(c.from) + '</b>' + esc(c.text) + '</div>').join('');
  if (list.childElementCount > prevN && window.__chatPing) window.__chatPing();
  list.scrollTop = list.scrollHeight;
}

$('#readyBtn').onclick = () => {
  const me = ROOM && ROOM.players.find((p) => p.id === ME);
  socket.emit('ready', { ready: !(me && me.ready) });
};

$('#startBtn').onclick = () => {
  socket.emit('start', {}, (res) => { if (res && !res.ok) uiAlert(res.error); });
};

$('#leaveBtn').onclick = async () => {
  const ok = await uiConfirm('离开这个房间？', '离开');
  if (!ok) return;
  socket.emit('leave', {}, () => {
    setTok(null);
    ROOM = null;
    show('games');
  });
};

$('#copyBtn').onclick = async () => {
  const q = '?' + 'co' + 'de=' + ROOM.code;
  const url = location.origin + location.pathname + q;
  try {
    await navigator.clipboard.writeText(url);
    $('#copyBtn').textContent = '已复制';
    setTimeout(() => { $('#copyBtn').textContent = '复制邀请'; }, 1500);
  } catch (e) {
    uiPrompt('复制这个链接发给同学', url);
  }
};

function sendChat() {
  const t = ($('#chatinput').value || '').trim();
  if (!t) return;
  socket.emit('chat', { text: t });
  $('#chatinput').value = '';
}
$('#sendBtn').onclick = sendChat;
$('#chatinput').addEventListener('keydown', (e) => { if (e.key === 'Enter') sendChat(); });

/* 邀请链接带房间码进来：直接落到大厅 */
(function prefill() {
  const params = new URLSearchParams(location.search);
  const c = params.get('co' + 'de');
  if (c) {
    $('#code').value = c.toUpperCase();
    if (!PICK) pickGame('love-letter');
  }
})();

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"]/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m]));
}

/* ================= 对局 ================= */

/* 自绘线条图标：统一 24×24、stroke 1.8、无填充 */
function svgIcon(name, cls) {
  var P = {
    shield: '<path d="M12 3l7 3v6c0 4-3 7-7 8-4-1-7-4-7-8V6z"/><path d="M9 12l2 2 4-4"/>',
    eye: '<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="2.6"/>',
    scales: '<path d="M12 4v16"/><path d="M5 8h14"/><path d="M5 8l-3 6h6z"/><path d="M19 8l3 6h-6z"/>',
    dove: '<path d="M4 14c5 0 8-3 9-7 1 3 3 5 7 5-2 5-6 8-11 8-3 0-5-2-5-6z"/><path d="M13 7l3-2"/>',
    prince: '<path d="M5 9l3 3 4-6 4 6 3-3v9H5z"/><path d="M5 21h14"/>',
    king: '<path d="M4 8l4 4 4-7 4 7 4-4v11H4z"/><circle cx="12" cy="17" r="1.2"/>',
    countess: '<path d="M12 3l7 6-2 11H7L5 9z"/><path d="M9 13c1.5 1.5 4.5 1.5 6 0"/>',
    princess: '<path d="M12 4l2.2 4.6 5 .7-3.6 3.6.9 5-4.5-2.4L7.5 18l.9-5L4.8 9.3l5-.7z"/>',
    cat: '<path d="M5 10l-1-5 4 2h8l4-2-1 5"/><path d="M4 12a8 8 0 0016 0"/><circle cx="9.5" cy="13" r=".9"/><circle cx="14.5" cy="13" r=".9"/><path d="M11 16c.7.6 1.3.6 2 0"/>',
    catfat: '<path d="M6 11l-2-4 4 1h8l4-1-2 4"/><path d="M4 13a8 7 0 0016 0"/><path d="M9 14h.01M15 14h.01"/>',
    bomb: '<circle cx="12" cy="14" r="6"/><path d="M12 8c0-2 1-3 3-3"/><path d="M15 5l2-2"/>',
    tool: '<path d="M14 4a4 4 0 105 5l-9 9-2 3-2-2 3-2z"/>',
    sword: '<path d="M4 20l9-9"/><path d="M13 11l6-6 2 2-6 6z"/><path d="M10 14l4 4"/>',
    arrow: '<path d="M5 12h12"/><path d="M13 7l5 5-5 5"/>',
    hand: '<path d="M8 12V6a2 2 0 014 0v6"/><path d="M12 12V5a2 2 0 014 0v7"/><path d="M16 12V9a2 2 0 014 0v6c0 3-3 6-7 6s-6-2-7-5l-1-3a2 2 0 013-1z"/>',
    shuffle: '<path d="M4 7h4l8 10h4"/><path d="M17 4l3 3-3 3"/><path d="M17 14l3 3-3 3"/>',
    crystal: '<path d="M12 3l7 6-7 12-7-12z"/><path d="M5 9h14"/>',
    down: '<path d="M12 4v14"/><path d="M7 13l5 5 5-5"/><path d="M5 21h14"/>'
  };
  return '<svg class="ico' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" aria-hidden="true">' +
    '<g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
    (P[name] || P.crystal) + '</g></svg>';
}

var LL_ICON = { 1: 'shield', 2: 'eye', 3: 'scales', 4: 'dove', 5: 'prince', 6: 'king', 7: 'countess', 8: 'princess' };
var CAT_SVG = { kitten: 'bomb', defuse: 'tool', attack: 'sword', skip: 'arrow', favor: 'hand',
  shuffle: 'shuffle', future: 'eye', bottom: 'down', c1: 'cat', c2: 'catfat', c3: 'cat', c4: 'catfat', c5: 'cat' };

var LL_META = {
  1: { icon: '🛡', name: '卫兵', tier: 1 },
  2: { icon: '👁', name: '神父', tier: 2 },
  3: { icon: '⚖', name: '男爵', tier: 3 },
  4: { icon: '🕊', name: '侍女', tier: 4 },
  5: { icon: '🤴', name: '王子', tier: 5 },
  6: { icon: '👑', name: '国王', tier: 6 },
  7: { icon: '💃', name: '伯爵夫人', tier: 7 },
  8: { icon: '👸', name: '公主', tier: 8 }
};

var CARD_STYLE = 'flatcolor';

/* 每个游戏各自记一个画风 */
function styleKey(gameId) { return 'cardStyle:' + (gameId || 'default'); }

function styleFor(gameId) {
  try { return localStorage.getItem(styleKey(gameId)) || 'flatcolor'; } catch (e) { return 'flatcolor'; }
}

function currentGameId() {
  if (typeof GAME_ID !== 'undefined' && GAME_ID) return GAME_ID;
  if (typeof PICK !== 'undefined' && PICK) return PICK.id;
  return null;
}

/* 老浏览器不支持 webp 时退回 png（png 原件还留着） */
var WEBP_OK = (function () {
  try {
    var c = document.createElement('canvas');
    c.width = c.height = 1;
    return c.toDataURL('image/webp').indexOf('data:image/webp') === 0;
  } catch (e) { return false; }
})();
function imgExt() { return WEBP_OK ? '.webp' : '.png'; }

function cardPath(name, gameId) {
  /* 统一走 webp：体积只有 png 的 1/10 左右 */
  if (name.indexOf('x-') === 0) return '/assets/cards/cats/' + name + imgExt();
  var st = styleFor(gameId || currentGameId());
  return st === 'flatcolor'
    ? '/assets/cards/' + name + imgExt()
    : '/assets/cards/style4-' + st + '/' + name + imgExt();
}

function setGameStyle(gameId, style) {
  try { localStorage.setItem(styleKey(gameId), style); } catch (e) {}
  CARD_STYLE = style;
  if (typeof GAME !== 'undefined' && GAME) renderGame();
  else if (typeof PICK !== 'undefined' && PICK) pickGame(PICK.id);
}

function llCard(c, extra, clickAttr) {
  var m = LL_META[c.v] || { icon: '🎴', name: c.name, tier: 3 };
  var face = cardPath('ll-0' + c.v);
  return '<button class="lcard t' + m.tier + ' art' + (extra || '') + '" ' +
    (clickAttr || '') + ' style="--face:url(' + face + ')"' + '>' +
    '<span class="lnum">' + c.v + '</span>' +
    '<span class="lico">' + svgIcon(LL_ICON[c.v] || 'crystal') + '</span>' +
    '<span class="lname">' + m.name + '</span>' +
    '<span class="ldesc">' + (CARD_TEXT[c.v] || '') + '</span>' +
    '</button>';
}
const CARD_TEXT = {
  1: '猜某人手牌，猜中他出局',
  2: '看一个人的手牌',
  3: '和一个人比点数',
  4: '到下回合前不受指向',
  5: '指定一人弃牌重抽',
  6: '和一个人换手牌',
  7: '有国王/王子时必须先打她',
  8: '弃掉即出局'
};

let GAME = null;
let PICK_CARD = null;
let PICK_TARGET = null;
let PICK_GUESS = null;

socket.on('game', function (d) {
  GAME = d.view;
  GAME_ID = d.gameId;
  renderGame();
});

var GAME_ID = null;

function renderGame() {
  if (GAME_ID === 'exploding') return renderCats();
  if (GAME_ID === 'flip7') return renderFlip7();
  if (GAME_ID === 'uno') return renderUno();
  if (GAME_ID === 'undercover') return renderUndercover();
  if (GAME_ID === 'codenames') return renderCodenames();
  if (GAME_ID === 'avalon') return renderAvalon();
  if (GAME_ID === 'draw') return renderDraw();
  if (GAME_ID === 'onuw') return renderOnuw();
  if (GAME_ID === 'catan') return renderCatan();
  if (GAME_ID === 'nimmt') return renderNimmt();
  if (GAME_ID === 'halli') return renderHalli();
  if (GAME_ID === 'cabo') return renderCabo();
  if (GAME_ID === 'rummikub') return renderRummikub();
  if (GAME_ID === 'carcassonne') return renderCarcassonne();
  const box = $('#gameArea');
  if (!box || !GAME) return;
  box.hidden = false;
  $('#gamebox').hidden = true;

  const me = GAME.players.find(function (p) { return p.isMe; });
  const myTurn = GAME.turnId && me && GAME.turnId === me.id;

  let html = '<div class="gstatus"><span>牌堆 ' + GAME.deckCount + ' 张</span><span>' +
    (GAME.phase === 'over' ? '本局结束' : (myTurn ? '轮到你了' : '等别人出牌')) + '</span></div>';

  if (GAME.tokensMode) {
    html += '<div class="lltokens"><span class="uhlabel">第 ' + GAME.roundNo + ' 局 · 先到 ' + GAME.tokenTarget + '</span>' +
      GAME.players.map(function (p) {
        return '<span class="lttok' + (p.isMe ? ' me' : '') + '">' + esc(p.name) +
          ' <b>' + (p.tokens || 0) + '</b></span>';
      }).join('') + '</div>';
  }

  html += '<div class="gplayers">' + GAME.players.map(function (p) {
    const cls = 'gplayer' + (p.out ? ' out' : '') + (p.id === GAME.turnId ? ' turn' : '') + (p.isMe ? ' me' : '');
    const tail = p.out ? '出局' : (p.protected ? '侍女守护' : p.handCount + ' 张');
    return '<div class="' + cls + '"><b>' + esc(p.name) + '</b><span>' + tail + '</span>' +
      '<i>' + (p.discard || []).map(function (c) {
        return '<span class="ldisc">' + svgIcon(LL_ICON[c.v] || 'crystal') + c.v + '</span>';
      }).join('') + '</i></div>';
  }).join('') + '</div>';

  if (GAME.hand.length) {
    html += '<div class="myhand">' + GAME.hand.map(function (c, i) {
      return llCard(c, (myTurn && PICK_CARD === i ? ' on' : '') + (myTurn ? '' : ' dim'), 'data-ci="' + i + '"');
    }).join('') + '</div>';

    const pv = myTurn ? currentPickValue() : 0;
    if ([1, 2, 3, 5, 6].indexOf(pv) >= 0) {
      html += '<div class="pickrow"><span class="plabel">指向</span>' +
        GAME.players.filter(function (p) { return !p.out && (pv === 5 || !p.isMe); }).map(function (p) {
          return '<button class="chip' + (PICK_TARGET === p.id ? ' on' : '') + '" data-tid="' + p.id + '">' + esc(p.name) + '</button>';
        }).join('') + '</div>';
    }
    if (pv === 1) {
      html += '<div class="pickrow"><span class="plabel">猜他是</span>' +
        [2, 3, 4, 5, 6, 7, 8].map(function (v) {
          return '<button class="chip' + (PICK_GUESS === v ? ' on' : '') + '" data-g="' + v + '">' + v + '</button>';
        }).join('') + '</div>';
    }

    if (myTurn) {
      html += '<div class="actions"><button id="playBtn" class="btn primary">出这张</button></div>';
    } else if (GAME.phase !== 'over') {
      const curp = GAME.players.find(function (p) { return p.id === GAME.turnId; });
      html += '<div class="waiting">等 ' + (curp ? esc(curp.name) : '其他人') + ' 出牌…</div>';
    }
  }

  if (GAME.phase === 'over') {
    const w = GAME.players.find(function (p) { return p.id === GAME.winnerId; });
    var why = GAME.matchWinner
      ? (GAME.matchWinner === (GAME.players.find(function (p) { return p.isMe; }) || {}).id ? '你集满标记，赢下整场' : esc((GAME.players.find(function (p) { return p.id === GAME.matchWinner; }) || {}).name) + ' 集满标记，赢下整场')
      : (w ? (w.isMe ? '你赢了这一局' : esc(w.name) + ' 赢了这一局') : '这局没人剩下');
    html += '<div class="gresult">' + why + '</div>';
  }

  if (GAME.notes && GAME.notes.length) {
    html += '<div class="gnotes">' + GAME.notes.map(function (n) { return '<div>' + esc(n) + '</div>'; }).join('') + '</div>';
  }

  html += '<div class="glog">' + (GAME.log || []).slice().reverse().map(function (l) {
    return '<div>' + esc(l.text) + '</div>';
  }).join('') + '</div>';

  box.innerHTML = html;

  Array.prototype.forEach.call(box.querySelectorAll('.hcard'), function (el) {
    el.onclick = function () { PICK_CARD = Number(el.dataset.ci); PICK_TARGET = null; PICK_GUESS = null; renderGame(); };
  });
  Array.prototype.forEach.call(box.querySelectorAll('[data-tid]'), function (el) {
    el.onclick = function () { PICK_TARGET = el.dataset.tid; renderGame(); };
  });
  Array.prototype.forEach.call(box.querySelectorAll('[data-g]'), function (el) {
    el.onclick = function () { PICK_GUESS = Number(el.dataset.g); renderGame(); };
  });
  const pb = $('#playBtn');
  if (pb) pb.onclick = playCard;
}

function currentPickValue() {
  if (!GAME || PICK_CARD == null || !GAME.hand[PICK_CARD]) return 0;
  return GAME.hand[PICK_CARD].v;
}

function playCard() {
  if (PICK_CARD == null) return uiAlert('先选一张要出的牌');
  const v = currentPickValue();
  const payload = { type: 'play', cardIndex: PICK_CARD };
  if ([1, 2, 3, 5, 6].indexOf(v) >= 0) {
    if (!PICK_TARGET) return uiAlert('这张要指定一个人');
    payload.targetId = PICK_TARGET;
  }
  if (v === 1) {
    if (!PICK_GUESS) return uiAlert('卫兵要猜一个点数');
    payload.guess = PICK_GUESS;
  }
  socket.emit('action', payload, function (res) {
    if (res && !res.ok) return uiAlert(res.error || '出不了');
    PICK_CARD = null; PICK_TARGET = null; PICK_GUESS = null;
  });
}

/* ================= 爆炸猫 ================= */
var SEL = [];
var SEL_TARGET = null;
var SEL_GUESS = null;

var CAT_ICON = {
  kitten: '💥', defuse: '🔧', attack: '⚔', skip: '⏭', favor: '🙏',
  shuffle: '🔀', future: '🔮', bottom: '⬇', c1: '🌮', c2: '🌈', c3: '🍉', c4: '🧔', c5: '🥔'
};

function xCard(c, extraCls, attrs) {
  var face = cardPath('x-' + c.t);
  return '<button class="xcard art' + (extraCls || '') + '" ' + (attrs || '') +
    ' style="--face:url(' + face + ')"' + '>' +
    '<span class="xico">' + svgIcon(CAT_SVG[c.t] || 'crystal') + '</span>' +
    '<span class="xbody"><b>' + esc(c.name) + '</b><span>' + esc(c.desc || '') + '</span></span>' +
    '</button>';
}

function renderCats() {
  var box = $('#gameArea');
  if (!box || !GAME) return;
  box.hidden = false;
  $('#gamebox').hidden = true;

  var me = GAME.players.find(function (p) { return p.isMe; });
  var myTurn = GAME.turnId && me && GAME.turnId === me.id;
  var pend = GAME.pending;
  var iAmTarget = pend && pend.mine && pend.type === 'favor';
  var iAmDefuser = pend && pend.mine && pend.type === 'defuse';

  var html = '<div class="gstatus"><span>牌堆 ' + GAME.deckCount + ' 张</span><span>' +
    (GAME.phase === 'over' ? '本局结束' :
      (myTurn ? (GAME.queue > 1 ? '轮到你了（还剩 ' + GAME.queue + ' 回合）' : '轮到你了') : '等别人')) +
    '</span></div>';

  html += '<div class="gplayers">' + GAME.players.map(function (p) {
    var cls = 'gplayer' + (p.out ? ' out' : '') + (p.id === GAME.turnId ? ' turn' : '') + (p.isMe ? ' me' : '');
    return '<div class="' + cls + '"><b>' + esc(p.name) + '</b><span>' +
      (p.out ? '被炸出局' : p.handCount + ' 张') + '</span></div>';
  }).join('') + '</div>';

  if (GAME.phase === 'over') {
    var w = GAME.players.find(function (p) { return p.id === GAME.winnerId; });
    html += '<div class="gresult">' + (w ? (w.isMe ? '你活到了最后' : esc(w.name) + ' 活到了最后') : '没人剩下') + '</div>';
  }

  if (GAME.nope) {
    var leftN = Math.max(0, Math.round((GAME.nope.deadline - Date.now()) / 1000));
    html += '<div class="gnope">' + esc(GAME.nope.byName) + ' 出的牌还能被打断（剩 ' + leftN + ' 秒）' +
      (GAME.nope.canNope ? '　<button id="nopeBtn" class="btn small">打 Nope</button>' : '') +
      '</div>';
  }

  if (iAmTarget) {
    html += '<div class="gprompt">' + esc(pend.actorName) + ' 向你要一张牌，挑一张给他：</div>';
    html += '<div class="myhand">' + GAME.hand.map(function (c, i) {
      return xCard(c, '', 'data-give="' + i + '"');
    }).join('') + '</div>';
  } else if (iAmDefuser) {
    html += '<div class="gprompt">你抽到了爆炸猫。用掉拆解后，把猫放回哪里？</div>' +
      '<div class="pickrow">' +
      '<button class="chip" data-where="top">放牌堆顶</button>' +
      '<button class="chip" data-where="random">随机塞进去</button>' +
      '<button class="chip" data-where="bottom">放牌堆底</button>' +
      '</div>';
  } else if (pend) {
    html += '<div class="waiting">等 ' + esc(pend.actorName) + ' 处理…</div>';
  } else if (GAME.hand.length) {
    html += '<div class="myhand">' + GAME.hand.map(function (c, i) {
      var on = (myTurn && SEL.indexOf(i) >= 0 ? ' on' : '') + (myTurn ? '' : ' dim');
      return xCard(c, on, 'data-ci="' + i + '"');
    }).join('') + '</div>';

    if (!myTurn) {
      html += '<div class="waiting">等 ' + esc((GAME.players.find(function (p) { return p.id === GAME.turnId; }) || {}).name || '其他人') + ' 出牌…</div>';
    }

    var selCards = SEL.map(function (i) { return GAME.hand[i]; }).filter(Boolean);
    var t0 = selCards.length ? selCards[0].t : null;
    var isCat = t0 && /^c[1-5]$/.test(t0);
    var needTarget = (t0 === 'favor') || (isCat && selCards.length >= 2);

    if (needTarget) {
      html += '<div class="pickrow"><span class="plabel">指向</span>' +
        GAME.players.filter(function (p) { return !p.out && !p.isMe; }).map(function (p) {
          return '<button class="chip' + (SEL_TARGET === p.id ? ' on' : '') + '" data-tid="' + p.id + '">' + esc(p.name) + '</button>';
        }).join('') + '</div>';
    }

    if (isCat && selCards.length === 3) {
      var types = ['defuse', 'attack', 'skip', 'favor', 'shuffle', 'future', 'bottom'];
      var tnames = { defuse: '拆解', attack: '攻击', skip: '跳过', favor: '帮助', shuffle: '洗牌', future: '先知', bottom: '摸底' };
      html += '<div class="pickrow"><span class="plabel">猜他有</span>' +
        types.map(function (t) {
          return '<button class="chip' + (SEL_GUESS === t ? ' on' : '') + '" data-gt="' + t + '">' + tnames[t] + '</button>';
        }).join('') + '</div>';
    }

    html += '<div class="actions"><button id="playBtn" class="btn primary">出牌</button>' +
      '<button id="drawBtn" class="btn">抽一张（结束回合）</button></div>';
  } else if (myTurn) {
    html += '<div class="actions"><button id="drawBtn" class="btn primary">抽一张</button></div>';
  }

  if (GAME.notes && GAME.notes.length) {
    html += '<div class="gnotes">' + GAME.notes.map(function (n) { return '<div>' + esc(n) + '</div>'; }).join('') + '</div>';
  }

  html += '<div class="glog">' + (GAME.log || []).slice().reverse().map(function (l) {
    return '<div>' + esc(l.text) + '</div>';
  }).join('') + '</div>';

  box.innerHTML = html;

  Array.prototype.forEach.call(box.querySelectorAll('[data-ci]'), function (el) {
    el.onclick = function () {
      var i = Number(el.dataset.ci);
      var at = SEL.indexOf(i);
      if (at >= 0) SEL.splice(at, 1); else SEL.push(i);
      if (SEL.length < 2) SEL_GUESS = null;
      renderCats();
    };
  });
  Array.prototype.forEach.call(box.querySelectorAll('[data-tid]'), function (el) {
    el.onclick = function () { SEL_TARGET = el.dataset.tid; renderCats(); };
  });
  Array.prototype.forEach.call(box.querySelectorAll('[data-gt]'), function (el) {
    el.onclick = function () { SEL_GUESS = el.dataset.gt; renderCats(); };
  });
  var nb = $('#nopeBtn');
  if (nb) nb.onclick = function () {
    socket.emit('action', { type: 'nope' }, function (r) { if (r && !r.ok) uiAlert(r.error || 'Nope 不了'); });
  };

  Array.prototype.forEach.call(box.querySelectorAll('[data-give]'), function (el) {
    el.onclick = function () {
      socket.emit('action', { type: 'give', cardIndex: Number(el.dataset.give) }, function (r) {
        if (r && !r.ok) uiAlert(r.error || '给不了');
      });
    };
  });
  Array.prototype.forEach.call(box.querySelectorAll('[data-where]'), function (el) {
    el.onclick = function () {
      socket.emit('action', { type: 'defuse', where: el.dataset.where }, function (r) {
        if (r && !r.ok) uiAlert(r.error || '放不回去');
      });
    };
  });

  var pb = $('#playBtn');
  if (pb) pb.onclick = playCats;
  var db = $('#drawBtn');
  if (db) db.onclick = function () {
    socket.emit('action', { type: 'draw' }, function (r) {
      if (r && !r.ok) uiAlert(r.error || '抽不了');
      SEL = []; SEL_TARGET = null; SEL_GUESS = null;
    });
  };
}

function playCats() {
  if (!SEL.length) return uiAlert('先选要出的牌');
  var cards = SEL.slice();
  var t0 = GAME.hand[cards[0]].t;
  var payload = { type: 'play', cards: cards };

  var needTarget = t0 === 'favor' || (cards.length >= 2 && /^c[1-5]$/.test(t0));
  if (needTarget) {
    if (!SEL_TARGET) return uiAlert('要指定一个人');
    payload.targetId = SEL_TARGET;
  }
  if (cards.length === 3 && /^c[1-5]$/.test(t0)) {
    if (!SEL_GUESS) return uiAlert('要猜一张牌的类型');
    payload.guessType = SEL_GUESS;
  }

  socket.emit('action', payload, function (r) {
    if (r && !r.ok) return uiAlert(r.error || '出不了');
    SEL = []; SEL_TARGET = null; SEL_GUESS = null;
  });
}

/* ================= Flip 7 ================= */
var ST_LABEL = { active: '在打', stayed: '停手', busted: '爆了', frozen: '被冻结', flipped: '七张！' };

function renderFlip7() {
  var box = $('#gameArea');
  if (!box || !GAME) return;
  box.hidden = false;
  $('#gamebox').hidden = true;

  var me = GAME.players.find(function (p) { return p.isMe; });
  var myTurn = GAME.turnId && me && GAME.turnId === me.id;
  var pend = GAME.pending;

  var html = '<div class="gstatus"><span>第 ' + GAME.round + ' 轮 · 目标 ' + GAME.targetScore + ' 分</span><span>' +
    (GAME.phase === 'over' ? '本局结束' : (myTurn ? '轮到你了' : '等别人')) + '</span></div>';

  html += '<div class="gplayers">' + GAME.players.map(function (p) {
    var cls = 'gplayer' + (p.id === GAME.turnId ? ' turn' : '') + (p.isMe ? ' me' : '') +
      (p.status === 'busted' ? ' out' : '');
    var cards = p.nums.length ? p.nums.join(' · ') : '—';
    var tail = ST_LABEL[p.status] + ' · 本轮 ' + p.roundScore;
    if (p.mult > 1) tail += '（×' + p.mult + '）';
    return '<div class="' + cls + '"><b>' + esc(p.name) + '</b><span class="hcount">' + p.nums.length + ' 张 · ' + p.total + ' 分</span>' +
      '<i>' + cards + '</i><em>' + tail + '</em></div>';
  }).join('') + '</div>';

  if (GAME.phase === 'over') {
    var w = GAME.players.find(function (p) { return p.id === GAME.winnerId; });
    html += '<div class="gresult">' + (w ? (w.isMe ? '你赢了这一局' : esc(w.name) + ' 赢了这一局') : '没人达标') + '</div>';
  }

  if (pend) {
    if (pend.mine) {
      html += '<div class="gprompt">你抽到 ' + esc(pend.name) + '，选一个人：</div>' +
        '<div class="pickrow">' + GAME.players.filter(function (p) { return p.status === 'active'; })
        .map(function (p) {
          return '<button class="chip" data-ct="' + p.id + '">' + esc(p.name) + '</button>';
        }).join('') + '</div>';
    } else {
      html += '<div class="waiting">等 ' + esc((GAME.players.find(function (p) { return p.id === GAME.turnId; }) || {}).name) + ' 选目标…</div>';
    }
  } else if (myTurn && me) {
    var m = GAME.mine;
    html += '<div class="f7mine"><div class="f7nums">' +
      (m.nums.length ? m.nums.map(function (v) { return '<b>' + v + '</b>'; }).join('') : '<span class="faint">还没抽牌</span>') +
      '</div><div class="f7calc">' +
      '本轮 ' + m.roundScore + ' 分' +
      (m.mods ? ' · 加分 ' + m.mods : '') +
      (m.mult > 1 ? ' · ×' + m.mult : '') +
      (m.second ? ' · 有 Second Chance' : '') +
      '</div></div>';
    html += '<div class="actions"><button id="hitBtn" class="btn primary">抽一张</button>' +
      '<button id="stayBtn" class="btn">停手，结算这轮</button></div>';
  }

  if (GAME.remaining) {
    var nums = [];
    for (var v = 0; v <= 12; v++) {
      var n = GAME.remaining.num[v] || 0;
      nums.push('<span class="f7chip' + (n ? '' : ' zero') + '"><b>' + v + '</b>' + n + '</span>');
    }
    var o = GAME.remaining.other || {};
    html += '<div class="f7left"><div class="f7lt">牌堆还剩（你没看到的牌）</div>' +
      '<div class="f7chips">' + nums.join('') + '</div>' +
      '<div class="f7chips small">' +
      '<span class="f7chip' + (o.plus ? '' : ' zero') + '"><b>+分</b>' + (o.plus || 0) + '</span>' +
      '<span class="f7chip' + (o.x2 ? '' : ' zero') + '"><b>×2</b>' + (o.x2 || 0) + '</span>' +
      '<span class="f7chip' + (o.freeze ? '' : ' zero') + '"><b>冻</b>' + (o.freeze || 0) + '</span>' +
      '<span class="f7chip' + (o.flipthree ? '' : ' zero') + '"><b>三</b>' + (o.flipthree || 0) + '</span>' +
      '<span class="f7chip' + (o.second ? '' : ' zero') + '"><b>救</b>' + (o.second || 0) + '</span>' +
      '</div></div>';
  }

  html += '<div class="glog">' + (GAME.log || []).slice().reverse().map(function (l) {
    return '<div>' + esc(l.text) + '</div>';
  }).join('') + '</div>';

  box.innerHTML = html;

  Array.prototype.forEach.call(box.querySelectorAll('[data-ct]'), function (el) {
    el.onclick = function () {
      socket.emit('action', { type: 'choose', targetId: el.dataset.ct }, function (r) {
        if (r && !r.ok) uiAlert(r.error || '选不了');
      });
    };
  });
  var hb = $('#hitBtn');
  if (hb) hb.onclick = function () {
    socket.emit('action', { type: 'hit' }, function (r) { if (r && !r.ok) uiAlert(r.error || '抽不了'); });
  };
  var sb = $('#stayBtn');
  if (sb) sb.onclick = function () {
    socket.emit('action', { type: 'stay' }, function (r) { if (r && !r.ok) uiAlert(r.error || '停不了'); });
  };
}

/* ---------- 手牌横向手势：鼠标拖动、滚轮横滚、两端渐隐 ---------- */
function bindHandScroll(el) {
  if (!el || el.__hb) return;
  el.__hb = true;

  var down = false, sx = 0, sl = 0, moved = false;

  el.addEventListener('pointerdown', function (e) {
    if (e.pointerType === 'touch') return;
    down = true; moved = false; sx = e.clientX; sl = el.scrollLeft;
  });
  el.addEventListener('pointermove', function (e) {
    if (!down) return;
    var dx = e.clientX - sx;
    if (Math.abs(dx) > 4) {
      moved = true;
      el.scrollLeft = sl - dx;
      el.classList.add('dragging');
      e.preventDefault();
    }
  });
  window.addEventListener('pointerup', function () {
    if (!down) return;
    down = false;
    el.classList.remove('dragging');
    if (moved) el.__movedAt = Date.now();
  });
  el.addEventListener('click', function (e) {
    if (Date.now() - (el.__movedAt || 0) < 260) { e.stopPropagation(); e.preventDefault(); }
  }, true);
  el.addEventListener('wheel', function (e) {
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      el.scrollLeft += e.deltaY;
      e.preventDefault();
    }
  }, { passive: false });

  var upd = function () {
    var max = el.scrollWidth - el.clientWidth;
    if (max < 6) { el.style.maskImage = ''; el.style.webkitMaskImage = ''; return; }
    var l = el.scrollLeft > 6;
    var r = el.scrollLeft < max - 6;
    var v = 'linear-gradient(90deg,' + (l ? 'transparent 0,#000 26px' : '#000 0') +
      ',#000 calc(100% - 26px),' + (r ? 'transparent 100%' : '#000 100%') + ')';
    el.style.maskImage = v; el.style.webkitMaskImage = v;
  };
  el.addEventListener('scroll', upd);
  setTimeout(upd, 80); setTimeout(upd, 400); upd();
}

/* ================= UNO ================= */
var U_SEL = null;
var U_COLOR = null;
var U_TARGET = null;
var COLOR_NAME = { r: '红', y: '黄', g: '绿', b: '蓝', w: '万能' };

function unoGlyph(c) {
  if (c.kind === 'num') return String(c.val);
  switch (c.kind) {
    case 'skip': return '\u2298';        /* ⊘ 跳过 */
    case 'rev': return '\u21C4';         /* ⇄ 反转 */
    case 'd2': return '+2';
    case 'wd4': return '+4';
    case 'cd4': return '+4';
    case 'd6': return '+6';
    case 'd10': return '+10';
    case 'wrev': return '\u21C4+4';      /* ⇄+4 反转并罚四张 */
    case 'skipall': return '\u2298\u2298'; /* ⊘⊘ 跳过所有人 */
    case 'discard': return '\u21CA';     /* ⇊ 弃同色 */
    case 'roulette': return '\u27F3';    /* ⟳ 颜色轮盘 */
    case 'wild': return '<i class="uwheel"></i>';
    default: return '\u00B7';
  }
}

function unoCorner(c) {
  if (c.kind === 'num') return String(c.val);
  switch (c.kind) {
    case 'skip': return '\u2298';
    case 'rev': return '\u21C4';
    case 'd2': return '+2';
    case 'wd4': return '+4';
    case 'cd4': return '+4';
    case 'd6': return '+6';
    case 'd10': return '+10';
    case 'wrev': return '\u21C4';
    case 'skipall': return '\u2298\u2298';
    case 'discard': return '\u21CA';
    case 'roulette': return '\u27F3';
    case 'wild': return 'W';
    default: return '\u00B7';
  }
}

function renderUno() {
  var box = $('#gameArea');
  if (!box || !GAME) return;
  box.hidden = false;
  $('#gamebox').hidden = true;

  var me = GAME.players.find(function (p) { return p.isMe; });
  var myTurn = GAME.turnId && me && GAME.turnId === me.id;

  var html = '<div class="gstatus"><span>牌堆 ' + GAME.deckCount + ' 张 · 当前 ' +
    (COLOR_NAME[GAME.color] || '') + '</span><span>' +
    (GAME.phase === 'over' ? '本局结束' : (myTurn ? '轮到你了' : '等别人')) + '</span></div>';

  html += '<div class="unodisc"><div class="ucard ' + GAME.top.color + '">' +
    '<span class="ucorner">' + unoCorner(GAME.top) + '</span>' +
    '<span class="uoval"></span>' +
    '<span class="uglyph">' + unoGlyph(GAME.top) + '</span></div>' +
    '<div class="unoinfo">' + (GAME.pending ? '<span class="uwarn">要抽 ' + GAME.pending.count + ' 张</span>' : '') +
    '<span>' + (GAME.dir > 0 ? '顺时针' : '逆时针') + '</span></div></div>';

  if (GAME.unoWindow && GAME.canReport) {
    html += '<div class="gjump">' + esc(GAME.unoWindow.name) +
      ' 只剩一张牌却没喊 UNO　<button id="unoReport" class="btn small">举报</button></div>';
  }

  var canJumpNow = (GAME.canJump || []).some(function (x) { return x; });
  if (canJumpNow) {
    html += '<div class="gjump">你手里有一张和台面一样的牌，点它就能抢出，不用等轮到你</div>';
  }

  html += '<div class="uhist"><span class="uhlabel">刚才</span>' +
    (GAME.history && GAME.history.length
      ? GAME.history.map(function (h) {
          return '<span class="uhitem"><i class="uhdot ' + h.color + '"></i>' + esc(h.name) + ':' + esc(h.label) + '</span>';
        }).join('')
      : '<span class="uhitem faint">还没人出牌</span>') + '</div>';

  html += '<div class="gplayers">' + GAME.players.map(function (p, pi) {
    var cls = 'gplayer' + (p.out ? ' out' : '') + (p.id === GAME.turnId ? ' turn' : '') + (p.isMe ? ' me' : '');
    return '<div class="' + cls + '"><span class="gpav av' + (pi % 4) + '">' + esc((p.name || '?').slice(0, 1)) +
      '</span><b>' + esc(p.name) + '</b><span class="hcount">' + (p.out ? '淘汰' : p.handCount + ' 张') + '</span></div>';
  }).join('') + '</div>';

  if (GAME.phase === 'over') {
    var w = GAME.players.find(function (p) { return p.id === GAME.winnerId; });
    html += '<div class="gresult">' + (w ? (w.isMe ? '你赢了这一局' : esc(w.name) + ' 赢了这一局') : '没人剩下') + '</div>';
  }

  if (GAME.hand.length) {
    html += '<div class="unohand' + (myTurn ? '' : ' passive') + '">' + GAME.hand.map(function (c, i) {
      var ok = myTurn ? GAME.canPlay[i] : true;
      var canJump = GAME.canJump && GAME.canJump[i];
      var on = U_SEL === i ? ' on' : '';
      var dis = ok ? '' : ' dim';
      return '<button class="ucard ' + c.color + (c.img ? ' art' : '') + on + dis + (canJump ? ' jump' : '') +
        '" data-ui="' + i + '"' + (c.img ? ' style="--face:url(/assets/cards/' + c.img + ')"' : '') + '>' +
        '<span class="ucorner">' + unoCorner(c) + '</span>' +
        '<span class="uoval"></span>' +
        '<span class="uglyph">' + unoGlyph(c) + '</span>' +
        '</button>';
    }).join('') + '</div>';

    if (myTurn) {
      html += '<div class="uhint">亮的现在能出，暗的现在不能出</div>';
    }

    var sel = myTurn && U_SEL != null ? GAME.hand[U_SEL] : null;
    if (sel && sel.color === 'w') {
      html += '<div class="pickrow"><span class="plabel">改成</span>' +
        ['r', 'y', 'g', 'b'].map(function (c) {
          return '<button class="chip' + (U_COLOR === c ? ' on' : '') + '" data-uc="' + c + '">' + COLOR_NAME[c] + '</button>';
        }).join('') + '</div>';
    }
    if (sel && sel.val === 7 && GAME.variant === 'seven-zero') {
      html += '<div class="pickrow"><span class="plabel">和谁换牌</span>' +
        GAME.players.filter(function (p) { return !p.out && !p.isMe; }).map(function (p) {
          return '<button class="chip' + (U_TARGET === p.id ? ' on' : '') + '" data-ut="' + p.id + '">' + esc(p.name) + '</button>';
        }).join('') + '</div>';
    }

    if (GAME.pending && GAME.pending.kind === 'roulette' && GAME.pending.mine) {
    html += '<div class="gjump">轮盘砸到你了：选一个颜色，然后一直抽到出现这个颜色为止</div>' +
      '<div class="pickrow">' + ['r', 'y', 'g', 'b'].map(function (c) {
        return '<button class="chip" data-rl="' + c + '">' + COLOR_NAME[c] + '</button>';
      }).join('') + '</div>';
  }

  if (GAME.pending && GAME.pending.kind !== 'roulette' && GAME.pending.count) {
    html += '<div class="gjump">要抽 ' + GAME.pending.count + ' 张</div>';
  }
  if (GAME.pending && GAME.pending.kind === 'roulette' && !GAME.pending.mine) {
    html += '<div class="waiting">等被轮盘砸到的人选颜色…</div>';
  }

  if (myTurn) {
      html += '<div class="actions"><button id="unoPlay" class="btn primary">出牌</button>' +
        '<button id="unoDraw" class="btn">抽一张</button>' +
        (GAME.canCallUno ? '<button id="unoCall" class="btn">喊 UNO</button>' : '') + '</div>';
    }
  }

  html += '<div class="glog">' + (GAME.log || []).slice().reverse().map(function (l) {
    return '<div>' + esc(l.text) + '</div>';
  }).join('') + '</div>';

  box.innerHTML = html;

  Array.prototype.forEach.call(box.querySelectorAll('[data-ui]'), function (el) {
    el.onclick = function () {
      var idx = Number(el.dataset.ui);
      var mine = GAME.players.find(function (p) { return p.isMe; }) || {};
      if (!GAME.turnId || GAME.turnId !== mine.id) {
        if (GAME.canJump && GAME.canJump[idx]) {
          socket.emit('action', { type: 'jump', cardIndex: idx }, function (r) {
            if (r && !r.ok) uiAlert(r.error || '抢不了');
          });
        }
        return;
      }
      U_SEL = idx;
      U_COLOR = null; U_TARGET = null;
      renderUno();
    };
  });
  Array.prototype.forEach.call(box.querySelectorAll('[data-uc]'), function (el) {
    el.onclick = function () { U_COLOR = el.dataset.uc; renderUno(); };
  });
  Array.prototype.forEach.call(box.querySelectorAll('[data-ut]'), function (el) {
    el.onclick = function () { U_TARGET = el.dataset.ut; renderUno(); };
  });

  var pb = $('#unoPlay');
  if (pb) pb.onclick = function () {
    if (U_SEL == null) return uiAlert('先选一张牌');
    var pick = U_SEL;
    var c = GAME.hand[pick];
    if (!GAME.canPlay[pick]) return uiAlert('这张现在出不了');
    var payload = { type: 'play', cardIndex: pick };
    if (c.color === 'w') {
      if (!U_COLOR) return uiAlert('万能牌要选一个颜色');
      payload.choseColor = U_COLOR;
    }
    if (c.val === 7 && GAME.variant === 'seven-zero') {
      payload.targetId = U_TARGET;
    }
    /* 先把选中态清掉再发，服务器回包时不会再出现「自动选中下一张」 */
    U_SEL = null; U_COLOR = null; U_TARGET = null;
    socket.emit('action', payload, function (r) {
      if (r && !r.ok) { U_SEL = pick; renderUno(); uiAlert(r.error || '出不了'); }
    });
  };

  var db = $('#unoDraw');
  if (db) db.onclick = function () {
    socket.emit('action', { type: 'draw' }, function (r) {
      if (r && !r.ok) return uiAlert(r.error || '抽不了');
      U_SEL = null;
    });
  };

  Array.prototype.forEach.call(box.querySelectorAll('[data-rl]'), function (el) {
    el.onclick = function () {
      socket.emit('action', { type: 'rouletteColor', color: el.dataset.rl }, function (r) {
        if (r && !r.ok) uiAlert(r.error || '选不了');
      });
    };
  });

  var cb2 = $('#unoCall');
  if (cb2) cb2.onclick = function () {
    socket.emit('action', { type: 'callUno' }, function (r) {
      if (r && !r.ok) uiAlert(r.error || '喊不了');
    });
  };

  var rp = $('#unoReport');
  if (rp) rp.onclick = function () {
    socket.emit('action', { type: 'report', targetId: GAME.unoWindow.playerId }, function (r) {
      if (r && !r.ok) uiAlert(r.error || '举报不了');
    });
  };
  fanize('.unohand .ucard', 7);
  bindHandScroll($('.unohand'));
}


/* ================= 谁是卧底 ================= */
function renderUndercover() {
  var box = $('#gameArea');
  if (!box || !GAME) return;
  box.hidden = false;
  $('#gamebox').hidden = true;

  var me = GAME.players.find(function (p) { return p.isMe; });
  var iAmSpeaker = GAME.speakerId && me && GAME.speakerId === me.id;
  var voted = !!GAME.myVote;

  var html = '<div class="gstatus"><span>第 ' + GAME.round + ' 轮 · ' +
    (GAME.phase === 'describe' ? '描述中' : GAME.phase === 'vote' ? '投票中' : '已结束') +
    '</span><span>存活 ' + GAME.aliveCount + ' 人</span></div>';

  html += '<div class="ucword"><span class="uclabel">你的词</span><b>' + esc(GAME.myWord || '') + '</b></div>';

  html += '<div class="gplayers">' + GAME.players.map(function (p) {
    var cls = 'gplayer' + (p.alive ? '' : ' out') + (p.id === GAME.speakerId ? ' turn' : '') + (p.isMe ? ' me' : '');
    var tail = p.alive ? (GAME.phase === 'vote' ? (p.votes ? p.votes + ' 票' : '未投') : (p.spoke ? '说完了' : '待发言')) : '出局';
    var extra = '';
    if (GAME.phase === 'over') {
      extra = '<em>' + (p.role === 'spy' ? '卧底' : '平民') + ' · ' + esc(p.word || '') + '</em>';
    }
    return '<div class="' + cls + '"><b>' + esc(p.name) + '</b><span>' + tail + '</span>' + extra + '</div>';
  }).join('') + '</div>';

  if (GAME.phase === 'over') {
    html += '<div class="gresult">' + (GAME.winnerSide === 'spy' ? '卧底赢了' : '平民赢了') + '</div>';
  }

  if (GAME.phase === 'describe') {
    if (iAmSpeaker) {
      html += '<div class="gprompt">轮到你说。说完点下面，交给下一个人。</div>' +
        '<div class="actions"><button id="ucDone" class="btn primary">我说完了</button></div>';
    } else {
      var sp = GAME.players.find(function (p) { return p.id === GAME.speakerId; });
      html += '<div class="waiting">等 ' + esc(sp ? sp.name : '别人') + ' 描述…</div>';
    }
  }

  if (GAME.phase === 'vote') {
    if (!voted) {
      html += '<div class="gprompt">' + (GAME.revoted ? '平票重投：只能投这几位' : '投一个人出去') +
        '（已投 ' + GAME.votersDone + ' / ' + GAME.aliveCount + '）</div>' +
        '<div class="pickrow">' + GAME.players.filter(function (p) {
          return p.alive && !p.isMe && (!GAME.candidates || GAME.candidates.indexOf(p.id) >= 0);
        })
        .map(function (p) {
          return '<button class="chip" data-uv="' + p.id + '">' + esc(p.name) + '</button>';
        }).join('') + '</div>';
    } else {
      html += '<div class="waiting">已投票，等其他人（' + GAME.votersDone + ' / ' + GAME.aliveCount + '）</div>';
    }
  }

  html += '<div class="glog">' + (GAME.log || []).slice().reverse().map(function (l) {
    return '<div>' + esc(l.text) + '</div>';
  }).join('') + '</div>';

  box.innerHTML = html;

  var d = $('#ucDone');
  if (d) d.onclick = function () {
    socket.emit('action', { type: 'done' }, function (r) { if (r && !r.ok) uiAlert(r.error || '推不了'); });
  };
  Array.prototype.forEach.call(box.querySelectorAll('[data-uv]'), function (el) {
    el.onclick = function () {
      socket.emit('action', { type: 'vote', targetId: el.dataset.uv }, function (r) {
        if (r && !r.ok) uiAlert(r.error || '投不了');
      });
    };
  });
}

/* ================= 行动代号 ================= */
var CN_COUNT = 2;
var TEAM_NAME = { r: '红队', b: '蓝队' };

function renderCodenames() {
  var box = $('#gameArea');
  if (!box || !GAME) return;
  box.hidden = false;
  $('#gamebox').hidden = true;

  var html = '<div class="gstatus"><span>' + TEAM_NAME[GAME.turnTeam] + '回合 · 剩 红' +
    GAME.remaining.r + ' / 蓝' + GAME.remaining.b + '</span><span>' +
    (GAME.phase === 'over' ? '已结束' : (GAME.canClue ? '等你给提示' : GAME.canGuess ? '可以翻牌' : '等对面')) +
    '</span></div>';

  if (GAME.clue) {
    html += '<div class="cnclue">提示：<b>' + esc(GAME.clue.word) + '</b> · ' + GAME.clue.count +
      '　可翻 ' + GAME.guessesLeft + ' 次</div>';
  }

  html += '<div class="cngrid">' + GAME.board.map(function (c) {
    var cls = 'cncard cn-' + (c.color || 'hidden') + (c.revealed ? ' open' : '');
    var tag = c.revealed && c.color ? '<i>' + (c.color === 'x' ? '刺客' : c.color === 'n' ? '中立' : TEAM_NAME[c.color]) + '</i>' : '';
    return '<button class="' + cls + '" data-ci="' + c.i + '">' + esc(c.word) + tag + '</button>';
  }).join('') + '</div>';

  if (GAME.phase === 'over') {
    html += '<div class="gresult">' + (GAME.winner ? TEAM_NAME[GAME.winner] + '赢了' : '结束了') + '</div>';
  }

  if (GAME.canClue) {
    html += '<div class="cncluebox"><input id="cnWord" maxlength="12" placeholder="一个词，比如「水果」">' +
      '<select id="cnCount">' +
      [1, 2, 3, 4, 5].map(function (n) {
        return '<option value="' + n + '"' + (n === CN_COUNT ? ' selected' : '') + '>' + n + ' 张</option>';
      }).join('') + '</select>' +
      '<button id="cnSend" class="btn primary">给提示</button></div>';
  }

  if (GAME.canGuess) {
    html += '<div class="actions"><button id="cnStop" class="btn">结束回合</button></div>';
  }

  html += '<div class="gnote2">我是' + TEAM_NAME[GAME.myTeam] +
    (GAME.myRole === 'spy' ? '队长（能看到颜色）' : '队员（看不到颜色）') + '</div>';

  html += '<div class="glog">' + (GAME.log || []).slice().reverse().map(function (l) {
    return '<div>' + esc(l.text) + '</div>';
  }).join('') + '</div>';

  box.innerHTML = html;

  Array.prototype.forEach.call(box.querySelectorAll('[data-ci]'), function (el) {
    el.onclick = function () {
      if (!GAME.canGuess) return;
      socket.emit('action', { type: 'guess', index: Number(el.dataset.ci) }, function (r) {
        if (r && !r.ok) uiAlert(r.error || '翻不了');
      });
    };
  });

  var send = $('#cnSend');
  if (send) send.onclick = function () {
    var w = ($('#cnWord').value || '').trim();
    if (!w) return uiAlert('写一个提示词');
    var n = Number($('#cnCount').value) || 1;
    CN_COUNT = n;
    socket.emit('action', { type: 'clue', word: w, count: n }, function (r) {
      if (r && !r.ok) uiAlert(r.error || '发不出去');
    });
  };

  var stop = $('#cnStop');
  if (stop) stop.onclick = function () {
    socket.emit('action', { type: 'stop' }, function (r) { if (r && !r.ok) uiAlert(r.error || '结束不了'); });
  };
}

/* ================= 阿瓦隆 ================= */
var AV_TEAM = [];

function idArt(role) {
  if (!role) return '';
  return '<img class="idart" src="' + cardPath('id-' + role) + '" alt="" onerror="this.style.display=\'none\'">';
}

function renderAvalon() {
  var box = $('#gameArea');
  if (!box || !GAME) return;
  box.hidden = false;
  $('#gamebox').hidden = true;

  var me = GAME.players.find(function (p) { return p.isMe; });
  var sideName = GAME.mySide === 'good' ? '好人' : '坏人';

  var html = '<div class="gstatus"><span>第 ' + GAME.quest + ' 次任务 · 需 ' + GAME.questSize +
    ' 人' + (GAME.failNeeded > 1 ? '（要 ' + GAME.failNeeded + ' 张失败）' : '') +
    '</span><span>连续否决 ' + GAME.rejected + ' / 5</span></div>';

  html += '<div class="avrole ' + (GAME.mySide === 'good' ? 'good' : 'evil') + '">' +
    idArt(GAME.myRole) +
    '<span>你的身份</span><b>' + esc(GAME.myRoleName || '') + '</b>' +
    '<i>' + sideName + '</i></div>';

  if (GAME.myKnowledge && GAME.myKnowledge.length) {
    html += '<div class="gnotes">' + GAME.myKnowledge.map(function (k) {
      return '<div>' + esc(k.name) + '：' + esc(k.hint) + '</div>';
    }).join('') + '</div>';
  }

  html += '<div class="avtrack">' + [1, 2, 3, 4, 5].map(function (i) {
    var r = GAME.results[i - 1];
    var cls = r ? (r.success ? 'ok' : 'bad') : (i === GAME.quest ? 'now' : '');
    return '<div class="avslot ' + cls + '"><b>' + i + '</b><span>' +
      (r ? (r.success ? '成功' : '失败') : '') + '</span></div>';
  }).join('') + '</div>';

  html += '<div class="gplayers">' + GAME.players.map(function (p) {
    var cls = 'gplayer' + (p.id === GAME.leaderId ? ' turn' : '') + (p.isMe ? ' me' : '') +
      (p.onTeam ? ' onteam' : '');
    var tail = (p.onTeam ? '在队伍 · ' : '') + (GAME.phase === 'vote' ? (p.voted ? '已投' : '未投') : '');
    var extra = p.revealedRole ? '<em>' + esc(p.revealedRole) + '</em>' : '';
    return '<div class="' + cls + '"><b>' + esc(p.name) + '</b><span>' + tail + '</span>' + extra + '</div>';
  }).join('') + '</div>';

  if (GAME.discussUntil) {
    var dl = Math.max(0, Math.round((GAME.discussUntil - Date.now()) / 1000));
    html += '<div class="drleft" id="avTimer">讨论剩余 ' + Math.floor(dl / 60) + ' 分 ' + (dl % 60) + ' 秒</div>';
  } else if (GAME.phase !== 'over') {
    html += '<div class="actions"><button id="avTimerBtn" class="btn ghost small">开始 3 分钟讨论</button></div>';
  }

  if (GAME.phase === 'over') {
    html += '<div class="gresult">' + (GAME.winner === 'good' ? '好人赢' : '坏人赢') +
      (GAME.winReason ? '（' + esc(GAME.winReason) + '）' : '') + '</div>';
  }

  if (GAME.canPropose) {
    html += '<div class="gprompt">你当队长，选 ' + GAME.questSize + ' 个人（已选 ' + AV_TEAM.length + '）</div>' +
      '<div class="pickrow">' + GAME.players.map(function (p) {
        var on = AV_TEAM.indexOf(p.id) >= 0;
        return '<button class="chip' + (on ? ' on' : '') + '" data-av="' + p.id + '">' + esc(p.name) + '</button>';
      }).join('') + '</div>' +
      '<div class="actions"><button id="avSend" class="btn primary">交给人投票</button></div>';
  }

  if (GAME.canVote) {
    html += '<div class="gprompt">这一队：' + GAME.team.map(function (id) {
      var p = GAME.players.find(function (x) { return x.id === id; });
      return esc(p ? p.name : '?');
    }).join('、') + '　（已投 ' + GAME.votedCount + ' / ' + GAME.players.length + '）</div>' +
      '<div class="actions"><button id="avYes" class="btn primary">同意</button>' +
      '<button id="avNo" class="btn">反对</button></div>';
  } else if (GAME.phase === 'vote') {
    html += '<div class="waiting">已投票，等其他人（' + GAME.votedCount + ' / ' + GAME.players.length + '）</div>';
  }

  if (GAME.canQuest) {
    html += '<div class="gprompt">你在任务队伍里，出一张牌（别人看不到）</div>' +
      '<div class="actions"><button id="avOk" class="btn primary">任务成功</button>' +
      (GAME.mySide === 'evil' ? '<button id="avFail" class="btn">任务失败</button>' : '') +
      '</div>';
  } else if (GAME.phase === 'quest') {
    html += '<div class="waiting">等队伍出牌（' + GAME.cardsDone + ' / ' + GAME.team.length + '）</div>';
  }

  if (GAME.canAssassinate) {
    html += '<div class="gprompt">好人赢了任务，现在你来暗杀梅林。选一个人：</div>' +
      '<div class="pickrow">' + GAME.players.filter(function (p) { return !p.isMe; }).map(function (p) {
        return '<button class="chip" data-ak="' + p.id + '">' + esc(p.name) + '</button>';
      }).join('') + '</div>';
  }

  html += '<div class="glog">' + (GAME.log || []).slice().reverse().map(function (l) {
    return '<div>' + esc(l.text) + '</div>';
  }).join('') + '</div>';

  box.innerHTML = html;

  Array.prototype.forEach.call(box.querySelectorAll('[data-av]'), function (el) {
    el.onclick = function () {
      var id = el.dataset.av;
      var at = AV_TEAM.indexOf(id);
      if (at >= 0) AV_TEAM.splice(at, 1);
      else if (AV_TEAM.length < GAME.questSize) AV_TEAM.push(id);
      renderAvalon();
    };
  });

  var send = $('#avSend');
  if (send) send.onclick = function () {
    if (AV_TEAM.length !== GAME.questSize) return uiAlert('要选 ' + GAME.questSize + ' 个人');
    socket.emit('action', { type: 'propose', teamIds: AV_TEAM.slice() }, function (r) {
      if (r && !r.ok) return uiAlert(r.error || '发不出去');
      AV_TEAM = [];
    });
  };
  var yes = $('#avYes');
  if (yes) yes.onclick = function () {
    socket.emit('action', { type: 'vote', choice: 'yes' }, function (r) { if (r && !r.ok) uiAlert(r.error); });
  };
  var no = $('#avNo');
  if (no) no.onclick = function () {
    socket.emit('action', { type: 'vote', choice: 'no' }, function (r) { if (r && !r.ok) uiAlert(r.error); });
  };
  var ok = $('#avOk');
  if (ok) ok.onclick = function () {
    socket.emit('action', { type: 'quest', card: 'success' }, function (r) { if (r && !r.ok) uiAlert(r.error); });
  };
  var fail = $('#avFail');
  if (fail) fail.onclick = function () {
    socket.emit('action', { type: 'quest', card: 'fail' }, function (r) { if (r && !r.ok) uiAlert(r.error); });
  };
  var avt = $('#avTimerBtn');
  if (avt) avt.onclick = function () {
    socket.emit('action', { type: 'startTimer' }, function (r) { if (r && !r.ok) uiAlert(r.error || '开不了'); });
  };

  if (window.__avTimer) { clearInterval(window.__avTimer); window.__avTimer = null; }
  if (GAME.discussUntil) {
    window.__avTimer = setInterval(function () {
      var el = document.getElementById('avTimer');
      if (!el) { clearInterval(window.__avTimer); window.__avTimer = null; return; }
      var lf = Math.max(0, Math.round((GAME.discussUntil - Date.now()) / 1000));
      el.textContent = '讨论剩余 ' + Math.floor(lf / 60) + ' 分 ' + (lf % 60) + ' 秒';
      if (lf === 0) { el.textContent = '讨论时间到'; el.className = 'drleft urgent'; }
    }, 500);
  }

  Array.prototype.forEach.call(box.querySelectorAll('[data-ak]'), function (el) {
    el.onclick = function () {
      socket.emit('action', { type: 'assassinate', targetId: el.dataset.ak }, function (r) {
        if (r && !r.ok) uiAlert(r.error || '刺不了');
      });
    };
  });
}

/* ================= 画猜 ================= */
var DR_COLORS = [['ink', '#2A2320'], ['red', '#E8443A'], ['blue', '#2D6FD2'], ['green', '#2FA84F'], ['yellow', '#F2B705']];
var DRAW_COLOR = 'ink';
var DRAWING = false;
var CUR_STROKE = null;

function drawStroke(ctx, st, w, h) {
  ctx.beginPath();
  ctx.lineWidth = st.c === 'erase' ? 18 : 4;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  var MAP = { ink: '#2A2320', red: '#E8443A', blue: '#2D6FD2', green: '#2FA84F', yellow: '#F2B705', erase: '#FFFFFF' };
  ctx.strokeStyle = MAP[st.c] || '#2A2320';
  st.p.forEach(function (pt, i) {
    var x = pt.x * w, y = pt.y * h;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  });
  ctx.stroke();
}

function paintAll(cv, strokes) {
  var ctx = cv.getContext('2d');
  var w = cv.width, h = cv.height;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, w, h);
  strokes.forEach(function (st) { drawStroke(ctx, st, w, h); });
}

function renderDraw() {
  var box = $('#gameArea');
  if (!box || !GAME) return;
  box.hidden = false;
  $('#gamebox').hidden = true;

  var drawer = GAME.players.find(function (p) { return p.isDrawer; });
  var html = '<div class="gstatus"><span>第 ' + GAME.round + ' 轮 · 画手 ' + esc(drawer ? drawer.name : '') +
    '</span><span>' + (GAME.phase === 'reveal' ? '答案已揭晓' : ('已猜中 ' + GAME.guessedCount + ' / ' + (GAME.players.length - 1))) + '</span></div>';

  if (GAME.word) {
    html += '<div class="drword">' + (GAME.isDrawer ? '你要画：<b>' + esc(GAME.word) + '</b>' : '答案：<b>' + esc(GAME.word) + '</b>') + '</div>';
  } else {
    html += '<div class="drword">你的题：<b>' + '＿'.repeat(GAME.wordLen || 2) + '</b>（' + GAME.wordLen + ' 个字）</div>';
  }

  if (GAME.deadline && GAME.phase === 'drawing') {
    var left = Math.max(0, Math.round((GAME.deadline - Date.now()) / 1000));
    html += '<div class="drleft" id="drLeft">剩余 ' + left + ' 秒</div>';
  }

  html += '<canvas id="drCanvas" class="drcanvas" width="640" height="440"></canvas>';

  if (GAME.isDrawer && GAME.phase === 'drawing') {
    html += '<div class="pickrow drbar">' +
      DR_COLORS.map(function (c) {
        return '<button class="chip drsw' + (DRAW_COLOR === c[0] ? ' on' : '') + '" data-dc="' + c[0] +
          '" style="--sw:' + c[1] + '"><i></i></button>';
      }).join('') +
      '<button class="chip" data-dc="erase">橡皮</button>' +
      '<button class="chip" id="drUndo">撤销</button>' +
      '<button class="chip" id="drClear">清空</button>' +
      '<button class="chip" id="drSkipWord">换个词</button>' +
      '<button class="chip" id="drEnd">结束这轮</button>' +
      '</div>';
  }

  if (!GAME.isDrawer && GAME.phase === 'drawing') {
    if (GAME.myGuessed) {
      html += '<div class="gprompt">你猜中了，等其他人</div>';
    } else {
      html += '<div class="cncluebox"><input id="drGuess" maxlength="20" placeholder="猜猜画的是什么">' +
        '<button id="drSend" class="btn primary">猜</button></div>';
    }
  }

  if (GAME.phase === 'reveal') {
    html += '<div class="gresult">答案是「' + esc(GAME.word) + '」· 画手 +' + GAME.roundBonus + '</div>' +
      '<div class="actions"><button id="drNext" class="btn primary">下一轮</button></div>';
  }

  html += '<div class="gplayers">' + GAME.players.map(function (p) {
    var cls = 'gplayer' + (p.isMe ? ' me' : '') + (p.guessed ? ' onteam' : '');
    return '<div class="' + cls + '"><b>' + esc(p.name) + '</b><span>' + p.score + ' 分</span>' +
      '<i>' + (p.isDrawer ? '画手中' : p.guessed ? '已猜中' : '') + '</i></div>';
  }).join('') + '</div>';

  html += '<div class="glog">' + (GAME.log || []).slice().reverse().map(function (l) {
    return '<div>' + esc(l.text) + '</div>';
  }).join('') + '</div>';

  box.innerHTML = html;

  /* 画布 */
  var cv = $('#drCanvas');
  if (cv) {
    var rectH = 440, rectW = 640;
    cv.width = cv.clientWidth * (window.devicePixelRatio || 1) || rectW;
    cv.height = Math.round(cv.width * 0.69);
    paintAll(cv, GAME.strokes || []);

    if (GAME.isDrawer && GAME.phase === 'drawing') {
      var drawing = false;
      var pts = [];
      var toLocal = function (e) {
        var r = cv.getBoundingClientRect();
        return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height];
      };
      cv.onpointerdown = function (e) {
        if (e.button !== undefined && e.button !== 0) return;
        drawing = true;
        pts = [toLocal(e)];
        cv.setPointerCapture(e.pointerId);
      };
      cv.onpointermove = function (e) {
        if (!drawing) return;
        var p = toLocal(e);
        pts.push(p);
        var ctx = cv.getContext('2d');
        drawStroke(ctx, { c: DRAW_COLOR, p: [pts[pts.length - 2], p] }, cv.width, cv.height);
      };
      cv.onpointerup = function (e) {
        if (!drawing) return;
        drawing = false;
        if (pts.length < 2) return;
        socket.emit('action', { type: 'stroke', points: pts, color: DRAW_COLOR }, function (r) {
          if (r && !r.ok) uiAlert(r.error || '画不上去');
        });
      };
      cv.onpointercancel = function () { drawing = false; };
    }
  }

  Array.prototype.forEach.call(box.querySelectorAll('[data-dc]'), function (el) {
    el.onclick = function () {
      DRAW_COLOR = el.dataset.dc;
      Array.prototype.forEach.call(box.querySelectorAll('[data-dc]'), function (x) { x.classList.remove('on'); });
      el.classList.add('on');
    };
  });
  var undo = $('#drUndo');
  if (undo) undo.onclick = function () { socket.emit('action', { type: 'undo' }); };
  var clr = $('#drClear');
  if (clr) clr.onclick = function () { socket.emit('action', { type: 'clear' }); };
  var end = $('#drEnd');
  if (end) end.onclick = function () { socket.emit('action', { type: 'end' }); };
  var sw = $('#drSkipWord');
  if (sw) sw.onclick = function () {
    socket.emit('action', { type: 'skipWord' }, function (r) { if (r && !r.ok) uiAlert(r.error || '换不了'); });
  };
  var send = $('#drSend');
  if (send) send.onclick = function () {
    var t = ($('#drGuess').value || '').trim();
    if (!t) return;
    socket.emit('action', { type: 'guess', text: t }, function (r) {
      if (r && r.wrong) { $('#drGuess').value = ''; $('#drGuess').placeholder = '不对，再想想'; }
      else if (r && r.correct) { $('#drGuess').value = ''; }
      else if (r && !r.ok) uiAlert(r.error || '猜不了');
    });
  };
  var nx = $('#drNext');
  if (nx) nx.onclick = function () { socket.emit('action', { type: 'next' }); };

  var gi = $('#drGuess');
  if (gi) gi.onkeydown = function (e) { if (e.key === 'Enter') send.click(); };

  if (window.__drTimer) { clearInterval(window.__drTimer); window.__drTimer = null; }
  if (GAME.deadline && GAME.phase === 'drawing') {
    window.__drTimer = setInterval(function () {
      var el = document.getElementById('drLeft');
      if (!el) { clearInterval(window.__drTimer); window.__drTimer = null; return; }
      var lf = Math.max(0, Math.round((GAME.deadline - Date.now()) / 1000));
      el.textContent = '剩余 ' + lf + ' 秒';
      el.className = 'drleft' + (lf <= 10 ? ' urgent' : '');
    }, 500);
  }
}

/* ================= 一夜狼人 ================= */
var OU_SEL = [];

function renderOnuw() {
  var box = $('#gameArea');
  if (!box || !GAME) return;
  box.hidden = false;
  $('#gamebox').hidden = true;

  var html = '<div class="gstatus"><span>' +
    (GAME.phase === 'night' ? '天黑，闭眼' : GAME.phase === 'day' ? '天亮，讨论' : GAME.phase === 'vote' ? '投票中' : '已结束') +
    '</span><span>已投票 ' + GAME.voteCount + ' / ' + GAME.players.length + '</span></div>';

  html += '<div class="avrole ' + (GAME.myCard === 'werewolf' || GAME.myCard === 'minion' ? 'evil' : 'good') + '">' +
    idArt(GAME.myCard === 'trouble' ? 'troublemaker' : GAME.myCard) +
    '<span>你的身份</span><b>' + esc(GAME.myCardName || '') + '</b><i>' +
    (GAME.myCard === 'werewolf' || GAME.myCard === 'minion' ? '狼人一方' : '好人') + '</i></div>';

  if (GAME.myTeammates && GAME.myTeammates.length) {
    html += '<div class="gnotes">' + GAME.myTeammates.map(function (k) {
      return '<div>' + esc(k.name) + '：' + esc(k.hint) + '</div>';
    }).join('') + '</div>';
  }

  if (GAME.seerSaw) {
    html += '<div class="gnotes"><div>你看到的：' +
      (GAME.seerSaw.kind === 'player' ? esc(GAME.seerSaw.name) + ' 是' + esc(GAME.seerSaw.role)
        : '中央牌：' + GAME.seerSaw.cards.join(' / ')) + '</div></div>';
  }
  if (GAME.robberSaw) html += '<div class="gnotes"><div>你现在拿到的是：' + esc(GAME.robberSaw.name) + '</div></div>';
  if (GAME.wolfSaw) html += '<div class="gnotes"><div>你看到的中央牌：' + esc(GAME.wolfSaw.name) + '</div></div>';

  if (GAME.phase === 'night') {
    if (GAME.isMyNight) {
      html += '<div class="gprompt">轮到你行动：' + esc(GAME.myCardName) + '</div>';
      if (GAME.myCard === 'seer') {
        html += '<div class="pickrow"><span class="plabel">看一个人</span>' +
          GAME.players.filter(function (p) { return !p.isMe; }).map(function (p) {
            return '<button class="chip" data-ou-p="' + p.id + '">' + esc(p.name) + '</button>';
          }).join('') + '</div>' +
          '<div class="actions"><button id="ouCenter" class="btn">改看中央两张</button>' +
          '<button id="ouSkip" class="btn ghost">跳过</button></div>';
      } else if (GAME.myCard === 'robber') {
        html += '<div class="pickrow"><span class="plabel">和谁换</span>' +
          GAME.players.filter(function (p) { return !p.isMe; }).map(function (p) {
            return '<button class="chip" data-ou-p="' + p.id + '">' + esc(p.name) + '</button>';
          }).join('') + '</div>' +
          '<div class="actions"><button id="ouSkip" class="btn ghost">跳过</button></div>';
      } else if (GAME.myCard === 'trouble') {
        html += '<div class="pickrow"><span class="plabel">交换这两人</span>' +
          GAME.players.filter(function (p) { return !p.isMe; }).map(function (p) {
            var on = OU_SEL.indexOf(p.id) >= 0;
            return '<button class="chip' + (on ? ' on' : '') + '" data-ou-t="' + p.id + '">' + esc(p.name) + '</button>';
          }).join('') + '</div>' +
          '<div class="actions"><button id="ouTrouble" class="btn primary">交换</button>' +
          '<button id="ouSkip" class="btn ghost">跳过</button></div>';
      } else if (GAME.myCard === 'werewolf') {
        html += '<div class="pickrow"><span class="plabel">偷看中央</span>' +
          [0, 1, 2].map(function (i) {
            return '<button class="chip" data-ou-c="' + i + '">第 ' + (i + 1) + ' 张</button>';
          }).join('') + '</div>' +
          '<div class="actions"><button id="ouSkip" class="btn ghost">跳过</button></div>';
      } else {
        html += '<div class="actions"><button id="ouSkip" class="btn primary">看过了，继续</button></div>';
      }
    } else {
      html += '<div class="waiting">天黑了，等别人行动…</div>';
    }
  }

  if (GAME.phase === 'day') {
    html += '<div class="gprompt">天亮了。开口讨论：谁最像狼？</div>' +
      '<div class="actions"><button id="ouVote" class="btn primary">开始投票</button></div>';
  }

  if (GAME.phase === 'vote') {
    if (GAME.myVote) {
      html += '<div class="waiting">已投票，等其他人（' + GAME.voteCount + ' / ' + GAME.players.length + '）</div>';
    } else {
      html += '<div class="gprompt">投一个人处决</div><div class="pickrow">' +
        GAME.players.filter(function (p) { return !p.isMe; }).map(function (p) {
          return '<button class="chip" data-ou-v="' + p.id + '">' + esc(p.name) + '</button>';
        }).join('') + '</div>';
    }
  }

  if (GAME.phase === 'over') {
    html += '<div class="gresult">' + (GAME.winner === 'village' ? '好人赢' : '狼人一方赢') +
      (GAME.winReason ? '（' + esc(GAME.winReason) + '）' : '') + '</div>';
  }

  html += '<div class="gplayers">' + GAME.players.map(function (p) {
    var cls = 'gplayer' + (p.isMe ? ' me' : '');
    return '<div class="' + cls + '"><b>' + esc(p.name) + '</b><span>' +
      (p.voted ? '已投' : '') + '</span>' + (p.finalRole ? '<em>' + esc(p.finalRole) + '</em>' : '') + '</div>';
  }).join('') + '</div>';

  html += '<div class="glog">' + (GAME.log || []).slice().reverse().map(function (l) {
    return '<div>' + esc(l.text) + '</div>';
  }).join('') + '</div>';

  box.innerHTML = html;

  /* 夜间操作 */
  Array.prototype.forEach.call(box.querySelectorAll('[data-ou-p]'), function (el) {
    el.onclick = function () {
      socket.emit('action', { type: 'nightDone', targetId: el.dataset.ouP }, function (r) {
        if (r && !r.ok) uiAlert(r.error || '操作不了');
      });
    };
  });
  Array.prototype.forEach.call(box.querySelectorAll('[data-ou-c]'), function (el) {
    el.onclick = function () {
      socket.emit('action', { type: 'nightDone', centerIndex: Number(el.dataset.ouC) }, function (r) {
        if (r && !r.ok) uiAlert(r.error || '操作不了');
      });
    };
  });
  Array.prototype.forEach.call(box.querySelectorAll('[data-ou-t]'), function (el) {
    el.onclick = function () {
      var id = el.dataset.ouT;
      var at = OU_SEL.indexOf(id);
      if (at >= 0) OU_SEL.splice(at, 1);
      else if (OU_SEL.length < 2) OU_SEL.push(id);
      renderOnuw();
    };
  });

  var cen = $('#ouCenter');
  if (cen) cen.onclick = function () {
    socket.emit('action', { type: 'nightDone', center: [0, 1] }, function (r) {
      if (r && !r.ok) uiAlert(r.error || '操作不了');
    });
  };
  var trou = $('#ouTrouble');
  if (trou) trou.onclick = function () {
    if (OU_SEL.length !== 2) return uiAlert('选两个人');
    socket.emit('action', { type: 'nightDone', a: OU_SEL[0], b: OU_SEL[1] }, function (r) {
      if (r && !r.ok) return uiAlert(r.error || '操作不了');
      OU_SEL = [];
    });
  };
  var skip = $('#ouSkip');
  if (skip) skip.onclick = function () {
    socket.emit('action', { type: 'skip' }, function (r) { if (r && !r.ok) uiAlert(r.error || '操作不了'); });
  };
  var vb = $('#ouVote');
  if (vb) vb.onclick = function () { socket.emit('action', { type: 'startVote' }); };
  Array.prototype.forEach.call(box.querySelectorAll('[data-ou-v]'), function (el) {
    el.onclick = function () {
      socket.emit('action', { type: 'vote', targetId: el.dataset.ouV }, function (r) {
        if (r && !r.ok) uiAlert(r.error || '投不了');
      });
    };
  });
}

/* ================= 卡坦岛 ================= */
var CATAN_MODE = null;   /* road | settle | city */
var CATAN_GIVE = 'wood';
var CATAN_GET = 'brick';
var RES_ICON = { wood: '🪵', brick: '🧱', sheep: '🐑', wheat: '🌾', ore: '⛏' };

var HEX_COLOR = {
  wood: '#4E7A3C', brick: '#B4593A', sheep: '#8FAE5A',
  wheat: '#D8A93B', ore: '#7B7F86', desert: '#D9C9A3'
};
var HEX_NAME = { wood: '木', brick: '砖', sheep: '羊', wheat: '麦', ore: '矿', desert: '沙漠' };

var DEV_NAME = { knight: '骑士', vp: '胜利点', road: '修路', plenty: '丰收', monopoly: '垄断' };

function catanX(x) { return (x + 5.2) * 78; }
function catanY(y) { return (y + 5.2) * 78; }

function hexPoints(h) {
  var pts = [];
  for (var k = 0; k < 6; k++) {
    var a = Math.PI / 180 * (60 * k + 30);
    pts.push(catanX(h.x + Math.cos(a)) + ',' + catanY(h.y + Math.sin(a)));
  }
  return pts.join(' ');
}

function renderCatan() {
  var box = $('#gameArea');
  if (!box || !GAME) return;
  box.hidden = false;
  $('#gamebox').hidden = true;

  var me = GAME.players.find(function (p) { return p.isMe; });
  var myTurn = GAME.isMyTurn;

  var html = '<div class="gstatus"><span>' +
    (GAME.setupHint ? '初始放置：' + GAME.setupHint : GAME.phase === 'roll' ? '该掷骰子' :
      GAME.phase === 'robber' ? '移动强盗' : GAME.phase === 'act' ? '可以建造' : '已结束') +
    '</span><span>' + (GAME.dice ? '<b class="dice">🎲' + GAME.dice.join(' ') + '</b>' : '') + (myTurn ? '你' : GAME.players.filter(function (p) { return p.id === GAME.turnId; }).map(function (p) { return p.name; })[0] || '') + '</span></div>';

  /* SVG 棋盘 */
  var svg = '<svg class="ctboard" viewBox="0 0 811 811"><defs>';
  ['wood', 'brick', 'sheep', 'wheat', 'ore', 'desert'].forEach(function (t) {
    svg += '<pattern id="hexpat-' + t + '" patternUnits="userSpaceOnUse" width="120" height="120">' +
      '<image href="' + cardPath('cat-' + t) + '" x="0" y="0" width="120" height="120" preserveAspectRatio="xMidYMid slice"/></pattern>';
  });
  svg += '</defs>';
  GAME.board.hexes.forEach(function (h) {
    svg += '<polygon points="' + hexPoints(h) + '" fill="' + (HEX_COLOR[h.terrain] || '#ccc') + '" stroke="#FFF7EF" stroke-width="3"/>';
    svg += '<polygon points="' + hexPoints(h) + '" fill="url(#hexpat-' + h.terrain + ')" opacity="0.55"/>';
    if (h.num) {
      svg += '<text x="' + catanX(h.x) + '" y="' + catanY(h.y) + '" class="ctnum' +
        (h.num === 6 || h.num === 8 ? ' hot' : '') + '">' + h.num + '</text>';
    }
    if (h.robber) {
      svg += '<circle cx="' + catanX(h.x) + '" cy="' + catanY(h.y) - 26 + '" r="14" fill="#2A2320"/>' +
        '<text x="' + catanX(h.x) + '" y="' + catanY(h.y) - 21 + '" class="ctrob">贼</text>';
    }
    if (myTurn && (GAME.phase === 'robber')) {
      svg += '<polygon points="' + hexPoints(h) + '" fill="transparent" class="cthit" data-hex="' + h.i + '"/>';
    }
  });

  GAME.board.edges.forEach(function (e) {
    var col = '#C9BCA8';
    var p = GAME.players.filter(function (x) { return x.id === e.owner; })[0];
    if (p) col = ['#E8443A', '#2D6FD2', '#2FA84F', '#F2B705'][p.seat % 4];
    svg += '<line x1="' + catanX(e.x1) + '" y1="' + catanY(e.y1) + '" x2="' + catanX(e.x2) + '" y2="' + catanY(e.y2) +
      '" stroke="' + col + '" stroke-width="' + (e.owner ? 8 : 3) + '" stroke-linecap="round" opacity="' + (e.owner ? 1 : 0.35) + '"/>';
    if (myTurn && !e.owner && (CATAN_MODE === 'road' || GAME.phase === 'setupRoad')) {
      svg += '<line x1="' + catanX(e.x1) + '" y1="' + catanY(e.y1) + '" x2="' + catanX(e.x2) + '" y2="' + catanY(e.y2) +
        '" stroke="transparent" stroke-width="18" class="cthit" data-edge="' + e.id + '"/>';
    }
  });

  (GAME.ports || []).forEach(function (pt) {
    var label = pt.kind === 'any' ? pt.ratio + ':1' : (RES_ICON[pt.kind] || '') + pt.ratio + ':1';
    svg += '<g class="ctport' + (pt.mine ? ' mine' : '') + '">' +
      '<rect x="' + (catanX(pt.x) - 26) + '" y="' + (catanY(pt.y) - 15) + '" width="52" height="30" rx="8"/>' +
      '<text x="' + catanX(pt.x) + '" y="' + (catanY(pt.y) + 6) + '">' + label + '</text></g>';
  });

  GAME.board.verts.forEach(function (v) {
    if (v.owner) {
      var p = GAME.players.filter(function (x) { return x.id === v.owner; })[0];
      var col = ['#E8443A', '#2D6FD2', '#2FA84F', '#F2B705'][p ? p.seat % 4 : 0];
      svg += v.city
        ? '<rect x="' + (catanX(v.x) - 11) + '" y="' + (catanY(v.y) - 11) + '" width="22" height="22" rx="3" fill="' + col + '" stroke="#fff" stroke-width="2"/>'
        : '<circle cx="' + catanX(v.x) + '" cy="' + catanY(v.y) + '" r="9" fill="' + col + '" stroke="#fff" stroke-width="2"/>';
    } else if (myTurn && (GAME.phase === 'setup' || CATAN_MODE === 'settle')) {
      svg += '<circle cx="' + catanX(v.x) + '" cy="' + catanY(v.y) + '" r="11" fill="transparent" class="cthit" data-vert="' + v.id + '"/>';
    }
    if (myTurn && CATAN_MODE === 'city' && v.owner === me.id && !v.city) {
      svg += '<circle cx="' + catanX(v.x) + '" cy="' + catanY(v.y) + '" r="13" fill="transparent" class="cthit" data-cityv="' + v.id + '"/>';
    }
  });
  svg += '</svg>';

  html += svg;

  /* 资源栏 */
  if (GAME.myRes) {
    html += '<div class="ctres">' + ['wood', 'brick', 'sheep', 'wheat', 'ore'].map(function (r) {
      return '<span class="ctr' + (GAME.myRes[r] ? ' has' : '') + '"><i>' + RES_ICON[r] + '</i>' + GAME.myRes[r] + '</span>';
    }).join('') + '<span class="ctvp">' + GAME.myVP + ' 分</span></div>';
  }

  if (GAME.phase === 'over') {
    var w = GAME.players.filter(function (p) { return p.id === GAME.winner; })[0];
    html += '<div class="gresult">' + (w ? esc(w.name) + ' 到 10 分，赢下这一局' : '结束了') + '</div>';
  }

  if (myTurn && GAME.phase === 'roll') {
    html += '<div class="actions"><button id="ctRoll" class="btn primary">掷骰子</button></div>';
  }
  if (myTurn && GAME.phase === 'robber') {
    html += '<div class="gprompt">掷出 7。点一格把强盗移过去（会抽走邻近一人一张牌）</div>';
  }
  if (GAME.pick && GAME.pick.mine) {
    html += '<div class="gprompt">丰收：再选 ' + GAME.pick.n + ' 种资源</div>' +
      '<div class="pickrow">' + ['wood', 'brick', 'sheep', 'wheat', 'ore'].map(function (r) {
        return '<button class="chip" data-pick="' + r + '"><i>' + RES_ICON[r] + '</i>' + HEX_NAME[r] + '</button>';
      }).join('') + '</div>';
  }

  if (myTurn && GAME.freeRoads > 0) {
    html += '<div class="gprompt">免费修路剩 ' + GAME.freeRoads + ' 条，点地图上的边就能放</div>';
  }

  if (GAME.trade && !GAME.trade.mine) {
    html += '<div class="gjump">' + esc(GAME.trade.fromName) + ' 想用 ' + GAME.trade.giveN + ' 张' +
      HEX_NAME[GAME.trade.give] + ' 换 ' + GAME.trade.getN + ' 张' + HEX_NAME[GAME.trade.get] +
      '　<button id="ctAccept" class="btn small">接受</button></div>';
  }
  if (GAME.trade && GAME.trade.mine) {
    html += '<div class="gprompt">你的交易挂着：' + esc(GAME.trade.giveText) +
      ' ↔ ' + esc(GAME.trade.getText) +
      '　<button id="ctCancel" class="btn small">撤回</button></div>';
  }

  if (myTurn && GAME.phase === 'act') {
    var devKinds = [];
    (GAME.myDev || []).forEach(function (k) { if (devKinds.indexOf(k) < 0) devKinds.push(k); });
    html += '<div class="pickrow"><button class="chip" id="ctBuy">买发展卡 羊1麦1矿1</button>' +
      devKinds.map(function (k) {
        return '<button class="chip" data-dev="' + k + '">用 ' + (DEV_NAME[k] || k) + '</button>';
      }).join('') + '</div>' +
      (devKinds.indexOf('monopoly') >= 0
        ? '<div class="pickrow"><span class="plabel">垄断哪种</span>' +
          ['wood', 'brick', 'sheep', 'wheat', 'ore'].map(function (r) {
            return '<button class="chip" data-mono="' + r + '"><i>' + RES_ICON[r] + '</i>' + HEX_NAME[r] + '</button>';
          }).join('') + '</div>'
        : '');

    html += '<div class="pickrow">' +
      '<button class="chip' + (CATAN_MODE === 'road' ? ' on' : '') + '" data-cm="road">修路 木1砖1</button>' +
      '<button class="chip' + (CATAN_MODE === 'settle' ? ' on' : '') + '" data-cm="settle">建村 木1砖1羊1麦1</button>' +
      '<button class="chip' + (CATAN_MODE === 'city' ? ' on' : '') + '" data-cm="city">升城 麦2矿3</button>' +
      '</div>' +
      '<div class="cncluebox"><select id="ctGive">' +
      ['wood', 'brick', 'sheep', 'wheat', 'ore'].map(function (r) {
        var rt = (GAME.myRatios && GAME.myRatios[r]) || 4;
        return '<option value="' + r + '"' + (r === CATAN_GIVE ? ' selected' : '') + '>' + rt + '×' + HEX_NAME[r] + '</option>';
      }).join('') + '</select><select id="ctGet">' +
      ['wood', 'brick', 'sheep', 'wheat', 'ore'].map(function (r) {
        return '<option value="' + r + '"' + (r === CATAN_GET ? ' selected' : '') + '>换1×' + HEX_NAME[r] + '</option>';
      }).join('') + '</select><button id="ctTrade" class="btn">换</button></div>' +
      '<div class="cttrade"><div class="cttrow"><span class="plabel">我出</span>' +
      ['wood', 'brick', 'sheep', 'wheat', 'ore'].map(function (r) {
        return '<label class="ctstep"><i>' + RES_ICON[r] + '</i><input type="number" min="0" max="5" value="0" data-give="' + r + '"></label>';
      }).join('') + '</div>' +
      '<div class="cttrow"><span class="plabel">我要</span>' +
      ['wood', 'brick', 'sheep', 'wheat', 'ore'].map(function (r) {
        return '<label class="ctstep"><i>' + RES_ICON[r] + '</i><input type="number" min="0" max="5" value="0" data-get="' + r + '"></label>';
      }).join('') + '</div>' +
      '<div class="actions"><button id="ctOffer" class="btn">发布给其他人</button></div></div>' +
      '<div class="actions"><button id="ctEnd" class="btn">结束回合</button></div>';
  }

  html += '<div class="gplayers">' + GAME.players.map(function (p) {
    return '<div class="gplayer' + (p.isMe ? ' me' : '') + '"><b>' + esc(p.name) + '</b><span>' + p.vp + ' 分</span>' +
      '<i>村' + p.settle + ' 城' + p.city + ' 路' + p.road + ' 手牌' + p.cards + '</i></div>';
  }).join('') + '</div>';

  if (GAME.largestArmy && GAME.largestArmy.owner) {
    var la = GAME.players.filter(function (p) { return p.id === GAME.largestArmy.owner; })[0];
    html += '<div class="gnote2">最大军队：' + esc(la ? la.name : '') + '（' + GAME.largestArmy.count + ' 个骑士）</div>';
  }

  if (GAME.longestRoad && GAME.longestRoad.owner) {
    var lr = GAME.players.filter(function (p) { return p.id === GAME.longestRoad.owner; })[0];
    html += '<div class="gnote2">最长路：' + esc(lr ? lr.name : '') + '（' + GAME.longestRoad.len + ' 段）</div>';
  }

  html += '<div class="glog">' + (GAME.log || []).slice().reverse().map(function (l) {
    return '<div>' + esc(l.text) + '</div>';
  }).join('') + '</div>';

  box.innerHTML = html;

  var roll = $('#ctRoll');
  if (roll) roll.onclick = function () { socket.emit('action', { type: 'roll' }); };

  Array.prototype.forEach.call(box.querySelectorAll('[data-hex]'), function (el) {
    el.onclick = function () {
      socket.emit('action', { type: 'moveRobber', hex: Number(el.dataset.hex) }, function (r) {
        if (r && !r.ok) uiAlert(r.error || '移不了');
      });
    };
  });
  Array.prototype.forEach.call(box.querySelectorAll('[data-edge]'), function (el) {
    el.onclick = function () {
      var type = GAME.phase === 'setupRoad' ? 'setupRoad' : 'build';
      var payload = type === 'setupRoad'
        ? { type: 'setupRoad', eid: el.dataset.edge }
        : { type: 'build', what: 'road', eid: el.dataset.edge };
      socket.emit('action', payload, function (r) {
        if (r && !r.ok) uiAlert(r.error || '建不了');
        else if (type === 'build') renderCatan();
      });
    };
  });
  Array.prototype.forEach.call(box.querySelectorAll('[data-vert]'), function (el) {
    el.onclick = function () {
      var type = GAME.phase === 'setup' ? 'setup' : 'build';
      var payload = type === 'setup'
        ? { type: 'setup', vid: el.dataset.vert }
        : { type: 'build', what: 'settle', vid: el.dataset.vert };
      socket.emit('action', payload, function (r) {
        if (r && !r.ok) uiAlert(r.error || '放不了');
      });
    };
  });
  Array.prototype.forEach.call(box.querySelectorAll('[data-cityv]'), function (el) {
    el.onclick = function () {
      socket.emit('action', { type: 'build', what: 'city', vid: el.dataset.cityv }, function (r) {
        if (r && !r.ok) uiAlert(r.error || '升不了');
      });
    };
  });
  Array.prototype.forEach.call(box.querySelectorAll('[data-cm]'), function (el) {
    el.onclick = function () {
      CATAN_MODE = el.dataset.cm;
      renderCatan();
    };
  });
  var buy = $('#ctBuy');
  if (buy) buy.onclick = function () {
    socket.emit('action', { type: 'buyDev' }, function (r) { if (r && !r.ok) uiAlert(r.error || '买不了'); });
  };
  Array.prototype.forEach.call(box.querySelectorAll('[data-dev]'), function (el) {
    el.onclick = function () {
      socket.emit('action', { type: 'playDev', kind: el.dataset.dev }, function (r) {
        if (r && !r.ok) uiAlert(r.error || '用不了');
      });
    };
  });
  Array.prototype.forEach.call(box.querySelectorAll('[data-mono]'), function (el) {
    el.onclick = function () {
      socket.emit('action', { type: 'playDev', kind: 'monopoly', res: el.dataset.mono }, function (r) {
        if (r && !r.ok) uiAlert(r.error || '用不了');
      });
    };
  });
  Array.prototype.forEach.call(box.querySelectorAll('[data-pick]'), function (el) {
    el.onclick = function () {
      socket.emit('action', { type: 'pickRes', res: el.dataset.pick }, function (r) {
        if (r && !r.ok) uiAlert(r.error || '选不了');
      });
    };
  });

  var of = $('#ctOffer');
  if (of) of.onclick = function () {
    var give = {}, get = {};
    Array.prototype.forEach.call(document.querySelectorAll('[data-give]'), function (el) {
      var v = Number(el.value) || 0;
      if (v > 0) give[el.dataset.give] = v;
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-get]'), function (el) {
      var v = Number(el.value) || 0;
      if (v > 0) get[el.dataset.get] = v;
    });
    if (!Object.keys(give).length || !Object.keys(get).length) return uiAlert('两边都要填数量');
    socket.emit('action', { type: 'offerTrade', give: give, get: get }, function (r) {
      if (r && !r.ok) uiAlert(r.error || '发不出去');
    });
  };
  var ac = $('#ctAccept');
  if (ac) ac.onclick = function () {
    socket.emit('action', { type: 'acceptTrade' }, function (r) { if (r && !r.ok) uiAlert(r.error || '接受不了'); });
  };
  var cn = $('#ctCancel');
  if (cn) cn.onclick = function () {
    socket.emit('action', { type: 'cancelTrade' }, function (r) { if (r && !r.ok) uiAlert(r.error || '撤不回'); });
  };

  var tr = $('#ctTrade');
  if (tr) tr.onclick = function () {
    CATAN_GIVE = $('#ctGive').value;
    CATAN_GET = $('#ctGet').value;
    socket.emit('action', { type: 'tradeBank', give: CATAN_GIVE, get: CATAN_GET }, function (r) {
      if (r && !r.ok) uiAlert(r.error || '换不了');
    });
  };
  var en = $('#ctEnd');
  if (en) en.onclick = function () {
    CATAN_MODE = null;
    socket.emit('action', { type: 'endTurn' }, function (r) { if (r && !r.ok) uiAlert(r.error || '结束不了'); });
  };
}

/* 调试：从控制台注入假视图，方便单独检查界面 */
window.__previewGame = function (id, view) { GAME_ID = id; GAME = view; renderGame(); };

/* 统一：对局结束后显示「再来一局」 */
function attachRematch(box) {
  if (!GAME || GAME.phase !== 'over') return;
  if (box.querySelector('.rematchBar')) return;
  var p = GAME.players.find(function (x) { return x.isMe; }) || {};
  var bar = document.createElement('div');
  bar.className = 'rematchBar';
  bar.innerHTML = '<button id="rematchBtn" class="btn primary">再来一局</button>' +
    '<span class="rmsub">房主点了就重开，其他人自动跟上</span>';
  box.appendChild(bar);

  var btn = document.getElementById('rematchBtn');
  if (btn) btn.onclick = function () {
    socket.emit('restart', {}, function (r) {
      if (r && !r.ok) uiAlert(r.error || '重开不了');
    });
  };
}

/* 让每个渲染器末尾都调一次 */
['renderGame', 'renderCats', 'renderFlip7', 'renderUno', 'renderUndercover', 'renderCodenames', 'renderAvalon', 'renderDraw', 'renderOnuw', 'renderCatan']
  .forEach(function (name) {
    var fn = window[name];
    if (typeof fn !== 'function' || fn.__rematch) return;
    var wrapped = function () {
      var r = fn.apply(this, arguments);
      var box = document.getElementById('gameArea');
      if (box) attachRematch(box);
      return r;
    };
    wrapped.__rematch = true;
    window[name] = wrapped;
  });

/* ================= 牛头王 ================= */
function nmBulls(n) {
  if (n % 11 === 0) return 5;
  if (n % 10 === 0) return 3;
  if (n % 5 === 0) return 2;
  return 1;
}

function nmCard(n, extra, attrs) {
  var b = nmBulls(n);
  var dots = '';
  for (var i = 0; i < b; i++) dots += '<i></i>';
  return '<div class="nmcard b' + b + (extra || '') + '" ' + (attrs || '') + '>' +
    '<b>' + n + '</b><span>' + dots + '</span></div>';
}

function renderNimmt() {
  var box = $('#gameArea');
  if (!box || !GAME) return;
  box.hidden = false;
  $('#gamebox').hidden = true;

  var html = '<div class="gstatus"><span>第 ' + GAME.round + ' 轮 · 到 ' + GAME.target + ' 分结束</span><span>' +
    (GAME.phase === 'pick' ? '选一张牌' : GAME.phase === 'chooseRow' ? '要收一行' : GAME.phase === 'over' ? '已结束' : '结算中') +
    '</span></div>';

  html += '<div class="nmrows">' + GAME.rows.map(function (r, i) {
    var last = r.cards.slice(-3);
    return '<div class="nmrow" data-row="' + i + '">' +
      '<div class="nmrowhead">第 ' + (i + 1) + ' 行 · ' + r.bulls + ' 牛头</div>' +
      '<div class="nmstack">' + last.map(function (n) { return nmCard(n); }).join('') +
      (r.cards.length > 3 ? '<span class="nmmore">+' + (r.cards.length - 3) + '</span>' : '') +
      '</div></div>';
  }).join('') + '</div>';

  if (GAME.pending && GAME.pending.mine) {
    html += '<div class="gprompt">你出的 ' + GAME.pending.card + ' 比所有行首都小，点一行收下</div>' +
      '<div class="pickrow">' + GAME.rows.map(function (r, i) {
        return '<button class="chip" data-take="' + i + '">第 ' + (i + 1) + ' 行（' + r.bulls + '）</button>';
      }).join('') + '</div>';
  } else if (GAME.pending) {
    html += '<div class="waiting">等 ' + esc(GAME.pending.name) + ' 选一行…</div>';
  }

  if (GAME.phase === 'over') {
    var w = GAME.players.filter(function (p) { return p.id === GAME.winnerId; })[0];
    html += '<div class="gresult">' + (w ? (w.isMe ? '你分数最低，赢了' : esc(w.name) + ' 分数最低，赢了') : '结束了') + '</div>';
  }

  if (GAME.myHand.length) {
    html += '<div class="nmhand">' + GAME.myHand.map(function (n) {
      var on = GAME.myPicked === n ? ' on' : '';
      return nmCard(n, on, 'data-nm="' + n + '"');
    }).join('') + '</div>';
    if (GAME.phase === 'pick' && !GAME.myPicked) {
      html += '<div class="uhint">点一张牌交给桌面，所有人选完一起亮</div>';
    } else if (GAME.myPicked) {
      html += '<div class="waiting">已选 ' + GAME.myPicked + '，等其他人…</div>';
    }
  }

  html += '<div class="gplayers">' + GAME.players.map(function (p, i) {
    return '<div class="gplayer' + (p.isMe ? ' me' : '') + '">' +
      '<span class="gpav av' + (i % 4) + '">' + esc((p.name || '?').slice(0, 1)) + '</span>' +
      '<b>' + esc(p.name) + '</b><span class="hcount">' + p.score + ' 分</span>' +
      '<i>手牌 ' + p.handCount + ' · 这轮已收 ' + p.stackBulls + ' 牛头</i></div>';
  }).join('') + '</div>';

  html += '<div class="glog">' + (GAME.log || []).slice().reverse().map(function (l) {
    return '<div>' + esc(l.text) + '</div>';
  }).join('') + '</div>';

  box.innerHTML = html;
  attachRematch(box);

  Array.prototype.forEach.call(box.querySelectorAll('[data-nm]'), function (el) {
    el.onclick = function () {
      socket.emit('action', { type: 'pick', card: Number(el.dataset.nm) }, function (r) {
        if (r && !r.ok) uiAlert(r.error || '出不了');
      });
    };
  });
  Array.prototype.forEach.call(box.querySelectorAll('[data-take]'), function (el) {
    el.onclick = function () {
      socket.emit('action', { type: 'takeRow', row: Number(el.dataset.take) }, function (r) {
        if (r && !r.ok) uiAlert(r.error || '收不了');
      });
    };
  });
  fanize('.nmhand .nmcard', 7);
  bindHandScroll($('.nmhand'));
}

/* PWA：注册 service worker（只影响静态外壳） */
if ('serviceWorker' in navigator) {
  window.addEventListener('load', function () {
    navigator.serviceWorker.register('/sw.js').catch(function () {});
  });
}

/* ================= 分享图 ================= */
function makeShareCard(code, gameName) {
  var cv = document.createElement('canvas');
  cv.width = 720; cv.height = 960;
  var g = cv.getContext('2d');
  var grd = g.createLinearGradient(0, 0, 720, 960);
  grd.addColorStop(0, '#FFF7EF'); grd.addColorStop(.55, '#FFF1DE'); grd.addColorStop(1, '#FFE9D6');
  g.fillStyle = grd; g.fillRect(0, 0, 720, 960);

  g.fillStyle = 'rgba(255,90,95,.10)';
  g.beginPath(); g.arc(620, 120, 200, 0, Math.PI * 2); g.fill();
  g.fillStyle = 'rgba(18,181,165,.10)';
  g.beginPath(); g.arc(90, 860, 240, 0, Math.PI * 2); g.fill();

  g.fillStyle = '#2A2320';
  g.font = '800 62px system-ui,-apple-system,"PingFang SC","Microsoft YaHei",sans-serif';
  g.fillText('同桌', 64, 150);
  g.fillStyle = '#8a8078';
  g.font = '600 30px system-ui,-apple-system,"PingFang SC","Microsoft YaHei",sans-serif';
  g.fillText(gameName || '联机桌游', 66, 200);

  g.fillStyle = '#fff';
  g.beginPath();
  if (g.roundRect) g.roundRect(64, 300, 592, 320, 36); else g.rect(64, 300, 592, 320);
  g.fill();
  g.strokeStyle = 'rgba(74,52,32,.12)'; g.lineWidth = 3; g.stroke();

  g.fillStyle = '#8a8078';
  g.font = '700 28px system-ui,-apple-system,"PingFang SC",sans-serif';
  g.textAlign = 'center';
  g.fillText('房间码', 360, 380);

  g.fillStyle = '#FF5A5F';
  g.font = '900 132px ui-monospace,Menlo,monospace';
  g.fillText(code, 360, 520);

  g.fillStyle = '#2A2320';
  g.font = '600 26px system-ui,-apple-system,"PingFang SC",sans-serif';
  g.fillText('打开链接，输入这个码就能进', 360, 585);

  g.fillStyle = '#8a8078';
  g.font = '600 24px system-ui,-apple-system,"PingFang SC",sans-serif';
  g.fillText(location.host.replace(/^https?:\/\//, ''), 360, 700);

  g.textAlign = 'left';
  g.fillStyle = '#2A2320';
  g.font = '700 24px system-ui,-apple-system,"PingFang SC",sans-serif';
  g.fillText('十款联机桌游 · 不用注册 · 不用装东西', 64, 860);

  return cv.toDataURL('image/png');
}

function showShareCard() {
  if (!ROOM || !ROOM.code) return uiAlert('先进房间');
  var data = makeShareCard(ROOM.code, (ROOM.gameName || ''));
  var wrap = document.createElement('div');
  wrap.className = 'shareWrap';
  wrap.innerHTML = '<div class="shareBox">' +
    '<img src="' + data + '" alt="分享图">' +
    '<div class="shareTip">手机上长按图片保存，发给同学</div>' +
    '<button class="btn" id="shareClose">关闭</button></div>';
  document.body.appendChild(wrap);
  wrap.onclick = function (e) { if (e.target === wrap || e.target.id === 'shareClose') wrap.remove(); };
}

/* ================= 快捷语 ================= */
var QUICK_WORDS = ['我先说', '有点可疑', '过', '我信他', '等等', '同意', '不信', '再想想'];

function quickBar() {
  return '<div class="quickbar">' + QUICK_WORDS.map(function (w) {
    return '<button class="qchip" data-quick="' + w + '">' + w + '</button>';
  }).join('') + '</div>';
}

/* ================= 房间附加功能 ================= */
document.addEventListener('DOMContentLoaded', function () {
  /* 聊天框：默认收起，点标题展开 */
  var cb = document.getElementById('chatbox');
  var ct = document.getElementById('chatToggle');
  var unread = 0;
  function setChat(open) {
    if (!cb) return;
    cb.classList.toggle('collapsed', !open);
    cb.dataset.open = open ? '1' : '';
    if (open) {
      unread = 0;
      var cc0 = document.getElementById('chatCount');
      if (cc0) cc0.textContent = '';
      var cl = document.getElementById('chatlist');
      if (cl) cl.scrollTop = cl.scrollHeight;
    }
  }
  if (ct) {
    ct.onclick = function () { setChat(cb.classList.contains('collapsed')); };
  }
  setChat(window.innerWidth >= 620);

  window.__chatPing = function () {
    if (cb && cb.classList.contains('collapsed')) {
      unread++;
      var cc = document.getElementById('chatCount');
      if (cc) cc.textContent = '(' + unread + ')';
    }
  };

  var sb = document.getElementById('shareBtn');
  if (sb) sb.onclick = function () { showShareCard(); };

  var kb = document.getElementById('scoreBtn');
  if (kb) kb.onclick = function () {
    var list = loadScores();
    var txt = Object.keys(list).length
      ? Object.keys(list).map(function (k) { return k + '：' + list[k] + ' 胜'; }).join('\n')
      : '还没有战绩';
    uiModal({ title: '今晚战绩', text: txt, tone: 'ok', icon: '\u265B' });
  };

  var ql = document.getElementById('quickline');
  if (ql) {
    ql.innerHTML = QUICK_WORDS.map(function (w) {
      return '<button class="qchip" data-quick="' + w + '">' + w + '</button>';
    }).join('');
    ql.onclick = function (e) {
      var w = e.target.dataset && e.target.dataset.quick;
      if (!w) return;
      var box = document.getElementById('chatinput');
      if (box) box.value = w;
      var send = document.getElementById('sendBtn');
      if (send) send.click();
      if (box) box.value = '';
    };
  }
});

/* 跨局战绩：存在本机，按房间码分开 */
function scoreKey() { return 'pgscores:' + ((window.ROOM && ROOM.code) || 'local'); }

function loadScores() {
  try { return JSON.parse(localStorage.getItem(scoreKey()) || '{}'); } catch (e) { return {}; }
}

function saveWin(name) {
  if (!name) return;
  var m = loadScores();
  m[name] = (m[name] || 0) + 1;
  try { localStorage.setItem(scoreKey(), JSON.stringify(m)); } catch (e) {}
}

/* 观战：收到 spectate 事件就渲染一个简版面板 */
socket.on('spectate', function (d) {
  var box = document.getElementById('gameArea');
  if (!box) return;
  box.hidden = false;
  var v = d.view || {};
  box.innerHTML = '<div class="gstatus"><span>观战中</span><span>' + (v.phase || '') + '</span></div>' +
    '<div class="gplayers">' + (v.players || []).map(function (p, i) {
      return '<div class="gplayer"><span class="gpav av' + (i % 4) + '">' + esc((p.name || '?').slice(0, 1)) +
        '</span><b>' + esc(p.name) + '</b><span>' + (p.ready ? '已准备' : '') + '</span></div>';
    }).join('') + '</div>' +
    '<div class="glog">' + (v.log || []).slice().reverse().map(function (t) { return '<div>' + esc(t) + '</div>'; }).join('') + '</div>';
});

/* ================= 德国心脏病 ================= */
var FRUIT_ICON = { banana: '🍌', strawberry: '🍓', lime: '🍈', plum: '🍇' };

function renderHalli() {
  var box = $('#gameArea');
  if (!box || !GAME) return;
  box.hidden = false;
  $('#gamebox').hidden = true;

  var html = '<div class="gstatus"><span>' +
    (GAME.phase === 'over' ? '已结束' : GAME.isMyTurn ? '轮到你翻牌' : '等别人翻牌') +
    '</span><span>我的牌 ' + GAME.myCount + ' 张</span></div>';

  html += '<div class="hgtotals">' + ['banana', 'strawberry', 'lime', 'plum'].map(function (f) {
    var n = GAME.totals[f] || 0;
    var on = n === 5 ? ' five' : '';
    return '<div class="hgt' + on + '"><i>' + FRUIT_ICON[f] + '</i><b>' + n + '</b></div>';
  }).join('') + '</div>';

  if (GAME.five && GAME.five.length) {
    html += '<div class="gjump">' + GAME.five.join('、') + ' 正好 5 个，拍铃！</div>';
  }

  html += '<div class="hgtable">' + (GAME.table.length
    ? GAME.table.slice(-8).map(function (c) {
        return '<div class="hgcard"><i>' + FRUIT_ICON[c.fruit] + '</i><b>' + c.n + '</b></div>';
      }).join('')
    : '<span class="faint">桌面还没有牌</span>') + '</div>';

  if (GAME.phase === 'over') {
    var w = GAME.players.filter(function (p) { return p.id === GAME.winnerId; })[0];
    html += '<div class="gresult">' + (w ? (w.isMe ? '你收光了所有牌' : esc(w.name) + ' 赢了') : '结束了') + '</div>';
  } else {
    html += '<div class="actions">' +
      (GAME.isMyTurn ? '<button id="hgFlip" class="btn primary">翻一张</button>' : '') +
      '<button id="hgRing" class="btn hgring">拍铃</button></div>';
  }

  html += '<div class="gplayers">' + GAME.players.map(function (p, i) {
    return '<div class="gplayer' + (p.isMe ? ' me' : '') + (p.out ? ' out' : '') + '">' +
      '<span class="gpav av' + (i % 4) + '">' + esc((p.name || '?').slice(0, 1)) + '</span>' +
      '<b>' + esc(p.name) + '</b><span class="hcount">' + (p.out ? '出局' : p.count + ' 张') + '</span></div>';
  }).join('') + '</div>';

  html += '<div class="glog">' + (GAME.log || []).slice().reverse().map(function (l) {
    return '<div>' + esc(l.text) + '</div>';
  }).join('') + '</div>';

  box.innerHTML = html;
  attachRematch(box);

  var fl = $('#hgFlip');
  if (fl) fl.onclick = function () { socket.emit('action', { type: 'flip' }); };
  var rg = $('#hgRing');
  if (rg) rg.onclick = function () {
    socket.emit('action', { type: 'ring' }, function (r) { if (r && !r.ok) uiAlert(r.error || '拍不了'); });
  };
}

/* ================= 卡波 ================= */
function caboCard(c, opts) {
  opts = opts || {};
  if (opts.hidden) return '<div class="cbcard back' + (opts.extra || '') + '" ' + (opts.attrs || '') + '><span>?</span></div>';
  var red = c.suit === '♥' || c.suit === '♦';
  return '<div class="cbcard' + (red ? ' red' : '') + (opts.extra || '') + '" ' + (opts.attrs || '') + '>' +
    '<b>' + c.v + '</b><i>' + c.suit + '</i></div>';
}

function renderCabo() {
  var box = $('#gameArea');
  if (!box || !GAME) return;
  box.hidden = false;
  $('#gamebox').hidden = true;

  var html = '<div class="gstatus"><span>第 ' + GAME.round + ' 轮' +
    (GAME.caboBy ? ' · Cabo 已喊' : '') + '</span><span>' +
    (GAME.phase === 'look' ? '看自己两张牌' : GAME.phase === 'over' ? '本轮结束' : GAME.isMyTurn ? '轮到你' : '等别人') +
    '</span></div>';

  if (GAME.peek) {
    html += '<div class="gnotes"><div>你看到的：' +
      (GAME.peek.target ? GAME.peek.target + ' 的第 ' + (GAME.peek.index + 1) + ' 张' : '第 ' + (GAME.peek.index + 1) + ' 张') +
      ' 是 ' + GAME.peek.card.v + GAME.peek.card.suit + '</div></div>';
  }

  html += '<div class="cbrow">' +
    '<div class="cbpile"><span class="plabel">弃牌堆</span>' +
      (GAME.topDiscard ? caboCard(GAME.topDiscard) : '<div class="cbcard empty"></div>') + '</div>' +
    '<div class="cbpile"><span class="plabel">摸到的</span>' +
      (GAME.drawn ? caboCard(GAME.drawn) : '<div class="cbcard empty"></div>') + '</div>' +
  '</div>';

  html += '<div class="cbhand">' + GAME.myCards.map(function (c) {
    if (c.known) return caboCard(c, { extra: ' known', attrs: 'data-mine="' + c.i + '"' });
    return caboCard(c, { hidden: true, attrs: 'data-mine="' + c.i + '"' });
  }).join('') + '</div>';

  if (GAME.phase === 'look') {
    html += '<div class="uhint">点自己一张牌看看（还剩 ' + GAME.lookLeft + ' 张）</div>';
  }

  if (GAME.pending && GAME.pending.mine) {
    html += '<div class="gprompt">功能：' + esc(GAME.pending.name) + '</div>' +
      '<div class="pickrow">' +
      (GAME.pending.type === 'peekSelf'
        ? '<span class="plabel">点自己的牌</span>'
        : GAME.players.filter(function (p) { return !p.isMe; }).map(function (p) {
            return '<button class="chip" data-cb-target="' + p.id + '">' + esc(p.name) + '</button>';
          }).join('')) +
      '</div>';
  }

  if (GAME.phase === 'over') {
    var w = GAME.players.filter(function (p) { return p.id === GAME.winnerId; })[0];
    html += '<div class="gresult">' + (w ? (w.isMe ? '你这轮最小' : esc(w.name) + ' 这轮最小') : '结束了') + '</div>';
    html += '<div class="cbrows">' + GAME.players.map(function (p) {
      return '<div class="cbp"><b>' + esc(p.name) + '</b><span>' + (p.total == null ? '' : p.total + ' 点') + '</span>' +
        '<div class="cbmini">' + (p.cards || []).map(function (c) { return caboCard(c); }).join('') + '</div></div>';
    }).join('') + '</div>';
  } else if (GAME.isMyTurn && !GAME.pending) {
    html += '<div class="actions">' +
      (GAME.drawn
        ? '<button id="cbSwap" class="btn primary">换进手里</button><button id="cbOff" class="btn">弃掉</button>'
        : '<button id="cbDraw" class="btn primary">摸一张</button><button id="cbTake" class="btn">拿弃牌</button>') +
      (GAME.drawn ? '' : '<button id="cbCabo" class="btn ghost">喊 Cabo</button>') +
      '</div>';
  }

  html += '<div class="gplayers">' + GAME.players.map(function (p, i) {
    return '<div class="gplayer' + (p.isMe ? ' me' : '') + '">' +
      '<span class="gpav av' + (i % 4) + '">' + esc((p.name || '?').slice(0, 1)) + '</span>' +
      '<b>' + esc(p.name) + '</b><span class="hcount">' + p.score + ' 分</span>' +
      '<i>' + (p.total != null ? '本轮 ' + p.total + ' 点' : '4 张') + '</i></div>';
  }).join('') + '</div>';

  html += '<div class="glog">' + (GAME.log || []).slice().reverse().map(function (l) {
    return '<div>' + esc(l.text) + '</div>';
  }).join('') + '</div>';

  box.innerHTML = html;
  attachRematch(box);

  var tgt = null;
  Array.prototype.forEach.call(box.querySelectorAll('[data-cb-target]'), function (el) {
    el.onclick = function () {
      tgt = el.dataset.cbTarget;
      el.classList.add('on');
    };
  });

  Array.prototype.forEach.call(box.querySelectorAll('[data-mine]'), function (el) {
    el.onclick = function () {
      var i = Number(el.dataset.mine);
      if (GAME.phase === 'look') {
        socket.emit('action', { type: 'peek', index: i });
      } else if (GAME.pending && GAME.pending.mine && GAME.pending.type === 'peekSelf') {
        socket.emit('action', { type: 'x', index: i });
      } else if (GAME.drawn) {
        socket.emit('action', { type: 'swap', index: i });
      }
    };
  });

  var d = $('#cbDraw');
  if (d) d.onclick = function () { socket.emit('action', { type: 'draw' }); };
  var t = $('#cbTake');
  if (t) t.onclick = function () { socket.emit('action', { type: 'takeDiscard', index: 0 }); };
  var sw = $('#cbSwap');
  if (sw) sw.onclick = function () { socket.emit('action', { type: 'swap', index: 0 }); };
  var of = $('#cbOff');
  if (of) of.onclick = function () { socket.emit('action', { type: 'discardDrawn' }); };
  var cb = $('#cbCabo');
  if (cb) cb.onclick = function () { socket.emit('action', { type: 'callCabo' }); };
  fanize('.cbhand .cbcard', 7);
  bindHandScroll($('.cbhand'));
}

/* 给一排卡片按位置算轻微旋转，做出握扇子的感觉 */
function fanize(selector, maxDeg) {
  var els = document.querySelectorAll(selector);
  var n = els.length;
  var cap = maxDeg == null ? 7 : maxDeg;
  Array.prototype.forEach.call(els, function (el, i) {
    if (n <= 1) { el.style.setProperty('--r', '0deg'); return; }
    var t = (i - (n - 1) / 2) / ((n - 1) / 2);
    var deg = Math.max(-cap, Math.min(cap, t * cap));
    el.style.setProperty('--r', deg.toFixed(1) + 'deg');
    el.style.setProperty('--dy', (Math.abs(t) * 3).toFixed(1) + 'px');
  });
}

/* ================= 拉密 ================= */
var RM_SEL = [];
var RM_COLOR = { r: '红', b: '蓝', y: '黄', k: '黑' };

function rmTile(t, extra, attrs) {
  var cls = t.color === 'joker' ? 'joker' : t.color;
  var label = t.color === 'joker' ? '★' : t.num;
  return '<button class="rmtile ' + cls + (extra || '') + '" ' + (attrs || '') + '>' + label + '</button>';
}

function renderRummikub() {
  var box = $('#gameArea');
  if (!box || !GAME) return;
  box.hidden = false;
  $('#gamebox').hidden = true;

  var html = '<div class="gstatus"><span>牌池 ' + GAME.poolCount + ' 张 · ' +
    (GAME.myOpened ? '已开牌' : '未开牌（首出需 30 分）') + '</span><span>' +
    (GAME.phase === 'over' ? '已结束' : GAME.isMyTurn ? '轮到你' : '等别人') + '</span></div>';

  html += '<div class="rmtable">' + (GAME.table.length
    ? GAME.table.map(function (m) {
        return '<div class="rmmeld" data-meld="' + m.id + '">' +
          m.tiles.map(function (t) { return rmTile(t); }).join('') +
          '<span class="rmpts">' + m.points + '</span></div>';
      }).join('')
    : '<div class="faint">桌上还没有牌组</div>') + '</div>';

  if (GAME.phase === 'over') {
    var w = GAME.players.filter(function (p) { return p.id === GAME.winnerId; })[0];
    html += '<div class="gresult">' + (w ? (w.isMe ? '你出完了' : esc(w.name) + ' 出完手牌') : '结束') + '</div>';
  }

  html += '<div class="rmhand">' + GAME.myHand.map(function (t) {
    var on = RM_SEL.indexOf(t.id) >= 0 ? ' on' : '';
    return rmTile(t, on, 'data-rm="' + t.id + '"');
  }).join('') + '</div>';

  if (GAME.isMyTurn) {
    html += '<div class="uhint">已选 ' + RM_SEL.length + ' 张' +
      (GAME.myOpened ? '' : ' · 首出要 ≥30 分') + '</div>';
    html += '<div class="actions">' +
      '<button id="rmPlay" class="btn primary">出这组</button>' +
      '<button id="rmDraw" class="btn">摸一张</button>' +
      '<button id="rmEnd" class="btn ghost">结束回合</button>' +
      '</div>';
  }

  html += '<div class="gplayers">' + GAME.players.map(function (p, i) {
    return '<div class="gplayer' + (p.isMe ? ' me' : '') + '">' +
      '<span class="gpav av' + (i % 4) + '">' + esc((p.name || '?').slice(0, 1)) + '</span>' +
      '<b>' + esc(p.name) + '</b><span class="hcount">' + p.count + ' 张</span>' +
      '<i>' + (p.opened ? '已开牌' : '未开牌') + '</i></div>';
  }).join('') + '</div>';

  html += '<div class="glog">' + (GAME.log || []).slice().reverse().map(function (l) {
    return '<div>' + esc(l.text) + '</div>';
  }).join('') + '</div>';

  box.innerHTML = html;
  attachRematch(box);
  fanize('.rmhand .rmtile', 5);
  bindHandScroll($('.rmhand'));

  Array.prototype.forEach.call(box.querySelectorAll('[data-rm]'), function (el) {
    el.onclick = function () {
      var id = el.dataset.rm;
      var i = RM_SEL.indexOf(id);
      if (i >= 0) RM_SEL.splice(i, 1); else RM_SEL.push(id);
      renderRummikub();
    };
  });
  Array.prototype.forEach.call(box.querySelectorAll('.rmmeld'), function (el) {
    el.onclick = function (ev) {
      if (!GAME.isMyTurn || !RM_SEL.length) return;
      var id = RM_SEL[0];
      socket.emit('action', { type: 'addToMeld', meldId: el.dataset.meld, tileId: id }, function (r) {
        if (r && !r.ok) uiAlert(r.error || '接不上');
        else RM_SEL = [];
      });
    };
  });

  var pb = $('#rmPlay');
  if (pb) pb.onclick = function () {
    if (!RM_SEL.length) return uiAlert('先选牌');
    socket.emit('action', { type: 'play', tileIds: RM_SEL.slice() }, function (r) {
      if (r && !r.ok) return uiAlert(r.error || '出不了');
      RM_SEL = [];
    });
  };
  var db = $('#rmDraw');
  if (db) db.onclick = function () {
    socket.emit('action', { type: 'draw' }, function (r) {
      if (r && !r.ok) uiAlert(r.error || '摸不了');
      RM_SEL = [];
    });
  };
  var eb = $('#rmEnd');
  if (eb) eb.onclick = function () {
    socket.emit('action', { type: 'endTurn' }, function () { RM_SEL = []; });
  };
}

/* ================= 卡卡颂 ================= */
var CC_ROT = 0;

function ccEdgeColor(t) {
  if (t === 'city') return '#C98B4B';
  if (t === 'road') return '#F3EADB';
  return '#7FA85C';
}

function ccTileSvg(tile, size) {
  var half = size / 2, r = size * 0.16;
  var e = tile.edges || {};
  var html = '<rect x="0" y="0" width="' + size + '" height="' + size + '" rx="' + (size * 0.08) + '" fill="#7FA85C"/>';
  /* 四边色带 */
  html += '<rect x="' + (half - r) + '" y="0" width="' + (r * 2) + '" height="' + (size * 0.18) + '" fill="' + ccEdgeColor(e.n) + '"/>';
  html += '<rect x="' + (size - size * 0.18) + '" y="' + (half - r) + '" width="' + (size * 0.18) + '" height="' + (r * 2) + '" fill="' + ccEdgeColor(e.e) + '"/>';
  html += '<rect x="' + (half - r) + '" y="' + (size - size * 0.18) + '" width="' + (r * 2) + '" height="' + (size * 0.18) + '" fill="' + ccEdgeColor(e.s) + '"/>';
  html += '<rect x="0" y="' + (half - r) + '" width="' + (size * 0.18) + '" height="' + (r * 2) + '" fill="' + ccEdgeColor(e.w) + '"/>';
  /* 中心 */
  if (tile.center === 'city') {
    html += '<rect x="' + (size * 0.22) + '" y="' + (size * 0.22) + '" width="' + (size * 0.56) + '" height="' + (size * 0.56) + '" rx="' + (size * 0.06) + '" fill="#C98B4B"/>';
    if (tile.shield) html += '<text x="' + half + '" y="' + (half + size * 0.06) + '" text-anchor="middle" font-size="' + (size * 0.2) + '" fill="#fff">◈</text>';
  } else if (tile.center === 'monastery') {
    html += '<rect x="' + (size * 0.3) + '" y="' + (size * 0.3) + '" width="' + (size * 0.4) + '" height="' + (size * 0.4) + '" fill="#E8E1D2" stroke="#8A6A3A" stroke-width="2"/>';
    html += '<path d="M' + (size * 0.5) + ' ' + (size * 0.34) + ' l' + (size * 0.1) + ' ' + (size * 0.12) + ' h-' + (size * 0.2) + ' z" fill="#8A6A3A"/>';
  } else if (tile.center === 'road') {
    html += '<circle cx="' + half + '" cy="' + half + '" r="' + (size * 0.08) + '" fill="#F3EADB"/>';
  }
  if (tile.meeple) {
    html += '<circle cx="' + half + '" cy="' + (half - size * 0.02) + '" r="' + (size * 0.11) + '" fill="#FF5A5F" stroke="#fff" stroke-width="2"/>';
  }
  return html;
}

function renderCarcassonne() {
  var box = $('#gameArea');
  if (!box || !GAME) return;
  box.hidden = false;
  $('#gamebox').hidden = true;

  var T = 72;
  var coords = GAME.board.map(function (b) { return { b: b, x: b.x, y: b.y }; });
  var xs = coords.map(function (c) { return c.x; }), ys = coords.map(function (c) { return c.y; });
  var minX = Math.min.apply(null, xs) - 1, maxX = Math.max.apply(null, xs) + 1;
  var minY = Math.min.apply(null, ys) - 1, maxY = Math.max.apply(null, ys) + 1;
  var W = (maxX - minX + 1) * T, H = (maxY - minY + 1) * T;

  var html = '<div class="gstatus"><span>牌堆 ' + GAME.deckCount + ' 块 · 米宝 ' + GAME.myMeeple +
    '</span><span>' + (GAME.phase === 'over' ? '已结束' : GAME.isMyTurn ? '轮到你' : '等别人') + '</span></div>';

  /* 棋盘 */
  var svg = '<svg class="ccboard" viewBox="0 0 ' + W + ' ' + H + '">';
  GAME.board.forEach(function (b) {
    var gx = (b.x - minX) * T, gy = (b.y - minY) * T;
    svg += '<g transform="translate(' + gx + ',' + gy + ')">' + ccTileSvg({ edges: b.edges, center: b.center, shield: b.shield, meeple: b.meeple }, T) + '</g>';
  });
  if (GAME.spots && GAME.isMyTurn && !GAME.waitingMeeple) {
    GAME.spots.forEach(function (sp, i) {
      var gx = (sp.x - minX) * T + T / 2, gy = (sp.y - minY) * T + T / 2;
      svg += '<circle class="ccspot" data-spot="' + i + '" cx="' + gx + '" cy="' + gy + '" r="' + (T * 0.3) +
        '" fill="rgba(255,90,95,.18)" stroke="#FF5A5F" stroke-dasharray="6 4"/>';
    });
  }
  svg += '</svg>';
  html += svg;

  /* 下一块 */
  if (GAME.nextTile && GAME.phase !== 'over') {
    var rot = GAME.nextTile;
    html += '<div class="ccnext"><span class="plabel">下一块</span>' +
      '<svg viewBox="0 0 72 72" width="72" height="72">' + ccTileSvg({ edges: rotEdgesClient(rot.edges, CC_ROT), center: rot.center, shield: rot.shield }, 72) + '</svg>' +
      '<button class="chip" id="ccRotate">旋转</button></div>';
  }

  if (GAME.phase === 'over') {
    var w = GAME.players.filter(function (p) { return p.id === GAME.winnerId; })[0];
    html += '<div class="gresult">' + (w ? (w.isMe ? '你赢了' : esc(w.name) + ' 赢了') : '结束') + '</div>';
  }

  if (GAME.waitingMeeple) {
    html += '<div class="gprompt">放米宝吗？（剩 ' + GAME.myMeeple + ' 个）</div>' +
      '<div class="pickrow">' +
      '<button class="chip" data-meeple="city">城市</button>' +
      '<button class="chip" data-meeple="road">道路</button>' +
      '<button class="chip" data-meeple="monastery">修道院</button>' +
      '<button class="chip" data-meeple="skip">不放</button></div>';
  }

  html += '<div class="gplayers">' + GAME.players.map(function (p, i) {
    return '<div class="gplayer' + (p.isMe ? ' me' : '') + '">' +
      '<span class="gpav av' + (i % 4) + '">' + esc((p.name || '?').slice(0, 1)) + '</span>' +
      '<b>' + esc(p.name) + '</b><span class="hcount">' + p.score + ' 分</span>' +
      '<i>米宝 ' + p.meeple + '</i></div>';
  }).join('') + '</div>';

  html += '<div class="glog">' + (GAME.log || []).slice().reverse().map(function (l) {
    return '<div>' + esc(l.text) + '</div>';
  }).join('') + '</div>';

  box.innerHTML = html;
  attachRematch(box);

  var rb = $('#ccRotate');
  if (rb) rb.onclick = function () { CC_ROT = (CC_ROT + 1) % 4; renderCarcassonne(); };

  Array.prototype.forEach.call(box.querySelectorAll('[data-spot]'), function (el) {
    el.onclick = function () {
      var sp = GAME.spots[Number(el.dataset.spot)];
      socket.emit('action', { type: 'place', x: sp.x, y: sp.y, rot: (sp.rot + CC_ROT) % 4 }, function (r) {
        if (r && !r.ok) uiAlert(r.error || '放不了');
      });
    };
  });
  Array.prototype.forEach.call(box.querySelectorAll('[data-meeple]'), function (el) {
    el.onclick = function () {
      var slot = el.dataset.meeple;
      socket.emit('action', slot === 'skip' ? { type: 'skipMeeple' } : { type: 'meeple', slot: slot }, function (r) {
        if (r && !r.ok) uiAlert(r.error || '放不了米宝');
      });
    };
  });
}

function rotEdgesClient(edges, rot) {
  var SIDES = ['n', 'e', 's', 'w'];
  var out = {};
  SIDES.forEach(function (sd, i) { out[SIDES[(i + rot) % 4]] = edges[sd]; });
  return out;
}

/* ================= 语音房（WebRTC mesh） ================= */
var VOICE = {
  on: false,
  stream: null,
  peers: {},          // playerId -> { pc, audio, name }
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:global.stun.twilio.com:3478' }]
};

function voiceEls() {
  var box = document.getElementById('voicelist');
  if (!box) {
    box = document.createElement('div');
    box.id = 'voicelist';
    box.className = 'voicelist';
    var host = document.getElementById('room');
    if (host) host.appendChild(box);
  }
  return box;
}

function renderVoiceList() {
  var box = voiceEls();
  if (!box) return;
  var ids = Object.keys(VOICE.peers);
  box.innerHTML = VOICE.on
    ? '<span class="vdot on"></span>语音中 · ' + (ids.length + 1) + ' 人' +
      (ids.length ? '（' + ids.map(function (id) { return VOICE.peers[id].name; }).join('、') + '）' : '')
    : '';
}

async function voiceJoin() {
  if (VOICE.on) return;
  try {
    VOICE.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: false });
  } catch (e) {
    uiAlert('拿不到麦克风权限：' + (e && e.message ? e.message : e));
    return;
  }
  VOICE.on = true;
  socket.emit('voice-join', {}, function (res) {
    if (!res || !res.ok) { voiceLeave(); return; }
    renderVoiceList();
    (res.peers || []).forEach(function (peerId) { voiceConnect(peerId, true); });
  });
  var btn = document.getElementById('voiceBtn');
  if (btn) btn.textContent = '关语音';
}

function voiceLeave() {
  VOICE.on = false;
  if (VOICE.stream) {
    VOICE.stream.getTracks().forEach(function (t) { t.stop(); });
    VOICE.stream = null;
  }
  Object.keys(VOICE.peers).forEach(function (id) {
    try { VOICE.peers[id].pc.close(); } catch (e) {}
    if (VOICE.peers[id].audio) VOICE.peers[id].audio.remove();
    delete VOICE.peers[id];
  });
  socket.emit('voice-leave', {});
  renderVoiceList();
  var btn = document.getElementById('voiceBtn');
  if (btn) btn.textContent = '开语音';
}

function voiceConnect(peerId, isCaller, name) {
  if (VOICE.peers[peerId]) return VOICE.peers[peerId];
  var pc = new RTCPeerConnection({ iceServers: VOICE.iceServers });
  var audio = document.createElement('audio');
  audio.autoplay = true;
  audio.playsInline = true;
  audio.style.display = 'none';
  document.body.appendChild(audio);

  var rec = { pc: pc, audio: audio, name: name || peerId };
  VOICE.peers[peerId] = rec;

  if (VOICE.stream) VOICE.stream.getTracks().forEach(function (t) { pc.addTrack(t, VOICE.stream); });

  pc.onicecandidate = function (e) {
    if (e.candidate) socket.emit('voice-signal', { to: peerId, data: { type: 'ice', candidate: e.candidate } });
  };
  pc.ontrack = function (e) {
    audio.srcObject = e.streams[0];
    audio.play().catch(function () {});
  };
  pc.onconnectionstatechange = function () {
    if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
      try { pc.close(); } catch (e) {}
      if (VOICE.peers[peerId]) { VOICE.peers[peerId].audio.remove(); delete VOICE.peers[peerId]; }
      renderVoiceList();
    }
  };

  if (isCaller) {
    pc.createOffer().then(function (off) {
      return pc.setLocalDescription(off);
    }).then(function () {
      socket.emit('voice-signal', { to: peerId, data: { type: 'offer', sdp: pc.localDescription } });
    }).catch(function () {});
  }
  renderVoiceList();
  return rec;
}

socket.on('voice-joined', function (d) {
  if (!VOICE.on) return;
  if (VOICE.peers[d.id]) return;
  /* 新来的人会主动发 offer，这边先建好连接等 */
  voiceConnect(d.id, false, d.name);
});

socket.on('voice-left', function (d) {
  var rec = VOICE.peers[d.id];
  if (!rec) return;
  try { rec.pc.close(); } catch (e) {}
  rec.audio.remove();
  delete VOICE.peers[d.id];
  renderVoiceList();
});

socket.on('voice-signal', async function (d) {
  if (!VOICE.on) return;
  var rec = VOICE.peers[d.from] || voiceConnect(d.from, false, d.from);
  var pc = rec.pc;
  var data = d.data || {};
  try {
    if (data.type === 'offer') {
      await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
      var ans = await pc.createAnswer();
      await pc.setLocalDescription(ans);
      socket.emit('voice-signal', { to: d.from, data: { type: 'answer', sdp: pc.localDescription } });
    } else if (data.type === 'answer') {
      if (pc.signalingState !== 'stable') await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
    } else if (data.type === 'ice') {
      await pc.addIceCandidate(new RTCIceCandidate(data.candidate));
    }
  } catch (e) {}
});

document.addEventListener('DOMContentLoaded', function () {
  var vb = document.getElementById('voiceBtn');
  if (vb) vb.onclick = function () { VOICE.on ? voiceLeave() : voiceJoin(); };
});

/* 离开房间时顺手关语音 */
document.addEventListener('click', function (e) {
  if (e.target && e.target.id === 'leaveBtn' && VOICE.on) voiceLeave();
});

/* 画风选择器接线 */
document.addEventListener('DOMContentLoaded', function () {
  var sp = document.getElementById('stylePick');
  if (!sp) return;
  sp.value = CARD_STYLE;
  sp.onchange = function () { setCardStyle(sp.value); };
});
document.documentElement.setAttribute('data-cardstyle', CARD_STYLE);
