import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { createCharacterRig, CHARACTER_PROFILES } from './characters.js';
import { createOwnedBuilding, createLandmark, tickArchitecturalParts, BUILDING_CATALOG } from './buildings.js';
import {
  createLighthouse, createSakuraTree, createToriiGate, createSakuraPagoda,
  createStoneLantern, createNeonCrystalTree, createNeonSpire,
  createEqualizerCluster, createCyberYacht, tickWorldDiorama
} from './worlds.js';
import { CARDS_DB, ALL_CARD_IDS, RELICS } from '@shared/gameData.js';
import {
  renderCardArt, renderRelicArt, cardCategory,
  CARD_PALETTES, RARITY_META, bindCardTilt
} from './cardArt.js';

bindCardTilt(document);

const stage = document.getElementById('stage');
const isMobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent || '') || Math.min(window.innerWidth, window.innerHeight) <= 820;
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isMobile ? 2 : 2.25));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.06;
stage.appendChild(renderer.domElement);
renderer.domElement.addEventListener('webglcontextlost', e => e.preventDefault(), false);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xfff5e6);

const camera = new THREE.PerspectiveCamera(34, window.innerWidth / window.innerHeight, 0.1, 60);
camera.position.set(-0.18, 1.48, 3.65);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.target.set(-0.18, 0.88, 0);
controls.minDistance = 1.6;
controls.maxDistance = 11.0;
controls.maxPolarAngle = Math.PI * 0.52;

// Studio PMREM reflection environment
const pmrem = new THREE.PMREMGenerator(renderer);
const roomEnv = new RoomEnvironment();
scene.environment = pmrem.fromScene(roomEnv, 0.04).texture;
if ('environmentIntensity' in scene) scene.environmentIntensity = 0.56;
roomEnv.dispose();
pmrem.dispose();

// 3-Point Toybox Studio Lighting
const amb = new THREE.AmbientLight(0xfff2e4, 0.65);
const hemi = new THREE.HemisphereLight(0xfffaf2, 0xd9b89c, 0.72);
const key = new THREE.DirectionalLight(0xfff4e0, 1.48);
key.position.set(4.5, 8.5, 6.0);
key.castShadow = true;
const shadowRes = isMobile ? 1024 : 2048;
key.shadow.mapSize.set(shadowRes, shadowRes);
key.shadow.bias = -0.0004;
key.shadow.normalBias = 0.02;
const rim = new THREE.DirectionalLight(0xffdfba, 0.65);
rim.position.set(-5.0, 4.5, -5.0);
scene.add(amb, hemi, key, rim);

// Porcelain Turntable Pedestal + Seamless Studio Floor
const floor = new THREE.Mesh(
  new THREE.CircleGeometry(24, 48),
  new THREE.MeshStandardMaterial({ color: 0xfbeed9, roughness: 0.88 })
);
floor.rotation.x = -Math.PI / 2;
floor.position.y = -0.18;
floor.receiveShadow = true;
scene.add(floor);

const pedestal = new THREE.Group();
const pedTop = new THREE.Mesh(
  new THREE.CylinderGeometry(2.9, 3.05, 0.18, 56),
  new THREE.MeshPhysicalMaterial({ color: 0xfffaf2, roughness: 0.35, clearcoat: 0.38 })
);
pedTop.position.y = -0.09;
pedTop.receiveShadow = true;
pedTop.castShadow = true;
const pedGold = new THREE.Mesh(
  new THREE.TorusGeometry(2.92, 0.045, 14, 64),
  new THREE.MeshPhysicalMaterial({ color: 0xffd24c, roughness: 0.22, metalness: 0.6, clearcoat: 0.5 })
);
pedGold.rotation.x = Math.PI / 2;
pedGold.position.y = -0.01;
pedestal.add(pedTop, pedGold);
scene.add(pedestal);

