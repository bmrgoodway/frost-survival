// 게임 규칙 값 모음 — 화면(UI)과 3D 월드가 같은 숫자를 보도록 한 곳에 모읍니다.

export const RES_ORDER = ['cash', 'wood', 'meat', 'gold', 'coal'];

export const RES = {
  cash: { name: '현금', icon: 'cash', color: '#59c96e', soft: '#d7f6dd' },
  wood: { name: '통나무', icon: 'wood', color: '#c68a4e', soft: '#f2e0c9' },
  meat: { name: '고기', icon: 'meat', color: '#e36b78', soft: '#fbdde0' },
  gold: { name: '금괴', icon: 'gold', color: '#f0c23c', soft: '#fbeec4' },
  coal: { name: '석탄', icon: 'coal', color: '#4f5b6b', soft: '#dfe5ec' },
};

// 가방(보관) 한도 — 자원마다 이만큼까지 모입니다.
export const CAP_BASE = 60;
export const CAP_PER_BAG = 30;

/* ── 시나리오(챕터)별 건설 존 ─────────────────────────────
   pad: 바닥에 그려지는 건설 존 (x, z 중심 / w, d 크기)
   cost: 넣어야 하는 자원
   goal: 챕터 목표에 들어가는 건물이면 true                                     */
const FURNACE = {
  id: 'furnace', name: '화로', pad: { x: 0, z: 4.1, w: 4.7, d: 4.7 },
  cost: { wood: 6 }, tag: '기지의 심장', goal: true,
  desc: '불을 붙여 기지 온도를 지킵니다. 주변에 있으면 체온이 회복됩니다.',
  effect: '기지 온도 ↑ · 체온 회복',
};
const BENCH = {
  id: 'bench', name: '작업대', pad: { x: -7.7, z: 6.6, w: 4.2, d: 4.2 },
  cost: { wood: 10, cash: 14 }, tag: '성장', goal: false,
  desc: '도끼·가방·이동 속도를 강화하고, 자원을 현금으로 바꿉니다.',
  effect: '강화 · 자원 판매',
};

