// 돌발 이벤트(실시간 퀘스트) — 조난자 구조 · 야수 습격 · 화로 과부하 · 보급품 투하
import * as THREE from 'three';
import { EVENTS } from './defs.js';
import { makeRescue, makeSupplyDrop, makeWolf } from './props.js';
import { canvasTexture, rnd, clamp } from './util.js';

const SPAWNS = [
  { x: 0, z: -15.6 }, { x: -20.4, z: 0.5 }, { x: 20.4, z: -1.5 }, { x: 15.5, z: 18.6 },
  { x: -16.5, z: 17.4 }, { x: 0, z: -8.4 }, { x: 12.5, z: -12.5 }, { x: -12.5, z: -12.5 },
];

const beaconTex = canvasTexture(64, 128, (g, w, h) => {
  const grd = g.createLinearGradient(0, 0, 0, h);
  grd.addColorStop(0, 'rgba(255,255,255,0)');
  grd.addColorStop(0.5, 'rgba(255,255,255,0.55)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, w, h);
});

export class Events {
  constructor(game) {
    this.game = game;
    this.group = new THREE.Group();
    game.scene.add(this.group);
    this.active = null;
    this.next = 34;
    this.history = [];
    this.furnaceOff = 0; // 화로가 꺼져 있는 시간 (과부하)
    this.wolves = [];
    this.survivor = null;
    this.drop = null;
    this.marker = null;
    this.stormsSurvived = 0;
    this.wavesCleared = 0;
    this.lastType = '';
  }

  reset() {
    this.clearMeshes();
    this.active = null;
    this.next = 34;
    this.history = [];
    this.furnaceOff = 0;
    this.stormsSurvived = 0;
    this.wavesCleared = 0;
    this.lastType = '';
  }

  clearMeshes() {
    for (const child of [...this.group.children]) {
      this.group.remove(child);
      child.traverse?.((o) => {
        if (o.isMesh) { o.geometry?.dispose?.(); if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose()); else o.material?.dispose?.(); }
      });
    }
    this.wolves = [];
    this.survivor = null;
    this.drop = null;
    this.marker = null;
  }

  get furnaceBroken() { return this.furnaceOff > 0; }

  /* ── 이벤트 시작 (방장/솔로) ─────────────────────── */
  start(type) {
    const def = EVENTS[type];
    const g = this.game;
    const spot = SPAWNS[Math.floor(Math.random() * SPAWNS.length)];
    this.clearMeshes();
    this.active = { type, t: def.dur, dur: def.dur, status: 'active', prog: 0, x: 0, z: 0 };
    this.lastType = type;
    g.sfx.event?.();

    if (type === 'rescue') {
      const mesh = makeRescue();
      mesh.position.set(spot.x, 0, spot.z);
      this.group.add(mesh);
      this.survivor = { mesh, x: spot.x, z: spot.z, follow: false };
      this.active.x = spot.x; this.active.z = spot.z;
    } else if (type === 'supply') {
      const mesh = makeSupplyDrop();
      mesh.position.set(spot.x, 24, spot.z);
      this.group.add(mesh);
      this.drop = { mesh, x: spot.x, z: spot.z, y: 24, landed: false, spin: 0 };
      this.active.x = spot.x; this.active.z = spot.z;
    } else if (type === 'wolves') {
      const count = 2 + Math.min(3, g.chapterId);
      const origin = SPAWNS[Math.floor(Math.random() * SPAWNS.length)];
      for (let i = 0; i < count; i++) {
        const mesh = makeWolf();
        const x = clamp(origin.x + rnd(-3, 3), -22, 22);
        const z = clamp(origin.z + rnd(-3, 3), -16, 19);
        mesh.position.set(x, 0, z);
        mesh.rotation.y = Math.atan2(-x, 4.1 - z);
        this.group.add(mesh);
        this.wolves.push({ mesh, x, z, hp: 3, maxHp: 3, hit: 0, t: rnd(0, 3), dead: false });
      }
      this.active.x = origin.x; this.active.z = origin.z;
      // 늑대 머리 위 표시
      this.active.wolves = this.wolves.map((w) => [+w.x.toFixed(1), +w.z.toFixed(1), w.hp]);
    } else if (type === 'breakdown') {
      this.furnaceOff = def.dur;
      const pad = g.furnacePad();
      this.active.x = pad.x; this.active.z = pad.z;
      g.bursts.spawn(new THREE.Vector3(pad.x, 1.2, pad.z), { count: 20, color: '#a9b7c4', size: 0.5, spread: 2.4, up: 3.2, life: 0.9 });
    }

    this.addMarker(this.active.x, this.active.z, def.icon === '🐺' ? '#ff9e6b' : '#9fe4ff');
    g.toast(`${def.icon} ${def.title} — ${def.desc}`, 'warn');
    g.ui.event?.(this.hudState());
  }

  addMarker(x, z, color = '#9fe4ff') {
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.5, 0.9, 7, 10, 1, true),
      new THREE.MeshBasicMaterial({ map: beaconTex, color, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false }),
    );
    beam.position.set(x, 3.5, z);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.15, 28), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.7, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(x, 0.06, z);
    this.group.add(beam, ring);
    this.marker = { beam, ring };
  }

  /* ── 진행 (방장/솔로만) ─────────────────────────── */
  update(dt) {
    const g = this.game;
    if (!this.active) {
      if (this.furnaceOff > 0) this.furnaceOff = Math.max(0, this.furnaceOff - dt);
      this.next -= dt;
      if (this.next <= 0 && g.mode === 'play' && g.playTime > 20) {
        this.start(g.forcedEventType?.() || this.pickType());
        this.next = 1e9; // 이벤트가 끝나면 다시 예약
      }
      return;
    }
    const a = this.active;
    a.t -= dt;
    const def = EVENTS[a.type];
    const players = g.playerPoints();

    if (a.type === 'rescue') {
      const s = this.survivor;
      if (!s) return;
      if (!s.follow) {
        const near = players.some((p) => Math.hypot(p.x - s.x, p.z - s.z) < 2.3);
        if (near) {
          s.follow = true;
          g.toast('조난자를 찾았습니다 · 화로로 데려가세요', 'good');
          g.texts.show('따라옵니다', new THREE.Vector3(s.x, 2.4, s.z), '#8ef7c0', 3);
        }
      } else {
        const target = players[0];
        const dx = target.x - s.x, dz = target.z - s.z;
        const d = Math.hypot(dx, dz);
        if (d > 1.0) {
          const spd = Math.min(6.4, 2.2 + Math.max(0, d - 1.4) * 2.6);
          s.x += (dx / d) * spd * dt;
          s.z += (dz / d) * spd * dt;
          s.mesh.rotation.y = Math.atan2(dx, dz);
        }
        s.mesh.position.set(s.x, 0, s.z);
        s.mesh.rotation.z = Math.sin(this.game.time * 9) * 0.08;
        const f = g.furnacePad();
        if (Math.hypot(s.x - f.x, s.z - f.z) < 5.2) this.finish(true);
      }
      a.x = s.x; a.z = s.z;
    } else if (a.type === 'supply') {
      const dr = this.drop;
      if (!dr) return;
      if (!dr.landed) {
        dr.y = Math.max(0, dr.y - 9 * dt);
        dr.mesh.position.y = dr.y;
        dr.mesh.userData.chute.visible = dr.y > 2.6;
        dr.spin += dt;
        dr.mesh.rotation.y = dr.spin * 0.4;
        if (dr.y <= 0) {
          dr.landed = true;
          dr.mesh.position.y = 0;
          g.bursts.spawn(new THREE.Vector3(dr.x, 0.6, dr.z), { count: 14, color: '#ffffff', size: 0.45, spread: 2, up: 2.6, life: 0.7 });
        }
      } else if (players.some((p) => Math.hypot(p.x - dr.x, p.z - dr.z) < 2.2)) {
        this.finish(true);
      }
    } else if (a.type === 'wolves') {
      const f = g.furnacePad();
      for (const w of this.wolves) {
        if (w.dead) continue;
        w.t += dt;
        // 가장 가까운 플레이어에게 달려듭니다 (없으면 화로로)
        let tx = f.x, tz = f.z, bestD = 1e9;
        for (const p of players) {
          const d = Math.hypot(p.x - w.x, p.z - w.z);
          if (d < 7.5 && d < bestD) { bestD = d; tx = p.x; tz = p.z; }
        }
        const dx = tx - w.x, dz = tz - w.z;
        const d = Math.hypot(dx, dz) || 1;
        const spd = 2.6;
        if (d > 1.5) {
          w.x += (dx / d) * spd * dt;
          w.z += (dz / d) * spd * dt;
          w.mesh.rotation.y = Math.atan2(dx, dz);
        } else if (Math.hypot(f.x - w.x, f.z - w.z) < 3.4) {
          // 화로를 물어뜯습니다
          g.fuel = Math.max(0, g.fuel - dt * 1.6);
          g.warmth = Math.max(0, g.warmth - dt * 0.9);
        }
        w.mesh.position.set(w.x, Math.abs(Math.sin(w.t * 8)) * 0.04, w.z);
        const u = w.mesh.userData;
        if (u.legs) { const k = Math.sin(w.t * 12) * 0.5; u.legs.forEach((leg, i) => { leg.rotation.x = i % 2 ? k : -k; }); }
        if (u.tail) u.tail.rotation.y = Math.sin(w.t * 6) * 0.3;
        // 플레이어가 가까우면 타격
        if (w.hit <= 0 && players.some((p) => Math.hypot(p.x - w.x, p.z - w.z) < 2.1)) {
          w.hit = 0.55;
          w.hp -= 1;
          g.sfx.hunt?.();
          g.bursts.spawn(new THREE.Vector3(w.x, 1.0, w.z), { count: 6, color: '#ffd6d2', size: 0.28, spread: 1.2, up: 2.2, life: 0.5 });
          if (w.hp <= 0) {
            w.dead = true;
            w.mesh.visible = false;
            g.bursts.spawn(new THREE.Vector3(w.x, 0.8, w.z), { count: 12, color: '#ffffff', size: 0.4, spread: 2, up: 3, life: 0.7 });
          }
        }
        w.hit = Math.max(0, w.hit - dt);
      }
      a.wolves = this.wolves.map((w) => [+w.x.toFixed(1), +w.z.toFixed(1), w.hp]);
      if (this.wolves.every((w) => w.dead)) this.finish(true);
    } else if (a.type === 'breakdown') {
      this.furnaceOff = Math.max(0, this.furnaceOff, a.t);
      const f = g.furnacePad();
      const on = players.some((p) => Math.hypot(p.x - f.x, p.z - f.z) < 2.6);
      if (on) {
        a.prog += dt;
        if (Math.random() < dt * 6) g.bursts.spawn(new THREE.Vector3(f.x + rnd(-0.6, 0.6), 1.0, f.z + rnd(-0.6, 0.6)), { count: 2, color: '#ffe6a8', size: 0.24, spread: 0.6, up: 1.6, life: 0.4 });
        if (a.prog >= 4) this.finish(true);
      }
      a.x = f.x; a.z = f.z;
    }

    if (a.t <= 0 && this.active) this.finish(false);
    if (this.marker) {
      const p = 1 + Math.sin(this.game.time * 3) * 0.05;
      this.marker.ring.scale.setScalar(p);
      this.marker.ring.material.opacity = 0.5 + Math.sin(this.game.time * 3) * 0.2;
    }
    g.ui.event?.(this.hudState());
  }

  pickType() {
    const pool = ['rescue', 'wolves', 'supply', 'breakdown'];
    const filtered = pool.filter((t) => t !== this.lastType);
    // 챕터 1 에서는 구조·보급이 자주, 뒤로 갈수록 야수·고장이 자주
    const weight = { rescue: 3, supply: 3, wolves: 1 + this.game.chapterId, breakdown: 1 + this.game.chapterId };
    let total = 0;
    for (const t of filtered) total += weight[t];
    let r = Math.random() * total;
    for (const t of filtered) { r -= weight[t]; if (r <= 0) return t; }
    return filtered[0];
  }

  finish(ok) {
    const g = this.game;
    if (!this.active) return;
    const def = EVENTS[this.active.type];
    const type = this.active.type;
    if (ok) {
      const parts = Object.entries(def.reward).map(([k, v]) => `${v} ${({ cash: '현금', wood: '통나무', meat: '고기', gold: '금괴', coal: '석탄' })[k]}`);
      g.toast(`${def.icon} ${def.title} 성공! ${parts.join(', ')}`, 'good');
      for (const [k, v] of Object.entries(def.reward)) g.addRes(k, v, { text: false });
      g.texts.show('성공!', new THREE.Vector3(this.active.x, 3, this.active.z), '#8ef7c0', 4);
      this.history.push({ type, ok: true, at: g.playTime });
      if (type === 'wolves') this.wavesCleared += 1;
    } else {
      g.toast(`${def.icon} ${def.title} 실패 — 다음 기회를 노리세요`, 'warn');
      this.history.push({ type, ok: false, at: g.playTime });
      if (type === 'wolves') {
        g.warmth = Math.max(0, g.warmth - 18);
      }
    }
    if (type === 'breakdown') this.furnaceOff = 0;
    this.active = null;
    this.clearMeshes();
    this.next = rnd(42, 66);
    g.ui.event?.(null);
  }

  /** 진행 중인 이벤트를 보상 없이 정리합니다 (챕터 클리어 등) */
  cancel() {
    this.active = null;
    this.clearMeshes();
    this.next = rnd(42, 66);
    this.game.ui.event?.(null);
  }

  /* ── 화면/네트워크용 상태 ────────────────────────── */
  hudState() {
    const a = this.active;
    if (!a) return null;
    const def = EVENTS[a.type];
    return {
      type: a.type, title: def.title, icon: def.icon, desc: def.desc, hint: def.hint,
      t: Math.max(0, Math.ceil(a.t)), dur: a.dur, prog: a.prog,
      x: +a.x.toFixed(1), z: +a.z.toFixed(1),
    };
  }

  snapshot() {
    const a = this.active;
    if (!a) return { broken: this.furnaceOff > 0 ? this.furnaceOff : 0, storms: this.stormsSurvived, waves: this.wavesCleared };
    return {
      type: a.type, t: +a.t.toFixed(2), dur: a.dur, prog: +a.prog.toFixed(2), status: a.status,
      x: +a.x.toFixed(2), z: +a.z.toFixed(2),
      follow: this.survivor ? this.survivor.follow : false,
      dropY: this.drop ? +this.drop.y.toFixed(2) : 0,
      wolves: this.wolves.map((w) => [+w.x.toFixed(2), +w.z.toFixed(2), w.hp, w.dead ? 1 : 0]),
      broken: this.furnaceOff > 0 ? this.furnaceOff : 0,
      storms: this.stormsSurvived, waves: this.wavesCleared,
    };
  }

  /** 참가자 화면: 방장이 보낸 상태를 그대로 그립니다 */
  apply(st) {
    if (!st) return;
    this.stormsSurvived = st.storms || 0;
    this.wavesCleared = st.waves || 0;
    this.furnaceOff = st.broken || 0;
    if (!st.type) {
      if (this.active) { this.active = null; this.clearMeshes(); this.game.ui.event?.(null); }
      return;
    }
    const changed = !this.active || this.active.type !== st.type;
    this.active = { type: st.type, t: st.t, dur: st.dur, prog: st.prog, status: 'active', x: st.x, z: st.z };
    if (changed) {
      const type = st.type;
      this.clearMeshes();
      if (type === 'rescue') {
        const mesh = makeRescue();
        mesh.position.set(st.x, 0, st.z);
        this.group.add(mesh);
        this.survivor = { mesh, x: st.x, z: st.z, follow: !!st.follow };
      } else if (type === 'supply') {
        const mesh = makeSupplyDrop();
        mesh.position.set(st.x, st.dropY || 0, st.z);
        mesh.userData.chute.visible = (st.dropY || 0) > 2.6;
        this.group.add(mesh);
        this.drop = { mesh, x: st.x, z: st.z, y: st.dropY || 0, landed: (st.dropY || 0) <= 0, spin: 0 };
      } else if (type === 'wolves') {
        this.wolves = (st.wolves || []).map(([x, z, hp, dead]) => {
          const mesh = makeWolf();
          mesh.position.set(x, 0, z);
          mesh.visible = !dead;
          this.group.add(mesh);
          return { mesh, x, z, hp, maxHp: 3, hit: 0, t: rnd(0, 3), dead: !!dead };
        });
      }
      this.addMarker(st.x, st.z, type === 'wolves' ? '#ff9e6b' : '#9fe4ff');
      const def = EVENTS[type];
      this.game.toast(`${def.icon} ${def.title} — ${def.desc}`, 'warn');
    }
    if (this.survivor && st.type === 'rescue') {
      this.survivor.x = st.x; this.survivor.z = st.z; this.survivor.follow = !!st.follow;
      this.survivor.mesh.position.set(st.x, 0, st.z);
    }
    if (this.drop && st.type === 'supply') {
      this.drop.y = st.dropY || 0;
      this.drop.mesh.position.set(st.x, this.drop.y, st.z);
      this.drop.mesh.userData.chute.visible = this.drop.y > 2.6;
    }
    if (st.type === 'wolves' && st.wolves) {
      st.wolves.forEach(([x, z, hp, dead], i) => {
        const w = this.wolves[i];
        if (!w) return;
        w.x = x; w.z = z; w.hp = hp; w.dead = !!dead;
        w.mesh.visible = !dead;
        w.mesh.position.set(x, 0, z);
      });
    }
    this.game.ui.event?.(this.hudState());
  }
}