const rigs = CHARACTER_PROFILES.map((_, idx) => createCharacterRig(idx));
const showcaseGroup = new THREE.Group();
scene.add(showcaseGroup);

let activePillar = 'characters'; // 'characters' | 'buildings'
let activeCharMode = '0';
let activeExpr = 'idle';
let activeAct = 'idle';

let activeBldgMode = 'evo';
let activeOwnerColor = '#00c2f3';
let bldgSpin = false;
let activeArchParts = [];
let activeSirens = [];
let activeStars = [];

const rigRoots = new Set(rigs.map(r => r.root));
function disposeShowcaseNode(node) {
  if (!node || rigRoots.has(node)) return;
  node.traverse(obj => {
    if (obj.geometry && !obj.geometry.userData?.shared) {
      obj.geometry.dispose?.();
    }
    const mats = Array.isArray(obj.material) ? obj.material : (obj.material ? [obj.material] : []);
    mats.forEach(mat => {
      if (!mat || mat.userData?.shared) return;
      if (mat.map && !mat.map.userData?.shared) mat.map.dispose?.();
      if (mat.emissiveMap && mat.emissiveMap !== mat.map && !mat.emissiveMap.userData?.shared) mat.emissiveMap.dispose?.();
      mat.dispose?.();
    });
  });
}

function clearShowcase() {
  while (showcaseGroup.children.length) {
    const ch = showcaseGroup.children[0];
    showcaseGroup.remove(ch);
    disposeShowcaseNode(ch);
  }
  showcaseGroup.rotation.y = 0;
  activeArchParts = [];
  activeSirens = [];
  activeStars = [];
}

function setCardText(name, title, tag) {
  document.getElementById('hcName').textContent = name;
  document.getElementById('hcTitle').textContent = title;
  document.getElementById('hcTag').textContent = tag;
}

function showCharacterMode(mode) {
  activeCharMode = mode;
  clearShowcase();
  if (mode === 'all') {
    const xs = [-1.52, -0.52, 0.52, 1.52];
    const zs = [0.22, -0.16, -0.16, 0.22];
    rigs.forEach((rig, i) => {
      rig.root.position.set(xs[i], 0, zs[i]);
      rig.root.rotation.y = (1.5 - i) * 0.12;
      rig.root.scale.setScalar(0.96);
      rig.setExpression(activeExpr);
      showcaseGroup.add(rig.root);
    });
    camera.position.set(-0.48, 1.72, 6.05);
    controls.target.set(-0.48, 0.78, 0);
    setCardText('四大主角 · 全家福', '盲盒质感统一校验', '小福 · 阿财 · 多多 · 金宝 同台对比头身比、材质光泽与剪影辨识度');
  } else {
    const rig = rigs[Number(mode)];
    rig.root.position.set(0, 0, 0);
    rig.root.rotation.y = 0;
    rig.root.scale.setScalar(1.18);
    rig.setExpression(activeExpr);
    showcaseGroup.add(rig.root);
    camera.position.set(-0.18, 1.48, 3.65);
    controls.target.set(-0.18, 0.88, 0);
    const p = CHARACTER_PROFILES[Number(mode)];
    setCardText(p.name, p.title, p.tagline);
  }
  controls.update();
}

function mountBuilt(res, x = 0, z = 0, scale = 1) {
  res.group.position.set(x, 0, z);
  res.group.scale.setScalar(scale);
  showcaseGroup.add(res.group);
  activeArchParts.push(...res.animatedParts);
  activeSirens.push(...res.sirenLights);
  activeStars.push(...res.rotatingStars);
}

