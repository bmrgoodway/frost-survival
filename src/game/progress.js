// 진행 상황 저장 — src/store.js 가 앞에 'frost-survival:' 를 붙여 주므로
// 실제 localStorage 이름은 'frost-survival:progress' 가 됩니다.
import { local } from '../store.js';
import { START, CAP_BASE, CAP_PER_BAG } from './defs.js';

const KEY = 'progress';

const DEFAULT = {
  version: 1,
  res: { ...START.res },
  built: {},          // { furnace: true, ... }
  pads: {},           // { furnace: { wood: 4 } }  (짓는 중인 자원)
  furnace: 1,         // 화로 레벨
  axe: 0,
  bag: 0,
  speed: 0,
  muted: false,
  baseLevel: 1,
  bestLevel: 1,
  stormWave: 0,
  playTime: 0,
};

const num = (v, d = 0) => (Number.isFinite(v) ? Math.max(0, Math.floor(v)) : d);

export function loadProgress() {
  const raw = local.get(KEY, null);
  const p = { ...DEFAULT };
  if (raw && typeof raw === 'object') {
    p.res = {
      cash: num(raw.res?.cash), wood: num(raw.res?.wood),
      meat: num(raw.res?.meat), gold: num(raw.res?.gold),
    };
    p.built = raw.built && typeof raw.built === 'object' ? { ...raw.built } : {};
    p.pads = raw.pads && typeof raw.pads === 'object' ? { ...raw.pads } : {};
    p.furnace = Math.min(4, Math.max(1, num(raw.furnace, 1)));
    p.axe = Math.min(3, num(raw.axe));
    p.bag = Math.min(2, num(raw.bag));
    p.speed = Math.min(3, num(raw.speed));
    p.muted = !!raw.muted;
    p.stormWave = num(raw.stormWave);
    p.playTime = Number.isFinite(raw.playTime) ? raw.playTime : 0;
    p.bestLevel = Math.max(1, num(raw.bestLevel, 1));
  }
  // 저장된 자원이 지금 가방 한도를 넘어 있으면 한도까지만 남깁니다
  const cap = CAP_BASE + p.bag * CAP_PER_BAG;
  for (const k of Object.keys(p.res)) p.res[k] = Math.min(p.res[k], cap);
  p.baseLevel = 1 + Object.keys(p.built).filter((k) => p.built[k]).length;
  p.bestLevel = Math.max(p.bestLevel, p.baseLevel);
  return p;
}

export function saveProgress(p) {
  local.set(KEY, {
    version: 1,
    res: p.res,
    built: p.built,
    pads: p.pads,
    furnace: p.furnace,
    axe: p.axe,
    bag: p.bag,
    speed: p.speed,
    muted: p.muted,
    baseLevel: p.baseLevel,
    bestLevel: p.bestLevel,
    stormWave: p.stormWave,
    playTime: Math.round(p.playTime || 0),
  });
}

export function resetProgress() {
  local.remove(KEY);
}

export const capFor = (bag) => CAP_BASE + bag * 30;
