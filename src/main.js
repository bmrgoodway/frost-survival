import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css';
import './style.css';
import { Game } from './game/game.js';
import { UPGRADES, SELL, RES, CHAPTERS, chapterDef, RES_ORDER } from './game/defs.js';
import {
  loadProgress, saveProgress, resetProgress, normalizeSave,
  loadSlots, writeSlot, readSlot, deleteSlot, setActiveSlot,
} from './game/progress.js';
import { Room, newRoomCode, normalizeCode, roomLink } from './net/room.js';
import { loginWithGoogle, logout, onUserChange } from './auth.js';
import * as cloud from './net/cloud.js';
import { supabase } from './supabase.js';

const $ = (sel) => document.querySelector(sel);
const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const fmtTime = (sec) => {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const fmtDate = (t) => {
  if (!t) return '';
  const d = new Date(t);
  return `${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};
const chapterName = (id) => chapterDef(id).name;

/* ── 상태 ─────────────────────────────────────── */
let progress = loadProgress();
let game = null;
let net = null;                 // Room
let allowFlush = true;          // 화면을 새로 열기 직전에는 저장하지 않습니다 (불러온 기록을 덮어쓰지 않게)
let role = 'solo';
let nick = progress.nickname || '';
let user = null;

const params = new URLSearchParams(location.search);
const inviteCode = normalizeCode(params.get('room') || '');
const autoJoin = params.get('auto') === '1';

document.body.classList.add('menu');

/* ── HUD ──────────────────────────────────────── */
const hud = {
  level: $('#hud-level'), levelbar: $('#hud-levelbar'),
  chapter: $('#hud-chapter'), chapterName: $('#hud-chapter-name'),
  temp: $('#hud-temp'), storm: $('#hud-storm'), stormk: $('#hud-stormk'), stormchip: $('#hud-stormchip'),
  warmth: $('#hud-warmth'), warm: document.querySelector('.warm'),
  cash: $('#hud-cash'), wood: $('#hud-wood'), meat: $('#hud-meat'), gold: $('#hud-gold'), coal: $('#hud-coal'),
  badge: $('#base-badge'), goalsBadge: $('#goals-badge'),
};
const resEls = { cash: hud.cash, wood: hud.wood, meat: hud.meat, gold: hud.gold, coal: hud.coal };
const resBumps = {};
const last = {};

let toastTimer = 0;
function toast(text, tone = '') {
  const t = $('#toast');
  t.textContent = text;
  t.className = `toast show ${tone}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2400);
}

