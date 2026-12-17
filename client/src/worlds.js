import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

/**
 * Pillar 5 · Distinct 3-World Handcrafted 3D Diorama Environments
 *  0: Sunset Harbor (Lighthouse + Rotating Beam + Pier + Seagulls + Palms/Umbrellas/Sailboats)
 *  1: Sakura Park   (Floating Torii + 3-Tier Pagoda + 6 Sakura Blossom Trees + Stone Lanterns + River Lanterns + Falling Petals)
 *  2: Neon Bay      (Twin Holo Spires + Dancing Equalizer Bars + 6 Crystal Trees + Cyber Hover-Yachts + Synth Moon)
 */

function toyMat(color, opts = {}, powerSave = false) {
  if (powerSave) {
    return new THREE.MeshStandardMaterial({
      color,
      roughness: opts.roughness ?? 0.46,
      metalness: opts.metalness ?? 0.04,
      ...opts
    });
  }
  return new THREE.MeshPhysicalMaterial({
    color,
    roughness: opts.roughness ?? 0.40,
    metalness: opts.metalness ?? 0.04,
    clearcoat: opts.clearcoat ?? 0.36,
    clearcoatRoughness: opts.clearcoatRoughness ?? 0.32,
    ...opts
  });
}

function mOf(geo, mat, shadow = true) {
  const m = new THREE.Mesh(geo, mat);
  if (shadow) {
    m.castShadow = true;
    m.receiveShadow = true;
  }
  return m;
}

// ---------- SHARED BUILDING BLOCKS (also exported for 360° Studio Pillar 5) ----------

export function createLighthouse(powerSave = false) {
  const g = new THREE.Group();
  const white = toyMat(0xfff9ef, {}, powerSave);
  const red = toyMat(0xff5964, { clearcoat: 0.45 }, powerSave);
  const rock = toyMat(0xc9b8a3, { roughness: 0.68, clearcoat: 0.08 }, powerSave);
  const gold = toyMat(0xffd24c, { roughness: 0.22, metalness: 0.62 }, powerSave);
  const glow = new THREE.MeshStandardMaterial({ color: 0xfff7bd, emissive: 0xffd166, emissiveIntensity: 1.8 });

  // Rocky islet base
  const islet = mOf(new THREE.CylinderGeometry(1.75, 2.25, 0.72, 20), rock);
  islet.position.y = 0.22;
  g.add(islet);

  // Tapered striped tower (5 smooth rings)
  const stripes = [
    [0.92, 1.08, 0.9, 0.95, white],
    [0.78, 0.92, 0.85, 1.80, red],
    [0.66, 0.78, 0.85, 2.62, white],
    [0.56, 0.66, 0.82, 3.42, red],
    [0.50, 0.56, 0.65, 4.12, white]
  ];
  stripes.forEach(([rt, rb, h, y, mat]) => {
    const seg = mOf(new THREE.CylinderGeometry(rt, rb, h, 22), mat);
    seg.position.y = y;
    g.add(seg);
  });

  // Balcony deck + lantern room + dome cap
  const gallery = mOf(new THREE.CylinderGeometry(0.76, 0.68, 0.16, 22), red);
  gallery.position.y = 4.50;
  const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.64, 18), glow);
  lamp.position.y = 4.90;
  const roof = mOf(new THREE.SphereGeometry(0.50, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.52), red);
  roof.position.y = 5.20;
  const finial = mOf(new THREE.SphereGeometry(0.13, 12, 10), gold);
  finial.position.y = 5.76;

  // Rotating warm lighthouse searchlight beam
  const beamPivot = new THREE.Group();
  beamPivot.position.y = 4.92;
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xffe885, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide
  });
  [-1, 1].forEach(dir => {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(1.15, 7.2, 18, 1, true), beamMat);
    cone.rotation.z = dir * (Math.PI / 2);
    cone.position.x = dir * 3.8;
    beamPivot.add(cone);
  });
  g.add(gallery, lamp, roof, finial, beamPivot);

  return { group: g, beamPivot };
}

