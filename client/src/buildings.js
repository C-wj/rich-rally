import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

/**
 * Handcrafted Miniature Architectural Diorama System (Pillar 2)
 * - 4-level Owned Property Buildings (Lv0 Garden Flag -> Lv1 Storybook Cottage -> Lv2 Villa -> Lv3 Grand Skyscraper)
 * - 8 Iconic Special Tile Landmarks (Start / Shop / Bank / Forge / Jail / Park / Chance / Tax)
 * Each builder returns { group, animatedParts, sirenLights, rotatingStars } so both
 * the main board (scene3d.js) and the 360° Studio (studio.js) animate them identically.
 */

export const BUILDING_CATALOG = [
  { key: 'bldg_0', kind: 'building', level: 0, name: 'Lv0 领地花园', title: '占领标志 · 篱笆花坛', tagline: '圆角奶油石基 · 白色尖顶栅栏 · 波浪双色领地旗' },
  { key: 'bldg_1', kind: 'building', level: 1, name: 'Lv1 童话小屋', title: '温馨双坡瓦顶小屋', tagline: '厚实人字坡顶 · 拱门小廊 · 暖光窗台花箱 · 飘烟烟囱' },
  { key: 'bldg_2', kind: 'building', level: 2, name: 'Lv2 洋房别墅', title: '地中海双层露台洋房', tagline: '二层白栏露台 · 扇贝条纹雨棚 · 拱形落地窗 · 庭院圆柏' },
  { key: 'bldg_3', kind: 'building', level: 3, name: 'Lv3 金星摩天楼', title: 'Art Deco 鎏金地标塔', tagline: '三段退台塔身 · 多层暖光幕墙 · 旋转双环金星冠顶' },
  { key: 'lm_start',  kind: 'landmark', type: 'start',  name: '起点 · 凯旋门', title: '荣耀起跑拱门', tagline: '双罗马白柱 · 奶油拱梁 · 旋转悬浮鎏金王冠' },
  { key: 'lm_shop',   kind: 'landmark', type: 'shop',   name: '构筑店 · 卡牌屋', title: '精品手账卡牌店', tagline: '双色条纹波浪雨棚 · 橱窗迷你卡组 · 旋转立体卡牌招牌' },
  { key: 'lm_bank',   kind: 'landmark', type: 'bank',   name: '信贷银行 · 金库', title: '黄金穹顶古典银行', tagline: '四柱石阶门廊 · 鎏金大穹顶 · 悬浮旋转金币徽章' },
  { key: 'lm_forge',  kind: 'landmark', type: 'forge',  name: '锻造炉 · 铁匠坊', title: '温暖铸造工坊', tagline: '石砌圆炉台 · 牛角铁砧与铁匠锤 · 跃动暖火苗' },
  { key: 'lm_jail',   kind: 'landmark', type: 'jail',   name: '监狱 · 警务亭', title: '卡通街角岗亭', tagline: '蓝灰砖石亭 · 铁栅栏窗 · 交替闪烁红蓝警灯' },
  { key: 'lm_park',   kind: 'landmark', type: 'park',   name: '遗物亭 · 秘宝箱', title: '翡翠遗物宝箱花园', tagline: '圆弧金边微启宝箱 · 悬浮发光翡翠秘宝水晶' },
  { key: 'lm_chance', kind: 'landmark', type: 'chance', name: '机会 · 占卜水晶', title: '星象命运水晶台', tagline: '阶梯星盘底座 · 旋转蓝晶宝球 · 环绕鎏金星环' },
  { key: 'lm_tax',    kind: 'landmark', type: 'tax',    name: '税务局 · 天平碑', title: '紫晶公正天平碑', tagline: '皇家深紫石碑 · 微微摇摆的金色平衡天平' }
];

let SHARED_SHADOW_TEX = null;
function getShadowTex() {
  if (SHARED_SHADOW_TEX) return SHARED_SHADOW_TEX;
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 8, 64, 64, 60);
  g.addColorStop(0, 'rgba(42, 24, 16, 0.42)');
  g.addColorStop(0.58, 'rgba(42, 24, 16, 0.16)');
  g.addColorStop(1, 'rgba(42, 24, 16, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  SHARED_SHADOW_TEX = new THREE.CanvasTexture(c);
  SHARED_SHADOW_TEX.userData = { shared: true };
  return SHARED_SHADOW_TEX;
}

function makeMat(color, opts = {}, powerSave = false) {
  if (powerSave) {
    return new THREE.MeshStandardMaterial({
      color,
      roughness: opts.roughness ?? 0.48,
      metalness: opts.metalness ?? 0.03,
      ...opts
    });
  }
  return new THREE.MeshPhysicalMaterial({
    color,
    roughness: opts.roughness ?? 0.42,
    metalness: opts.metalness ?? 0.03,
    clearcoat: opts.clearcoat ?? 0.34,
    clearcoatRoughness: opts.clearcoatRoughness ?? 0.34,
    ...opts
  });
}

function makeGoldMat(powerSave = false) {
  return makeMat(0xffd24c, {
    roughness: 0.22,
    metalness: 0.62,
    clearcoat: 0.65,
    emissive: 0xffa600,
    emissiveIntensity: 0.16
  }, powerSave);
}

function makeGlowWinMat() {
  return new THREE.MeshStandardMaterial({
    color: 0xfff6c2,
    emissive: 0xffdf70,
    emissiveIntensity: 0.95,
    roughness: 0.18
  });
}