const ui = {
  hud(s) {
    for (const k of RES_ORDER) {
      const v = s.res[k] ?? 0;
      if (last['res' + k] !== v) {
        resEls[k].textContent = v;
        const card = resEls[k].closest('.res');
        card.classList.toggle('full', v >= s.caps);
        if (last['res' + k] != null && v > last['res' + k]) {
          card.classList.remove('bump');
          void card.offsetWidth;
          card.classList.add('bump');
          clearTimeout(resBumps[k]);
          resBumps[k] = setTimeout(() => card.classList.remove('bump'), 320);
        }
        last['res' + k] = v;
      }
    }
    if (last.level !== s.baseLevel) {
      hud.level.textContent = `Lv.${s.baseLevel}`;
      hud.badge.textContent = s.baseLevel;
      hud.levelbar.style.width = `${Math.min(100, ((s.baseLevel - 1) / 6) * 100)}%`;
      last.level = s.baseLevel;
    }
    if (last.chapter !== s.chapterId) {
      hud.chapter.textContent = s.chapterId;
      hud.chapterName.textContent = s.chapter.name;
      last.chapter = s.chapterId;
    }
    const broken = s.furnaceBroken ? 8 : 0;
    const boiler = s.built.boiler ? 4 : 0;
    const temp = Math.round(-13 + s.levels.furnace * 6 + Math.min(8, s.fuel * 0.08) + boiler + broken - (s.storm.active ? 7 : 0));
    if (last.temp !== temp) { hud.temp.textContent = `${temp > 0 ? '+' : ''}${temp}°C`; last.temp = temp; }
    const st = s.storm;
    const label = st.active ? `눈보라 ${st.wave}차` : (st.warn ? '눈보라 임박' : '다음 눈보라');
    const time = fmtTime(st.sec);
    if (last.storm !== label + time) {
      hud.stormk.textContent = label;
      hud.storm.textContent = time;
      last.storm = label + time;
    }
    hud.stormchip.classList.toggle('on', st.active);
    hud.stormchip.classList.toggle('warn', !!st.warn);
    const w = Math.round(s.warmth);
    if (last.warm !== w) {
      hud.warmth.style.width = `${w}%`;
      hud.warm.classList.toggle('cold', w < 32);
      last.warm = w;
    }
    $('#frost').style.opacity = String(clamp01((44 - s.warmth) / 44) * 0.92);
    if (!$('#panel').classList.contains('hidden')) refreshPanel(s);
    ui.pad(s.pad);
    ui.event(s.event);
    if (s.goals) {
      const done = s.goals.done;
      const total = s.goals.total;
      const txt = `${done}/${total}`;
      if (hud.goalsBadge.textContent !== txt) {
        hud.goalsBadge.textContent = txt;
        hud.goalsBadge.classList.toggle('done', done === total);
      }
    }
  },

  toast,

  pad(p) {
    const card = $('#pad-card');
    if (!p) { card.classList.remove('show'); return; }
    card.classList.add('show');
    $('#pc-name').textContent = p.name;
    const keys = Object.keys(p.cost);
    let need = 0, have = 0;
    for (const k of keys) { need += p.cost[k]; have += Math.min(p.cost[k], p.paid[k] || 0); }
    const ratio = need ? have / need : 0;
    $('#pc-fill').style.width = `${ratio * 100}%`;
    $('#pc-sub').textContent = ratio >= 1 ? '완성 중…' : '자원을 넣는 중';
    const cost = $('#pc-cost');
    const sig = keys.map((k) => `${k}:${p.paid[k] || 0}/${p.cost[k]}`).join('|');
    if (cost.dataset.sig !== sig) {
      cost.dataset.sig = sig;
      cost.innerHTML = '';
      for (const k of keys) {
        const cur = p.paid[k] || 0;
        cost.appendChild(el('span', cur >= p.cost[k] ? 'done' : 'miss', `${RES[k].name} ${cur}/${p.cost[k]}`));
      }
    }
  },

  storm(st) {
    document.body.classList.toggle('storm', st.active);
    const banner = $('#storm-banner');
    banner.classList.toggle('show', st.active || !!st.warn);
    $('#sb-text').textContent = st.active ? `눈보라 ${st.wave}차` : '눈보라 임박';
    $('#sb-sec').textContent = st.active ? `${Math.ceil(st.sec)}초` : `${Math.ceil(st.sec)}초 뒤`;
  },

  built() { /* 토스트는 게임이 직접 */ },

  event(ev) {
    const box = $('#event-banner');
    if (!ev) { box.classList.remove('show'); return; }
    box.classList.add('show');
    $('#ev-ico').textContent = ev.icon;
    $('#ev-title').textContent = ev.title;
    $('#ev-desc').textContent = ev.desc;
    $('#ev-hint').textContent = ev.hint || '';
    $('#ev-timer').textContent = fmtTime(ev.t);
    const ratio = ev.type === 'breakdown' ? Math.min(1, (ev.prog || 0) / 4) : ev.dur ? Math.max(0, ev.t / ev.dur) : 0;
    $('#ev-fill').style.width = `${ratio * 100}%`;
    box.classList.toggle('urgent', ev.t <= 12);
  },

  goals(g) {
    if (!g) return;
    renderGoalPanel(g);
    const badge = $('#goals-badge');
    badge.textContent = `${g.done}/${g.total}`;
    badge.classList.toggle('done', g.done === g.total);
  },

  players(list) {
    if (!net) return;
    const box = $('#rc-players');
    box.innerHTML = '';
    for (const p of list) {
      const chip = el('span', `pc-chip${p.role === 'host' ? ' host' : ''}`, p.nick);
      box.appendChild(chip);
    }
    if (list.length > 1) $('#rc-code').textContent = net.code;
  },

  chapterClear(info) {
    showScreen('screen-clear');
    $('#clear-tag').textContent = info.role === 'guest' ? 'CO-OP CLEAR' : 'CHAPTER CLEAR';
    $('#clear-title').textContent = `${info.name} 클리어!`;
    $('#clear-desc').textContent = info.clear + (info.next ? ` 다음 챕터 «${chapterName(info.next)}» 가 열렸습니다.` : ' 마지막 챕터를 마쳤습니다. 축하합니다!');
    const box = $('#clear-reward');
    box.innerHTML = '';
    for (const [k, v] of Object.entries(info.reward || {})) {
      if (!v) continue;
      box.appendChild(el('span', 'reward-chip', `+${v} ${RES[k]?.name || k}`));
    }
    const btn = $('#btn-next-chapter');
    if (!info.next || info.role === 'guest') { btn.classList.add('hidden'); }
    else { btn.classList.remove('hidden'); btn.dataset.next = String(info.next); }
    game.setPaused(true);
  },

  endingDone() {
    toast('열차가 설원을 떠났습니다 · 탈출 성공!', 'good');
  },

  refresh() { refreshPanel(game.snapshot()); },
};
ui.hud = ui.hud.bind(ui);