export function createSakuraTree(lean = 1, powerSave = false) {
  const g = new THREE.Group();
  const bark = toyMat(0x6e473b, { roughness: 0.68, clearcoat: 0.08 }, powerSave);
  const pinkA = toyMat(0xffb7d5, { roughness: 0.52, clearcoat: 0.22 }, powerSave);
  const pinkB = toyMat(0xffd6e8, { roughness: 0.48, clearcoat: 0.25 }, powerSave);
  const pinkC = toyMat(0xff8fb8, { roughness: 0.50, clearcoat: 0.22 }, powerSave);

  // Curved organic trunk
  const pts = [
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0.14 * lean, 0.72, 0.04),
    new THREE.Vector3(0.28 * lean, 1.48, -0.05),
    new THREE.Vector3(0.18 * lean, 2.05, 0.02)
  ];
  const trunk = mOf(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 14, 0.14, 10, false), bark);
  const root = mOf(new THREE.CylinderGeometry(0.16, 0.28, 0.34, 12), bark);
  root.position.y = 0.16;
  g.add(trunk, root);

  // Lush marshmallow cherry blossom canopy puffs
  const canopy = new THREE.Group();
  canopy.position.set(0.18 * lean, 2.15, 0);
  const puffs = [
    [0, 0.28, 0, 0.78, pinkA],
    [-0.58, 0.05, 0.28, 0.58, pinkB],
    [0.62, 0.08, -0.18, 0.62, pinkC],
    [0.12, 0.14, 0.58, 0.52, pinkB],
    [-0.18, 0.04, -0.56, 0.54, pinkA],
    [0.24, 0.62, 0.12, 0.48, pinkB]
  ];
  puffs.forEach(([px, py, pz, r, mat]) => {
    const s = mOf(new THREE.SphereGeometry(r, 16, 12), mat);
    s.scale.set(1.12, 0.86, 1.08);
    s.position.set(px, py, pz);
    canopy.add(s);
  });
  g.add(canopy);
  return { group: g, canopy };
}

export function createToriiGate(powerSave = false) {
  const g = new THREE.Group();
  const verm = toyMat(0xff4d5a, { clearcoat: 0.45 }, powerSave);
  const ink = toyMat(0x2d2a32, { roughness: 0.45 }, powerSave);
  const gold = toyMat(0xffd24c, { roughness: 0.24, metalness: 0.6 }, powerSave);

  [-1.35, 1.35].forEach(x => {
    const foot = mOf(new THREE.CylinderGeometry(0.24, 0.30, 0.55, 14), ink);
    foot.position.set(x, 0.27, 0);
    const col = mOf(new THREE.CylinderGeometry(0.17, 0.21, 3.15, 16), verm);
    col.position.set(x, 1.92, 0);
    g.add(foot, col);
  });

  // Lower nuki beam + upper kasagi lintel with dark curved roof cap
  const nuki = mOf(new RoundedBoxGeometry(3.6, 0.22, 0.22, 2, 0.06), verm);
  nuki.position.y = 2.75;
  const kasagi = mOf(new RoundedBoxGeometry(4.25, 0.28, 0.34, 2, 0.08), verm);
  kasagi.position.y = 3.45;
  const cap = mOf(new RoundedBoxGeometry(4.48, 0.18, 0.42, 2, 0.07), ink);
  cap.position.y = 3.66;
  const plaque = mOf(new RoundedBoxGeometry(0.46, 0.66, 0.14, 2, 0.04), ink);
  plaque.position.y = 3.08;
  const plaqueGold = mOf(new RoundedBoxGeometry(0.32, 0.48, 0.16, 2, 0.03), gold);
  plaqueGold.position.y = 3.08;
  g.add(nuki, kasagi, cap, plaque, plaqueGold);
  return g;
}

