import * as THREE from 'three';
import { blobShadow, canvasTexture } from './util.js';

const PALETTES = {
  hero: { coat: '#2f83cf', coatDark: '#1f5d9a', fur: '#f4fbff', pants: '#233c58', boots: '#2b3442', mitt: '#e9a63c', pack: '#b9793f' },
  friend: { coat: '#57a0d8', coatDark: '#3574ad', fur: '#f4fbff', pants: '#2b4460', boots: '#2b3442', mitt: '#e9dcc0', pack: '#a9733f' },
};

const mat = (color, opts = {}) => new THREE.MeshLambertMaterial({ color, flatShading: true, ...opts });

function box(w, h, d, color, opts) {
  return new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color, opts));
}

/** 파란 파카를 입은 생존자 모델. rig 에 애니메이션에 필요한 부품을 담아 돌려줍니다. */
export function makeCharacter({ kind = 'hero' } = {}) {
  const P = kind === 'hero' ? PALETTES.hero : PALETTES.friend;
  const group = new THREE.Group();
  const root = new THREE.Group();
  group.add(root);

  const shadow = blobShadow(0.66, 0.8);
  group.add(shadow);

  /* 다리 */
  const legL = new THREE.Group();
  const legR = new THREE.Group();
  for (const [leg, x] of [[legL, -0.15], [legR, 0.15]]) {
    leg.position.set(x, 0.46, 0);
    const pants = box(0.19, 0.38, 0.21, P.pants);
    pants.position.y = -0.18;
    leg.add(pants);
    const boot = box(0.22, 0.16, 0.29, P.boots);
    boot.position.set(0, -0.39, 0.04);
    leg.add(boot);
    root.add(leg);
  }

  /* 몸통(파카) */
  const torso = new THREE.Group();
  torso.position.y = 0.46;
  const coat = box(0.72, 0.72, 0.46, P.coat);
  coat.position.y = 0.38;
  torso.add(coat);
  const skirt = box(0.78, 0.3, 0.54, P.coatDark);
  skirt.position.y = 0.0;
  torso.add(skirt);
  const shoulders = box(0.74, 0.18, 0.5, P.coat);
  shoulders.position.y = 0.71;
  torso.add(shoulders);
  const belt = box(0.72, 0.1, 0.5, '#f0b23e');
  belt.position.y = 0.16;
  torso.add(belt);
  const buckle = box(0.14, 0.12, 0.03, '#ffd777');
  buckle.position.set(0, 0.16, 0.26);
  torso.add(buckle);
  const zipper = box(0.06, 0.56, 0.03, '#e4eef7');
  zipper.position.set(0, 0.44, 0.235);
  torso.add(zipper);
  const pocket = box(0.2, 0.13, 0.03, P.coatDark);
  pocket.position.set(0.18, 0.32, 0.235);
  torso.add(pocket);

  /* 가방 */
  const pack = box(0.44, 0.42, 0.22, P.pack);
  pack.position.set(0, 0.45, -0.33);
  torso.add(pack);
  const packTop = box(0.46, 0.12, 0.24, '#8d5a2c');
  packTop.position.set(0, 0.67, -0.33);
  torso.add(packTop);
  for (const x of [-0.2, 0.2]) {
    const strap = box(0.055, 0.46, 0.04, '#7b4a22');
    strap.position.set(x, 0.5, 0.245);
    strap.rotation.z = x * 0.35;
    torso.add(strap);
  }

  root.add(torso);

  /* 머리 (털 후드 + 얼굴) */
  const head = new THREE.Group();
  head.position.set(0, 1.42, 0.09);
  const hood = new THREE.Mesh(new THREE.SphereGeometry(0.245, 14, 12), mat(P.fur));
  hood.scale.set(1, 1.02, 0.94);
  hood.position.z = -0.04;
  head.add(hood);
  // 털 테두리
  const trim = new THREE.Mesh(new THREE.TorusGeometry(0.175, 0.055, 8, 18), mat('#ffffff'));
  trim.position.set(0, -0.012, 0.14);
  head.add(trim);
  const face = new THREE.Mesh(new THREE.SphereGeometry(0.168, 12, 10), mat('#f3c9a2'));
  face.position.set(0, -0.01, 0.105);
  face.scale.set(1, 1, 0.72);
  head.add(face);
  for (const x of [-0.062, 0.062]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.025, 8, 6), mat('#26303c'));
    eye.position.set(x, 0.028, 0.232);
    head.add(eye);
    const shine = new THREE.Mesh(new THREE.SphereGeometry(0.011, 6, 5), new THREE.MeshBasicMaterial({ color: '#ffffff' }));
    shine.position.set(x + 0.008, 0.04, 0.248);
    head.add(shine);
  }
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.032, 0.06, 6), mat('#e2a882'));
  nose.position.set(0, -0.042, 0.252);
  nose.rotation.x = Math.PI / 2;
  head.add(nose);
  for (const x of [-0.1, 0.1]) {
    const cheek = new THREE.Mesh(new THREE.SphereGeometry(0.038, 8, 6), mat('#f0a08c'));
    cheek.position.set(x, -0.042, 0.205);
    cheek.scale.set(1, 0.7, 0.35);
    head.add(cheek);
  }
  root.add(head);

  /* 팔 */
  const armL = new THREE.Group();
  const armR = new THREE.Group();
  armL.position.set(-0.4, 1.12, 0);
  armR.position.set(0.4, 1.12, 0);
  for (const [arm, sx] of [[armL, -1], [armR, 1]]) {
    const sleeve = box(0.15, 0.38, 0.18, P.coat);
    sleeve.position.y = -0.17;
    arm.add(sleeve);
    const cuff = box(0.17, 0.1, 0.2, P.coatDark);
    cuff.position.y = -0.35;
    arm.add(cuff);
    const mitt = new THREE.Mesh(new THREE.SphereGeometry(0.088, 8, 7), mat(P.mitt));
    mitt.position.y = -0.43;
    arm.add(mitt);
    arm.rotation.z = sx * -0.08;
    root.add(arm);
  }

  /* 도끼 (오른손) */
  const axe = new THREE.Group();
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.052, 0.82, 6), mat('#a9743d'));
  handle.position.y = 0.24;
  axe.add(handle);
  const headSteel = box(0.26, 0.15, 0.1, '#c6d3e0');
  headSteel.position.set(0.1, 0.58, 0);
  axe.add(headSteel);
  const blade = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.11, 8, 1, false, 0, Math.PI), mat('#eef4fb'));
  blade.rotation.z = Math.PI / 2;
  blade.rotation.x = Math.PI / 2;
  blade.position.set(0.235, 0.58, 0);
  blade.scale.set(1, 1, 0.4);
  axe.add(blade);
  axe.position.set(0.02, -0.42, 0.05);
  axe.rotation.set(-0.45, 0.1, -0.12);
  armR.add(axe);

  /* 발밑 하늘색 링 + 방향 화살표 */
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.54, 0.66, 44),
    new THREE.MeshBasicMaterial({ color: '#5de2ff', transparent: true, opacity: 0.6, depthWrite: false }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.05;
  ring.renderOrder = 4;
  group.add(ring);

  const ringInner = new THREE.Mesh(
    new THREE.RingGeometry(0.36, 0.41, 36),
    new THREE.MeshBasicMaterial({ color: '#b8f6ff', transparent: true, opacity: 0.3, depthWrite: false }),
  );
  ringInner.rotation.x = -Math.PI / 2;
  ringInner.position.y = 0.05;
  group.add(ringInner);

  const arrow = new THREE.Mesh(
    new THREE.ConeGeometry(0.19, 0.44, 3),
    new THREE.MeshBasicMaterial({ color: '#7ff0ff', transparent: true, opacity: 0.9, depthWrite: false }),
  );
  arrow.rotation.x = Math.PI / 2;
  arrow.position.set(0, 0.06, 0.8);
  arrow.renderOrder = 4;
  group.add(arrow);

  const rig = {
    group, root, torso, head, legL, legR, armL, armR, axe, ring, ringInner, arrow,
    shadow, phase: 0, chop: -1, kind,
  };
  if (kind !== 'hero') {
    ring.visible = false; ringInner.visible = false; arrow.visible = false;
  }
  return rig;
}

