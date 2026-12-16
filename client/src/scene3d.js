import * as THREE from 'three';
import { WORLDS, ZONES, SPECIAL_COLORS, N_TILES } from '@shared/gameData.js';

const fmt = n => Math.round(n).toLocaleString('en-US');

// 10x10 outer ring grid coords (-4.5 .. +4.5)
const RING_XZ = [];
for (let x = 9; x >= 0; x--) RING_XZ.push([x - 4.5, 4.5]);
for (let z = 8; z >= 0; z--) RING_XZ.push([-4.5, z - 4.5]);
for (let x = 1; x <= 9; x++) RING_XZ.push([x - 4.5, -4.5]);
for (let z = 1; z <= 8; z++) RING_XZ.push([4.5, z - 4.5]);

const TILE_STEP = 1.24;

export function tilePos3D(idx) {
  const [gx, gz] = RING_XZ[idx];
  return new THREE.Vector3(gx * TILE_STEP, 0.32, gz * TILE_STEP);
}

function inwardDir(idx) {
  const [gx, gz] = RING_XZ[idx];
  if (gz === 4.5) return [0, -1];
  if (gx === -4.5) return [1, 0];
  if (gz === -4.5) return [0, 1];
  return [-1, 0];
}

export class Scene3D {
  constructor(container, callbacks) {
    this.container = container;
    this.cb = callbacks; // { getState, getRentOf, isValidTarget, onTileClick }
    this.worldIdx = 0;
    this.camMode = 0;
    this.inMatch = false;
    this.userYaw = 0;
    this.userZoom = 1;
    this.dragging = false;
    this.dragDist = 0;
    this.lastX = 0;
    this.activePointers = new Map();
    this.pinchStartDist = 0;
    this.pinchStartZoom = 1;
    this.balloons = [];
    this.boats = [];
    this.palmTops = [];
    this.tileMeshes = [];
    this.playerModels = [];
    this.ferrisWheel = null;
    this.dice3D = null;
    this.diceShadow = null;
    this.diceFaceQuats = {};
    this.animDice = {
      active: false,
      landing: false,
      t: 0,
      landT: 0,
      targetVal: 1,
      startY: 0.87,
      startQuat: new THREE.Quaternion()
    };

    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.2, 300);
    this.outlineMat = new THREE.MeshBasicMaterial({ color: 0x141736, side: THREE.BackSide });

    this.ambLight = new THREE.AmbientLight(0xffd5b8, 0.92);
    this.scene.add(this.ambLight);
    this.sunLight = new THREE.DirectionalLight(0xffe2b0, 1.55);
    this.sunLight.position.set(14, 24, 14);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 65;
    this.sunLight.shadow.camera.left = -16;
    this.sunLight.shadow.camera.right = 16;
    this.sunLight.shadow.camera.top = 16;
    this.sunLight.shadow.camera.bottom = -16;
    this.sunLight.shadow.bias = -0.001;
    this.scene.add(this.sunLight);

    this.clock = new THREE.Clock();
    this.camTargetLook = new THREE.Vector3(-1.2, 2.2, -3.5);
    this.camTargetPos = new THREE.Vector3(1.8, 5.2, 17.2);