function meshOf(geo, mat) {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

function makeContactShadow(radius = 0.68, opacity = 0.7) {
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(radius * 2, radius * 2),
    new THREE.MeshBasicMaterial({ map: getShadowTex(), transparent: true, opacity, depthWrite: false })
  );
  m.rotation.x = -Math.PI / 2;
  m.position.y = 0.012;
  return m;
}

// Helper: Cozy gable pitched roof with thick overhanging eaves (far nicer than a 4-sided cone!)
function makeGableRoof(width, height, depth, roofMat, trimMat) {
  const rg = new THREE.Group();
  const shape = new THREE.Shape();
  const hw = width * 0.5;
  shape.moveTo(-hw, 0);
  shape.lineTo(0, height);
  shape.lineTo(hw, 0);
  shape.closePath();

  // Cream gable triangle wall fill
  const gableGeo = new THREE.ExtrudeGeometry(shape, { depth: depth * 0.86, bevelEnabled: false });
  gableGeo.center();
  const gable = meshOf(gableGeo, trimMat);
  rg.add(gable);

  // Two thick rounded overhanging roof slabs
  const slopeLen = Math.hypot(hw + 0.1, height + 0.05);
  const slopeAng = Math.atan2(height, hw);
  const slabGeo = new RoundedBoxGeometry(slopeLen, 0.1, depth + 0.16, 2, 0.035);
  [-1, 1].forEach(side => {
    const slab = meshOf(slabGeo, roofMat);
    slab.position.set(side * (hw * 0.5 + 0.02), height * 0.05, 0);
    slab.rotation.z = -side * slopeAng;
    rg.add(slab);
  });

  // Rounded ridge beam along top crest
  const ridge = meshOf(new THREE.CapsuleGeometry(0.055, depth + 0.08, 6, 12), roofMat);
  ridge.rotation.x = Math.PI / 2;
  ridge.position.y = height * 0.5 + 0.02;
  rg.add(ridge);

  return rg;
}

// Helper: Framed cozy window with warm glowing glass + sill + optional flowerbox
function makeWindow(w, h, frameMat, winMat, withFlowerBox = false, flowerCol = 0xff758f, powerSave = false) {
  const wg = new THREE.Group();
  const frame = meshOf(new RoundedBoxGeometry(w + 0.06, h + 0.06, 0.05, 2, 0.02), frameMat);
  const glass = new THREE.Mesh(new RoundedBoxGeometry(w, h, 0.06, 2, 0.015), winMat);
  const mullV = new THREE.Mesh(new THREE.BoxGeometry(0.018, h, 0.066), frameMat);
  const mullH = new THREE.Mesh(new THREE.BoxGeometry(w, 0.018, 0.066), frameMat);
  wg.add(frame, glass, mullV, mullH);

  if (withFlowerBox) {
    const box = meshOf(new RoundedBoxGeometry(w + 0.08, 0.075, 0.09, 2, 0.025), makeMat(0xb07244, {}, powerSave));
    box.position.set(0, -h * 0.5 - 0.04, 0.035);
    wg.add(box);
    const flMat = makeMat(flowerCol, { clearcoat: 0.5 }, powerSave);
    [-w * 0.28, 0, w * 0.28].forEach(fx => {
      const fl = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), flMat);
      fl.position.set(fx, -h * 0.5 + 0.005, 0.05);
      wg.add(fl);
    });
  }
  return wg;
}

// Helper: Scalloped striped café/shop awning
function makeStripedAwning(width, depth, colA, colB, powerSave = false) {
  const ag = new THREE.Group();
  const stripes = 5;
  const sw = width / stripes;
  const matA = makeMat(colA, {}, powerSave);
  const matB = makeMat(colB, {}, powerSave);
  for (let i = 0; i < stripes; i++) {
    const mat = i % 2 === 0 ? matA : matB;
    const x = -width / 2 + sw * (i + 0.5);
    const seg = meshOf(new RoundedBoxGeometry(sw * 1.02, 0.07, depth, 2, 0.025), mat);
    seg.position.set(x, 0, 0);
    const scallop = meshOf(new THREE.CylinderGeometry(sw * 0.48, sw * 0.48, 0.065, 12), mat);
    scallop.rotation.x = Math.PI / 2;
    scallop.position.set(x, -0.02, depth * 0.48);
    ag.add(seg, scallop);
  }
  ag.rotation.x = 0.24;
  return ag;
}

/**
 * Create a handcrafted 4-level owned property building (level 0..3).
 */
