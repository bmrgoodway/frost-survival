import * as THREE from 'three';
import { canvasTexture, roundRect, drawResIcon, blobShadow, rnd, signTexture, clamp } from './util.js';

const lam = (color, opts = {}) => new THREE.MeshLambertMaterial({ color, flatShading: true, ...opts });

/* ── 바닥 건설 존 ─────────────────────────────────── */
export class Pad {
  constructor(def) {
    this.def = def;
    this.group = new THREE.Group();
    this.group.position.set(def.pad.x, 0, def.pad.z);
    this.built = false;
    this.paid = {};
    this.inside = false;
    this._sig = '';

    const { w, d } = def.pad;

    // 점선 테두리 + 옅은 바닥
    const tex = canvasTexture(512, 512, (g, W, H) => {
      g.clearRect(0, 0, W, H);
      g.fillStyle = 'rgba(196, 236, 255, 0.16)';
      roundRect(g, 26, 26, W - 52, H - 52, 34); g.fill();
      g.setLineDash([34, 22]);
      g.lineWidth = 14;
      g.strokeStyle = 'rgba(255, 255, 255, 0.94)';
      roundRect(g, 26, 26, W - 52, H - 52, 34); g.stroke();
      g.strokeStyle = 'rgba(74, 130, 170, 0.5)';
      g.lineWidth = 5;
      g.setLineDash([34, 22]);
      roundRect(g, 26, 26, W - 52, H - 52, 34); g.stroke();
      g.setLineDash([]);
    });
    this.planeMat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false });
    this.plane = new THREE.Mesh(new THREE.PlaneGeometry(w, d), this.planeMat);
    this.plane.rotation.x = -Math.PI / 2;
    this.plane.position.y = 0.03;
    this.plane.renderOrder = 2;
    this.group.add(this.plane);

    // 채워지는 게이지
    const fillTex = canvasTexture(256, 256, (g, W, H) => {
      g.fillStyle = 'rgba(120, 226, 255, 0.9)';
      roundRect(g, 16, 16, W - 32, H - 32, 26); g.fill();
    });
    this.fillMat = new THREE.MeshBasicMaterial({ map: fillTex, transparent: true, opacity: 0, depthWrite: false });
    this.fill = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.92, d * 0.92), this.fillMat);
    this.fill.rotation.x = -Math.PI / 2;
    this.fill.position.y = 0.035;
    this.fill.renderOrder = 3;
    this.group.add(this.fill);

    // 네 모서리 말뚝 (한 번에 그리기)
    this.stakes = new THREE.Group();
    const corners = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
    const postInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.07, 0.09, 0.72, 5), lam('#a9743d'), 4);
    const capInst = new THREE.InstancedMesh(new THREE.SphereGeometry(0.1, 6, 5), lam('#f2f9ff'), 4);
    const dm = new THREE.Object3D();
    corners.forEach(([sx, sz], i) => {
      const px = sx * (w / 2 - 0.22);
      const pz = sz * (d / 2 - 0.22);
      dm.position.set(px, 0.36, pz);
      dm.rotation.set(0, 0, sx * 0.06);
      dm.scale.set(1, 1, 1);
      dm.updateMatrix();
      postInst.setMatrixAt(i, dm.matrix);
      dm.position.set(px, 0.74, pz);
      dm.rotation.set(0, 0, 0);
      dm.updateMatrix();
      capInst.setMatrixAt(i, dm.matrix);
    });
    this.stakes.add(postInst, capInst);
    this.group.add(this.stakes);

    // 요구 자원 간판 (항상 카메라를 봄) — 캔버스 하나를 계속 다시 그립니다 (텍스처를 새로 만들지 않음)
    this.signCanvas = document.createElement('canvas');
    this.signCanvas.width = 640;
    this.signCanvas.height = 320;
    this.signCtx = this.signCanvas.getContext('2d');
    this.signTex = new THREE.CanvasTexture(this.signCanvas);
    this.signTex.colorSpace = THREE.SRGBColorSpace;
    this.sign = new THREE.Sprite(new THREE.SpriteMaterial({
      map: this.signTex, transparent: true, depthTest: false,
    }));
    this.sign.scale.set(2.9, 1.45, 1);
    this.sign.position.set(0, 3.05, 0);
    this.sign.renderOrder = 22;
    this.group.add(this.sign);
    this.drawSign(0, false);
  }

  update(dt, t, paid, inside) {
    this.paid = paid || {};
    this.inside = inside;
    if (this.built) {
      this.plane.visible = false;
      this.fill.visible = false;
      this.stakes.visible = false;
      this.sign.visible = false;
      return;
    }
    this.plane.visible = true;
    this.sign.visible = true;
    this.stakes.visible = true;

    const cost = this.def.cost;
    const keys = Object.keys(cost);
    let need = 0, have = 0;
    for (const k of keys) { need += cost[k]; have += Math.min(cost[k], this.paid[k] || 0); }
    const ratio = need ? have / need : 0;

    this.fillMat.opacity = ratio * 0.5 + (inside ? 0.12 + Math.sin(t * 6) * 0.05 : 0);
    this.fill.scale.set(1, Math.max(0.001, 0.35 + ratio * 0.65), 1);
    this.planeMat.opacity = inside ? 1 : 0.82;

    const sig = `${ratio.toFixed(2)}|${inside}|${keys.map((k) => `${k}${this.paid[k] || 0}`).join(',')}|${t < 0.1}`;
    if (sig !== this._sig) {
      this._sig = sig;
      this.drawSign(ratio, inside);
    }
    this.sign.position.y = 3.05 + Math.sin(t * 1.6) * 0.06;
  }

  drawSign(ratio, inside) {
    const def = this.def;
    const g = this.signCtx;
    const W = 640, H = 320;
    {
      g.clearRect(0, 0, W, H);
      // 카드
      g.fillStyle = 'rgba(255, 255, 255, 0.94)';
      roundRect(g, 8, 8, W - 16, H - 16, 40); g.fill();
      g.lineWidth = 9;
      g.strokeStyle = inside ? '#37c6ef' : 'rgba(38, 70, 100, 0.28)';
      roundRect(g, 8, 8, W - 16, H - 16, 40); g.stroke();

      // 제목
      g.fillStyle = '#1b3550';
      g.font = '900 58px "Pretendard Variable", Pretendard, system-ui, sans-serif';
      g.textAlign = 'left'; g.textBaseline = 'middle';
      g.fillText(def.name, 44, 74);

      // 태그
      g.font = '800 30px "Pretendard Variable", Pretendard, system-ui, sans-serif';
      g.fillStyle = '#3f7fa8';
      g.textAlign = 'right';
      g.fillText(def.tag, W - 44, 74);

      // 자원 요구
      const keys = Object.keys(def.cost);
      let x = 44;
      const y = 158;
      keys.forEach((k, i) => {
        drawResIcon(g, k, x, y - 34, 68);
        const cur = this.paid[k] || 0;
        const full = cur >= def.cost[k];
        g.font = '900 44px "Pretendard Variable", Pretendard, system-ui, sans-serif';
        g.fillStyle = full ? '#2f9e5a' : '#3a5a75';
        g.textAlign = 'left';
        g.fillText(`${cur}/${def.cost[k]}`, x + 82, y);
        x += 82 + (def.cost[k] > 9 ? 104 : 84) + 18;
      });

      // 게이지
      const bx = 44, by = 208, bw = W - 88, bh = 34;
      g.fillStyle = 'rgba(57, 104, 138, 0.16)';
      roundRect(g, bx, by, bw, bh, 17); g.fill();
      g.fillStyle = ratio >= 1 ? '#4fd47c' : '#49c8f0';
      roundRect(g, bx, by, Math.max(10, bw * clamp(ratio, 0, 1)), bh, 17); g.fill();

      // 안내
      g.font = '800 30px "Pretendard Variable", Pretendard, system-ui, sans-serif';
      g.fillStyle = inside ? '#1c7fa8' : '#69839a';
      g.textAlign = 'center';
      const hint = inside
        ? (ratio >= 1 ? '완성 중…' : '자원을 넣는 중입니다 · 계속 서 계세요')
        : '이 위에 서면 자원이 자동으로 들어갑니다';
      g.fillText(hint, W / 2, 282);
    }
    this.signTex.needsUpdate = true;
  }
}