function showBuildingMode(mode) {
  activeBldgMode = mode;
  clearShowcase();
  const colorHex = parseInt(activeOwnerColor.replace('#', ''), 16);

  if (mode === 'evo') {
    const xs = [-2.05, -0.75, 0.65, 2.05];
    [0, 1, 2, 3].forEach((lv, i) => {
      const res = createOwnedBuilding(lv, colorHex, { isMine: true });
      mountBuilt(res, xs[i], i === 3 ? -0.15 : 0.1, 1.0);
    });
    camera.position.set(-0.62, 2.75, 7.65);
    controls.target.set(-0.42, 1.05, 0);
    setCardText('4 级建筑 · 进化全家福', 'Lv0 花园 → Lv1 小屋 → Lv2 别墅 → Lv3 摩天楼', '点击左侧圆点可实时预览 5 种拥有者主题色，拖拽可 360° 观察细节');
  } else if (mode === 'landmarks') {
    const types = ['start', 'shop', 'bank', 'forge', 'jail', 'park', 'chance', 'tax'];
    types.forEach((tp, i) => {
      const col = i % 4;
      const row = Math.floor(i / 4);
      const x = (col - 1.5) * 1.48;
      const z = (row - 0.5) * 1.65;
      const res = createLandmark(tp);
      mountBuilt(res, x, z, 0.95);
    });
    camera.position.set(-0.82, 3.85, 8.2);
    controls.target.set(-0.62, 0.65, 0);
    setCardText('8 大特殊地标 · 全景陈列', '微缩桌游功能格手办', '前排：监狱 / 遗物亭 / 机会 / 税务 · 后排：起点 / 构筑店 / 银行 / 锻造炉');
  } else {
    const item = BUILDING_CATALOG.find(x => x.key === mode);
    if (!item) return;
    const res = item.kind === 'building'
      ? createOwnedBuilding(item.level, colorHex, { isMine: true })
      : createLandmark(item.type);
    const sc = item.level === 3 ? 0.95 : 1.38;
    mountBuilt(res, 0, 0, sc);
    camera.position.set(-0.35, item.level === 3 ? 2.2 : 1.75, item.level === 3 ? 4.8 : 3.9);
    controls.target.set(-0.18, item.level === 3 ? 1.2 : 0.78, 0);
    setCardText(item.name, item.title, item.tagline);
  }
  controls.update();
}

let activeCardFilter = 'all';
let activeCardUp = false;
let activeWorldIdx = 0;
let activeWorldRig = null;

function showWorldDiorama(idx) {
  activeWorldIdx = idx;
  clearShowcase();
  activeWorldRig = { beams: [], gulls: [], sway: [], eqBars: [], holoRings: [], floats: [] };

  if (idx === 0) {
    applyLight('sunset');
    const lh = createLighthouse(false);
    lh.group.position.set(-0.2, 0, -0.4);
    lh.group.scale.setScalar(0.58);
    showcaseGroup.add(lh.group);
    activeWorldRig.beams.push(lh.beamPivot);
    camera.position.set(-0.6, 2.7, 7.2);
    controls.target.set(-0.35, 1.35, 0);
    setCardText('落日海港 · 滨海微缩景', '旋转灯塔 · 热带棕榈 · 帆船海鸥', '暖橙夕阳与金波水面，灯塔光束持续扫射海港，盘旋海鸥点缀天际');
  } else if (idx === 1) {
    applyLight('sakura');
    const torii = createToriiGate(false);
    torii.position.set(-1.35, 0, 0.35);
    torii.scale.setScalar(0.55);
    const pagoda = createSakuraPagoda(false);
    pagoda.position.set(1.25, 0, -0.35);
    pagoda.scale.setScalar(0.55);
    const tree = createSakuraTree(1, false);
    tree.group.position.set(-0.05, 0, -0.9);
    tree.group.scale.setScalar(0.85);
    const lantern = createStoneLantern(false);
    lantern.position.set(0.05, 0, 1.05);
    lantern.scale.setScalar(0.8);
    showcaseGroup.add(torii, pagoda, tree.group, lantern);
    activeWorldRig.sway.push({ obj: tree.canopy, phase: 0 });
    camera.position.set(-0.65, 2.75, 7.6);
    controls.target.set(-0.35, 1.25, 0);
    setCardText('樱花游园 · 和风庭院景', '海上鸟居 · 三重樱塔 · 飘落樱瓣', '6 株雕塑樱花树随风摇曳，水灯漂浮海面，粉色樱花瓣螺旋飘落棋盘');
  } else {
    applyLight('neon');
    const spire = createNeonSpire(0x38bdf8, false);
    spire.group.position.set(-0.9, 0, -0.35);
    spire.group.scale.setScalar(0.52);
    const eq = createEqualizerCluster(false);
    eq.group.position.set(1.25, 0, 0.25);
    eq.group.scale.setScalar(0.82);
    const ctree = createNeonCrystalTree(0xf472b6, false);
    ctree.group.position.set(0.35, 0, -1.1);
    ctree.group.scale.setScalar(0.85);
    const yacht = createCyberYacht(0x38bdf8, false);
    yacht.position.set(-0.1, 0.24, 1.25);
    yacht.scale.setScalar(0.75);
    showcaseGroup.add(spire.group, eq.group, ctree.group, yacht);
    activeWorldRig.holoRings.push(spire.holoRing);
    activeWorldRig.eqBars.push(...eq.bars);
    activeWorldRig.sway.push({ obj: ctree.crown, phase: 0.6 });
    activeWorldRig.floats.push({ g: yacht, baseX: -0.1, baseY: 0.24, phase: 0 });
    camera.position.set(-0.65, 2.8, 7.6);
    controls.target.set(-0.35, 1.25, 0);
    setCardText('霓虹海湾 · 电音赛博景', '全息光塔 · 律动音柱 · 赛博游艇', '双全息星环尖塔、实时跳动音律柱、晶簇霓虹树与上升流萤点亮夜海');
  }
  controls.update();
}