export function createSakuraPagoda(powerSave = false) {
  const g = new THREE.Group();
  const wall = toyMat(0xfff7ee, {}, powerSave);
  const roof = toyMat(0xf4607c, { clearcoat: 0.42 }, powerSave);
  const stone = toyMat(0xd6c7b8, { roughness: 0.64 }, powerSave);
  const gold = toyMat(0xffd24c, { roughness: 0.22, metalness: 0.62 }, powerSave);
  const win = new THREE.MeshStandardMaterial({ color: 0xffe8a3, emissive: 0xffc857, emissiveIntensity: 1.1 });

  const base = mOf(new RoundedBoxGeometry(3.2, 0.55, 3.2, 2, 0.14), stone);
  base.position.y = 0.28;
  g.add(base);

  const tiers = [
    { w: 2.35, h: 1.05, rw: 3.15, y: 1.08 },
    { w: 1.85, h: 0.92, rw: 2.55, y: 2.32 },
    { w: 1.38, h: 0.80, rw: 1.98, y: 3.42 }
  ];
  tiers.forEach(tr => {
    const body = mOf(new RoundedBoxGeometry(tr.w, tr.h, tr.w, 2, 0.12), wall);
    body.position.y = tr.y;
    const wGlow = new THREE.Mesh(new RoundedBoxGeometry(tr.w * 0.48, tr.h * 0.46, tr.w + 0.05, 2, 0.04), win);
    wGlow.position.y = tr.y;
    const eave = mOf(new RoundedBoxGeometry(tr.rw, 0.24, tr.rw, 2, 0.09), roof);
    eave.position.y = tr.y + tr.h * 0.5 + 0.1;
    g.add(body, wGlow, eave);
  });

  const spire = mOf(new THREE.CylinderGeometry(0.05, 0.12, 1.05, 12), gold);
  spire.position.y = 4.48;
  const orb = mOf(new THREE.SphereGeometry(0.18, 12, 10), gold);
  orb.position.y = 5.05;
  g.add(spire, orb);
  return g;
}

export function createStoneLantern(powerSave = false) {
  const g = new THREE.Group();
  const stone = toyMat(0xd4c6b8, { roughness: 0.7, clearcoat: 0.08 }, powerSave);
  const glow = new THREE.MeshStandardMaterial({ color: 0xfff5c0, emissive: 0xffb703, emissiveIntensity: 1.7 });

  const base = mOf(new THREE.CylinderGeometry(0.24, 0.30, 0.22, 8), stone);
  base.position.y = 0.11;
  const post = mOf(new THREE.CylinderGeometry(0.12, 0.14, 0.65, 10), stone);
  post.position.y = 0.52;
  const box = new THREE.Mesh(new RoundedBoxGeometry(0.32, 0.34, 0.32, 2, 0.05), glow);
  box.position.y = 0.98;
  const cap = mOf(new THREE.ConeGeometry(0.38, 0.28, 6), stone);
  cap.position.y = 1.28;
  g.add(base, post, box, cap);
  return g;
}

export function createNeonCrystalTree(colHex = 0x38bdf8, powerSave = false) {
  const g = new THREE.Group();
  const trunk = toyMat(0x272052, { roughness: 0.32, clearcoat: 0.6 }, powerSave);
  const crystalMat = new THREE.MeshPhysicalMaterial({
    color: colHex,
    emissive: colHex,
    emissiveIntensity: 0.72,
    roughness: 0.14,
    clearcoat: 1.0
  });

  const stem = mOf(new THREE.CylinderGeometry(0.12, 0.22, 1.9, 10), trunk);
  stem.position.y = 0.95;
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.035, 8, 20), crystalMat);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 1.15;
  g.add(stem, ring);

  const crown = new THREE.Group();
  crown.position.y = 2.05;
  const shards = [
    [0, 0.35, 0, 0.52, 1.35, 0, 0],
    [-0.42, 0.08, 0.22, 0.34, 1.05, 0.35, 0.2],
    [0.44, 0.10, -0.18, 0.36, 1.1, -0.32, -0.18],
    [0.10, 0.06, 0.42, 0.30, 0.95, 0.15, 0.35],
    [-0.14, 0.04, -0.40, 0.32, 0.98, -0.15, -0.32]
  ];
  shards.forEach(([x, y, z, r, sy, rz, rx]) => {
    const sh = new THREE.Mesh(new THREE.OctahedronGeometry(r, 0), crystalMat);
    sh.scale.set(0.82, sy, 0.82);
    sh.position.set(x, y, z);
    sh.rotation.set(rx, 0, rz);
    crown.add(sh);
  });
  g.add(crown);
  return { group: g, crown };
}