/* ── 게임 만들기 ───────────────────────────────── */
function createGame() {
  game = new Game({
    canvas: $('#scene'),
    ui,
    progress,
    chapterId: progress.chapter || 1,
    role: 'solo',
    me: { id: 'host', nick: nick || '나' },
  });
  const devMode = new URLSearchParams(location.search).has('dev');
  window.__frost = {
    state: () => game.snapshot(),
    net: () => (net ? { code: net.code, role, players: net.players, stats: net.stats } : null),
    chapter: () => game.chapterId,
    // 확인용 손잡이 — 주소에 ?dev=1 이 있을 때만 열립니다
    dev: !devMode ? undefined : {
      event: (type) => { game.events.next = 1e9; game.events.start(type); return game.events.hudState(); },
      addRes: (k, v) => game.addRes(k, v),
      storm: () => { game.storm.next = 0; },
      finishPad: (id) => {
        const e = game.pads.find((p) => p.def.id === id);
        if (!e) return null;
        e.paid = { ...e.def.cost };
        game.finishPad(e);
        return game.built;
      },
      build: (ids) => { for (const id of ids) window.__frost.dev.finishPad(id); return game.goalState(); },
      clear: () => { game.clearChapter(); return game.snapshot().cleared; },
      goals: () => game.goalState(),
      remoteIds: () => [...game.remotes.keys()],
      teleport: (x, z) => { game.player.x = x; game.player.z = z; game.rig.group.position.set(x, 0, z); return { x, z }; },
      pos: () => ({ x: +game.player.x.toFixed(2), z: +game.player.z.toFixed(2) }),
      tick: (n = 10, dt = 0.05) => { for (let i = 0; i < n; i++) { game.updatePlay(dt); game.playTime += dt; } return game.snapshot().time; },
    },
  };
  ui.hud(game.snapshot());
  ui.goals(game.goalState());
  bindBasePanel();
  return game;
}

/* ── 화면 전환 ─────────────────────────────────── */
const SCREENS = ['screen-start', 'screen-chapters', 'screen-saves', 'screen-room', 'screen-clear'];
function showScreen(id) {
  for (const s of SCREENS) $('#' + s).classList.toggle('hidden', s !== id);
  if (id) $('#' + id).classList.remove('hidden');
}
function hideScreens() { for (const s of SCREENS) $('#' + s).classList.add('hidden'); }
document.querySelectorAll('[data-close]').forEach((b) => {
  b.addEventListener('click', () => {
    const id = b.dataset.close;
    $('#' + id).classList.add('hidden');
    if (document.body.classList.contains('menu')) showScreen('screen-start');
  });
});

/* ── 시작 ─────────────────────────────────────── */
const startScreen = $('#screen-start');
$('#play-label').textContent = progress.baseLevel > 1 ? '이어서 플레이' : '지금 플레이';
$('#best-level').textContent = `Lv.${Math.max(1, progress.bestLevel || 1)}`;
$('#start-chapter').textContent = `챕터 ${progress.chapter} · ${chapterName(progress.chapter)}`;

function paintStartInfo() {
  const slots = loadSlots();
  const active = slots.active && slots.active !== 'auto' ? slots.slots[slots.active] : null;
  $('#start-slot').textContent = active ? `${active.name} 자동 저장` : '기기에 자동 저장';
  $('#start-chapter').textContent = `챕터 ${progress.chapter} · ${chapterName(progress.chapter)}`;
  $('#play-label').textContent = progress.baseLevel > 1 ? '이어서 플레이' : '지금 플레이';
  $('#best-level').textContent = `Lv.${Math.max(1, progress.bestLevel || 1)}`;
}

function startGame() {
  hideScreens();
  startScreen.classList.add('hidden');
  document.body.classList.remove('menu');
  game.start();
  last.move = false;
  $('#move-hint').classList.remove('gone');
}
$('#btn-play').addEventListener('click', startGame);

/* ── 챕터 선택 ─────────────────────────────────── */
function renderChapters() {
  const box = $('#chapter-list');
  box.innerHTML = '';
  const p = loadProgress();
  for (const c of CHAPTERS) {
    const cleared = (p.cleared || []).includes(c.id);
    const unlocked = c.id <= (p.unlocked || 1);
    const card = el('button', `chapter-card${unlocked ? '' : ' locked'}${p.chapter === c.id ? ' current' : ''}`);
    card.type = 'button';
    card.appendChild(el('span', 'cc-tag', c.tag));
    card.appendChild(el('b', 'cc-name', c.name));
    card.appendChild(el('span', 'cc-sub', c.sub));
    const meta = el('span', 'cc-meta');
    if (cleared) meta.appendChild(el('i', 'cc-badge done', '클리어'));
    if (p.chapter === c.id) meta.appendChild(el('i', 'cc-badge now', '진행 중'));
    if (!unlocked) meta.appendChild(el('i', 'cc-badge lock', '🔒 잠김'));
    const saved = p.saved?.[c.id];
    meta.appendChild(el('i', 'cc-badge plain', saved ? `기록 ${fmtTime(saved.playTime || 0)}` : '새 시작'));
    card.appendChild(meta);
    card.disabled = !unlocked;
    card.addEventListener('click', () => {
      if (!unlocked) { toast('앞 챕터를 먼저 클리어해야 열립니다', 'warn'); return; }
      if (p.chapter === c.id) { hideScreens(); startScreen.classList.remove('hidden'); showScreen('screen-start'); return; }
      enterChapter(c.id);
    });
    box.appendChild(card);
  }
}

function enterChapter(id) {
  const p = loadProgress();
  p.chapter = id;
  saveProgress(p);
  hardReload();
}

$('#btn-chapters').addEventListener('click', () => { renderChapters(); showScreen('screen-chapters'); });

