// 게임 규칙 값 모음 — 화면(UI)과 3D 월드가 같은 숫자를 보도록 한 곳에 모읍니다.

export const RES_ORDER = ['cash', 'wood', 'meat', 'gold'];

export const RES = {
  cash: { name: '현금', icon: 'cash', color: '#59c96e', soft: '#d7f6dd' },
  wood: { name: '통나무', icon: 'wood', color: '#c68a4e', soft: '#f2e0c9' },
  meat: { name: '고기', icon: 'meat', color: '#e36b78', soft: '#fbdde0' },
  gold: { name: '금괴', icon: 'gold', color: '#f0c23c', soft: '#fbeec4' },
};

// 가방(보관) 한도 — 자원마다 이만큼까지 모입니다.
export const CAP_BASE = 60;
export const CAP_PER_BAG = 30;

// 바닥 건설 존 — 순서대로 기지가 커집니다.
export const BUILDINGS = [
  {
    id: 'furnace', name: '화로', pad: { x: 0, z: 4.1, w: 4.7, d: 4.7 },
    cost: { wood: 6 }, tag: '기지의 심장',
    desc: '불을 붙여 기지 온도를 지킵니다. 주변에 있으면 체온이 회복됩니다.',
    effect: '기지 온도 ↑ · 체온 회복',
  },
  {
    id: 'bench', name: '작업대', pad: { x: -7.7, z: 6.6, w: 4.2, d: 4.2 },
    cost: { wood: 10, cash: 14 }, tag: '성장',
    desc: '도끼·가방·이동 속도를 강화하고, 자원을 현금으로 바꿉니다.',
    effect: '강화 · 자원 판매',
  },
  {
    id: 'tent', name: '생존자 텐트', pad: { x: 7.7, z: 6.6, w: 4.2, d: 4.2 },
    cost: { wood: 14, cash: 18 }, tag: '동료',
    desc: '파란 파카를 입은 생존자 두 명이 합류해 나무를 베어 옵니다.',
    effect: '동료 2명 합류',
  },
  {
    id: 'hunt', name: '사냥터', pad: { x: -10.4, z: 13.6, w: 4.2, d: 4.2 },
    cost: { wood: 16, meat: 6 }, tag: '식량',
    desc: '말린 고기 창고와 사냥 의자를 세웁니다. 멧돼지가 기지 근처로 모입니다.',
    effect: '사냥감 증가 · 식량 보관',
  },
  {
    id: 'mine', name: '금광 채굴지', pad: { x: 10.4, z: 13.6, w: 4.2, d: 4.2 },
    cost: { wood: 20, cash: 26 }, tag: '광산',
    desc: '갱도 입구와 광차를 놓아 금광석이 드러납니다.',
    effect: '금광석 노출',
  },
  {
    id: 'gate', name: '목책·성문', pad: { x: 0, z: 15.4, w: 5.2, d: 4.4 },
    cost: { wood: 26, gold: 2 }, tag: '방어',
    desc: '기지 외곽을 두르는 눈 덮인 목책과 성문을 세웁니다.',
    effect: '눈보라 피해 ↓',
  },
];

export const BUILDING_BY_ID = Object.fromEntries(BUILDINGS.map((b) => [b.id, b]));

// 작업대에서 강화하는 항목
export const UPGRADES = {
  furnace: {
    name: '화로', label: '화로 강화', max: 3, icon: '🔥',
    desc: '온기 범위와 기지 온도가 올라갑니다.',
    costs: [{ wood: 12, cash: 12 }, { wood: 18, cash: 22 }, { wood: 26, cash: 34 }],
  },
  axe: {
    name: '도끼', label: '도끼 강화', max: 3, icon: '🪓',
    desc: '한 번에 더 빨리 나무를 벱니다.',
    costs: [{ cash: 18 }, { cash: 34 }, { cash: 55 }],
  },
  bag: {
    name: '가방', label: '가방 확장', max: 2, icon: '🎒',
    desc: '자원을 더 많이 담아 둘 수 있습니다.',
    costs: [{ cash: 22 }, { cash: 40 }],
  },
  speed: {
    name: '이동', label: '이동 속도', max: 3, icon: '👣',
    desc: '설원을 더 빠르게 달립니다.',
    costs: [{ cash: 16 }, { cash: 30 }, { cash: 48 }],
  },
};

// 작업대에서 자원 → 현금 교환
export const SELL = [
  { res: 'wood', give: 5, cash: 12 },
  { res: 'meat', give: 3, cash: 15 },
  { res: 'gold', give: 1, cash: 150 },
];

// 눈보라 웨이브
export const STORM = { first: 55, gap: 55, base: 18, perWave: 2 };

// 체온
export const WARMTH = { max: 100, regen: 14, drain: 0.85, stormDrain: 2.6, chillAt: 32 };

export const START = {
  pos: { x: 0, z: -1.6 },
  res: { cash: 0, wood: 0, meat: 0, gold: 0 },
};