export function createNeonSpire(accentHex = 0x38bdf8, powerSave = false) {
  const g = new THREE.Group();
  const body = toyMat(0x1f1947, { roughness: 0.28, clearcoat: 0.72 }, powerSave);
  const neon = new THREE.MeshStandardMaterial({ color: accentHex, emissive: accentHex, emissiveIntensity: 1.55 });
  const pink = new THREE.MeshStandardMaterial({ color: 0xf472b6, emissive: 0xf472b6, emissiveIntensity: 1.45 });

  const base = mOf(new RoundedBoxGeometry(2.6, 1.2, 2.6, 2, 0.18), body);
  base.position.y = 0.6;
  const mid = mOf(new RoundedBoxGeometry(1.85, 2.8, 1.85, 2, 0.16), body);
  mid.position.y = 2.4;
  const top = mOf(new RoundedBoxGeometry(1.15, 1.5, 1.15, 2, 0.14), body);
  top.position.y = 4.35;
  const needle = mOf(new THREE.CylinderGeometry(0.05, 0.14, 1.45, 10), neon, false);
  needle.position.y = 5.6;
  g.add(base, mid, top, needle);

  // Horizontal neon rib strips
  [1.4, 2.2, 3.0, 3.8, 4.6].forEach((ry, i) => {
    const w = ry < 3.5 ? 1.94 : 1.24;
    const strip = new THREE.Mesh(new RoundedBoxGeometry(w, 0.11, w, 2, 0.04), i % 2 ? pink : neon);
    strip.position.y = ry;
    g.add(strip);
  });

  // Orbiting holo halo ring
  const holoRing = new THREE.Mesh(new THREE.TorusGeometry(1.45, 0.065, 10, 32), neon);
  holoRing.position.y = 4.4;
  holoRing.rotation.x = Math.PI / 2.8;
  g.add(holoRing);

  return { group: g, holoRing };
}

export function createEqualizerCluster(powerSave = false) {
  const g = new THREE.Group();
  const base = mOf(new RoundedBoxGeometry(2.4, 0.24, 0.9, 2, 0.08), toyMat(0x1b153d, {}, powerSave));
  base.position.y = 0.12;
  g.add(base);

  const cols = [0x38bdf8, 0x818cf8, 0xe879f9, 0xf472b6, 0x2dd4bf];
  const bars = [];
  cols.forEach((col, i) => {
    const mat = new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 1.35, roughness: 0.2 });
    const bar = new THREE.Mesh(new RoundedBoxGeometry(0.32, 1.0, 0.36, 2, 0.06), mat);
    bar.position.set((i - 2) * 0.44, 0.72, 0);
    g.add(bar);
    bars.push({ mesh: bar, phase: i * 0.95 });
  });
  return { group: g, bars };
}

export function createCyberYacht(accentHex = 0x38bdf8, powerSave = false) {
  const g = new THREE.Group();
  const hull = mOf(new RoundedBoxGeometry(1.9, 0.34, 0.82, 2, 0.16), toyMat(0x1e1b4b, { clearcoat: 0.8 }, powerSave));
  const neon = new THREE.MeshStandardMaterial({ color: accentHex, emissive: accentHex, emissiveIntensity: 1.6 });
  const trim = new THREE.Mesh(new RoundedBoxGeometry(1.96, 0.09, 0.86, 2, 0.04), neon);
  trim.position.y = -0.04;
  const cabin = mOf(new RoundedBoxGeometry(0.92, 0.34, 0.56, 2, 0.14), toyMat(0x312e81, { clearcoat: 0.9 }, powerSave));
  cabin.position.set(-0.1, 0.28, 0);
  const visor = new THREE.Mesh(new RoundedBoxGeometry(0.45, 0.16, 0.58, 2, 0.05), neon);
  visor.position.set(0.18, 0.28, 0);
  g.add(hull, trim, cabin, visor);
  return g;
}

/**
 * Build the 3 world-specific outer environment groups & animation lists for Scene3D.
 */
