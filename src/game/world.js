import * as THREE from 'three';
import { canvasTexture, blobShadow, shadowTexture, rnd, clamp } from './util.js';

const GROUND_SIZE = 180;
const TEX = 2048;
const px = (x) => ((x + GROUND_SIZE / 2) / GROUND_SIZE) * TEX;
const sx = (len) => (len / GROUND_SIZE) * TEX;

/** 지형·숲·눈·먼 산 — 화면의 배경이 되는 3D 무대 */
export class World {
  constructor(scene, camera) {
    this.scene = scene;
    this.camera = camera;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.chopTrees = [];
    this.build();
  }

  build() {
    this.addGround();
    this.addMountains();
    this.addForest();
    this.addChopTrees();
    this.addRocks();
    this.addCampProps();
    this.addSnow();
  }

  /* ── 기지 주변 소품 (비어 보이지 않게) ──────────────── */
  addCampProps() {
    const wood = new THREE.MeshLambertMaterial({ color: '#a9743d', flatShading: true });
    const woodDark = new THREE.MeshLambertMaterial({ color: '#8a5c2d', flatShading: true });
    const snowM = new THREE.MeshLambertMaterial({ color: '#f6fbff', flatShading: true });
    const stoneM = new THREE.MeshLambertMaterial({ color: '#a8b8c8', flatShading: true });

    // 그루터기 (벤 자국)
    for (const [x, z, s] of [[-4.9, 10.8, 1], [4.9, 11.6, 0.85], [-19.6, 7.6, 1.1]]) {
      const st = new THREE.Mesh(new THREE.CylinderGeometry(0.38 * s, 0.46 * s, 0.5 * s, 7), wood);
      st.position.set(x, 0.25 * s, z);
      this.group.add(st);
      const top = new THREE.Mesh(new THREE.CylinderGeometry(0.36 * s, 0.36 * s, 0.03, 7), new THREE.MeshLambertMaterial({ color: '#d8a86f', flatShading: true }));
      top.position.set(x, 0.5 * s, z);
      this.group.add(top);
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.4 * s, 7, 5), snowM);
      cap.position.set(x, 0.52 * s, z);
      cap.scale.set(1, 0.22, 1);
      this.group.add(cap);
      const sh = blobShadow(0.9 * s, 0.42);
      sh.position.set(x, 0.014, z);
      this.group.add(sh);
    }

    // 장작 더미
    const pile = (x, z, rot) => {
      for (let i = 0; i < 6; i++) {
        const log = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 1.3, 6), i % 2 ? wood : woodDark);
        log.rotation.z = Math.PI / 2;
        log.rotation.y = rot;
        log.position.set(x + (i % 2) * 0.26, 0.14 + Math.floor(i / 2) * 0.24, z + (i % 2) * 0.1);
        this.group.add(log);
      }
      const sh = blobShadow(1.0, 0.4);
      sh.position.set(x, 0.013, z);
      this.group.add(sh);
    };
    pile(-13.6, 4.4, 0.2);
    pile(13.2, 3.2, -0.3);
    pile(-3.2, 12.6, 0.55);

    // 기지 랜턴 기둥
    const lantern = (x, z) => {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 2.1, 6), woodDark);
      post.position.set(x, 1.05, z);
      this.group.add(post);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.09, 0.09), woodDark);
      arm.position.set(x + 0.27, 2.02, z);
      this.group.add(arm);
      const cage = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.32, 0.26), new THREE.MeshBasicMaterial({ color: '#ffd88a' }));
      cage.position.set(x + 0.5, 1.8, z);
      this.group.add(cage);
      const frame = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.36, 0.3), new THREE.MeshLambertMaterial({ color: '#5c4a32', flatShading: true, wireframe: true }));
      frame.position.copy(cage.position);
      this.group.add(frame);
    };
    lantern(-3.5, 2.2);
    lantern(3.5, 2.2);

    // 눈더미
    for (const [x, z, r] of [[-15.5, 17.5, 1.7], [16.5, 16.8, 2.1], [-20.5, 1.5, 1.5], [20.5, 12.5, 1.8], [-8.5, 19.2, 1.4],
      [0.6, 9.4, 1.3], [-5.4, 15.2, 1.1], [5.2, 14.6, 1.2], [2.4, 12.9, 0.9]]) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(r, 9, 6), snowM);
      m.position.set(x, -r * 0.45, z);
      m.scale.set(1.3, 0.55, 1);
      this.group.add(m);
      const sh = blobShadow(r * 1.2, 0.3);
      sh.position.set(x, 0.012, z);
      this.group.add(sh);
    }

    // 썰매
    const sled = new THREE.Group();
    for (const sx of [-0.3, 0.3]) {
      const runner = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.09, 1.5), woodDark);
      runner.position.set(sx, 0.09, 0);
      sled.add(runner);
      const front = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.34, 0.09), woodDark);
      front.position.set(sx, 0.24, -0.72);
      sled.add(front);
    }
    for (const sz of [-0.45, 0, 0.45]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.07, 0.12), wood);
      bar.position.set(0, 0.2, sz);
      sled.add(bar);
    }
    sled.position.set(-20.5, 0, -1.2);
    sled.rotation.y = 0.6;
    this.group.add(sled);

    // 작은 어린 전나무 (기지 마당)
    for (const [x, z, sc] of [[-6.3, 9.2, 0.55], [6.4, 12.9, 0.5], [-4.6, 6.2, 0.45]]) {
      const t = makeTree(sc);
      t.position.set(x, 0, z);
      t.rotation.y = rnd(0, 6);
      this.group.add(t);
    }

    // 돌무더기
    for (const [x, z, n] of [[-6.2, 12.6, 3], [6.6, 13.2, 2], [3.4, 10.4, 2]]) {
      for (let i = 0; i < n; i++) {
        const r = new THREE.Mesh(new THREE.DodecahedronGeometry(0.26, 0), stoneM);
        r.position.set(x + rnd(-0.3, 0.3), 0.2, z + rnd(-0.3, 0.3));
        r.rotation.set(rnd(0, 2), rnd(0, 4), 0);
        this.group.add(r);
      }
    }
  }

  /* ── 바닥: 설원 + 흙길 ─────────────────────────────── */
  addGround() {
    const tex = canvasTexture(TEX, TEX, (g) => {
      // 설원 바탕
      const grd = g.createLinearGradient(0, 0, TEX, TEX);
      grd.addColorStop(0, '#e9f4fd');
      grd.addColorStop(0.45, '#f7fbff');
      grd.addColorStop(1, '#e6f1fb');
      g.fillStyle = grd;
      g.fillRect(0, 0, TEX, TEX);

      // 눈의 크고 부드러운 얼룩 (파란 그늘)
      for (let i = 0; i < 70; i++) {
        const x = rnd(0, TEX), y = rnd(0, TEX), r = rnd(TEX * 0.02, TEX * 0.11);
        const rg = g.createRadialGradient(x, y, 1, x, y, r);
        rg.addColorStop(0, `rgba(178, 209, 236, ${rnd(0.05, 0.16).toFixed(3)})`);
        rg.addColorStop(1, 'rgba(178, 209, 236, 0)');
        g.fillStyle = rg;
        g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
      }
      // 반짝이는 결정
      for (let i = 0; i < 2600; i++) {
        g.fillStyle = `rgba(255,255,255,${rnd(0.25, 0.9).toFixed(2)})`;
        const s = rnd(0.8, 2.6);
        g.fillRect(rnd(0, TEX), rnd(0, TEX), s, s);
      }
      for (let i = 0; i < 900; i++) {
        g.fillStyle = `rgba(160, 195, 226, ${rnd(0.08, 0.22).toFixed(2)})`;
        g.fillRect(rnd(0, TEX), rnd(0, TEX), rnd(1, 3), rnd(1, 3));
      }

      // 중앙을 가로지르는 흙길 (부드러운 곡선)
      const path = (width, color) => {
        g.strokeStyle = color;
        g.lineWidth = width;
        g.lineCap = 'round';
        g.beginPath();
        g.moveTo(px(-96), px(-7.5));
        g.bezierCurveTo(px(-44), px(-6.6), px(-16), px(1.2), px(12), px(1.4));
        g.bezierCurveTo(px(40), px(1.6), px(62), px(-4.2), px(96), px(-5.4));
        g.stroke();
      };
      path(sx(9.8), 'rgba(150, 103, 62, 0.20)');
      path(sx(8.6), '#d3a06a');
      path(sx(7.1), '#dcaa74');
      path(sx(4.4), '#e3b685');

      // 수레 바퀴 자국 (두 줄)
      const rut = (off, width, color) => {
        g.strokeStyle = color; g.lineWidth = width; g.lineCap = 'round';
        g.beginPath();
        g.moveTo(px(-96), px(-7.5 + off));
        g.bezierCurveTo(px(-44), px(-6.6 + off), px(-16), px(1.2 + off), px(12), px(1.4 + off));
        g.bezierCurveTo(px(40), px(1.6 + off), px(62), px(-4.2 + off), px(96), px(-5.4 + off));
        g.stroke();
      };
      rut(-1.35, sx(0.34), 'rgba(130, 88, 52, 0.30)');
      rut(1.35, sx(0.34), 'rgba(130, 88, 52, 0.30)');
      rut(-1.35, sx(0.14), 'rgba(120, 80, 46, 0.22)');
      rut(1.35, sx(0.14), 'rgba(120, 80, 46, 0.22)');

      // 길 위의 자국·자갈
      for (let i = 0; i < 300; i++) {
        const x = rnd(px(-92), px(92));
        const t = (x - px(-92)) / sx(184);
        const y = px(-2.4) + Math.sin(t * 5.2) * sx(1.6) + rnd(-sx(3.4), sx(3.4));
        g.fillStyle = `rgba(126, 86, 52, ${rnd(0.05, 0.22).toFixed(2)})`;
        g.beginPath();
        g.ellipse(x, y, sx(rnd(0.12, 0.34)), sx(rnd(0.08, 0.2)), rnd(0, 3), 0, Math.PI * 2);
        g.fill();
      }
      // 발자국
      for (let i = 0; i < 150; i++) {
        const x = rnd(px(-70), px(70));
        const t = (x - px(-92)) / sx(184);
        const y = px(-2.4) + Math.sin(t * 5.2) * sx(1.6) + rnd(-sx(2.4), sx(2.4));
        g.fillStyle = 'rgba(120, 84, 52, 0.16)';
        g.beginPath();
        g.ellipse(x, y, sx(0.16), sx(0.27), rnd(0, 3), 0, Math.PI * 2);
        g.fill();
      }
      // 길 가장자리에 밀려난 눈
      for (let i = 0; i < 170; i++) {
        const x = rnd(px(-90), px(90));
        const t = (x - px(-92)) / sx(184);
        const y = px(-2.4) + Math.sin(t * 5.2) * sx(1.6) + (Math.random() > 0.5 ? 1 : -1) * sx(rnd(3.6, 5.1));
        g.fillStyle = `rgba(250, 253, 255, ${rnd(0.45, 0.9).toFixed(2)})`;
        g.beginPath();
        g.ellipse(x, y, sx(rnd(0.35, 1.1)), sx(rnd(0.12, 0.32)), rnd(-0.4, 0.4), 0, Math.PI * 2);
        g.fill();
      }
    });
    tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;

    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(GROUND_SIZE, GROUND_SIZE, 1, 1),
      new THREE.MeshLambertMaterial({ map: tex }),
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = 0;
    this.group.add(mesh);
    this.ground = mesh;
  }

  /* ── 먼 산: 지평선을 가리는 눈 덮인 봉우리 ──────────── */
  addMountains() {
    const N = 26;
    const mat = new THREE.MeshLambertMaterial({ color: '#c7dcef', flatShading: true });
    const snowMat = new THREE.MeshLambertMaterial({ color: '#f2f9ff', flatShading: true });
    const cones = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 1, 6, 1), mat, N);
    const caps = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 1, 6, 1), snowMat, N);
    const d = new THREE.Object3D();
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2 + rnd(-0.06, 0.06);
      const r = rnd(78, 104);
      const h = rnd(12, 26);
      const rad = rnd(10, 18);
      d.position.set(Math.cos(a) * r, h / 2 - 2, Math.sin(a) * r);
      d.rotation.set(0, rnd(0, Math.PI), 0);
      d.scale.set(rad, h, rad);
      d.updateMatrix();
      cones.setMatrixAt(i, d.matrix);
      d.position.set(d.position.x, h * 0.84 - 2, d.position.z);
      d.scale.set(rad * 0.42, h * 0.3, rad * 0.42);
      d.updateMatrix();
      caps.setMatrixAt(i, d.matrix);
    }
    this.group.add(cones, caps);
  }

  /* ── 전나무 숲 (InstancedMesh) ─────────────────────── */
  addForest() {
    const geo = makeTreeGeometry();
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    const count = 168;
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    const shadowSpots = [];
    let i = 0;
    const spots = [];
    let guard = 0;
    while (i < count && guard++ < 4000) {
      let x, z;
      const band = Math.random();
      if (band < 0.62) {
        // 길 위쪽(숲) — 빽빽하게
        x = rnd(-62, 62);
        z = rnd(-46, -7.2);
      } else if (band < 0.82) {
        // 양옆 숲
        const side = Math.random() > 0.5 ? 1 : -1;
        x = side * rnd(17.5, 52);
        z = rnd(-7, 26);
      } else {
        // 뒤쪽(카메라 뒤) 숲
        x = rnd(-58, 58);
        z = rnd(23, 46);
      }
      // 기지 주변은 비워 둡니다
      if (Math.abs(x) < 15.5 && z > -6 && z < 22) continue;
      if (z > 17 && z < 19.5 && Math.abs(x) < 8) continue;
      if (z > 8 && z < 19.2 && Math.abs(x) < 15.5) continue;
      if (spots.some((s) => Math.hypot(s.x - x, s.z - z) < 2.5)) continue;
      spots.push({ x, z });
      const s = rnd(0.85, 1.55);
      dummy.position.set(x, 0, z);
      dummy.rotation.set(0, rnd(0, Math.PI * 2), rnd(-0.03, 0.03));
      dummy.scale.set(s * rnd(0.9, 1.1), s, s * rnd(0.9, 1.1));
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      color.setHSL(0.56 + rnd(-0.02, 0.02), 0.2 + rnd(-0.05, 0.1), 0.92 + rnd(-0.06, 0.05));
      mesh.setColorAt(i, color);
      // 나무 그림자 (눈에 보이는 앞쪽 나무만 — 한 번에 그립니다)
      if (Math.abs(x) < 27 && z > -13 && z < 26) shadowSpots.push([x, z, s]);
      i++;
    }
    mesh.count = i;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    this.group.add(mesh);
    this.forest = mesh;

    if (shadowSpots.length) {
      const shGeo = new THREE.PlaneGeometry(1, 1);
      const shMat = new THREE.MeshBasicMaterial({
        map: shadowTexture(), transparent: true, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -2,
      });
      const inst = new THREE.InstancedMesh(shGeo, shMat, shadowSpots.length);
      const dd = new THREE.Object3D();
      shadowSpots.forEach(([x, z, s], k) => {
        dd.position.set(x, 0.012, z + 0.3);
        dd.rotation.x = -Math.PI / 2;
        dd.scale.set(4.6 * s, 4.6 * s, 1);
        dd.updateMatrix();
        inst.setMatrixAt(k, dd.matrix);
      });
      inst.renderOrder = 1;
      this.group.add(inst);
    }
  }

  /* ── 벨 수 있는 나무 (앞줄) ────────────────────────── */
  addChopTrees() {
    const spots = [
      [-3.6, -6.4, 1.05], [3.4, -6.8, 1.0], [-8.2, -9.2, 1.15], [7.4, -9.6, 1.1],
      [11.8, -7.4, 0.95], [-13.4, -7.8, 1.05], [-18.2, -2.8, 1.1], [16.6, -3.2, 1.0],
      [-12.6, 2.4, 0.92], [14.2, 6.8, 1.0], [-18.6, 9.4, 1.05], [19.4, 10.4, 1.1],
    ];
    for (const [x, z, s] of spots) {
      const g = makeTree(s);
      g.position.set(x, 0, z);
      g.rotation.y = rnd(0, Math.PI * 2);
      this.group.add(g);
      const tree = {
        type: 'tree', group: g, x, z, size: s, hp: 3, maxHp: 3,
        alive: true, respawn: 0, shake: 0, radius: 1.9 * s,
      };
      g.userData.tree = tree;
      this.chopTrees.push(tree);
    }
  }

  addRocks() {
    const geo = new THREE.DodecahedronGeometry(1, 0);
    const mat = new THREE.MeshLambertMaterial({ color: '#b9cfe2', flatShading: true });
    const snowMat = new THREE.MeshLambertMaterial({ color: '#f4faff', flatShading: true });
    const spots = [
      [-20, -12], [-24, 4], [22, -11], [24, 6], [-16, 17], [17.5, 18.5], [-26, -2], [26, -4],
      [-9, 19], [9, 20.5], [-21, 14], [21, 15],
    ];
    const rocks = new THREE.InstancedMesh(geo, mat, spots.length);
    const caps = new THREE.InstancedMesh(geo, snowMat, spots.length);
    const d = new THREE.Object3D();
    spots.forEach(([x, z], i) => {
      const s = rnd(0.7, 1.5);
      d.position.set(x, s * 0.4, z);
      d.rotation.set(rnd(0, 1), rnd(0, 6), rnd(0, 1));
      d.scale.set(s, s * rnd(0.6, 0.9), s * rnd(0.8, 1.1));
      d.updateMatrix();
      rocks.setMatrixAt(i, d.matrix);
      d.position.set(x, s * 0.72, z);
      d.scale.set(s * 0.86, s * 0.3, s * 0.72);
      d.updateMatrix();
      caps.setMatrixAt(i, d.matrix);
    });
    this.group.add(rocks, caps);
  }

  /* ── 눈송이 ────────────────────────────────────────── */
  addSnow() {
    this.snow = new Snow(this.scene, 1500, { size: 0.34, speed: 2.1, spread: 46, height: 26, opacity: 0.9 });
    this.stormSnow = new Snow(this.scene, 1900, { size: 0.42, speed: 7.5, spread: 40, height: 22, opacity: 0 });
  }

  /** 나무 하나 벨 때 흔들림 */
  hitTree(tree) {
    tree.shake = 0.34;
  }

  resetTrees() {
    for (const t of this.chopTrees) {
      t.hp = t.maxHp;
      t.alive = true;
      t.respawn = 0;
      t.group.visible = true;
      t.group.scale.setScalar(t.size);
      t.group.rotation.z = 0;
    }
  }

  update(dt, t, storm) {
    for (const tree of this.chopTrees) {
      if (tree.shake > 0) {
        tree.shake = Math.max(0, tree.shake - dt);
        tree.group.rotation.z = Math.sin(tree.shake * 46) * tree.shake * 0.22;
      }
      if (!tree.alive) {
        tree.respawn -= dt;
        if (tree.respawn <= 0) {
          tree.hp = tree.maxHp;
          tree.alive = true;
          tree.group.visible = true;
          tree.group.scale.setScalar(tree.size);
        }
      }
    }
    const target = storm ? 1 : 0;
    this.snow.mat.opacity = THREE.MathUtils.damp(this.snow.mat.opacity, 0.55 - target * 0.45, 2, dt);
    this.stormSnow.mat.opacity = THREE.MathUtils.damp(this.stormSnow.mat.opacity, target * 0.95, 1.4, dt);
    this.stormSnow.wind = storm ? 15 : 6;
    this.snow.update(dt, this.camera);
    this.stormSnow.update(dt, this.camera);
  }
}