/* ── 완성된 건물들 ────────────────────────────────── */

function post(x, z, h = 1.4, r = 0.11) {
  const p = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.1, h, 6), lam('#a9743d'));
  p.position.set(x, h / 2, z);
  return p;
}

function snowCap(r, h, color = '#f6fbff') {
  return new THREE.Mesh(new THREE.ConeGeometry(r, h, 7), lam(color));
}

export function makeFurnace(level = 1) {
  const g = new THREE.Group();
  const base = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.45, 0.44, 9), lam('#94a6b8'));
  base.position.y = 0.22;
  g.add(base);
  const inner = new THREE.Mesh(new THREE.CylinderGeometry(1.02, 1.02, 0.16, 9), lam('#2f3841'));
  inner.position.y = 0.48;
  g.add(inner);

  // 장작
  for (let i = 0; i < 4; i++) {
    const log = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 1.1, 6), lam('#a9743d'));
    log.position.y = 0.55;
    log.rotation.z = Math.PI / 2;
    log.rotation.y = (i / 4) * Math.PI;
    g.add(log);
  }
  // 불꽃
  const fire = new THREE.Mesh(new THREE.ConeGeometry(0.62, 1.25, 7), new THREE.MeshBasicMaterial({
    color: '#ff9a3c', transparent: true, opacity: 0.92,
  }));
  fire.position.y = 1.16;
  g.add(fire);
  const fireCore = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.85, 6), new THREE.MeshBasicMaterial({ color: '#ffe07a' }));
  fireCore.position.y = 1.0;
  g.add(fireCore);

  // 돌
  const stone = new THREE.DodecahedronGeometry(0.34, 0);
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + 0.3;
    const s = new THREE.Mesh(stone, lam(i % 2 ? '#8fa1b3' : '#a6b6c6'));
    s.position.set(Math.cos(a) * 1.42, 0.32, Math.sin(a) * 1.42);
    s.scale.set(1, rnd(0.8, 1.2), 1);
    s.rotation.set(rnd(0, 2), rnd(0, 6), 0);
    g.add(s);
  }

  // 레벨이 오르면 돌벽이 높아집니다 (불이 보이도록 위는 열어 둡니다)
  if (level >= 2) {
    const wall = new THREE.Mesh(new THREE.CylinderGeometry(1.34, 1.44, 0.62, 9, 1, true), lam('#8b9daf'));
    wall.position.y = 0.78;
    g.add(wall);
    const capRing = new THREE.Mesh(new THREE.TorusGeometry(1.33, 0.11, 6, 9), lam('#f2f9ff'));
    capRing.rotation.x = Math.PI / 2;
    capRing.position.y = 1.08;
    g.add(capRing);
  }
  if (level >= 3) {
    const wall2 = new THREE.Mesh(new THREE.CylinderGeometry(1.16, 1.3, 0.5, 9, 1, true), lam('#7f92a5'));
    wall2.position.y = 1.32;
    g.add(wall2);
    const ring2 = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.09, 6, 9), lam('#eef7ff'));
    ring2.rotation.x = Math.PI / 2;
    ring2.position.y = 1.57;
    g.add(ring2);
    fire.scale.set(1.05, 1.35, 1.05);
    fireCore.scale.set(1.05, 1.3, 1.05);
  }

  // 깃발
  const flagPole = post(1.7, -1.2, 3.1, 0.05);
  g.add(flagPole);
  const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.45), new THREE.MeshBasicMaterial({
    color: '#4fc8ee', side: THREE.DoubleSide,
  }));
  flag.position.set(2.05, 2.95, -1.2);
  g.add(flag);

  const light = new THREE.PointLight('#ffb266', 2.4, 16, 2);
  light.position.set(0, 1.4, 0);
  g.add(light);

  const shadow = blobShadow(2.1, 0.5);
  g.add(shadow);

  g.userData = { fire, fireCore, light, flag, level };
  return g;
}