export function buildWorldDioramas(powerSave = false) {
  const worlds = [
    { group: new THREE.Group(), beams: [], gulls: [], sway: [], eqBars: [], holoRings: [], floats: [] },
    { group: new THREE.Group(), beams: [], gulls: [], sway: [], eqBars: [], holoRings: [], floats: [] },
    { group: new THREE.Group(), beams: [], gulls: [], sway: [], eqBars: [], holoRings: [], floats: [] }
  ];

  // ===== WORLD 0 · 落日海港 (SUNSET HARBOR) =====
  {
    const w0 = worlds[0];
    const lh = createLighthouse(powerSave);
    lh.group.position.set(-12.6, -0.58, -10.8);
    w0.group.add(lh.group);
    w0.beams.push(lh.beamPivot);

    // Cozy wooden harbor pier + twin golden bollards on east shore
    const pier = new THREE.Group();
    const wood = toyMat(0xb87644, { roughness: 0.65 }, powerSave);
    const deck = mOf(new RoundedBoxGeometry(2.6, 0.16, 1.25, 2, 0.05), wood);
    deck.position.y = 0.08;
    pier.add(deck);
    [-1.0, 0, 1.0].forEach(px => {
      [-0.45, 0.45].forEach(pz => {
        const post = mOf(new THREE.CylinderGeometry(0.08, 0.09, 0.72, 8), wood);
        post.position.set(px, -0.22, pz);
        pier.add(post);
      });
    });
    pier.position.set(9.1, -0.22, 4.4);
    w0.group.add(pier);

    // Circling coastal seagulls gliding above the harbor
    const gullMat = toyMat(0xfffdf8, {}, powerSave);
    for (let i = 0; i < 4; i++) {
      const gull = new THREE.Group();
      const wingL = new THREE.Mesh(new RoundedBoxGeometry(0.46, 0.05, 0.16, 1, 0.02), gullMat);
      wingL.position.x = -0.22;
      const wingR = new THREE.Mesh(new RoundedBoxGeometry(0.46, 0.05, 0.16, 1, 0.02), gullMat);
      wingR.position.x = 0.22;
      gull.add(wingL, wingR);
      w0.group.add(gull);
      w0.gulls.push({ g: gull, wingL, wingR, radius: 10.5 + i * 1.4, height: 6.2 + i * 0.7, speed: 0.34 + i * 0.05, phase: i * 1.65 });
    }
  }

  // ===== WORLD 1 · 樱花游园 (SAKURA PARK) =====
  {
    const w1 = worlds[1];
    const torii = createToriiGate(powerSave);
    torii.position.set(-11.4, -0.58, -10.8);
    torii.rotation.y = 0.55;
    w1.group.add(torii);

    const pagoda = createSakuraPagoda(powerSave);
    pagoda.position.set(13.2, -0.56, -12.6);
    pagoda.rotation.y = -0.35;
    w1.group.add(pagoda);

    // 6 Sculpted Sakura Cherry Blossom Trees around the island corners
    [[-8.5, -7.8], [-9.3, -2.5], [8.8, -7.5], [9.4, 2.0], [-8.6, 7.6], [8.6, 7.6]].forEach(([px, pz], idx) => {
      const tr = createSakuraTree(idx % 2 ? -1 : 1, powerSave);
      tr.group.position.set(px, -0.15, pz);
      tr.group.rotation.y = idx * 1.1;
      w1.group.add(tr.group);
      w1.sway.push({ obj: tr.canopy, phase: idx * 1.2 });
    });

    // Warm Japanese Stone Lanterns (Tōrō) flanking island walkways
    [[-8.3, 1.9], [8.4, -2.2], [-3.2, -8.3], [3.2, -8.3]].forEach(([lx, lz]) => {
      const lan = createStoneLantern(powerSave);
      lan.position.set(lx, -0.12, lz);
      w1.group.add(lan);
    });

    // Floating river paper lanterns (Tōrō Nagashi) on the sakura bay
    const paperMat = new THREE.MeshStandardMaterial({ color: 0xffe4b5, emissive: 0xffa94d, emissiveIntensity: 1.4 });
    const trayMat = toyMat(0x8c5636, {}, powerSave);
    [[-11.2, -3.2], [11.8, 3.2], [-2.5, -11.4], [5.8, -11.2], [-9.6, 4.8]].forEach(([fx, fz], i) => {
      const lg = new THREE.Group();
      const tray = mOf(new RoundedBoxGeometry(0.62, 0.08, 0.62, 2, 0.03), trayMat, false);
      const box = new THREE.Mesh(new RoundedBoxGeometry(0.42, 0.52, 0.42, 2, 0.06), paperMat);
      box.position.y = 0.28;
      lg.add(tray, box);
      lg.position.set(fx, -0.52, fz);
      w1.group.add(lg);
      w1.floats.push({ g: lg, baseX: fx, baseY: -0.52, phase: i * 1.5 });
    });
  }

  // ===== WORLD 2 · 霓虹海湾 (NEON BAY) =====
  {
    const w2 = worlds[2];
    const spL = createNeonSpire(0x38bdf8, powerSave);
    spL.group.position.set(-12.8, -0.58, -12.0);
    const spR = createNeonSpire(0xf472b6, powerSave);
    spR.group.position.set(13.6, -0.58, -12.4);
    w2.group.add(spL.group, spR.group);
    w2.holoRings.push(spL.holoRing, spR.holoRing);

    // 6 Glowing Neon Crystal Trees replacing island corners
    [[-8.5, -7.8], [-9.3, -2.5], [8.8, -7.5], [9.4, 2.0], [-8.6, 7.6], [8.6, 7.6]].forEach(([px, pz], idx) => {
      const ct = createNeonCrystalTree(idx % 2 ? 0xf472b6 : 0x38bdf8, powerSave);
      ct.group.position.set(px, -0.15, pz);
      ct.group.rotation.y = idx * 1.05;
      w2.group.add(ct.group);
      w2.sway.push({ obj: ct.crown, phase: idx * 0.9 });
    });

    // Twin Dancing Audio Equalizer Light Clusters on east/west flanks
    [[-8.5, 1.9, Math.PI / 2], [8.5, -2.2, -Math.PI / 2]].forEach(([ex, ez, ry]) => {
      const eq = createEqualizerCluster(powerSave);
      eq.group.position.set(ex, -0.12, ez);
      eq.group.rotation.y = ry;
      w2.group.add(eq.group);
      w2.eqBars.push(...eq.bars);
    });

    // Glowing Cyber Hover-Yachts patrolling the neon bay
    [[-11.2, -3.2, 0.4, 0x38bdf8], [12.0, 3.2, -0.8, 0xf472b6], [-2.5, -11.6, 0.2, 0xa78bfa]].forEach(([yx, yz, rot, col], i) => {
      const yt = createCyberYacht(col, powerSave);
      yt.position.set(yx, -0.44, yz);
      yt.rotation.y = rot;
      w2.group.add(yt);
      w2.floats.push({ g: yt, baseX: yx, baseY: -0.44, phase: i * 2.1 });
    });
  }

  return worlds;
}

