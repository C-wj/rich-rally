import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

/**
 * Handcrafted Blind-Box Vinyl Figurine Character System (Pillar 1)
 * 4 distinct collectible heroes:
 *   0: 小福 (Lucky)  - Streetwear Hoodie, Curved Star Baseball Cap & Mini Backpack
 *   1: 阿财 (Tycoon) - Velvet Top Hat, Golden Monocle/Ribbon, Vest & Pocket Watch
 *   2: 多多 (Duoduo) - Flared Pleated Dress, Scalloped Peter-Pan Collar, Twin Buns & Ribbons
 *   3: 金宝 (Jinbao) - Mint Cat-Ear Hoodie, Golden Lucky Bell, Paw Mittens & Wagging Tail
 */

export const CHARACTER_PROFILES = [
  {
    id: 0,
    name: '小福',
    title: '元气潮玩小子',
    tagline: '天青卫衣 · 金星棒球帽 · 元气双肩包',
    skin: '#ffe8d4',
    skinShade: '#f8cfb4',
    irisTop: '#1d4ed8',
    irisBot: '#38bdf8',
    primary: 0x22bdf2,
    secondary: 0xff5470,
    accent: 0xffd147,
    hair: 0x3b4d8f,
    shoe: 0xff5470,
    mouthStyle: 'cheer',
    whiskers: false
  },
  {
    id: 1,
    name: '阿财',
    title: '优雅小财神',
    tagline: '丝绒高礼帽 · 鎏金马甲 · 珊瑚领结',
    skin: '#ffe6cf',
    skinShade: '#f5caa8',
    irisTop: '#92400e',
    irisBot: '#f59e0b',
    primary: 0xffbe2e,
    secondary: 0x2c2666,
    accent: 0xff6b3d,
    hair: 0x342a59,
    shoe: 0x2c2666,
    mouthStyle: 'smirk',
    whiskers: false
  },
  {
    id: 2,
    name: '多多',
    title: '甜心双丸子',
    tagline: '香芋百褶裙 · 花瓣娃娃领 · 奶油双丸子',
    skin: '#ffebe0',
    skinShade: '#fbd3c0',
    irisTop: '#6d28d9',
    irisBot: '#c084fc',
    primary: 0x9b6dff,
    secondary: 0x4cc9f0,
    accent: 0xffe066,
    hair: 0xffda66,
    shoe: 0x7c4dff,
    mouthStyle: 'sweet',
    whiskers: false
  },
  {
    id: 3,
    name: '金宝',
    title: '招财猫咪团',
    tagline: '薄荷猫耳帽 · 招财大金铃 · 摇摆小猫尾',
    skin: '#ffece0',
    skinShade: '#f8d2be',
    irisTop: '#0f766e',
    irisBot: '#2dd4bf',
    primary: 0x2ec4b6,
    secondary: 0xff7aa2,
    accent: 0xffd147,
    hair: 0xff8fb1,
    shoe: 0xff7aa2,
    mouthStyle: 'cat',
    whiskers: true
  }
];

// Shared procedural geometries (built once for smooth performance)
let SHARED = null;
function getSharedGeos() {
  if (SHARED) return SHARED;

  // Plump sculpted chibi head (slightly fuller cheeks & soft chin taper)
  const headPts = [];
  for (let i = 0; i <= 24; i++) {
    const t = i / 24; // 0 = bottom chin, 1 = top crown
    const a = t * Math.PI - Math.PI / 2;
    const baseR = Math.cos(a) * 0.375;
    const cheekBulge = Math.exp(-Math.pow((t - 0.38) / 0.18, 2)) * 0.022;
    const r = i === 0 || i === 24 ? 0.001 : Math.max(0.001, baseR + cheekBulge);
    const y = Math.sin(a) * 0.352;
    headPts.push(new THREE.Vector2(r, y));
  }
  const headGeo = new THREE.LatheGeometry(headPts, 36);

  // Cozy pear-bean hoodie torso
  const hoodiePts = [
    new THREE.Vector2(0.001, 0.0),
    new THREE.Vector2(0.20, 0.02),
    new THREE.Vector2(0.30, 0.10),
    new THREE.Vector2(0.32, 0.24),
    new THREE.Vector2(0.28, 0.40),
    new THREE.Vector2(0.22, 0.53),
    new THREE.Vector2(0.15, 0.60),
    new THREE.Vector2(0.001, 0.62)
  ];
  const hoodieGeo = new THREE.LatheGeometry(hoodiePts, 32);

  // Flared pleated-feel princess dress torso
  const dressPts = [
    new THREE.Vector2(0.001, 0.0),
    new THREE.Vector2(0.28, 0.02),
    new THREE.Vector2(0.37, 0.09),
    new THREE.Vector2(0.33, 0.22),
    new THREE.Vector2(0.25, 0.38),
    new THREE.Vector2(0.20, 0.52),
    new THREE.Vector2(0.14, 0.59),
    new THREE.Vector2(0.001, 0.61)
  ];
  const dressGeo = new THREE.LatheGeometry(dressPts, 32);

  // Tailored dapper vest torso
  const vestPts = [
    new THREE.Vector2(0.001, 0.0),
    new THREE.Vector2(0.21, 0.02),
    new THREE.Vector2(0.29, 0.12),
    new THREE.Vector2(0.30, 0.28),
    new THREE.Vector2(0.27, 0.44),
    new THREE.Vector2(0.22, 0.55),
    new THREE.Vector2(0.15, 0.60),
    new THREE.Vector2(0.001, 0.62)
  ];
  const vestGeo = new THREE.LatheGeometry(vestPts, 32);

  // Curved baseball visor (sculpted spherical sector instead of flat box)
  const visorGeo = new THREE.SphereGeometry(0.39, 20, 10, -Math.PI * 0.28, Math.PI * 0.56, Math.PI * 0.36, Math.PI * 0.13);

  // Soft radial ground shadow texture
  const sc = document.createElement('canvas');
  sc.width = 128; sc.height = 128;
  const sctx = sc.getContext('2d');
  const sg = sctx.createRadialGradient(64, 64, 6, 64, 64, 60);
  sg.addColorStop(0, 'rgba(42, 24, 16, 0.44)');
  sg.addColorStop(0.55, 'rgba(42, 24, 16, 0.16)');
  sg.addColorStop(1, 'rgba(42, 24, 16, 0)');
  sctx.fillStyle = sg;
  sctx.fillRect(0, 0, 128, 128);
  const shadowTex = new THREE.CanvasTexture(sc);
  [headGeo, hoodieGeo, dressGeo, vestGeo, visorGeo].forEach(g => { g.userData = { ...g.userData, shared: true }; });
  shadowTex.userData = { shared: true };

  SHARED = { headGeo, hoodieGeo, dressGeo, vestGeo, visorGeo, shadowTex };
  return SHARED;
}

