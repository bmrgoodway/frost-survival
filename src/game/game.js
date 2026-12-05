import * as THREE from 'three';
import { World } from './world.js';
import { Scenery } from './scenery.js';
import { Pad, makeBuildingMesh, makeOre, makeCoalOre, makeCrate, makeBoar, Smoke } from './props.js';
import { makeCharacter, animateRig, makeCarryLog, makeTag } from './character.js';
import {
  UPGRADES, SELL, RES, STORM, WARMTH, chapterDef, chapterBuildings, CHAPTERS, EVENTS,
} from './defs.js';
import { saveProgress, capFor, mirrorActiveSlot } from './progress.js';
import { goalList, goalSummary, isCleared, nextChapterId } from './chapters.js';
import { Events } from './events.js';
import { Sfx } from './audio.js';
import { FloatTexts, Bursts, clamp, damp, rnd } from './util.js';

const BOUNDS = { x1: -22.5, x2: 22.5, z1: -16.5, z2: 19.8 };
const BASE_SPEED = 6.6;
const CAM_MENU = { pos: new THREE.Vector3(9, 25, 29), look: new THREE.Vector3(0, 1.2, 5) };
const PEER_COLORS = ['#2f83cf', '#4fc8ee', '#ffb347', '#e0699a'];

export class Game {
  constructor({ canvas, ui, progress, chapterId, role = 'solo', room = null, me = null }) {
    this.canvas = canvas;
    this.ui = ui;
    this.progress = progress;
    this.role = role;          // 'solo' | 'host' | 'guest'
    this.room = room;
    this.me = me || { id: 'host', nick: progress.nickname || '나' };
    this.chapterId = chapterId || progress.chapter || 1;
    this.chapter = chapterDef(this.chapterId);
    this.sfx = new Sfx();
    this.sfx.setMuted(!!progress.muted);

    /* ── 렌더러 ─────────────────────────────────── */
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(this.chapter.sky);
    this.scene.fog = new THREE.Fog(this.chapter.fog, 52, this.chapter.fogFar || 118);

    this.camera = new THREE.PerspectiveCamera(43, 1, 0.5, 260);
    this.camera.position.copy(CAM_MENU.pos);

    this.scene.add(new THREE.HemisphereLight('#eef9ff', '#a9c4da', 1.05));
    const sun = new THREE.DirectionalLight('#ffffff', 1.05);
    sun.position.set(-24, 46, 26);
    this.scene.add(sun);
    const fill = new THREE.DirectionalLight('#cfe6ff', 0.34);
    fill.position.set(20, 16, -24);
    this.scene.add(fill);
    this.scene.add(new THREE.AmbientLight('#ffffff', 0.3));

    /* ── 상태 ───────────────────────────────────── */
    const live = progress;
    this.res = { ...this.chapter.start.res, ...(live.res || {}) };
    this.built = { ...(live.built || {}) };
    this.levels = {
      furnace: live.levels?.furnace ?? live.furnace ?? 1,
      axe: live.levels?.axe ?? live.axe ?? 0,
      bag: live.levels?.bag ?? live.bag ?? 0,
      speed: live.levels?.speed ?? live.speed ?? 0,
    };
    this.muted = !!live.muted;
    this.playTime = live.playTime || 0;

    this.player = {
      x: live.pos?.x ?? this.chapter.start.pos.x,
      z: live.pos?.z ?? this.chapter.start.pos.z,
      facing: 0, moving: 0,
    };
    this.survivors = [];
    this.fuel = Number.isFinite(live.fuel) ? live.fuel : (this.built.furnace ? 55 : 0);
    this.warmth = WARMTH.max;
    this.storm = {
      active: false, wave: live.stormWave || 0,
      next: this.chapter.storm.first, t: 0, warn: 0, dur: 0,
    };
    this.stormsSurvived = 0;
    this.mode = 'menu';
    this.phase = 'play';
    this.paused = false;
    this.time = 0;
    this.fps = 60;
    this._saveAt = 0;
    this._hudAt = 0;
    this._netAt = 0;
    this._inAt = 0;
    this.ready = false;
    this.cleared = false;
    this.remotes = new Map();
    this.remoteOrder = [];

    /* ── 월드 ───────────────────────────────────── */
    this.world = new World(this.scene, this.camera);
    this.scenery = new Scenery(this.scene);
    this.scenery.apply(this.chapterId);
    this.texts = new FloatTexts(this.scene, 18);
    this.bursts = new Bursts(this.scene, 70);
    this.smoke = new Smoke(this.scene, 12);
    this.flyers = new Flyers(this.scene, 30);
    this.events = new Events(this);

    this.rig = makeCharacter({ kind: 'hero' });
    this.rig.group.scale.setScalar(1.25);
    this.rig.group.position.set(this.player.x, 0, this.player.z);
    this.scene.add(this.rig.group);
    this.myTag = makeTag(this.me.nick || '나');
    this.myTag.position.y = 2.5;
    this.myTag.visible = this.role !== 'solo';
    this.rig.group.add(this.myTag);

    /* ── 건설 존 ────────────────────────────────── */
    this.pads = chapterBuildings(this.chapterId).map((def) => {
      const pad = new Pad(def);
      pad.group.position.set(def.pad.x, 0, def.pad.z);
      this.scene.add(pad.group);
      const entry = {
        def, pad, built: !!this.built[def.id], mesh: null, anim: 0,
        paid: { ...(live.pads?.[def.id] || {}) },
      };
      pad.built = entry.built;
      return entry;
    });
    for (const e of this.pads) if (e.built) this.restoreBuilding(e);
    if (this.built.tent) this.spawnSurvivors();

    /* ── 채집 대상 ──────────────────────────────── */
    this.ores = [];
    this.coals = [];
    this.crates = [];
    this.boars = [];
    for (const [x, z] of this.chapter.nodes.ore) this.addOre(x, z);
    for (const [x, z] of this.chapter.nodes.crate) this.addCrate(x, z);
    for (const [x, z] of this.chapter.nodes.boar) this.addBoar(x, z);
    for (const [x, z] of this.chapter.nodes.coal) this.addCoal(x, z);
    if (this.built.mine) this.revealMineOre();
    if (this.built.drill) this.revealCoal();
    if (this.built.hunt) this.addHuntBoars();

    /* ── 입력 ───────────────────────────────────── */
    this.keys = { up: false, down: false, left: false, right: false };
    this.joy = { x: 0, y: 0 };
    this.center = new THREE.Vector3(0, 0, 0);
    this.harvest = null;
    this.padInside = null;
    this._bindKeys();
    this.onResize = this.onResize.bind(this);
    window.addEventListener('resize', this.onResize);
    this.onResize();

    /* ── 네트워크 ───────────────────────────────── */
    if (room) this.bindRoom(room);

    this._last = performance.now();
    this.loop = this.loop.bind(this);
    this._raf = requestAnimationFrame(this.loop);
  }