export function makeBench() {
  const g = new THREE.Group();
  // 작업대
  const top = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.14, 1.0), lam('#c08a4d'));
  top.position.set(0.2, 0.92, 0);
  g.add(top);
  for (const [x, z] of [[-0.75, -0.34], [1.15, -0.34], [-0.75, 0.34], [1.15, 0.34]]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.92, 0.14), lam('#9a6a36'));
    leg.position.set(0.2 + x, 0.46, z);
    g.add(leg);
  }
  // 의자
  const seat = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.12, 0.44), lam('#b07c43'));
  seat.position.set(-1.5, 0.5, 0.35);
  g.add(seat);
  const back = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.5, 0.1), lam('#b07c43'));
  back.position.set(-1.5, 0.78, 0.58);
  g.add(back);
  for (const x of [-0.6, 0.6]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.5, 0.1), lam('#8d5f2f'));
    leg.position.set(-1.5 + x, 0.25, 0.35);
    g.add(leg);
  }
  // 연장
  const axe = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.1, 0.22), lam('#c9d5e2'));
  axe.position.set(0.35, 1.04, 0.1);
  axe.rotation.y = 0.4;
  g.add(axe);
  const saw = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.05, 0.12), lam('#b9c6d4'));
  saw.position.set(0.9, 1.04, -0.2);
  saw.rotation.y = -0.2;
  g.add(saw);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 0.8, 9), lam('#9c6a35'));
  barrel.position.set(1.7, 0.4, 0.4);
  g.add(barrel);
  const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.045, 5, 10), lam('#6d4a24'));
  hoop.rotation.x = Math.PI / 2;
  hoop.position.set(1.7, 0.6, 0.4);
  g.add(hoop);
  // 표지판
  const signPost = post(-2.2, -0.9, 2.2, 0.08);
  g.add(signPost);
  const board = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 0.64), new THREE.MeshBasicMaterial({
    map: signTexture('작업대', { bg: '#28506d' }), side: THREE.DoubleSide,
  }));
  board.position.set(-2.2, 1.95, -0.9);
  board.rotation.y = 0.18;
  g.add(board);

  const shadow = blobShadow(2.3, 0.45);
  g.add(shadow);
  return g;
}

export function makeTent() {
  const g = new THREE.Group();
  const fabric = lam('#3f89c2');
  const snowMat = lam('#f5fbff');

  // A자 천막 본체 — 삼각형 단면을 길게 뽑은 기둥
  const W = 1.3, H = 1.42, L = 2.9;
  const shape = new THREE.Shape();
  shape.moveTo(-W, 0);
  shape.lineTo(W, 0);
  shape.lineTo(0, H);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: L, bevelEnabled: false });
  geo.translate(0, 0, -L / 2);
  geo.computeVertexNormals();
  const body = new THREE.Mesh(geo, fabric);
  g.add(body);

  // 눈 덮인 능선과 처마
  const ridge = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.14, L + 0.06), snowMat);
  ridge.position.y = H + 0.02;
  g.add(ridge);
  const slope = Math.atan2(H, W);
  for (const side of [-1, 1]) {
    const len = Math.hypot(W, H);
    const strip = new THREE.Mesh(new THREE.BoxGeometry(len * 0.46, 0.075, L * 0.9), snowMat);
    strip.position.set(side * W * 0.3, H * 0.7, 0);
    strip.rotation.z = -side * slope;
    g.add(strip);
    // 처마에 쌓인 눈
    const eave = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, L + 0.08), snowMat);
    eave.position.set(side * W, 0.1, 0);
    g.add(eave);
  }

  // 출입구 (앞쪽 삼각형)
  const doorShape = new THREE.Shape();
  doorShape.moveTo(-0.62, 0.02);
  doorShape.lineTo(0.62, 0.02);
  doorShape.lineTo(0, 1.06);
  doorShape.closePath();
  const door = new THREE.Mesh(new THREE.ShapeGeometry(doorShape), new THREE.MeshBasicMaterial({ color: '#1d4a70' }));
  door.position.z = L / 2 + 0.02;
  g.add(door);

  // 기둥 네 개
  for (const [x, z] of [[-W - 0.05, -L / 2 + 0.1], [W + 0.05, -L / 2 + 0.1], [-W - 0.05, L / 2 - 0.1], [W + 0.05, L / 2 - 0.1]]) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 1.2, 5), lam('#a9743d'));
    pole.position.set(x, 0.6, z);
    g.add(pole);
  }
  // 난로 연통
  const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.85, 6), lam('#7c8794'));
  pipe.position.set(0.66, 1.5, -0.55);
  g.add(pipe);
  // 바닥 매트·장작
  const mat0 = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.8), lam('#7c5a35'));
  mat0.rotation.x = -Math.PI / 2;
  mat0.position.set(0, 0.02, L / 2 + 0.65);
  g.add(mat0);
  for (let i = 0; i < 3; i++) {
    const log = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.9, 6), lam('#ad7a41'));
    log.rotation.z = Math.PI / 2;
    log.position.set(-W - 0.55 + i * 0.05, 0.13 + i * 0.22, 0.4 + (i % 2) * 0.2);
    g.add(log);
  }
  const shadow = blobShadow(2.1, 0.45);
  g.add(shadow);
  return g;
}

