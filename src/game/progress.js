// 진행 상황 저장 — src/store.js 가 앞에 'frost-survival:' 를 붙여 주므로
// 실제 localStorage 이름은 'progress'(자동 저장) 와 'slots'(여러 슬롯) 입니다.
import { local } from '../store.js';
import { START, CAP_BASE, CAP_PER_BAG, chapterDef, CHAPTERS } from './defs.js';

const KEY = 'progress';
const SLOT_KEY = 'slots';

export const DEFAULT = {
  version: 2,
  chapter: 1,           // 지금 플레이 중인 챕터
  unlocked: 1,          // 열린 챕터 (가장 높은 번호)
  cleared: [],          // 클리어한 챕터 번호들
  res: { ...START.res },
  built: {},            // { furnace: true, ... }
  pads: {},             // { furnace: { wood: 4 } }  (짓는 중인 자원)
  furnace: 1,           // 화로 레벨
  axe: 0,
  bag: 0,
  speed: 0,
  muted: false,
  baseLevel: 1,
  bestLevel: 1,
  stormWave: 0,
  playTime: 0,
  fuel: 0,
  pos: { ...START.pos },
  nickname: '',
  saved: {},            // 챕터별로 잠시 물러 둔 상태 { 1: {...}, 2: {...} }
};

const num = (v, d = 0) => (Number.isFinite(v) ? Math.max(0, Math.floor(v)) : d);
const clampLevel = (field, v) => ({ furnace: 4, axe: 3, bag: 2, speed: 3 }[field] ? Math.min({ furnace: 3, axe: 3, bag: 2, speed: 3 }[field], num(v)) : num(v));

const sanitizeRes = (res) => ({
  cash: num(res?.cash), wood: num(res?.wood), meat: num(res?.meat),
  gold: num(res?.gold), coal: num(res?.coal),
});

const sanitizePads = (pads) => {
  const out = {};
  if (pads && typeof pads === 'object') {
    for (const [id, v] of Object.entries(pads)) {
      if (!v || typeof v !== 'object') continue;
      const o = {};
      for (const [k, n] of Object.entries(v)) if (Number.isFinite(n) && n > 0) o[k] = Math.min(999, Math.floor(n));
      if (Object.keys(o).length) out[id] = o;
    }
  }
  return out;
};

const sanitizeBuilt = (built) => {
  const out = {};
  if (built && typeof built === 'object') for (const [id, v] of Object.entries(built)) if (v) out[id] = true;
  return out;
};

/** 챕터 하나의 진행 상태(자원·건물·강화)를 정리합니다 */
export function sanitizeChapterState(raw, chapterId) {
  const c = chapterDef(chapterId);
  const built = sanitizeBuilt(raw?.built);
  const levels = {
    furnace: Math.min(3, Math.max(1, num(raw?.levels?.furnace ?? raw?.furnace, 1))),
    axe: clampLevel('axe', raw?.levels?.axe ?? raw?.axe),
    bag: clampLevel('bag', raw?.levels?.bag ?? raw?.bag),
    speed: clampLevel('speed', raw?.levels?.speed ?? raw?.speed),
  };
  const res = sanitizeRes({ ...c.start.res, ...(raw?.res || {}) });
  const cap = CAP_BASE + levels.bag * CAP_PER_BAG;
  for (const k of Object.keys(res)) res[k] = Math.min(res[k], cap);
  return {
    res, built, pads: sanitizePads(raw?.pads), levels,
    fuel: Math.min(100, num(raw?.fuel)),
    stormWave: num(raw?.stormWave),
    playTime: Number.isFinite(raw?.playTime) ? Math.max(0, raw.playTime) : 0,
    pos: {
      x: Number.isFinite(raw?.pos?.x) ? raw.pos.x : c.start.pos.x,
      z: Number.isFinite(raw?.pos?.z) ? raw.pos.z : c.start.pos.z,
    },
  };
}

const chapterIds = () => CHAPTERS.map((c) => c.id);

