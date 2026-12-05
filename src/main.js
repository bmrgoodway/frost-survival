import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css';
import './style.css';
import { Game } from './game/game.js';
import { BUILDINGS, UPGRADES, SELL, RES } from './game/defs.js';
import { loadProgress, resetProgress } from './game/progress.js';

const $ = (sel) => document.querySelector(sel);
const progress = loadProgress();
document.body.classList.add('menu');

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

/* ── HUD ───────────────────────────────────────── */
const hud = {
  level: $('#hud-level'), levelbar: $('#hud-levelbar'),
  temp: $('#hud-temp'), storm: $('#hud-storm'), stormk: $('#hud-stormk'), stormchip: $('#hud-stormchip'),
  warmth: $('#hud-warmth'), warm: document.querySelector('.warm'),
  cash: $('#hud-cash'), wood: $('#hud-wood'), meat: $('#hud-meat'), gold: $('#hud-gold'),
  badge: $('#base-badge'),
};
const resEls = { cash: hud.cash, wood: hud.wood, meat: hud.meat, gold: hud.gold };
const resBumps = { cash: null, wood: null, meat: null, gold: null };
const last = {};

let toastTimer = 0;
function toast(text, tone = '') {
  const t = $('#toast');
  t.textContent = text;
  t.className = `toast show ${tone}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
}

function fmtTime(sec) {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

const ui = {
  hud(s) {
    // 자원
    for (const k of Object.keys(resEls)) {
      const v = s.res[k];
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
    // 기지
    if (last.level !== s.baseLevel) {
      hud.level.textContent = `Lv.${s.baseLevel}`;
      hud.badge.textContent = s.baseLevel;
      hud.levelbar.style.width = `${Math.min(100, ((s.baseLevel - 1) / 6) * 100)}%`;
      last.level = s.baseLevel;
    }
    // 온도
    const temp = Math.round(-13 + s.levels.furnace * 6 + Math.min(8, s.fuel * 0.08) - (s.storm.active ? 7 : 0));
    if (last.temp !== temp) { hud.temp.textContent = `${temp > 0 ? '+' : ''}${temp}°C`; last.temp = temp; }
    // 눈보라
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
    // 체온
    const w = Math.round(s.warmth);
    if (last.warm !== w) {
      hud.warmth.style.width = `${w}%`;
      hud.warm.classList.toggle('cold', w < 32);
      last.warm = w;
    }
    $('#frost').style.opacity = String(clamp01((44 - s.warmth) / 44) * 0.92);
    if (last.pad !== (s.pad ? s.pad.id : '')) { last.pad = s.pad ? s.pad.id : ''; }
    if (!$('#panel').classList.contains('hidden')) refreshPanel(s);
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
        const sp = el('span', cur >= p.cost[k] ? 'done' : 'miss',
          `${RES[k].name} ${cur}/${p.cost[k]}`);
        cost.appendChild(sp);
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

  refresh() { refreshPanel(game.snapshot()); },
};

const game = new Game({ canvas: $('#scene'), ui, progress });

/* ── 시작 ─────────────────────────────────────── */
const startScreen = $('#screen-start');
$('#best-level').textContent = `Lv.${Math.max(1, progress.bestLevel || 1)}`;

function startGame() {
  if (!startScreen.classList.contains('hidden')) startScreen.classList.add('hidden');
  document.body.classList.remove('menu');
  game.start();
  last.move = false;
  $('#move-hint').classList.remove('gone');
}
$('#btn-play').addEventListener('click', startGame);
$('#play-label').textContent = (progress.baseLevel > 1) ? '이어서 플레이' : '지금 플레이';

/* ── 음소거 ───────────────────────────────────── */
const muteBtn = $('#btn-mute');
function paintMute(m) {
  muteBtn.classList.toggle('off', m);
  muteBtn.setAttribute('aria-pressed', String(m));
  muteBtn.setAttribute('aria-label', m ? '소리 켜기' : '소리 끄기');
  muteBtn.querySelector('#mute-waves').style.opacity = m ? '0' : '1';
  muteBtn.querySelector('#mute-x').style.opacity = m ? '1' : '0';
}
paintMute(!!progress.muted);
muteBtn.addEventListener('click', () => paintMute(game.toggleMute()));

/* ── 조이스틱 ─────────────────────────────────── */
const canvas = $('#scene');
const joyEl = $('#joy');
const knob = $('#joy-knob');
let joyId = null;
const joyOrigin = { x: 0, y: 0 };
const JOY_R = 54;

function joyMove(clientX, clientY) {
  let dx = clientX - joyOrigin.x;
  let dy = clientY - joyOrigin.y;
  const d = Math.hypot(dx, dy);
  if (d > JOY_R) { dx = (dx / d) * JOY_R; dy = (dy / d) * JOY_R; }
  knob.style.transform = `translate(${dx}px, ${dy}px)`;
  let ax = dx / JOY_R, ay = dy / JOY_R;
  const dead = 0.14;
  const m = Math.hypot(ax, ay);
  if (m < dead) { ax = 0; ay = 0; }
  game.setJoystick(ax, ay);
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
  knob.style.transform = 'translate(0,0)';
  game.sfx.ensure();
  joyMove(e.clientX, e.clientY);
});

window.addEventListener('pointermove', (e) => {
  if (e.pointerId !== joyId) return;
  joyMove(e.clientX, e.clientY);
});

function endJoy(e) {
  if (e.pointerId !== joyId) return;
  joyId = null;
  joyEl.classList.remove('show');
  knob.style.transform = 'translate(0,0)';
  game.setJoystick(0, 0);
}
window.addEventListener('pointerup', endJoy);
window.addEventListener('pointercancel', endJoy);

window.addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(e.code)) {
    if (!last.move) { last.move = true; $('#move-hint').classList.add('gone'); }
    game.sfx.ensure();
  }
});

/* ── 기지 관리 패널 ───────────────────────────── */
const panel = $('#panel');
const pnUp = $('#pn-upgrades');
const pnSell = $('#pn-sell');
const upRefs = {};
const sellRefs = {};

function costText(cost) {
  return Object.entries(cost).map(([k, v]) => `${RES[k].name} ${v}`).join(' · ');
}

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
  const ico = el('div', 'upg-ico', s.res === 'wood' ? '🪵' : s.res === 'meat' ? '🥩' : '🧈');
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
window.addEventListener('keydown', (e) => { if (e.code === 'Escape' && panelOpen) closePanel(); });

function refreshPanel(snap) {
  const s = snap || game.snapshot();
  $('#pn-level').textContent = `Lv.${s.baseLevel}`;
  const temp = Math.round(-13 + s.levels.furnace * 6 + Math.min(8, s.fuel * 0.08) - (s.storm.active ? 7 : 0));
  $('#pn-temp').textContent = `${temp > 0 ? '+' : ''}${temp}°C`;
  $('#pn-furnace').textContent = `Lv.${s.levels.furnace}`;
  $('#pn-fuel').textContent = `${s.fuel}`;
  $('#pn-warm').textContent = `${Math.round(s.warmth)}%`;

  const bench = !!s.built.bench;
  const furnace = !!s.built.furnace;
  const lockNote = $('#pn-lock-note');
  lockNote.textContent = !bench ? '(작업대를 지으면 강화할 수 있어요)' : '';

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
      ref.btn.textContent = '강화';
      ref.btn.classList.remove('max');
      ref.btn.disabled = !gate || Object.entries(cost).some(([k, v]) => s.res[k] < v);
    }
  }
  for (const row of SELL) {
    const ref = sellRefs[row.res];
    ref.btn.disabled = !bench || s.res[row.res] < row.give || s.res.cash >= s.caps;
  }
}

/* ── 기록 초기화 (두 번 눌러 확인) ─────────────── */
let resetArm = 0;
$('#pn-reset').addEventListener('click', () => {
  const btn = $('#pn-reset');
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

/* ── 바깥에서 상태 읽기 (검증용) ───────────────── */
window.__frost = { state: () => game.snapshot() };

/* ── 페이지 떠날 때 저장 ──────────────────────── */
const flush = () => { try { game.save(); } catch { /* 저장 실패는 무시 */ } };
window.addEventListener('pagehide', flush);
document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });

/* 첫 프레임 준비 표시 */
ui.hud(game.snapshot());