  /* ── 화면 크기 ───────────────────────────────── */
  onResize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.aspect = w / h;
    const portrait = this.aspect < 0.85;
    this.camConf = portrait
      ? { dist: 14.2, height: 16.4, fov: 52, look: 0.9, lookZ: 1.2 }
      : { dist: 18.5, height: 18.2, fov: 42, look: 0.6, lookZ: 1.4 };
    this.camera.fov = this.camConf.fov;
    this.camera.updateProjectionMatrix();
  }

  _bindKeys() {
    const map = (code) => {
      switch (code) {
        case 'ArrowUp': case 'KeyW': return 'up';
        case 'ArrowDown': case 'KeyS': return 'down';
        case 'ArrowLeft': case 'KeyA': return 'left';
        case 'ArrowRight': case 'KeyD': return 'right';
        default: return null;
      }
    };
    window.addEventListener('keydown', (e) => {
      const k = map(e.code);
      if (!k) return;
      e.preventDefault();
      this.keys[k] = true;
      this.sfx.ensure();
    });
    window.addEventListener('keyup', (e) => {
      const k = map(e.code);
      if (!k) return;
      e.preventDefault();
      this.keys[k] = false;
    });
    window.addEventListener('blur', () => { this.keys.up = this.keys.down = this.keys.left = this.keys.right = false; });
  }

  setJoystick(x, y) { this.joy.x = x; this.joy.y = y; }

  /* ── 시작 / 일시정지 ─────────────────────────── */
  start() {
    if (this.mode === 'play') return;
    this.mode = 'play';
    this.sfx.ensure();
    this.ui.hud(this.snapshot());
    this.ui.goals?.(this.goalState());
  }

  setPaused(v) { this.paused = !!v; }

  toggleMute() {
    this.muted = !this.muted;
    this.sfx.setMuted(this.muted);
    this.progress.muted = this.muted;
    saveProgress(this.progress);
    return this.muted;
  }

  /* ── 자원 ───────────────────────────────────── */
  cap() { return capFor(this.levels.bag); }

  addRes(kind, amount, opts = {}) {
    if (!RES[kind]) return 0;
    const cap = this.cap();
    const before = this.res[kind] || 0;
    this.res[kind] = Math.min(cap, before + amount);
    const got = this.res[kind] - before;
    if (got > 0) {
      if (opts.text !== false) {
        this.texts.show(`+${got} ${RES[kind].name}`, new THREE.Vector3(this.player.x, 2.35, this.player.z), opts.color || '#ffffff', 2.9);
      }
      this.ui.hud(this.snapshot());
      this.dirty = true;
    } else if (!opts.quiet && this.role !== 'guest') {
      this.toast('가방이 가득 찼습니다 · 작업대에서 가방을 넓히세요', 'warn');
    }
    return got;
  }

  pay(kind, amount) {
    if ((this.res[kind] || 0) < amount) return false;
    this.res[kind] -= amount;
    this.dirty = true;
    this.ui.hud(this.snapshot());
    return true;
  }

  toast(text, tone = '') { this.ui.toast(text, tone); }

  /* ── 건물 복원 ───────────────────────────────── */
  restoreBuilding(entry) {
    const id = entry.def.id;
    const mesh = makeBuildingMesh(id, this.levels.furnace);
    mesh.position.set(entry.def.pad.x, 0, entry.def.pad.z);
    this.scene.add(mesh);
    entry.mesh = mesh;
    entry.built = true;
    entry.pad.built = true;
  }

  baseLevel() {
    let n = 1;
    for (const e of this.pads) if (e.built) n++;
    return n;
  }

  furnacePad() {
    const e = this.pads.find((p) => p.def.id === 'furnace') || this.pads[0];
    return { x: e.def.pad.x, z: e.def.pad.z, entry: e };
  }

  openPadAt(x, z) {
    for (const e of this.pads) {
      const p = e.def.pad;
      if (Math.abs(x - p.x) <= p.w / 2 && Math.abs(z - p.z) <= p.d / 2) return e;
    }
    return null;
  }

  /* ── 채집 대상 만들기 ───────────────────────── */
  addOre(x, z) {
    const g = makeOre();
    g.position.set(x, 0, z);
    this.scene.add(g);
    this.ores.push({ type: 'ore', group: g, x, z, hp: 3, maxHp: 3, alive: true, respawn: 0 });
  }

  addCoal(x, z) {
    const g = makeCoalOre();
    g.position.set(x, 0, z);
    this.scene.add(g);
    this.coals.push({ type: 'coal', group: g, x, z, hp: 3, maxHp: 3, alive: true, respawn: 0 });
  }

  addCrate(x, z) {
    const g = makeCrate();
    g.position.set(x, 0, z);
    g.rotation.y = rnd(-0.3, 0.3);
    this.scene.add(g);
    this.crates.push({ type: 'crate', group: g, x, z, hp: 1, maxHp: 1, alive: true, respawn: 0 });
  }

  addBoar(x, z) {
    const g = makeBoar();
    g.position.set(x, 0, z);
    this.scene.add(g);
    this.boars.push({
      type: 'boar', group: g, x, z, homeX: x, homeZ: z,
      hp: 2, maxHp: 2, alive: true, respawn: 0, t: rnd(0, 10), dir: rnd(0, 6.28),
    });
  }

  addHuntBoars() {
    this.addBoar(-9.5, 9.5);
    this.addBoar(-12.5, 10.8);
  }

  revealMineOre() {
    if (this.ores.length > 6) return;
    this.addOre(11.2, 17.4);
    this.addOre(13.4, 15.9);
    this.addOre(8.7, 18.2);
  }

  revealCoal() {
    if (this.coals.length > 6) return;
    this.addCoal(11.6, 16.6);
    this.addCoal(13.8, 15.2);
    this.addCoal(9.4, 18.6);
  }

  /* ── 동료 ───────────────────────────────────── */
  spawnSurvivors(displayOnly = false) {
    if (this.survivors.length) return;
    if (this.role === 'guest' && !displayOnly) return;
    for (let i = 0; i < 2; i++) {
      const rig = makeCharacter({ kind: 'friend' });
      rig.group.scale.setScalar(1.05);
      rig.group.position.set(7.7 + (i ? 1.9 : -1.9), 0, 9.4);
      rig.group.rotation.y = Math.PI;
      this.scene.add(rig.group);
      const tag = makeTag(i ? '동료 B' : '동료 A');
      rig.group.add(tag);
      this.survivors.push({
        rig, x: rig.group.position.x, z: rig.group.position.z, side: i ? 1 : -1,
        state: displayOnly ? 'idle' : 'seek', node: null, chop: -1, t: rnd(0, 2), carry: false,
        wait: displayOnly ? 0 : 0.5 + i * 0.6,
      });
    }
  }

  /* ── 메인 루프 ───────────────────────────────── */
  loop(now) {
    this._raf = requestAnimationFrame(this.loop);
    const raw = (now - this._last) / 1000;
    this._last = now;
    const dt = Math.min(0.05, Math.max(0.0001, raw));
    this.fps = this.fps * 0.92 + (1 / Math.max(0.0001, raw)) * 0.08;
    this.time += dt;

    if (!this.paused) {
      if (this.mode === 'play') {
        this.updatePlay(dt);
        this.playTime += dt;
      } else {
        this.updateMenu(dt);
      }
      this.world.update(dt, this.time, this.storm.active);
      this.scenery.update(dt, this.time);
      this.texts.update(dt);
      this.bursts.update(dt, this.camera);
      this.smoke.update(dt);
      this.flyers.update(dt);
      this.updateRemotes(dt);
      if (this.cleared && this.chapterId === 3) {
        if (this.scenery.depart(dt)) this.ui.endingDone?.();
      }
    }
    this.updateCamera(dt);
    this.renderer.render(this.scene, this.camera);
    if (!this.ready) this.ready = true;
  }

  updateMenu(dt) {
    const t = this.time;
    const a = Math.PI * 0.18 + Math.sin(t * 0.12) * 0.22;
    const r = 30;
    const cx = 0, cz = 6;
    this.camera.position.lerp(new THREE.Vector3(cx + Math.sin(a) * r, 24, cz + Math.cos(a) * r), Math.min(1, dt * 0.6));
    this.camera.lookAt(new THREE.Vector3(0, 1.4, 5));
    const furnace = this.pads.find((p) => p.def.id === 'furnace') || this.pads[0];
    if (furnace?.mesh) this.animateFire(furnace.mesh, dt);
    for (const b of this.boars) this.moveBoar(b, dt, false);
    animateRig(this.rig, dt, { moveAmt: 0, t, chop: -1 });
  }

  updatePlay(dt) {
    if (this.role === 'guest') this.updateGuest(dt);
    else this.updateSim(dt);
  }

  /* ── 혼자/방장: 게임 전체를 굴립니다 ─────────── */
  updateSim(dt) {
    const t = this.time;
    const P = this.player;

    this.movePlayer(dt);
    this.updateWarmth(dt);
    this.updateStorm(dt);
    this.updateFuel(dt);
    this.updatePads(dt, this.openPadAt(P.x, P.z));
    this.updateHarvest(dt, this.openPadAt(P.x, P.z));
    this.updateSurvivors(dt);
    this.updateNodes(dt);
    this.events.update(dt);
    this.updateBuildings(dt);

    animateRig(this.rig, dt, {
      moveAmt: P.moving, t,
      chop: this.harvest ? this.harvest.swing : -1,
    });

    this.checkGoals();

    this._saveAt += dt;
    if (this._saveAt > 2.4) { this._saveAt = 0; this.save(); }

    this._hudAt += dt;
    if (this._hudAt > 0.12) {
      this._hudAt = 0;
      this.ui.hud(this.snapshot());
    }

    if (this.role === 'host' && this.room) {
      this._netAt += dt;
      if (this._netAt > 0.1) { this._netAt = 0; this.room.sendState(this.netState()); }
    }
  }

  /* ── 참가자: 내 캐릭터만 움직이고, 나머지는 방장 상태를 따릅니다 ── */
  updateGuest(dt) {
    const t = this.time;
    const P = this.player;
    this.movePlayer(dt);
    this.updateWarmth(dt);
    this.updateStormVisual(dt);
    this.updateNodes(dt);
    this.updateBuildings(dt);

    // 채집: 방장에게 요청
    const padHere = this.openPadAt(P.x, P.z);
    const showPad = padHere && !padHere.built ? padHere : null;
    this.ui.pad(showPad ? { id: showPad.def.id, name: showPad.def.name, cost: showPad.def.cost, paid: showPad.paid } : null);
    this.padInside = showPad;
    const target = padHere && !padHere.built ? null : this.findTarget();
    if (target) {
      if (!this.harvest || this.harvest.node !== target.node) {
        const interval = target.kind === 'tree'
          ? 0.85 / (1 + 0.35 * this.levels.axe)
          : target.kind === 'ore' || target.kind === 'coal' ? 1.25 : target.kind === 'boar' ? 1.15 : 0.9;
        this.harvest = { node: target.node, kind: target.kind, t: 0, swing: 0, interval, idx: target.idx };
      }
      const h = this.harvest;
      h.t += dt;
      h.swing = clamp(h.t / h.interval, 0, 1);
      if (h.t >= h.interval) {
        h.t = 0; h.swing = 0;
        this.room?.sendAct({ k: 'hit', t: h.kind, i: h.idx });
        this.sfx.chop?.();
      }
    } else {
      this.harvest = null;
    }

    // 건설 존 위에 서면 자원 넣기 요청
    if (padHere && !padHere.built) {
      this.padTimer = (this.padTimer || 0) + dt;
      if (this.padTimer > 0.34) { this.padTimer = 0; this.room?.sendAct({ k: 'put', pad: padHere.def.id }); }
    }
    // 화로에 장작 넣기
    const f = this.furnacePad();
    if (f.entry.built && Math.hypot(P.x - f.x, P.z - f.z) < 2.3 && this.fuel < 92) {
      this.feedTimer = (this.feedTimer || 0) + dt;
      if (this.feedTimer > 1.2) { this.feedTimer = 0; this.room?.sendAct({ k: 'feed' }); }
    }
    // 위치 보내기
    this._inAt += dt;
    if (this._inAt > 0.12) {
      this._inAt = 0;
      this.room?.sendInput({ x: +P.x.toFixed(2), z: +P.z.toFixed(2), f: +P.facing.toFixed(2), mv: +P.moving.toFixed(2) });
    }

    animateRig(this.rig, dt, { moveAmt: P.moving, t, chop: this.harvest ? this.harvest.swing : -1 });

    this._hudAt += dt;
    if (this._hudAt > 0.12) {
      this._hudAt = 0;
      this.ui.hud(this.snapshot());
    }
  }

  /* ── 이동 ───────────────────────────────────── */
  movePlayer(dt) {
    const P = this.player;
    let ix = (this.keys.right ? 1 : 0) - (this.keys.left ? 1 : 0) + this.joy.x;
    let iz = (this.keys.down ? 1 : 0) - (this.keys.up ? 1 : 0) + this.joy.y;
    let mag = Math.hypot(ix, iz);
    if (mag > 1) { ix /= mag; iz /= mag; mag = 1; }
    if (mag < 0.08) mag = 0;
    P.moving = damp(P.moving, mag, 12, dt);

    const chilled = this.warmth < WARMTH.chillAt ? 0.62 : 1;
    const speed = BASE_SPEED * (1 + 0.12 * this.levels.speed) * chilled;
    if (mag > 0) {
      P.x = clamp(P.x + ix * speed * dt, BOUNDS.x1, BOUNDS.x2);
      P.z = clamp(P.z + iz * speed * dt, BOUNDS.z1, BOUNDS.z2);
      const want = Math.atan2(ix, iz);
      let diff = want - P.facing;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      P.facing += diff * Math.min(1, dt * 14);
    }
    this.rig.group.position.set(P.x, 0, P.z);
    this.rig.group.rotation.y = P.facing;
  }

  /* ── 체온 ───────────────────────────────────── */
  heatRadius() {
    const furnace = this.furnacePad().entry;
    if (!furnace.built || this.events.furnaceBroken) return 0;
    const boiler = this.built.boiler ? 1.5 : 0;
    return 4.4 + this.levels.furnace * 1.15 + Math.min(1.2, this.fuel / 90) + boiler;
  }

  updateWarmth(dt) {
    const P = this.player;
    const f = this.furnacePad();
    const distF = Math.hypot(P.x - f.x, P.z - f.z);
    const heatR = this.heatRadius();
    const nearFire = heatR > 0 && distF < heatR;
    const drainBase = this.storm.active ? WARMTH.stormDrain : WARMTH.drain;
    const drain = drainBase * (this.storm.drainScale || 1);
    if (nearFire) {
      this.warmth = Math.min(WARMTH.max, this.warmth + WARMTH.regen * dt * (1 + this.fuel / 160));
    } else {
      let shield = this.built.gate ? 0.68 : 1;
      if (this.built.pipe) shield *= 0.78;
      if (this.events.furnaceBroken) shield *= 1.15;
      this.warmth = Math.max(0, this.warmth - drain * dt * shield * (1 - this.levels.furnace * 0.04));
    }
    // 보일러 앞에서는 조금 더 따뜻합니다
    if (this.built.boiler) {
      const b = this.pads.find((p) => p.def.id === 'boiler');
      if (b && Math.hypot(P.x - b.def.pad.x, P.z - b.def.pad.z) < 3.4) {
        this.warmth = Math.min(WARMTH.max, this.warmth + WARMTH.regen * 0.5 * dt);
      }
    }
  }

  updateFuel(dt) {
    const furn = this.furnacePad().entry;
    if (!furn.built) return;
    const eff = this.built.boiler ? 0.7 : 1;
    const broken = this.events.furnaceBroken ? 0 : 1;
    this.fuel = Math.max(0, this.fuel - (0.45 + (this.storm.active ? 1.15 : 0)) * eff * broken * dt);
  }

  updateStormVisual(dt) {
    // 참가자는 방장이 보낸 눈보라 상태만 그립니다
    const S = this.storm;
    S.t = Math.max(0, (S.t || 0) - dt);
    this.ui.storm?.(this.stormState());
    document.body.classList.toggle('storm', S.active);
  }

  updateStorm(dt) {
    const S = this.storm;
    const cfg = this.chapter.storm;
    if (!S.active) {
      S.next -= dt;
      if (S.next <= 14 && S.warn <= 0) { S.warn = 1; this.toast('눈보라가 다가오고 있습니다', 'warn'); }
      if (S.next <= 0) {
        S.active = true;
        S.wave += 1;
        S.t = Math.min(52, cfg.base + cfg.perWave * (S.wave - 1));
        S.dur = S.t;
        S.drainScale = cfg.drain;
        this.sfx.storm(true);
        this.ui.storm?.(this.stormState());
        this.toast(`눈보라 ${S.wave}차 · 화로 곁을 지키세요!`, 'warn');
        this.bursts.spawn(new THREE.Vector3(this.player.x, 1.6, this.player.z), {
          count: 18, color: '#ffffff', size: 0.5, spread: 4, up: 4, life: 0.9,
        });
        this.events.onStormStart?.();
      }
    } else {
      S.t -= dt;
      if (S.t <= 0) {
        S.active = false;
        S.warn = 0;
        S.next = cfg.gap;
        this.sfx.storm(false);
        this.ui.storm?.(this.stormState());
        this.toast('눈보라가 지나갔습니다', 'good');
        this.stormsSurvived += 1;
        this.progress.stormWave = S.wave;
      }
    }
    this.ui.storm?.(this.stormState());
  }

  stormState() {
    return {
      active: this.storm.active,
      wave: this.storm.wave,
      sec: this.storm.active ? Math.ceil(this.storm.t) : Math.ceil(Math.max(0, this.storm.next)),
      dur: this.storm.dur || this.chapter.storm.base,
      warn: this.storm.next <= 14 && !this.storm.active,
    };
  }

  /* ── 건설 존 처리 ───────────────────────────── */
  updatePads(dt, padHere) {
    let shown = null;
    for (const e of this.pads) {
      const inside = padHere === e && !e.built;
      if (inside) shown = e;
      e.pad.update(dt, this.time, e.paid, inside);
      if (inside && e.anim === 0 && this.role !== 'guest') this.contribute(e, dt);
    }
    this.padInside = shown;
    this.ui.pad(shown ? {
      id: shown.def.id, name: shown.def.name, cost: shown.def.cost, paid: shown.paid,
    } : null);
  }

  contribute(e, dt, by = 'me') {
    const cost = e.def.cost;
    e.padTimer = (e.padTimer || 0) + dt;
    if (e.padTimer < 0.16) return;
    e.padTimer = 0;

    const keys = Object.keys(cost);
    const done = keys.every((k) => (e.paid[k] || 0) >= cost[k]);
    if (done) { this.finishPad(e); return; }

    const key = keys.find((k) => (e.paid[k] || 0) < cost[k] && this.res[k] > 0);
    if (!key) {
      const missing = keys.filter((k) => (e.paid[k] || 0) < cost[k]);
      const now = this.time;
      if (now - (this._missAt || 0) > 2.6) {
        this._missAt = now;
        const names = missing.map((k) => RES[k].name).join('·');
        this.toast(`${names}이(가) 부족합니다`, 'warn');
        this.sfx.deny();
      }
      return;
    }
    this.res[key] -= 1;
    e.paid[key] = (e.paid[key] || 0) + 1;
    this.progress.pads = this.progress.pads || {};
    this.progress.pads[e.def.id] = e.paid;
    this.dirty = true;
    this.sfx.tick();
    const from = by === 'me' ? new THREE.Vector3(this.player.x, 1.1, this.player.z)
      : (this.remotes.get(by) ? new THREE.Vector3(this.remotes.get(by).x, 1.1, this.remotes.get(by).z) : new THREE.Vector3(this.player.x, 1.1, this.player.z));
    this.flyers.spawn(
      from,
      new THREE.Vector3(e.def.pad.x + rnd(-0.4, 0.4), 0.75, e.def.pad.z + rnd(-0.4, 0.4)),
      RES[key].color,
    );
    this.ui.hud(this.snapshot());
  }

  finishPad(e) {
    const id = e.def.id;
    e.built = true;
    e.pad.built = true;
    this.built[id] = true;
    this.progress.built = this.built;
    if (this.progress.pads) delete this.progress.pads[id];

    const mesh = makeBuildingMesh(id, this.levels.furnace);
    mesh.position.set(e.def.pad.x, 0, e.def.pad.z);
    mesh.scale.set(1, 0.05, 1);
    this.scene.add(mesh);
    e.mesh = mesh;
    e.anim = 0.7;

    this.bursts.spawn(new THREE.Vector3(e.def.pad.x, 0.6, e.def.pad.z), {
      count: 22, color: '#ffffff', size: 0.5, spread: 3.4, up: 5, life: 0.9,
    });
    this.sfx.build();
    this.ui.built(id, e.def.name);
    this.toast(`${e.def.name} 완성! 기지 Lv.${this.baseLevel()}`, 'good');
    this.texts.show(`${e.def.name} 완성!`, new THREE.Vector3(e.def.pad.x, 3.3, e.def.pad.z), '#8ef7c0', 2.7);

    const pd = e.def.pad;
    let ang = Math.atan2(this.player.x - pd.x, this.player.z - pd.z);
    if (Math.hypot(this.player.x - pd.x, this.player.z - pd.z) < 0.4) ang = 0;
    const out = Math.max(pd.w, pd.d) / 2 + 1.0;
    this.player.x = clamp(pd.x + Math.sin(ang) * out, BOUNDS.x1, BOUNDS.x2);
    this.player.z = clamp(pd.z + Math.cos(ang) * out, BOUNDS.z1, BOUNDS.z2);

    if (id === 'furnace') { this.fuel = 60; this.warmth = WARMTH.max; }
    if (id === 'tent') this.spawnSurvivors();
    if (id === 'hunt') this.addHuntBoars();
    if (id === 'mine') this.revealMineOre();
    if (id === 'drill') this.revealCoal();

    this.save();
    this.ui.hud(this.snapshot());
    this.ui.goals?.(this.goalState());
  }

  /* ── 채집 ───────────────────────────────────── */
  findTarget() {
    const P = this.player;
    let best = null, bestD = 99;
    const consider = (node, range, kind, idx) => {
      if (!node.alive) return;
      const d = Math.hypot(P.x - node.x, P.z - node.z);
      if (d < range && d < bestD) { bestD = d; best = { node, kind, dist: d, idx }; }
    };
    this.boars.forEach((b, i) => consider(b, 2.15, 'boar', i));
    this.crates.forEach((c, i) => consider(c, 2.2, 'crate', i));
    this.ores.forEach((o, i) => consider(o, 2.45, 'ore', i));
    this.coals.forEach((c, i) => consider(c, 2.45, 'coal', i));
    if (this.world.chopTrees) {
      this.world.chopTrees.forEach((tr, i) => {
        const d = Math.hypot(P.x - tr.x, P.z - tr.z);
        if (tr.alive && d < 2.75 + tr.size * 0.2 && d < bestD) { bestD = d; best = { node: tr, kind: 'tree', dist: d, idx: i }; }
      });
    }
    return best;
  }

  updateHarvest(dt, padHere) {
    if (padHere && !padHere.built) { this.harvest = null; return; }
    const target = this.findTarget();
    if (!target) { this.harvest = null; return; }
    if (!this.harvest || this.harvest.node !== target.node) {
      const interval = target.kind === 'tree'
        ? 0.85 / (1 + 0.35 * this.levels.axe)
        : target.kind === 'ore' || target.kind === 'coal' ? 1.25 : target.kind === 'boar' ? 1.15 : 0.9;
      this.harvest = { node: target.node, kind: target.kind, t: 0, swing: 0, interval, idx: target.idx };
    }
    const h = this.harvest;
    h.t += dt;
    h.swing = clamp(h.t / h.interval, 0, 1);
    if (h.t >= h.interval) {
      h.t = 0; h.swing = 0;
      this.hitNode(h);
    }
  }

  hitNode(h, by = 'me') {
    const n = h.node;
    const pos = new THREE.Vector3(n.x, h.kind === 'boar' ? 1.1 : 1.4, n.z);
    const actor = by === 'me' ? new THREE.Vector3(this.player.x, 2.35, this.player.z)
      : (this.remotes.get(by) ? new THREE.Vector3(this.remotes.get(by).x, 2.35, this.remotes.get(by).z) : pos.clone());
    if (h.kind === 'tree') {
      this.sfx.chop();
      this.world.hitTree(n);
      n.hp -= 1;
      this.addRes('wood', 1, { color: '#ffe0b0', text: by === 'me' });
      this.bursts.spawn(pos, { count: 6, color: '#e6d3b8', size: 0.26, spread: 1.4, up: 2.4, life: 0.5 });
      if (n.hp <= 0) {
        n.alive = false;
        n.respawn = 24;
        n.group.visible = false;
        this.bursts.spawn(new THREE.Vector3(n.x, 1.0, n.z), { count: 16, color: '#ffffff', size: 0.45, spread: 2.6, up: 4, life: 0.8 });
        if (by === 'me') this.toast('나무를 베었습니다 · 24초 뒤 다시 자랍니다');
      }
    } else if (h.kind === 'ore') {
      this.sfx.mine();
      n.hp -= 1;
      this.addRes('gold', 1, { color: '#ffe680', text: by === 'me' });
      this.bursts.spawn(pos, { count: 6, color: '#f7d24a', size: 0.22, spread: 1.6, up: 2.6, life: 0.5 });
      if (n.hp <= 0) { n.alive = false; n.respawn = 30; n.group.visible = false; }
    } else if (h.kind === 'coal') {
      this.sfx.mine();
      n.hp -= 1;
      this.addRes('coal', 1, { color: '#c9d3de', text: by === 'me' });
      this.bursts.spawn(pos, { count: 6, color: '#3c4552', size: 0.22, spread: 1.6, up: 2.6, life: 0.5 });
      if (n.hp <= 0) { n.alive = false; n.respawn = 34; n.group.visible = false; }
    } else if (h.kind === 'crate') {
      this.sfx.coin();
      n.alive = false; n.respawn = 40; n.group.visible = false;
      this.addRes('meat', 2, { text: false });
      this.addRes('cash', 8, { text: by === 'me' });
      this.bursts.spawn(pos, { count: 12, color: '#ffe08a', size: 0.3, spread: 2, up: 3.4, life: 0.7 });
      if (by === 'me') this.toast('보급 상자를 열었습니다 · 고기 2, 현금 8');
    } else if (h.kind === 'boar') {
      this.sfx.hunt();
      n.hp -= 1;
      n.group.position.x += rnd(-0.3, 0.3);
      if (n.hp <= 0) {
        n.alive = false; n.respawn = 26; n.group.visible = false;
        this.addRes('meat', 2, { color: '#ffc2c8', text: by === 'me' });
        this.bursts.spawn(pos, { count: 14, color: '#ffffff', size: 0.4, spread: 2.2, up: 3.6, life: 0.7 });
        if (by === 'me') this.toast('멧돼지를 사냥했습니다 · 고기 2');
      }
    }
  }

  updateNodes(dt) {
    if (this.role !== 'guest') for (const b of this.boars) this.moveBoar(b, dt, true);
    for (const list of [this.ores, this.coals]) {
      for (const o of list) {
        if (!o.alive && this.role !== 'guest') {
          o.respawn -= dt;
          if (o.respawn <= 0) { o.alive = true; o.hp = o.maxHp; o.group.visible = true; }
        }
      }
    }
    for (const c of this.crates) {
      if (!c.alive && this.role !== 'guest') {
        c.respawn -= dt;
        if (c.respawn <= 0) { c.alive = true; c.group.visible = true; }
      }
    }
  }

  moveBoar(b, dt, live) {
    if (!b.alive) return;
    b.t += dt;
    const P = this.player;
    const distP = live ? Math.hypot(P.x - b.x, P.z - b.z) : 99;
    let tx, tz, spd;
    if (distP < 4.6) {
      const a = Math.atan2(b.x - P.x, b.z - P.z);
      tx = b.x + Math.sin(a) * 2;
      tz = b.z + Math.cos(a) * 2;
      spd = 2.6;
    } else {
      const a = b.dir + Math.sin(b.t * 0.7) * 0.8;
      tx = b.homeX + Math.sin(a) * 2.6;
      tz = b.homeZ + Math.cos(a * 1.3) * 2.2;
      spd = 1.15;
    }
    const dx = tx - b.x, dz = tz - b.z;
    const d = Math.hypot(dx, dz);
    if (d > 0.15) {
      b.x += (dx / d) * spd * dt;
      b.z += (dz / d) * spd * dt;
      b.group.rotation.y = Math.atan2(dx, dz);
    }
    b.group.position.set(b.x, 0, b.z);
    const u = b.group.userData;
    if (u.legs) {
      const w = Math.sin(b.t * 9) * 0.35 * (d > 0.15 ? 1 : 0.2);
      u.legs.forEach((leg, i) => { leg.rotation.x = (i % 2 ? w : -w); });
      b.group.position.y = Math.abs(Math.sin(b.t * 9)) * 0.03;
    }
  }

  /* ── 건물 애니메이션 ───────────────────────── */
  updateBuildings(dt) {
    const furnaceEntry = this.furnacePad().entry;
    const fx = furnaceEntry.def.pad.x, fz = furnaceEntry.def.pad.z;
    for (const e of this.pads) {
      if (e.anim > 0) {
        e.anim = Math.max(0, e.anim - dt);
        const k = 1 - e.anim / 0.7;
        const s = k < 1 ? 0.2 + 0.8 * easeBack(k) : 1;
        e.mesh.scale.set(1, Math.max(0.02, s), 1);
        e.mesh.position.y = (1 - s) * -0.4;
        if (e.anim === 0) { e.mesh.scale.set(1, 1, 1); e.mesh.position.y = 0; }
      }
      if (e.def.id === 'furnace' && e.mesh) {
        this.animateFire(e.mesh, dt);
        if (e.mesh.userData.fire) {
          const broken = this.events.furnaceBroken;
          e.mesh.userData.fire.visible = !broken;
          e.mesh.userData.fireCore.visible = !broken;
          if (e.mesh.userData.light) e.mesh.userData.light.intensity = broken ? 0.2 : 2.1 + Math.sin(this.time * 13) * 0.5;
        }
      }
      if (e.def.id === 'tent' && e.mesh && Math.random() < dt * 0.6) {
        this.bursts.spawn(new THREE.Vector3(e.def.pad.x + 0.75, 2.4, e.def.pad.z + 0.55), {
          count: 1, color: '#f0f7ff', size: 0.3, spread: 0.4, up: 1.2, life: 1.1,
        });
      }
    }
    if (furnaceEntry.built && Math.random() < dt * 6) {
      this.smoke.emit(new THREE.Vector3(fx + rnd(-0.2, 0.2), 2.5 + this.levels.furnace * 0.3, fz + rnd(-0.2, 0.2)));
    }
    this.scene.fog.color.set(this.storm.active ? '#c9dcee' : this.chapter.fog);
  }

  animateFire(mesh, dt) {
    const u = mesh.userData;
    if (!u || !u.fire) return;
    const f = 0.86 + Math.sin(this.time * 11) * 0.1 + Math.sin(this.time * 27) * 0.05;
    const tall = (u.level || 1) >= 3 ? 1.35 : 1;
    u.fire.scale.set(f * (tall > 1 ? 1.06 : 1), (0.9 + Math.sin(this.time * 9) * 0.12) * tall, f * (tall > 1 ? 1.06 : 1));
    u.fireCore.scale.set(0.9 + Math.sin(this.time * 15) * 0.08, f * tall, 0.9);
    if (u.light) u.light.intensity = 2.1 + Math.sin(this.time * 13) * 0.5 + (this.storm.active ? 1.2 : 0);
    if (u.flag) u.flag.rotation.y = Math.sin(this.time * 2.2) * 0.25;
  }

  /* ── 동료 AI ────────────────────────────────── */
  updateSurvivors(dt) {
    if (this.role === 'guest') return;
    const furnace = this.furnacePad().entry;
    for (const s of this.survivors) {
      if (s.wait > 0) { s.wait -= dt; animateRig(s.rig, dt, { moveAmt: 0, t: this.time }); continue; }
      if (s.state === 'seek') {
        let best = null, bd = 32;
        for (const tr of this.world.chopTrees) {
          if (!tr.alive) continue;
          const d = Math.hypot(s.x - tr.x, s.z - tr.z);
          if (d < bd) { bd = d; best = tr; }
        }
        if (best) { s.node = best; s.state = 'walk'; }
        else { s.wait = 2; }
      } else if (s.state === 'walk') {
        if (!s.node || !s.node.alive) { s.state = 'seek'; s.wait = 0.3; continue; }
        const dx = s.node.x - s.x, dz = s.node.z - s.z;
        const d = Math.hypot(dx, dz);
        if (d > 1.7) {
          const spd = 3.0;
          s.x += (dx / d) * spd * dt;
          s.z += (dz / d) * spd * dt;
          s.rig.group.rotation.y = Math.atan2(dx, dz);
          s.rig.group.position.set(s.x, 0, s.z);
          animateRig(s.rig, dt, { moveAmt: 1, t: this.time });
        } else {
          s.state = 'chop';
          s.chopT = 0;
        }
      } else if (s.state === 'chop') {
        s.chopT += dt;
        s.rig.group.rotation.y = Math.atan2(s.node.x - s.x, s.node.z - s.z);
        animateRig(s.rig, dt, { moveAmt: 0, t: this.time, chop: (s.chopT % 0.75) / 0.75 });
        if (s.chopT > 0.75) {
          s.chopT = 0;
          if (s.node.alive) {
            s.node.hp -= 1;
            this.world.hitTree(s.node);
            this.sfx.chop();
            if (s.node.hp <= 0) {
              s.node.alive = false;
              s.node.respawn = 24;
              s.node.group.visible = false;
            }
          }
          s.carry = true;
          s.state = 'carry';
          if (!s.logMesh) {
            s.logMesh = makeCarryLog();
            s.rig.group.add(s.logMesh);
          }
          s.logMesh.visible = true;
        }
      } else if (s.state === 'carry') {
        const tx = furnace.def.pad.x + (s.side || 1) * 1.7;
        const tz = furnace.def.pad.z + 1.4;
        const dx = tx - s.x, dz = tz - s.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.6) {
          s.x += (dx / d) * 3.1 * dt;
          s.z += (dz / d) * 3.1 * dt;
          s.rig.group.rotation.y = Math.atan2(dx, dz);
          s.rig.group.position.set(s.x, 0, s.z);
          animateRig(s.rig, dt, { moveAmt: 1, t: this.time, carrying: true });
        } else {
          if (this.res.wood < this.cap()) this.addRes('wood', 2, { text: false });
          this.texts.show('+2 통나무', new THREE.Vector3(tx, 2.2, tz), '#ffe0b0', 2.4);
          if (s.logMesh) s.logMesh.visible = false;
          s.carry = false;
          s.state = 'seek';
          s.wait = 0.8;
          this.sfx.pickup();
        }
      }
      s.rig.group.position.set(s.x, 0, s.z);
    }
  }

  /* ── 작업대 강화·판매 ───────────────────────── */
  applyUpgrade(id) {
    const U = UPGRADES[id];
    if (!U) return { ok: false, why: 'unknown' };
    if (this.role === 'guest') { this.room?.sendAct({ k: 'upgrade', id }); return { ok: true, pending: true }; }
    const lv = this.levels[id];
    if (lv >= U.max) return { ok: false, why: 'max' };
    const cost = U.costs[lv];
    for (const k of Object.keys(cost)) if ((this.res[k] || 0) < cost[k]) {
      this.sfx.deny();
      return { ok: false, why: 'cost' };
    }
    for (const k of Object.keys(cost)) this.res[k] -= cost[k];
    this.levels[id] += 1;

    if (id === 'furnace') {
      const e = this.furnacePad().entry;
      if (e.mesh) { this.scene.remove(e.mesh); }
      const mesh = makeBuildingMesh('furnace', this.levels.furnace);
      mesh.position.set(e.def.pad.x, 0, e.def.pad.z);
      this.scene.add(mesh);
      e.mesh = mesh;
      this.fuel = Math.min(100, this.fuel + 20);
      this.bursts.spawn(new THREE.Vector3(e.def.pad.x, 1.4, e.def.pad.z), {
        count: 18, color: '#ffd479', size: 0.4, spread: 2.4, up: 4, life: 0.7,
      });
    }
    this.sfx.upgrade();
    this.toast(`${U.label} 완료 · Lv.${this.levels[id]}`, 'good');
    this.texts.show(`${U.icon} Lv.${this.levels[id]}`, new THREE.Vector3(this.player.x, 2.7, this.player.z), '#b9f7ff', 3.6);
    this.save();
    this.ui.hud(this.snapshot());
    return { ok: true, level: this.levels[id] };
  }

  sell(res) {
    if (this.role === 'guest') { this.room?.sendAct({ k: 'sell', res }); return { ok: true, pending: true }; }
    const row = SELL.find((s) => s.res === res);
    if (!row) return { ok: false };
    if ((this.res[res] || 0) < row.give) { this.sfx.deny(); return { ok: false, why: 'cost' }; }
    if (this.res.cash >= this.cap()) { this.toast('현금이 가득 찼습니다', 'warn'); return { ok: false, why: 'cap' }; }
    this.res[res] -= row.give;
    this.res.cash = Math.min(this.cap(), this.res.cash + row.cash);
    this.sfx.coin();
    this.toast(`${RES[res].name} ${row.give} → 현금 ${row.cash}`, 'good');
    this.texts.show(`+${row.cash} 현금`, new THREE.Vector3(this.player.x, 2.4, this.player.z), '#9cf7b4', 3.0);
    this.save();
    this.ui.hud(this.snapshot());
    return { ok: true };
  }

  /* ── 챕터 목표 ───────────────────────────────── */
  goalState() {
    const state = {
      built: this.built,
      stormsSurvived: this.stormsSurvived,
      wavesCleared: this.events.wavesCleared,
    };
    return {
      chapterId: this.chapterId,
      def: { id: this.chapter.id, name: this.chapter.name, tag: this.chapter.tag, sub: this.chapter.sub },
      ...goalSummary(this.chapterId, state),
      next: nextChapterId(this.chapterId),
    };
  }

  /** 3장 마지막 목표(야수 3웨이브)를 위해 건물을 다 세우면 습격만 이어집니다 */
  forcedEventType() {
    if (this.chapterId !== 3) return null;
    if (this.events.wavesCleared >= 3) return null;
    const builds = goalList(this.chapterId, { built: this.built, stormsSurvived: this.stormsSurvived, wavesCleared: 0 })
      .filter((g) => g.id.startsWith('b:'));
    return builds.every((g) => g.done) ? 'wolves' : null;
  }

  checkGoals() {
    if (this.cleared || this.role === 'guest') return;
    const state = { built: this.built, stormsSurvived: this.stormsSurvived, wavesCleared: this.events.wavesCleared };
    const list = goalList(this.chapterId, state);
    const doneNow = list.filter((g) => g.done).length;
    if (doneNow !== this._goalDone) {
      this._goalDone = doneNow;
      this.ui.goals?.(this.goalState());
    }
    // 마지막 목표가 남았으면 이벤트를 조금 더 자주
    if (doneNow === list.length - 1) this.events.next = Math.min(this.events.next, 14);
    if (!isCleared(this.chapterId, state)) return;
    this.clearChapter();
  }

  clearChapter() {
    if (this.cleared) return;
    this.cleared = true;
    this.events.cancel();
    const def = this.chapter;
    this.sfx.upgrade();
    this.bursts.spawn(new THREE.Vector3(this.player.x, 2, this.player.z), { count: 40, color: '#ffe07a', size: 0.6, spread: 5, up: 7, life: 1.4 });
    this.toast(`${def.clear} 다음 챕터가 열렸습니다!`, 'good');
    this.progress.cleared = [...new Set([...(this.progress.cleared || []), this.chapterId])];
    const next = nextChapterId(this.chapterId);
    if (next) this.progress.unlocked = Math.max(this.progress.unlocked || 1, next);
    for (const [k, v] of Object.entries(def.reward || {})) this.addRes(k, v, { text: false });
    this.save();
    this.ui.chapterClear?.({
      chapter: this.chapterId, name: def.name, clear: def.clear, reward: def.reward || {},
      next, unlocked: this.progress.unlocked, role: this.role,
    });
  }

  /* ── 챕터 전환 ───────────────────────────────── */
  switchChapter(id, { fresh = false } = {}) {
    const target = chapterDef(id);
    if (id === this.chapterId && !fresh) return false;
    // 지금 챕터 상태를 저장해 두고
    this.stashChapterState();
    if (fresh) {
      this.progress.saved = this.progress.saved || {};
      delete this.progress.saved[id];
      // 새 챕터는 시작 자원으로
      this.progress.chapter = id;
      const st = { res: { ...target.start.res }, built: {}, pads: {}, levels: this.levels, fuel: 0, stormWave: 0, playTime: 0, pos: target.start.pos };
      this.progress.saved[id] = st;
    }
    this.progress.chapter = id;
    window.location.reload();
    return true;
  }

  stashChapterState() {
    this.progress.saved = this.progress.saved || {};
    this.progress.chapter = this.chapterId;
    const pads = {};
    for (const e of this.pads) if (!e.built && Object.keys(e.paid || {}).length) pads[e.def.id] = { ...e.paid };
    this.progress.res = { ...this.res };
    this.progress.built = { ...this.built };
    this.progress.pads = pads;
    this.progress.levels = { ...this.levels };
    this.progress.fuel = this.fuel;
    this.progress.stormWave = this.storm.wave;
    this.progress.playTime = this.playTime;
    this.progress.pos = { x: this.player.x, z: this.player.z };
    this.progress.saved[this.chapterId] = {
      res: { ...this.res }, built: { ...this.built }, pads,
      levels: { ...this.levels }, fuel: this.fuel, stormWave: this.storm.wave,
      playTime: this.playTime, pos: { x: +this.player.x.toFixed(2), z: +this.player.z.toFixed(2) },
    };
    this.progress.baseLevel = this.baseLevel();
    this.progress.bestLevel = Math.max(this.progress.bestLevel || 1, this.baseLevel());
  }

  resetAll() {
    const def = this.chapter;
    this.res = { ...def.start.res };
    this.built = {};
    this.levels = { furnace: 1, axe: 0, bag: 0, speed: 0 };
    this.progress.built = {};
    this.progress.pads = {};
    this.progress.furnace = 1;
    this.progress.axe = 0;
    this.progress.bag = 0;
    this.progress.speed = 0;
    this.progress.stormWave = 0;
    this.progress.saved = {};
    this.progress.chapter = this.chapterId;
    this.progress.cleared = [];
    this.progress.unlocked = 1;
    this.player.x = def.start.pos.x; this.player.z = def.start.pos.z;
    this.warmth = WARMTH.max;
    this.fuel = 0;
    this.storm = { active: false, wave: 0, next: def.storm.first, t: 0, warn: 0, dur: 0 };
    this.stormsSurvived = 0;
    this.cleared = false;
    this.events.reset();
    for (const e of this.pads) {
      e.built = false; e.pad.built = false; e.paid = {}; e.anim = 0; e.padTimer = 0;
      if (e.mesh) { this.scene.remove(e.mesh); e.mesh = null; }
    }
    for (const s of this.survivors) this.scene.remove(s.rig.group);
    this.survivors = [];
    this.harvest = null;
    this.world.resetTrees();
    this.save();
    this.ui.hud(this.snapshot());
    this.ui.goals?.(this.goalState());
    this.ui.refresh?.();
  }

  /* ── 저장 ───────────────────────────────────── */
  save() {
    if (this.role === 'guest') return;
    this.stashChapterState();
    saveProgress(this.progress);
    mirrorActiveSlot(this.progress);
    this.dirty = false;
  }

  /* ── 카메라 ─────────────────────────────────── */
  updateCamera(dt) {
    if (this.mode !== 'play') return;
    const P = this.player;
    const c = this.camConf;
    const tx = P.x;
    const tz = P.z;
    const desired = new THREE.Vector3(tx, c.height, tz + c.dist);
    this.camera.position.lerp(desired, Math.min(1, dt * 4.6));
    const look = new THREE.Vector3(tx, c.look, tz + c.lookZ);
    this._look = this._look || look.clone();
    this._look.lerp(look, Math.min(1, dt * 4.2));
    this.camera.lookAt(this._look);
    if (this.storm.active) {
      const s = 0.07;
      this.camera.position.x += Math.sin(this.time * 23) * s;
      this.camera.position.y += Math.sin(this.time * 31) * s * 0.6;
    }
  }

  /* ── 바깥에서 읽는 상태 ─────────────────────── */
  playerPoints() {
    const pts = [{ id: this.me.id, x: this.player.x, z: this.player.z }];
    for (const [id, r] of this.remotes) pts.push({ id, x: r.x, z: r.z });
    return pts;
  }

  snapshot() {
    const pad = this.padInside;
    return {
      ready: this.ready,
      mode: this.mode,
      role: this.role,
      chapterId: this.chapterId,
      chapter: { id: this.chapter.id, name: this.chapter.name, tag: this.chapter.tag },
      cleared: this.cleared,
      player: { x: +this.player.x.toFixed(2), z: +this.player.z.toFixed(2) },
      res: { ...this.res },
      built: { ...this.built },
      baseLevel: this.baseLevel(),
      levels: { ...this.levels },
      fuel: Math.round(this.fuel),
      furnaceBroken: this.events.furnaceBroken,
      warmth: Math.round(this.warmth),
      storm: this.stormState(),
      pad: pad ? { id: pad.def.id, paid: { ...pad.paid }, cost: pad.def.cost } : null,
      caps: this.cap(),
      survivors: this.survivors.length,
      goals: this.goalState(),
      event: this.events.hudState(),
      players: this.playerPoints(),
      fps: Math.round(this.fps),
      time: +this.time.toFixed(1),
      dbg: {
        bg: this.scene.background ? this.scene.background.getHexString() : null,
        groundVisible: this.world.ground.visible,
        calls: this.renderer.info.render.calls,
      },
    };
  }

  /** 친구 방에 붙거나(방장/참가자) 혼자로 돌아옵니다 */
  attachRoom(room, nextRole = 'solo') {
    this.room = room || null;
    this.role = room ? nextRole : 'solo';
    if (room) {
      this.me = { id: room.id, nick: room.nick || '나' };
      this.bindRoom(room);
    } else {
      this.me = { id: 'host', nick: this.me?.nick || '나' };
    }
    // 이름표 갱신
    if (this.myTag) { this.rig.group.remove(this.myTag); this.myTag = null; }
    const tag = makeTag(this.me.nick || '나');
    tag.position.y = 2.5;
    tag.visible = this.role !== 'solo';
    this.rig.group.add(tag);
    this.myTag = tag;
    if (this.role === 'solo') {
      for (const id of [...this.remotes.keys()]) this.removeRemote(id);
    }
    return this;
  }

  /* ── 네트워크: 방장 ─────────────────────────── */
  bindRoom(room) {
    if (this.role === 'host') {
      room.onInput((from, msg) => this.applyGuestInput(from, msg));
      room.onAct((from, act) => this.applyGuestAct(from, act));
    } else if (this.role === 'guest') {
      room.onState((msg) => this.applyHostState(msg));
    }
  }

  netState() {
    const S = this.storm;
    return {
      v: 1,
      ch: this.chapterId,
      t: +this.playTime.toFixed(1),
      clock: +this.time.toFixed(1),
      players: this.playerPoints().map((p) => {
        if (p.id === this.me.id) return [p.id, this.me.nick, +p.x.toFixed(2), +p.z.toFixed(2), +this.player.facing.toFixed(2), +this.player.moving.toFixed(2)];
        const r = this.remotes.get(p.id);
        return [p.id, r?.nick || '친구', +p.x.toFixed(2), +p.z.toFixed(2), +(r?.f || 0).toFixed(2), +(r?.mv || 0).toFixed(2)];
      }),
      res: this.res,
      built: this.built,
      pads: Object.fromEntries(this.pads.filter((e) => !e.built && Object.keys(e.paid).length).map((e) => [e.def.id, e.paid])),
      levels: this.levels,
      fuel: +this.fuel.toFixed(1),
      warmth: Math.round(this.warmth),
      storm: { a: S.active ? 1 : 0, w: S.wave, t: +(S.active ? S.t : S.next).toFixed(1), d: S.dur || 0, warn: S.next <= 14 && !S.active ? 1 : 0 },
      storms: this.stormsSurvived,
      cleared: this.cleared ? 1 : 0,
      goals: this.goalState().list.map((g) => [g.id, g.done ? 1 : 0, g.have, g.need]),
      event: this.events.snapshot(),
      trees: this.world.chopTrees.map((tr) => (tr.alive ? 1 : 0)),
      ores: this.ores.map((o) => (o.alive ? o.hp : 0)),
      coal: this.coals.map((o) => (o.alive ? o.hp : 0)),
      crates: this.crates.map((c) => (c.alive ? 1 : 0)),
      boars: this.boars.map((b) => [+b.x.toFixed(2), +b.z.toFixed(2), b.alive ? 1 : 0]),
    };
  }

  applyGuestInput(id, msg) {
    let r = this.remotes.get(id);
    if (!r) { this.addRemote(id, msg.nick || '친구', msg.x, msg.z); r = this.remotes.get(id); }
    if (!r || !msg) return;
    r.tx = msg.x; r.tz = msg.z; r.f = msg.f; r.mv = msg.mv;
  }

  applyGuestAct(id, act) {
    if (!act || !act.k) return;
    const r = this.remotes.get(id);
    const pos = r ? { x: r.x, z: r.z } : { x: this.player.x, z: this.player.z };
    if (act.k === 'hit') {
      const list = act.t === 'tree' ? this.world.chopTrees
        : act.t === 'ore' ? this.ores
          : act.t === 'coal' ? this.coals
            : act.t === 'crate' ? this.crates : this.boars;
      const node = list?.[act.i];
      if (!node || !node.alive) return;
      if (Math.hypot(pos.x - node.x, pos.z - node.z) > 3.6) return;
      this.hitNode({ node, kind: act.t, idx: act.i }, id);
    } else if (act.k === 'put') {
      const e = this.pads.find((p) => p.def.id === act.pad);
      if (!e || e.built) return;
      const p = e.def.pad;
      if (Math.abs(pos.x - p.x) > p.w / 2 + 1.2 || Math.abs(pos.z - p.z) > p.d / 2 + 1.2) return;
      this.contribute(e, 0.4, id);
    } else if (act.k === 'feed') {
      const f = this.furnacePad();
      if (!f.entry.built) return;
      if (Math.hypot(pos.x - f.x, pos.z - f.z) > 4.2) return;
      if (this.fuel >= 96) return;
      if (this.res.wood > 0) {
        this.res.wood -= 1;
        this.fuel = Math.min(100, this.fuel + 9);
        this.sfx.tick();
        this.texts.show('+연료', new THREE.Vector3(f.x, 3.2, f.z), '#ffd479', 2.6);
      }
    } else if (act.k === 'upgrade') {
      this.applyUpgrade(act.id);
    } else if (act.k === 'sell') {
      this.sell(act.res);
    }
  }

  addRemote(id, nick, x, z) {
    if (this.remotes.has(id)) return this.remotes.get(id);
    const idx = this.remotes.size;
    const rig = makeCharacter({ kind: 'friend' });
    rig.group.scale.setScalar(1.2);
    rig.group.position.set(x || 0, 0, z || 0);
    const tag = makeTag(nick || '친구');
    rig.group.add(tag);
    const ringColor = PEER_COLORS[(idx + 1) % PEER_COLORS.length];
    if (rig.ring) { rig.ring.material.color.set(ringColor); rig.ring.visible = true; rig.ringInner.visible = true; }
    this.scene.add(rig.group);
    const r = { rig, x: x || 0, z: z || 0, tx: x || 0, tz: z || 0, f: 0, mv: 0, nick: nick || '친구' };
    this.remotes.set(id, r);
    this.remoteOrder.push(id);
    return r;
  }

  removeRemote(id) {
    const r = this.remotes.get(id);
    if (!r) return;
    this.scene.remove(r.rig.group);
    this.remotes.delete(id);
    this.remoteOrder = this.remoteOrder.filter((v) => v !== id);
  }

  updateRemotes(dt) {
    for (const r of this.remotes.values()) {
      r.x = damp(r.x, r.tx, 12, dt);
      r.z = damp(r.z, r.tz, 12, dt);
      r.rig.group.position.set(r.x, 0, r.z);
      const want = Math.atan2(r.tx - r.x, r.tz - r.z);
      if (Math.hypot(r.tx - r.x, r.tz - r.z) > 0.05) r.f = r.f + shortAngle(want - r.f) * Math.min(1, dt * 10);
      r.rig.group.rotation.y = r.f;
      animateRig(r.rig, dt, { moveAmt: Math.min(1, r.mv || 0), t: this.time + r.x });
    }
  }

  /* ── 네트워크: 참가자 ───────────────────────── */
  applyHostState(s) {
    if (!s || s.ch !== this.chapterId) return;
    this.playTime = s.t;
    this.res = { ...s.res };
    this.built = { ...s.built };
    this.levels = { ...s.levels };
    this.fuel = s.fuel;
    this.stormsSurvived = s.storms || 0;
    if (s.storm) {
      this.storm = {
        active: !!s.storm.a, wave: s.storm.w, next: s.storm.a ? 0 : s.storm.t,
        t: s.storm.a ? s.storm.t : 0, dur: s.storm.d, warn: !!s.storm.warn,
        drainScale: this.chapter.storm.drain,
      };
    }
    // 건설 존 자원
    for (const e of this.pads) {
      if (e.built) { e.pad.update(0.016, this.time, e.paid, false); continue; }
      const paid = s.pads?.[e.def.id] || {};
      e.paid = { ...paid };
      const wasBuilt = !!s.built[e.def.id];
      if (wasBuilt && !e.built) {
        // 방장이 지은 건물을 지금 세웁니다
        e.built = true; e.pad.built = true;
        const mesh = makeBuildingMesh(e.def.id, this.levels.furnace);
        mesh.position.set(e.def.pad.x, 0, e.def.pad.z);
        this.scene.add(mesh);
        e.mesh = mesh;
        this.bursts.spawn(new THREE.Vector3(e.def.pad.x, 0.6, e.def.pad.z), { count: 16, color: '#ffffff', size: 0.45, spread: 2.6, up: 4, life: 0.8 });
      }
    }
    if (s.built.tent && !this.survivors.length) this.spawnSurvivors(true);
    // 노드 상태
    s.trees?.forEach((alive, i) => {
      const tr = this.world.chopTrees[i];
      if (!tr) return;
      if (!alive && tr.alive) { tr.alive = false; tr.group.visible = false; }
      else if (alive && !tr.alive) { tr.alive = true; tr.hp = tr.maxHp; tr.group.visible = true; }
    });
    s.ores?.forEach((hp, i) => {
      const o = this.ores[i];
      if (!o) return;
      o.hp = hp;
      const alive = hp > 0;
      if (o.alive !== alive) { o.alive = alive; o.group.visible = alive; }
      if (alive) o.hp = hp;
    });
    s.coal?.forEach((hp, i) => {
      const o = this.coals[i];
      if (!o) return;
      o.hp = hp;
      const alive = hp > 0;
      if (o.alive !== alive) { o.alive = alive; o.group.visible = alive; }
    });
    s.crates?.forEach((alive, i) => {
      const c = this.crates[i];
      if (!c) return;
      const on = !!alive;
      if (c.alive !== on) { c.alive = on; c.group.visible = on; }
    });
    s.boars?.forEach(([x, z, alive], i) => {
      const b = this.boars[i];
      if (!b) return;
      b.x = x; b.z = z;
      b.alive = !!alive;
      b.group.visible = b.alive;
      b.group.position.set(x, 0, z);
    });
    // 다른 플레이어
    const seen = new Set();
    for (const [id, nick, x, z, f, mv] of s.players || []) {
      if (id === this.me.id) continue;
      seen.add(id);
      const r = this.remotes.get(id) || this.addRemote(id, nick, x, z);
      r.nick = nick;
      r.tx = x; r.tz = z; r.f = f; r.mv = mv;
    }
    for (const id of [...this.remotes.keys()]) if (!seen.has(id)) this.removeRemote(id);
    // 이벤트
    this.events.apply(s.event);
    // 목표·클리어
    this._netGoals = s.goals;
    this.ui.goals?.({
      chapterId: this.chapterId,
      def: { id: this.chapter.id, name: this.chapter.name, tag: this.chapter.tag, sub: this.chapter.sub },
      list: (s.goals || []).map(([id, done, have, need]) => ({ id, done: !!done, have, need, label: labelOf(this.chapterId, id) })),
      done: (s.goals || []).filter(([, d]) => d).length,
      total: (s.goals || []).length,
      next: nextChapterId(this.chapterId),
      role: 'guest',
    });
    if (s.cleared && !this.cleared) {
      this.cleared = true;
      this.ui.chapterClear?.({
        chapter: this.chapterId, name: this.chapter.name, clear: this.chapter.clear,
        reward: this.chapter.reward || {}, next: nextChapterId(this.chapterId),
        unlocked: this.progress.unlocked, role: 'guest',
      });
    }
    this.ui.players?.(s.players || []);
  }

}