export const CHAPTERS = [
  {
    id: 1,
    name: '설원 첫 야영지',
    sub: '화로를 세우고 첫 눈보라를 버텨 냅니다',
    tag: 'CHAPTER 01',
    accent: '#2f8ad4',
    sky: '#d9ecfb', fog: '#deedfa', fogFar: 118,
    start: { pos: { x: 0, z: -1.6 }, res: { cash: 0, wood: 0, meat: 0, gold: 0, coal: 0 } },
    buildings: [
      FURNACE, BENCH,
      {
        id: 'tent', name: '생존자 텐트', pad: { x: 7.7, z: 6.6, w: 4.2, d: 4.2 },
        cost: { wood: 14, cash: 18 }, tag: '동료', goal: true,
        desc: '파란 파카를 입은 생존자 두 명이 합류해 나무를 베어 옵니다.',
        effect: '동료 2명 합류',
      },
      {
        id: 'hunt', name: '사냥터', pad: { x: -10.4, z: 13.6, w: 4.2, d: 4.2 },
        cost: { wood: 16, meat: 6 }, tag: '식량', goal: true,
        desc: '말린 고기 창고와 사냥 의자를 세웁니다. 멧돼지가 기지 근처로 모입니다.',
        effect: '사냥감 증가 · 식량 보관',
      },
      {
        id: 'mine', name: '금광 채굴지', pad: { x: 10.4, z: 13.6, w: 4.2, d: 4.2 },
        cost: { wood: 20, cash: 26 }, tag: '광산', goal: false,
        desc: '갱도 입구와 광차를 놓아 금광석이 드러납니다.',
        effect: '금광석 노출',
      },
      {
        id: 'gate', name: '목책·성문', pad: { x: 0, z: 15.4, w: 5.2, d: 4.4 },
        cost: { wood: 26, gold: 2 }, tag: '방어', goal: true,
        desc: '기지 외곽을 두르는 눈 덮인 목책과 성문을 세웁니다.',
        effect: '눈보라 피해 ↓',
      },
    ],
    nodes: {
      ore: [[15.4, 0.6], [-15.9, 12.2], [17.6, 7.9], [-19.2, -6.2]],
      crate: [[2.9, -2.2], [-6.9, -3.1], [17.9, 3.4], [-16.6, 7.4]],
      boar: [[-4.5, -10.5], [9, -11.5], [15, -8]],
      coal: [],
    },
    goals: [
      { id: 'b:furnace', label: '화로 세우기' },
      { id: 'b:bench', label: '작업대 세우기' },
      { id: 'b:tent', label: '생존자 텐트 세우기' },
      { id: 'b:hunt', label: '사냥터 세우기' },
      { id: 'b:gate', label: '목책·성문 세우기' },
      { id: 'storm:1', label: '첫 눈보라 버텨 내기' },
    ],
    waves: 1,
    storm: { first: 55, gap: 55, base: 18, perWave: 2, drain: 1 },
    clear: '첫 야영지를 완성했습니다!',
    reward: { cash: 40, wood: 24, coal: 0 },
  },
  {
    id: 2,
    name: '빙하 광산과 난방 파이프',
    sub: '얼어붙은 광맥을 캐고 파이프를 이어 혹한기를 견딥니다',
    tag: 'CHAPTER 02',
    accent: '#2b93a8',
    sky: '#cfe6f4', fog: '#c9dfef', fogFar: 108,
    start: { pos: { x: 0, z: -1.6 }, res: { cash: 24, wood: 22, meat: 6, gold: 2, coal: 0 } },
    buildings: [
      FURNACE, BENCH,
      {
        id: 'drill', name: '광맥 굴착기', pad: { x: 8.6, z: 8.4, w: 4.4, d: 4.4 },
        cost: { wood: 18, cash: 24 }, tag: '광산', goal: true,
        desc: '빙하 아래 석탄 광맥을 뚫어 석탄 덩어리가 드러납니다.',
        effect: '석탄 광맥 노출',
      },
      {
        id: 'pipe', name: '난방 파이프', pad: { x: -8.6, z: 8.4, w: 4.4, d: 4.4 },
        cost: { wood: 14, coal: 4 }, tag: '난방', goal: true,
        desc: '화로의 열을 기지 외곽까지 끌어옵니다. 체온이 덜 빠집니다.',
        effect: '체온 감소 −22%',
      },
      {
        id: 'boiler', name: '보일러', pad: { x: 0, z: 14.4, w: 4.8, d: 4.2 },
        cost: { wood: 22, coal: 8, cash: 20 }, tag: '난방', goal: true,
        desc: '석탄을 태워 온기를 크게 넓힙니다. 석탄을 넣으면 열이 오래갑니다.',
        effect: '온기 범위 ↑ · 연료 효율 ↑',
      },
      {
        id: 'gate', name: '목책·성문', pad: { x: 0, z: 19.2, w: 5.2, d: 3.6 },
        cost: { wood: 26, gold: 2 }, tag: '방어', goal: false,
        desc: '기지 외곽을 두르는 눈 덮인 목책과 성문을 세웁니다.',
        effect: '눈보라 피해 ↓',
      },
    ],
    nodes: {
      ore: [[16.4, -1.2], [-17.2, 4.6]],
      crate: [[3.4, -4.2], [-9.4, -1.4], [18.2, 8.6], [-18.4, 11.2]],
      boar: [[-5.2, -11.2], [10.4, -12.4]],
      coal: [[13.6, 15.8], [15.2, 13.4], [-14.4, 15.2], [-12.2, 17.0]],
    },
    goals: [
      { id: 'b:furnace', label: '화로 다시 세우기' },
      { id: 'b:drill', label: '광맥 굴착기 세우기' },
      { id: 'b:pipe', label: '난방 파이프 잇기' },
      { id: 'b:boiler', label: '보일러 세우기' },
      { id: 'storm:2', label: '혹한기 눈보라 2차 버티기' },
    ],
    waves: 2,
    storm: { first: 48, gap: 46, base: 22, perWave: 3, drain: 1.35 },
    clear: '난방 파이프가 살아났습니다!',
    reward: { cash: 60, wood: 30, coal: 10 },
  },
  {
    id: 3,
    name: '얼어붙은 기차역 탈출',
    sub: '폐쇄된 설원 역을 되살려 마지막 열차로 탈출합니다',
    tag: 'CHAPTER 03',
    accent: '#b8722f',
    sky: '#e6d9c8', fog: '#e2d3bf', fogFar: 126,
    start: { pos: { x: 0, z: -2.6 }, res: { cash: 48, wood: 34, meat: 10, gold: 4, coal: 8 } },
    buildings: [
      {
        ...FURNACE, pad: { ...FURNACE.pad, z: 6.2 },
      },
      BENCH,
      {
        id: 'generator', name: '역 발전기', pad: { x: 9.4, z: 8.8, w: 4.4, d: 4.4 },
        cost: { wood: 20, coal: 6, cash: 30 }, tag: '전력', goal: true,
        desc: '멈춘 역의 전력을 되살립니다. 선로와 신호등이 켜집니다.',
        effect: '역 전력 복구',
      },
      {
        id: 'rail', name: '선로 복구', pad: { x: -9.4, z: 8.8, w: 4.4, d: 4.4 },
        cost: { wood: 24, gold: 4 }, tag: '선로', goal: true,
        desc: '눈에 파묻힌 선로를 다시 잇습니다.',
        effect: '열차 선로 개통',
      },
      {
        id: 'fuel', name: '열차 연료 보급', pad: { x: 0, z: 14.8, w: 4.8, d: 4.2 },
        cost: { coal: 12, cash: 40 }, tag: '탈출', goal: true,
        desc: '증기 기관차에 석탄을 채웁니다. 출발 준비의 마지막 단계입니다.',
        effect: '열차 출발 준비',
      },
      {
        id: 'gate', name: '역 방어벽', pad: { x: 0, z: 19.6, w: 5.4, d: 3.4 },
        cost: { wood: 26, gold: 3 }, tag: '방어', goal: false,
        desc: '역 앞을 막는 눈 덮인 바리케이드입니다. 야수 습격을 늦춥니다.',
        effect: '습격 피해 ↓',
      },
    ],
    nodes: {
      ore: [[17.2, -2.4], [-17.8, 1.2]],
      crate: [[4.2, -3.4], [-5.6, -2.6], [18.4, 6.4], [-18.6, 9.8], [2.2, 12.4]],
      boar: [[-6.4, -12.2], [11.2, -12.8], [16.4, -9.4]],
      coal: [[12.4, 16.8], [-13.8, 14.2]],
    },
    goals: [
      { id: 'b:furnace', label: '역 화로 지피기' },
      { id: 'b:generator', label: '발전기 복구' },
      { id: 'b:rail', label: '선로 복구' },
      { id: 'b:fuel', label: '열차 연료 보급' },
      { id: 'wave:3', label: '야수 습격 3웨이브 막기' },
    ],
    waves: 3,
    storm: { first: 60, gap: 58, base: 20, perWave: 3, drain: 1.2 },
    clear: '열차가 설원을 떠났습니다!',
    reward: { cash: 120, wood: 40, coal: 20 },
  },
];