/** 둥근 점 텍스처 (눈송이) */
let snowTex = null;
function snowTexture() {
  if (!snowTex) {
    snowTex = canvasTexture(64, 64, (g, w, h) => {
      const grd = g.createRadialGradient(w / 2, h / 2, 1, w / 2, h / 2, w / 2);
      grd.addColorStop(0, 'rgba(255,255,255,1)');
      grd.addColorStop(0.5, 'rgba(255,255,255,0.85)');
      grd.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grd; g.fillRect(0, 0, w, h);
    });
  }
  return snowTex;
}

class Snow {
  constructor(scene, count, { size = 0.3, speed = 2, spread = 40, height = 24, opacity = 0.9 } = {}) {
    this.count = count;
    this.speed = speed;
    this.spread = spread;
    this.height = height;
    this.wind = 3;
    const pos = new Float32Array(count * 3);
    this.offsets = new Float32Array(count);
    this.speeds = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = rnd(-spread, spread);
      pos[i * 3 + 1] = rnd(0, height);
      pos[i * 3 + 2] = rnd(-spread, spread);
      this.offsets[i] = rnd(0, Math.PI * 2);
      this.speeds[i] = rnd(0.6, 1.5);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.mat = new THREE.PointsMaterial({
      size, map: snowTexture(), transparent: true, opacity,
      depthWrite: false, sizeAttenuation: true, color: '#ffffff',
    });
    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 8;
    scene.add(this.points);
    this.pos = pos;
  }