const easeBack = (t) => {
  const c1 = 1.70158, c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
};

const shortAngle = (a) => {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
};

const labelOf = (chapterId, id) => {
  const def = chapterDef(chapterId);
  const g = def.goals.find((x) => x.id === id);
  return g ? g.label : id;
};

/* ── 자원이 날아가는 연출 ───────────────────────── */
class Flyers {
  constructor(scene, cap = 24) {
    this.pool = [];
    this.items = [];
    const geo = new THREE.IcosahedronGeometry(0.16, 0);
    for (let i = 0; i < cap; i++) {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: '#ffffff' }));
      m.visible = false;
      m.renderOrder = 15;
      scene.add(m);
      this.pool.push(m);
    }
  }

  spawn(from, to, color) {
    const m = this.pool.pop();
    if (!m) return;
    m.visible = true;
    m.material.color.set(color);
    m.position.copy(from);
    m.scale.setScalar(1);
    this.items.push({ m, from: from.clone(), to: to.clone(), t: 0, dur: 0.5 });
  }

  update(dt) {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.t += dt / it.dur;
      const k = Math.min(1, it.t);
      it.m.position.lerpVectors(it.from, it.to, k);
      it.m.position.y += Math.sin(Math.PI * k) * 1.5;
      it.m.rotation.x += dt * 8;
      it.m.rotation.y += dt * 6;
      it.m.scale.setScalar(1 - k * 0.5);
      if (it.t >= 1) {
        it.m.visible = false;
        this.items.splice(i, 1);
        this.pool.push(it.m);
      }
    }
  }
}