export function createOwnedBuilding(level, ownerColor, { isMine = false, powerSave = false } = {}) {
  const group = new THREE.Group();
  const animatedParts = [];
  const rotatingStars = [];

  const colMat = makeMat(ownerColor, { clearcoat: 0.44 }, powerSave);
  const creamMat = makeMat(0xfff9ef, { roughness: 0.46, clearcoat: 0.25 }, powerSave);
  const stoneMat = makeMat(0xe8d9c4, { roughness: 0.62, clearcoat: 0.1 }, powerSave);
  const woodMat = makeMat(0x9c6238, { roughness: 0.52 }, powerSave);
  const grassMat = makeMat(0x52cc7a, { roughness: 0.55, clearcoat: 0.18 }, powerSave);
  const goldMat = makeGoldMat(powerSave);
  const winMat = makeGlowWinMat();

  // Ground contact shadow + rounded ownership plinth
  group.add(makeContactShadow(0.72, 0.68));
  const basePad = meshOf(new RoundedBoxGeometry(1.04, 0.08, 1.04, 2, 0.035), colMat);
  basePad.position.y = 0.04;
  group.add(basePad);
  if (isMine) {
    const myTrim = meshOf(new RoundedBoxGeometry(1.12, 0.055, 1.12, 2, 0.025), goldMat);
    myTrim.position.y = 0.028;
    group.add(myTrim);
  }

  if (level === 0) {
    // Lv 0: Cozy miniature garden plot + white picket fence + wavy owner pennant flag
    const lawn = meshOf(new RoundedBoxGeometry(0.92, 0.06, 0.92, 2, 0.025), grassMat);
    lawn.position.y = 0.075;
    group.add(lawn);

    const pole = meshOf(new THREE.CylinderGeometry(0.038, 0.046, 1.02, 14), woodMat);
    pole.position.set(-0.1, 0.58, -0.05);
    const finial = meshOf(new THREE.SphereGeometry(0.078, 14, 12), goldMat);
    finial.position.set(-0.1, 1.11, -0.05);

    // Wavy pennant flag banner with golden star emblem
    const flagGroup = new THREE.Group();
    flagGroup.position.set(-0.08, 0.87, -0.05);
    const flagMain = meshOf(new RoundedBoxGeometry(0.46, 0.30, 0.048, 2, 0.022), colMat);
    flagMain.position.set(0.23, 0, 0);
    const flagStripe = meshOf(new RoundedBoxGeometry(0.47, 0.07, 0.054, 2, 0.018), creamMat);
    flagStripe.position.set(0.23, -0.06, 0);
    const flagStar = meshOf(new THREE.OctahedronGeometry(0.062, 0), goldMat);
    flagStar.scale.set(1, 1, 0.45);
    flagStar.position.set(0.22, 0.045, 0.028);
    flagGroup.add(flagMain, flagStripe, flagStar);
    animatedParts.push({ obj: flagGroup, mode: 'flagWave', phase: Math.random() * 6 });

    // Front picket fence + tiny flower bush
    [-0.32, -0.11, 0.11, 0.32].forEach(fx => {
      const post = meshOf(new THREE.CapsuleGeometry(0.036, 0.18, 6, 10), creamMat);
      post.position.set(fx, 0.2, 0.34);
      group.add(post);
    });
    const rail = meshOf(new RoundedBoxGeometry(0.72, 0.045, 0.045, 2, 0.018), creamMat);
    rail.position.set(0, 0.21, 0.34);

    const bush = meshOf(new THREE.SphereGeometry(0.15, 14, 12), grassMat);
    bush.position.set(0.3, 0.19, -0.22);
    const bush2 = meshOf(new THREE.SphereGeometry(0.105, 12, 10), grassMat);
    bush2.position.set(0.18, 0.16, -0.30);
    const bud = new THREE.Mesh(new THREE.SphereGeometry(0.046, 8, 6), makeMat(0xff8fab, {}, powerSave));
    bud.position.set(0.34, 0.30, -0.18);
    const bud2 = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 6), makeMat(0xffd166, {}, powerSave));
    bud2.position.set(0.20, 0.25, -0.27);
    group.add(pole, finial, flagGroup, rail, bush, bush2, bud, bud2);
  } else if (level === 1) {
    // Lv 1: Storybook Cottage (thick gable roof, arched wood door, glowing flowerbox windows, puffing chimney!)
    const foundation = meshOf(new RoundedBoxGeometry(0.86, 0.14, 0.8, 2, 0.04), stoneMat);
    foundation.position.y = 0.14;
    const walls = meshOf(new RoundedBoxGeometry(0.80, 0.56, 0.74, 2, 0.08), creamMat);
    walls.position.y = 0.44;
    group.add(foundation, walls);

    const roof = makeGableRoof(0.92, 0.46, 0.80, colMat, creamMat);
    roof.position.y = 0.94;
    group.add(roof);

    // Chimney + gently drifting marshmallow smoke puff
    const chimney = meshOf(new RoundedBoxGeometry(0.16, 0.36, 0.16, 2, 0.04), makeMat(0xd97742, {}, powerSave));
    chimney.position.set(0.24, 0.96, -0.16);
    const chimRim = meshOf(new RoundedBoxGeometry(0.2, 0.06, 0.2, 2, 0.025), stoneMat);
    chimRim.position.set(0.24, 1.15, -0.16);
    const puff = new THREE.Mesh(
      new THREE.SphereGeometry(0.085, 10, 8),
      new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.72, roughness: 0.9 })
    );
    puff.position.set(0.24, 1.32, -0.16);
    animatedParts.push({ obj: puff, mode: 'smoke', baseY: 1.24, phase: Math.random() * 6 });
    group.add(chimney, chimRim, puff);

    // Arched cozy wooden door + step + brass knob
    const door = meshOf(new THREE.CapsuleGeometry(0.11, 0.16, 8, 12), woodMat);
    door.scale.set(1, 1, 0.35);
    door.position.set(0, 0.31, 0.37);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 8), goldMat);
    knob.position.set(0.06, 0.31, 0.41);
    const step = meshOf(new RoundedBoxGeometry(0.28, 0.06, 0.14, 2, 0.02), stoneMat);
    step.position.set(0, 0.10, 0.43);

    // Glowing front & side windows with flowerboxes
    const winL = makeWindow(0.15, 0.15, woodMat, winMat, true, 0xff758f, powerSave);
    winL.position.set(-0.24, 0.47, 0.365);
    const winR = makeWindow(0.15, 0.15, woodMat, winMat, true, 0xffd166, powerSave);
    winR.position.set(0.24, 0.47, 0.365);
    const winSide = makeWindow(0.22, 0.16, woodMat, winMat, false, 0xff758f, powerSave);
    winSide.rotation.y = Math.PI / 2;
    winSide.position.set(0.4, 0.47, 0);

    group.add(door, knob, step, winL, winR, winSide);
  } else if (level === 2) {
    // Lv 2: Mediterranean Two-Story Villa (balcony railing, scalloped awning, arched French doors, sculpted cypress!)
    const base = meshOf(new RoundedBoxGeometry(0.94, 0.14, 0.9, 2, 0.04), stoneMat);
    base.position.y = 0.14;
    const floor1 = meshOf(new RoundedBoxGeometry(0.88, 0.56, 0.84, 2, 0.08), creamMat);
    floor1.position.y = 0.46;
    const balcony = meshOf(new RoundedBoxGeometry(1.02, 0.1, 0.98, 2, 0.04), creamMat);
    balcony.position.y = 0.74;
    const floor2 = meshOf(new RoundedBoxGeometry(0.84, 0.54, 0.8, 2, 0.08), makeMat(0xfff3de, {}, powerSave));
    floor2.position.y = 1.04;
    group.add(base, floor1, balcony, floor2);

    // Cute balcony railing posts along front
    [-0.42, -0.21, 0, 0.21, 0.42].forEach(rx => {
      const rp = meshOf(new THREE.CylinderGeometry(0.022, 0.022, 0.16, 8), creamMat);
      rp.position.set(rx, 0.85, 0.46);
      group.add(rp);
    });
    const topRail = meshOf(new RoundedBoxGeometry(0.92, 0.036, 0.04, 2, 0.015), creamMat);
    topRail.position.set(0, 0.93, 0.46);
    group.add(topRail);

    // Thick gable roof + roof spire finial
    const roof = makeGableRoof(0.96, 0.44, 0.88, colMat, creamMat);
    roof.position.y = 1.52;
    const spire = meshOf(new THREE.SphereGeometry(0.08, 12, 10), goldMat);
    spire.position.y = 1.80;
    group.add(roof, spire);

    // Striped awning over ground-floor French doors
    const awning = makeStripedAwning(0.68, 0.26, ownerColor, 0xfffaf2, powerSave);
    awning.position.set(0, 0.62, 0.48);
    const door = meshOf(new RoundedBoxGeometry(0.32, 0.38, 0.06, 2, 0.03), woodMat);
    door.position.set(0, 0.36, 0.42);
    const doorGlass = new THREE.Mesh(new RoundedBoxGeometry(0.22, 0.26, 0.068, 2, 0.02), winMat);
    doorGlass.position.set(0, 0.39, 0.42);
    group.add(awning, door, doorGlass);

    // Upper floor cozy glowing windows (front & back)
    [-0.22, 0.22].forEach(wx => {
      const wf = makeWindow(0.18, 0.2, woodMat, winMat, true, 0xff8fab, powerSave);
      wf.position.set(wx, 1.07, 0.4);
      const wb = makeWindow(0.18, 0.2, woodMat, winMat, false, 0xff8fab, powerSave);
      wb.rotation.y = Math.PI;
      wb.position.set(wx, 1.07, -0.4);
      group.add(wf, wb);
    });

    // Potted miniature garden cypress tree on corner
    const pot = meshOf(new THREE.CylinderGeometry(0.09, 0.065, 0.12, 12), makeMat(0xd97742, {}, powerSave));
    pot.position.set(-0.44, 0.14, 0.44);
    const tree = meshOf(new THREE.CapsuleGeometry(0.09, 0.22, 8, 12), grassMat);
    tree.position.set(-0.44, 0.34, 0.44);
    group.add(pot, tree);
  } else {
    // Lv 3: Art Deco Grand Skyscraper (stepped tiers, rich glazed window bays, bronze mullions, spinning gold star!)
    const towerCream = makeMat(0xfdf7ec, { roughness: 0.36, clearcoat: 0.45 }, powerSave);
    const towerGlass = makeMat(0x2d5e82, { roughness: 0.14, metalness: 0.15, clearcoat: 0.95, emissive: 0x38bdf8, emissiveIntensity: 0.22 }, powerSave);
    const warmGlass = makeMat(0xffcf6e, { roughness: 0.16, clearcoat: 0.8, emissive: 0xffb703, emissiveIntensity: 0.55 }, powerSave);
    const bronzeMat = makeMat(0x6b4730, { roughness: 0.36, metalness: 0.38 }, powerSave);

    const lobby = meshOf(new RoundedBoxGeometry(0.96, 0.48, 0.96, 2, 0.08), towerCream);
    lobby.position.y = 0.30;
    const lobbyBelt = meshOf(new RoundedBoxGeometry(1.0, 0.075, 1.0, 2, 0.025), colMat);
    lobbyBelt.position.y = 0.54;
    const midTower = meshOf(new RoundedBoxGeometry(0.82, 1.14, 0.82, 2, 0.09), towerCream);
    midTower.position.y = 1.10;
    const midBelt = meshOf(new RoundedBoxGeometry(0.86, 0.075, 0.86, 2, 0.025), colMat);
    midBelt.position.y = 1.66;
    const upperTower = meshOf(new RoundedBoxGeometry(0.64, 0.46, 0.64, 2, 0.08), towerCream);
    upperTower.position.y = 1.90;
    const crown = meshOf(new RoundedBoxGeometry(0.74, 0.18, 0.74, 2, 0.06), colMat);
    crown.position.y = 2.18;
    group.add(lobby, lobbyBelt, midTower, midBelt, upperTower, crown);

    // Grand recessed lobby entrance + bronze awning + warm lamps
    const entryAwning = meshOf(new RoundedBoxGeometry(0.50, 0.07, 0.22, 2, 0.028), goldMat);
    entryAwning.position.set(0, 0.44, 0.52);
    const doorFrame = meshOf(new RoundedBoxGeometry(0.38, 0.36, 0.06, 2, 0.03), bronzeMat);
    doorFrame.position.set(0, 0.25, 0.465);
    const door = new THREE.Mesh(new RoundedBoxGeometry(0.30, 0.30, 0.072, 2, 0.02), warmGlass);
    door.position.set(0, 0.24, 0.468);
    const doorBar = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.30, 0.08), bronzeMat);
    doorBar.position.set(0, 0.24, 0.472);
    [-0.25, 0.25].forEach(lx => {
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.036, 10, 8), warmGlass);
      lamp.position.set(lx, 0.35, 0.49);
      group.add(lamp);
    });
    group.add(entryAwning, doorFrame, door, doorBar);

    // Crisp glazed Art Deco window bays on all 4 facades (alternating cool cyan glass & cozy warm lit offices)
    [0, Math.PI / 2, Math.PI, -Math.PI / 2].forEach((rot, sideIdx) => {
      const facade = new THREE.Group();
      facade.rotation.y = rot;
      // 3 rows x 3 columns on midTower
      [0.78, 1.10, 1.42].forEach((wy, rowIdx) => {
        [-0.22, 0, 0.22].forEach((wx, colIdx) => {
          const isLit = (rowIdx + colIdx + sideIdx) % 3 !== 0;
          const paneFrame = new THREE.Mesh(new RoundedBoxGeometry(0.16, 0.21, 0.04, 1, 0.015), bronzeMat);
          paneFrame.position.set(wx, wy, 0.405);
          const pane = new THREE.Mesh(new RoundedBoxGeometry(0.125, 0.175, 0.048, 1, 0.012), isLit ? warmGlass : towerGlass);
          pane.position.set(wx, wy, 0.408);
          facade.add(paneFrame, pane);
        });
      });
      // 2 penthouse panoramic windows on upperTower
      [-0.14, 0.14].forEach((wx, ci) => {
        const pFrame = new THREE.Mesh(new RoundedBoxGeometry(0.20, 0.22, 0.04, 1, 0.015), bronzeMat);
        pFrame.position.set(wx, 1.91, 0.315);
        const pPane = new THREE.Mesh(new RoundedBoxGeometry(0.165, 0.185, 0.048, 1, 0.012), (ci + sideIdx) % 2 === 0 ? warmGlass : towerGlass);
        pPane.position.set(wx, 1.91, 0.318);
        facade.add(pFrame, pPane);
      });
      group.add(facade);
    });

    // Corner golden finials on crown deck
    [[-0.30, -0.30], [0.30, -0.30], [-0.30, 0.30], [0.30, 0.30]].forEach(([cx, cz]) => {
      const orb = meshOf(new THREE.SphereGeometry(0.055, 10, 8), goldMat);
      orb.position.set(cx, 2.30, cz);
      group.add(orb);
    });

    // Spire + spinning golden star crown
    const spire = meshOf(new THREE.CylinderGeometry(0.028, 0.07, 0.32, 12), goldMat);
    spire.position.y = 2.40;
    const starGroup = new THREE.Group();
    starGroup.position.y = 2.70;
    const star = meshOf(new THREE.OctahedronGeometry(0.22, 0), goldMat);
    const halo = meshOf(new THREE.TorusGeometry(0.28, 0.026, 10, 28), goldMat);
    halo.rotation.x = Math.PI / 3;
    starGroup.add(star, halo);
    rotatingStars.push(starGroup);
    group.add(spire, starGroup);
  }

  return { group, animatedParts, sirenLights: [], rotatingStars };
}