function renderCardGallery() {
  const grid = document.getElementById('galleryGrid');
  if (activeCardFilter === 'relics') {
    grid.innerHTML = RELICS.map(r => `
      <div class="g-card" data-tilt="1" style="--pb:#f59e0b">
        <span class="tilt-glare" aria-hidden="true"></span>
        <div class="g-medal">${renderRelicArt(r.id)}</div>
        <div class="g-name">${r.name}</div>
        <div class="g-desc">${r.desc}</div>
        <div class="g-foot"><span class="g-pill">${r.style}</span><span style="color:#b45309">¥${r.price.toLocaleString()}</span></div>
      </div>`).join('');
    setCardText('14 件肉鸽遗物徽章', '珐琅浮雕徽章全集', '悬停体验 3D 视差高光，游戏中顶部遗物栏、开局三选一与商店均已同步实装');
    return;
  }

  const list = ALL_CARD_IDS.map(id => CARDS_DB[id]).filter(c => {
    if (activeCardFilter === 'all') return true;
    return cardCategory(c) === activeCardFilter;
  });

  grid.innerHTML = list.map(c => {
    const cat = cardCategory(c);
    const pal = CARD_PALETTES[cat];
    const rar = RARITY_META[c.rarity] || RARITY_META.common;
    const cost = activeCardUp ? c.upCost : c.cost;
    const desc = activeCardUp ? c.upDesc : c.desc;
    const name = activeCardUp ? `${c.name}+` : c.name;
    return `
      <div class="g-card ${activeCardUp ? 'upgraded' : ''}" data-tilt="1" style="--pb:${activeCardUp ? '#10b981' : rar.color}">
        ${activeCardUp ? '<span class="holo-foil" aria-hidden="true"></span>' : ''}
        <span class="tilt-glare" aria-hidden="true"></span>
        <span class="g-cost">⚡${cost}</span>
        <span class="g-kind" style="background:${pal.badge}">${pal.label}</span>
        <div class="g-art">${renderCardArt(c)}</div>
        <div class="g-name">${name}</div>
        <div class="g-desc">${desc}</div>
        <div class="g-foot">
          <span style="color:${rar.color}">${'◆'.repeat(rar.pips)} ${rar.label}</span>
          <span style="color:#b45309">¥${c.price.toLocaleString()}</span>
        </div>
      </div>`;
  }).join('');

  const titles = {
    all: ['20 张肉鸽卡牌全集', '移动 · 策略 · 破坏三大流派', '点击左侧切换「+」强化镭射版，鼠标滑过感受 3D 立体倾角与高光反射'],
    move: ['移动类卡牌 (6 张)', '精准控步 · 遥控骰子 · 传送', '天青配色系 · 掌控落点触发理想事件格'],
    skill: ['策略类卡牌 (8 张)', '护盾 · 分红 · 融资 · 极速施工', '翠绿暖金配色系 · 滚雪球构筑核心引擎'],
    attack: ['破坏类卡牌 (6 张)', '路障 · 拆迁 · 强行收购 · 收割', '珊瑚绯红配色系 · 打断对手节奏反客为主']
  };
  const [n, t, tag] = titles[activeCardFilter] || titles.all;
  setCardText(n, t, tag);
}