/**
 * Per-frame ambient animation for whichever world diorama is currently visible.
 */
export function tickWorldDiorama(wObj, dt, t) {
  if (!wObj) return;
  wObj.beams.forEach(b => { b.rotation.y += dt * 0.85; });
  wObj.gulls.forEach(gl => {
    const a = t * gl.speed + gl.phase;
    gl.g.position.set(Math.cos(a) * gl.radius, gl.height + Math.sin(t * 1.8 + gl.phase) * 0.45, Math.sin(a) * gl.radius - 3.5);
    gl.g.rotation.y = -a;
    const flap = Math.sin(t * 7.5 + gl.phase) * 0.42;
    gl.wingL.rotation.z = flap;
    gl.wingR.rotation.z = -flap;
  });
  wObj.sway.forEach(sw => {
    sw.obj.rotation.z = Math.sin(t * 1.45 + sw.phase) * 0.045;
  });
  wObj.holoRings.forEach((hr, i) => {
    hr.rotation.z += dt * (i % 2 ? -1.1 : 1.1);
    hr.rotation.y += dt * 0.65;
  });
  wObj.eqBars.forEach(eb => {
    const h = 0.55 + (Math.sin(t * 5.2 + eb.phase) * 0.5 + 0.5) * 1.45;
    eb.mesh.scale.y = h;
    eb.mesh.position.y = 0.24 + h * 0.5;
  });
  wObj.floats.forEach(fl => {
    fl.g.position.x = fl.baseX + Math.sin(t * 0.4 + fl.phase) * 1.25;
    fl.g.position.y = fl.baseY + Math.sin(t * 2.1 + fl.phase) * 0.05;
    fl.g.rotation.z = Math.sin(t * 1.6 + fl.phase) * 0.045;
  });
}