/** 걷기·도끼질 애니메이션 */
export function animateRig(rig, dt, { moveAmt = 0, t = 0, chop = -1, carrying = false } = {}) {
  rig.phase += dt * (2.2 + moveAmt * 8.4);
  const ph = rig.phase;
  const sw = Math.sin(ph);
  const sway = Math.sin(ph * 2);

  if (moveAmt > 0.02) {
    rig.legL.rotation.x = sw * 0.6 * moveAmt;
    rig.legR.rotation.x = -sw * 0.6 * moveAmt;
    rig.armL.rotation.x = -sw * 0.48 * moveAmt;
    rig.root.position.y = Math.abs(sway) * 0.05 * moveAmt;
    rig.root.rotation.y = sw * 0.05 * moveAmt;
  } else {
    rig.legL.rotation.x *= 0.86;
    rig.legR.rotation.x *= 0.86;
    rig.armL.rotation.x *= 0.9;
    rig.root.position.y = Math.sin(t * 2.1) * 0.014;
    rig.root.rotation.y *= 0.9;
  }
  rig.head.rotation.x = Math.sin(t * 1.4) * 0.03;

  let armR = -0.3;
  let lean = 0;
  if (chop >= 0) {
    const up = Math.min(1, chop / 0.55);
    const down = Math.max(0, (chop - 0.55) / 0.45);
    armR = -0.3 - up * 1.9 + down * 2.7;
    lean = -up * 0.1 + down * 0.26;
    rig.legL.rotation.x = -0.12 * down;
    rig.legR.rotation.x = 0.1 * down;
  }
  rig.torso.rotation.x += (lean - rig.torso.rotation.x) * Math.min(1, dt * 14);
  rig.armR.rotation.x += (armR - rig.armR.rotation.x) * Math.min(1, dt * 18);

  if (carrying) {
    rig.armL.rotation.x = -1.3;
    rig.armR.rotation.x = -1.15;
  }

  const pulse = 1 + Math.sin(t * 3.2) * 0.045;
  rig.ring.scale.setScalar(pulse);
  rig.ring.material.opacity = 0.48 + Math.sin(t * 3.2) * 0.1;
  rig.arrow.material.opacity = 0.7 + Math.sin(t * 5) * 0.2;
  rig.shadow.material.opacity = 0.72 - rig.root.position.y * 2;
}