// Cache 4 crisp 1024x512 equirectangular face textures per character (zero runtime redraw overhead!)
const FACE_CACHE = new Map();

function drawEye(ctx, cx, cy, profile, expr, isRight) {
  ctx.save();
  if (expr === 'blink') {
    ctx.strokeStyle = '#3b2218';
    ctx.lineWidth = 8.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(cx, cy + 4, 21, Math.PI * 0.12, Math.PI * 0.88, false);
    ctx.stroke();
    // Tiny cute outer eyelash flick
    const dir = isRight ? 1 : -1;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(cx + dir * 20, cy + 12);
    ctx.lineTo(cx + dir * 28, cy + 7);
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (expr === 'happy') {
    ctx.strokeStyle = '#3b2218';
    ctx.lineWidth = 9.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(cx, cy + 12, 22, Math.PI * 1.15, Math.PI * 1.85, false);
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (expr === 'shock') {
    // Wide surprised O-eyes
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#3b2218';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.ellipse(cx, cy, 22, 26, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#3b2218';
    ctx.beginPath();
    ctx.arc(cx, cy + 1, 8.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(cx - 3.5, cy - 3, 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  // Default 'idle': multi-layered glossy Pop-Mart / anime vinyl eyes
  const rx = 21;
  const ry = 26;

  // Soft eye socket drop shadow
  ctx.fillStyle = 'rgba(130, 72, 52, 0.14)';
  ctx.beginPath();
  ctx.ellipse(cx, cy + 5, rx + 3, ry + 2, 0, 0, Math.PI * 2);
  ctx.fill();

  // Deep espresso sclera/base
  ctx.fillStyle = '#2f1a12';
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();

  // Luminous lower iris gradient crescent
  const ig = ctx.createLinearGradient(cx, cy - ry * 0.4, cx, cy + ry);
  ig.addColorStop(0, profile.irisTop);
  ig.addColorStop(0.6, profile.irisBot);
  ig.addColorStop(1, '#ffffff');
  ctx.fillStyle = ig;
  ctx.beginPath();
  ctx.ellipse(cx, cy + 6, rx * 0.76, ry * 0.66, 0, 0, Math.PI * 2);
  ctx.fill();

  // Rich glossy center pupil
  ctx.fillStyle = '#24130d';
  ctx.beginPath();
  ctx.ellipse(cx, cy - 1, rx * 0.56, ry * 0.58, 0, 0, Math.PI * 2);
  ctx.fill();

  // Dual sparkling specular catchlights
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.ellipse(cx - 7.5, cy - 9.5, 7.2, 8.2, -0.25, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx + 8, cy + 8.5, 3.6, 0, Math.PI * 2);
  ctx.fill();

  // Thick upper curved eyelash line + playful wing
  ctx.strokeStyle = '#2c1710';
  ctx.lineWidth = 7.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.ellipse(cx, cy - 2, rx + 2, ry + 1, 0, Math.PI * 1.12, Math.PI * 1.88, false);
  ctx.stroke();

  const dir = isRight ? 1 : -1;
  ctx.lineWidth = 5.5;
  ctx.beginPath();
  ctx.moveTo(cx + dir * (rx - 1), cy - 8);
  ctx.lineTo(cx + dir * (rx + 7), cy - 13);
  ctx.stroke();

  ctx.restore();
}

function buildFaceTexture(profile, expr) {
  const key = `${profile.id}_${expr}`;
  if (FACE_CACHE.has(key)) return FACE_CACHE.get(key);

  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 512;
  const ctx = c.getContext('2d');

  // Warm porcelain skin base with subtle soft vertical blush shading
  const bg = ctx.createLinearGradient(0, 0, 0, 512);
  bg.addColorStop(0, profile.skin);
  bg.addColorStop(0.65, profile.skin);
  bg.addColorStop(1, profile.skinShade);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1024, 512);

  // Face center at u = 0.5 (x = 512), v = 0.54 (y = 278, cleanly below bangs)
  const fx = 512;
  const fy = 278;
  const eyeDX = 48;

  // Airbrushed rosy cheek gradients + tiny glossy highlight dashes
  [-1, 1].forEach(side => {
    const bx = fx + side * 74;
    const by = fy + 28;
    const rg = ctx.createRadialGradient(bx, by, 4, bx, by, 34);
    rg.addColorStop(0, expr === 'happy' ? 'rgba(255, 110, 148, 0.72)' : 'rgba(255, 128, 158, 0.54)');
    rg.addColorStop(0.6, 'rgba(255, 148, 174, 0.22)');
    rg.addColorStop(1, 'rgba(255, 148, 174, 0)');
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.ellipse(bx, by, 36, 24, 0, 0, Math.PI * 2);
    ctx.fill();

    // Cute anime blush shine strokes
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.52)';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(bx - 7, by + 3); ctx.lineTo(bx - 2, by - 4);
    ctx.moveTo(bx + 2, by + 3); ctx.lineTo(bx + 7, by - 4);
    ctx.stroke();

    // Optional cute cat whiskers (Jinbao)
    if (profile.whiskers) {
      ctx.strokeStyle = 'rgba(92, 54, 42, 0.55)';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(bx + side * 12, by - 4); ctx.lineTo(bx + side * 32, by - 9);
      ctx.moveTo(bx + side * 14, by + 5); ctx.lineTo(bx + side * 34, by + 6);
      ctx.stroke();
    }
  });

  // Expressive soft eyebrows
  ctx.strokeStyle = '#5c3a2c';
  ctx.lineWidth = 5.5;
  ctx.lineCap = 'round';
  [-1, 1].forEach(side => {
    const ex = fx + side * eyeDX;
    const ey = fy - 42;
    ctx.beginPath();
    if (expr === 'shock') {
      ctx.moveTo(ex - side * 14, ey - 5);
      ctx.quadraticCurveTo(ex, ey - 12, ex + side * 14, ey + 2);
    } else if (expr === 'happy') {
      ctx.moveTo(ex - 13, ey - 3);
      ctx.quadraticCurveTo(ex, ey - 13, ex + 13, ey - 3);
    } else {
      ctx.moveTo(ex - 13, ey + 2);
      ctx.quadraticCurveTo(ex, ey - 5, ex + 13, ey + 2);
    }
    ctx.stroke();
  });

  // Left & right eyes
  drawEye(ctx, fx - eyeDX, fy - 2, profile, expr, false);
  drawEye(ctx, fx + eyeDX, fy - 2, profile, expr, true);

  // Cute nose tiny warm shadow dot
  ctx.fillStyle = 'rgba(210, 130, 100, 0.45)';
  ctx.beginPath();
  ctx.ellipse(fx, fy + 16, 4.5, 3, 0, 0, Math.PI * 2);
  ctx.fill();

  // Expressive mouth
  ctx.strokeStyle = '#4a261c';
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const my = fy + 30;
  if (expr === 'happy') {
    // Open cheerful D-smile with rosy tongue
    ctx.fillStyle = '#e04f6b';
    ctx.beginPath();
    ctx.moveTo(fx - 20, my - 3);
    ctx.quadraticCurveTo(fx, my - 1, fx + 20, my - 3);
    ctx.quadraticCurveTo(fx + 18, my + 24, fx, my + 24);
    ctx.quadraticCurveTo(fx - 18, my + 24, fx - 20, my - 3);
    ctx.fill();
    ctx.fillStyle = '#ff99ac';
    ctx.beginPath();
    ctx.ellipse(fx, my + 16, 11, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (expr === 'shock') {
    // Wavy surprised mouth + little blue sweat drop
    ctx.fillStyle = '#d94862';
    ctx.beginPath();
    ctx.ellipse(fx, my + 6, 12, 14, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // Comic sweat drop
    ctx.fillStyle = '#60d5ff';
    ctx.beginPath();
    ctx.moveTo(fx + 88, fy - 42);
    ctx.quadraticCurveTo(fx + 98, fy - 20, fx + 88, fy - 14);
    ctx.quadraticCurveTo(fx + 78, fy - 20, fx + 88, fy - 42);
    ctx.fill();
  } else if (profile.mouthStyle === 'cat') {
    // Adorable ':3' kitty mouth
    ctx.beginPath();
    ctx.arc(fx - 9, my - 2, 9.5, 0.1 * Math.PI, 0.95 * Math.PI);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(fx + 9, my - 2, 9.5, 0.05 * Math.PI, 0.9 * Math.PI);
    ctx.stroke();
  } else if (profile.mouthStyle === 'smirk') {
    // Confident playful tycoon smile
    ctx.beginPath();
    ctx.moveTo(fx - 15, my + 2);
    ctx.quadraticCurveTo(fx + 2, my + 13, fx + 18, my - 4);
    ctx.stroke();
  } else {
    // Sweet happy U-smile
    ctx.beginPath();
    ctx.arc(fx, my - 3, 15, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.userData = { shared: true };
  FACE_CACHE.set(key, tex);
  return tex;
}

function makeVinylMat(color, opts = {}, powerSave = false) {
  if (powerSave) {
    return new THREE.MeshStandardMaterial({
      color,
      roughness: opts.roughness ?? 0.44,
      metalness: opts.metalness ?? 0.03,
      ...opts
    });
  }
  return new THREE.MeshPhysicalMaterial({
    color,
    roughness: opts.roughness ?? 0.38,
    metalness: opts.metalness ?? 0.03,
    clearcoat: opts.clearcoat ?? 0.44,
    clearcoatRoughness: opts.clearcoatRoughness ?? 0.28,
    ...opts
  });
}

function makeGoldMat(powerSave = false) {
  return makeVinylMat(0xffd24c, {
    roughness: 0.22,
    metalness: 0.62,
    clearcoat: 0.65,
    emissive: 0xffa600,
    emissiveIntensity: 0.14
  }, powerSave);
}

function meshOf(geo, mat) {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

/**
 * Create a complete articulated blind-box character rig with live expressions & animation helper.
 * @param {number} idx - Character index (0..3)
 * @param {object} options - { powerSave, colorOverride, accentOverride, hairOverride }
 */
export function createCharacterRig(idx, options = {}) {
  const powerSave = Boolean(options.powerSave);
  const baseProfile = CHARACTER_PROFILES[idx % CHARACTER_PROFILES.length];
  const profile = {
    ...baseProfile,
    primary: options.colorOverride ?? baseProfile.primary,
    secondary: options.accentOverride ?? baseProfile.secondary,
    hair: options.hairOverride ?? baseProfile.hair
  };

  const geos = getSharedGeos();
  const goldMat = makeGoldMat(powerSave);
  const creamMat = makeVinylMat(0xfffaf2, { roughness: 0.42, clearcoat: 0.32 }, powerSave);
  const primaryMat = makeVinylMat(profile.primary, { roughness: 0.36, clearcoat: 0.46 }, powerSave);
  const secondaryMat = makeVinylMat(profile.secondary, { roughness: 0.34, clearcoat: 0.5 }, powerSave);
  const accentMat = makeVinylMat(profile.accent, { roughness: 0.34, clearcoat: 0.48 }, powerSave);
  const hairMat = makeVinylMat(profile.hair, { roughness: 0.36, clearcoat: 0.42 }, powerSave);
  const skinMat = makeVinylMat(profile.skin, { roughness: 0.44, clearcoat: 0.28 }, powerSave);

  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  // Soft contact shadow directly under character feet
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(0.96, 0.96),
    new THREE.MeshBasicMaterial({ map: geos.shadowTex, transparent: true, opacity: 0.82, depthWrite: false })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.015;
  root.add(shadow);

  // ---------- 1. FEET / BOOTS WITH CREAM SOLES ----------
  const shoeMat = makeVinylMat(profile.shoe, { roughness: 0.32, clearcoat: 0.56 }, powerSave);
  const makeLeg = side => {
    const lg = new THREE.Group();
    lg.position.set(side * 0.135, 0.15, 0);
    const shoe = meshOf(new THREE.CapsuleGeometry(0.088, 0.11, 10, 16), shoeMat);
    shoe.rotation.x = Math.PI / 2;
    shoe.position.set(0, -0.04, 0.045);
    const sole = meshOf(new THREE.CapsuleGeometry(0.092, 0.115, 8, 14), creamMat);
    sole.rotation.x = Math.PI / 2;
    sole.scale.set(1.02, 1.02, 0.48);
    sole.position.set(0, -0.095, 0.045);
    // Cute toe cap shine
    const toe = meshOf(new THREE.SphereGeometry(0.068, 12, 10), creamMat);
    toe.position.set(0, -0.05, 0.115);
    lg.add(shoe, sole, toe);
    return lg;
  };
  const legL = makeLeg(-1);
  const legR = makeLeg(1);
  body.add(legL, legR);

  // ---------- 2. SCULPTED OUTFIT TORSO ----------
  const torsoGeo = profile.id === 2
    ? geos.dressGeo
    : (profile.id === 1 ? geos.vestGeo : geos.hoodieGeo);
  const torso = meshOf(torsoGeo, primaryMat);
  torso.position.y = 0.11;
  body.add(torso);

  // Per-character torso micro-details
  let tailGroup = null;
  if (profile.id === 0) {
    // 小福: Hoodie front kangaroo pocket, cream chest patch, drawstrings, mini backpack with straps!
    const chest = meshOf(new THREE.SphereGeometry(0.16, 20, 16), creamMat);
    chest.scale.set(1.02, 1.08, 0.56);
    chest.position.set(0, 0.41, 0.245);
    const pocket = meshOf(new RoundedBoxGeometry(0.28, 0.14, 0.11, 2, 0.045), secondaryMat);
    pocket.position.set(0, 0.25, 0.275);
    [-0.06, 0.06].forEach(dx => {
      const cord = meshOf(new THREE.CapsuleGeometry(0.015, 0.12, 4, 8), creamMat);
      cord.position.set(dx, 0.54, 0.268);
      const bead = meshOf(new THREE.SphereGeometry(0.026, 10, 8), accentMat);
      bead.position.set(dx, 0.47, 0.282);
      body.add(cord, bead);
    });
    // Mini sculpted backpack on back
    const pack = meshOf(new RoundedBoxGeometry(0.32, 0.32, 0.19, 3, 0.085), accentMat);
    pack.position.set(0, 0.44, -0.27);
    const packFlap = meshOf(new RoundedBoxGeometry(0.30, 0.12, 0.20, 2, 0.05), secondaryMat);
    packFlap.position.set(0, 0.53, -0.28);
    const packBuckle = meshOf(new THREE.SphereGeometry(0.036, 10, 8), goldMat);
    packBuckle.position.set(0, 0.46, -0.375);
    body.add(chest, pocket, pack, packFlap, packBuckle);
  } else if (profile.id === 1) {
    // 阿财: Crisp white shirt V-front, golden buttons, coral bowtie & golden pocket watch
    const shirt = meshOf(new THREE.SphereGeometry(0.155, 20, 16), creamMat);
    shirt.scale.set(0.88, 1.18, 0.56);
    shirt.position.set(0, 0.43, 0.242);
    [0.26, 0.36, 0.46].forEach(by => {
      const btn = meshOf(new THREE.SphereGeometry(0.028, 10, 8), goldMat);
      btn.position.set(0, by, 0.318);
      body.add(btn);
    });
    // Dapper coral bowtie
    [-0.075, 0.075].forEach(bx => {
      const wing = meshOf(new THREE.SphereGeometry(0.075, 14, 12), accentMat);
      wing.scale.set(1.25, 0.86, 0.65);
      wing.position.set(bx, 0.63, 0.255);
      wing.rotation.z = bx > 0 ? -0.18 : 0.18;
      body.add(wing);
    });
    const knot = meshOf(new THREE.SphereGeometry(0.042, 12, 10), goldMat);
    knot.position.set(0, 0.63, 0.285);
    // Golden pocket watch chain on hip
    const chain = meshOf(new THREE.TorusGeometry(0.11, 0.015, 8, 18, Math.PI), goldMat);
    chain.position.set(0.14, 0.31, 0.27);
    chain.rotation.z = Math.PI;
    chain.rotation.y = 0.45;
    body.add(shirt, knot, chain);
  } else if (profile.id === 2) {
    // 多多: Scalloped Peter-Pan lace collar, waist ribbon belt & plump back bow!
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      const petal = meshOf(new THREE.SphereGeometry(0.068, 12, 10), creamMat);
      petal.scale.set(1.15, 0.42, 1.15);
      petal.position.set(Math.cos(a) * 0.21, 0.66, Math.sin(a) * 0.21);
      body.add(petal);
    }
    const sash = meshOf(new THREE.TorusGeometry(0.265, 0.042, 10, 28), secondaryMat);
    sash.rotation.x = Math.PI / 2;
    sash.position.y = 0.36;
    const frontGem = meshOf(new THREE.OctahedronGeometry(0.055, 0), goldMat);
    frontGem.position.set(0, 0.36, 0.305);
    // Back big bow
    [-0.1, 0.1].forEach(bx => {
      const bow = meshOf(new THREE.SphereGeometry(0.095, 14, 12), secondaryMat);
      bow.scale.set(1.25, 0.82, 0.65);
      bow.position.set(bx, 0.36, -0.31);
      bow.rotation.z = bx > 0 ? 0.22 : -0.22;
      body.add(bow);
    });
    const bowCenter = meshOf(new THREE.SphereGeometry(0.05, 12, 10), accentMat);
    bowCenter.position.set(0, 0.36, -0.33);
    body.add(sash, frontGem, bowCenter);
  } else {
    // 金宝: Cream cat belly, red lucky cord + golden bell + sculpted wagging cat tail!
    const belly = meshOf(new THREE.SphereGeometry(0.17, 20, 16), creamMat);
    belly.scale.set(1.02, 1.06, 0.56);
    belly.position.set(0, 0.38, 0.245);
    const cord = meshOf(new THREE.TorusGeometry(0.215, 0.045, 10, 26), makeVinylMat(0xff4d6d, {}, powerSave));
    cord.rotation.x = Math.PI / 2;
    cord.position.y = 0.66;
    const bell = meshOf(new THREE.SphereGeometry(0.095, 18, 16), goldMat);
    bell.position.set(0, 0.60, 0.26);
    const bellBand = meshOf(new THREE.TorusGeometry(0.092, 0.015, 8, 18), goldMat);
    bellBand.rotation.x = Math.PI / 2;
    bellBand.position.set(0, 0.60, 0.26);

    // Sculpted curving wagging cat tail!
    tailGroup = new THREE.Group();
    tailGroup.position.set(0, 0.24, -0.26);
    const tailCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 0.04, -0.18),
      new THREE.Vector3(0.04, 0.20, -0.28),
      new THREE.Vector3(0.08, 0.38, -0.22)
    ]);
    const tailGeo = new THREE.TubeGeometry(tailCurve, 18, 0.052, 10, false);
    const tailMesh = meshOf(tailGeo, primaryMat);
    const tailTip = meshOf(new THREE.SphereGeometry(0.062, 12, 10), creamMat);
    tailTip.position.set(0.08, 0.38, -0.22);
    tailGroup.add(tailMesh, tailTip);
    body.add(belly, cord, bell, bellBand, tailGroup);
  }

  // Soft plush collar / scarf (for characters 0 & 1; 2 has petal collar, 3 has lucky bell cord)
  if (profile.id === 0 || profile.id === 1) {
    const collar = meshOf(new THREE.TorusGeometry(0.21, 0.064, 12, 26), secondaryMat);
    collar.rotation.x = Math.PI / 2;
    collar.position.y = 0.66;
    body.add(collar);
  }

  // ---------- 3. ARTICULATED ARMS WITH PUFF SLEEVES & MITTENS ----------
  const makeArm = side => {
    const ag = new THREE.Group();
    ag.position.set(side * 0.265, 0.56, 0.02);
    if (profile.id === 2) {
      // Cute puff sleeve for Duoduo
      const puff = meshOf(new THREE.SphereGeometry(0.115, 14, 12), primaryMat);
      puff.position.set(side * 0.02, -0.02, 0);
      ag.add(puff);
    }
    const sleeve = meshOf(new THREE.CapsuleGeometry(0.075, 0.14, 8, 14), primaryMat);
    sleeve.position.set(side * 0.045, -0.095, 0);
    sleeve.rotation.z = side * 0.42;
    const cuff = meshOf(new THREE.TorusGeometry(0.074, 0.022, 8, 16), creamMat);
    cuff.position.set(side * 0.08, -0.155, 0);
    cuff.rotation.x = Math.PI / 2;
    cuff.rotation.y = side * 0.42;

    const handMat = profile.id === 3 ? secondaryMat : skinMat;
    const hand = meshOf(new THREE.SphereGeometry(0.082, 14, 12), handMat);
    hand.position.set(side * 0.105, -0.20, 0.02);
    // Tiny thumb nub for blind-box charm
    const thumb = meshOf(new THREE.SphereGeometry(0.032, 8, 8), handMat);
    thumb.position.set(side * 0.065, -0.175, 0.075);
    ag.add(sleeve, cuff, hand, thumb);
    return ag;
  };
  const armL = makeArm(-1);
  const armR = makeArm(1);
  body.add(armL, armR);

  // ---------- 4. SCULPTED HEAD WITH LIVE PAINTED FACE EXPRESSIONS ----------
  const headGroup = new THREE.Group();
  headGroup.position.y = 1.02;

  const faceTextures = {
    idle: buildFaceTexture(profile, 'idle'),
    blink: buildFaceTexture(profile, 'blink'),
    happy: buildFaceTexture(profile, 'happy'),
    shock: buildFaceTexture(profile, 'shock')
  };
  const headMat = makeVinylMat(0xffffff, {
    map: faceTextures.idle,
    roughness: 0.42,
    clearcoat: 0.34,
    clearcoatRoughness: 0.32
  }, powerSave);

  const headMesh = meshOf(geos.headGeo, headMat);
  headMesh.rotation.y = Math.PI; // LatheGeometry u=0.5 is -Z -> rotate PI to face +Z dead-center!
  headGroup.add(headMesh);

  // Cute sculpted ears on the sides of head
  [-0.365, 0.365].forEach(ex => {
    const ear = meshOf(new THREE.SphereGeometry(0.078, 14, 12), skinMat);
    ear.scale.set(0.62, 0.95, 0.78);
    ear.position.set(ex, -0.03, -0.01);
    headGroup.add(ear);
  });

  // High-subdivision hair shell tilted neatly backward so forehead stays crisp & clean
  const hairCap = meshOf(
    new THREE.SphereGeometry(0.402, 40, 26, 0, Math.PI * 2, 0, Math.PI * 0.56),
    hairMat
  );
  hairCap.scale.set(1.02, 0.96, 1.04);
  hairCap.position.set(0, 0.055, -0.035);
  hairCap.rotation.x = -0.28;
  headGroup.add(hairCap);

  // Sculpted forehead bangs & side hair locks (makes every character look truly modeled!)
  const addBang = (x, y, z, rx, ry, rz, sx, sy, sz) => {
    const lock = meshOf(new THREE.SphereGeometry(0.105, 16, 14), hairMat);
    lock.scale.set(sx, sy, sz);
    lock.position.set(x, y, z);
    lock.rotation.set(rx, ry, rz);
    headGroup.add(lock);
  };

  // Side framing locks for all characters
  addBang(-0.34, 0.02, 0.12, 0.1, 0.42, 0.24, 0.68, 1.55, 0.72);
  addBang(0.34, 0.02, 0.12, 0.1, -0.42, -0.24, 0.68, 1.55, 0.72);

  if (profile.id === 0) {
    // 小福: 3 playful swooping bangs tucked neatly under a curved baseball cap + golden visor + star emblem!
    addBang(-0.17, 0.135, 0.325, -0.18, 0.22, 0.32, 0.86, 0.78, 0.45);
    addBang(0.0, 0.145, 0.345, -0.18, 0, -0.08, 0.95, 0.85, 0.45);
    addBang(0.17, 0.135, 0.325, -0.18, -0.22, -0.32, 0.86, 0.78, 0.45);

    const capDome = meshOf(
      new THREE.SphereGeometry(0.415, 36, 22, 0, Math.PI * 2, 0, Math.PI * 0.44),
      secondaryMat
    );
    capDome.scale.set(1.03, 0.96, 1.04);
    capDome.position.set(0, 0.105, -0.015);
    capDome.rotation.x = -0.08;

    // Clean curved golden baseball visor right on +Z forehead
    const visor = meshOf(new THREE.SphereGeometry(0.32, 24, 14), accentMat);
    visor.scale.set(1.18, 0.18, 0.92);
    visor.position.set(0, 0.155, 0.285);
    visor.rotation.x = 0.14;

    const topBtn = meshOf(new THREE.SphereGeometry(0.052, 12, 10), accentMat);
    topBtn.position.set(0, 0.50, -0.03);

    // Front golden star emblem on cap
    const badge = meshOf(new THREE.OctahedronGeometry(0.068, 0), goldMat);
    badge.scale.set(1, 1, 0.45);
    badge.position.set(0, 0.295, 0.382);

    headGroup.add(capDome, visor, topBtn, badge);
  } else if (profile.id === 1) {
    // 阿财: Side-swept bangs + plush silk top hat + golden ribbon + jewel + monocle!
    addBang(-0.18, 0.165, 0.315, -0.18, 0.24, 0.38, 0.96, 0.92, 0.48);
    addBang(0.06, 0.18, 0.325, -0.18, -0.15, -0.34, 1.22, 0.88, 0.48);

    const hatGroup = new THREE.Group();
    hatGroup.position.set(0, 0.33, -0.02);
    hatGroup.rotation.z = -0.06; // Jaunty tilt!
    const brim = meshOf(new THREE.TorusGeometry(0.36, 0.065, 14, 32), secondaryMat);
    brim.rotation.x = Math.PI / 2;
    const brimFill = meshOf(new THREE.CylinderGeometry(0.36, 0.36, 0.06, 28), secondaryMat);
    const crown = meshOf(new THREE.CylinderGeometry(0.30, 0.25, 0.38, 28), secondaryMat);
    crown.position.y = 0.20;
    const crownTop = meshOf(new THREE.SphereGeometry(0.30, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.35), secondaryMat);
    crownTop.scale.y = 0.25;
    crownTop.position.y = 0.38;
    const band = meshOf(new THREE.CylinderGeometry(0.268, 0.258, 0.095, 28), goldMat);
    band.position.y = 0.08;
    const jewel = meshOf(new THREE.OctahedronGeometry(0.062, 0), accentMat);
    jewel.position.set(0.18, 0.10, 0.21);
    hatGroup.add(brim, brimFill, crown, crownTop, band, jewel);

    // Cute golden monocle rim aligned neatly over right eye
    const monocle = meshOf(new THREE.TorusGeometry(0.078, 0.013, 8, 24), goldMat);
    monocle.position.set(0.118, -0.032, 0.372);
    monocle.rotation.y = 0.28;

    headGroup.add(hatGroup, monocle);
  } else if (profile.id === 2) {
    // 多多: Full feathery bangs + plump glossy twin buns + sky-blue ribbon bows + golden star clip!
    [-0.22, -0.11, 0, 0.11, 0.22].forEach((bx, bi) => {
      addBang(bx, 0.165 - Math.abs(bx) * 0.1, 0.33 - Math.abs(bx) * 0.22, -0.2, -bx * 0.8, 0, 0.72, 0.92, 0.45);
      if (bi === 0 || bi === 4) {
        addBang(bx * 1.48, -0.10, 0.18, 0.1, bx > 0 ? -0.5 : 0.5, 0, 0.58, 1.05, 0.58);
      }
    });

    [-0.36, 0.36].forEach(bx => {
      const bun = meshOf(new THREE.SphereGeometry(0.175, 22, 18), hairMat);
      bun.position.set(bx, 0.30, -0.02);
      const band = meshOf(new THREE.TorusGeometry(0.155, 0.036, 10, 24), secondaryMat);
      band.position.set(bx * 0.87, 0.25, -0.02);
      band.rotation.y = bx > 0 ? -0.62 : 0.62;
      const rib = meshOf(new THREE.CapsuleGeometry(0.035, 0.12, 6, 10), secondaryMat);
      rib.position.set(bx * 1.18, 0.15, -0.04);
      rib.rotation.z = bx > 0 ? 0.35 : -0.35;
      headGroup.add(bun, band, rib);
    });

    const starClip = meshOf(new THREE.OctahedronGeometry(0.072, 0), goldMat);
    starClip.scale.set(1, 1, 0.45);
    starClip.position.set(0.22, 0.20, 0.325);
    headGroup.add(starClip);
  } else {
    // 金宝: Cozy pastel cat-ear hood wrap + plump rounded cat ears with pink inner ears + soft bangs!
    [-0.14, 0, 0.14].forEach(bx => {
      addBang(bx, 0.16, 0.325 - Math.abs(bx) * 0.2, -0.22, -bx * 0.6, 0, 0.82, 0.88, 0.44);
    });

    const hoodRim = meshOf(new THREE.TorusGeometry(0.368, 0.064, 14, 36), creamMat);
    hoodRim.position.set(0, 0.01, 0.11);
    hoodRim.scale.set(1.03, 0.96, 0.85);
    headGroup.add(hoodRim);

    [-0.24, 0.24].forEach(ex => {
      const ear = meshOf(new THREE.SphereGeometry(0.155, 18, 16), secondaryMat);
      ear.scale.set(0.95, 1.48, 0.72);
      ear.position.set(ex, 0.37, 0.02);
      ear.rotation.z = ex > 0 ? -0.26 : 0.26;
      const inner = meshOf(new THREE.SphereGeometry(0.088, 14, 12), makeVinylMat(0xffd6e4, {}, powerSave));
      inner.scale.set(0.84, 1.24, 0.55);
      inner.position.set(ex * 0.98, 0.36, 0.082);
      inner.rotation.z = ear.rotation.z;
      headGroup.add(ear, inner);
    });
  }

  body.add(headGroup);

  // ---------- 5. LIVE EXPRESSION & PROCEDURAL ANIMATION CONTROLLER ----------
  let currentExpr = 'idle';
  let forcedExpr = null;
  let blinkTimer = 1.8 + Math.random() * 2.5;
  let blinkDur = 0;

  const setFace = expr => {
    if (!faceTextures[expr] || currentExpr === expr) return;
    currentExpr = expr;
    headMat.map = faceTextures[expr];
    headMat.needsUpdate = true;
  };

  const setExpression = expr => {
    forcedExpr = expr === 'idle' ? null : expr;
    setFace(expr || 'idle');
  };

  /**
   * Tick subtle life animations (automatic eye blinking, head tilt, wagging tail).
   */
  const tickLife = (dt, elapsed, phaseOffset = 0, isHopping = false) => {
    // Automatic natural eye blink when in idle expression
    if (!forcedExpr && !isHopping) {
      if (blinkDur > 0) {
        blinkDur -= dt;
        if (blinkDur <= 0) setFace('idle');
      } else {
        blinkTimer -= dt;
        if (blinkTimer <= 0) {
          setFace('blink');
          blinkDur = 0.13;
          blinkTimer = 2.6 + Math.random() * 3.2;
        }
      }
    } else if (!forcedExpr && isHopping) {
      setFace('happy');
    }

    // Gentle curious head tilt
    headGroup.rotation.z = Math.sin(elapsed * 1.9 + phaseOffset) * 0.045;
    headGroup.rotation.x = Math.sin(elapsed * 1.4 + phaseOffset * 0.7) * 0.03;

    // Playful wagging cat tail for Jinbao
    if (tailGroup) {
      tailGroup.rotation.y = Math.sin(elapsed * (isHopping ? 12 : 4.2) + phaseOffset) * (isHopping ? 0.42 : 0.24);
      tailGroup.rotation.x = Math.sin(elapsed * 2.1 + phaseOffset) * 0.08;
    }
  };

  return {
    root,
    body,
    shadow,
    legL,
    legR,
    armL,
    armR,
    headGroup,
    tailGroup,
    profile,
    setExpression,
    tickLife
  };
}