/* ── 세이브 슬롯 ───────────────────────────────── */
function renderSlots() {
  const all = loadSlots();
  const box = $('#slot-list');
  box.innerHTML = '';
  for (const n of ['1', '2', '3']) {
    const s = all.slots[n];
    const row = el('div', `slot-row${all.active === n ? ' active' : ''}`);
    const info = el('div', 'slot-info');
    info.appendChild(el('b', null, s ? s.name : `슬롯 ${n}`));
    info.appendChild(el('span', 'slot-meta', s
      ? `챕터 ${s.chapter} · ${chapterName(s.chapter)} · ${fmtTime(s.playTime)} · ${fmtDate(s.updatedAt)}`
      : '비어 있음'));
    row.appendChild(info);
    const acts = el('div', 'slot-acts');
    const bSave = el('button', 'mini-btn tiny', '저장');
    bSave.type = 'button';
    bSave.addEventListener('click', () => {
      writeSlot(n, loadProgress(), `슬롯 ${n}`);
      renderSlots();
      msg(`슬롯 ${n}에 저장했습니다`);
      paintStartInfo();
    });
    acts.appendChild(bSave);
    if (s) {
      const bLoad = el('button', 'mini-btn tiny ghost', '불러오기');
      bLoad.type = 'button';
      bLoad.addEventListener('click', () => {
        const loaded = readSlot(n);
        if (!loaded) return msg('불러올 기록이 없습니다', true);
        setActiveSlot(n);
        saveProgress(loaded);
        msg(`슬롯 ${n} 기록을 불러옵니다…`);
        hardReload();
      });
      acts.appendChild(bLoad);
      const bDel = el('button', 'mini-btn tiny ghost danger', '삭제');
      bDel.type = 'button';
      bDel.addEventListener('click', () => {
        deleteSlot(n);
        renderSlots();
        msg(`슬롯 ${n}을 지웠습니다`);
        paintStartInfo();
      });
      acts.appendChild(bDel);
    }
    if (all.active === n) row.appendChild(el('span', 'slot-flag', '자동 저장 중'));
    row.appendChild(acts);
    box.appendChild(row);
  }
}

let msgTimer = 0;
function msg(text, warn = false) {
  const m = $('#save-msg');
  m.textContent = text;
  m.classList.toggle('warn', !!warn);
  clearTimeout(msgTimer);
  msgTimer = setTimeout(() => { m.textContent = ''; }, 3800);
}

$('#btn-saves').addEventListener('click', async () => {
  renderSlots();
  renderCloudList();
  showScreen('screen-saves');
  await refreshUser();
});

function renderCloudList() {
  const box = $('#cloud-list');
  box.innerHTML = '';
  if (!user) { box.appendChild(el('p', 'sheet-note', '로그인하면 클라우드 저장을 쓸 수 있습니다.')); return; }
  box.appendChild(el('p', 'sheet-note', `${user.email || '내 계정'} 로그인됨`));
}

async function refreshUser() {
  const { data } = await supabase.auth.getUser();
  user = data?.user || null;
  $('#btn-login').classList.toggle('hidden', !!user);
  $('#btn-logout').classList.toggle('hidden', !user);
  $('#cloud-who').textContent = user ? (user.email || '로그인됨') : '로그인하면 다른 기기에서도 이어서';
  renderCloudList();
}

$('#btn-login').addEventListener('click', () => loginWithGoogle());
$('#btn-logout').addEventListener('click', async () => { await logout(); await refreshUser(); });
onUserChange((u) => {
  user = u;
  $('#btn-login')?.classList.toggle('hidden', !!u);
  $('#btn-logout')?.classList.toggle('hidden', !u);
  const who = $('#cloud-who');
  if (who) who.textContent = u ? (u.email || '로그인됨') : '로그인하면 다른 기기에서도 이어서';
});

async function cloudSave() {
  const p = loadProgress();
  const slots = loadSlots();
  const slot = slots.active && slots.active !== 'auto' ? `slot${slots.active}` : 'auto';
  const r = await cloud.saveCloud(slot, p);
  if (!r.ok) { msg(r.why === 'login' ? '먼저 구글로 로그인해 주세요' : `${r.error}`, true); return; }
  msg(`클라우드에 저장했습니다 (${slot})`);
}
$('#btn-cloud-up').addEventListener('click', cloudSave);

$('#btn-cloud-load').addEventListener('click', async () => {
  const slots = loadSlots();
  const slot = slots.active && slots.active !== 'auto' ? `slot${slots.active}` : 'auto';
  const r = await cloud.loadCloud(slot);
  if (!r.ok) { msg(r.error, true); return; }
  const p = normalizeSave(r.save);
  if (!p) { msg('저장 내용을 읽지 못했습니다', true); return; }
  msg('클라우드 기록을 불러옵니다…');
  saveProgress(p);
  hardReload();
});

/* ── 6자리 코드 ────────────────────────────────── */
const codeInput = $('#code-input');
const randCode = () => String(Math.floor(100000 + Math.random() * 900000));
codeInput.value = randCode();
$('#btn-code-gen').addEventListener('click', () => { codeInput.value = randCode(); });

