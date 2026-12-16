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

function isCornerIdx(idx) {
  return idx === 0 || idx === 9 || idx === 18 || idx === 27;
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
    this.clouds = [];
    this.ambientMotes = [];
    this.animatedProps = [];
    this.sirenLights = [];
    this.rotatingStars = [];
    this.tileMeshes = [];
    this.playerModels = [];
    this.particles = [];
    this.shockwaves = [];

    this.ferrisWheel = null;
    this.seaFoam = null;
    this.dice3D = null;
    this.diceShadow = null;
    this.diceFaceQuats = {};
    this.shakeAmp = 0;

    // Mobile thermal & battery optimization state
    const isMobile = (typeof window !== 'undefined') && (
      window.matchMedia?.('(pointer: coarse)').matches ||
      /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '')
    );
    let savedPref = null;
    try { savedPref = localStorage.getItem('rr_power_save'); } catch {}
    this.powerSave = savedPref !== null ? savedPref === '1' : isMobile;
    this.lastRenderTime = 0;
    this.shadowDirty = true;
    this.pageHidden = typeof document !== 'undefined' ? document.hidden : false;
    this.animDice = {
      active: false,
      landing: false,
      t: 0,
      landT: 0,
      targetVal: 1,
      startY: 0.87,
      startQuat: new THREE.Quaternion()
    };

    // Shared VFX geometries to avoid per-burst allocations
    this.geoCoin = new THREE.CylinderGeometry(0.2, 0.2, 0.06, 12);
    this.geoCube = new THREE.BoxGeometry(0.16, 0.16, 0.16);
    this.geoRing = new THREE.RingGeometry(0.28, 0.44, 24);
    this.matGold = new THREE.MeshStandardMaterial({
      color: 0xffd426,
      roughness: 0.28,
      metalness: 0.45,
      emissive: 0xffa600,
      emissiveIntensity: 0.28
    });

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.powerSave,
      powerPreference: this.powerSave ? 'low-power' : 'default'
    });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = this.powerSave ? THREE.BasicShadowMap : THREE.PCFSoftShadowMap;
    this.renderer.shadowMap.autoUpdate = !this.powerSave;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.2, 300);
    this.outlineMat = new THREE.MeshBasicMaterial({ color: 0x141736, side: THREE.BackSide });

    this.ambLight = new THREE.AmbientLight(0xffd5b8, 0.96);
    this.scene.add(this.ambLight);
    this.hemiLight = new THREE.HemisphereLight(0xfff5e6, 0x3b4d7a, 0.45);
    this.scene.add(this.hemiLight);
    this.sunLight = new THREE.DirectionalLight(0xffe2b0, 1.5);
    this.sunLight.position.set(14, 26, 14);
    this.sunLight.castShadow = true;
    const shadowRes = this.powerSave ? 512 : 1024;
    this.sunLight.shadow.mapSize.set(shadowRes, shadowRes);
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 70;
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
    this.applyPowerProfile();
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        this.pageHidden = document.hidden;
        if (!this.pageHidden) {
          this.clock.getDelta();
          this.lastRenderTime = 0;
        }
      });
    }
    new ResizeObserver(() => this.resize()).observe(this.container);
    this.resize();
    this.camera.position.copy(this.camTargetPos);
    this.camera.lookAt(this.camTargetLook);
    this.animate();
  }

  applyPowerProfile() {
    const maxDpr = this.powerSave ? 1.35 : 2;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
    this.renderer.shadowMap.autoUpdate = !this.powerSave;
    this.shadowDirty = true;
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('power-save', this.powerSave);
    }
    // Trim ambient floating motes visibility slightly in power-save mode
    this.ambientMotes.forEach((am, i) => { am.m.visible = !this.powerSave || i % 2 === 0; });
  }

  setPowerSave(flag) {
    this.powerSave = Boolean(flag);
    try { localStorage.setItem('rr_power_save', this.powerSave ? '1' : '0'); } catch {}
    this.applyPowerProfile();
    this.resize();
    return this.powerSave;
  }

  togglePowerSave() {
    return this.setPowerSave(!this.powerSave);
  }

  toonMat(color, extra = {}) {
    return new THREE.MeshToonMaterial({ color, ...extra });
  }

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

  makeHazardTexture() {
    const c = document.createElement('canvas'); c.width = 128; c.height = 64;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#ffd426';
    ctx.fillRect(0, 0, 128, 64);
    ctx.fillStyle = '#141736';
    for (let i = -64; i < 192; i += 28) {
      ctx.beginPath();
      ctx.moveTo(i, 64); ctx.lineTo(i + 14, 64);
      ctx.lineTo(i + 38, 0); ctx.lineTo(i + 24, 0);
      ctx.closePath(); ctx.fill();
    }
    ctx.strokeStyle = '#141736'; ctx.lineWidth = 6; ctx.strokeRect(3, 3, 122, 58);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  makeRoadblock3D() {
    const g = new THREE.Group();
    if (!this.hazardTex) this.hazardTex = this.makeHazardTexture();
    // Barricade board
    const board = new THREE.Mesh(
      new THREE.BoxGeometry(0.92, 0.3, 0.12),
      new THREE.MeshStandardMaterial({ map: this.hazardTex, roughness: 0.45 })
    );
    board.position.y = 0.42; board.castShadow = true;
    const boardOutline = new THREE.Mesh(new THREE.BoxGeometry(0.97, 0.35, 0.16), this.outlineMat);
    boardOutline.position.y = 0.42;
    g.add(board, boardOutline);
    // Twin legs
    [-0.34, 0.34].forEach(lx => {
      const leg = this.outlinedMesh(new THREE.BoxGeometry(0.08, 0.44, 0.1), 0x475569, 1.12);
      leg.position.set(lx, 0.22, 0);
      g.add(leg);
    });
    // Twin striped traffic cones
    [-0.44, 0.44].forEach(cx => {
      const base = this.outlinedMesh(new THREE.BoxGeometry(0.24, 0.06, 0.24), 0xff5a1f, 1.1);
      base.position.set(cx, 0.03, 0.22);
      const cone = this.outlinedMesh(new THREE.ConeGeometry(0.1, 0.28, 8), 0xff5a1f, 1.1);
      cone.position.set(cx, 0.19, 0.22);
      const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.075, 0.07, 8), this.toonMat(0xffffff));
      stripe.position.set(cx, 0.18, 0.22);
      g.add(base, cone, stripe);
    });
    // Blinking red top beacon
    const bulb = new THREE.Mesh(
      new THREE.SphereGeometry(0.075, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0xff2a55 })
    );
    bulb.position.set(0, 0.63, 0);
    g.add(bulb);
    g.userData.bulb = bulb;
    return g;
  }

  buildEnvironment() {
    const w = WORLDS[this.worldIdx];
    this.scene.fog = new THREE.Fog(w.fog, 36, 110);

    this.skyMesh = new THREE.Mesh(
      new THREE.SphereGeometry(135, 24, 16),
      new THREE.MeshBasicMaterial({ map: this.makeSkyTexture(w), side: THREE.BackSide, fog: false })
    );
    this.scene.add(this.skyMesh);

    const sunDisc = new THREE.Mesh(new THREE.CircleGeometry(5.2, 28), new THREE.MeshBasicMaterial({ color: 0xfff3b0, fog: false }));
    sunDisc.position.set(9, 10, -48);
    this.scene.add(sunDisc);
    const sunHalo = new THREE.Mesh(new THREE.CircleGeometry(8.5, 28), new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.24, fog: false }));
    sunHalo.position.set(9, 10, -48.5);
    this.scene.add(sunHalo);

    this.seaMesh = new THREE.Mesh(new THREE.PlaneGeometry(260, 260, 20, 20), this.toonMat(w.sea));
    this.seaMesh.rotation.x = -Math.PI / 2;
    this.seaMesh.position.y = -0.65;
    this.seaMesh.receiveShadow = true;
    this.scene.add(this.seaMesh);

    // Animated sea-foam ring around the island
    this.seaFoam = new THREE.Mesh(
      new THREE.RingGeometry(10.6, 11.4, 4),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.32, side: THREE.DoubleSide })
    );
    this.seaFoam.rotation.x = -Math.PI / 2;
    this.seaFoam.rotation.z = Math.PI / 4;
    this.seaFoam.position.y = -0.6;
    this.scene.add(this.seaFoam);

    // Multi-layered sandy beach + lush island rim
    const sandBase = new THREE.Mesh(new THREE.BoxGeometry(15.6, 0.52, 15.6), this.toonMat(0xfde68a));
    sandBase.position.y = -0.48;
    sandBase.receiveShadow = true;
    this.scene.add(sandBase);

    this.rimMesh = new THREE.Mesh(new THREE.BoxGeometry(14.8, 0.82, 14.8), this.toonMat(w.islandRim));
    this.rimMesh.position.y = -0.26;
    this.rimMesh.receiveShadow = true;
    this.scene.add(this.rimMesh);

    this.courtMesh = new THREE.Mesh(new THREE.BoxGeometry(10.0, 0.22, 10.0), this.toonMat(w.court));
    this.courtMesh.position.y = 0.14;
    this.courtMesh.receiveShadow = true;
    this.scene.add(this.courtMesh);

    // Court crisp markings
    const lineMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const bw = 8.4;
    [[0, -bw / 2, bw, 0.08], [0, bw / 2, bw, 0.08], [-bw / 2, 0, 0.08, bw], [bw / 2, 0, 0.08, bw], [0, 0, bw, 0.06]].forEach(([x, z, sx, sz]) => {
      const lm = new THREE.Mesh(new THREE.BoxGeometry(sx, 0.03, sz), lineMat);
      lm.position.set(x, 0.26, z);
      this.scene.add(lm);
    });

    // Stylized circular dice landing pad at court front-center
    const dicePad = new THREE.Mesh(new THREE.CylinderGeometry(1.18, 1.28, 0.06, 24), this.toonMat(0x1e2452));
    dicePad.position.set(0, 0.25, 2.35);
    dicePad.receiveShadow = true;
    this.scene.add(dicePad);
    const dicePadRing = new THREE.Mesh(new THREE.RingGeometry(1.06, 1.18, 28), new THREE.MeshBasicMaterial({ color: 0xffd426, side: THREE.DoubleSide }));
    dicePadRing.rotation.x = -Math.PI / 2;
    dicePadRing.position.set(0, 0.285, 2.35);
    this.scene.add(dicePadRing);

    // Center court emblem
    const embC = document.createElement('canvas'); embC.width = 512; embC.height = 256;
    const ectx = embC.getContext('2d');
    ectx.fillStyle = '#141736'; ectx.beginPath(); ectx.roundRect(18, 24, 476, 208, 44); ectx.fill();
    ectx.strokeStyle = '#ffd426'; ectx.lineWidth = 14; ectx.stroke();
    ectx.strokeStyle = 'rgba(69,229,255,0.45)'; ectx.lineWidth = 5;
    ectx.beginPath(); ectx.roundRect(34, 40, 444, 176, 32); ectx.stroke();
    ectx.fillStyle = '#ffd426'; ectx.font = '900 74px sans-serif'; ectx.textAlign = 'center';
    ectx.fillText('RICH RALLY', 256, 130);
    ectx.fillStyle = '#45e5ff'; ectx.font = '900 38px sans-serif';
    ectx.fillText('36格 · 肉鸽卡牌大富翁', 256, 192);
    const embTex = new THREE.CanvasTexture(embC); embTex.colorSpace = THREE.SRGBColorSpace; embTex.anisotropy = 4;
    const emb = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 2.2), new THREE.MeshBasicMaterial({ map: embTex, transparent: true }));
    emb.rotation.x = -Math.PI / 2; emb.position.set(0, 0.28, -0.55);
    this.scene.add(emb);

    // Fluffy stylized cartoon clouds drifting in sky
    [[-16, 14, -22, 1.2], [4, 16, -26, 1.45], [19, 13.5, -20, 1.1], [-22, 12.5, -6, 0.95], [22, 15, -4, 1.15]].forEach(([cx, cy, cz, sc], idx) => {
      const cg = new THREE.Group();
      const cloudMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.88, fog: true });
      [[-1.1, 0, 0, 1.0], [0, 0.45, 0.1, 1.35], [1.15, 0.05, -0.05, 0.95], [0.35, -0.15, 0.4, 0.85]].forEach(([ox, oy, oz, r]) => {
        const puff = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 10), cloudMat);
        puff.position.set(ox, oy, oz);
        cg.add(puff);
      });
      cg.scale.setScalar(sc);
      cg.position.set(cx, cy, cz);
      this.scene.add(cg);
      this.clouds.push({ g: cg, baseX: cx, baseY: cy, speed: 0.25 + idx * 0.06, phase: idx * 1.4 });
    });

    // Ambient floating theme motes (gold dust / sakura petals / neon fireflies)
    const moteGeo = new THREE.OctahedronGeometry(0.11, 0);
    for (let i = 0; i < 24; i++) {
      const mm = new THREE.Mesh(moteGeo, new THREE.MeshBasicMaterial({ color: 0xffe066, transparent: true, opacity: 0.72 }));
      const bx = (Math.random() - 0.5) * 20;
      const by = 1.4 + Math.random() * 6.5;
      const bz = (Math.random() - 0.5) * 20;
      mm.position.set(bx, by, bz);
      this.scene.add(mm);
      this.ambientMotes.push({ m: mm, bx, by, bz, phase: Math.random() * 6.28, spd: 0.6 + Math.random() * 0.9 });
    }

    // Palm trees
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

    // Beach umbrellas
    [[-8.2, 1.8], [8.3, -2.2]].forEach(([ux, uz], i) => {
      const ug = new THREE.Group();
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.2, 6), this.toonMat(0xffffff));
      pole.position.y = 1.1; ug.add(pole);
      const top = this.outlinedMesh(new THREE.ConeGeometry(1.3, 0.65, 8), i ? 0x38bdf8 : 0xff4d6d, 1.05);
      top.position.y = 2.1; ug.add(top);
      ug.position.set(ux, -0.1, uz);
      this.scene.add(ug);
    });

    // Cute mascot hot-air balloons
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

    // Distant skyline buildings
    [[-13.5, -14.5, 0xfda4af, 4.6], [-10.0, -15.8, 0xfde68a, 3.8], [13.5, -15.5, 0xfdba74, 4.4], [16.5, -13.5, 0x93c5fd, 5.0]].forEach(([bx, bz, col, h]) => {
      const b = this.outlinedMesh(new THREE.BoxGeometry(2.8, h, 2.4), col, 1.04);
      b.position.set(bx, h / 2 - 0.6, bz);
      this.scene.add(b);
    });

    // Sailboats
    [[-11, -3, 0.5], [11.8, 3, -0.8], [-2.5, -11.5, 0.2]].forEach(([sx, sz, rot], i) => {
      const bg = new THREE.Group();
      bg.add(this.outlinedMesh(new THREE.BoxGeometry(1.5, 0.35, 0.65), 0xffffff, 1.06));
      const sail = this.outlinedMesh(new THREE.ConeGeometry(0.55, 1.6, 3), i % 2 ? 0xff4d6d : 0xffd426, 1.05);
      sail.position.y = 0.95; bg.add(sail);
      bg.position.set(sx, -0.42, sz); bg.rotation.y = rot;
      this.scene.add(bg);
      this.boats.push({ g: bg, baseX: sx, phase: i * 2.1 });
    });

    // 3D Dice on center landing pad
    this.dice3D = this.makeDice3D();
    this.dice3D.position.set(0, 0.87, 2.35);
    this.scene.add(this.dice3D);

    this.diceShadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.76, 20),
      new THREE.MeshBasicMaterial({ color: 0x0b0e24, transparent: true, opacity: 0.32, depthWrite: false })
    );
    this.diceShadow.rotation.x = -Math.PI / 2;
    this.diceShadow.position.set(0, 0.295, 2.35);
    this.scene.add(this.diceShadow);
  }

  makeDice3D() {
    // BoxGeometry face order: [+X, -X, +Y, -Y, +Z, -Z] -> [2, 5, 1, 6, 3, 4]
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
      ctx.beginPath(); ctx.roundRect(12, 12, 232, 232, 34); ctx.fill();
      ctx.strokeStyle = '#e2e8f0'; ctx.lineWidth = 6;
      ctx.beginPath(); ctx.roundRect(22, 22, 212, 212, 26); ctx.stroke();
      const isRed = n === 1 || n === 4;
      const r = n === 1 ? 34 : 23;
      pips[n].forEach(([x, y]) => {
        ctx.fillStyle = isRed ? '#ef233c' : '#141736';
        ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.35)';
        ctx.beginPath(); ctx.arc(x - r * 0.28, y - r * 0.28, r * 0.26, 0, Math.PI * 2); ctx.fill();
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
    m.castShadow = true; m.receiveShadow = true;
    m.quaternion.copy(this.diceFaceQuats[1]);
    return m;
  }

  paintTileTexture(t) {
    const S = this.cb.getState();
    const c = document.createElement('canvas'); c.width = 256; c.height = 256;
    const ctx = c.getContext('2d');
    const isProp = t.type === 'p';
    const owner = isProp && t.owner >= 0 ? S.players[t.owner] : null;
    const isMine = Boolean(owner && owner.human);
    const charIcons = ['🧢', '🎩', '🎀', '🐱'];

    ctx.fillStyle = isMine ? '#ffd426' : (owner ? owner.color : '#141736');
    ctx.fillRect(0, 0, 256, 256);

    ctx.fillStyle = isMine ? '#f0fdf4' : (owner ? '#fffef2' : (isProp ? '#fffdf8' : SPECIAL_COLORS[t.type]));
    ctx.beginPath(); ctx.roundRect(12, 12, 232, 232, 18); ctx.fill();

    if (isProp) {
      // Zone color header with subtle sheen
      ctx.fillStyle = ZONES[t.zone];
      ctx.beginPath(); ctx.roundRect(16, 16, 224, 58, [14, 14, 4, 4]); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      ctx.fillRect(20, 18, 216, 15);
      ctx.fillStyle = '#141736';
      ctx.fillRect(16, 72, 224, 6);

      // Owner badge in top-left corner ("我" for your properties, character emoji for opponents)
      if (owner) {
        ctx.fillStyle = isMine ? '#141736' : owner.color;
        ctx.beginPath(); ctx.arc(46, 45, 24, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = isMine ? '#ffd426' : '#141736';
        ctx.lineWidth = 5; ctx.stroke();
        ctx.textAlign = 'center';
        if (isMine) {
          ctx.fillStyle = '#ffd426';
          ctx.font = '900 28px sans-serif';
          ctx.fillText('我', 46, 55);
        } else {
          ctx.font = '26px sans-serif';
          ctx.fillText(charIcons[owner.id % 4], 46, 54);
        }
      }

      // Stars if built
      if (owner && t.level > 0) {
        ctx.fillStyle = '#fff9c4';
        ctx.strokeStyle = '#141736';
        ctx.lineWidth = 4;
        ctx.font = '900 28px sans-serif';
        ctx.textAlign = 'center';
        const stars = '★'.repeat(t.level);
        ctx.strokeText(stars, 150, 56);
        ctx.fillText(stars, 150, 56);
      }

      // Property name
      ctx.fillStyle = '#141736';
      ctx.font = '900 44px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(t.name, 128, 140);

      // Price / Rent capsule
      ctx.fillStyle = owner ? owner.color : '#171a38';
      ctx.beginPath(); ctx.roundRect(24, 170, 208, 58, 24); ctx.fill();
      ctx.strokeStyle = isMine ? '#ffd426' : '#141736'; ctx.lineWidth = isMine ? 6 : 5; ctx.stroke();
      ctx.fillStyle = owner ? '#141736' : '#ffd426';
      ctx.font = '900 32px sans-serif';
      ctx.fillText(owner ? `${isMine ? '★' : ''}租${fmt(this.cb.getRentOf(t))}` : `¥${fmt(t.price)}`, 128, 211);
    } else {
      // Special tile glossy inner ring
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.lineWidth = 6;
      ctx.beginPath(); ctx.roundRect(22, 22, 212, 212, 16); ctx.stroke();

      const iconMap = { start: '🏁', chance: '❓', tax: '💸', shop: '🏪', forge: '⚒️', jail: '🚔', park: '🎁', bank: '🏦' };
      ctx.textAlign = 'center';
      ctx.font = '76px sans-serif'; ctx.fillText(iconMap[t.type] || '★', 128, 124);
      ctx.fillStyle = '#141736';
      ctx.font = '900 42px sans-serif';
      ctx.fillText(t.name, 128, 202);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }

  buildSpecialLandmark(type) {
    const g = new THREE.Group();
    if (type === 'start') {
      // Celebratory gold & cyan archway with floating crown
      [-0.42, 0.42].forEach(x => {
        const p = this.outlinedMesh(new THREE.CylinderGeometry(0.08, 0.1, 1.35, 8), 0xfff8eb, 1.1);
        p.position.set(x, 0.68, 0); g.add(p);
      });
      const beam = this.outlinedMesh(new THREE.BoxGeometry(1.06, 0.24, 0.22), 0xff3b5c, 1.08);
      beam.position.set(0, 1.38, 0); g.add(beam);
      const crown = this.outlinedMesh(new THREE.OctahedronGeometry(0.24, 0), 0xffd426, 1.1);
      crown.position.set(0, 1.78, 0); g.add(crown);
      this.animatedProps.push({ obj: crown, mode: 'spinBob', baseY: 1.78, phase: 0 });
    } else if (type === 'jail') {
      // Mini cartoon police booth with flashing red/blue siren
      const booth = this.outlinedMesh(new THREE.BoxGeometry(0.86, 0.78, 0.86), 0x64748b, 1.06);
      booth.position.y = 0.39; g.add(booth);
      const roof = this.outlinedMesh(new THREE.BoxGeometry(0.96, 0.16, 0.96), 0x1e293b, 1.06);
      roof.position.y = 0.86; g.add(roof);
      // Mini window bars
      [-0.14, 0, 0.14].forEach(bx => {
        const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.36, 5), this.toonMat(0x0f172a));
        bar.position.set(bx, 0.44, 0.45); g.add(bar);
      });
      const sirenL = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 8), new THREE.MeshBasicMaterial({ color: 0xff2a55 }));
      sirenL.position.set(-0.22, 1.02, 0);
      const sirenR = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 8), new THREE.MeshBasicMaterial({ color: 0x38bdf8 }));
      sirenR.position.set(0.22, 1.02, 0);
      g.add(sirenL, sirenR);
      this.sirenLights.push({ l: sirenL, r: sirenR });
    } else if (type === 'forge') {
      // Anvil + glowing hearth + flickering flame
      const base = this.outlinedMesh(new THREE.CylinderGeometry(0.46, 0.54, 0.32, 8), 0x475569, 1.07);
      base.position.y = 0.16; g.add(base);
      const anvil = this.outlinedMesh(new THREE.BoxGeometry(0.64, 0.24, 0.36), 0x1e293b, 1.08);
      anvil.position.y = 0.44; g.add(anvil);
      const flame = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.46, 6), new THREE.MeshBasicMaterial({ color: 0xff7b00 }));
      flame.position.set(0, 0.78, 0); g.add(flame);
      const innerFlame = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.28, 6), new THREE.MeshBasicMaterial({ color: 0xffe44d }));
      innerFlame.position.set(0, 0.72, 0); g.add(innerFlame);
      this.animatedProps.push({ obj: flame, mode: 'flicker', baseY: 0.78, phase: Math.random() * 6 });
    } else if (type === 'shop') {
      // Cute striped awning card shop
      const body = this.outlinedMesh(new THREE.BoxGeometry(0.84, 0.62, 0.72), 0xfff8eb, 1.06);
      body.position.y = 0.31; g.add(body);
      const awn = this.outlinedMesh(new THREE.BoxGeometry(0.94, 0.16, 0.88), 0x14b8a6, 1.07);
      awn.position.y = 0.68; g.add(awn);
      const sign = this.outlinedMesh(new THREE.BoxGeometry(0.32, 0.44, 0.08), 0x45e5ff, 1.1);
      sign.position.y = 1.08; g.add(sign);
      this.animatedProps.push({ obj: sign, mode: 'spinBob', baseY: 1.08, phase: Math.random() * 6 });
    } else if (type === 'bank') {
      // Classical mini vault with twin pillars + rotating gold coin
      const hall = this.outlinedMesh(new THREE.BoxGeometry(0.92, 0.66, 0.76), 0xfef3c7, 1.05);
      hall.position.y = 0.33; g.add(hall);
      const pediment = this.outlinedMesh(new THREE.ConeGeometry(0.7, 0.36, 4), 0xd97706, 1.06);
      pediment.rotation.y = Math.PI / 4; pediment.position.y = 0.84; g.add(pediment);
      const coin = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.08, 14), this.matGold);
      coin.rotation.x = Math.PI / 2; coin.position.y = 1.28; g.add(coin);
      this.animatedProps.push({ obj: coin, mode: 'spinBob', baseY: 1.28, phase: Math.random() * 6 });
    } else if (type === 'park') {
      // Golden relic treasure chest
      const chest = this.outlinedMesh(new THREE.BoxGeometry(0.76, 0.42, 0.56), 0xb45309, 1.07);
      chest.position.y = 0.21; g.add(chest);
      const lid = this.outlinedMesh(new THREE.CylinderGeometry(0.28, 0.28, 0.76, 8, 1, false, 0, Math.PI), 0xf59e0b, 1.07);
      lid.rotation.z = Math.PI / 2; lid.position.y = 0.42; g.add(lid);
      const gem = this.outlinedMesh(new THREE.OctahedronGeometry(0.2, 0), 0x4ade80, 1.12);
      gem.position.y = 0.92; g.add(gem);
      this.animatedProps.push({ obj: gem, mode: 'spinBob', baseY: 0.92, phase: 1.2 });
    } else if (type === 'chance') {
      // Floating crystal question-mark orb
      const ped = this.outlinedMesh(new THREE.CylinderGeometry(0.3, 0.38, 0.22, 10), 0x1e3a8a, 1.08);
      ped.position.y = 0.11; g.add(ped);
      const orb = this.outlinedMesh(new THREE.OctahedronGeometry(0.28, 0), 0x38bdf8, 1.1);
      orb.position.y = 0.72; g.add(orb);
      this.animatedProps.push({ obj: orb, mode: 'spinBob', baseY: 0.72, phase: Math.random() * 6 });
    } else if (type === 'tax') {
      // Violet tax monument
      const ped = this.outlinedMesh(new THREE.BoxGeometry(0.6, 0.56, 0.6), 0x7c3aed, 1.07);
      ped.position.y = 0.28; g.add(ped);
      const top = this.outlinedMesh(new THREE.OctahedronGeometry(0.24, 0), 0xc4b5fd, 1.1);
      top.position.y = 0.86; g.add(top);
      this.animatedProps.push({ obj: top, mode: 'spinBob', baseY: 0.86, phase: Math.random() * 6 });
    }
    return g;
  }

  buildTiles() {
    const S = this.cb.getState();
    this.tileMeshes.forEach(tm => this.scene.remove(tm.group));
    this.tileMeshes.length = 0;
    this.animatedProps.length = 0;
    this.sirenLights.length = 0;
    this.rotatingStars.length = 0;

    S.tiles.forEach((t, i) => {
      const g = new THREE.Group();
      const pos = tilePos3D(i);
      g.position.set(pos.x, 0, pos.z);

      const topTex = this.paintTileTexture(t);
      const sideMat = this.toonMat(t.type === 'p' ? ZONES[t.zone] : SPECIAL_COLORS[t.type]);
      const topMat = new THREE.MeshStandardMaterial({
        map: topTex,
        roughness: 0.55,
        metalness: 0.02,
        emissive: 0xffffff,
        emissiveMap: topTex,
        emissiveIntensity: 0.14
      });
      const cornerBoost = isCornerIdx(i) ? 1.2 : 1.14;
      const block = new THREE.Mesh(
        new THREE.BoxGeometry(cornerBoost, 0.34, cornerBoost),
        [sideMat, sideMat, topMat, sideMat, sideMat, sideMat]
      );
      block.position.y = 0.17; block.receiveShadow = true; block.castShadow = true;
      block.userData.tileIdx = i;
      g.add(block);

      // Target/highlight beacon (ring + floating arrow cursor)
      const beacon = new THREE.Group();
      const bRing = new THREE.Mesh(
        new THREE.RingGeometry(0.46, 0.66, 24),
        new THREE.MeshBasicMaterial({ color: 0xff3b5c, side: THREE.DoubleSide })
      );
      bRing.rotation.x = -Math.PI / 2; bRing.position.y = 0.36;
      const bArrow = this.outlinedMesh(new THREE.ConeGeometry(0.22, 0.42, 4), 0xff3b5c, 1.1);
      bArrow.rotation.x = Math.PI; bArrow.position.y = 1.45;
      beacon.add(bRing, bArrow);
      beacon.visible = false;
      beacon.userData = { ring: bRing, arrow: bArrow };
      g.add(beacon);

      // Detailed 3D Roadblock prop
      const blockMesh = this.makeRoadblock3D();
      blockMesh.position.set(0, 0.34, 0);
      blockMesh.visible = false;
      g.add(blockMesh);

      // Inner-edge building / special landmark anchor
      const bldgGroup = new THREE.Group();
      const [ix, iz] = inwardDir(i);
      // Push corner landmarks slightly diagonally inward so they don't collide with adjacent rows
      const offsetDist = isCornerIdx(i) ? 1.32 : 1.12;
      if (isCornerIdx(i)) {
        const [gx, gz] = RING_XZ[i];
        bldgGroup.position.set(Math.sign(-gx) * 1.15, 0.26, Math.sign(-gz) * 1.15);
      } else {
        bldgGroup.position.set(ix * offsetDist, 0.26, iz * offsetDist);
      }
      g.add(bldgGroup);

      if (t.type !== 'p') {
        const lm = this.buildSpecialLandmark(t.type);
        bldgGroup.add(lm);
      }

      this.scene.add(g);
      this.tileMeshes.push({ group: g, block, topMat, beacon, bldgGroup, blockMesh, springT: 1 });
      if (t.owner >= 0 || t.block) this.updateTile(i, false);
    });
    this.shadowDirty = true;
  }

  pulseTile(i) {
    const tm = this.tileMeshes[i];
    if (tm) tm.springT = 0;
  }

  updateTile(i, animatePop = true) {
    const S = this.cb.getState();
    const t = S.tiles[i], tm = this.tileMeshes[i];
    if (!tm) return;
    if (tm.topMat.map) tm.topMat.map.dispose();
    const newTex = this.paintTileTexture(t);
    tm.topMat.map = newTex;
    tm.topMat.emissiveMap = newTex;
    tm.topMat.needsUpdate = true;
    tm.blockMesh.visible = !!t.block;

    if (t.type !== 'p') return;
    while (tm.bldgGroup.children.length) tm.bldgGroup.remove(tm.bldgGroup.children[0]);
    if (t.owner >= 0) {
      const ownerObj = S.players[t.owner];
      const col = ownerObj.color;
      const winMat = new THREE.MeshBasicMaterial({ color: 0xfff3a0 });
      const doorMat = this.toonMat(0x7c4a21);

      // Colored ownership base pad under building (with gold border for your own properties)
      const basePad = new THREE.Mesh(new THREE.BoxGeometry(1.04, 0.06, 1.04), this.toonMat(col));
      basePad.position.y = 0.03;
      tm.bldgGroup.add(basePad);
      if (ownerObj.human) {
        const myTrim = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.04, 1.12), new THREE.MeshBasicMaterial({ color: 0xffd426 }));
        myTrim.position.y = 0.02;
        tm.bldgGroup.add(myTrim);
      }

      if (t.level === 0) {
        // Owner flag + cute picket fence posts
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 1.0, 6), this.toonMat(0x141736));
        pole.position.y = 0.5;
        const flag = this.outlinedMesh(new THREE.BoxGeometry(0.58, 0.34, 0.06), col, 1.08);
        flag.position.set(0.3, 0.78, 0);
        const finial = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 8), this.matGold);
        finial.position.y = 1.02;
        [-0.32, 0.32].forEach(fx => {
          const post = this.outlinedMesh(new THREE.BoxGeometry(0.1, 0.28, 0.1), 0xfff8eb, 1.1);
          post.position.set(fx, 0.14, 0.28);
          tm.bldgGroup.add(post);
        });
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.06, 0.06), this.toonMat(0xfff8eb));
        rail.position.set(0, 0.18, 0.28);
        tm.bldgGroup.add(pole, flag, finial, rail);
      } else if (t.level === 1) {
        // Cozy cottage with pitched roof, door, glowing windows, chimney
        const body = this.outlinedMesh(new THREE.BoxGeometry(0.8, 0.58, 0.76), 0xfff8eb, 1.06);
        body.position.y = 0.29;
        const roof = this.outlinedMesh(new THREE.ConeGeometry(0.68, 0.5, 4), col, 1.06);
        roof.rotation.y = Math.PI / 4; roof.position.y = 0.81;
        const chimney = this.outlinedMesh(new THREE.BoxGeometry(0.16, 0.32, 0.16), 0xd97706, 1.08);
        chimney.position.set(0.22, 0.84, -0.14);
        const door = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.32, 0.04), doorMat);
        door.position.set(0, 0.16, 0.39);
        const winL = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.04), winMat);
        winL.position.set(-0.24, 0.34, 0.39);
        const winR = winL.clone(); winR.position.x = 0.24;
        tm.bldgGroup.add(body, roof, chimney, door, winL, winR);
      } else if (t.level === 2) {
        // Two-story Mediterranean villa with balcony, awning, windows, bush
        const body = this.outlinedMesh(new THREE.BoxGeometry(0.9, 1.06, 0.86), 0xfff5e1, 1.05);
        body.position.y = 0.53;
        const roof = this.outlinedMesh(new THREE.ConeGeometry(0.76, 0.52, 4), col, 1.06);
        roof.rotation.y = Math.PI / 4; roof.position.y = 1.3;
        const balcony = this.outlinedMesh(new THREE.BoxGeometry(0.96, 0.12, 0.94), 0xffffff, 1.05);
        balcony.position.y = 0.58;
        const awning = this.outlinedMesh(new THREE.BoxGeometry(0.62, 0.1, 0.24), col, 1.06);
        awning.position.set(0, 0.44, 0.48); awning.rotation.x = 0.28;
        [-0.22, 0.22].forEach(wx => {
          const w1 = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.2, 0.04), winMat);
          w1.position.set(wx, 0.82, 0.44);
          const w2 = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.2, 0.04), winMat);
          w2.position.set(wx, 0.82, -0.44);
          tm.bldgGroup.add(w1, w2);
        });
        const bush = this.outlinedMesh(new THREE.SphereGeometry(0.16, 8, 8), 0x22c55e, 1.08);
        bush.position.set(-0.42, 0.14, 0.42);
        tm.bldgGroup.add(body, roof, balcony, awning, bush);
      } else {
        // Landmark skyscraper with lit window bands, neon crown & spinning gold star
        const base = this.outlinedMesh(new THREE.BoxGeometry(0.96, 0.42, 0.96), 0xbae6fd, 1.05);
        base.position.y = 0.21;
        const tower = this.outlinedMesh(new THREE.BoxGeometry(0.82, 1.72, 0.82), 0xe0f2fe, 1.05);
        tower.position.y = 1.16;
        const crown = this.outlinedMesh(new THREE.BoxGeometry(0.94, 0.22, 0.94), col, 1.06);
        crown.position.y = 2.08;
        const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.06, 0.36, 6), this.toonMat(0x141736));
        spire.position.y = 2.34;
        [0.65, 1.05, 1.45, 1.8].forEach(wy => {
          const strip = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.11, 0.86), winMat);
          strip.position.y = wy;
          tm.bldgGroup.add(strip);
        });
        const star = this.outlinedMesh(new THREE.OctahedronGeometry(0.28, 0), 0xffd426, 1.1);
        star.position.y = 2.66;
        this.rotatingStars.push(star);
        tm.bldgGroup.add(base, tower, crown, spire, star);
      }
      tm.bldgGroup.scale.setScalar(animatePop ? 0.01 : 1);
      tm.bldgGroup.userData.popT = animatePop ? 0 : 1;
    }
    this.shadowDirty = true;
  }

  buildPlayers() {
    const S = this.cb.getState();
    this.playerModels.forEach(pm => this.scene.remove(pm.group));
    this.playerModels.length = 0;

    S.players.forEach((p, idx) => {
      const g = new THREE.Group();
      const body = new THREE.Group();

      // Articulated legs + rounded shoes
      const makeLeg = x => {
        const lg = new THREE.Group();
        lg.position.set(x, 0.24, 0);
        const leg = this.outlinedMesh(new THREE.CylinderGeometry(0.08, 0.08, 0.16, 8), 0x1e293b, 1.12);
        leg.position.y = -0.06;
        const shoe = this.outlinedMesh(new THREE.BoxGeometry(0.18, 0.14, 0.26), p.accent, 1.1);
        shoe.position.set(0, -0.16, 0.04);
        lg.add(leg, shoe);
        return lg;
      };
      const legL = makeLeg(-0.14);
      const legR = makeLeg(0.14);
      body.add(legL, legR);

      // Chibi torso + belt
      const isTwinBun = idx % 4 === 2;
      const torsoGeo = isTwinBun
        ? new THREE.CylinderGeometry(0.18, 0.34, 0.44, 12) // flared mini skirt
        : new THREE.CylinderGeometry(0.21, 0.27, 0.44, 12);
      const torso = this.outlinedMesh(torsoGeo, p.color, 1.08);
      torso.position.y = 0.42; body.add(torso);

      const pGoldMat = this.matGold.clone();
      const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.26, 0.08, 12), this.toonMat(0x141736));
      belt.position.y = 0.34; body.add(belt);
      const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.09, 0.06), pGoldMat);
      buckle.position.set(0, 0.34, 0.25); body.add(buckle);

      // Articulated arms with round hands
      const makeArm = side => {
        const ag = new THREE.Group();
        ag.position.set(side * 0.28, 0.56, 0);
        const sleeve = this.outlinedMesh(new THREE.CapsuleGeometry(0.075, 0.16, 4, 8), p.color, 1.12);
        sleeve.position.set(side * 0.04, -0.1, 0);
        sleeve.rotation.z = side * 0.35;
        const hand = this.outlinedMesh(new THREE.SphereGeometry(0.085, 8, 8), 0xffe0c4, 1.12);
        hand.position.set(side * 0.09, -0.22, 0.02);
        ag.add(sleeve, hand);
        return ag;
      };
      const armL = makeArm(-1);
      const armR = makeArm(1);
      body.add(armL, armR);

      // Scarf / Collar
      const scarf = this.outlinedMesh(new THREE.TorusGeometry(0.2, 0.065, 8, 14), p.accent, 1.1);
      scarf.rotation.x = Math.PI / 2; scarf.position.set(0, 0.63, 0); body.add(scarf);

      // Expressive Chibi Head
      const headGroup = new THREE.Group();
      headGroup.position.y = 0.94;
      const head = this.outlinedMesh(new THREE.SphereGeometry(0.34, 16, 14), 0xffe4cc, 1.07);
      headGroup.add(head);

      // Glossy big anime eyes + white catchlights + rosy cheeks + smile
      const eyeMat = new THREE.MeshBasicMaterial({ color: 0x141736 });
      const shineMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
      const blushMat = new THREE.MeshBasicMaterial({ color: 0xff8fab, transparent: true, opacity: 0.78 });
      [-0.12, 0.12].forEach(ex => {
        const eye = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 10), eyeMat);
        eye.scale.set(0.95, 1.15, 0.65);
        eye.position.set(ex, 0.0, 0.31);
        const shine = new THREE.Mesh(new THREE.SphereGeometry(0.022, 6, 6), shineMat);
        shine.position.set(ex - 0.02, 0.025, 0.355);
        const blush = new THREE.Mesh(new THREE.CircleGeometry(0.055, 10), blushMat);
        blush.position.set(ex * 1.48, -0.075, 0.315);
        blush.rotation.y = ex * 0.65;
        headGroup.add(eye, shine, blush);
      });
      // Cute smile arc
      const smile = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.014, 6, 10, Math.PI), eyeMat);
      smile.rotation.z = Math.PI;
      smile.position.set(0, -0.085, 0.33);
      headGroup.add(smile);

      // Hair cap
      const hair = this.outlinedMesh(
        new THREE.SphereGeometry(0.365, 14, 12, 0, Math.PI * 2, 0, Math.PI * 0.58),
        p.hair, 1.06
      );
      hair.position.set(0, 0.04, -0.02);
      headGroup.add(hair);

      // Signature Character Accessories (4 unique silhouettes!)
      const style = idx % 4;
      if (style === 0) {
        // 小福: Sporty cap + brim + star pin + backpack
        const capCrown = this.outlinedMesh(new THREE.SphereGeometry(0.37, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.45), p.accent, 1.06);
        capCrown.position.set(0, 0.09, 0);
        const brim = this.outlinedMesh(new THREE.BoxGeometry(0.46, 0.06, 0.28), 0xffd426, 1.08);
        brim.position.set(0, 0.14, 0.32); brim.rotation.x = 0.15;
        const pack = this.outlinedMesh(new THREE.BoxGeometry(0.3, 0.28, 0.16), 0xffd426, 1.08);
        pack.position.set(0, 0.46, -0.26);
        headGroup.add(capCrown, brim);
        body.add(pack);
      } else if (style === 1) {
        // 阿财: Tycoon top hat + golden band + cute bowtie
        const hatBrim = this.outlinedMesh(new THREE.CylinderGeometry(0.42, 0.42, 0.06, 14), 0x1e1b4b, 1.07);
        hatBrim.position.y = 0.32;
        const hatTop = this.outlinedMesh(new THREE.CylinderGeometry(0.28, 0.25, 0.34, 14), 0x1e1b4b, 1.07);
        hatTop.position.y = 0.49;
        const hatBand = new THREE.Mesh(new THREE.CylinderGeometry(0.275, 0.265, 0.09, 14), pGoldMat);
        hatBand.position.y = 0.38;
        const bow = this.outlinedMesh(new THREE.BoxGeometry(0.22, 0.09, 0.08), 0xff3b5c, 1.1);
        bow.position.set(0, 0.6, 0.24);
        headGroup.add(hatBrim, hatTop, hatBand);
        body.add(bow);
      } else if (style === 2) {
        // 多多: Twin buns + ribbon rings + golden star clip
        [-0.32, 0.32].forEach(bx => {
          const bun = this.outlinedMesh(new THREE.SphereGeometry(0.16, 12, 10), p.hair, 1.08);
          bun.position.set(bx, 0.28, -0.02);
          const band = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.032, 6, 12), this.toonMat(p.accent));
          band.position.set(bx * 0.88, 0.24, -0.02);
          band.rotation.y = bx > 0 ? -0.6 : 0.6;
          headGroup.add(bun, band);
        });
        const clip = new THREE.Mesh(new THREE.OctahedronGeometry(0.08, 0), pGoldMat);
        clip.position.set(0.2, 0.22, 0.27);
        headGroup.add(clip);
      } else {
        // 金宝: Lucky cat ears headband + golden collar bell
        [-0.22, 0.22].forEach(ex => {
          const ear = this.outlinedMesh(new THREE.ConeGeometry(0.12, 0.24, 4), p.accent, 1.1);
          ear.position.set(ex, 0.38, 0.02);
          ear.rotation.z = ex > 0 ? -0.24 : 0.24;
          const inner = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.14, 4), this.toonMat(0xffe4e6));
          inner.position.set(ex, 0.36, 0.07);
          inner.rotation.z = ex > 0 ? -0.24 : 0.24;
          headGroup.add(ear, inner);
        });
        const bell = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 10), pGoldMat);
        bell.position.set(0, 0.58, 0.24);
        body.add(bell);
      }

      body.add(headGroup);

      // Active turn floating crystal pointer
      const ptr = this.outlinedMesh(new THREE.OctahedronGeometry(0.17, 0), 0xffd426, 1.12);
      ptr.position.y = 1.85; ptr.visible = false;
      body.add(ptr);

      // Active turn glowing ground ring
      const turnRing = new THREE.Mesh(
        new THREE.RingGeometry(0.36, 0.5, 24),
        new THREE.MeshBasicMaterial({ color: 0xffd426, side: THREE.DoubleSide, transparent: true, opacity: 0.9 })
      );
      turnRing.rotation.x = -Math.PI / 2; turnRing.position.y = 0.04; turnRing.visible = false;
      g.add(turnRing);

      // Translucent 3D Shield Aura (visible when p.shields > 0)
      const shieldRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.5, 0.045, 8, 24),
        new THREE.MeshBasicMaterial({ color: 0x45e5ff, transparent: true, opacity: 0.78 })
      );
      shieldRing.position.y = 0.72;
      shieldRing.rotation.x = Math.PI / 2.4;
      shieldRing.visible = false;
      g.add(shieldRing);

      // Mini Cartoon Jail Cage (visible when p.jail > 0)
      const jailCage = new THREE.Group();
      const cageMat = this.toonMat(0x1e293b);
      for (let b = 0; b < 6; b++) {
        const a = (b / 6) * Math.PI * 2;
        const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.35, 6), cageMat);
        bar.position.set(Math.cos(a) * 0.44, 0.68, Math.sin(a) * 0.44);
        jailCage.add(bar);
      }
      const cageTop = new THREE.Mesh(new THREE.TorusGeometry(0.44, 0.035, 6, 18), cageMat);
      cageTop.rotation.x = Math.PI / 2; cageTop.position.y = 1.35;
      jailCage.add(cageTop);
      jailCage.visible = false;
      g.add(jailCage);

      g.add(body);
      g.scale.setScalar(1.26);
      const p0 = tilePos3D(p.pos);
      g.position.set(p0.x, p0.y, p0.z);

      // Collect per-player materials & outline meshes so opponents can cleanly turn translucent on your turn
      const outlineMeshes = [];
      const castMeshes = [];
      const matSet = new Set();
      const fadeMats = [];
      [body, jailCage].forEach(root => {
        root.traverse(obj => {
          if (!obj.isMesh) return;
          if (obj.material === this.outlineMat) {
            outlineMeshes.push(obj);
          } else {
            if (obj.castShadow) castMeshes.push(obj);
            if (obj.material && !matSet.has(obj.material)) {
              matSet.add(obj.material);
              fadeMats.push({
                mat: obj.material,
                baseOpacity: obj.material.opacity ?? 1,
                baseTransparent: Boolean(obj.material.transparent)
              });
            }
          }
        });
      });

      this.scene.add(g);
      this.playerModels.push({
        group: g, body, legL, legR, armL, armR, headGroup,
        ptr, turnRing, shieldRing, jailCage,
        outlineMeshes, castMeshes, fadeMats, isGhost: false,
        targetPos: p0.clone(), hopT: 1
      });
    });

    this.arrangeTitleHeroes();
  }

  setPlayerGhost(pm, ghost) {
    if (pm.isGhost === ghost) return;
    pm.isGhost = ghost;
    pm.outlineMeshes.forEach(m => { m.visible = !ghost; });
    pm.castMeshes.forEach(m => { m.castShadow = !ghost; });
    pm.fadeMats.forEach(entry => {
      entry.mat.transparent = ghost ? true : entry.baseTransparent;
      entry.mat.opacity = ghost ? entry.baseOpacity * 0.22 : entry.baseOpacity;
      entry.mat.depthWrite = !ghost;
      entry.mat.needsUpdate = true;
    });
    if (pm.shieldRing?.material) {
      pm.shieldRing.material.opacity = ghost ? 0.18 : 0.78;
    }
    this.shadowDirty = true;
  }

  arrangeTitleHeroes() {
    if (this.inMatch) return;
    const spots = [
      [3.1, 0.35, 7.6, 2.35, Math.PI + 0.35],
      [5.5, 0.35, 6.2, 1.65, Math.PI + 0.55],
      [1.0, 0.35, 6.0, 1.55, Math.PI + 0.1],
      [4.5, 0.35, 4.4, 1.45, Math.PI + 0.3]
    ];
    this.playerModels.forEach((pm, i) => {
      const sp = spots[i];
      if (!sp) return;
      pm.group.position.set(sp[0], sp[1], sp[2]);
      pm.targetPos.set(sp[0], sp[1], sp[2]);
      pm.group.scale.setScalar(sp[3]);
      pm.group.rotation.y = sp[4];
    });
  }

  syncPlayers(hopId = -1) {
    const S = this.cb.getState();
    const groups = {};
    S.players.filter(p => !p.dead).forEach(p => (groups[p.pos] = groups[p.pos] || []).push(p));
    const OFF = {
      1: [[0, 0]],
      2: [[-0.28, 0], [0.28, 0]],
      3: [[-0.3, -0.15], [0.3, -0.15], [0, 0.28]],
      4: [[-0.28, -0.22], [0.28, -0.22], [-0.28, 0.24], [0.28, 0.24]]
    };
    S.players.forEach((p, idx) => {
      if (p.dead || !this.playerModels[idx]) return;
      const base = tilePos3D(p.pos);
      const g = groups[p.pos], [ox, oz] = OFF[g.length][g.indexOf(p)];
      this.playerModels[idx].targetPos.set(base.x + ox, base.y, base.z + oz);
      if (idx === hopId) {
        this.playerModels[idx].hopT = 0;
        const next = tilePos3D((p.pos + 1) % N_TILES);
        this.playerModels[idx].group.lookAt(next.x, base.y, next.z);
        this.pulseTile(p.pos);
      }
    });
    this.shadowDirty = true;
  }

  updateBeacons() {
    const S = this.cb.getState();
    if (!S) return;
    this.tileMeshes.forEach((tm, i) => {
      const t = S.tiles[i];
      if (S.phase === 'target' && this.cb.isValidTarget(S.target, t)) {
        tm.beacon.visible = true;
        tm.beacon.userData.ring.material.color.setHex(0xff3b5c);
        tm.beacon.userData.arrow.visible = true;
      } else if (S.hl === i) {
        tm.beacon.visible = true;
        tm.beacon.userData.ring.material.color.setHex(0xffd426);
        tm.beacon.userData.arrow.visible = false;
      } else {
        tm.beacon.visible = false;
      }
    });
  }

  // ---------- 3D VFX & PROJECTION ----------
  spawnShockwave(pos, colorHex, maxScale = 2.6) {
    const mat = new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.9, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(this.geoRing, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(pos.x, pos.y + 0.08, pos.z);
    this.scene.add(mesh);
    this.shockwaves.push({ mesh, mat, t: 0, dur: 0.52, maxScale });
  }

  burstCoins(tileIdx, count = 14) {
    const pos = tilePos3D(tileIdx);
    this.spawnShockwave(pos, 0xffd426, 2.2);
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(this.geoCoin, this.matGold);
      m.position.set(pos.x, pos.y + 0.45, pos.z);
      const a = Math.random() * Math.PI * 2;
      const spd = 1.4 + Math.random() * 2.4;
      this.scene.add(m);
      this.particles.push({
        mesh: m, disposeMat: false,
        vx: Math.cos(a) * spd, vy: 4.5 + Math.random() * 3.0, vz: Math.sin(a) * spd,
        rotX: 8 + Math.random() * 6, rotY: 10 + Math.random() * 6,
        grav: 13.5, t: 0, dur: 0.95 + Math.random() * 0.25
      });
    }
  }

  burstConfetti(tileIdx, colorHex = 0xffd426, count = 18) {
    const pos = tilePos3D(tileIdx);
    this.spawnShockwave(pos, colorHex, 2.5);
    const palette = [colorHex, 0xffd426, 0x45e5ff, 0xff4d6d, 0x4ade80];
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: palette[i % palette.length] });
      const m = new THREE.Mesh(this.geoCube, mat);
      m.position.set(pos.x, pos.y + 0.55, pos.z);
      const a = Math.random() * Math.PI * 2;
      const spd = 1.6 + Math.random() * 2.8;
      this.scene.add(m);
      this.particles.push({
        mesh: m, disposeMat: true,
        vx: Math.cos(a) * spd, vy: 4.8 + Math.random() * 3.2, vz: Math.sin(a) * spd,
        rotX: 10, rotY: 12,
        grav: 11.5, t: 0, dur: 0.9 + Math.random() * 0.3
      });
    }
  }

  burstExplosion(tileIdx) {
    const pos = tilePos3D(tileIdx);
    this.spawnShockwave(pos, 0xff3b5c, 3.1);
    this.shake(0.42);
    const cols = [0xff3b5c, 0xff8c00, 0xffd426, 0x334155];
    for (let i = 0; i < 20; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: cols[i % cols.length] });
      const m = new THREE.Mesh(this.geoCube, mat);
      m.scale.setScalar(1.3);
      m.position.set(pos.x, pos.y + 0.5, pos.z);
      const a = Math.random() * Math.PI * 2;
      const spd = 2.4 + Math.random() * 3.4;
      this.scene.add(m);
      this.particles.push({
        mesh: m, disposeMat: true,
        vx: Math.cos(a) * spd, vy: 4.2 + Math.random() * 3.6, vz: Math.sin(a) * spd,
        rotX: 14, rotY: 14,
        grav: 14.0, t: 0, dur: 0.8 + Math.random() * 0.25
      });
    }
  }

  burstPortal(tileIdx) {
    const pos = tilePos3D(tileIdx);
    this.spawnShockwave(pos, 0x45e5ff, 2.8);
    this.spawnShockwave(new THREE.Vector3(pos.x, pos.y + 0.7, pos.z), 0xc084fc, 2.1);
    for (let i = 0; i < 16; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: i % 2 ? 0x45e5ff : 0xc084fc });
      const m = new THREE.Mesh(this.geoCube, mat);
      const a = (i / 16) * Math.PI * 2;
      m.position.set(pos.x + Math.cos(a) * 0.65, pos.y + 0.2, pos.z + Math.sin(a) * 0.65);
      this.scene.add(m);
      this.particles.push({
        mesh: m, disposeMat: true,
        vx: -Math.cos(a) * 0.4, vy: 3.6 + Math.random() * 2.2, vz: -Math.sin(a) * 0.4,
        rotX: 8, rotY: 12,
        grav: 1.5, t: 0, dur: 0.75
      });
    }
  }

  burstShield(tileIdx) {
    const pos = tilePos3D(tileIdx);
    this.spawnShockwave(pos, 0x45e5ff, 2.8);
    this.spawnShockwave(new THREE.Vector3(pos.x, pos.y + 0.55, pos.z), 0x7dd3fc, 2.2);
  }

  shake(amp = 0.35) {
    this.shakeAmp = Math.max(this.shakeAmp, amp);
  }

  projectTileToScreen(tileIdx, yOffset = 1.65) {
    const v = tilePos3D(tileIdx);
    v.y += yOffset;
    v.project(this.camera);
    const r = this.container.getBoundingClientRect();
    return {
      x: (v.x * 0.5 + 0.5) * r.width,
      y: (-v.y * 0.5 + 0.5) * r.height
    };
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

    // Recolor ambient motes per theme (gold dust / sakura pink / neon cyan-magenta)
    const moteCols = idx === 1 ? [0xffb7d5, 0xffd6e7] : (idx === 2 ? [0x45e5ff, 0xe879f9] : [0xffe066, 0xffa94d]);
    this.ambientMotes.forEach((am, i) => am.m.material.color.setHex(moteCols[i % moteCols.length]));
  }

  setInMatch(flag) {
    this.inMatch = flag;
    if (flag) {
      this.playerModels.forEach(pm => pm.group.scale.setScalar(1.26));
    } else {
      this.arrangeTitleHeroes();
    }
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
    const frontOffset = 6.25 * Math.cos(elevRad);
    const neededH = boardHalfSpan / hTan + frontOffset;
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
      if (this.dragDist > 10 || !this.inMatch) return;
      const S = this.cb.getState();
      if (!S) return;
      const rect = el.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, this.camera);
      const hits = raycaster.intersectObjects(this.tileMeshes.map(t => t.block));
      if (!hits.length) return;
      const idx = hits[0].object.userData.tileIdx;
      if (S.phase === 'target') this.cb.onTileClick(idx);
      else if (this.cb.onTileInspect) this.cb.onTileInspect(idx);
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

  animate(now = 0) {
    requestAnimationFrame(ts => this.animate(ts));
    if (this.pageHidden) return;

    // Smart frame rate cap: 60fps desktop high-quality; 30fps active / 15fps idle in power-save mode
    const isActiveAnim = this.dragging || this.activePointers.size > 0 ||
      this.animDice.active || this.animDice.landing ||
      this.particles.length > 0 || this.shockwaves.length > 0 ||
      this.shakeAmp > 0.01 ||
      this.playerModels.some(pm => pm.hopT < 1) ||
      this.tileMeshes.some(tm => tm.springT < 1 || (tm.bldgGroup.userData.popT !== undefined && tm.bldgGroup.userData.popT < 1));

    const targetFps = this.powerSave ? (isActiveAnim ? 30 : 15) : 60;
    const minFrameMs = 1000 / targetFps;
    if (now && this.lastRenderTime && (now - this.lastRenderTime) < (minFrameMs - 1.5)) {
      return;
    }
    this.lastRenderTime = now;

    const dt = Math.min(0.08, this.clock.getDelta());
    const t = this.clock.elapsedTime;
    const S = this.cb.getState();

    // Environment animations
    if (this.ferrisWheel) this.ferrisWheel.rotation.z += dt * 0.24;
    if (this.seaFoam) {
      const fPulse = 1 + Math.sin(t * 1.6) * 0.025;
      this.seaFoam.scale.set(fPulse, fPulse, 1);
      this.seaFoam.material.opacity = 0.24 + Math.sin(t * 1.6) * 0.1;
    }
    this.balloons.forEach(b => { b.g.position.y = b.baseY + Math.sin(t * 1.1 + b.phase) * 0.55; });
    this.boats.forEach(b => { b.g.position.x = b.baseX + Math.sin(t * 0.35 + b.phase) * 1.4; b.g.rotation.z = Math.sin(t * 2 + b.phase) * 0.05; });
    this.palmTops.forEach((f, i) => { f.rotation.z = Math.sin(t * 1.4 + i) * 0.055; });
    this.clouds.forEach(c => {
      c.g.position.x = c.baseX + Math.sin(t * 0.12 * c.speed + c.phase) * 3.5;
      c.g.position.y = c.baseY + Math.sin(t * 0.6 + c.phase) * 0.35;
    });
    this.ambientMotes.forEach(am => {
      am.m.position.x = am.bx + Math.sin(t * am.spd + am.phase) * 1.2;
      am.m.position.y = am.by + Math.cos(t * am.spd * 0.8 + am.phase) * 0.7;
      am.m.rotation.y += dt * 1.6;
      am.m.rotation.x += dt * 1.1;
    });
    this.animatedProps.forEach(ap => {
      if (ap.mode === 'spinBob') {
        ap.obj.rotation.y += dt * 1.8;
        ap.obj.position.y = ap.baseY + Math.sin(t * 2.8 + ap.phase) * 0.1;
      } else if (ap.mode === 'flicker') {
        const s = 0.88 + Math.sin(t * 14 + ap.phase) * 0.18;
        ap.obj.scale.set(1, s, 1);
      }
    });
    const sirenRedOn = Math.floor(t * 5) % 2 === 0;
    this.sirenLights.forEach(sl => {
      sl.l.scale.setScalar(sirenRedOn ? 1.28 : 0.75);
      sl.r.scale.setScalar(sirenRedOn ? 0.75 : 1.28);
    });
    this.rotatingStars.forEach(st => { st.rotation.y += dt * 2.1; });

    // Tile pops, beacons, roadblock blink & tactile spring
    this.tileMeshes.forEach(tm => {
      if (tm.bldgGroup.userData.popT !== undefined && tm.bldgGroup.userData.popT < 1) {
        tm.bldgGroup.userData.popT = Math.min(1, tm.bldgGroup.userData.popT + dt * 3.8);
        const s = tm.bldgGroup.userData.popT;
        const bounce = s < 0.7 ? (s / 0.7) * 1.18 : 1.18 - ((s - 0.7) / 0.3) * 0.18;
        tm.bldgGroup.scale.setScalar(bounce);
      }
      if (tm.springT < 1) {
        tm.springT = Math.min(1, tm.springT + dt * 5.5);
        tm.block.position.y = 0.17 - Math.sin(tm.springT * Math.PI) * 0.09;
      }
      if (tm.beacon.visible) {
        tm.beacon.userData.ring.scale.setScalar(0.92 + Math.sin(t * 7) * 0.14);
        if (tm.beacon.userData.arrow.visible) {
          tm.beacon.userData.arrow.position.y = 1.48 + Math.sin(t * 7) * 0.22;
          tm.beacon.userData.arrow.rotation.y += dt * 3.2;
        }
      }
      if (tm.blockMesh.visible && tm.blockMesh.userData.bulb) {
        tm.blockMesh.userData.bulb.scale.setScalar(0.85 + Math.abs(Math.sin(t * 6)) * 0.45);
      }
    });

    // Articulated Q-Chibi character animations (squash-stretch hop, arm/leg swing, shield, jail & turn-clarity ghosting)
    if (S) {
      const isMyActionTurn = this.inMatch && !S.over && Boolean(S.players[S.turn]?.human) && (S.phase === 'human' || S.phase === 'target');
      this.playerModels.forEach((pm, i) => {
        const p = S.players[i];
        pm.group.visible = !p.dead;
        if (p.dead) return;
        pm.group.position.lerp(pm.targetPos, Math.min(1, dt * 13));

        // During your turn, make other players compact & translucent so they never block board tiles
        const ghostOther = isMyActionTurn && i !== S.turn;
        this.setPlayerGhost(pm, ghostOther);
        if (this.inMatch) {
          const targetScale = ghostOther ? 0.68 : 1.26;
          const curScale = pm.group.scale.x;
          if (Math.abs(curScale - targetScale) > 0.005) {
            pm.group.scale.setScalar(THREE.MathUtils.lerp(curScale, targetScale, Math.min(1, dt * 10)));
          }
        }

        if (pm.hopT < 1) {
          pm.hopT = Math.min(1, pm.hopT + dt * 5.2);
          const h = pm.hopT;
          pm.body.position.y = Math.sin(h * Math.PI) * 1.05;
          // Squash & stretch
          const sy = h < 0.18 ? 0.86 : (h > 0.84 ? 0.88 : 1.12);
          const sxz = 1 / Math.sqrt(sy);
          pm.body.scale.set(sxz, sy, sxz);
          // Energetic arm & leg swing
          const swing = Math.sin(h * Math.PI * 2) * 0.72;
          pm.armL.rotation.x = swing;
          pm.armR.rotation.x = -swing;
          pm.legL.rotation.x = -swing * 0.85;
          pm.legR.rotation.x = swing * 0.85;
        } else {
          const idleBob = Math.sin(t * 3.4 + i * 1.3);
          pm.body.position.y = Math.abs(idleBob) * 0.08;
          pm.body.scale.set(1, 1 + idleBob * 0.025, 1);
          pm.armL.rotation.x = Math.sin(t * 2.6 + i) * 0.16;
          pm.armR.rotation.x = -Math.sin(t * 2.6 + i) * 0.16;
          pm.legL.rotation.x = 0;
          pm.legR.rotation.x = 0;
        }

        const isActive = this.inMatch && !S.over && i === S.turn;
        pm.ptr.visible = isActive;
        pm.turnRing.visible = isActive;
        if (isActive) {
          pm.ptr.position.y = 1.85 + Math.sin(t * 6.5) * 0.14;
          pm.ptr.rotation.y += dt * 3.4;
          pm.turnRing.scale.setScalar(0.95 + Math.sin(t * 6) * 0.1);
        }

        pm.shieldRing.visible = this.inMatch && p.shields > 0;
        if (pm.shieldRing.visible) {
          pm.shieldRing.rotation.z += dt * 2.2;
          pm.shieldRing.position.y = 0.72 + Math.sin(t * 4) * 0.08;
        }
        pm.jailCage.visible = this.inMatch && p.jail > 0;
      });
    }

    // 3D VFX Particles & Shockwaves
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.t += dt;
      if (pt.t >= pt.dur) {
        this.scene.remove(pt.mesh);
        if (pt.disposeMat) pt.mesh.material.dispose();
        this.particles.splice(i, 1);
        continue;
      }
      pt.vy -= pt.grav * dt;
      pt.mesh.position.x += pt.vx * dt;
      pt.mesh.position.y += pt.vy * dt;
      pt.mesh.position.z += pt.vz * dt;
      if (pt.mesh.position.y < 0.34) {
        pt.mesh.position.y = 0.34;
        pt.vy = Math.abs(pt.vy) * 0.42;
        pt.vx *= 0.75; pt.vz *= 0.75;
      }
      pt.mesh.rotation.x += pt.rotX * dt;
      pt.mesh.rotation.y += pt.rotY * dt;
      const fade = 1 - Math.max(0, (pt.t / pt.dur - 0.65) / 0.35);
      pt.mesh.scale.setScalar(Math.max(0.01, fade));
    }

    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const sw = this.shockwaves[i];
      sw.t += dt;
      if (sw.t >= sw.dur) {
        this.scene.remove(sw.mesh);
        sw.mat.dispose();
        this.shockwaves.splice(i, 1);
        continue;
      }
      const p = sw.t / sw.dur;
      const ease = 1 - Math.pow(1 - p, 3);
      sw.mesh.scale.setScalar(0.5 + ease * sw.maxScale);
      sw.mat.opacity = (1 - p) * 0.85;
    }

    // 3D Dice animation
    if (this.dice3D) {
      const restY = 0.87;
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

    // Responsive 3D Camera Framing + Screen Shake
    const aspect = Math.max(0.35, this.camera.aspect || 1);
    const portraitBlend = THREE.MathUtils.clamp((1.15 - aspect) / 0.65, 0, 1);

    if (!this.inMatch) {
      const sway = Math.sin(t * 0.35) * (1.4 - portraitBlend * 0.5);
      const distBoost = 1 + portraitBlend * 0.55;
      this.camTargetPos.set(sway + 1.8 * (1 - portraitBlend * 0.7), 5.2 + portraitBlend * 4.2, 17.2 * distBoost);
      this.camTargetLook.set(-1.2 * (1 - portraitBlend * 0.8), 2.2 - portraitBlend * 0.8, -3.5 + portraitBlend * 2.5);
      if (this.scene.fog) { this.scene.fog.near = 36; this.scene.fog.far = 110; }
    } else if (this.camMode === 0) {
      const elev = THREE.MathUtils.lerp(0.475, 0.86, portraitBlend);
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
      const elev = THREE.MathUtils.lerp(1.21, 1.28, portraitBlend);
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
    if (this.shakeAmp > 0.005) {
      this.camera.position.x += (Math.random() - 0.5) * this.shakeAmp;
      this.camera.position.y += (Math.random() - 0.5) * this.shakeAmp;
      this.shakeAmp *= Math.pow(0.02, dt);
    } else {
      this.shakeAmp = 0;
    }
    this.camera.lookAt(this.camTargetLook);
    if (this.powerSave) {
      if (this.shadowDirty || isActiveAnim) {
        this.renderer.shadowMap.needsUpdate = true;
        this.shadowDirty = false;
      }
    }
    this.renderer.render(this.scene, this.camera);
  }
}