/**
 * Create one of the 8 handcrafted special board landmarks.
 */
export function createLandmark(type, { powerSave = false } = {}) {
  const group = new THREE.Group();
  const animatedParts = [];
  const sirenLights = [];
  const rotatingStars = [];

  const creamMat = makeMat(0xfff9ef, { roughness: 0.44, clearcoat: 0.28 }, powerSave);
  const stoneMat = makeMat(0xe8d9c4, { roughness: 0.58 }, powerSave);
  const goldMat = makeGoldMat(powerSave);
  const winMat = makeGlowWinMat();

  group.add(makeContactShadow(0.68, 0.7));

  if (type === 'start') {
    // Celebratory Victory Archway with marble pillars, curved arch & floating golden crown
    const baseL = meshOf(new RoundedBoxGeometry(0.28, 0.14, 0.28, 2, 0.04), stoneMat);
    baseL.position.set(-0.44, 0.07, 0);
    const baseR = baseL.clone(); baseR.position.x = 0.44;
    [-0.44, 0.44].forEach(x => {
      const col = meshOf(new THREE.CylinderGeometry(0.095, 0.115, 1.18, 18), creamMat);
      col.position.set(x, 0.72, 0);
      const cap = meshOf(new RoundedBoxGeometry(0.24, 0.1, 0.24, 2, 0.03), goldMat);
      cap.position.set(x, 1.32, 0);
      group.add(col, cap);
    });
    const arch = meshOf(new THREE.TorusGeometry(0.44, 0.11, 14, 28, Math.PI), makeMat(0xff6b8b, { clearcoat: 0.48 }, powerSave));
    arch.position.set(0, 1.28, 0);
    const trim = meshOf(new THREE.TorusGeometry(0.44, 0.035, 10, 28, Math.PI), goldMat);
    trim.position.set(0, 1.28, 0.09);

    const crown = new THREE.Group();
    crown.position.set(0, 2.04, 0);
    const gem = meshOf(new THREE.OctahedronGeometry(0.22, 0), goldMat);
    const ring = meshOf(new THREE.TorusGeometry(0.27, 0.026, 8, 24), goldMat);
    ring.rotation.x = Math.PI / 2.6;
    crown.add(gem, ring);
    animatedParts.push({ obj: crown, mode: 'spinBob', baseY: 2.04, phase: 0 });
    group.add(baseL, baseR, arch, trim, crown);
  } else if (type === 'shop') {
    // Boutique Card Shop with scalloped striped awning, display window & floating holographic card sign!
    const deck = meshOf(new RoundedBoxGeometry(0.96, 0.1, 0.86, 2, 0.035), stoneMat);
    deck.position.y = 0.05;
    const body = meshOf(new RoundedBoxGeometry(0.88, 0.64, 0.76, 2, 0.09), creamMat);
    body.position.y = 0.40;
    const roofTrim = meshOf(new RoundedBoxGeometry(0.94, 0.12, 0.82, 2, 0.04), makeMat(0x2ec4b6, {}, powerSave));
    roofTrim.position.y = 0.76;
    const awning = makeStripedAwning(0.92, 0.28, 0x2ec4b6, 0xfffaf2, powerSave);
    awning.position.set(0, 0.62, 0.46);

    // Showcase front window with mini colorful cards inside
    const showcase = new THREE.Mesh(new RoundedBoxGeometry(0.62, 0.34, 0.05, 2, 0.025), winMat);
    showcase.position.set(0, 0.36, 0.375);
    [-0.16, 0, 0.16].forEach((cx, ci) => {
      const miniCard = meshOf(new RoundedBoxGeometry(0.11, 0.16, 0.02, 1, 0.01), makeMat([0xff6b8b, 0x4cc9f0, 0xffd166][ci], {}, powerSave));
      miniCard.position.set(cx, 0.34, 0.405);
      miniCard.rotation.z = (ci - 1) * 0.14;
      group.add(miniCard);
    });

    // Spinning rooftop holographic card sign
    const sign = new THREE.Group();
    sign.position.set(0, 1.18, 0);
    const cardFrame = meshOf(new RoundedBoxGeometry(0.34, 0.44, 0.07, 2, 0.04), goldMat);
    const cardFace = meshOf(new RoundedBoxGeometry(0.26, 0.36, 0.08, 2, 0.025), makeMat(0x4cc9f0, { emissive: 0x38bdf8, emissiveIntensity: 0.45 }, powerSave));
    sign.add(cardFrame, cardFace);
    animatedParts.push({ obj: sign, mode: 'spinBob', baseY: 1.18, phase: Math.random() * 6 });
    group.add(deck, body, roofTrim, awning, showcase, sign);
  } else if (type === 'bank') {
    // Classical Golden Dome Vault with 4 marble columns, pediment & spinning coin emblem
    const step1 = meshOf(new RoundedBoxGeometry(1.06, 0.09, 0.94, 2, 0.03), stoneMat);
    step1.position.y = 0.045;
    const step2 = meshOf(new RoundedBoxGeometry(0.96, 0.08, 0.84, 2, 0.03), creamMat);
    step2.position.y = 0.12;
    const vault = meshOf(new RoundedBoxGeometry(0.84, 0.58, 0.68, 2, 0.07), makeMat(0xfff3d6, {}, powerSave));
    vault.position.set(0, 0.44, -0.04);
    const architrave = meshOf(new RoundedBoxGeometry(0.96, 0.12, 0.84, 2, 0.035), creamMat);
    architrave.position.y = 0.78;
    // 4 front neoclassical columns
    [-0.36, -0.13, 0.13, 0.36].forEach(px => {
      const pillar = meshOf(new THREE.CylinderGeometry(0.046, 0.055, 0.56, 14), creamMat);
      pillar.position.set(px, 0.44, 0.34);
      group.add(pillar);
    });
    const dome = meshOf(new THREE.SphereGeometry(0.42, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.52), goldMat);
    dome.position.y = 0.82;
    const coin = meshOf(new THREE.CylinderGeometry(0.22, 0.22, 0.075, 24), goldMat);
    coin.rotation.x = Math.PI / 2;
    coin.position.y = 1.48;
    animatedParts.push({ obj: coin, mode: 'spinBob', baseY: 1.48, phase: Math.random() * 6 });
    group.add(step1, step2, vault, architrave, dome, coin);
  } else if (type === 'forge') {
    // Blacksmith Hearth: round stone plinth + sculpted horned anvil + leaning hammer + warm glowing flame!
    const hearth = meshOf(new THREE.CylinderGeometry(0.48, 0.56, 0.26, 22), makeMat(0x707d91, {}, powerSave));
    hearth.position.y = 0.13;
    const rim = meshOf(new THREE.TorusGeometry(0.47, 0.045, 10, 24), stoneMat);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.26;

    // Real horned anvil silhouette
    const anvilMat = makeMat(0x2c3545, { roughness: 0.32, metalness: 0.55 }, powerSave);
    const anvilFoot = meshOf(new RoundedBoxGeometry(0.44, 0.12, 0.30, 2, 0.03), anvilMat);
    anvilFoot.position.y = 0.32;
    const anvilWaist = meshOf(new RoundedBoxGeometry(0.28, 0.16, 0.22, 2, 0.03), anvilMat);
    anvilWaist.position.y = 0.44;
    const anvilTop = meshOf(new RoundedBoxGeometry(0.56, 0.14, 0.28, 2, 0.04), anvilMat);
    anvilTop.position.set(-0.04, 0.56, 0);
    const horn = meshOf(new THREE.ConeGeometry(0.11, 0.30, 14), anvilMat);
    horn.rotation.z = -Math.PI / 2;
    horn.position.set(0.34, 0.56, 0);

    // Mini blacksmith hammer leaning beside anvil
    const handle = meshOf(new THREE.CapsuleGeometry(0.028, 0.36, 6, 8), makeMat(0x9c6238, {}, powerSave));
    handle.position.set(-0.34, 0.45, 0.18);
    handle.rotation.z = 0.38;
    const hHead = meshOf(new RoundedBoxGeometry(0.18, 0.11, 0.11, 2, 0.03), anvilMat);
    hHead.position.set(-0.42, 0.62, 0.18);
    hHead.rotation.z = 0.38;

    // Warm layered flickering forge flame
    const flameGroup = new THREE.Group();
    flameGroup.position.set(0, 0.72, -0.14);
    const outerF = new THREE.Mesh(new THREE.SphereGeometry(0.2, 16, 14), new THREE.MeshStandardMaterial({ color: 0xff8c24, emissive: 0xff6200, emissiveIntensity: 1.55 }));
    outerF.scale.set(0.92, 1.55, 0.92);
    const innerF = new THREE.Mesh(new THREE.SphereGeometry(0.12, 14, 12), new THREE.MeshStandardMaterial({ color: 0xfff5b8, emissive: 0xffe066, emissiveIntensity: 1.9 }));
    innerF.scale.set(0.86, 1.38, 0.86);
    innerF.position.y = -0.04;
    flameGroup.add(outerF, innerF);
    animatedParts.push({ obj: flameGroup, mode: 'flicker', baseY: 0.78, phase: Math.random() * 6 });

    group.add(hearth, rim, anvilFoot, anvilWaist, anvilTop, horn, handle, hHead, flameGroup);
  } else if (type === 'jail') {
    // Cute Police Booth with recessed barred window, golden badge & flashing red/blue twin sirens
    const base = meshOf(new RoundedBoxGeometry(0.96, 0.1, 0.96, 2, 0.035), stoneMat);
    base.position.y = 0.05;
    const booth = meshOf(new RoundedBoxGeometry(0.86, 0.76, 0.86, 2, 0.1), makeMat(0x7c8ea8, {}, powerSave));
    booth.position.y = 0.46;
    const roof = meshOf(new RoundedBoxGeometry(1.0, 0.16, 1.0, 2, 0.06), makeMat(0x324158, {}, powerSave));
    roof.position.y = 0.90;
    const recess = new THREE.Mesh(new RoundedBoxGeometry(0.48, 0.36, 0.05, 2, 0.02), makeMat(0x1e293b, {}, powerSave));
    recess.position.set(0, 0.52, 0.42);
    [-0.14, 0, 0.14].forEach(bx => {
      const bar = meshOf(new THREE.CapsuleGeometry(0.022, 0.32, 4, 8), makeMat(0xcbd5e1, { metalness: 0.4 }, powerSave));
      bar.position.set(bx, 0.52, 0.45);
      group.add(bar);
    });
    const badge = meshOf(new THREE.OctahedronGeometry(0.09, 0), goldMat);
    badge.scale.set(1, 1, 0.35);
    badge.position.set(0, 0.90, 0.51);

    const sirenL = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 14), new THREE.MeshStandardMaterial({ color: 0xff4d6d, emissive: 0xff2a55, emissiveIntensity: 1.5 }));
    sirenL.position.set(-0.22, 1.06, 0);
    const sirenR = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 14), new THREE.MeshStandardMaterial({ color: 0x56cfe1, emissive: 0x38bdf8, emissiveIntensity: 1.5 }));
    sirenR.position.set(0.22, 1.06, 0);
    sirenLights.push({ l: sirenL, r: sirenR });

    group.add(base, booth, roof, recess, badge, sirenL, sirenR);
  } else if (type === 'park') {
    // Relic Treasure Garden: lush lawn pad + slightly open gold-trimmed chest + floating emerald relic crystal!
    const turf = meshOf(new THREE.CylinderGeometry(0.56, 0.62, 0.12, 24), makeMat(0x52cc7a, {}, powerSave));
    turf.position.y = 0.06;
    const chestWood = makeMat(0xb86b2c, { clearcoat: 0.38 }, powerSave);
    const chest = meshOf(new RoundedBoxGeometry(0.74, 0.38, 0.52, 2, 0.07), chestWood);
    chest.position.y = 0.28;
    const trimBand = meshOf(new RoundedBoxGeometry(0.78, 0.09, 0.56, 2, 0.03), goldMat);
    trimBand.position.y = 0.30;
    const lock = meshOf(new RoundedBoxGeometry(0.12, 0.14, 0.08, 2, 0.03), goldMat);
    lock.position.set(0, 0.34, 0.27);
    // Slightly tilted-open curved chest lid
    const lid = meshOf(new THREE.CylinderGeometry(0.26, 0.26, 0.74, 18, 1, false, 0, Math.PI), chestWood);
    lid.rotation.z = Math.PI / 2;
    lid.rotation.x = -0.32;
    lid.position.set(0, 0.49, -0.1);
    const gem = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.22, 0),
      new THREE.MeshPhysicalMaterial({ color: 0x52cc7a, emissive: 0x10b981, emissiveIntensity: 0.75, roughness: 0.12, clearcoat: 1 })
    );
    gem.position.y = 0.98;
    gem.castShadow = true;
    animatedParts.push({ obj: gem, mode: 'spinBob', baseY: 0.98, phase: 1.2 });
    group.add(turf, chest, trimBand, lock, lid, gem);
  } else if (type === 'chance') {
    // Fortune Astrological Pedestal + floating glowing cyan crystal orb + orbiting golden star ring!
    const step1 = meshOf(new THREE.CylinderGeometry(0.46, 0.54, 0.14, 24), makeMat(0x3c6e9e, {}, powerSave));
    step1.position.y = 0.07;
    const step2 = meshOf(new THREE.CylinderGeometry(0.32, 0.38, 0.14, 24), creamMat);
    step2.position.y = 0.20;
    const orbGroup = new THREE.Group();
    orbGroup.position.y = 0.80;
    const orb = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.26, 1),
      new THREE.MeshPhysicalMaterial({ color: 0x72efdd, emissive: 0x38bdf8, emissiveIntensity: 0.75, roughness: 0.12, clearcoat: 1 })
    );
    orb.castShadow = true;
    const ring = meshOf(new THREE.TorusGeometry(0.36, 0.032, 10, 32), goldMat);
    ring.rotation.x = Math.PI / 2.5;
    orbGroup.add(orb, ring);
    animatedParts.push({ obj: orbGroup, mode: 'spinBob', baseY: 0.80, phase: Math.random() * 6 });
    group.add(step1, step2, orbGroup);
  } else if (type === 'tax') {
    // Royal Violet Tax Monument with gently rocking Golden Balance Scale!
    const base = meshOf(new RoundedBoxGeometry(0.76, 0.16, 0.76, 2, 0.05), stoneMat);
    base.position.y = 0.08;
    const ped = meshOf(new RoundedBoxGeometry(0.58, 0.52, 0.58, 2, 0.09), makeMat(0x8b5cf6, { clearcoat: 0.45 }, powerSave));
    ped.position.y = 0.40;
    const pillar = meshOf(new THREE.CylinderGeometry(0.045, 0.06, 0.48, 12), goldMat);
    pillar.position.y = 0.88;
    const topGem = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.11, 0),
      new THREE.MeshPhysicalMaterial({ color: 0xddd6fe, emissive: 0xa78bfa, emissiveIntensity: 0.75, roughness: 0.15, clearcoat: 1 })
    );
    topGem.position.y = 1.18;

    // Gently rocking balance beam + two golden pans
    const beamGroup = new THREE.Group();
    beamGroup.position.y = 1.04;
    const beam = meshOf(new THREE.CapsuleGeometry(0.025, 0.58, 6, 10), goldMat);
    beam.rotation.z = Math.PI / 2;
    beamGroup.add(beam);
    [-0.28, 0.28].forEach(px => {
      const cord = meshOf(new THREE.CylinderGeometry(0.012, 0.012, 0.22, 6), goldMat);
      cord.position.set(px, -0.11, 0);
      const pan = meshOf(new THREE.CylinderGeometry(0.11, 0.06, 0.05, 16), goldMat);
      pan.position.set(px, -0.23, 0);
      beamGroup.add(cord, pan);
    });
    animatedParts.push({ obj: beamGroup, mode: 'rock', phase: Math.random() * 6 });
    group.add(base, ped, pillar, topGem, beamGroup);
  }

  return { group, animatedParts, sirenLights, rotatingStars };
}