function switchPillar(pillar) {
  activePillar = pillar;
  const isCards = pillar === 'cards';
  const isWorlds = pillar === 'worlds';
  document.querySelectorAll('#pillarTabs .pillar-seg').forEach(b => b.classList.toggle('active', b.dataset.pillar === pillar));
  document.getElementById('charOnlyControls').classList.toggle('hidden', pillar !== 'characters');
  document.getElementById('bldgOnlyControls').classList.toggle('hidden', pillar !== 'buildings');
  document.getElementById('cardOnlyControls').classList.toggle('hidden', !isCards);
  document.getElementById('lightSection').classList.toggle('hidden', isCards);
  document.getElementById('charTabs').classList.toggle('hidden', pillar !== 'characters');
  document.getElementById('bldgTabs').classList.toggle('hidden', pillar !== 'buildings');
  document.getElementById('cardTabs').classList.toggle('hidden', !isCards);
  document.getElementById('worldTabs').classList.toggle('hidden', !isWorlds);
  document.getElementById('galleryStage').classList.toggle('hidden', !isCards);
  document.getElementById('studioHint').textContent = isCards
    ? '鼠标滑过体验 3D 视差倾角与镭射高光'
    : '拖拽 360° 旋转 · 滚轮缩放特写';

  if (pillar === 'characters') {
    activeWorldRig = null;
    applyLight('studio');
    showCharacterMode(activeCharMode);
  } else if (pillar === 'buildings') {
    activeWorldRig = null;
    applyLight('studio');
    showBuildingMode(activeBldgMode);
  } else if (pillar === 'worlds') {
    showWorldDiorama(activeWorldIdx);
  } else {
    activeWorldRig = null;
    clearShowcase();
    renderCardGallery();
  }
}

const LIGHT_PRESETS = {
  studio: { bg: 0xfff5e6, floor: 0xfbeed9, key: 0xfff4e0, keyI: 1.48, amb: 0xfff2e4, rim: 0xffdfba, envI: 0.56 },
  sunset: { bg: 0xffd7b5, floor: 0xf5c396, key: 0xffd89b, keyI: 1.62, amb: 0xffcfb3, rim: 0xff9f68, envI: 0.48 },
  sakura: { bg: 0xffe8f2, floor: 0xfad6e6, key: 0xfff5fa, keyI: 1.48, amb: 0xffe6f2, rim: 0xffb3d9, envI: 0.55 },
  neon:   { bg: 0x1a1542, floor: 0x241d58, key: 0x90e0ef, keyI: 1.35, amb: 0x7c5cbf, rim: 0xf472b6, envI: 0.36 }
};

function applyLight(id) {
  const L = LIGHT_PRESETS[id] || LIGHT_PRESETS.studio;
  scene.background.setHex(L.bg);
  floor.material.color.setHex(L.floor);
  key.color.setHex(L.key);
  key.intensity = L.keyI;
  amb.color.setHex(L.amb);
  rim.color.setHex(L.rim);
  if ('environmentIntensity' in scene) scene.environmentIntensity = L.envI;
}