$('#btn-code-save').addEventListener('click', async () => {
  const code = codeInput.value.replace(/\D/g, '');
  if (code.length !== 6) { msg('6자리 숫자를 넣어 주세요', true); return; }
  msg('코드로 저장하는 중…');
  const r = await cloud.saveCode(code, loadProgress(), nick || '');
  if (!r.ok) { msg(r.why === 'cloud_unavailable' ? '코드 저장 서버가 아직 준비되지 않았습니다' : r.error, true); return; }
  msg(`코드 ${code} 로 저장했습니다. 다른 기기에서 이 코드를 넣어 이어하세요.`);
});

$('#btn-code-load').addEventListener('click', async () => {
  const code = codeInput.value.replace(/\D/g, '');
  if (code.length !== 6) { msg('6자리 숫자를 넣어 주세요', true); return; }
  msg('코드로 불러오는 중…');
  const r = await cloud.loadCode(code);
  if (!r.ok) { msg(r.why === 'cloud_unavailable' ? '코드 저장 서버가 아직 준비되지 않았습니다' : r.error, true); return; }
  const p = normalizeSave(r.save);
  if (!p) { msg('저장 내용을 읽지 못했습니다', true); return; }
  msg(`코드 ${code} 기록을 불러옵니다…`);
  saveProgress(p);
  hardReload();
});

/* ── 친구와 함께 ───────────────────────────────── */
const roomMsg = (text, warn = false) => {
  const m = $('#room-msg');
  m.textContent = text;
  m.classList.toggle('warn', !!warn);
};
if (nick) $('#nick-input').value = nick;

function readNick() {
  const v = ($('#nick-input').value || '').trim().slice(0, 12);
  nick = v || '친구';
  progress.nickname = nick;
  saveProgress(progress);
  return nick;
}

function paintRoomPlayers() {
  const box = $('#room-players');
  box.innerHTML = '';
  if (!net) return;
  const list = net.players.length ? net.players : [{ id: 'me', nick, role }];
  for (const p of list) {
    const card = el('div', 'rp-card');
    card.appendChild(el('span', `rp-dot ${p.role === 'host' ? 'host' : ''}`, p.role === 'host' ? '👑' : '🙂'));
    card.appendChild(el('b', null, p.nick));
    card.appendChild(el('span', 'rp-role', p.role === 'host' ? '방장' : '참가자'));
    box.appendChild(card);
  }
}

function wireRoom(room) {
  room.on('players', (list) => {
    // 최대 4명 — 늦게 들어온 사람이 스스로 나갑니다 (방장이 맨 앞)
    const meIdx = list.findIndex((p) => p.id === net?.id);
    if (meIdx >= 4) {
      roomMsg('방이 가득 찼습니다 (최대 4명)', true);
      toast('방이 가득 찼습니다 · 친구에게 새 방을 만들어 달라고 하세요', 'warn');
      net?.leave();
      net = null;
      if (role === 'guest' && game) { game.attachRoom(null, 'solo'); $('#room-chip').classList.add('hidden'); }
      role = 'solo';
      return;
    }
    paintRoomPlayers();
    ui.players(list);
  });
  room.on('status', (s) => { if (s === 'CHANNEL_ERROR' || s === 'TIMED_OUT') roomMsg('연결이 불안정합니다 · 다시 시도합니다', true); });
  room.on('error', () => roomMsg('연결이 끊겼습니다 · 잠시 뒤 다시 시도해 주세요', true));
  room.on('hello', () => {
    if (role === 'host' && game) game.room?.sendState(game.netState());
  });
  room.on('noHost', () => { roomMsg('그 코드의 방을 찾지 못했습니다. 코드를 확인해 주세요.', true); });
  room.on('hostLeft', () => {
    if (role !== 'guest') return;
    $('#net-title').textContent = '방장이 나갔습니다';
    $('#net-overlay').classList.remove('hidden');
    game?.setPaused(true);
  });
  room.on('state', (s) => {
    if (role !== 'guest' || !s) return;
    if (s.ch && s.ch !== game.chapterId) {
      // 방장이 다른 챕터를 하고 있습니다 → 그 챕터로 다시 접속
      const p = loadProgress();
      p.chapter = s.ch;
      saveProgress(p);
      roomMsg(`챕터 ${s.ch} 방으로 들어갑니다…`);
      const url = new URL(location.href);
      url.searchParams.set('room', net.code);
      url.searchParams.set('auto', '1');
      hardReload(url.toString());
      return;
    }
    if (document.body.classList.contains('menu')) {
      // 첫 상태를 받으면 로비를 닫고 게임으로
      hideScreens();
      document.body.classList.remove('menu');
      game.attachRoom(net, 'guest');
      game.start();
      $('#room-chip').classList.remove('hidden');
      $('#rc-code').textContent = net.code;
    }
  });
}

async function createRoom() {
  readNick();
  if (net) await net.leave();
  role = 'host';
  const code = newRoomCode();
  net = new Room({ code, nick, role: 'host', chapterId: progress.chapter });
  wireRoom(net);
  roomMsg('방을 만드는 중…');
  try { await net.join(); } catch { roomMsg('방을 만들지 못했습니다', true); return; }
  $('#my-code').textContent = code;
  $('#btn-room-copy').disabled = false;
  $('#btn-room-start').disabled = false;
  $('#btn-room-leave').classList.remove('hidden');
  roomMsg(`방 코드 ${code} · 친구에게 링크를 보내세요`);
  paintRoomPlayers();
}