/**
 * Shared animation tick for building/landmark animated parts (flag wave, smoke, spinBob, flicker, rock).
 */
export function tickArchitecturalParts(parts, dt, elapsed) {
  parts.forEach(ap => {
    if (ap.mode === 'spinBob') {
      ap.obj.rotation.y += dt * 1.8;
      ap.obj.position.y = ap.baseY + Math.sin(elapsed * 2.8 + ap.phase) * 0.09;
    } else if (ap.mode === 'flicker') {
      const s = 0.88 + Math.sin(elapsed * 14 + ap.phase) * 0.16;
      ap.obj.scale.set(1, s, 1);
    } else if (ap.mode === 'flagWave') {
      ap.obj.rotation.y = Math.sin(elapsed * 4.2 + ap.phase) * 0.14;
    } else if (ap.mode === 'smoke') {
      const cyc = (elapsed * 0.55 + ap.phase) % 1;
      ap.obj.position.y = ap.baseY + cyc * 0.42;
      ap.obj.scale.setScalar(0.55 + cyc * 0.9);
      ap.obj.material.opacity = (1 - cyc) * 0.65;
    } else if (ap.mode === 'rock') {
      ap.obj.rotation.z = Math.sin(elapsed * 2.2 + ap.phase) * 0.14;
    }
  });
}