/** 어떤 모양으로 저장돼 있든(옛 버전 포함) 지금 형식으로 맞춥니다 */
export function normalizeSave(raw) {
  const p = JSON.parse(JSON.stringify(DEFAULT));
  if (!raw || typeof raw !== 'object') return null;
  const legacySingle = raw.version !== 2 && (raw.res || raw.built || raw.levels || raw.furnace != null);
  const chapter = Math.min(CHAPTERS.length, Math.max(1, num(raw.chapter, 1)));
  p.chapter = chapter;
  p.unlocked = Math.min(CHAPTERS.length, Math.max(1, num(raw.unlocked, 1)));
  p.cleared = Array.isArray(raw.cleared) ? [...new Set(raw.cleared.map((v) => num(v)).filter((v) => v >= 1 && v <= CHAPTERS.length))] : [];
  for (const id of p.cleared) p.unlocked = Math.max(p.unlocked, Math.min(CHAPTERS.length, id + 1));
  p.muted = !!raw.muted;
  p.nickname = typeof raw.nickname === 'string' ? raw.nickname.slice(0, 12) : '';
  p.bestLevel = Math.max(1, num(raw.bestLevel, 1));
  p.version = 2;

  const saved = {};
  if (raw.saved && typeof raw.saved === 'object') {
    for (const id of chapterIds()) {
      if (raw.saved[id]) saved[id] = sanitizeChapterState(raw.saved[id], id);
    }
  }
  if (legacySingle) {
    // 예전 1챕터 저장 → 1챕터 상태로
    saved[1] = sanitizeChapterState({ ...raw, levels: { furnace: raw.furnace, axe: raw.axe, bag: raw.bag, speed: raw.speed } }, 1);
  }
  if (!legacySingle && (raw.res || raw.levels)) {
    // 지금 챕터의 살아 있는 상태
    saved[chapter] = sanitizeChapterState(raw, chapter);
  }
  p.saved = saved;

  const live = saved[chapter] || sanitizeChapterState({}, chapter);
  p.res = live.res; p.built = live.built; p.pads = live.pads; p.levels = live.levels;
  p.fuel = live.fuel; p.stormWave = live.stormWave; p.playTime = live.playTime; p.pos = live.pos;
  p.furnace = live.levels.furnace; p.axe = live.levels.axe; p.bag = live.levels.bag; p.speed = live.levels.speed;
  p.baseLevel = 1 + Object.keys(p.built).length;
  p.bestLevel = Math.max(p.bestLevel, p.baseLevel);
  return p;
}

export function loadProgress() {
  const raw = local.get(KEY, null);
  const p = normalizeSave(raw);
  return p || normalizeSave({}) || { ...DEFAULT };
}

export function saveProgress(p) {
  local.set(KEY, {
    version: 2,
    chapter: p.chapter,
    unlocked: p.unlocked,
    cleared: p.cleared,
    res: p.res,
    built: p.built,
    pads: p.pads,
    furnace: p.levels?.furnace ?? p.furnace,
    axe: p.levels?.axe ?? p.axe,
    bag: p.levels?.bag ?? p.bag,
    speed: p.levels?.speed ?? p.speed,
    levels: p.levels,
    muted: p.muted,
    baseLevel: p.baseLevel,
    bestLevel: p.bestLevel,
    stormWave: p.stormWave,
    playTime: Math.round(p.playTime || 0),
    fuel: Math.round(p.fuel || 0),
    pos: { x: +Number(p.pos?.x ?? START.pos.x).toFixed(2), z: +Number(p.pos?.z ?? START.pos.z).toFixed(2) },
    nickname: p.nickname || '',
    saved: p.saved || {},
  });
}

export function resetProgress() {
  local.remove(KEY);
  local.remove(SLOT_KEY);
}

/* ── 여러 저장 슬롯 ─────────────────────────────────── */

const newSlots = () => ({ active: 'auto', slots: {} });

export function loadSlots() {
  const raw = local.get(SLOT_KEY, null);
  if (!raw || typeof raw !== 'object') return newSlots();
  const out = newSlots();
  out.active = typeof raw.active === 'string' ? raw.active : 'auto';
  for (const n of ['1', '2', '3']) {
    const s = raw.slots?.[n];
    if (s && s.data) {
      out.slots[n] = {
        name: typeof s.name === 'string' ? s.name.slice(0, 24) : `슬롯 ${n}`,
        chapter: num(s.chapter, 1),
        playTime: Number.isFinite(s.playTime) ? s.playTime : 0,
        updatedAt: Number.isFinite(s.updatedAt) ? s.updatedAt : Date.now(),
        data: s.data,
      };
    }
  }
  return out;
}

export function saveSlots(all) {
  local.set(SLOT_KEY, all);
}

export function writeSlot(n, p, name) {
  const all = loadSlots();
  all.slots[String(n)] = {
    name: name || `슬롯 ${n}`,
    chapter: p.chapter,
    playTime: Math.round(p.playTime || 0),
    updatedAt: Date.now(),
    data: JSON.parse(JSON.stringify({ ...p, saved: p.saved || {} })),
  };
  all.active = String(n);
  saveSlots(all);
  return all;
}

export function setActiveSlot(n) {
  const all = loadSlots();
  all.active = String(n || 'auto');
  saveSlots(all);
  return all;
}

export function mirrorActiveSlot(p) {
  const all = loadSlots();
  const n = all.active;
  if (!n || n === 'auto' || !all.slots[n]) return;
  all.slots[n] = {
    name: all.slots[n].name,
    chapter: p.chapter,
    playTime: Math.round(p.playTime || 0),
    updatedAt: Date.now(),
    data: JSON.parse(JSON.stringify({ ...p, saved: p.saved || {} })),
  };
  saveSlots(all);
}

export function readSlot(n) {
  const all = loadSlots();
  const s = all.slots[String(n)];
  return s ? normalizeSave(s.data) : null;
}

export function deleteSlot(n) {
  const all = loadSlots();
  delete all.slots[String(n)];
  if (all.active === String(n)) all.active = 'auto';
  saveSlots(all);
  return all;
}

export const capFor = (bag) => CAP_BASE + bag * 30;
