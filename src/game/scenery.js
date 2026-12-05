import * as THREE from 'three';
import { canvasTexture, blobShadow, signTexture, rnd } from './util.js';

const lam = (color, opts = {}) => new THREE.MeshLambertMaterial({ color, flatShading: true, ...opts });

/** 챕터마다 다른 설원 풍경 — 빙하 광산 / 얼어붙은 기차역 */
export class Scenery {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.chapter = 0;
    this.train = null;
    this.trainX = 0;
    this.departing = false;
  }

  clear() {
    this.group.traverse((o) => {
      if (o.isMesh || o.isSprite) {
        o.geometry?.dispose?.();
        if (Array.isArray(o.material)) o.material.forEach((m) => { m.map?.dispose?.(); m.dispose?.(); });
        else { o.material?.map?.dispose?.(); o.material?.dispose?.(); }
      }
    });
    this.group.clear();
    this.train = null;
    this.departing = false;
    this.trainX = 0;
  }

  apply(chapterId) {
    if (this.chapter === chapterId) return;
    this.clear();
    this.chapter = chapterId;
    if (chapterId === 2) this.buildGlacier();
    else if (chapterId === 3) this.buildStation();
  }

  /* ── 2장: 빙하 광산 ────────────────────────────── */
  buildGlacier() {
    const g = this.group;
    const iceMat = new THREE.MeshLambertMaterial({ color: '#bfe4f5', flatShading: true, transparent: true, opacity: 0.92 });
    const iceDeep = new THREE.MeshLambertMaterial({ color: '#8fc9e6', flatShading: true, transparent: true, opacity: 0.95 });

    // 얼어붙은 호수
    const lake = new THREE.Mesh(new THREE.CircleGeometry(9.4, 26), new THREE.MeshLambertMaterial({ color: '#cdeafb', transparent: true, opacity: 0.75 }));
    lake.rotation.x = -Math.PI / 2;
    lake.position.set(-3.5, 0.02, -11.2);
    g.add(lake);
    const crackTex = canvasTexture(512, 512, (c, w, h) => {
      c.strokeStyle = 'rgba(120, 178, 214, 0.55)';
      c.lineWidth = 3;
      for (let i = 0; i < 12; i++) {
        c.beginPath();
        let x = rnd(40, w - 40), y = rnd(40, h - 40);
        c.moveTo(x, y);
        for (let k = 0; k < 4; k++) { x += rnd(-70, 70); y += rnd(-70, 70); c.lineTo(x, y); }
        c.stroke();
      }
    });
    const cracks = new THREE.Mesh(new THREE.CircleGeometry(9.1, 26), new THREE.MeshBasicMaterial({ map: crackTex, transparent: true, opacity: 0.7, depthWrite: false }));
    cracks.rotation.x = -Math.PI / 2;
    cracks.position.set(-3.5, 0.03, -11.2);
    g.add(cracks);

    // 빙하 첨탑 (기지 바깥)
    const spots = [
      [-24, -6, 2.2, 4.4], [-26, 6, 1.8, 3.4], [23, -8, 2.0, 4.0], [25, 4, 1.6, 3.0],
      [-15, 22, 1.6, 3.2], [16, 23, 1.9, 3.6], [-27, 14, 1.5, 2.8], [27, 15, 1.7, 3.1],
      [8, -20, 2.4, 4.6], [-9, -21, 2.1, 4.0], [19, -19, 1.8, 3.4], [-20, -17, 1.9, 3.5],
    ];
    for (const [x, z, r, h] of spots) {
      const spire = new THREE.Mesh(new THREE.ConeGeometry(r, h, 5), rnd(0, 1) > 0.5 ? iceMat : iceDeep);
      spire.position.set(x, h * 0.45, z);
      spire.rotation.set(rnd(-0.12, 0.12), rnd(0, 6), rnd(-0.12, 0.12));
      g.add(spire);
      const sh = blobShadow(r * 1.3, 0.3);
      sh.position.set(x, 0.012, z);
      g.add(sh);
    }

    // 빙벽 (북쪽)
    for (let i = 0; i < 7; i++) {
      const w = rnd(4, 7);
      const h = rnd(2.5, 5.2);
      const wall = new THREE.Mesh(new THREE.BoxGeometry(w, h, 2.4), iceDeep);
      wall.position.set(-18 + i * 6 + rnd(-1, 1), h / 2, 27 + rnd(-1.4, 1.4));
      wall.rotation.y = rnd(-0.16, 0.16);
      g.add(wall);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(w * 0.98, 0.3, 2.3), lam('#f4fbff'));
      cap.position.set(wall.position.x, h + 0.1, wall.position.z);
      cap.rotation.y = wall.rotation.y;
      g.add(cap);
    }

    // 갱도 입구
    const shaft = new THREE.Group();
    const mouth = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.2, 1.4), lam('#3c4854'));
    mouth.position.y = 1.1;
    shaft.add(mouth);
    const dark = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 1.7), new THREE.MeshBasicMaterial({ color: '#131a20' }));
    dark.position.set(0, 1.0, 0.72);
    shaft.add(dark);
    for (const x of [-1.5, 1.5]) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(0.24, 2.5, 1.8), lam('#a9743d'));
      beam.position.set(x, 1.25, 0);
      shaft.add(beam);
    }
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(3.3, 0.26, 1.9), lam('#8a5c2d'));
    lintel.position.set(0, 2.55, 0);
    shaft.add(lintel);
    const board = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 0.7), new THREE.MeshBasicMaterial({ map: signTexture('빙하 갱도', { bg: '#24485c' }), side: THREE.DoubleSide }));
    board.position.set(0, 3.05, 0);
    shaft.add(board);
    shaft.position.set(12.4, 0, 22.4);
    shaft.rotation.y = Math.PI;
    g.add(shaft);
  }

  /* ── 3장: 얼어붙은 기차역 ──────────────────────── */
  buildStation() {
    const g = this.group;

    // 승강장
    const platform = new THREE.Mesh(new THREE.BoxGeometry(30, 0.5, 5.6), lam('#9aa7b4'));
    platform.position.set(0, 0.25, -10.4);
    g.add(platform);
    const platTop = new THREE.Mesh(new THREE.BoxGeometry(30, 0.14, 5.4), lam('#c9d4de'));
    platTop.position.set(0, 0.55, -10.4);
    g.add(platTop);
    const edge = new THREE.Mesh(new THREE.BoxGeometry(30, 0.1, 0.5), lam('#ffd34d'));
    edge.position.set(0, 0.6, -7.9);
    g.add(edge);
    // 눈더미
    for (let i = 0; i < 9; i++) {
      const s = new THREE.Mesh(new THREE.SphereGeometry(rnd(0.5, 1.1), 8, 6), lam('#f4fbff'));
      s.position.set(-13 + i * 3.2 + rnd(-0.6, 0.6), 0.5, -12.6 + rnd(-0.4, 0.4));
      s.scale.set(1.2, 0.45, 1);
      g.add(s);
    }

    // 선로 두 줄
    for (const off of [-1.0, 1.0]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(46, 0.16, 0.16), lam('#c6d3e0'));
      rail.position.set(0, 0.26, -13.9 + off);
      g.add(rail);
      const shine = new THREE.Mesh(new THREE.BoxGeometry(46, 0.05, 0.06), new THREE.MeshBasicMaterial({ color: '#eef7ff' }));
      shine.position.set(0, 0.35, -13.9 + off);
      g.add(shine);
    }
    const sleeper = new THREE.InstancedMesh(new THREE.BoxGeometry(0.36, 0.14, 2.6), lam('#7d5228'), 34);
    const dm = new THREE.Object3D();
    for (let i = 0; i < 34; i++) {
      dm.position.set(-23 + i * 1.42, 0.13, -13.9);
      dm.updateMatrix();
      sleeper.setMatrixAt(i, dm.matrix);
    }
    g.add(sleeper);

    // 역사(역 건물)
    const house = new THREE.Group();
    const wall = new THREE.Mesh(new THREE.BoxGeometry(8.4, 3.0, 4.6), lam('#8e6b4c'));
    wall.position.y = 1.5;
    house.add(wall);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(6.2, 1.9, 4), lam('#5d4632'));
    roof.position.y = 3.9;
    roof.rotation.y = Math.PI / 4;
    house.add(roof);
    const snowRoof = new THREE.Mesh(new THREE.ConeGeometry(6.0, 0.7, 4), lam('#f6fbff'));
    snowRoof.position.y = 4.5;
    snowRoof.rotation.y = Math.PI / 4;
    house.add(snowRoof);
    for (const x of [-2.6, 2.6]) {
      const win = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.1, 0.12), new THREE.MeshBasicMaterial({ color: '#ffd98a' }));
      win.position.set(x, 1.9, 2.34);
      house.add(win);
      const frame = new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.3, 0.08), lam('#4c3320'));
      frame.position.set(x, 1.9, 2.3);
      house.add(frame);
    }
    const door = new THREE.Mesh(new THREE.BoxGeometry(1.4, 2.1, 0.14), lam('#4c3320'));
    door.position.set(0, 1.05, 2.36);
    house.add(door);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 1.1), new THREE.MeshBasicMaterial({ map: signTexture('별무리역', { bg: '#21435c', sub: 'BYULMURI STATION' }), transparent: true, side: THREE.DoubleSide }));
    sign.position.set(0, 3.15, 2.4);
    house.add(sign);
    house.position.set(0, 0, -17.4);
    g.add(house);

    // 램프 기둥
    for (const x of [-11, -5, 5, 11]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 3.2, 6), lam('#3f4a56'));
      post.position.set(x, 1.9, -9.2);
      g.add(post);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.1, 0.1), lam('#3f4a56'));
      arm.position.set(x + 0.4, 3.45, -9.2);
      g.add(arm);
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8), new THREE.MeshBasicMaterial({ color: '#ffeaa8' }));
      lamp.position.set(x + 0.8, 3.3, -9.2);
      g.add(lamp);
      const light = new THREE.PointLight('#ffe0a0', 1.5, 12, 2);
      light.position.set(x + 0.8, 3.1, -9.2);
      g.add(light);
    }

    // 증기 기관차 + 객차
    const train = new THREE.Group();
    const loco = new THREE.Group();
    const boiler = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.05, 4.4, 12), new THREE.MeshLambertMaterial({ color: '#2f3d4a', flatShading: true }));
    boiler.rotation.z = Math.PI / 2;
    boiler.position.set(0, 1.75, 0);
    loco.add(boiler);
    const front = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 0.5, 12), new THREE.MeshLambertMaterial({ color: '#c33f2f', flatShading: true }));
    front.rotation.z = Math.PI / 2;
    front.position.set(2.3, 1.75, 0);
    loco.add(front);
    const cab = new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.9, 2.1), new THREE.MeshLambertMaterial({ color: '#33585f', flatShading: true }));
    cab.position.set(-2.5, 2.0, 0);
    loco.add(cab);
    const cabRoof = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.2, 2.4), new THREE.MeshLambertMaterial({ color: '#d8e3ec', flatShading: true }));
    cabRoof.position.set(-2.5, 3.05, 0);
    loco.add(cabRoof);
    const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.44, 1.2, 8), new THREE.MeshLambertMaterial({ color: '#24303a', flatShading: true }));
    stack.position.set(1.6, 3.1, 0);
    loco.add(stack);
    const stackTop = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.4, 0.3, 8), new THREE.MeshLambertMaterial({ color: '#c33f2f', flatShading: true }));
    stackTop.position.set(1.6, 3.75, 0);
    loco.add(stackTop);
    const lampFace = new THREE.Mesh(new THREE.SphereGeometry(0.26, 10, 8), new THREE.MeshBasicMaterial({ color: '#fff3c0' }));
    lampFace.position.set(2.6, 2.1, 0);
    loco.add(lampFace);
    const locoLight = new THREE.PointLight('#ffe9a8', 2.2, 16, 2);
    locoLight.position.set(2.8, 2.1, 0);
    loco.add(locoLight);
    for (const x of [-1.6, 1.4]) {
      for (const z of [-1.05, 1.05]) {
        const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.16, 12), new THREE.MeshLambertMaterial({ color: '#1d2731', flatShading: true }));
        wheel.rotation.x = Math.PI / 2;
        wheel.position.set(x, 0.62, z);
        loco.add(wheel);
      }
    }
    loco.position.set(0, 0.3, 0);
    train.add(loco);
    // 객차 두 칸
    for (let i = 0; i < 2; i++) {
      const car = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(5.2, 2.1, 2.3), new THREE.MeshLambertMaterial({ color: i ? '#3f6a74' : '#b8552f', flatShading: true }));
      body.position.y = 1.75;
      car.add(body);
      const roof = new THREE.Mesh(new THREE.BoxGeometry(5.4, 0.24, 2.5), new THREE.MeshLambertMaterial({ color: '#eef5fb', flatShading: true }));
      roof.position.y = 2.9;
      car.add(roof);
      for (let k = 0; k < 4; k++) {
        const win = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.7, 0.1), new THREE.MeshBasicMaterial({ color: '#ffe9a8' }));
        win.position.set(-1.8 + k * 1.2, 2.0, 1.18);
        car.add(win);
      }
      for (const x of [-1.8, 1.8]) {
        for (const z of [-1.0, 1.0]) {
          const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.14, 10), new THREE.MeshLambertMaterial({ color: '#1d2731', flatShading: true }));
          wheel.rotation.x = Math.PI / 2;
          wheel.position.set(x, 0.5, z);
          car.add(wheel);
        }
      }
      car.position.set(-6.6 - i * 6.0, 0.34, 0);
      train.add(car);
    }
    train.position.set(2.0, 0, -13.9);
    g.add(train);
    this.train = train;
    this.trainX = train.position.x;

    // 출발 안내판
    const board = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 2.6, 6), lam('#3f4a56'));
    pole.position.y = 1.3;
    board.add(pole);
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1.1), new THREE.MeshBasicMaterial({ map: signTexture('출발 21:40', { bg: '#25405a', sub: '탈출 열차' }), side: THREE.DoubleSide }));
    panel.position.set(0, 2.2, 0.06);
    board.add(panel);
    board.position.set(-7.5, 0, -8.7);
    g.add(board);
  }

  /** 3장 엔딩: 열차가 서쪽으로 떠납니다 */
  depart(dt) {
    if (!this.train) return false;
    this.departing = true;
    this.trainX += dt * 9.5;
    this.train.position.x = this.trainX;
    return this.trainX > 34;
  }

  update(dt, t) {
    if (this.chapter === 3 && this.train && !this.departing) {
      // 서 있는 동안 증기가 살짝 오릅니다
      const stackPos = this.train.position;
      if (Math.random() < dt * 4) {
        // (연기는 game 쪽 Smoke 가 그립니다. 여기선 흔들림만)
      }
      this.train.position.y = 0.3 + 0;
      void stackPos;
    }
    if (this.chapter === 2) {
      for (const child of this.group.children) {
        const u = child.userData;
        if (u && u.steam) {
          u.steam.position.y = 1.05 + Math.sin(t * 1.6) * 0.12;
          u.steam.material.opacity = 0.3 + Math.sin(t * 2.1) * 0.12;
        }
      }
    }
  }
}
