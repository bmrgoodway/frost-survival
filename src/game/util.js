import * as THREE from 'three';

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const damp = (a, b, lambda, dt) => lerp(a, b, 1 - Math.exp(-lambda * dt));
export const rnd = (a = 0, b = 1) => a + Math.random() * (b - a);
export const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

export const easeOutBack = (t) => {
  const c1 = 1.70158, c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
};
export const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);

const FONT = '"Pretendard Variable", Pretendard, system-ui, -apple-system, "Apple SD Gothic Neo", sans-serif';

export function roundRect(g, x, y, w, h, r) {
  const rr = Math.min(r, h / 2, w / 2);
  g.beginPath();
  g.moveTo(x + rr, y);
  g.lineTo(x + w - rr, y);
  g.quadraticCurveTo(x + w, y, x + w, y + rr);
  g.lineTo(x + w, y + h - rr);
  g.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  g.lineTo(x + rr, y + h);
  g.quadraticCurveTo(x, y + h, x, y + h - rr);
  g.lineTo(x, y + rr);
  g.quadraticCurveTo(x, y, x + rr, y);
  g.closePath();
}

/** 캔버스에 그려 텍스처로 만드는 도우미 (CSP 상 외부 이미지를 못 쓰므로 모두 코드로 그립니다) */
export function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  draw(g, w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** 자원 아이콘을 캔버스에 그립니다 (HUD 는 SVG, 3D 간판은 이 그림) */
export function drawResIcon(g, type, x, y, s) {
  g.save();
  g.translate(x, y);
  g.lineJoin = 'round';
  if (type === 'cash') {
    g.fillStyle = '#3fae5a';
    roundRect(g, 0, s * 0.12, s, s * 0.76, s * 0.14); g.fill();
    g.strokeStyle = '#ffffff'; g.lineWidth = s * 0.07;
    roundRect(g, s * 0.1, s * 0.24, s * 0.8, s * 0.52, s * 0.1); g.stroke();
    g.fillStyle = '#ffffff';
    g.beginPath(); g.arc(s * 0.5, s * 0.5, s * 0.16, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#3fae5a';
    g.font = `900 ${s * 0.22}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('$', s * 0.5, s * 0.51);
  } else if (type === 'wood') {
    g.save();
    g.translate(s * 0.5, s * 0.5); g.rotate(-0.32);
    g.fillStyle = '#9a6537';
    roundRect(g, -s * 0.46, -s * 0.26, s * 0.92, s * 0.52, s * 0.22); g.fill();
    g.fillStyle = '#d9a469';
    g.beginPath(); g.ellipse(-s * 0.44, 0, s * 0.09, s * 0.26, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#b67c46';
    g.beginPath(); g.ellipse(-s * 0.44, 0, s * 0.05, s * 0.15, 0, 0, Math.PI * 2); g.fill();
    g.restore();
  } else if (type === 'meat') {
    g.fillStyle = '#e2687a';
    g.beginPath();
    g.moveTo(s * 0.18, s * 0.3);
    g.quadraticCurveTo(s * 0.4, s * 0.02, s * 0.78, s * 0.2);
    g.quadraticCurveTo(s * 0.98, s * 0.34, s * 0.78, s * 0.62);
    g.quadraticCurveTo(s * 0.55, s * 0.95, s * 0.28, s * 0.78);
    g.quadraticCurveTo(s * 0.06, s * 0.6, s * 0.18, s * 0.3);
    g.fill();
    g.fillStyle = '#f6b4bd';
    g.beginPath(); g.ellipse(s * 0.5, s * 0.44, s * 0.2, s * 0.15, -0.4, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#fff6ef';
    roundRect(g, s * 0.06, s * 0.72, s * 0.34, s * 0.14, s * 0.07); g.fill();
  } else {
    // gold
    g.fillStyle = '#f2c43c';
    g.beginPath();
    g.moveTo(s * 0.14, s * 0.7); g.lineTo(s * 0.34, s * 0.3);
    g.lineTo(s * 0.9, s * 0.3); g.lineTo(s * 0.7, s * 0.7); g.closePath(); g.fill();
    g.fillStyle = '#ffe489';
    g.beginPath();
    g.moveTo(s * 0.34, s * 0.3); g.lineTo(s * 0.53, s * 0.16);
    g.lineTo(s * 0.99, s * 0.16); g.lineTo(s * 0.9, s * 0.3); g.closePath(); g.fill();
    g.fillStyle = '#d9a422';
    g.beginPath();
    g.moveTo(s * 0.7, s * 0.7); g.lineTo(s * 0.9, s * 0.3);
    g.lineTo(s * 0.99, s * 0.16); g.lineTo(s * 0.99, s * 0.58); g.closePath(); g.fill();
  }
  g.restore();
}

/** 나무·건물 아래에 까는 부드러운 그림자 */
const shadowCache = { tex: null };
export const shadowTexture = () => {
  if (!shadowCache.tex) {
    shadowCache.tex = canvasTexture(128, 128, (g, w, h) => {
      const grd = g.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2);
      grd.addColorStop(0, 'rgba(38, 66, 92, 0.42)');
      grd.addColorStop(0.55, 'rgba(38, 66, 92, 0.2)');
      grd.addColorStop(1, 'rgba(38, 66, 92, 0)');
      g.fillStyle = grd; g.fillRect(0, 0, w, h);
    });
  }
  return shadowCache.tex;
};

export function blobShadow(radius = 0.7, opacity = 1) {
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(radius * 2, radius * 2),
    new THREE.MeshBasicMaterial({
      map: shadowTexture(), transparent: true, depthWrite: false, opacity,
      polygonOffset: true, polygonOffsetFactor: -2,
    }),
  );
  m.rotation.x = -Math.PI / 2;
  m.position.y = 0.02;
  m.renderOrder = 1;
  return m;
}

/** "+1", "현금 부족" 처럼 3D 월드 위로 떠오르는 글자 */
export class FloatTexts {
  constructor(scene, cap = 16) {
    this.scene = scene;
    this.pool = [];
    this.active = [];
    this.cache = new Map();
    for (let i = 0; i < cap; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthTest: false }));
      sp.visible = false;
      sp.renderOrder = 30;
      scene.add(sp);
      this.pool.push(sp);
    }
  }

  tex(text, color) {
    const key = `${text}|${color}`;
    if (this.cache.has(key)) return this.cache.get(key);
    const tex = canvasTexture(384, 160, (g, w, h) => {
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = `900 74px ${FONT}`;
      g.lineWidth = 18; g.strokeStyle = 'rgba(23, 42, 62, 0.9)';
      g.strokeText(text, w / 2, h / 2 + 4);
      g.fillStyle = color;
      g.fillText(text, w / 2, h / 2 + 4);
    });
    this.cache.set(key, tex);
    return tex;
  }

  show(text, pos, color = '#ffffff', size = 3.4) {
    const sp = this.pool.find((p) => !p.visible) || this.pool[0];
    sp.material.map = this.tex(text, color);
    sp.material.opacity = 1;
    sp.material.needsUpdate = true;
    sp.position.copy(pos);
    sp.scale.set(size, size * 0.42, 1);
    sp.visible = true;
    sp.userData.life = 1.15;
    sp.userData.vy = 2.9;
    if (!this.active.includes(sp)) this.active.push(sp);
  }

  update(dt) {
    for (let i = this.active.length - 1; i >= 0; i--) {
      const sp = this.active[i];
      sp.userData.life -= dt;
      sp.position.y += sp.userData.vy * dt;
      sp.userData.vy *= 0.92;
      sp.material.opacity = Math.min(1, sp.userData.life / 0.45);
      if (sp.userData.life <= 0) { sp.visible = false; this.active.splice(i, 1); }
    }
  }

  clear() {
    for (const sp of this.pool) sp.visible = false;
    this.active.length = 0;
  }
}

/** 눈보라·먼지 같은 짧은 파티클 (작은 판 여러 장) */
export class Bursts {
  constructor(scene, cap = 60) {
    this.items = [];
    this.pool = [];
    const geo = new THREE.PlaneGeometry(1, 1);
    const puff = canvasTexture(64, 64, (g, w, h) => {
      const grd = g.createRadialGradient(w / 2, h / 2, 1, w / 2, h / 2, w / 2);
      grd.addColorStop(0, 'rgba(255,255,255,0.95)');
      grd.addColorStop(0.55, 'rgba(255,255,255,0.6)');
      grd.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grd; g.fillRect(0, 0, w, h);
    });
    for (let i = 0; i < cap; i++) {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
        color: '#ffffff', map: puff, transparent: true, depthWrite: false,
      }));
      m.visible = false;
      m.renderOrder = 12;
      scene.add(m);
      this.pool.push(m);
    }
  }

  spawn(pos, { count = 10, color = '#ffffff', size = 0.35, spread = 2.2, up = 3.2, life = 0.7 } = {}) {
    for (let i = 0; i < count; i++) {
      const m = this.pool.pop();
      if (!m) return;
      m.position.set(pos.x + rnd(-spread, spread) * 0.4, pos.y + rnd(0, 0.3), pos.z + rnd(-spread, spread) * 0.4);
      m.material.color.set(color);
      m.material.opacity = 1;
      m.scale.setScalar(size * rnd(0.6, 1.3));
      m.visible = true;
      m.userData = {
        life, max: life,
        vx: rnd(-spread, spread), vy: rnd(up * 0.4, up), vz: rnd(-spread, spread),
      };
      this.items.push(m);
    }
  }

  update(dt, camera) {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const m = this.items[i];
      const u = m.userData;
      u.life -= dt;
      u.vy -= 9 * dt;
      m.position.x += u.vx * dt;
      m.position.y += u.vy * dt;
      m.position.z += u.vz * dt;
      m.material.opacity = Math.max(0, u.life / u.max);
      if (camera) m.quaternion.copy(camera.quaternion);
      if (u.life <= 0 || m.position.y < 0) {
        m.visible = false;
        this.items.splice(i, 1);
        this.pool.push(m);
      }
    }
  }
}

/** 3D 글자 간판(작업대·사냥터 표지) */
export function signTexture(text, { bg = '#213b57', fg = '#ffffff', sub = '' } = {}) {
  return canvasTexture(512, 192, (g, w, h) => {
    g.fillStyle = bg;
    roundRect(g, 8, 8, w - 16, h - 16, 34); g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.75)'; g.lineWidth = 8;
    roundRect(g, 8, 8, w - 16, h - 16, 34); g.stroke();
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = fg;
    g.font = `900 ${sub ? 72 : 84}px ${FONT}`;
    g.fillText(text, w / 2, sub ? h * 0.42 : h * 0.52);
    if (sub) {
      g.font = `700 34px ${FONT}`;
      g.fillStyle = 'rgba(255,255,255,0.72)';
      g.fillText(sub, w / 2, h * 0.75);
    }
  });
}
