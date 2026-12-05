import * as THREE from 'three';
import { World } from './world.js';
import { Pad, makeBuildingMesh, makeOre, makeCrate, makeBoar, Smoke } from './props.js';
import { makeCharacter, animateRig, makeCarryLog, makeTag } from './character.js';
import {
  BUILDINGS, UPGRADES, SELL, RES, STORM, WARMTH, START,
} from './defs.js';
import { saveProgress, capFor } from './progress.js';
import { Sfx } from './audio.js';
import { FloatTexts, Bursts, clamp, damp, rnd } from './util.js';

const BOUNDS = { x1: -22.5, x2: 22.5, z1: -16.5, z2: 19.8 };
const BASE_SPEED = 6.6;
const CAM_MENU = { pos: new THREE.Vector3(9, 25, 29), look: new THREE.Vector3(0, 1.2, 5) };

export class Game {
  constructor({ canvas, ui, progress }) {
    this.canvas = canvas;
    this.ui = ui;
    this.progress = progress;
    this.sfx = new Sfx();
    this.sfx.setMuted(!!progress.muted);

    /* ── 렌더러 ─────────────────────────────────── */
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#d9ecfb');
    this.scene.fog = new THREE.Fog('#deedfa', 52, 118);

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
    this.res = { ...START.res, ...progress.res };
    this.built = { ...progress.built };
    this.levels = { furnace: progress.furnace, axe: progress.axe, bag: progress.bag, speed: progress.speed };
    this.muted = !!progress.muted;
    this.playTime = progress.playTime || 0;

    this.player = { x: START.pos.x, z: START.pos.z, facing: 0, moving: 0 };
    this.survivors = [];
    this.fuel = this.built.furnace ? 55 : 0;
    this.warmth = WARMTH.max;
    this.storm = { active: false, wave: progress.stormWave || 0, next: STORM.first, t: 0, warn: 0 };
    this.mode = 'menu';
    this.paused = false;
    this.time = 0;
    this.fps = 60;
    this._saveAt = 0;
    this._hudAt = 0;
    this._toastAt = {};
    this.ready = false;

    /* ── 월드 ───────────────────────────────────── */
    this.world = new World(this.scene, this.camera);
    this.texts = new FloatTexts(this.scene, 18);
    this.bursts = new Bursts(this.scene, 70);
    this.smoke = new Smoke(this.scene, 12);
    this.flyers = new Flyers(this.scene, 30);

    this.rig = makeCharacter({ kind: 'hero' });
    this.rig.group.scale.setScalar(1.25);
    this.rig.group.position.set(this.player.x, 0, this.player.z);
    this.scene.add(this.rig.group);

    /* ── 건설 존 ────────────────────────────────── */
    this.pads = BUILDINGS.map((def) => {
      const pad = new Pad(def);
      pad.group.position.set(def.pad.x, 0, def.pad.z);
      this.scene.add(pad.group);
      const entry = {
        def, pad, built: !!this.built[def.id], mesh: null, anim: 0,
        paid: { ...(progress.pads?.[def.id] || {}) },
      };
      pad.built = entry.built;
      return entry;
    });
    // 이미 지어진 건물 복원
    for (const e of this.pads) {
      if (e.built) this.restoreBuilding(e);
    }
    // 지어진 텐트 → 동료 소환
    if (this.built.tent) this.spawnSurvivors();


    /* ── 채집 대상 ──────────────────────────────── */
    this.ores = [];
    this.crates = [];
    this.boars = [];
    this.addOre(15.4, 0.6);
    this.addOre(-15.9, 12.2);
    this.addOre(17.6, 7.9);
    this.addOre(-19.2, -6.2);
    if (this.built.mine) this.revealMineOre();
    this.addCrate(2.9, -2.2);
    this.addCrate(-6.9, -3.1);
    this.addCrate(17.9, 3.4);
    this.addCrate(-16.6, 7.4);
    this.addBoar(-4.5, -10.5);
    this.addBoar(9, -11.5);
    this.addBoar(15, -8);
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
    } else if (!opts.quiet) {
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

  toast(text, tone = '') {
    this.ui.toast(text, tone);
  }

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

  /* ── 동료 ───────────────────────────────────── */
  spawnSurvivors() {
    if (this.survivors.length) return;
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
        state: 'seek', node: null, chop: -1, t: rnd(0, 2), carry: false, wait: 0.5 + i * 0.6,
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
      this.texts.update(dt);
      this.bursts.update(dt, this.camera);
      this.smoke.update(dt);
      this.flyers.update(dt);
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
    // 화로 불꽃
    const furnace = this.pads[0];
    if (furnace.mesh) this.animateFire(furnace.mesh, dt);
    for (const b of this.boars) this.moveBoar(b, dt, false);
    animateRig(this.rig, dt, { moveAmt: 0, t, chop: -1 });
  }

  updatePlay(dt) {
    const t = this.time;
    const P = this.player;

    /* 이동 */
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

    /* 체온 */
    const furnaceEntry = this.pads[0];
    const fx = furnaceEntry.def.pad.x, fz = furnaceEntry.def.pad.z;
    const distF = Math.hypot(P.x - fx, P.z - fz);
    const heatR = 4.4 + this.levels.furnace * 1.15 + Math.min(1.2, this.fuel / 90);
    const nearFire = furnaceEntry.built && distF < heatR;
    const drain = this.storm.active ? WARMTH.stormDrain : WARMTH.drain;
    if (nearFire) {
      this.warmth = Math.min(WARMTH.max, this.warmth + WARMTH.regen * dt * (1 + this.fuel / 160));
    } else {
      const shield = this.built.gate ? 0.68 : 1;
      this.warmth = Math.max(0, this.warmth - drain * dt * shield * (1 - this.levels.furnace * 0.04));
    }

    /* 눈보라 */
    this.updateStorm(dt);

    /* 화로 연료 */
    const padHere = this.openPadAt(P.x, P.z);
    if (furnaceEntry.built) {
      this.fuel = Math.max(0, this.fuel - (0.45 + (this.storm.active ? 1.15 : 0)) * dt);
      if (padHere === furnaceEntry && this.fuel < 92) {
        this.feedTimer = (this.feedTimer || 0) + dt;
        if (this.feedTimer > 1.1 && this.res.wood > 0) {
          this.feedTimer = 0;
          if (this.pay('wood', 1)) {
            this.fuel = Math.min(100, this.fuel + 9);
            this.texts.show('+연료', new THREE.Vector3(fx, 3.2, fz), '#ffd479', 2.6);
            this.sfx.tick();
          }
        }
      }
    }

    /* 기지 건설 존 */
    this.updatePads(dt, padHere);

    /* 채집 */
    this.updateHarvest(dt, padHere);

    /* 동료 */
    this.updateSurvivors(dt);

    /* 사냥감 */
    for (const b of this.boars) this.moveBoar(b, dt, true);
    for (const o of this.ores) {
      if (!o.alive) {
        o.respawn -= dt;
        if (o.respawn <= 0) { o.alive = true; o.hp = o.maxHp; o.group.visible = true; }
      }
    }
    for (const c of this.crates) {
      if (!c.alive) {
        c.respawn -= dt;
        if (c.respawn <= 0) { c.alive = true; c.group.visible = true; }
      }
    }

    /* 건물 애니메이션 */
    for (const e of this.pads) {
      if (e.anim > 0) {
        e.anim = Math.max(0, e.anim - dt);
        const k = 1 - e.anim / 0.7;
        const s = k < 1 ? 0.2 + 0.8 * easeBack(k) : 1;
        e.mesh.scale.set(1, Math.max(0.02, s), 1);
        e.mesh.position.y = (1 - s) * -0.4;
        if (e.anim === 0) { e.mesh.scale.set(1, 1, 1); e.mesh.position.y = 0; }
      }
      if (e.def.id === 'furnace' && e.mesh) this.animateFire(e.mesh, dt);
      if (e.def.id === 'tent' && e.mesh && Math.random() < dt * 0.6) {
        this.bursts.spawn(new THREE.Vector3(e.def.pad.x + 0.75, 2.4, e.def.pad.z + 0.55), {
          count: 1, color: '#f0f7ff', size: 0.3, spread: 0.4, up: 1.2, life: 1.1,
        });
      }
    }

    /* 화로 연기 */
    if (furnaceEntry.built && Math.random() < dt * 6) {
      this.smoke.emit(new THREE.Vector3(fx + rnd(-0.2, 0.2), 2.5 + this.levels.furnace * 0.3, fz + rnd(-0.2, 0.2)));
    }

    /* 난로 빛 흔들림 */
    this.scene.fog.color.set(this.storm.active ? '#c9dcee' : '#deedfa');

    animateRig(this.rig, dt, {
      moveAmt: P.moving, t,
      chop: this.harvest ? this.harvest.swing : -1,
    });

    /* 저장 */
    this._saveAt += dt;
    if (this._saveAt > 2.4) { this._saveAt = 0; this.save(); }

    /* HUD */
    this._hudAt += dt;
    if (this._hudAt > 0.12) {
      this._hudAt = 0;
      this.ui.hud(this.snapshot());
    }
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

  /* ── 건설 존 처리 ───────────────────────────── */
  updatePads(dt, padHere) {
    let shown = null;
    for (const e of this.pads) {
      const inside = padHere === e && !e.built;
      if (inside) shown = e;
      e.pad.update(dt, this.time, e.paid, inside);
      if (inside && e.anim === 0) this.contribute(e, dt);
    }
    this.padInside = shown;
    this.ui.pad(shown ? {
      id: shown.def.id, name: shown.def.name, cost: shown.def.cost, paid: shown.paid,
    } : null);
  }

  contribute(e, dt) {
    const cost = e.def.cost;
    e.padTimer = (e.padTimer || 0) + dt;
    if (e.padTimer < 0.16) return;
    e.padTimer = 0;

    const keys = Object.keys(cost);
    const done = keys.every((k) => (e.paid[k] || 0) >= cost[k]);
    if (done) { this.finishPad(e); return; }

    // 넣을 수 있는 자원 하나 (부족한 것 우선)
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
    this.flyers.spawn(
      new THREE.Vector3(this.player.x, 1.1, this.player.z),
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

    // 건물이 선 자리에서 살짝 물러나기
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

    this.save();
    this.ui.hud(this.snapshot());
  }

  /* ── 채집 ───────────────────────────────────── */
  findTarget() {
    const P = this.player;
    let best = null, bestD = 99;
    const consider = (node, range, kind) => {
      if (!node.alive) return;
      const d = Math.hypot(P.x - node.x, P.z - node.z);
      if (d < range && d < bestD) { bestD = d; best = { node, kind, dist: d }; }
    };
    for (const b of this.boars) consider(b, 2.15, 'boar');
    for (const c of this.crates) consider(c, 2.2, 'crate');
    for (const o of this.ores) consider(o, 2.45, 'ore');
    if (this.world.chopTrees) {
      for (const tr of this.world.chopTrees) {
        const d = Math.hypot(P.x - tr.x, P.z - tr.z);
        if (tr.alive && d < 2.75 + tr.size * 0.2 && d < bestD) { bestD = d; best = { node: tr, kind: 'tree', dist: d }; }
      }
    }
    return best;
  }

  updateHarvest(dt, padHere) {
    // 건설 존 위에 서 있으면 건설이 우선
    if (padHere && !padHere.built) {
      this.harvest = null;
      return;
    }
    const target = this.findTarget();
    if (!target) { this.harvest = null; return; }

    if (!this.harvest || this.harvest.node !== target.node) {
      const interval = target.kind === 'tree'
        ? 0.85 / (1 + 0.35 * this.levels.axe)
        : target.kind === 'ore' ? 1.25 : target.kind === 'boar' ? 1.15 : 0.9;
      this.harvest = { node: target.node, kind: target.kind, t: 0, swing: 0, interval };
    }
    const h = this.harvest;
    h.t += dt;
    h.swing = clamp(h.t / h.interval, 0, 1);

    if (h.t >= h.interval) {
      h.t = 0;
      h.swing = 0;
      this.hitNode(h);
    }
  }

  hitNode(h) {
    const n = h.node;
    const pos = new THREE.Vector3(n.x, n.kind === 'boar' ? 1.1 : 1.4, n.z);
    if (h.kind === 'tree') {
      this.sfx.chop();
      this.world.hitTree(n);
      n.hp -= 1;
      this.addRes('wood', 1, { color: '#ffe0b0' });
      this.bursts.spawn(pos, { count: 6, color: '#e6d3b8', size: 0.26, spread: 1.4, up: 2.4, life: 0.5 });
      if (n.hp <= 0) {
        n.alive = false;
        n.respawn = 24;
        n.group.visible = false;
        this.bursts.spawn(new THREE.Vector3(n.x, 1.0, n.z), { count: 16, color: '#ffffff', size: 0.45, spread: 2.6, up: 4, life: 0.8 });
        this.toast('나무를 베었습니다 · 24초 뒤 다시 자랍니다');
      }
    } else if (h.kind === 'ore') {
      this.sfx.mine();
      n.hp -= 1;
      this.addRes('gold', 1, { color: '#ffe680' });
      this.bursts.spawn(pos, { count: 6, color: '#f7d24a', size: 0.22, spread: 1.6, up: 2.6, life: 0.5 });
      if (n.hp <= 0) {
        n.alive = false; n.respawn = 30; n.group.visible = false;
      }
    } else if (h.kind === 'crate') {
      this.sfx.coin();
      n.alive = false; n.respawn = 40; n.group.visible = false;
      this.addRes('meat', 2, { text: false });
      this.addRes('cash', 8);
      this.bursts.spawn(pos, { count: 12, color: '#ffe08a', size: 0.3, spread: 2, up: 3.4, life: 0.7 });
      this.toast('보급 상자를 열었습니다 · 고기 2, 현금 8');
    } else if (h.kind === 'boar') {
      this.sfx.hunt();
      n.hp -= 1;
      n.group.position.x += rnd(-0.3, 0.3);
      if (n.hp <= 0) {
        n.alive = false; n.respawn = 26; n.group.visible = false;
        this.addRes('meat', 2, { color: '#ffc2c8' });
        this.bursts.spawn(pos, { count: 14, color: '#ffffff', size: 0.4, spread: 2.2, up: 3.6, life: 0.7 });
        this.toast('멧돼지를 사냥했습니다 · 고기 2');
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
      // 도망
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

  /* ── 동료 AI ────────────────────────────────── */
  updateSurvivors(dt) {
    const furnace = this.pads[0];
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

  /* ── 눈보라 ─────────────────────────────────── */
  updateStorm(dt) {
    const S = this.storm;
    if (!S.active) {
      S.next -= dt;
      if (S.next <= 14 && S.warn <= 0) { S.warn = 1; this.toast('눈보라가 다가오고 있습니다', 'warn'); }
      if (S.next <= 0) {
        S.active = true;
        S.wave += 1;
        S.t = Math.min(40, STORM.base + STORM.perWave * (S.wave - 1));
        S.dur = S.t;
        this.sfx.storm(true);
        this.ui.storm(this.stormState());
        this.toast(`눈보라 ${S.wave}차 · 화로 곁을 지키세요!`, 'warn');
        this.bursts.spawn(new THREE.Vector3(this.player.x, 1.6, this.player.z), {
          count: 18, color: '#ffffff', size: 0.5, spread: 4, up: 4, life: 0.9,
        });
      }
    } else {
      S.t -= dt;
      if (S.t <= 0) {
        S.active = false;
        S.warn = 0;
        S.next = STORM.gap;
        this.sfx.storm(false);
        this.ui.storm(this.stormState());
        this.toast('눈보라가 지나갔습니다', 'good');
        this.progress.stormWave = S.wave;
      }
    }
  }

  stormState() {
    return {
      active: this.storm.active,
      wave: this.storm.wave,
      sec: this.storm.active ? Math.ceil(this.storm.t) : Math.ceil(this.storm.next),
      dur: this.storm.dur || STORM.base,
      warn: this.storm.next <= 14 && !this.storm.active,
    };
  }

  /* ── 작업대 강화·판매 ───────────────────────── */
  applyUpgrade(id) {
    const U = UPGRADES[id];
    if (!U) return { ok: false, why: 'unknown' };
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
      // 화로 모양을 새로
      const e = this.pads[0];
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

  resetAll() {
    this.res = { ...START.res };
    this.built = {};
    this.levels = { furnace: 1, axe: 0, bag: 0, speed: 0 };
    this.progress.built = {};
    this.progress.pads = {};
    this.progress.furnace = 1;
    this.progress.axe = 0;
    this.progress.bag = 0;
    this.progress.speed = 0;
    this.progress.stormWave = 0;
    this.player.x = START.pos.x; this.player.z = START.pos.z;
    this.warmth = WARMTH.max;
    this.fuel = 0;
    this.storm = { active: false, wave: 0, next: STORM.first, t: 0, warn: 0 };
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
    this.ui.refresh();
  }

  /* ── 저장 ───────────────────────────────────── */
  save() {
    this.progress.res = { ...this.res };
    this.progress.built = this.built;
    this.progress.furnace = this.levels.furnace;
    this.progress.axe = this.levels.axe;
    this.progress.bag = this.levels.bag;
    this.progress.speed = this.levels.speed;
    this.progress.muted = this.muted;
    this.progress.baseLevel = this.baseLevel();
    this.progress.playTime = this.playTime;
    this.progress.stormWave = this.storm.wave;
    saveProgress(this.progress);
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
    // 눈보라 때 살짝 흔들림
    if (this.storm.active) {
      const s = 0.07;
      this.camera.position.x += Math.sin(this.time * 23) * s;
      this.camera.position.y += Math.sin(this.time * 31) * s * 0.6;
    }
  }

  /* ── 바깥에서 읽는 상태 ─────────────────────── */
  snapshot() {
    const pad = this.padInside;
    return {
      ready: this.ready,
      mode: this.mode,
      player: { x: +this.player.x.toFixed(2), z: +this.player.z.toFixed(2) },
      res: { ...this.res },
      built: { ...this.built },
      baseLevel: this.baseLevel(),
      levels: { ...this.levels },
      fuel: Math.round(this.fuel),
      warmth: Math.round(this.warmth),
      storm: this.stormState(),
      pad: pad ? { id: pad.def.id, paid: { ...pad.paid }, cost: pad.def.cost } : null,
      caps: this.cap(),
      survivors: this.survivors.length,
      fps: Math.round(this.fps),
      time: +this.time.toFixed(1),
      dbg: {
        bg: this.scene.background ? this.scene.background.getHexString() : null,
        groundVisible: this.world.ground.visible,
        groundParent: !!this.world.ground.parent,
        textures: this.renderer.info.memory.textures,
        geometries: this.renderer.info.memory.geometries,
        calls: this.renderer.info.render.calls,
      },
    };
  }
}

const easeBack = (t) => {
  const c1 = 1.70158, c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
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