    this.buildEnvironment();
    this.bindInput();
    new ResizeObserver(() => this.resize()).observe(this.container);
    this.resize();
    this.camera.position.copy(this.camTargetPos);
    this.camera.lookAt(this.camTargetLook);
    this.animate();
  }

  toonMat(color) { return new THREE.MeshToonMaterial({ color }); }

  outlinedMesh(geo, color, scaleOut = 1.07) {
    const g = new THREE.Group();
    const m = new THREE.Mesh(geo, this.toonMat(color));
    m.castShadow = true; m.receiveShadow = true;
    const o = new THREE.Mesh(geo, this.outlineMat);
    o.scale.setScalar(scaleOut);
    g.add(m, o);
    return g;
  }

  makeSkyTexture(w) {
    const c = document.createElement('canvas'); c.width = 32; c.height = 256;
    const ctx = c.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, w.skyTop);
    g.addColorStop(0.55, w.skyMid);
    g.addColorStop(0.85, w.skyBot);
    g.addColorStop(1, w.skyBot);
    ctx.fillStyle = g; ctx.fillRect(0, 0, 32, 256);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  buildEnvironment() {
    const w = WORLDS[this.worldIdx];
    this.scene.fog = new THREE.Fog(w.fog, 32, 96);

    this.skyMesh = new THREE.Mesh(
      new THREE.SphereGeometry(135, 24, 16),
      new THREE.MeshBasicMaterial({ map: this.makeSkyTexture(w), side: THREE.BackSide, fog: false })
    );
    this.scene.add(this.skyMesh);

    const sunDisc = new THREE.Mesh(new THREE.CircleGeometry(4.8, 24), new THREE.MeshBasicMaterial({ color: 0xfff3b0, fog: false }));
    sunDisc.position.set(8, 8.5, -42);
    this.scene.add(sunDisc);

    this.seaMesh = new THREE.Mesh(new THREE.PlaneGeometry(260, 260, 20, 20), this.toonMat(w.sea));
    this.seaMesh.rotation.x = -Math.PI / 2;
    this.seaMesh.position.y = -0.65;
    this.seaMesh.receiveShadow = true;
    this.scene.add(this.seaMesh);

    this.rimMesh = new THREE.Mesh(new THREE.BoxGeometry(14.8, 0.9, 14.8), this.toonMat(w.islandRim));
    this.rimMesh.position.y = -0.3;
    this.rimMesh.receiveShadow = true;
    this.scene.add(this.rimMesh);

    this.courtMesh = new THREE.Mesh(new THREE.BoxGeometry(10.0, 0.22, 10.0), this.toonMat(w.court));
    this.courtMesh.position.y = 0.14;
    this.courtMesh.receiveShadow = true;
    this.scene.add(this.courtMesh);

    const lineMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const bw = 8.4;
    [[0, -bw / 2, bw, 0.08], [0, bw / 2, bw, 0.08], [-bw / 2, 0, 0.08, bw], [bw / 2, 0, 0.08, bw], [0, 0, bw, 0.06]].forEach(([x, z, sx, sz]) => {
      const lm = new THREE.Mesh(new THREE.BoxGeometry(sx, 0.03, sz), lineMat);
      lm.position.set(x, 0.26, z);
      this.scene.add(lm);
    });

    const embC = document.createElement('canvas'); embC.width = 256; embC.height = 128;
    const ectx = embC.getContext('2d');
    ectx.fillStyle = '#141736'; ectx.beginPath(); ectx.roundRect(12, 18, 232, 92, 22); ectx.fill();
    ectx.strokeStyle = '#ffd426'; ectx.lineWidth = 7; ectx.stroke();
    ectx.fillStyle = '#ffd426'; ectx.font = '900 38px sans-serif'; ectx.textAlign = 'center';
    ectx.fillText('RICH RALLY', 128, 66);
    ectx.fillStyle = '#45e5ff'; ectx.font = '900 20px sans-serif';
    ectx.fillText('36格 · 肉鸽大富翁', 128, 96);
    const embTex = new THREE.CanvasTexture(embC); embTex.colorSpace = THREE.SRGBColorSpace;
    const emb = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 2.1), new THREE.MeshBasicMaterial({ map: embTex, transparent: true }));
    emb.rotation.x = -Math.PI / 2; emb.position.set(0, 0.28, 0);
    this.scene.add(emb);

    [[-8.4, -7.8], [-9.2, -2.5], [8.8, -7.4], [9.4, 2.0], [-8.5, 7.6], [8.6, 7.5]].forEach(([px, pz], idx) => {
      const pg = new THREE.Group();
      const trunk = this.outlinedMesh(new THREE.CylinderGeometry(0.18, 0.3, 3.8, 7), 0x8d5524, 1.08);
      trunk.position.y = 1.9; trunk.rotation.z = idx % 2 ? 0.14 : -0.14;
      pg.add(trunk);
      const fronds = new THREE.Group();
      fronds.position.set(idx % 2 ? -0.35 : 0.35, 3.7, 0);
      for (let f = 0; f < 6; f++) {
        const leaf = this.outlinedMesh(new THREE.ConeGeometry(0.55, 2.2, 5), f % 2 ? 0x2ecc71 : 0x22a659, 1.06);
        leaf.rotation.z = Math.PI / 2.2;
        leaf.rotation.y = (f / 6) * Math.PI * 2;
        leaf.position.set(Math.cos(f / 6 * Math.PI * 2) * 0.8, 0, -Math.sin(f / 6 * Math.PI * 2) * 0.8);
        fronds.add(leaf);
      }
      pg.add(fronds);
      this.palmTops.push(fronds);
      pg.position.set(px, -0.2, pz);
      this.scene.add(pg);
    });

    [[-8.2, 1.8], [8.3, -2.2]].forEach(([ux, uz]) => {
      const ug = new THREE.Group();
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.2, 6), this.toonMat(0xffffff));
      pole.position.y = 1.1; ug.add(pole);
      const top = this.outlinedMesh(new THREE.ConeGeometry(1.3, 0.65, 8), 0xff4d6d, 1.05);
      top.position.y = 2.1; ug.add(top);
      ug.position.set(ux, -0.1, uz);
      this.scene.add(ug);
    });

    const addBalloon = (x, y, z, col, isBunny) => {
      const bg = new THREE.Group();
      bg.add(this.outlinedMesh(new THREE.SphereGeometry(2.1, 18, 16), col, 1.05));
      if (isBunny) {
        [-0.85, 0.85].forEach(ex => {
          const ear = this.outlinedMesh(new THREE.CapsuleGeometry(0.45, 1.4, 4, 8), col, 1.06);
          ear.position.set(ex, 2.3, 0); ear.rotation.z = ex > 0 ? -0.15 : 0.15;
          bg.add(ear);
        });
      } else {
        [-1.4, 1.4].forEach(ex => {
          const ear = this.outlinedMesh(new THREE.SphereGeometry(0.65, 10, 10), col, 1.06);
          ear.position.set(ex, 1.65, 0); bg.add(ear);
        });
      }
      const faceMat = new THREE.MeshBasicMaterial({ color: 0x141736 });
      [-0.65, 0.65].forEach(ex => {
        const eye = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 8), faceMat);
        eye.position.set(ex, 0.3, 1.98); bg.add(eye);
      });
      const snout = new THREE.Mesh(new THREE.SphereGeometry(0.55, 10, 10), new THREE.MeshBasicMaterial({ color: 0xfff7ed }));
      snout.scale.set(1.2, 0.85, 0.6); snout.position.set(0, -0.25, 1.95); bg.add(snout);
      const basket = this.outlinedMesh(new THREE.BoxGeometry(0.9, 0.75, 0.9), 0xd97706, 1.08);
      basket.position.y = -3.1; bg.add(basket);
      bg.position.set(x, y, z);
      this.scene.add(bg);
      this.balloons.push({ g: bg, baseY: y, phase: Math.random() * 6 });
    };
    addBalloon(-6.8, 6.2, -14.5, 0xfff5f8, true);
    addBalloon(2.8, 6.8, -16.0, 0xffb703, false);
    addBalloon(-12.5, 7.4, -12.5, 0xff5a6e, false);

    // Ferris Wheel
    const fwBase = new THREE.Group();
    fwBase.position.set(11.8, -0.5, -13.0); fwBase.rotation.y = -0.45;
    const legL = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.24, 6.4, 6), this.toonMat(0xffffff));
    legL.position.set(-1.3, 3.2, 0); legL.rotation.z = -0.2; fwBase.add(legL);
    const legR = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.24, 6.4, 6), this.toonMat(0xffffff));
    legR.position.set(1.3, 3.2, 0); legR.rotation.z = 0.2; fwBase.add(legR);
    this.ferrisWheel = new THREE.Group(); this.ferrisWheel.position.y = 5.6;
    this.ferrisWheel.add(new THREE.Mesh(new THREE.TorusGeometry(3.8, 0.14, 8, 28), this.toonMat(0xffd426)));
    const gCols = [0xff4d6d, 0x45e5ff, 0xffd426, 0x4ade80, 0xc084fc, 0xff9f43, 0x38bdf8, 0xf472b6];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 7.6, 5), this.toonMat(0xffffff));
      spoke.rotation.z = a; this.ferrisWheel.add(spoke);
      const pod = this.outlinedMesh(new THREE.BoxGeometry(0.68, 0.68, 0.68), gCols[i], 1.08);
      pod.position.set(Math.cos(a) * 3.8, Math.sin(a) * 3.8, 0);
      this.ferrisWheel.add(pod);
    }
    fwBase.add(this.ferrisWheel);
    this.scene.add(fwBase);

    [[-13.5, -14.5, 0xfda4af, 4.6], [-10.0, -15.8, 0xfde68a, 3.8], [13.5, -15.5, 0xfdba74, 4.4], [16.5, -13.5, 0x93c5fd, 5.0]].forEach(([bx, bz, col, h]) => {
      const b = this.outlinedMesh(new THREE.BoxGeometry(2.8, h, 2.4), col, 1.04);
      b.position.set(bx, h / 2 - 0.6, bz);
      this.scene.add(b);
    });

    [[-11, -3, 0.5], [11.8, 3, -0.8], [-2.5, -11.5, 0.2]].forEach(([sx, sz, rot], i) => {
      const bg = new THREE.Group();
      bg.add(this.outlinedMesh(new THREE.BoxGeometry(1.5, 0.35, 0.65), 0xffffff, 1.06));
      const sail = this.outlinedMesh(new THREE.ConeGeometry(0.55, 1.6, 3), i % 2 ? 0xff4d6d : 0xffd426, 1.05);
      sail.position.y = 0.95; bg.add(sail);
      bg.position.set(sx, -0.42, sz); bg.rotation.y = rot;
      this.scene.add(bg);
      this.boats.push({ g: bg, baseX: sx, phase: i * 2.1 });
    });

    this.dice3D = this.makeDice3D();
    this.dice3D.position.set(0, 0.87, 2.35);
    this.scene.add(this.dice3D);

    this.diceShadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.76, 20),
      new THREE.MeshBasicMaterial({ color: 0x0b0e24, transparent: true, opacity: 0.32, depthWrite: false })
    );
    this.diceShadow.rotation.x = -Math.PI / 2;
    this.diceShadow.position.set(0, 0.29, 2.35);
    this.scene.add(this.diceShadow);
  }

  makeDice3D() {
    // BoxGeometry face order: [+X, -X, +Y, -Y, +Z, -Z] -> [2, 5, 1, 6, 3, 4] (opposite faces sum to 7)
    const pips = {
      1: [[128, 128]],
      2: [[68, 68], [188, 188]],
      3: [[64, 64], [128, 128], [192, 192]],
      4: [[68, 68], [188, 68], [68, 188], [188, 188]],
      5: [[64, 64], [192, 64], [128, 128], [64, 192], [192, 192]],
      6: [[68, 58], [188, 58], [68, 128], [188, 128], [68, 198], [188, 198]]
    };
    const mats = [2, 5, 1, 6, 3, 4].map(n => {
      const c = document.createElement('canvas'); c.width = 256; c.height = 256;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#141736';
      ctx.fillRect(0, 0, 256, 256);
      ctx.fillStyle = '#fffdf8';
      ctx.beginPath();
      ctx.roundRect(12, 12, 232, 232, 34);
      ctx.fill();
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.roundRect(22, 22, 212, 212, 26);
      ctx.stroke();
      const isRed = n === 1 || n === 4;
      const r = n === 1 ? 34 : 23;
      pips[n].forEach(([x, y]) => {
        ctx.fillStyle = isRed ? '#ef233c' : '#141736';
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
        // Specular highlight dot inside each pip
        ctx.fillStyle = 'rgba(255,255,255,0.35)';
        ctx.beginPath();
        ctx.arc(x - r * 0.28, y - r * 0.28, r * 0.26, 0, Math.PI * 2);
        ctx.fill();
      });
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      return new THREE.MeshStandardMaterial({
        map: tex,
        roughness: 0.42,
        metalness: 0.04,
        emissive: 0xffffff,
        emissiveMap: tex,
        emissiveIntensity: 0.28
      });
    });

    // Exact Euler -> Quaternion orientations placing each face cleanly on +Y (top)
    const faceEulers = {
      1: new THREE.Euler(0, 0, 0, 'XYZ'),
      2: new THREE.Euler(0, 0, Math.PI / 2, 'XYZ'),
      3: new THREE.Euler(-Math.PI / 2, 0, 0, 'XYZ'),
      4: new THREE.Euler(Math.PI / 2, 0, 0, 'XYZ'),
      5: new THREE.Euler(0, 0, -Math.PI / 2, 'XYZ'),
      6: new THREE.Euler(Math.PI, 0, 0, 'XYZ')
    };
    Object.entries(faceEulers).forEach(([k, e]) => {
      this.diceFaceQuats[Number(k)] = new THREE.Quaternion().setFromEuler(e);
    });

    const m = new THREE.Mesh(new THREE.BoxGeometry(1.18, 1.18, 1.18), mats);
    m.castShadow = true;
    m.receiveShadow = true;
    m.quaternion.copy(this.diceFaceQuats[1]);
    return m;
  }

  paintTileTexture(t) {
    const S = this.cb.getState();
    const c = document.createElement('canvas'); c.width = 160; c.height = 160;
    const ctx = c.getContext('2d');
    const isProp = t.type === 'p';
    const owner = isProp && t.owner >= 0 ? S.players[t.owner] : null;

    ctx.fillStyle = owner ? '#fffef5' : (isProp ? '#fffdf7' : SPECIAL_COLORS[t.type]);
    ctx.fillRect(0, 0, 160, 160);
    ctx.strokeStyle = '#141736'; ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, 150, 150);

    if (isProp) {
      ctx.fillStyle = ZONES[t.zone]; ctx.fillRect(10, 10, 140, 36);
      ctx.fillStyle = '#141736'; ctx.fillRect(10, 46, 140, 4);
      ctx.fillStyle = '#141736'; ctx.font = '900 28px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(t.name, 80, 92);
      ctx.fillStyle = owner ? owner.color : '#171a38';
      ctx.beginPath(); ctx.roundRect(18, 108, 124, 36, 14); ctx.fill();
      ctx.fillStyle = owner ? '#141736' : '#ffd426';
      ctx.font = '900 21px sans-serif';
      ctx.fillText(owner ? `租${fmt(this.cb.getRentOf(t))}` : `¥${fmt(t.price)}`, 80, 134);
    } else {
      const iconMap = { start: '🏁', chance: '❓', tax: '💸', shop: '🏪', forge: '⚒️', jail: '🚔', park: '🎁', bank: '🏦' };
      ctx.textAlign = 'center';
      ctx.font = '44px sans-serif'; ctx.fillText(iconMap[t.type] || '★', 80, 74);
      ctx.fillStyle = '#141736'; ctx.font = '900 28px sans-serif';
      ctx.fillText(t.name, 80, 128);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }

  buildTiles() {
    const S = this.cb.getState();
    this.tileMeshes.forEach(tm => this.scene.remove(tm.group));
    this.tileMeshes.length = 0;

    S.tiles.forEach((t, i) => {
      const g = new THREE.Group();
      const pos = tilePos3D(i);
      g.position.set(pos.x, 0, pos.z);

      const topTex = this.paintTileTexture(t);
      const sideMat = this.toonMat(t.type === 'p' ? ZONES[t.zone] : SPECIAL_COLORS[t.type]);
      const topMat = new THREE.MeshToonMaterial({ map: topTex });
      const block = new THREE.Mesh(
        new THREE.BoxGeometry(1.14, 0.34, 1.14),
        [sideMat, sideMat, topMat, sideMat, sideMat, sideMat]
      );
      block.position.y = 0.17; block.receiveShadow = true; block.castShadow = true;
      block.userData.tileIdx = i;
      g.add(block);

      const beacon = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.64, 24), new THREE.MeshBasicMaterial({ color: 0xff3b5c, side: THREE.DoubleSide }));
      beacon.rotation.x = -Math.PI / 2; beacon.position.y = 0.36; beacon.visible = false;
      g.add(beacon);

      const blockMesh = this.outlinedMesh(new THREE.BoxGeometry(0.75, 0.36, 0.22), 0xff9f1c, 1.08);
      blockMesh.position.set(0, 0.52, 0); blockMesh.visible = false;
      g.add(blockMesh);

      const bldgGroup = new THREE.Group();
      const [ix, iz] = inwardDir(i);
      bldgGroup.position.set(ix * 1.12, 0.26, iz * 1.12);
      g.add(bldgGroup);

      this.scene.add(g);
      this.tileMeshes.push({ group: g, block, topMat, beacon, bldgGroup, blockMesh });
      if (t.owner >= 0 || t.block) this.updateTile(i, false);
    });
  }

  updateTile(i, animatePop = true) {
    const S = this.cb.getState();
    const t = S.tiles[i], tm = this.tileMeshes[i];
    if (!tm) return;
    if (tm.topMat.map) tm.topMat.map.dispose();
    tm.topMat.map = this.paintTileTexture(t);
    tm.topMat.needsUpdate = true;
    tm.blockMesh.visible = !!t.block;

    while (tm.bldgGroup.children.length) tm.bldgGroup.remove(tm.bldgGroup.children[0]);
    if (t.type === 'p' && t.owner >= 0) {
      const col = S.players[t.owner].color;
      if (t.level === 0) {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.9, 6), this.toonMat(0x141736));
        pole.position.y = 0.45;
        const flag = this.outlinedMesh(new THREE.BoxGeometry(0.55, 0.32, 0.06), col, 1.08);
        flag.position.set(0.28, 0.72, 0);
        tm.bldgGroup.add(pole, flag);
      } else if (t.level === 1) {
        const body = this.outlinedMesh(new THREE.BoxGeometry(0.76, 0.56, 0.76), 0xfff8eb, 1.06);
        body.position.y = 0.28;
        const roof = this.outlinedMesh(new THREE.ConeGeometry(0.64, 0.48, 4), col, 1.06);
        roof.rotation.y = Math.PI / 4; roof.position.y = 0.78;
        tm.bldgGroup.add(body, roof);
      } else if (t.level === 2) {
        const body = this.outlinedMesh(new THREE.BoxGeometry(0.84, 1.05, 0.84), 0xfff5e1, 1.05);
        body.position.y = 0.52;
        const roof = this.outlinedMesh(new THREE.ConeGeometry(0.7, 0.52, 4), col, 1.06);
        roof.rotation.y = Math.PI / 4; roof.position.y = 1.28;
        const band = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.14, 0.88), this.toonMat(0x38bdf8));
        band.position.y = 0.65;
        tm.bldgGroup.add(body, roof, band);
      } else {
        const tower = this.outlinedMesh(new THREE.BoxGeometry(0.84, 1.95, 0.84), 0xe0f2fe, 1.05);
        tower.position.y = 0.97;
        const cap = this.outlinedMesh(new THREE.BoxGeometry(0.92, 0.24, 0.92), col, 1.06);
        cap.position.y = 2.02;
        const star = this.outlinedMesh(new THREE.OctahedronGeometry(0.26, 0), 0xffd426, 1.1);
        star.position.y = 2.48;
        tm.bldgGroup.add(tower, cap, star);
      }
      tm.bldgGroup.scale.setScalar(animatePop ? 0.01 : 1);
      tm.bldgGroup.userData.popT = animatePop ? 0 : 1;
    }
  }

  buildPlayers() {
    const S = this.cb.getState();
    this.playerModels.forEach(pm => this.scene.remove(pm.group));
    this.playerModels.length = 0;

    S.players.forEach(p => {
      const g = new THREE.Group();
      const body = new THREE.Group();
      [-0.14, 0.14].forEach(lx => {
        const shoe = this.outlinedMesh(new THREE.BoxGeometry(0.18, 0.16, 0.26), p.accent, 1.1);
        shoe.position.set(lx, 0.08, 0.03); body.add(shoe);
      });
      const torso = this.outlinedMesh(new THREE.CylinderGeometry(0.2, 0.26, 0.44, 10), p.color, 1.08);
      torso.position.y = 0.36; body.add(torso);
      const scarf = this.outlinedMesh(new THREE.BoxGeometry(0.46, 0.12, 0.36), p.accent, 1.08);
      scarf.position.set(0, 0.56, -0.06); body.add(scarf);
      const head = this.outlinedMesh(new THREE.SphereGeometry(0.32, 14, 12), 0xffe0c4, 1.07);
      head.position.y = 0.85; body.add(head);
      const hair = this.outlinedMesh(new THREE.SphereGeometry(0.34, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.62), p.hair, 1.06);
      hair.position.set(0, 0.88, -0.02); body.add(hair);
      const eyeMat = new THREE.MeshBasicMaterial({ color: 0x141736 });
      [-0.11, 0.11].forEach(ex => {
        const e = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 8), eyeMat);
        e.position.set(ex, 0.84, 0.29); body.add(e);
      });
      const ptr = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.32, 4), new THREE.MeshBasicMaterial({ color: 0xffd426 }));
      ptr.rotation.x = Math.PI; ptr.position.y = 1.52; ptr.visible = false;
      body.add(ptr);

      g.add(body);
      g.scale.setScalar(1.32);
      const p0 = tilePos3D(p.pos);
      g.position.set(p0.x, p0.y, p0.z);
      this.scene.add(g);
      this.playerModels.push({ group: g, body, ptr, targetPos: p0.clone(), hopT: 1 });
    });

    if (!this.inMatch && this.playerModels[0]) {
      this.playerModels[0].group.position.set(3.2, 0.35, 7.6);
      this.playerModels[0].targetPos.set(3.2, 0.35, 7.6);
      this.playerModels[0].group.rotation.y = Math.PI + 0.35;
      this.playerModels[0].group.scale.setScalar(2.4);
    }
  }

  syncPlayers(hopId = -1) {
    const S = this.cb.getState();
    const groups = {};
    S.players.filter(p => !p.dead).forEach(p => (groups[p.pos] = groups[p.pos] || []).push(p));
    const OFF = { 1: [[0,0]], 2: [[-0.28,0],[0.28,0]], 3: [[-0.3,-0.15],[0.3,-0.15],[0,0.28]], 4: [[-0.28,-0.22],[0.28,-0.22],[-0.28,0.24],[0.28,0.24]] };
    S.players.forEach((p, idx) => {
      if (p.dead || !this.playerModels[idx]) return;
      const base = tilePos3D(p.pos);
      const g = groups[p.pos], [ox, oz] = OFF[g.length][g.indexOf(p)];
      this.playerModels[idx].targetPos.set(base.x + ox, base.y, base.z + oz);
      if (idx === hopId) {
        this.playerModels[idx].hopT = 0;
        const next = tilePos3D((p.pos + 1) % N_TILES);
        this.playerModels[idx].group.lookAt(next.x, base.y, next.z);
      }
    });
  }

  updateBeacons() {
    const S = this.cb.getState();
    if (!S) return;
    this.tileMeshes.forEach((tm, i) => {
      const t = S.tiles[i];
      if (S.phase === 'target' && this.cb.isValidTarget(S.target, t)) {
        tm.beacon.visible = true; tm.beacon.material.color.setHex(0xff3b5c);
      } else if (S.hl === i) {
        tm.beacon.visible = true; tm.beacon.material.color.setHex(0xffd426);
      } else {
        tm.beacon.visible = false;
      }
    });
  }

  setWorld(idx) {
    this.worldIdx = idx;
    const w = WORLDS[idx];
    if (this.skyMesh) {
      this.skyMesh.material.map.dispose();
      this.skyMesh.material.map = this.makeSkyTexture(w);
      this.skyMesh.material.needsUpdate = true;
    }
    this.seaMesh.material.color.setHex(w.sea);
    this.courtMesh.material.color.setHex(w.court);
    this.rimMesh.material.color.setHex(w.islandRim);
    this.sunLight.color.setHex(w.sunColor);
    this.ambLight.color.setHex(w.ambColor);
    this.scene.fog.color.setHex(w.fog);
  }

  setInMatch(flag) {
    this.inMatch = flag;
    if (flag && this.playerModels[0]) this.playerModels[0].group.scale.setScalar(1.32);
  }

  cycleCamera() {
    this.camMode = (this.camMode + 1) % 3;
    this.userYaw = 0;
    this.userZoom = 1;
    return ['俯瞰全景', '英雄跟拍', '高空战术'][this.camMode];
  }

  getFitDistance(baseDist, elevRad, boardHalfSpan = 6.9) {
    const aspect = Math.max(0.35, this.camera.aspect || 1);
    const vTan = Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5));
    const hTan = vTan * aspect;
    // Account for front edge being closer to camera by boardHalfSpan * cos(elev)
    const frontOffset = 6.25 * Math.cos(elevRad);
    const neededH = boardHalfSpan / hTan + frontOffset;
    // Also ensure vertical board footprint fits within middle clear band (~62% of viewport)
    const vertHalfSpan = 6.35 * Math.sin(elevRad) + 1.45;
    const neededV = vertHalfSpan / (vTan * 0.62) + frontOffset * 0.45;
    return Math.max(baseDist, neededH, neededV);
  }

  setDiceSpin(active, targetVal = null) {
    if (targetVal !== null && targetVal !== undefined) {
      this.animDice.targetVal = Math.max(1, Math.min(6, Math.round(targetVal)));
    }
    if (active) {
      this.animDice.active = true;
      this.animDice.landing = false;
      this.animDice.t = 0;
    } else if (this.animDice.active) {
      this.animDice.active = false;
      this.animDice.landing = true;
      this.animDice.landT = 0;
      if (this.dice3D) {
        this.animDice.startY = this.dice3D.position.y;
        this.animDice.startQuat.copy(this.dice3D.quaternion);
      }
    }
  }

  bindInput() {
    const el = this.renderer.domElement;
    el.addEventListener('pointerdown', e => {
      this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.activePointers.size === 1) {
        this.dragging = true;
        this.dragDist = 0;
        this.lastX = e.clientX;
      } else if (this.activePointers.size === 2) {
        this.dragging = false;
        const pts = [...this.activePointers.values()];
        this.pinchStartDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
        this.pinchStartZoom = this.userZoom;
      }
    });

    const releasePointer = e => {
      this.activePointers.delete(e.pointerId);
      if (this.activePointers.size === 1) {
        const [pt] = this.activePointers.values();
        this.dragging = true;
        this.lastX = pt.x;
      } else if (this.activePointers.size === 0) {
        this.dragging = false;
      }
    };
    window.addEventListener('pointerup', releasePointer);
    window.addEventListener('pointercancel', releasePointer);

    window.addEventListener('pointermove', e => {
      if (!this.activePointers.has(e.pointerId)) return;
      this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (!this.inMatch) return;

      if (this.activePointers.size === 2) {
        const pts = [...this.activePointers.values()];
        const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        if (dist > 10 && this.pinchStartDist > 10) {
          this.userZoom = THREE.MathUtils.clamp(this.pinchStartZoom * (this.pinchStartDist / dist), 0.58, 1.55);
        }
        return;
      }
      if (this.dragging) {
        const dx = e.clientX - this.lastX;
        this.dragDist += Math.abs(dx);
        this.userYaw += dx * 0.0055;
        this.lastX = e.clientX;
      }
    });

    el.addEventListener('wheel', e => {
      if (!this.inMatch) return;
      e.preventDefault();
      this.userZoom = THREE.MathUtils.clamp(this.userZoom * (1 + Math.sign(e.deltaY) * 0.08), 0.58, 1.55);
    }, { passive: false });

    const raycaster = new THREE.Raycaster(), pointer = new THREE.Vector2();
    el.addEventListener('click', e => {
      if (this.dragDist > 10) return;
      const S = this.cb.getState();
      if (!S || S.phase !== 'target') return;
      const rect = el.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, this.camera);
      const hits = raycaster.intersectObjects(this.tileMeshes.map(t => t.block));
      if (hits.length) this.cb.onTileClick(hits[0].object.userData.tileIdx);
    });
  }

  resize() {
    const r = this.container.getBoundingClientRect();
    const w = Math.max(240, Math.round(r.width));
    const h = Math.max(240, Math.round(r.height));
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  animate() {
    requestAnimationFrame(() => this.animate());
    const dt = Math.min(0.05, this.clock.getDelta());
    const t = this.clock.elapsedTime;
    const S = this.cb.getState();

    if (this.ferrisWheel) this.ferrisWheel.rotation.z += dt * 0.22;
    this.balloons.forEach(b => { b.g.position.y = b.baseY + Math.sin(t * 1.1 + b.phase) * 0.55; });
    this.boats.forEach(b => { b.g.position.x = b.baseX + Math.sin(t * 0.35 + b.phase) * 1.4; b.g.rotation.z = Math.sin(t * 2 + b.phase) * 0.05; });
    this.palmTops.forEach((f, i) => { f.rotation.z = Math.sin(t * 1.4 + i) * 0.05; });

    this.tileMeshes.forEach(tm => {
      if (tm.bldgGroup.userData.popT !== undefined && tm.bldgGroup.userData.popT < 1) {
        tm.bldgGroup.userData.popT = Math.min(1, tm.bldgGroup.userData.popT + dt * 3.8);
        const s = tm.bldgGroup.userData.popT;
        const bounce = s < 0.7 ? (s / 0.7) * 1.15 : 1.15 - ((s - 0.7) / 0.3) * 0.15;
        tm.bldgGroup.scale.setScalar(bounce);
      }
      if (tm.beacon.visible) tm.beacon.scale.setScalar(0.92 + Math.sin(t * 7) * 0.14);
    });

    if (S) {
      this.playerModels.forEach((pm, i) => {
        const p = S.players[i];
        pm.group.visible = !p.dead;
        if (p.dead) return;
        pm.group.position.lerp(pm.targetPos, Math.min(1, dt * 12));
        if (pm.hopT < 1) {
          pm.hopT = Math.min(1, pm.hopT + dt * 5.2);
          pm.body.position.y = Math.sin(pm.hopT * Math.PI) * 0.95;
        } else {
          pm.body.position.y = Math.abs(Math.sin(t * 3.2 + i)) * 0.08;
        }
        pm.ptr.visible = this.inMatch && !S.over && i === S.turn;
        if (pm.ptr.visible) { pm.ptr.position.y = 1.52 + Math.sin(t * 6) * 0.12; pm.ptr.rotation.y += dt * 3; }
      });
    }

    if (this.dice3D) {
      const restY = 0.87; // 0.28 court emblem top + 1.18/2 half-cube
      if (this.animDice.active) {
        this.animDice.t += dt;
        const spinQ = new THREE.Quaternion().setFromEuler(
          new THREE.Euler(dt * 12.5, dt * 15.0, dt * 8.5, 'XYZ')
        );
        this.dice3D.quaternion.premultiply(spinQ).normalize();
        const hop = 0.72 + Math.abs(Math.sin(this.animDice.t * 9.5)) * 2.05;
        this.dice3D.position.y = restY + hop;
        this.dice3D.scale.setScalar(1.22);
      } else if (this.animDice.landing) {
        this.animDice.landT = Math.min(1, this.animDice.landT + dt / 0.28);
        const p = this.animDice.landT;
        const easeOut = 1 - Math.pow(1 - p, 3);
        const targetQ = this.diceFaceQuats[this.animDice.targetVal] || this.diceFaceQuats[1];
        this.dice3D.quaternion.slerpQuaternions(this.animDice.startQuat, targetQ, easeOut);
        const bounce = p < 0.72
          ? THREE.MathUtils.lerp(this.animDice.startY, restY, p / 0.72)
          : restY + Math.sin(((p - 0.72) / 0.28) * Math.PI) * 0.24;
        this.dice3D.position.y = Math.max(restY, bounce);
        this.dice3D.scale.setScalar(THREE.MathUtils.lerp(1.22, 1.0, easeOut));
        if (p >= 1) {
          this.animDice.landing = false;
          this.dice3D.quaternion.copy(targetQ);
          this.dice3D.position.y = restY;
          this.dice3D.scale.setScalar(1.0);
        }
      } else if (!this.inMatch) {
        this.dice3D.position.y = restY + 0.36 + Math.sin(t * 2.4) * 0.12;
        this.dice3D.rotation.y += dt * 0.6;
        this.dice3D.rotation.x = Math.sin(t * 1.1) * 0.22;
        this.dice3D.scale.setScalar(1.0);
      } else {
        const targetQ = this.diceFaceQuats[this.animDice.targetVal] || this.diceFaceQuats[1];
        this.dice3D.quaternion.copy(targetQ);
        this.dice3D.position.y = restY;
        this.dice3D.scale.setScalar(1.0);
      }
      if (this.diceShadow) {
        const lift = Math.max(0, this.dice3D.position.y - restY);
        const s = Math.max(0.55, 1.0 - lift * 0.14);
        this.diceShadow.scale.setScalar(s);
        this.diceShadow.material.opacity = Math.max(0.12, 0.34 - lift * 0.08);
      }
    }

    const aspect = Math.max(0.35, this.camera.aspect || 1);
    const portraitBlend = THREE.MathUtils.clamp((1.15 - aspect) / 0.65, 0, 1);

    if (!this.inMatch) {
      const sway = Math.sin(t * 0.35) * (1.4 - portraitBlend * 0.5);
      const distBoost = 1 + portraitBlend * 0.55;
      this.camTargetPos.set(sway + 1.8 * (1 - portraitBlend * 0.7), 5.2 + portraitBlend * 4.2, 17.2 * distBoost);
      this.camTargetLook.set(-1.2 * (1 - portraitBlend * 0.8), 2.2 - portraitBlend * 0.8, -3.5 + portraitBlend * 2.5);
      if (this.playerModels[0]) {
        this.playerModels[0].targetPos.set(3.2 * (1 - portraitBlend * 0.35), 0.35, 7.6);
        this.playerModels[0].group.rotation.y = Math.PI + 0.35;
        this.playerModels[0].group.scale.setScalar(2.4);
      }
      if (this.scene.fog) { this.scene.fog.near = 36; this.scene.fog.far = 110; }
    } else if (this.camMode === 0) {
      const elev = THREE.MathUtils.lerp(0.475, 0.86, portraitBlend); // ~27° desktop -> ~49° portrait
      // Expand bounding span slightly when rotated near 45° corners
      const rotSpan = 6.85 + Math.abs(Math.sin(this.userYaw * 2)) * 1.35;
      const dist = this.getFitDistance(24.5, elev, rotSpan) * this.userZoom;
      const r = dist * Math.cos(elev);
      const y = dist * Math.sin(elev);
      this.camTargetPos.set(Math.sin(this.userYaw) * r, y, Math.cos(this.userYaw) * r);
      this.camTargetLook.set(0, 1.4 * (1 - portraitBlend * 0.85), 0.45 + portraitBlend * 0.4);
      if (this.scene.fog) {
        this.scene.fog.near = Math.max(34, dist + 14);
        this.scene.fog.far = this.scene.fog.near + 76;
      }
    } else if (this.camMode === 1 && S && this.playerModels[S.turn]) {
      const pos = this.playerModels[S.turn].group.position;
      const followScale = (1 + portraitBlend * 0.55) * this.userZoom;
      this.camTargetPos.set(pos.x * 0.85, 6.8 * followScale, pos.z + 8.8 * followScale);
      this.camTargetLook.set(pos.x, 0.8, pos.z);
      if (this.scene.fog) { this.scene.fog.near = 32; this.scene.fog.far = 100; }
    } else {
      const elev = THREE.MathUtils.lerp(1.21, 1.28, portraitBlend); // ~69°..73° tactical top-down
      const rotSpan = 7.0 + Math.abs(Math.sin(this.userYaw * 2)) * 1.4;
      const dist = this.getFitDistance(24.0, elev, rotSpan) * this.userZoom;
      const r = dist * Math.cos(elev);
      const y = dist * Math.sin(elev);
      this.camTargetPos.set(Math.sin(this.userYaw) * r, y, Math.cos(this.userYaw) * r);
      this.camTargetLook.set(0, 0, 0.35 + portraitBlend * 0.35);
      if (this.scene.fog) {
        this.scene.fog.near = Math.max(36, dist + 14);
        this.scene.fog.far = this.scene.fog.near + 76;
      }
    }

    this.camera.position.lerp(this.camTargetPos, Math.min(1, dt * 6));
    this.camera.lookAt(this.camTargetLook);
    this.renderer.render(this.scene, this.camera);
  }
}