$('#btn-room-create').addEventListener('click', createRoom);

$('#btn-room-copy').addEventListener('click', async () => {
  if (!net) return;
  const link = roomLink(net.code);
  try { await navigator.clipboard.writeText(link); roomMsg(`초대 링크를 복사했습니다: ${link}`); }
  catch { roomMsg(`이 링크를 보내세요: ${link}`); }
});

$('#btn-room-start').addEventListener('click', () => {
  if (!net || role !== 'host') return;
  readNick();
  hideScreens();
  document.body.classList.remove('menu');
  game.attachRoom(net, 'host');
  game.start();
  $('#room-chip').classList.remove('hidden');
  $('#rc-code').textContent = net.code;
  toast('친구를 기다리는 중입니다 · 링크를 복사해 보내세요');
});

$('#btn-room-join').addEventListener('click', async () => {
  const code = normalizeCode($('#room-code-input').value);
  if (code.length !== 6) { roomMsg('6자리 방 코드를 넣어 주세요', true); return; }
  readNick();
  if (net) await net.leave();
  role = 'guest';
  net = new Room({ code, nick, role: 'guest', chapterId: progress.chapter });
  wireRoom(net);
  roomMsg('방에 접속하는 중…');
  try { await net.join(); } catch { roomMsg('방에 접속하지 못했습니다', true); return; }
  net.hello();
  $('#btn-room-leave').classList.remove('hidden');
  roomMsg('방장을 찾는 중…');
});

$('#btn-room-leave').addEventListener('click', async () => {
  await net?.leave();
  net = null;
  role = 'solo';
  $('#my-code').textContent = '——————';
  $('#btn-room-copy').disabled = true;
  $('#btn-room-start').disabled = true;
  $('#btn-room-leave').classList.add('hidden');
  paintRoomPlayers();
  roomMsg('방에서 나왔습니다');
});

$('#btn-room').addEventListener('click', () => {
  paintRoomPlayers();
  if (inviteCode && !$('#room-code-input').value) $('#room-code-input').value = inviteCode;
  showScreen('screen-room');
});

/* 친구 링크로 들어온 경우 */
if (inviteCode) {
  const note = $('#invite-note');
  note.classList.remove('hidden');
  note.textContent = `친구 방 초대: ${inviteCode} · '친구와 함께'에서 참가하거나 아래 버튼으로 바로 들어가세요.`;
  const go = el('button', 'mini-btn tiny', '초대 받은 방으로 들어가기');
  go.type = 'button';
  go.style.marginTop = '6px';
  go.addEventListener('click', () => {
    showScreen('screen-room');
    $('#room-code-input').value = inviteCode;
    $('#btn-room-join').click();
  });
  note.appendChild(document.createElement('br'));
  note.appendChild(go);
}

window.addEventListener('pagehide', () => { net?.leave(); });

/* ── 투명 오버레이 버튼 ────────────────────────── */
$('#btn-net-solo').addEventListener('click', () => {
  $('#net-overlay').classList.add('hidden');
  net?.leave();
  net = null;
  role = 'solo';
  game.attachRoom(null, 'solo');
  game.setPaused(false);
  $('#room-chip').classList.add('hidden');
  toast('혼자 플레이로 이어갑니다');
});
$('#btn-net-retry').addEventListener('click', async () => {
  if (!net) return;
  $('#net-overlay').classList.add('hidden');
  const code = net.code;
  roomMsg('다시 접속하는 중…');
  await net.leave();
  role = 'guest';
  net = new Room({ code, nick, role: 'guest', chapterId: progress.chapter });
  wireRoom(net);
  try { await net.join(); net.hello(); game.setPaused(false); toast('방에 다시 접속했습니다'); }
  catch { toast('다시 접속하지 못했습니다', 'warn'); }
});
$('#btn-net-menu').addEventListener('click', () => { location.href = location.pathname; });

$('#btn-next-chapter').addEventListener('click', () => {
  const next = Number($('#btn-next-chapter').dataset.next || 0);
  if (!next) return;
  enterChapter(next);
});
$('#btn-clear-close').addEventListener('click', () => {
  $('#screen-clear').classList.add('hidden');
  game.setPaused(false);
});

/* ── 음소거 ───────────────────────────────────── */
const muteBtn = $('#btn-mute');
function paintMute(m) {
  muteBtn.classList.toggle('off', m);
  muteBtn.setAttribute('aria-pressed', String(m));
  muteBtn.setAttribute('aria-label', m ? '소리 켜기' : '소리 끄기');
  muteBtn.querySelector('#mute-waves').style.opacity = m ? '0' : '1';
  muteBtn.querySelector('#mute-x').style.opacity = m ? '1' : '0';
}

/* ── 조이스틱 ─────────────────────────────────── */
const canvas = $('#scene');
const joyEl = $('#joy');
const knobEl = $('#joy-knob');
let joyId = null;
const joyOrigin = { x: 0, y: 0 };
const JOY_R = 54;