/** 동료가 들고 다니는 통나무 */
export function makeCarryLog() {
  const g = new THREE.Group();
  const log = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.8, 7), mat('#b9803f'));
  log.rotation.z = Math.PI / 2;
  g.add(log);
  const end = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.02, 7), mat('#e0b07a'));
  end.rotation.z = Math.PI / 2;
  end.position.x = 0.4;
  g.add(end);
  g.position.set(0, 1.15, 0.36);
  return g;
}

/** 이름표(동료 표시) */
export function makeTag(text) {
  const tex = canvasTexture(256, 96, (g, w, h) => {
    g.fillStyle = 'rgba(24, 48, 72, 0.82)';
    g.beginPath();
    const r = 24;
    g.moveTo(r, 8); g.lineTo(w - r, 8); g.quadraticCurveTo(w - 8, 8, w - 8, 8 + r);
    g.lineTo(w - 8, h - 8 - r); g.quadraticCurveTo(w - 8, h - 8, w - 8 - r, h - 8);
    g.lineTo(r, h - 8); g.quadraticCurveTo(8, h - 8, 8, h - 8 - r);
    g.lineTo(8, 8 + r); g.quadraticCurveTo(8, 8, 8 + r, 8);
    g.fill();
    g.fillStyle = '#dff4ff';
    g.font = '800 44px "Pretendard Variable", Pretendard, system-ui, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, w / 2, h / 2 + 2);
  });
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
  sp.scale.set(1.6, 0.6, 1);
  sp.position.y = 2.25;
  sp.renderOrder = 25;
  return sp;
}