export function makeHunt() {
  const g = new THREE.Group();
  // 말린 고기 걸이
  const p1 = post(-1.2, 0, 2.2, 0.1);
  const p2 = post(1.2, 0, 2.2, 0.1);
  g.add(p1, p2);
  const bar = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.11, 0.11), lam('#a9743d'));
  bar.position.y = 2.05;
  g.add(bar);
  for (let i = 0; i < 3; i++) {
    const meat = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.5, 0.14), lam('#c8564f'));
    meat.position.set(-0.75 + i * 0.75, 1.6, 0);
    meat.rotation.z = 0.1;
    g.add(meat);
  }
  // 건조대
  const rack = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.1, 0.9), lam('#bd8a4c'));
  rack.position.set(0, 0.75, 1.2);
  g.add(rack);
  for (const x of [-0.75, 0.75]) {
    for (const z of [0.85, 1.55]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.75, 0.1), lam('#96652f'));
      leg.position.set(x, 0.37, 1.2 + (z - 1.2));
      g.add(leg);
    }
  }
  // 상자
  for (const [x, z, s] of [[1.6, 0.9, 0.62], [1.75, 0.2, 0.5]]) {
    const crate = new THREE.Mesh(new THREE.BoxGeometry(s, s, s), lam('#b07f45'));
    crate.position.set(x, s / 2, z);
    g.add(crate);
    const band = new THREE.Mesh(new THREE.BoxGeometry(s * 1.02, s * 0.1, s * 1.02), lam('#8a5d2c'));
    band.position.set(x, s * 0.72, z);
    g.add(band);
  }
  const board = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 0.64), new THREE.MeshBasicMaterial({
    map: signTexture('사냥터', { bg: '#6f4230' }), side: THREE.DoubleSide,
  }));
  board.position.set(0, 2.5, 0);
  g.add(board);
  const shadow = blobShadow(2.3, 0.45);
  g.add(shadow);
  return g;
}

export function makeMine() {
  const g = new THREE.Group();
  // 갱도 입구
  const frameMat = lam('#9a6a36');
  const l1 = new THREE.Mesh(new THREE.BoxGeometry(0.22, 2.0, 0.3), frameMat);
  l1.position.set(-1.05, 1.0, -0.5);
  const l2 = new THREE.Mesh(new THREE.BoxGeometry(0.22, 2.0, 0.3), frameMat);
  l2.position.set(1.05, 1.0, -0.5);
  const lintel = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.25, 0.34), frameMat);
  lintel.position.set(0, 2.05, -0.5);
  g.add(l1, l2, lintel);
  const hole = new THREE.Mesh(new THREE.CircleGeometry(0.95, 16), new THREE.MeshBasicMaterial({ color: '#1b2836' }));
  hole.position.set(0, 1.0, -0.63);
  g.add(hole);
  const rockPile = new THREE.Mesh(new THREE.ConeGeometry(1.5, 1.3, 7), lam('#93a5b6'));
  rockPile.position.set(1.5, 0.6, 0.9);
  g.add(rockPile);
  // 금맥
  for (let i = 0; i < 5; i++) {
    const nug = new THREE.Mesh(new THREE.DodecahedronGeometry(0.14, 0), new THREE.MeshBasicMaterial({ color: '#f5c93f' }));
    nug.position.set(1.1 + rnd(0, 0.9), rnd(0.25, 0.95), 0.5 + rnd(0, 0.7));
    g.add(nug);
  }
  // 광차
  const cart = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.5, 0.75), lam('#7e8c9a'));
  body.position.y = 0.42;
  cart.add(body);
  for (const [x, z] of [[-0.42, -0.3], [0.42, -0.3], [-0.42, 0.3], [0.42, 0.3]]) {
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.09, 8), lam('#4d5a67'));
    wheel.rotation.x = Math.PI / 2;
    wheel.position.set(x, 0.17, z);
    cart.add(wheel);
  }
  const ore = new THREE.Mesh(new THREE.DodecahedronGeometry(0.34, 0), lam('#a4b3c1'));
  ore.position.y = 0.72;
  cart.add(ore);
  cart.position.set(-1.3, 0, 0.9);
  cart.rotation.y = -0.3;
  g.add(cart);
  // 레일
  for (const x of [-1.9, -1.75]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.08, 0.08), lam('#6c7987'));
    rail.position.set(x + 0.2, 0.05, 0.9);
    g.add(rail);
  }
  const board = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 0.64), new THREE.MeshBasicMaterial({
    map: signTexture('금광', { bg: '#5c4a2c' }), side: THREE.DoubleSide,
  }));
  board.position.set(0, 2.65, -0.5);
  g.add(board);
  const shadow = blobShadow(2.4, 0.45);
  g.add(shadow);
  return g;
}