// UI Bindings
document.querySelectorAll('#pillarTabs [data-pillar]').forEach(btn => {
  btn.onclick = () => switchPillar(btn.dataset.pillar);
});

document.querySelectorAll('#charTabs [data-char]').forEach(btn => {
  btn.onclick = () => {
    document.querySelectorAll('#charTabs .char-tab').forEach(b => b.classList.toggle('active', b === btn));
    showCharacterMode(btn.dataset.char);
  };
});

document.querySelectorAll('#bldgTabs [data-bldg]').forEach(btn => {
  btn.onclick = () => {
    document.querySelectorAll('#bldgTabs .char-tab').forEach(b => b.classList.toggle('active', b === btn));
    showBuildingMode(btn.dataset.bldg);
  };
});

document.querySelectorAll('#ownerSwatches [data-col]').forEach(btn => {
  btn.onclick = () => {
    document.querySelectorAll('#ownerSwatches .swatch-dot').forEach(b => b.classList.toggle('active', b === btn));
    activeOwnerColor = btn.dataset.col;
    if (activePillar === 'buildings') showBuildingMode(activeBldgMode);
  };
});

document.querySelectorAll('#bldgSpinBtns [data-bspin]').forEach(btn => {
  btn.onclick = () => {
    document.querySelectorAll('#bldgSpinBtns .chip-btn').forEach(b => b.classList.toggle('active', b === btn));
    bldgSpin = btn.dataset.bspin === '1';
  };
});

document.querySelectorAll('#exprBtns [data-expr]').forEach(btn => {
  btn.onclick = () => {
    document.querySelectorAll('#exprBtns .chip-btn').forEach(b => b.classList.toggle('active', b === btn));
    activeExpr = btn.dataset.expr;
    rigs.forEach(r => r.setExpression(activeExpr));
  };
});

document.querySelectorAll('#actBtns [data-act]').forEach(btn => {
  btn.onclick = () => {
    document.querySelectorAll('#actBtns .chip-btn').forEach(b => b.classList.toggle('active', b === btn));
    activeAct = btn.dataset.act;
  };
});

document.querySelectorAll('#cardTabs [data-cfilter]').forEach(btn => {
  btn.onclick = () => {
    document.querySelectorAll('#cardTabs .char-tab').forEach(b => b.classList.toggle('active', b === btn));
    activeCardFilter = btn.dataset.cfilter;
    renderCardGallery();
  };
});

document.querySelectorAll('#cardUpBtns [data-cup]').forEach(btn => {
  btn.onclick = () => {
    document.querySelectorAll('#cardUpBtns .chip-btn').forEach(b => b.classList.toggle('active', b === btn));
    activeCardUp = btn.dataset.cup === '1';
    if (activeCardFilter === 'relics') {
      activeCardFilter = 'all';
      document.querySelectorAll('#cardTabs .char-tab').forEach(b => b.classList.toggle('active', b.dataset.cfilter === 'all'));
    }
    renderCardGallery();
  };
});

document.querySelectorAll('#worldTabs [data-widx]').forEach(btn => {
  btn.onclick = () => {
    document.querySelectorAll('#worldTabs .char-tab').forEach(b => b.classList.toggle('active', b === btn));
    showWorldDiorama(Number(btn.dataset.widx));
  };
});

document.querySelectorAll('#lightBtns [data-light]').forEach(btn => {
  btn.onclick = () => {
    document.querySelectorAll('#lightBtns .chip-btn').forEach(b => b.classList.toggle('active', b === btn));
    applyLight(btn.dataset.light);
  };
});

function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
}
window.addEventListener('resize', resize);
resize();

// Honor URL param ?pillar=buildings|cards|worlds if opened directly
const initPillar = new URLSearchParams(location.search).get('pillar');
switchPillar(['buildings', 'cards', 'worlds'].includes(initPillar) ? initPillar : 'characters');