function joyMove(clientX, clientY) {
  let dx = clientX - joyOrigin.x;
  let dy = clientY - joyOrigin.y;
  const d = Math.hypot(dx, dy);
  if (d > JOY_R) { dx = (dx / d) * JOY_R; dy = (dy / d) * JOY_R; }
  knobEl.style.transform = `translate(${dx}px, ${dy}px)`;
  let ax = dx / JOY_R, ay = dy / JOY_R;
  const dead = 0.14;
  const m = Math.hypot(ax, ay);
  if (m < dead) { ax = 0; ay = 0; }
  game?.setJoystick(ax, ay);
  if (m > 0.2 && !last.move) { last.move = true; $('#move-hint').classList.add('gone'); }
}

canvas.addEventListener('pointerdown', (e) => {
  if (joyId !== null) return;
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  joyId = e.pointerId;
  canvas.setPointerCapture?.(e.pointerId);
  joyOrigin.x = e.clientX; joyOrigin.y = e.clientY;
  joyEl.style.left = `${e.clientX}px`;
  joyEl.style.top = `${e.clientY}px`;
  joyEl.classList.add('show');
  knobEl.style.transform = 'translate(0,0)';
  game?.sfx.ensure();
  joyMove(e.clientX, e.clientY);
});

window.addEventListener('pointermove', (e) => { if (e.pointerId === joyId) joyMove(e.clientX, e.clientY); });

function endJoy(e) {
  if (e.pointerId !== joyId) return;
  joyId = null;
  joyEl.classList.remove('show');
  knobEl.style.transform = 'translate(0,0)';
  game?.setJoystick(0, 0);
}
window.addEventListener('pointerup', endJoy);
window.addEventListener('pointercancel', endJoy);

window.addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(e.code)) {
    if (!last.move) { last.move = true; $('#move-hint').classList.add('gone'); }
    game?.sfx.ensure();
  }
});

/* ── 기지 관리 패널 ───────────────────────────── */
const panel = $('#panel');
const pnUp = $('#pn-upgrades');
const pnSell = $('#pn-sell');
const upRefs = {};
const sellRefs = {};

const costText = (cost) => Object.entries(cost).map(([k, v]) => `${RES[k].name} ${v}`).join(' · ');
const RES_ICON = { cash: '💵', wood: '🪵', meat: '🥩', gold: '🧈', coal: '🪨' };

function bindBasePanel() {
  if (pnUp.dataset.bound) return;
  pnUp.dataset.bound = '1';
  for (const [id, U] of Object.entries(UPGRADES)) {
    const row = el('div', 'upg-row');
    const ico = el('div', 'upg-ico', U.icon);
    const mid = el('div');
    const name = el('div', 'upg-name');
    name.appendChild(document.createTextNode(U.label));
    const lv = el('span', 'upg-lv', 'Lv.0');
    name.appendChild(lv);
    const desc = el('div', 'upg-desc', U.desc);
    const cost = el('div', 'upg-cost', '');
    mid.append(name, desc, cost);
    const btn = el('button', 'buy-btn', '강화');
    btn.type = 'button';
    btn.addEventListener('click', () => {
      const r = game.applyUpgrade(id);
      if (r.ok) refreshPanel(); else pulseDeny(btn);
    });
    row.append(ico, mid, btn);
    pnUp.appendChild(row);
    upRefs[id] = { row, lv, cost, btn };
  }

  for (const s of SELL) {
    const row = el('div', 'upg-row');
    const ico = el('div', 'upg-ico', RES_ICON[s.res] || '📦');
    const mid = el('div');
    const name = el('div', 'upg-name', `${RES[s.res].name} ${s.give} → 현금 ${s.cash}`);
    const desc = el('div', 'upg-desc', '작업대에서 값을 받습니다');
    mid.append(name, desc);
    const btn = el('button', 'buy-btn sell', '판매');
    btn.type = 'button';
    btn.addEventListener('click', () => {
      const r = game.sell(s.res);
      if (r.ok) refreshPanel(); else pulseDeny(btn);
    });
    row.append(ico, mid, btn);
    pnSell.appendChild(row);
    sellRefs[s.res] = { row, btn };
  }
}

function pulseDeny(btn) {
  btn.animate?.(
    [{ transform: 'translateX(0)' }, { transform: 'translateX(-3px)' }, { transform: 'translateX(3px)' }, { transform: 'translateX(0)' }],
    { duration: 180 },
  );
}

let panelOpen = false;
function openPanel() {
  if (panelOpen) return;
  panelOpen = true;
  panel.classList.remove('hidden');
  game.setPaused(true);
  refreshPanel();
}
function closePanel() {
  panelOpen = false;
  panel.classList.add('hidden');
  game.setPaused(false);
}
$('#btn-base').addEventListener('click', openPanel);
$('#pn-close').addEventListener('click', closePanel);
panel.addEventListener('pointerdown', (e) => { if (e.target === panel) closePanel(); });