export function makeGate() {
  const g = new THREE.Group();
  const fenceMat = lam('#a9743d');
  const snowMat = lam('#f5fbff');
  // 양쪽 기둥
  for (const x of [-2.1, 2.1]) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.19, 2.5, 6), fenceMat);
    pole.position.set(x, 1.25, 0);
    g.add(pole);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.35, 6), snowMat);
    cap.position.set(x, 2.62, 0);
    g.add(cap);
  }
  // 윗들보
  const beam = new THREE.Mesh(new THREE.BoxGeometry(4.9, 0.2, 0.26), fenceMat);
  beam.position.y = 2.3;
  g.add(beam);
  const beamSnow = new THREE.Mesh(new THREE.BoxGeometry(5.0, 0.09, 0.32), snowMat);
  beamSnow.position.y = 2.44;
  g.add(beamSnow);
  // 문짝
  for (const sx of [-1, 1]) {
    const panel = new THREE.Group();
    for (let i = 0; i < 3; i++) {
      const plank = new THREE.Mesh(new THREE.BoxGeometry(0.62, 1.9, 0.12), fenceMat);
      plank.position.set(sx * (0.38 + i * 0.63), 0.95, 0.1);
      plank.rotation.z = sx * 0.02;
      panel.add(plank);
    }
    const cross = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.14, 0.1), lam('#8a5c2d'));
    cross.position.set(sx * 1.32, 1.2, 0.19);
    cross.rotation.z = -sx * 0.32;
    panel.add(cross);
    g.add(panel);
  }
  // 양옆 목책
  for (const side of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      const x = side * (2.7 + i * 1.15);
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 1.5, 5), fenceMat);
      p.position.set(x, 0.75, 0);
      g.add(p);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.26, 5), snowMat);
      cap.position.set(x, 1.6, 0);
      g.add(cap);
      if (i < 3) {
        for (const y of [0.5, 1.05]) {
          const rail = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.1, 0.1), lam('#8f6230'));
          rail.position.set(x + side * 0.58, y, 0);
          g.add(rail);
        }
      }
    }
  }
  const shadow = blobShadow(3.2, 0.4);
  g.add(shadow);
  return g;
}

export function makeBuildingMesh(id, level = 1) {
  switch (id) {
    case 'furnace': return makeFurnace(level);
    case 'bench': return makeBench();
    case 'tent': return makeTent();
    case 'hunt': return makeHunt();
    case 'mine': return makeMine();
    case 'gate': return makeGate();
    case 'drill': return makeDrill();
    case 'pipe': return makePipe();
    case 'boiler': return makeBoiler();
    case 'generator': return makeGenerator();
    case 'rail': return makeRail();
    case 'fuel': return makeFuelDepot();
    default: return new THREE.Group();
  }
}

/* ── 채집 대상 ────────────────────────────────────── */

export function makeOre() {
  const g = new THREE.Group();
  const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.8, 0), lam('#96a8b9'));
  rock.position.y = 0.55;
  rock.scale.set(1, 0.85, 1);
  rock.rotation.set(0.3, rnd(0, 6), 0.1);
  g.add(rock);
  const rock2 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.5, 0), lam('#a8b8c7'));
  rock2.position.set(0.55, 0.35, 0.35);
  g.add(rock2);
  const nuggets = [];
  for (let i = 0; i < 4; i++) {
    const n = new THREE.Mesh(new THREE.DodecahedronGeometry(0.16, 0), new THREE.MeshBasicMaterial({ color: '#f7cc45' }));
    n.position.set(rnd(-0.5, 0.6), rnd(0.45, 1.0), rnd(-0.4, 0.6));
    g.add(n);
    nuggets.push(n);
  }
  const cap = new THREE.Mesh(new THREE.DodecahedronGeometry(0.45, 0), lam('#f4fbff'));
  cap.position.set(-0.3, 1.0, -0.1);
  cap.scale.set(1, 0.35, 1);
  g.add(cap);
  const shadow = blobShadow(1.0, 0.5);
  g.add(shadow);
  g.userData = { nuggets };
  return g;
}

export function makeCrate() {
  const g = new THREE.Group();
  const s = 0.95;
  const body = new THREE.Mesh(new THREE.BoxGeometry(s, s * 0.8, s), lam('#c08a4d'));
  body.position.y = s * 0.4;
  g.add(body);
  const lid = new THREE.Mesh(new THREE.BoxGeometry(s * 1.04, 0.12, s * 1.04), lam('#a1713a'));
  lid.position.y = s * 0.82;
  g.add(lid);
  for (const y of [0.22, 0.6]) {
    const band = new THREE.Mesh(new THREE.BoxGeometry(s * 1.03, 0.1, s * 1.03), lam('#8a5d2c'));
    band.position.y = y;
    g.add(band);
  }
  const mark = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.4), new THREE.MeshBasicMaterial({
    color: '#e9f4ff', transparent: true, opacity: 0.9,
  }));
  mark.position.set(0, 0.4, s / 2 + 0.01);
  g.add(mark);
  const shadow = blobShadow(0.85, 0.5);
  g.add(shadow);
  return g;
}

export function makeBoar() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.6, 0.66), lam('#6b5241'));
  body.position.y = 0.62;
  g.add(body);
  const hump = new THREE.Mesh(new THREE.SphereGeometry(0.42, 8, 6), lam('#5d4738'));
  hump.position.set(-0.2, 0.86, 0);
  hump.scale.set(1, 0.7, 0.85);
  g.add(hump);
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.46, 0.5), lam('#75604c'));
  head.position.set(0.7, 0.66, 0);
  g.add(head);
  const snout = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.2, 0.26), lam('#c39a86'));
  snout.position.set(0.95, 0.56, 0);
  g.add(snout);
  for (const z of [-0.16, 0.16]) {
    const tusk = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.24, 5), lam('#f2efe6'));
    tusk.position.set(0.93, 0.72, z * 1.4);
    tusk.rotation.z = -0.9;
    g.add(tusk);
  }
  const earL = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.22, 4), lam('#5d4738'));
  earL.position.set(0.62, 0.94, -0.2);
  g.add(earL);
  const earR = earL.clone();
  earR.position.z = 0.2;
  g.add(earR);
  const legs = [];
  for (const [x, z] of [[-0.38, -0.24], [-0.38, 0.24], [0.38, -0.24], [0.38, 0.24]]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.42, 0.16), lam('#4f3b2e'));
    leg.position.set(x, 0.21, z);
    g.add(leg);
    legs.push(leg);
  }
  const shadow = blobShadow(0.9, 0.55);
  g.add(shadow);
  g.userData = { legs };
  return g;
}