export const CHAPTER_BY_ID = Object.fromEntries(CHAPTERS.map((c) => [c.id, c]));
export const chapterDef = (id) => CHAPTER_BY_ID[id] || CHAPTERS[0];
export const chapterBuildings = (id) => chapterDef(id).buildings;
export const buildingById = (chapterId, id) => chapterBuildings(chapterId).find((b) => b.id === id) || null;

// 작업대에서 강화하는 항목 (챕터가 바뀌어도 이어집니다)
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
  { res: 'coal', give: 4, cash: 40 },
];

// 눈보라 웨이브
export const STORM = { first: 55, gap: 55, base: 18, perWave: 2 };

// 체온
export const WARMTH = { max: 100, regen: 14, drain: 0.85, stormDrain: 2.6, chillAt: 32 };

export const START = {
  pos: { x: 0, z: -1.6 },
  res: { cash: 0, wood: 0, meat: 0, gold: 0, coal: 0 },
};

/* ── 돌발 이벤트(실시간 퀘스트) ───────────────────────────
   kind: rescue(조난자 구조) · wolves(야수 습격) · breakdown(화로 고장) · supply(보급품 투하) */
export const EVENTS = {
  rescue: {
    title: '조난자 구조', icon: '🆘', dur: 95,
    desc: '설원 외곽에 쓰러진 생존자를 화로 곁으로 데려오세요.',
    hint: '생존자에게 다가가면 따라옵니다 · 화로 반경 5m 안으로',
    reward: { cash: 30, wood: 8 },
  },
  wolves: {
    title: '야수(늑대) 무리 습격', icon: '🐺', dur: 70,
    desc: '굶주린 늑대 무리가 기지로 몰려옵니다. 모두 쫓아내세요.',
    hint: '늑대에게 다가가면 자동으로 공격합니다',
    reward: { meat: 8, cash: 18 },
  },
  breakdown: {
    title: '화로 과부하', icon: '🧯', dur: 40,
    desc: '화로가 과부하로 꺼졌습니다. 화로 곁에서 수리하세요.',
    hint: '화로 위에서 4초 동안 수리',
    reward: { cash: 20, coal: 4 },
  },
  supply: {
    title: '보급품 투하', icon: '🪂', dur: 50,
    desc: '보급 상자가 설원에 떨어졌습니다. 제한 시간 안에 회수하세요.',
    hint: '상자에 다가가면 회수됩니다',
    reward: { cash: 24, meat: 4, coal: 3 },
  },
};