function refreshPanel(snap) {
  const s = snap || game?.snapshot();
  if (!s) return;
  $('#pn-level').textContent = `Lv.${s.baseLevel}`;
  const boiler = s.built.boiler ? 4 : 0;
  const temp = Math.round(-13 + s.levels.furnace * 6 + Math.min(8, s.fuel * 0.08) + boiler + (s.furnaceBroken ? 8 : 0) - (s.storm.active ? 7 : 0));
  $('#pn-temp').textContent = `${temp > 0 ? '+' : ''}${temp}°C`;
  $('#pn-furnace').textContent = `Lv.${s.levels.furnace}`;
  $('#pn-fuel').textContent = `${s.fuel}`;
  $('#pn-warm').textContent = `${Math.round(s.warmth)}%`;

  const bench = !!s.built.bench;
  const furnace = !!s.built.furnace;
  $('#pn-lock-note').textContent = !bench ? '(작업대를 지으면 강화할 수 있어요)' : '';

  for (const [id, U] of Object.entries(UPGRADES)) {
    const ref = upRefs[id];
    const lv = s.levels[id];
    const gate = id === 'furnace' ? furnace : bench;
    ref.lv.textContent = `Lv.${lv}`;
    const maxed = lv >= U.max;
    ref.row.classList.toggle('locked', !gate);
    if (maxed) {
      ref.cost.textContent = '최고 단계';
      ref.btn.textContent = '완료';
      ref.btn.disabled = true;
      ref.btn.classList.add('max');
    } else {
      const cost = U.costs[lv];
      ref.cost.textContent = costText(cost) + (gate ? '' : ' · 잠김');
      ref.btn.textContent = game?.role === 'guest' ? '방장에게 요청' : '강화';
      ref.btn.classList.remove('max');
      ref.btn.disabled = !gate || Object.entries(cost).some(([k, v]) => s.res[k] < v);
    }
  }
  for (const row of SELL) {
    const ref = sellRefs[row.res];
    ref.btn.disabled = !bench || s.res[row.res] < row.give || s.res.cash >= s.caps;
  }
}

/* ── 기록 초기화 ──────────────────────────────── */
let resetArm = 0;
$('#pn-reset').addEventListener('click', () => {
  const btn = $('#pn-reset');
  if (role === 'guest') { toast('친구 방에서는 방장만 초기화할 수 있습니다', 'warn'); return; }
  if (Date.now() - resetArm > 3200) {
    resetArm = Date.now();
    btn.textContent = '정말 초기화할까요? 한 번 더 누르세요';
    return;
  }
  resetArm = 0;
  btn.textContent = '기록 초기화';
  resetProgress();
  game.resetAll();
  toast('기록을 초기화했습니다');
  closePanel();
  paintMute(game.muted);
});

/* ── 목표 패널 ────────────────────────────────── */
const gp = $('#goals-panel');
function renderGoalPanel(g) {
  if (!g) return;
  $('#gp-tag').textContent = g.def.tag;
  $('#gp-title').textContent = g.def.name;
  $('#gp-sub').textContent = g.def.sub;
  const list = $('#gp-list');
  list.innerHTML = '';
  g.list.forEach((goal) => {
    const row = el('div', `goal-row${goal.done ? ' done' : ''}`);
    row.appendChild(el('span', 'goal-check', goal.done ? '✓' : '·'));
    const mid = el('div', 'goal-mid');
    mid.appendChild(el('b', null, goal.label));
    if (goal.need > 1) mid.appendChild(el('span', 'goal-count', `${goal.have}/${goal.need}`));
    row.appendChild(mid);
    list.appendChild(row);
  });
}
let goalsOpen = false;
$('#btn-goals').addEventListener('click', () => {
  goalsOpen = !goalsOpen;
  gp.classList.toggle('hidden', !goalsOpen);
  if (goalsOpen) { renderGoalPanel(game.goalState()); game.setPaused(true); }
  else game.setPaused(false);
});
$('#gp-close').addEventListener('click', () => { goalsOpen = false; gp.classList.add('hidden'); game.setPaused(false); });

window.addEventListener('keydown', (e) => {
  if (e.code === 'Escape') {
    if (panelOpen) closePanel();
    if (goalsOpen) { goalsOpen = false; gp.classList.add('hidden'); game.setPaused(false); }
  }
});

/* ── 페이지 떠날 때 저장 ──────────────────────── */
const flush = () => { if (!allowFlush) return; try { game?.save(); } catch { /* 저장 실패는 무시 */ } };

/** 저장을 멈추고 화면을 새로 엽니다 (불러오기·챕터 전환) */
function hardReload(url) {
  allowFlush = false;
  try { if (game) game.save = () => {}; } catch { /* 무시 */ }
  setTimeout(() => { if (url) location.replace(url); else location.reload(); }, 60);
}
window.addEventListener('pagehide', flush);
document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });

/* ── 시작 ─────────────────────────────────────── */
createGame();
paintMute(!!progress.muted);
muteBtn.addEventListener('click', () => paintMute(game.toggleMute()));
paintStartInfo();

/* 친구 방 자동 접속 (?room=CODE&auto=1) */
if (inviteCode && autoJoin) {
  (async () => {
    showScreen('screen-room');
    $('#room-code-input').value = inviteCode;
    $('#nick-input').value = nick || '친구';
    await $('#btn-room-join').click();
  })();
}