/** 화로 연기 */
export class Smoke {
  constructor(scene, cap = 10) {
    this.pool = [];
    this.items = [];
    const tex = canvasTexture(64, 64, (g, w, h) => {
      const grd = g.createRadialGradient(w / 2, h / 2, 1, w / 2, h / 2, w / 2);
      grd.addColorStop(0, 'rgba(232, 242, 250, 0.85)');
      grd.addColorStop(1, 'rgba(232, 242, 250, 0)');
      g.fillStyle = grd; g.fillRect(0, 0, w, h);
    });
    for (let i = 0; i < cap; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, opacity: 0, depthWrite: false }));
      sp.visible = false;
      scene.add(sp);
      this.pool.push(sp);
    }
  }

  emit(pos) {
    const sp = this.pool.pop();
    if (!sp) return;
    sp.position.copy(pos);
    sp.visible = true;
    sp.material.opacity = 0.5;
    sp.scale.setScalar(0.6);
    this.items.push({ sp, life: 2.4, max: 2.4, vy: 1.2 });
  }

  update(dt) {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.life -= dt;
      it.sp.position.y += it.vy * dt;
      it.sp.position.x += dt * 0.35;
      it.sp.scale.setScalar(0.6 + (1 - it.life / it.max) * 2.2);
      it.sp.material.opacity = Math.max(0, (it.life / it.max) * 0.45);
      if (it.life <= 0) {
        it.sp.visible = false;
        this.items.splice(i, 1);
        this.pool.push(it.sp);
      }
    }
  }
}

/* ── 시나리오 2·3 건물 ─────────────────────────────── */

export function makeDrill() {
  const g = new THREE.Group();
  // 받침대
  const base = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.3, 2.0), lam('#7c8794'));
  base.position.y = 0.15;
  g.add(base);
  // 굴착 기둥 네 개 (삼각대)
  for (const [x, z] of [[-1.0, -0.7], [1.0, -0.7], [0, 0.85]]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 2.5, 6), lam('#a9743d'));
    leg.position.set(x, 1.35, z);
    leg.rotation.z = x * 0.16;
    leg.rotation.x = -z * 0.12;
    g.add(leg);
  }
  const crown = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.22, 0.5), lam('#8a5c2d'));
  crown.position.y = 2.5;
  g.add(crown);
  // 드릴 비트
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 1.5, 6), lam('#c6d3e0'));
  shaft.position.y = 1.6;
  g.add(shaft);
  const bit = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.6, 7), lam('#e5eef7'));
  bit.position.y = 0.75;
  bit.rotation.x = Math.PI;
  g.add(bit);
  // 석탄 더미
  for (let i = 0; i < 7; i++) {
    const c = new THREE.Mesh(new THREE.DodecahedronGeometry(rnd(0.16, 0.3), 0), lam(i % 2 ? '#3d4652' : '#2c343e'));
    c.position.set(rnd(-1.0, 1.0), 0.3 + rnd(0, 0.25), rnd(-0.9, 0.5));
    c.rotation.set(rnd(0, 3), rnd(0, 3), 0);
    g.add(c);
  }
  const lamp = new THREE.PointLight('#8fd7ff', 1.1, 9, 2);
  lamp.position.set(0, 2.1, 0);
  g.add(lamp);
  g.add(blobShadow(2.0, 0.45));
  g.userData = { bit };
  return g;
}

export function makePipe() {
  const g = new THREE.Group();
  // 지면 위 난방 파이프 (ㄷ자로 기지를 감싸는 느낌)
  const pipeMat = lam('#b9c9d8');
  const insul = lam('#e6a23c');
  const seg = (x1, z1, x2, z2, y = 0.55) => {
    const dx = x2 - x1, dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, len, 8), pipeMat);
    m.position.set((x1 + x2) / 2, y, (z1 + z2) / 2);
    m.rotation.z = Math.PI / 2;
    m.rotation.y = -Math.atan2(dz, dx);
    g.add(m);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.16, 8), insul);
    band.position.set((x1 + x2) / 2, y, (z1 + z2) / 2);
    band.rotation.copy(m.rotation);
    g.add(band);
    return m;
  };
  seg(-1.7, -1.0, 1.7, -1.0);
  seg(-1.7, -1.0, -1.7, 1.1);
  seg(1.7, -1.0, 1.7, 1.1);
  seg(-1.7, 1.1, 1.7, 1.1);
  // 받침 나무
  for (const [x, z] of [[-1.7, -1.0], [1.7, -1.0], [-1.7, 1.1], [1.7, 1.1]]) {
    const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.55, 5), lam('#8a5c2d'));
    stand.position.set(x, 0.27, z);
    g.add(stand);
  }
  // 압력 게이지
  const gaugePost = post(0, 1.7, 1.5, 0.06);
  g.add(gaugePost);
  const gauge = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.1, 12), lam('#e9f2fa'));
  gauge.position.set(0, 1.65, 1.7);
  gauge.rotation.x = Math.PI / 2;
  g.add(gauge);
  // 김
  const steam = new THREE.Mesh(new THREE.SphereGeometry(0.28, 8, 6), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.5 }));
  steam.position.set(0, 1.1, -1.05);
  g.add(steam);
  g.add(blobShadow(2.2, 0.4));
  g.userData = { steam };
  return g;
}