const clock = new THREE.Clock();
function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, clock.getDelta());
  const t = clock.elapsedTime;

  if (activePillar === 'characters') {
    const shown = activeCharMode === 'all' ? rigs : [rigs[Number(activeCharMode)]];
    shown.forEach((rig, i) => {
      const phase = i * 1.1;
      const isHopping = activeAct === 'hop' || activeAct === 'win';
      rig.tickLife(dt, t, phase, isHopping);

      if (activeAct === 'hop') {
        const h = (t * 1.85 + phase * 0.25) % 1;
        const lift = Math.sin(h * Math.PI) * 0.62;
        rig.body.position.y = lift;
        const sy = THREE.MathUtils.clamp(1 + Math.sin(h * Math.PI) * 0.2 - Math.pow(Math.cos(h * Math.PI), 4) * 0.14, 0.8, 1.22);
        const sxz = 1 / Math.sqrt(sy);
        rig.body.scale.set(sxz, sy, sxz);
        const swing = Math.sin(h * Math.PI * 2) * 0.72;
        rig.armL.rotation.x = swing;
        rig.armR.rotation.x = -swing;
        rig.legL.rotation.x = -swing * 0.5;
        rig.legR.rotation.x = swing * 0.5;
        rig.shadow.scale.setScalar(Math.max(0.5, 1 - lift * 0.45));
        rig.body.rotation.y = 0;
      } else if (activeAct === 'win') {
        const h = (t * 2.1 + phase * 0.3) % 1;
        const lift = Math.sin(h * Math.PI) * 0.75;
        rig.body.position.y = lift;
        rig.body.rotation.y = h * Math.PI * 2;
        rig.body.scale.set(1, 1 + Math.sin(h * Math.PI) * 0.14, 1);
        rig.armL.rotation.x = -2.4 + Math.sin(t * 12) * 0.22;
        rig.armR.rotation.x = -2.4 - Math.sin(t * 12) * 0.22;
        rig.legL.rotation.x = 0;
        rig.legR.rotation.x = 0;
        rig.shadow.scale.setScalar(Math.max(0.45, 1 - lift * 0.45));
      } else {
        const bob = Math.sin(t * 3.0 + phase);
        rig.body.position.y = Math.abs(bob) * 0.045;
        const sy = 1 + bob * 0.028;
        const sxz = 1 / Math.sqrt(sy);
        rig.body.scale.set(sxz, sy, sxz);
        rig.armL.rotation.x = Math.sin(t * 2.3 + phase) * 0.14;
        rig.armR.rotation.x = -Math.sin(t * 2.3 + phase) * 0.14;
        rig.legL.rotation.x = 0;
        rig.legR.rotation.x = 0;
        rig.shadow.scale.setScalar(1 - Math.abs(bob) * 0.04);
        rig.body.rotation.y = activeAct === 'spin' ? (rig.body.rotation.y + dt * 1.45) : THREE.MathUtils.lerp(rig.body.rotation.y, 0, Math.min(1, dt * 8));
      }
    });
  } else if (activePillar === 'worlds' && activeWorldRig) {
    tickWorldDiorama(activeWorldRig, dt, t);
    showcaseGroup.rotation.y += dt * 0.22;
  } else {
    tickArchitecturalParts(activeArchParts, dt, t);
    const sirenRedOn = Math.floor(t * 5) % 2 === 0;
    activeSirens.forEach(sl => {
      sl.l.scale.setScalar(sirenRedOn ? 1.28 : 0.75);
      sl.r.scale.setScalar(sirenRedOn ? 0.75 : 1.28);
    });
    activeStars.forEach(st => { st.rotation.y += dt * 2.1; });
    if (bldgSpin) showcaseGroup.rotation.y += dt * 0.65;
  }

  controls.update();
  renderer.render(scene, camera);
}
animate();