  update(dt, camera) {
    const p = this.pos;
    const cx = camera.position.x, cz = camera.position.z;
    for (let i = 0; i < this.count; i++) {
      const k = i * 3;
      p[k + 1] -= this.speed * this.speeds[i] * dt;
      p[k] += (this.wind * this.speeds[i] + Math.sin(p[k + 1] * 0.4 + this.offsets[i]) * 0.5) * dt;
      p[k + 2] += Math.cos(p[k + 1] * 0.3 + this.offsets[i]) * 0.35 * dt;
      if (p[k + 1] < 0) {
        p[k + 1] = this.height;
        p[k] = cx + rnd(-this.spread, this.spread);
        p[k + 2] = cz + rnd(-this.spread, this.spread);
      }
      if (p[k] > cx + this.spread) p[k] -= this.spread * 2;
      if (p[k] < cx - this.spread) p[k] += this.spread * 2;
      if (p[k + 2] > cz + this.spread) p[k + 2] -= this.spread * 2;
      if (p[k + 2] < cz - this.spread) p[k + 2] += this.spread * 2;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
  }
}

/* ── 전나무 지오메트리 (여러 조각을 하나로 합쳐 인스턴싱) ── */
const treeMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });

function mergeGeometries(list) {
  let total = 0;
  for (const g of list) total += g.attributes.position.count;
  const pos = new Float32Array(total * 3);
  const nor = new Float32Array(total * 3);
  const col = new Float32Array(total * 3);
  let o = 0;
  for (const g of list) {
    const p = g.attributes.position.array;
    const n = g.attributes.normal.array;
    const c = g.attributes.color.array;
    pos.set(p, o * 3); nor.set(n, o * 3); col.set(c, o * 3);
    o += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return out;
}

/** 원뿔 조각에 위쪽 면은 눈처럼 흰 색을 칠합니다 */
function paintCone(geo, base, top, snow = '#eef8ff') {
  const g = geo.toNonIndexed();
  const p = g.attributes.position;
  const colors = new Float32Array(p.count * 3);
  const b = new THREE.Color(base);
  const t = new THREE.Color(top);
  const s = new THREE.Color(snow);
  const c = new THREE.Color();
  const a = new THREE.Vector3(), bb = new THREE.Vector3(), cc = new THREE.Vector3();
  const n = new THREE.Vector3();
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i); bb.fromBufferAttribute(p, i + 1); cc.fromBufferAttribute(p, i + 2);
    n.copy(cc).sub(bb).cross(a.clone().sub(bb)).normalize();
    const up = Math.abs(n.y);
    const h = (a.y + bb.y + cc.y) / 3;
    if (up > 0.42 || h > 3.6) c.copy(s).lerp(t, Math.min(1, up));
    else c.copy(b).lerp(t, clamp(h / 4.2, 0, 1) * 0.7);
    for (let k = 0; k < 3; k++) { colors[(i + k) * 3] = c.r; colors[(i + k) * 3 + 1] = c.g; colors[(i + k) * 3 + 2] = c.b; }
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

let treeGeoCache = null;
function makeTreeGeometry() {
  if (treeGeoCache) return treeGeoCache;
  const parts = [];
  // 줄기
  const trunk = new THREE.CylinderGeometry(0.17, 0.26, 1.25, 5, 1, true);
  trunk.translate(0, 0.62, 0);
  parts.push(paintCone(trunk, '#7a5334', '#8d6242', '#6f4b2e'));
  // 세 층의 가지
  const layers = [
    { r: 1.55, h: 1.85, y: 1.5, base: '#5b9ccd', top: '#a2d0ec' },
    { r: 1.2, h: 1.7, y: 2.55, base: '#66a6d5', top: '#b2daf1' },
    { r: 0.82, h: 1.5, y: 3.6, base: '#74b3dd', top: '#cbe8f8' },
  ];
  for (const L of layers) {
    const cone = new THREE.ConeGeometry(L.r, L.h, 7, 1);
    cone.translate(0, L.y + L.h / 2 - 0.3, 0);
    parts.push(paintCone(cone, L.base, L.top));
  }
  treeGeoCache = mergeGeometries(parts);
  return treeGeoCache;
}

/** 벨 수 있는 나무 한 그루 (개별 오브젝트) */
export function makeTree(scale = 1) {
  const mesh = new THREE.Mesh(makeTreeGeometry(), treeMat);
  mesh.castShadow = false;
  const g = new THREE.Group();
  g.add(mesh);
  const sh = blobShadow(1.9, 0.6);
  sh.position.y = 0.014;
  g.add(sh);
  g.scale.setScalar(scale);
  return g;
}