export function makeBoiler() {
  const g = new THREE.Group();
  const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.95, 1.9, 12), lam('#8d6b4a'));
  tank.position.y = 1.15;
  g.add(tank);
  const top = new THREE.Mesh(new THREE.SphereGeometry(0.85, 12, 8), lam('#a37d56'));
  top.position.y = 2.05;
  top.scale.set(1, 0.55, 1);
  g.add(top);
  for (const y of [0.7, 1.35, 1.9]) {
    const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.88, 0.06, 6, 14), lam('#5f442c'));
    hoop.rotation.x = Math.PI / 2;
    hoop.position.y = y;
    g.add(hoop);
  }
  // 굴뚝
  const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 1.2, 8), lam('#6f7681'));
  stack.position.set(0.5, 2.7, -0.2);
  g.add(stack);
  // 문 (불꽃)
  const door = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.55, 0.06), new THREE.MeshBasicMaterial({ color: '#ffab4d' }));
  door.position.set(0, 0.62, 0.92);
  g.add(door);
  // 석탄 통
  const bin = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.36, 0.6, 8), lam('#5a6673'));
  bin.position.set(-1.4, 0.3, 0.4);
  g.add(bin);
  const light = new THREE.PointLight('#ffb060', 1.6, 11, 2);
  light.position.set(0, 1.2, 1.1);
  g.add(light);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.56), new THREE.MeshBasicMaterial({ map: signTexture('보일러', { bg: '#7a4a22' }), side: THREE.DoubleSide }));
  sign.position.set(0, 1.5, 1.35);
  g.add(sign);
  g.add(blobShadow(1.9, 0.45));
  g.userData = { light, door };
  return g;
}

export function makeGenerator() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.1, 1.5), lam('#4f6272'));
  body.position.y = 0.85;
  g.add(body);
  const lid = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.14, 1.6), lam('#5f7484'));
  lid.position.y = 1.45;
  g.add(lid);
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.22, 0.16, 1.52), new THREE.MeshBasicMaterial({ color: '#ffd34d' }));
  stripe.position.y = 1.0;
  g.add(stripe);
  // 발전 코일
  for (let i = 0; i < 3; i++) {
    const coil = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.07, 6, 12), lam('#c8a24a'));
    coil.position.set(-0.6 + i * 0.6, 1.62, 0);
    coil.rotation.x = Math.PI / 2;
    g.add(coil);
  }
  // 전선 기둥 + 전구
  const pole = post(1.5, -0.5, 2.6, 0.07);
  g.add(pole);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 8), new THREE.MeshBasicMaterial({ color: '#fff1b8' }));
  bulb.position.set(1.5, 2.6, -0.5);
  g.add(bulb);
  const light = new THREE.PointLight('#ffe9a8', 2.2, 13, 2);
  light.position.set(1.5, 2.5, -0.5);
  g.add(light);
  g.add(blobShadow(1.8, 0.45));
  g.userData = { light, bulb };
  return g;
}

export function makeRail() {
  const g = new THREE.Group();
  // 침목 + 레일 두 줄
  for (let i = 0; i < 6; i++) {
    const sleeper = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.12, 1.9), lam('#8a5c2d'));
    sleeper.position.set(-1.55 + i * 0.62, 0.1, 0);
    g.add(sleeper);
  }
  for (const z of [-0.62, 0.62]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.16, 0.16), lam('#c6d3e0'));
    rail.position.set(0, 0.24, z);
    g.add(rail);
    const shine = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.05, 0.06), new THREE.MeshBasicMaterial({ color: '#eef7ff' }));
    shine.position.set(0, 0.33, z);
    g.add(shine);
  }
  // 신호등
  const pole = post(1.6, 1.2, 2.4, 0.07);
  g.add(pole);
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.5, 0.24), lam('#2f3a44'));
  head.position.set(1.6, 2.4, 1.2);
  g.add(head);
  const lamp = new THREE.Mesh(new THREE.CircleGeometry(0.12, 10), new THREE.MeshBasicMaterial({ color: '#59f07a' }));
  lamp.position.set(1.6, 2.5, 1.33);
  g.add(lamp);
  // 공구 상자
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.34, 0.4), lam('#a1713a'));
  box.position.set(-1.4, 0.28, 0.9);
  g.add(box);
  g.add(blobShadow(2.0, 0.4));
  g.userData = { lamp };
  return g;
}

export function makeFuelDepot() {
  const g = new THREE.Group();
  // 석탄 저장고
  const bunker = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.2, 1.6), lam('#6b7280'));
  bunker.position.set(-0.4, 0.75, 0);
  g.add(bunker);
  const open = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.5, 1.62), lam('#3a434e'));
  open.position.set(-0.4, 1.2, 0);
  g.add(open);
  for (let i = 0; i < 6; i++) {
    const c = new THREE.Mesh(new THREE.DodecahedronGeometry(rnd(0.13, 0.22), 0), lam(i % 2 ? '#333c46' : '#252c34'));
    c.position.set(-0.4 + rnd(-0.6, 0.6), 1.3 + rnd(0, 0.2), rnd(-0.5, 0.5));
    g.add(c);
  }
  // 급유 호스
  const hose = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.1, 6, 14, Math.PI), lam('#2f3a44'));
  hose.position.set(1.1, 0.7, 0.3);
  hose.rotation.y = Math.PI / 2;
  g.add(hose);
  const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 0.7, 6), lam('#c8a24a'));
  nozzle.position.set(1.6, 1.05, 0.3);
  nozzle.rotation.z = 0.4;
  g.add(nozzle);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.6), new THREE.MeshBasicMaterial({ map: signTexture('열차 연료', { bg: '#a1531f' }), side: THREE.DoubleSide }));
  sign.position.set(-0.4, 1.95, 0);
  g.add(sign);
  g.add(blobShadow(1.8, 0.45));
  return g;
}

/** 석탄 광맥 (캐면 석탄) */
export function makeCoalOre() {
  const g = new THREE.Group();
  const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.86, 0), lam('#5b6674'));
  rock.position.y = 0.55;
  rock.scale.set(1, 0.8, 1);
  rock.rotation.set(0.2, rnd(0, 6), 0.1);
  g.add(rock);
  const rock2 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.5, 0), lam('#6d7887'));
  rock2.position.set(0.62, 0.34, 0.28);
  g.add(rock2);
  for (let i = 0; i < 5; i++) {
    const c = new THREE.Mesh(new THREE.DodecahedronGeometry(0.17, 0), new THREE.MeshBasicMaterial({ color: i % 2 ? '#20262e' : '#313a45' }));
    c.position.set(rnd(-0.55, 0.65), rnd(0.5, 1.0), rnd(-0.5, 0.6));
    g.add(c);
  }
  const cap = new THREE.Mesh(new THREE.DodecahedronGeometry(0.4, 0), lam('#f2f9ff'));
  cap.position.set(-0.3, 1.0, -0.15);
  cap.scale.set(1, 0.32, 1);
  g.add(cap);
  g.add(blobShadow(1.0, 0.5));
  return g;
}

/** 늑대 */
export function makeWolf() {
  const g = new THREE.Group();
  const fur = lam('#5c6470');
  const dark = lam('#3f4650');
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.44, 0.44), fur);
  body.position.y = 0.56;
  g.add(body);
  const chest = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.4, 0.42), dark);
  chest.position.set(0.42, 0.56, 0);
  g.add(chest);
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.34, 0.34), fur);
  head.position.set(0.66, 0.76, 0);
  g.add(head);
  const snout = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.18, 0.2), dark);
  snout.position.set(0.92, 0.68, 0);
  g.add(snout);
  for (const z of [-0.1, 0.1]) {
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.18, 4), dark);
    ear.position.set(0.62, 0.98, z);
    g.add(ear);
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.035, 6, 5), new THREE.MeshBasicMaterial({ color: '#ffd34d' }));
    eye.position.set(0.82, 0.82, z * 1.6);
    g.add(eye);
  }
  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.7, 5), dark);
  tail.position.set(-0.62, 0.62, 0);
  tail.rotation.z = 0.7;
  g.add(tail);
  const legs = [];
  for (const [x, z] of [[-0.32, -0.16], [-0.32, 0.16], [0.32, -0.16], [0.32, 0.16]]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.4, 0.13), dark);
    leg.position.set(x, 0.2, z);
    g.add(leg);
    legs.push(leg);
  }
  g.add(blobShadow(0.8, 0.5));
  g.userData = { legs, tail };
  return g;
}

/** 쓰러진 조난자 (구조 이벤트) */
export function makeRescue() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.36, 0.5), lam('#d8552f'));
  body.position.set(0, 0.2, 0);
  g.add(body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.19, 10, 8), lam('#f0c6a0'));
  head.position.set(0.58, 0.28, 0);
  g.add(head);
  const hood = new THREE.Mesh(new THREE.SphereGeometry(0.21, 10, 8), lam('#f4fbff'));
  hood.position.set(0.58, 0.3, 0);
  hood.scale.set(1, 0.7, 1);
  g.add(hood);
  const legs = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.2, 0.4), lam('#2b4460'));
  legs.position.set(-0.7, 0.14, 0);
  g.add(legs);
  // 신호 깃발
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.9, 5), lam('#a9743d'));
  pole.position.set(-0.5, 0.95, -0.5);
  g.add(pole);
  const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.42), new THREE.MeshBasicMaterial({ color: '#ff5f52', side: THREE.DoubleSide }));
  flag.position.set(-0.16, 1.72, -0.5);
  g.add(flag);
  const ring = new THREE.Mesh(new THREE.RingGeometry(1.0, 1.18, 30), new THREE.MeshBasicMaterial({ color: '#ff8f7a', transparent: true, opacity: 0.55, depthWrite: false }));
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.04;
  g.add(ring);
  g.add(blobShadow(1.0, 0.5));
  g.userData = { flag, ring };
  return g;
}

/** 낙하산이 달린 보급 상자 */
export function makeSupplyDrop() {
  const g = makeCrate();
  const chute = new THREE.Group();
  const canopy = new THREE.Mesh(new THREE.SphereGeometry(1.05, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshLambertMaterial({ color: '#ffffff', side: THREE.DoubleSide }));
  canopy.position.y = 2.5;
  chute.add(canopy);
  const stripe = new THREE.Mesh(new THREE.SphereGeometry(1.07, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2.2), new THREE.MeshLambertMaterial({ color: '#ffcf4d', side: THREE.DoubleSide, transparent: true, opacity: 0.92 }));
  stripe.position.y = 2.5;
  chute.add(stripe);
  for (const [x, z] of [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]]) {
    const line = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 1.9, 4), new THREE.MeshBasicMaterial({ color: '#dfe9f3' }));
    line.position.set(x * 0.75, 1.6, z * 0.75);
    line.rotation.z = x * 0.28;
    line.rotation.x = -z * 0.28;
    chute.add(line);
  }
  g.add(chute);
  g.userData.chute = chute;
  return g;
}
