import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { WORLDS, ZONES, SPECIAL_COLORS, N_TILES } from '@shared/gameData.js';
import { ModelPipeline } from './modelPipeline.js';
import { createCharacterRig } from './characters.js';
import { createOwnedBuilding, createLandmark, tickArchitecturalParts } from './buildings.js';
import { buildWorldDioramas, tickWorldDiorama } from './worlds.js';

const fmt = n => Math.round(n).toLocaleString('en-US');

// 10x10 outer ring grid coords (-4.5 .. +4.5)
const RING_XZ = [];
for (let x = 9; x >= 0; x--) RING_XZ.push([x - 4.5, 4.5]);
for (let z = 8; z >= 0; z--) RING_XZ.push([-4.5, z - 4.5]);
for (let x = 1; x <= 9; x++) RING_XZ.push([x - 4.5, -4.5]);
for (let z = 1; z <= 8; z++) RING_XZ.push([4.5, z - 4.5]);

const TILE_STEP = 1.24;
const FIT_V_FILL = 1.07;

export function tilePos3D(idx) {
  const [gx, gz] = RING_XZ[idx];
  return new THREE.Vector3(gx * TILE_STEP, 0.34, gz * TILE_STEP);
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

// Procedural subtle tactile micro-grain texture (prevents flat plastic surfaces)
function makeGrainTexture(baseHex, speckHex, repeat = 4, contrast = 0.08) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 256);

  let seed = 13379;
  const rand = () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 1600; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    const r = 0.8 + rand() * 2.4;
    ctx.fillStyle = rand() > 0.5 ? `rgba(255,255,255,${contrast})` : speckHex;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Soft radial contact shadow texture (baked-AO weight under characters, buildings & props)
function makeContactShadowTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
  g.addColorStop(0, 'rgba(38, 22, 16, 0.42)');
  g.addColorStop(0.55, 'rgba(38, 22, 16, 0.16)');
  g.addColorStop(1, 'rgba(38, 22, 16, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  return tex;
}

// Soft airbrushed blush decal texture for blind-box vinyl figurines
function makeBlushTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
  g.addColorStop(0, 'rgba(255, 118, 152, 0.85)');
  g.addColorStop(0.55, 'rgba(255, 145, 174, 0.4)');
  g.addColorStop(1, 'rgba(255, 145, 174, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

// Smooth pear-bean blind-box figurine body lathe profile
function makeFigurineBodyGeo() {
  const pts = [
    new THREE.Vector2(0.001, 0.0),
    new THREE.Vector2(0.18, 0.02),
    new THREE.Vector2(0.28, 0.12),
    new THREE.Vector2(0.30, 0.26),
    new THREE.Vector2(0.26, 0.42),
    new THREE.Vector2(0.20, 0.54),
    new THREE.Vector2(0.15, 0.60),
    new THREE.Vector2(0.001, 0.62)
  ];
  return new THREE.LatheGeometry(pts, 28);
}

// Smooth flared dress / skirt blind-box body profile
function makeFigurineDressGeo() {
  const pts = [
    new THREE.Vector2(0.001, 0.0),
    new THREE.Vector2(0.26, 0.02),
    new THREE.Vector2(0.35, 0.10),
    new THREE.Vector2(0.31, 0.24),
    new THREE.Vector2(0.24, 0.40),
    new THREE.Vector2(0.19, 0.54),
    new THREE.Vector2(0.14, 0.60),
    new THREE.Vector2(0.001, 0.62)
  ];
  return new THREE.LatheGeometry(pts, 28);
}

// Custom GLSL animated ocean shader with rounded-island shore foam & sunlit sparkles
function makeWaterMaterial(seaHex, fogHex) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uShallow: { value: new THREE.Color(seaHex).lerp(new THREE.Color(0x9ef0f0), 0.36) },
      uDeep: { value: new THREE.Color(seaHex).multiplyScalar(0.76) },
      uFoam: { value: new THREE.Color(0xffffff) },
      uFogColor: { value: new THREE.Color(fogHex) },
      uSunDir: { value: new THREE.Vector3(0.42, 0.78, -0.45).normalize() },
      uSunColor: { value: new THREE.Color(0xfff1cc) }
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uShallow;
      uniform vec3 uDeep;
      uniform vec3 uFoam;
      uniform vec3 uFogColor;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      varying vec3 vWorldPos;

      // Signed distance to rounded square island footprint
      float sdRoundBox(vec2 p, vec2 b, float r) {
        vec2 q = abs(p) - b + r;
        return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
      }

      void main() {
        vec2 p = vWorldPos.xz;
        float distIsland = sdRoundBox(p, vec2(8.15, 8.15), 1.35);

        // Flowing organic multi-angle wave ribbons (no grid polka-dots)
        vec2 wp = p * 0.24;
        float warp = sin(wp.x * 1.1 - wp.y * 0.7 + uTime * 0.65) * 0.85
                   + cos(wp.x * 0.55 + wp.y * 1.25 - uTime * 0.5) * 0.65;
        float w1 = sin(wp.x * 1.65 + wp.y * 0.85 + warp + uTime * 0.95);
        float w2 = sin(wp.x * 0.75 - wp.y * 1.85 - warp * 0.7 - uTime * 0.75);
        float w3 = cos((wp.x + wp.y) * 1.2 + uTime * 0.55);
        float wave = (w1 * 0.48 + w2 * 0.34 + w3 * 0.18);

        // Shallow turquoise near island -> deeper ocean further out
        float shallowMask = exp(-max(0.0, distIsland) * 0.14);
        vec3 col = mix(uDeep, uShallow, clamp(shallowMask + wave * 0.065, 0.0, 1.0));

        // Silky sunlit ripple crest bands (elongated organic ribbons)
        float crest = smoothstep(0.68, 0.98, w1 * 0.62 + w2 * 0.38);
        col += uSunColor * crest * (0.075 + 0.055 * shallowMask);

        // Animated shore foam collar hugging the rounded island contour
        float shoreWave = distIsland - 0.32 - sin(uTime * 1.6 + warp * 1.3) * 0.14;
        float foamOuter = smoothstep(0.58, 0.06, abs(shoreWave - 0.52)) * smoothstep(2.0, 0.0, distIsland);
        float foamInner = smoothstep(0.48, -0.05, distIsland);
        float foam = clamp(foamOuter * 0.62 + foamInner * 0.76, 0.0, 1.0);
        col = mix(col, uFoam, foam * 0.80);

        // Subtle sunlit specular sheen on wave slopes
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        vec3 n = normalize(vec3(
          cos(wp.x * 1.65 + wp.y * 0.85 + warp + uTime * 0.95) * 0.055,
          1.0,
          -cos(wp.x * 0.75 - wp.y * 1.85 - warp * 0.7 - uTime * 0.75) * 0.055
        ));
        vec3 halfV = normalize(uSunDir + viewDir);
        float spec = pow(max(dot(n, halfV), 0.0), 48.0);
        col += uSunColor * spec * 0.22;

        // Soft horizon fog fade
        float camDist = length(cameraPosition - vWorldPos);
        float fogF = smoothstep(42.0, 128.0, camDist);
        col = mix(col, uFogColor, fogF);

        gl_FragColor = vec4(col, 1.0);
      }
    `
  });
}

export class Scene3D {
  constructor(container, callbacks) {
    this.container = container;
    this.cb = callbacks; // { getState, getRentOf, isValidTarget, onTileClick, onTileInspect }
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
    this.fountainDrops = [];
    this.lanternBulbs = [];
    this.tileMeshes = [];
    this.playerModels = [];
    this.particles = [];
    this.shockwaves = [];
    this.arcBolts = [];
    this.worldDioramas = [];
    this.sunDisc = null;
    this.sunHalo = null;

    this.ferrisWheel = null;
    this.waterMat = null;
    this.dice3D = null;
    this.diceShadow = null;
    this.diceFaceQuats = {};
    this.shakeAmp = 0;
    this.fovPunch = 0;
    this.baseFov = 44;
    this.viewInsets = { top: 0, bottom: 0 };
    this.viewShift = 0;
    this.viewW = 0;
    this.viewH = 0;
    this.hoveredTileIdx = -1;
    this.previewTileIdx = -1;
    this.lastHoverCheck = 0;

    // External GLB / Blender / AI-3D model pipeline (auto hot-swaps if manifest.json has entries)
    this.models = new ModelPipeline('./models/');

    // Mobile thermal & battery optimization state
    const isMobile = (typeof window !== 'undefined') && (
      window.matchMedia?.('(pointer: coarse)').matches ||
      /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '')
    );
    this.isMobile = isMobile;
    let savedPref = null;
    try { savedPref = localStorage.getItem('rr_power_save'); } catch {}
    this.powerSave = savedPref !== null ? savedPref === '1' : isMobile;
    this.lastRenderTime = 0;
    this.shadowDirty = true;
    this.pageHidden = typeof document !== 'undefined' ? document.hidden : false;
    this.animDice = {
      active: false,
      landing: false,
      impactFired: false,
      t: 0,
      landT: 0,
      targetVal: 1,
      startY: 0.96,
      startQuat: new THREE.Quaternion()
    };

    // Shared reusable geometries & textures
    this.contactShadowTex = makeContactShadowTexture();
    this.blushTex = makeBlushTexture();
    this.figurineBodyGeo = makeFigurineBodyGeo();
    this.figurineDressGeo = makeFigurineDressGeo();

    this.geoCoin = new THREE.CylinderGeometry(0.2, 0.2, 0.06, 16);
    this.geoCube = new THREE.SphereGeometry(0.11, 10, 8);
    this.geoPuff = new THREE.SphereGeometry(0.22, 10, 8);
    this.geoStar = new THREE.OctahedronGeometry(0.14, 0);
    this.geoRing = new THREE.RingGeometry(0.28, 0.44, 28);
    this.matGold = new THREE.MeshPhysicalMaterial({
      color: 0xffd147,
      roughness: 0.24,
      metalness: 0.52,
      clearcoat: 0.45,
      emissive: 0xff9f1c,
      emissiveIntensity: 0.2
    });

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'default'
    });
    this.contextLost = false;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.shadowMap.autoUpdate = !this.powerSave;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.container.appendChild(this.renderer.domElement);

    // Graceful iOS Safari / mobile background WebGL context loss & automatic recovery
    this.renderer.domElement.addEventListener('webglcontextlost', e => {
      e.preventDefault();
      this.contextLost = true;
      this.disposeComposer();
      this.cb.onContextLost?.();
    }, false);
    this.renderer.domElement.addEventListener('webglcontextrestored', () => {
      this.contextLost = false;
      try {
        this.envRT?.dispose?.();
        const pmrem = new THREE.PMREMGenerator(this.renderer);
        const roomEnv = new RoomEnvironment();
        this.envRT = pmrem.fromScene(roomEnv, 0.04);
        this.scene.environment = this.envRT.texture;
        roomEnv.dispose();
        pmrem.dispose();
      } catch {}
      this.scene.traverse(obj => {
        const mats = Array.isArray(obj.material) ? obj.material : (obj.material ? [obj.material] : []);
        mats.forEach(mat => {
          if (!mat) return;
          if (mat.map) mat.map.needsUpdate = true;
          if (mat.emissiveMap) mat.emissiveMap.needsUpdate = true;
          mat.needsUpdate = true;
        });
      });
      this.setWorld(this.worldIdx);
      if (this.cb.getState?.()) {
        this.buildTiles();
        this.buildPlayers();
        this.syncPlayers();
      }
      this.applyPowerProfile();
      this.resize();
      this.shadowDirty = true;
      this.lastRenderTime = 0;
      this.cb.onContextRestored?.();
    }, false);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(44, 16 / 9, 0.2, 300);

    // Prefiltered studio RoomEnvironment for creamy blind-box reflections
    try {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      const roomEnv = new RoomEnvironment();
      this.envRT = pmrem.fromScene(roomEnv, 0.04);
      this.scene.environment = this.envRT.texture;
      if ('environmentIntensity' in this.scene) this.scene.environmentIntensity = 0.52;
      roomEnv.dispose();
      pmrem.dispose();
    } catch {
      // Fallback gracefully
    }

    // Warm 3-point toybox lighting (key sun + soft sky/ground hemisphere + subtle fill)
    this.ambLight = new THREE.AmbientLight(0xffe9d6, 0.64);
    this.scene.add(this.ambLight);
    this.hemiLight = new THREE.HemisphereLight(0xfffaf0, 0x7c6a8a, 0.72);
    this.scene.add(this.hemiLight);
    this.sunLight = new THREE.DirectionalLight(0xffe9c8, 1.52);
    this.sunLight.position.set(15, 28, 14);
    this.sunLight.castShadow = true;
    // 1024 crisp PCFSoft shadows on mobile (4MB VRAM) / 2048 on desktop (16MB VRAM) to stay well within iOS WebKit jetsam budget
    const shadowRes = this.isMobile ? 1024 : 2048;
    this.sunLight.shadow.mapSize.set(shadowRes, shadowRes);
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 76;
    this.sunLight.shadow.camera.left = -16;
    this.sunLight.shadow.camera.right = 16;
    this.sunLight.shadow.camera.top = 16;
    this.sunLight.shadow.camera.bottom = -16;
    this.sunLight.shadow.bias = -0.0006;
    this.sunLight.shadow.normalBias = 0.025;
    this.scene.add(this.sunLight);

    // Gentle back-rim light for App-grade silhouette separation (replaces jagged black outlines!)
    this.rimLight = new THREE.DirectionalLight(0xfff1dc, 0.55);
    this.rimLight.position.set(-14, 12, -16);
    this.scene.add(this.rimLight);

    // Subtle selective Bloom post-processing composer (desktop high-quality mode only; mobile uses direct hardware MSAA to avoid iOS FBO OOM)
    this.composer = null;
    this.bloomPass = null;
    if (!this.isMobile && !this.powerSave) {
      this.initPostProcessing();
    }

    this.clock = new THREE.Clock();
    this.camTargetLook = new THREE.Vector3(-1.2, 2.0, -3.2);
    this.camTargetPos = new THREE.Vector3(1.8, 5.2, 17.2);

    this.buildEnvironment();
    this.bindInput();
    this.applyPowerProfile();

    // Non-blocking preload of optional external GLB assets from /models/manifest.json
    this.models.loadManifest(() => {
      if (this.cb.getState?.()) {
        this.buildTiles();
        this.buildPlayers();
        this.syncPlayers();
      }
      this.refreshDiceModel();
    });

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

  initPostProcessing() {
    try {
      const rt = new THREE.WebGLRenderTarget(1280, 800, {
        type: THREE.HalfFloatType,
        samples: this.renderer.capabilities.isWebGL2 ? 4 : 0
      });
      this.composer = new EffectComposer(this.renderer, rt);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloomPass = new UnrealBloomPass(new THREE.Vector2(1280, 800), 0.16, 0.55, 0.92);
      this.composer.addPass(this.bloomPass);
      this.composer.addPass(new OutputPass());
    } catch {
      this.composer = null;
      this.bloomPass = null;
    }
  }

  disposeComposer() {
    if (!this.composer) return;
    try {
      this.composer.renderTarget1?.dispose();
      this.composer.renderTarget2?.dispose();
      this.composer.dispose?.();
    } catch {}
    this.composer = null;
    this.bloomPass = null;
  }

  disposeSubtree(root) {
    if (!root) return;
    const keepGeos = new Set([this.geoCoin, this.geoCube, this.geoPuff, this.geoStar, this.geoRing, this.figurineBodyGeo, this.figurineDressGeo]);
    const keepMats = new Set([this.matGold]);
    const keepTexs = new Set([this.contactShadowTex, this.blushTex]);
    root.traverse(obj => {
      if (obj.geometry && !keepGeos.has(obj.geometry) && !obj.geometry.userData?.shared) {
        obj.geometry.dispose?.();
      }
      const mats = Array.isArray(obj.material) ? obj.material : (obj.material ? [obj.material] : []);
      mats.forEach(mat => {
        if (!mat || keepMats.has(mat) || mat.userData?.shared) return;
        if (mat.map && !keepTexs.has(mat.map) && !mat.map.userData?.shared) mat.map.dispose?.();
        if (mat.emissiveMap && mat.emissiveMap !== mat.map && !keepTexs.has(mat.emissiveMap) && !mat.emissiveMap.userData?.shared) {
          mat.emissiveMap.dispose?.();
        }
        mat.dispose?.();
      });
    });
  }

  getTargetDpr() {
    // Crisp Retina DPR while staying safely under iOS Safari's GPU memory jetsam limit
    return Math.min(window.devicePixelRatio || 1, this.isMobile ? 2.25 : 2.5);
  }

  applyPowerProfile() {
    const dpr = this.getTargetDpr();
    this.renderer.setPixelRatio(dpr);
    if (!this.isMobile && !this.powerSave) {
      if (!this.composer) this.initPostProcessing();
      if (this.composer?.setPixelRatio) this.composer.setPixelRatio(dpr);
    } else {
      this.disposeComposer();
    }
    this.renderer.shadowMap.autoUpdate = !this.powerSave;
    this.shadowDirty = true;
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('power-save', this.powerSave);
    }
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

  // Smooth satin vinyl / matte-ceramic blind-box material
  toonMat(color, extra = {}) {
    if (this.powerSave) {
      return new THREE.MeshStandardMaterial({
        color,
        roughness: 0.46,
        metalness: 0.03,
        ...extra
      });
    }
    return new THREE.MeshPhysicalMaterial({
      color,
      roughness: 0.42,
      metalness: 0.02,
      clearcoat: 0.36,
      clearcoatRoughness: 0.32,
      ...extra
    });
  }

  // Clean shadow-casting mesh (eliminated cheap jagged BackSide black outline shells)
  outlinedMesh(geo, color, _scaleOut = 1, extra = {}) {
    const m = new THREE.Mesh(geo, this.toonMat(color, extra));
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  }

  // Soft radial ground contact shadow disc (instant baked-AO grounded weight)
  makeContactShadow(radius = 0.55, opacity = 0.85) {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(radius * 2, radius * 2),
      new THREE.MeshBasicMaterial({
        map: this.contactShadowTex,
        transparent: true,
        opacity,
        depthWrite: false
      })
    );
    m.rotation.x = -Math.PI / 2;
    m.position.y = 0.015;
    return m;
  }

  makeSkyTexture(w) {
    const c = document.createElement('canvas'); c.width = 32; c.height = 256;
    const ctx = c.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, w.skyTop);
    g.addColorStop(0.52, w.skyMid);
    g.addColorStop(0.84, w.skyBot);
    g.addColorStop(1, w.skyBot);
    ctx.fillStyle = g; ctx.fillRect(0, 0, 32, 256);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  makeHazardTexture() {
    const c = document.createElement('canvas'); c.width = 128; c.height = 64;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#ffd447';
    ctx.fillRect(0, 0, 128, 64);
    ctx.fillStyle = '#5c3a2c';
    for (let i = -64; i < 192; i += 28) {
      ctx.beginPath();
      ctx.moveTo(i, 64); ctx.lineTo(i + 14, 64);
      ctx.lineTo(i + 38, 0); ctx.lineTo(i + 24, 0);
      ctx.closePath(); ctx.fill();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  makeRoadblock3D() {
    const g = new THREE.Group();
    if (!this.hazardTex) this.hazardTex = this.makeHazardTexture();
    const board = new THREE.Mesh(
      new RoundedBoxGeometry(0.9, 0.28, 0.12, 2, 0.04),
      new THREE.MeshStandardMaterial({ map: this.hazardTex, roughness: 0.42 })
    );
    board.position.y = 0.42; board.castShadow = true;
    g.add(board);

    [-0.32, 0.32].forEach(lx => {
      const leg = this.outlinedMesh(new THREE.CapsuleGeometry(0.04, 0.36, 4, 8), 0x64748b);
      leg.position.set(lx, 0.22, 0);
      g.add(leg);
    });
    [-0.42, 0.42].forEach(cx => {
      const base = this.outlinedMesh(new RoundedBoxGeometry(0.22, 0.06, 0.22, 2, 0.02), 0xff6b35);
      base.position.set(cx, 0.03, 0.2);
      const cone = this.outlinedMesh(new THREE.ConeGeometry(0.095, 0.26, 14), 0xff6b35);
      cone.position.set(cx, 0.18, 0.2);
      const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.072, 0.065, 14), this.toonMat(0xfffaf2));
      stripe.position.set(cx, 0.17, 0.2);
      g.add(base, cone, stripe);
    });
    const bulb = new THREE.Mesh(
      new THREE.SphereGeometry(0.08, 12, 10),
      new THREE.MeshBasicMaterial({ color: 0xff4d6d })
    );
    bulb.position.set(0, 0.62, 0);
    g.add(bulb);
    g.userData.bulb = bulb;
    return g;
  }

  // Sculpted organic arching palm tree (zero jagged triangles!)
  makePalmTree(leanSign = 1) {
    const pg = new THREE.Group();
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(leanSign * 0.14, 1.25, 0.06),
      new THREE.Vector3(leanSign * 0.38, 2.55, 0.12),
      new THREE.Vector3(leanSign * 0.52, 3.65, 0.14)
    ]);

    // Tapered stacked organic trunk segments
    const trunkMat = this.toonMat(0xb07244, { roughness: 0.62, clearcoat: 0.1 });
    for (let s = 0; s < 9; s++) {
      const t0 = s / 9;
      const t1 = (s + 1) / 9;
      const p0 = curve.getPoint(t0);
      const p1 = curve.getPoint(t1);
      const rBot = THREE.MathUtils.lerp(0.30, 0.15, t0);
      const rTop = THREE.MathUtils.lerp(0.27, 0.13, t1);
      const seg = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, p0.distanceTo(p1) * 1.15, 12), trunkMat);
      seg.position.copy(p0).lerp(p1, 0.5);
      seg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), p1.clone().sub(p0).normalize());
      seg.castShadow = true;
      seg.receiveShadow = true;
      pg.add(seg);
    }

    const crownPos = curve.getPoint(1);
    const fronds = new THREE.Group();
    fronds.position.copy(crownPos);

    // 7 plump arching smooth fronds (sculpted flattened spheres + drooped tip)
    const leafMatA = this.toonMat(0x46c97a, { roughness: 0.45, clearcoat: 0.25 });
    const leafMatB = this.toonMat(0x2fb36c, { roughness: 0.48, clearcoat: 0.22 });
    const frondCount = 7;
    for (let f = 0; f < frondCount; f++) {
      const angle = (f / frondCount) * Math.PI * 2 + (leanSign > 0 ? 0.2 : 0.6);
      const pivot = new THREE.Group();
      pivot.rotation.y = angle;
      pivot.rotation.z = -0.18 - (f % 2) * 0.12;

      const mat = f % 2 ? leafMatA : leafMatB;
      const inner = new THREE.Mesh(new THREE.SphereGeometry(0.45, 14, 10), mat);
      inner.scale.set(1.9, 0.24, 0.82);
      inner.position.set(0.85, 0.08, 0);
      inner.rotation.z = 0.14;
      inner.castShadow = true;

      const outer = new THREE.Mesh(new THREE.SphereGeometry(0.36, 12, 10), mat);
      outer.scale.set(1.85, 0.19, 0.65);
      outer.position.set(1.72, -0.22, 0);
      outer.rotation.z = -0.34;
      outer.castShadow = true;

      pivot.add(inner, outer);
      fronds.add(pivot);
    }

    // 3 cute glossy coconuts tucked beneath fronds
    const cocoMat = this.toonMat(0x7c4624, { roughness: 0.4, clearcoat: 0.35 });
    for (let c = 0; c < 3; c++) {
      const ca = (c / 3) * Math.PI * 2;
      const coco = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 10), cocoMat);
      coco.position.set(Math.cos(ca) * 0.2, -0.18, Math.sin(ca) * 0.2);
      coco.castShadow = true;
      fronds.add(coco);
    }

    pg.add(fronds);
    pg.add(this.makeContactShadow(0.95, 0.65));
    this.palmTops.push(fronds);
    return pg;
  }

  // Miniature park courtyard replacing the crude orange basketball court!
  buildCenterCourtyard() {
    const cg = new THREE.Group();
    cg.position.y = 0.25;

    // Warm cream circular promenade plaza
    const plazaMat = this.toonMat(0xfff5e4, { roughness: 0.56, clearcoat: 0.12 });
    const plaza = new THREE.Mesh(new THREE.CylinderGeometry(3.45, 3.62, 0.08, 40), plazaMat);
    plaza.position.y = 0.04;
    plaza.receiveShadow = true;
    cg.add(plaza);

    // Subtle terrazzo inner medallion ring
    const ringMat = this.toonMat(0xf4d7b2, { roughness: 0.52, clearcoat: 0.15 });
    const innerRing = new THREE.Mesh(new THREE.TorusGeometry(2.85, 0.05, 8, 48), ringMat);
    innerRing.rotation.x = Math.PI / 2;
    innerRing.position.y = 0.085;
    cg.add(innerRing);

    // 4 rounded garden stone walkways radiating toward the 4 board sides
    const pathGeo = new RoundedBoxGeometry(1.15, 0.06, 2.2, 2, 0.025);
    [[0, -3.55, 0], [0, 3.55, 0], [-3.55, 0, Math.PI / 2], [3.55, 0, Math.PI / 2]].forEach(([x, z, rot]) => {
      const path = new THREE.Mesh(pathGeo, plazaMat);
      path.position.set(x, 0.035, z);
      path.rotation.y = rot;
      path.receiveShadow = true;
      cg.add(path);
    });

    // 4 lush sculpted corner flowerbeds + warm glowing miniature park lanterns
    const flowerCols = [0xff8fab, 0xffd166, 0x90e0ef, 0xc77dff];
    const curbMat = this.toonMat(0xfff7ec, { roughness: 0.5 });
    const bushMatA = this.toonMat(0x52cc7a, { roughness: 0.5, clearcoat: 0.2 });
    const bushMatB = this.toonMat(0x38b368, { roughness: 0.52, clearcoat: 0.18 });
    const lampPostMat = this.toonMat(0x634b41, { roughness: 0.4 });

    [[-2.95, -2.95], [2.95, -2.95], [-2.95, 2.95], [2.95, 2.95]].forEach(([fx, fz], i) => {
      const bed = new THREE.Group();
      bed.position.set(fx, 0, fz);

      // Soft rounded garden bed curb
      const curb = new THREE.Mesh(new THREE.CylinderGeometry(1.08, 1.18, 0.16, 24), curbMat);
      curb.position.y = 0.08;
      curb.receiveShadow = true;
      curb.castShadow = true;
      bed.add(curb);

      const turf = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.98, 0.17, 24), bushMatA);
      turf.position.y = 0.085;
      turf.receiveShadow = true;
      bed.add(turf);

      // Multi-puff miniature sculpted shrubs
      [[0, 0.34, 0, 0.42, bushMatA], [-0.36, 0.28, 0.22, 0.3, bushMatB], [0.34, 0.26, -0.22, 0.28, bushMatB]].forEach(([bx, by, bz, br, m]) => {
        const b = new THREE.Mesh(new THREE.SphereGeometry(br, 16, 14), m);
        b.position.set(bx, by, bz);
        b.scale.set(1.08, 0.86, 1.08);
        b.castShadow = true;
        b.receiveShadow = true;
        bed.add(b);
      });

      // Tiny pastel flower blossoms
      for (let fl = 0; fl < 5; fl++) {
        const fa = (fl / 5) * Math.PI * 2 + i;
        const bud = new THREE.Mesh(
          new THREE.SphereGeometry(0.085, 10, 8),
          this.toonMat(flowerCols[(fl + i) % flowerCols.length], { clearcoat: 0.5 })
        );
        bud.position.set(Math.cos(fa) * 0.56, 0.22 + (fl % 2) * 0.06, Math.sin(fa) * 0.56);
        bed.add(bud);
      }

      // Cozy miniature park streetlamp at the inner corner of the flowerbed
      const lx = -Math.sign(fx) * 0.72;
      const lz = -Math.sign(fz) * 0.72;
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.055, 0.95, 10), lampPostMat);
      pole.position.set(lx, 0.48, lz);
      pole.castShadow = true;
      const cap = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.11, 14), lampPostMat);
      cap.position.set(lx, 1.06, lz);
      const bulbMat = new THREE.MeshStandardMaterial({
        color: 0xfff3b0,
        emissive: 0xffd166,
        emissiveIntensity: 1.45,
        roughness: 0.2
      });
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 12), bulbMat);
      bulb.position.set(lx, 0.96, lz);
      bed.add(pole, cap, bulb);
      this.lanternBulbs.push(bulbMat);

      cg.add(bed);
    });

    // Centerpiece Miniature Fountain at (0, 0, -1.25)
    const ftn = new THREE.Group();
    ftn.position.set(0, 0, -1.25);

    const basin = new THREE.Mesh(new THREE.CylinderGeometry(1.22, 1.34, 0.24, 32), curbMat);
    basin.position.y = 0.12;
    basin.castShadow = true;
    basin.receiveShadow = true;
    ftn.add(basin);

    const waterDisc = new THREE.Mesh(
      new THREE.CylinderGeometry(1.06, 1.06, 0.22, 32),
      new THREE.MeshPhysicalMaterial({ color: 0x56cfe1, roughness: 0.15, clearcoat: 0.9, clearcoatRoughness: 0.1 })
    );
    waterDisc.position.y = 0.13;
    ftn.add(waterDisc);

    const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.34, 0.56, 20), curbMat);
    pedestal.position.y = 0.42;
    pedestal.castShadow = true;
    ftn.add(pedestal);

    const upperBowl = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.28, 0.16, 24), curbMat);
    upperBowl.position.y = 0.72;
    upperBowl.castShadow = true;
    ftn.add(upperBowl);

    const topGoldOrb = new THREE.Mesh(new THREE.SphereGeometry(0.22, 18, 16), this.matGold);
    topGoldOrb.position.y = 1.02;
    topGoldOrb.castShadow = true;
    ftn.add(topGoldOrb);

    // Gently animated sparkling water fountain droplets
    const dropMat = new THREE.MeshStandardMaterial({
      color: 0xdff9fb,
      emissive: 0x80edff,
      emissiveIntensity: 0.55,
      roughness: 0.15
    });
    for (let d = 0; d < 8; d++) {
      const drop = new THREE.Mesh(new THREE.SphereGeometry(0.065, 10, 8), dropMat);
      ftn.add(drop);
      this.fountainDrops.push({ mesh: drop, angle: (d / 8) * Math.PI * 2, phase: d * 0.78 });
    }
    cg.add(ftn);

    // Sculptural Porcelain & Gold Dice Pedestal at (0, 0, 2.05)
    const padGroup = new THREE.Group();
    padGroup.position.set(0, 0, 2.05);

    const padBase = new THREE.Mesh(new THREE.CylinderGeometry(1.16, 1.32, 0.14, 36), curbMat);
    padBase.position.y = 0.07;
    padBase.castShadow = true;
    padBase.receiveShadow = true;
    const padVelvet = new THREE.Mesh(
      new THREE.CylinderGeometry(0.98, 1.0, 0.15, 36),
      this.toonMat(0x52489c, { roughness: 0.72, clearcoat: 0.05 })
    );
    padVelvet.position.y = 0.075;
    padVelvet.receiveShadow = true;
    const padGoldRim = new THREE.Mesh(new THREE.TorusGeometry(1.03, 0.055, 12, 40), this.matGold);
    padGoldRim.rotation.x = Math.PI / 2;
    padGoldRim.position.y = 0.15;
    padGroup.add(padBase, padVelvet, padGoldRim);
    cg.add(padGroup);

    this.scene.add(cg);
    this.courtyardGroup = cg;
  }

  buildEnvironment() {
    const w = WORLDS[this.worldIdx];
    this.scene.fog = new THREE.Fog(w.fog, 40, 124);

    this.skyMesh = new THREE.Mesh(
      new THREE.SphereGeometry(142, 32, 20),
      new THREE.MeshBasicMaterial({ map: this.makeSkyTexture(w), side: THREE.BackSide, fog: false })
    );
    this.scene.add(this.skyMesh);

    // Soft glowing sun/moon disc & atmospheric halo (adapts per world!)
    this.sunDisc = new THREE.Mesh(
      new THREE.CircleGeometry(5.2, 36),
      new THREE.MeshBasicMaterial({ color: 0xfff6cc, fog: false })
    );
    this.sunDisc.position.set(10, 11.5, -52);
    this.scene.add(this.sunDisc);
    this.sunHalo = new THREE.Mesh(
      new THREE.CircleGeometry(9.6, 36),
      new THREE.MeshBasicMaterial({ color: 0xffd670, transparent: true, opacity: 0.22, fog: false })
    );
    this.sunHalo.position.set(10, 11.5, -52.5);
    this.scene.add(this.sunHalo);

    // Custom GLSL animated ocean shader with rounded-island shore foam
    this.waterMat = makeWaterMaterial(w.sea, w.fog);
    this.seaMesh = new THREE.Mesh(new THREE.PlaneGeometry(280, 280, 1, 1), this.waterMat);
    this.seaMesh.rotation.x = -Math.PI / 2;
    this.seaMesh.position.y = -0.62;
    this.scene.add(this.seaMesh);

    // Textured sandy beach shelf + sculpted lush green island rim + soft courtyard lawn
    const sandTex = makeGrainTexture('#fae3b4', 'rgba(180,130,70,0.08)', 6, 0.1);
    const sandBase = new THREE.Mesh(
      new RoundedBoxGeometry(16.0, 0.58, 16.0, 3, 0.28),
      this.toonMat(0xffffff, { map: sandTex, roughness: 0.72, clearcoat: 0.06 })
    );
    sandBase.position.y = -0.46;
    sandBase.receiveShadow = true;
    this.scene.add(sandBase);

    const grassTex = makeGrainTexture('#ffffff', 'rgba(30,70,40,0.06)', 5, 0.08);
    this.rimMesh = new THREE.Mesh(
      new RoundedBoxGeometry(15.0, 0.86, 15.0, 3, 0.30),
      this.toonMat(w.islandRim, { map: grassTex, roughness: 0.64, clearcoat: 0.08 })
    );
    this.rimMesh.position.y = -0.24;
    this.rimMesh.receiveShadow = true;
    this.scene.add(this.rimMesh);

    // Lush manicured courtyard grass deck (replaces flat orange court)
    this.courtMesh = new THREE.Mesh(
      new RoundedBoxGeometry(9.9, 0.24, 9.9, 3, 0.12),
      this.toonMat(0x7fd47a, { map: grassTex, roughness: 0.65, clearcoat: 0.08 })
    );
    this.courtMesh.position.y = 0.14;
    this.courtMesh.receiveShadow = true;
    this.scene.add(this.courtMesh);

    // Build gorgeous miniature center courtyard (plaza, flowerbeds, fountain, dice pedestal)
    this.buildCenterCourtyard();

    // Soft puffy cartoon clouds drifting in sky
    [[-16, 14.5, -24, 1.25], [4, 16.5, -28, 1.5], [19, 14, -22, 1.15], [-23, 13, -7, 1.0], [23, 15.5, -5, 1.2]].forEach(([cx, cy, cz, sc], idx) => {
      const cg = new THREE.Group();
      const cloudMat = new THREE.MeshStandardMaterial({ color: 0xfffdf9, roughness: 0.9, metalness: 0, transparent: true, opacity: 0.92 });
      [[-1.15, 0, 0, 1.02], [0, 0.42, 0.1, 1.38], [1.18, 0.05, -0.05, 0.96], [0.35, -0.14, 0.42, 0.88], [-0.45, -0.12, 0.38, 0.82]].forEach(([ox, oy, oz, r]) => {
        const puff = new THREE.Mesh(new THREE.SphereGeometry(r, 18, 14), cloudMat);
        puff.position.set(ox, oy, oz);
        cg.add(puff);
      });
      cg.scale.setScalar(sc);
      cg.position.set(cx, cy, cz);
      this.scene.add(cg);
      this.clouds.push({ g: cg, baseX: cx, baseY: cy, speed: 0.22 + idx * 0.05, phase: idx * 1.4 });
    });

    // Soft floating theme motes (gold pollen / sakura petals / neon fireflies)
    const moteGeo = new THREE.SphereGeometry(0.085, 8, 6);
    for (let i = 0; i < 24; i++) {
      const mm = new THREE.Mesh(
        moteGeo,
        new THREE.MeshBasicMaterial({ color: 0xffe580, transparent: true, opacity: 0.72 })
      );
      const bx = (Math.random() - 0.5) * 20;
      const by = 1.4 + Math.random() * 6.5;
      const bz = (Math.random() - 0.5) * 20;
      mm.position.set(bx, by, bz);
      this.scene.add(mm);
      this.ambientMotes.push({ m: mm, bx, by, bz, phase: Math.random() * 6.28, spd: 0.55 + Math.random() * 0.8 });
    }

    // Build the 3 distinct world-specific outer diorama sets (Pillar 5)
    this.worldDioramas = buildWorldDioramas(this.powerSave);
    this.worldDioramas.forEach((wd, i) => {
      wd.group.visible = i === this.worldIdx;
      this.scene.add(wd.group);
    });
    const sunsetGroup = this.worldDioramas[0].group;

    // World 0 (Sunset Harbor): Organic sculpted palm trees around island corners
    [[-8.5, -7.8], [-9.3, -2.5], [8.8, -7.5], [9.4, 2.0], [-8.6, 7.6], [8.6, 7.6]].forEach(([px, pz], idx) => {
      const pg = this.makePalmTree(idx % 2 ? -1 : 1);
      pg.position.set(px, -0.15, pz);
      pg.rotation.y = idx * 1.1;
      sunsetGroup.add(pg);
    });

    // World 0 (Sunset Harbor): Cute scalloped beach umbrellas
    [[-8.3, 1.9], [8.4, -2.2]].forEach(([ux, uz], i) => {
      const ug = new THREE.Group();
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 2.15, 10), this.toonMat(0xfff5e4));
      pole.position.y = 1.08; pole.castShadow = true; ug.add(pole);
      const top = this.outlinedMesh(new THREE.SphereGeometry(1.25, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.42), i ? 0x4cc9f0 : 0xff758f);
      top.position.y = 1.68; ug.add(top);
      const finial = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 10), this.matGold);
      finial.position.y = 2.95; ug.add(finial);
      ug.add(this.makeContactShadow(0.95, 0.55));
      ug.position.set(ux, -0.12, uz);
      sunsetGroup.add(ug);
    });

    // High-subdivision glossy blind-box mascot hot-air balloons (zero black outlines!)
    const addBalloon = (x, y, z, col, isBunny) => {
      const bg = new THREE.Group();
      const globe = this.outlinedMesh(new THREE.SphereGeometry(2.1, 32, 24), col, 1, { clearcoat: 0.55, roughness: 0.34 });
      bg.add(globe);
      if (isBunny) {
        [-0.82, 0.82].forEach(ex => {
          const ear = this.outlinedMesh(new THREE.CapsuleGeometry(0.42, 1.25, 10, 16), col, 1, { clearcoat: 0.5 });
          ear.position.set(ex, 2.35, 0); ear.rotation.z = ex > 0 ? -0.15 : 0.15;
          const inner = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.9, 8, 12), this.toonMat(0xffb5c8));
          inner.position.set(ex, 2.32, 0.25); inner.rotation.z = ear.rotation.z;
          bg.add(ear, inner);
        });
      } else {
        [-1.42, 1.42].forEach(ex => {
          const ear = this.outlinedMesh(new THREE.SphereGeometry(0.62, 20, 16), col, 1, { clearcoat: 0.5 });
          ear.position.set(ex, 1.65, 0); bg.add(ear);
          const inner = new THREE.Mesh(new THREE.SphereGeometry(0.36, 14, 12), this.toonMat(0xffe5d9));
          inner.position.set(ex, 1.62, 0.38); bg.add(inner);
        });
      }
      const eyeMat = new THREE.MeshPhysicalMaterial({ color: 0x3b231b, roughness: 0.12, clearcoat: 1.0 });
      const shineMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
      const blushMat = new THREE.MeshBasicMaterial({ map: this.blushTex, transparent: true, depthWrite: false });
      [-0.62, 0.62].forEach(ex => {
        const eye = new THREE.Mesh(new THREE.SphereGeometry(0.19, 14, 12), eyeMat);
        eye.position.set(ex, 0.3, 1.98);
        const shine = new THREE.Mesh(new THREE.SphereGeometry(0.065, 8, 8), shineMat);
        shine.position.set(ex - 0.06, 0.37, 2.13);
        const blush = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 0.55), blushMat);
        blush.position.set(ex * 1.48, -0.05, 1.92);
        blush.rotation.y = ex * 0.42;
        bg.add(eye, shine, blush);
      });
      const snout = new THREE.Mesh(new THREE.SphereGeometry(0.52, 18, 14), this.toonMat(0xfff8ee));
      snout.scale.set(1.22, 0.84, 0.56); snout.position.set(0, -0.24, 1.94); bg.add(snout);
      const nose = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 10), this.toonMat(0x5c3a2c));
      nose.position.set(0, -0.14, 2.22); bg.add(nose);

      // Ropes + rounded wicker basket
      const ropeMat = this.toonMat(0x9c7248);
      [[-0.36, -0.36], [0.36, -0.36], [-0.36, 0.36], [0.36, 0.36]].forEach(([rx, rz]) => {
        const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.35, 6), ropeMat);
        rope.position.set(rx * 1.3, -2.35, rz * 1.3);
        bg.add(rope);
      });
      const basket = this.outlinedMesh(new RoundedBoxGeometry(0.95, 0.72, 0.95, 2, 0.14), 0xd48b47);
      basket.position.y = -3.1; bg.add(basket);
      bg.position.set(x, y, z);
      this.scene.add(bg);
      this.balloons.push({ g: bg, baseY: y, phase: Math.random() * 6 });
    };
    addBalloon(-6.8, 6.2, -14.8, 0xfff5f8, true);
    addBalloon(2.8, 6.9, -16.2, 0xffca3a, false);
    addBalloon(-12.6, 7.4, -12.6, 0xff758f, false);

    // Smooth Pastel Ferris Wheel
    const fwBase = new THREE.Group();
    fwBase.position.set(12.0, -0.5, -13.2); fwBase.rotation.y = -0.45;
    const legMat = this.toonMat(0xfff8ef);
    const legL = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.22, 6.4, 12), legMat);
    legL.position.set(-1.3, 3.2, 0); legL.rotation.z = -0.2; fwBase.add(legL);
    const legR = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.22, 6.4, 12), legMat);
    legR.position.set(1.3, 3.2, 0); legR.rotation.z = 0.2; fwBase.add(legR);
    this.ferrisWheel = new THREE.Group(); this.ferrisWheel.position.y = 5.6;
    this.ferrisWheel.add(new THREE.Mesh(new THREE.TorusGeometry(3.8, 0.13, 12, 42), this.matGold));
    this.ferrisWheel.add(new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.35, 20), this.toonMat(0xff8fab)).rotateX(Math.PI / 2));
    const gCols = [0xff758f, 0x56cfe1, 0xffd166, 0x52cc7a, 0xc77dff, 0xffa652, 0x4cc9f0, 0xf472b6];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 7.6, 8), legMat);
      spoke.rotation.z = a; this.ferrisWheel.add(spoke);
      const pod = this.outlinedMesh(new RoundedBoxGeometry(0.68, 0.68, 0.68, 2, 0.2), gCols[i]);
      pod.position.set(Math.cos(a) * 3.8, Math.sin(a) * 3.8, 0);
      this.ferrisWheel.add(pod);
    }
    fwBase.add(this.ferrisWheel);
    this.scene.add(fwBase);

    // Distant Pastel Coastal Resort Skyline (rounded towers + roofs + glowing windows!)
    const skyWinMat = new THREE.MeshStandardMaterial({ color: 0xfff5c0, emissive: 0xffe082, emissiveIntensity: 0.75, roughness: 0.25 });
    [
      [-13.8, -14.8, 0xffb3c6, 4.6, 0xff758f],
      [-10.2, -16.2, 0xffe599, 3.8, 0xffb703],
      [13.8, -15.8, 0xffcb9a, 4.4, 0xfb8500],
      [16.8, -13.6, 0xa8dadc, 5.1, 0x457b9d]
    ].forEach(([bx, bz, col, h, roofCol]) => {
      const tg = new THREE.Group();
      const body = this.outlinedMesh(new RoundedBoxGeometry(2.7, h, 2.3, 2, 0.24), col);
      body.position.y = h / 2;
      const cap = this.outlinedMesh(new RoundedBoxGeometry(2.9, 0.34, 2.5, 2, 0.12), roofCol);
      cap.position.y = h + 0.14;
      tg.add(body, cap);
      // Warm cozy window grid
      const rows = Math.floor(h / 1.15);
      for (let r = 0; r < rows; r++) {
        [-0.58, 0.58].forEach(wx => {
          const wMesh = new THREE.Mesh(new RoundedBoxGeometry(0.55, 0.55, 0.12, 2, 0.05), skyWinMat);
          wMesh.position.set(wx, 1.0 + r * 1.05, 1.14);
          tg.add(wMesh);
        });
      }
      tg.position.set(bx, -0.6, bz);
      this.scene.add(tg);
    });

    // World 0 (Sunset Harbor): Cute Sculpted Sailboats
    [[-11.2, -3.2, 0.5], [12.0, 3.2, -0.8], [-2.5, -11.8, 0.2]].forEach(([sx, sz, rot], i) => {
      const bg = new THREE.Group();
      const hull = this.outlinedMesh(new RoundedBoxGeometry(1.55, 0.36, 0.72, 2, 0.16), 0xfffaf2);
      const stripe = new THREE.Mesh(new RoundedBoxGeometry(1.58, 0.1, 0.74, 2, 0.04), this.toonMat(i % 2 ? 0xff758f : 0x4cc9f0));
      stripe.position.y = 0.06;
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 1.75, 8), this.toonMat(0x8d5b3c));
      mast.position.y = 0.9;
      const sail = this.outlinedMesh(new THREE.SphereGeometry(0.68, 16, 12, 0, Math.PI * 0.55, 0, Math.PI * 0.75), i % 2 ? 0xff758f : 0xffd166);
      sail.scale.set(0.35, 1.3, 1.1);
      sail.position.set(0.14, 0.98, 0);
      bg.add(hull, stripe, mast, sail);
      bg.position.set(sx, -0.45, sz); bg.rotation.y = rot;
      sunsetGroup.add(bg);
      this.boats.push({ g: bg, baseX: sx, phase: i * 2.1 });
    });

    // 3D Glossy Dice on the Porcelain Pedestal
    this.dice3D = this.makeDice3D();
    this.dice3D.position.set(0, 0.96, 2.05);
    this.scene.add(this.dice3D);

    this.diceShadow = this.makeContactShadow(0.86, 0.75);
    this.diceShadow.position.set(0, 0.415, 2.05);
    this.scene.add(this.diceShadow);
  }

  refreshDiceModel() {
    if (!this.models.has('dice') || !this.dice3D) return;
    const pos = this.dice3D.position.clone();
    this.scene.remove(this.dice3D);
    const inst = this.models.instantiate('dice', { targetHeight: 1.18 });
    if (inst) {
      this.dice3D = inst.root;
      this.dice3D.position.copy(pos);
      this.scene.add(this.dice3D);
    }
  }

  makeDice3D() {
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
      ctx.fillStyle = '#ecdac4';
      ctx.fillRect(0, 0, 256, 256);
      const faceGrad = ctx.createLinearGradient(0, 8, 0, 248);
      faceGrad.addColorStop(0, '#ffffff');
      faceGrad.addColorStop(1, '#fff3df');
      ctx.fillStyle = faceGrad;
      ctx.beginPath(); ctx.roundRect(10, 10, 236, 236, 44); ctx.fill();
      ctx.strokeStyle = '#f5e6d2'; ctx.lineWidth = 6;
      ctx.beginPath(); ctx.roundRect(22, 22, 212, 212, 34); ctx.stroke();
      const isRed = n === 1 || n === 4;
      const r = n === 1 ? 35 : 23;
      pips[n].forEach(([x, y]) => {
        ctx.fillStyle = isRed ? '#f43f5e' : '#4a2e22';
        ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.48)';
        ctx.beginPath(); ctx.arc(x - r * 0.28, y - r * 0.28, r * 0.28, 0, Math.PI * 2); ctx.fill();
      });
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      return new THREE.MeshPhysicalMaterial({
        map: tex,
        roughness: 0.28,
        metalness: 0.02,
        clearcoat: 0.55,
        clearcoatRoughness: 0.22,
        emissive: 0xffffff,
        emissiveMap: tex,
        emissiveIntensity: 0.14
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

    const m = new THREE.Mesh(new THREE.BoxGeometry(1.16, 1.16, 1.16), mats);
    m.castShadow = true; m.receiveShadow = true;
    m.quaternion.copy(this.diceFaceQuats[1]);
    return m;
  }

  // Crisp 512x512 high-contrast board tile art (glare-free, >4x oversampled on phone screens, half the iOS VRAM of 768px)
  paintTileTexture(t) {
    const S = this.cb.getState();
    const c = document.createElement('canvas'); c.width = 512; c.height = 512;
    const ctx = c.getContext('2d');
    const isProp = t.type === 'p';
    const owner = isProp && t.owner >= 0 ? S.players[t.owner] : null;
    const isMine = Boolean(owner && owner.human);
    const charIcons = ['🧢', '🎩', '🎀', '🐱'];

    // Crisp outer rim frame for strong tile separation
    ctx.fillStyle = isMine ? '#d98a00' : (owner ? owner.color : (isProp ? '#b89b78' : '#3a2218'));
    ctx.fillRect(0, 0, 512, 512);

    // Warm matte ivory card interior
    ctx.fillStyle = isProp
      ? (isMine ? '#fff3c4' : (owner ? '#fff5df' : '#faf2e4'))
      : SPECIAL_COLORS[t.type];
    ctx.beginPath(); ctx.roundRect(12, 12, 488, 488, 46); ctx.fill();

    if (isProp) {
      // Bold saturated zone banner across top
      ctx.fillStyle = ZONES[t.zone];
      ctx.beginPath(); ctx.roundRect(22, 22, 468, 126, [36, 36, 14, 14]); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      ctx.beginPath(); ctx.roundRect(36, 30, 440, 24, 12); ctx.fill();
      ctx.fillStyle = 'rgba(42,22,12,0.28)';
      ctx.fillRect(22, 142, 468, 8);

      // Owner pearl badge
      if (owner) {
        ctx.fillStyle = isMine ? '#2b160d' : '#ffffff';
        ctx.beginPath(); ctx.arc(84, 85, 44, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = isMine ? '#ffd447' : '#2b160d';
        ctx.lineWidth = 10; ctx.stroke();
        ctx.textAlign = 'center';
        if (isMine) {
          ctx.fillStyle = '#ffe570';
          ctx.font = '900 54px "PingFang SC", "Microsoft YaHei", sans-serif';
          ctx.fillText('我', 84, 104);
        } else {
          ctx.font = '46px sans-serif';
          ctx.fillText(charIcons[(owner.charIdx ?? owner.id) % 4], 84, 102);
        }
      }

      // Golden stars for upgraded properties
      if (owner && t.level > 0) {
        ctx.fillStyle = '#fff59d';
        ctx.strokeStyle = '#2b140b';
        ctx.lineWidth = 12;
        ctx.font = '900 66px sans-serif';
        ctx.textAlign = 'center';
        const stars = '★'.repeat(t.level);
        ctx.strokeText(stars, 296, 108);
        ctx.fillText(stars, 296, 108);
      }

      // Extra-bold high-contrast espresso property name with subtle crisp halo
      ctx.font = '900 116px "PingFang SC", "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.strokeStyle = 'rgba(255,255,255,0.72)';
      ctx.lineWidth = 10;
      ctx.strokeText(t.name, 256, 294, 456);
      ctx.fillStyle = '#180b06';
      ctx.fillText(t.name, 256, 294, 456);

      // High-contrast full-width price / rent pill
      ctx.fillStyle = owner ? owner.color : '#2e1a12';
      ctx.beginPath(); ctx.roundRect(26, 338, 460, 140, 44); ctx.fill();
      ctx.strokeStyle = isMine ? '#ffca28' : 'rgba(28,14,8,0.52)';
      ctx.lineWidth = isMine ? 13 : 8;
      ctx.stroke();

      // Adaptive contrast text inside price/rent pill
      const darkOwnerPill = owner && (owner.color === '#8338ec' || owner.color === '#5352ed');
      ctx.fillStyle = owner ? (darkOwnerPill ? '#ffffff' : '#1b0d07') : '#ffe86e';
      ctx.font = '900 84px "PingFang SC", "Microsoft YaHei", sans-serif';
      ctx.fillText(owner ? `${isMine ? '★' : ''}租${fmt(this.cb.getRentOf(t))}` : `¥${fmt(t.price)}`, 256, 438, 428);
    } else {
      // Special tile: bold translucent disc + big crisp icon + dark espresso label bar
      ctx.fillStyle = 'rgba(255,252,245,0.90)';
      ctx.beginPath(); ctx.arc(256, 184, 126, 0, Math.PI * 2); ctx.fill();

      const iconMap = { start: '🏁', chance: '❓', tax: '💸', shop: '🏪', forge: '⚒️', jail: '🚔', park: '🎁', bank: '🏦' };
      ctx.textAlign = 'center';
      ctx.font = '156px sans-serif'; ctx.fillText(iconMap[t.type] || '★', 256, 240);

      ctx.fillStyle = '#24130c';
      ctx.beginPath(); ctx.roundRect(24, 338, 464, 138, 44); ctx.fill();
      ctx.fillStyle = '#fffaf0';
      ctx.font = '900 92px "PingFang SC", "Microsoft YaHei", sans-serif';
      ctx.fillText(t.name, 256, 438, 432);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.anisotropy = Math.min(16, this.renderer?.capabilities?.getMaxAnisotropy?.() || 8);
    tex.needsUpdate = true;
    return tex;
  }

  buildSpecialLandmark(type) {
    // Hot-swap with external Blender/AI GLB if provided in manifest.json
    const ext = this.models.instantiate(`landmark_${type}`, { targetHeight: 1.45 });
    if (ext) {
      ext.root.add(this.makeContactShadow(0.65, 0.72));
      return ext.root;
    }

    const built = createLandmark(type, { powerSave: this.powerSave });
    this.animatedProps.push(...built.animatedParts);
    this.sirenLights.push(...built.sirenLights);
    return built.group;
  }

  buildTiles() {
    const S = this.cb.getState();
    this.tileMeshes.forEach(tm => {
      this.scene.remove(tm.group);
      this.disposeSubtree(tm.group);
    });
    this.tileMeshes.length = 0;
    this.animatedProps.length = 0;
    this.sirenLights.length = 0;
    this.rotatingStars.length = 0;

    S.tiles.forEach((t, i) => {
      const g = new THREE.Group();
      const pos = tilePos3D(i);
      g.position.set(pos.x, 0, pos.z);

      const cornerBoost = isCornerIdx(i) ? 1.18 : 1.12;
      const sideColor = t.type === 'p' ? ZONES[t.zone] : SPECIAL_COLORS[t.type];

      // Plump rounded ceramic base plinth (eliminates sharp cube corners between tiles!)
      const plinth = new THREE.Mesh(
        new RoundedBoxGeometry(cornerBoost, 0.34, cornerBoost, 2, 0.085),
        this.toonMat(sideColor, { roughness: 0.45, clearcoat: 0.32 })
      );
      plinth.position.y = 0.17;
      plinth.receiveShadow = true;
      plinth.castShadow = true;
      plinth.userData.tileIdx = i;

      // Pure matte, glare-free top card cap (zero clearcoat/specular washout so text stays razor sharp!)
      const topTex = this.paintTileTexture(t);
      const topMat = new THREE.MeshStandardMaterial({
        map: topTex,
        roughness: 0.96,
        metalness: 0.0,
        envMapIntensity: 0.08
      });
      const topCap = new THREE.Mesh(new THREE.PlaneGeometry(cornerBoost - 0.04, cornerBoost - 0.04), topMat);
      topCap.rotation.order = 'YXZ';
      topCap.rotation.x = -Math.PI / 2;
      topCap.position.y = 0.173;
      topCap.receiveShadow = true;
      topCap.userData.tileIdx = i;
      plinth.add(topCap);

      g.add(plinth);

      // Target/highlight beacon
      const beacon = new THREE.Group();
      const bRing = new THREE.Mesh(
        new THREE.RingGeometry(0.46, 0.64, 28),
        new THREE.MeshBasicMaterial({ color: 0xff4d6d, side: THREE.DoubleSide })
      );
      bRing.rotation.x = -Math.PI / 2; bRing.position.y = 0.36;
      const bArrow = this.outlinedMesh(new THREE.ConeGeometry(0.22, 0.42, 12), 0xff4d6d);
      bArrow.rotation.x = Math.PI; bArrow.position.y = 1.48;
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
      this.tileMeshes.push({ group: g, block: plinth, topCap, topMat, beacon, bldgGroup, blockMesh, springT: 1, hoverLift: 0, bldgAnimParts: [], bldgStars: [] });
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
    tm.topMat.needsUpdate = true;
    tm.blockMesh.visible = !!t.block;

    if (t.type !== 'p') return;
    while (tm.bldgGroup.children.length) {
      const ch = tm.bldgGroup.children[0];
      tm.bldgGroup.remove(ch);
      this.disposeSubtree(ch);
    }
    tm.bldgAnimParts = [];
    tm.bldgStars = [];
    if (t.owner >= 0) {
      const ownerObj = S.players[t.owner];
      const col = ownerObj.color;

      // Check for external Blender/AI GLB building override (levels 1..3)
      const extBldg = t.level > 0 ? this.models.instantiate(`bldg_${t.level}`, { targetHeight: [0, 1.05, 1.48, 2.28][t.level] }) : null;
      if (extBldg) {
        tm.bldgGroup.add(this.makeContactShadow(0.68, 0.65));
        const basePad = new THREE.Mesh(new RoundedBoxGeometry(1.02, 0.08, 1.02, 2, 0.035), this.toonMat(col));
        basePad.position.y = 0.04;
        tm.bldgGroup.add(basePad);
        if (ownerObj.human) {
          const myTrim = new THREE.Mesh(new RoundedBoxGeometry(1.1, 0.05, 1.1, 2, 0.025), this.matGold);
          myTrim.position.y = 0.025;
          tm.bldgGroup.add(myTrim);
        }
        extBldg.root.position.y = 0.07;
        tm.bldgGroup.add(extBldg.root);
      } else {
        // Handcrafted Architectural Miniature (buildings.js)
        const built = createOwnedBuilding(t.level, col, { isMine: Boolean(ownerObj.human), powerSave: this.powerSave });
        tm.bldgGroup.add(built.group);
        tm.bldgAnimParts = built.animatedParts;
        tm.bldgStars = built.rotatingStars;
      }
      tm.bldgGroup.scale.setScalar(animatePop ? 0.01 : 1);
      tm.bldgGroup.userData.popT = animatePop ? 0 : 1;
      if (animatePop) {
        const colHex = typeof col === 'string' ? parseInt(col.replace('#', ''), 16) : col;
        this.burstBuildPuffs(i, colHex);
      }
    }
    this.shadowDirty = true;
  }

  buildPlayers() {
    const S = this.cb.getState();
    this.playerModels.forEach(pm => {
      if (pm.extModel) pm.extModel.dispose();
      this.scene.remove(pm.group);
      this.disposeSubtree(pm.group);
    });
    this.playerModels.length = 0;

    S.players.forEach((p, idx) => {
      const g = new THREE.Group();
      let body = new THREE.Group();
      let shadow = null;
      let legL = null, legR = null, armL = null, armR = null, headGroup = null;
      let extModel = null;
      let rig = null;

      const charIdx = (p.charIdx ?? idx) % 4;
      // Hot-swap with external Blender/AI GLB character if configured in manifest.json
      const ext = this.models.instantiate(`hero_${charIdx}`, { targetHeight: 1.32 });
      if (ext) {
        extModel = ext;
        shadow = this.makeContactShadow(0.46, 0.8);
        g.add(shadow);
        body.add(ext.root);
        g.add(body);
      } else {
        // Handcrafted Blind-Box Vinyl Figurine Rig (characters.js)
        rig = createCharacterRig(charIdx, { powerSave: this.powerSave });
        body = rig.body;
        shadow = rig.shadow;
        legL = rig.legL;
        legR = rig.legR;
        armL = rig.armL;
        armR = rig.armR;
        headGroup = rig.headGroup;
        g.add(rig.root);
      }

      // Floating golden turn pointer above active hero
      const ptr = new THREE.Mesh(new THREE.OctahedronGeometry(0.18, 0), this.matGold);
      ptr.position.y = 1.98;
      ptr.visible = false;
      body.add(ptr);

      // Active turn glowing ground ring
      const turnRing = new THREE.Mesh(
        new THREE.RingGeometry(0.38, 0.52, 32),
        new THREE.MeshBasicMaterial({ color: 0xffd447, side: THREE.DoubleSide, transparent: true, opacity: 0.92 })
      );
      turnRing.rotation.x = -Math.PI / 2; turnRing.position.y = 0.04; turnRing.visible = false;
      g.add(turnRing);

      // Translucent 3D Shield Aura
      const shieldRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.52, 0.045, 10, 32),
        new THREE.MeshBasicMaterial({ color: 0x56cfe1, transparent: true, opacity: 0.82 })
      );
      shieldRing.position.y = 0.74;
      shieldRing.rotation.x = Math.PI / 2.4;
      shieldRing.visible = false;
      g.add(shieldRing);

      // Rounded Mini Jail Cage
      const jailCage = new THREE.Group();
      const cageMat = this.toonMat(0x334155);
      for (let b = 0; b < 6; b++) {
        const a = (b / 6) * Math.PI * 2;
        const bar = new THREE.Mesh(new THREE.CapsuleGeometry(0.025, 1.32, 4, 8), cageMat);
        bar.position.set(Math.cos(a) * 0.44, 0.68, Math.sin(a) * 0.44);
        jailCage.add(bar);
      }
      const cageTop = new THREE.Mesh(new THREE.TorusGeometry(0.44, 0.036, 8, 24), cageMat);
      cageTop.rotation.x = Math.PI / 2; cageTop.position.y = 1.35;
      jailCage.add(cageTop);
      jailCage.visible = false;
      g.add(jailCage);

      g.scale.setScalar(1.26);
      const p0 = tilePos3D(p.pos);
      g.position.set(p0.x, p0.y, p0.z);

      // Collect per-player materials so opponents can cleanly turn translucent on your turn
      const castMeshes = [];
      const matSet = new Set();
      const fadeMats = [];
      [body, jailCage].forEach(root => {
        root.traverse(obj => {
          if (!obj.isMesh) return;
          if (obj.castShadow) castMeshes.push(obj);
          if (obj.material && !matSet.has(obj.material)) {
            matSet.add(obj.material);
            fadeMats.push({
              mat: obj.material,
              baseOpacity: obj.material.opacity ?? 1,
              baseTransparent: Boolean(obj.material.transparent)
            });
          }
        });
      });

      this.scene.add(g);
      this.playerModels.push({
        group: g, body, shadow, legL, legR, armL, armR, headGroup, extModel, rig,
        charIdx, ptr, turnRing, shieldRing, jailCage,
        castMeshes, fadeMats, isGhost: false,
        targetPos: p0.clone(), hopT: 1
      });
    });

    this.arrangeTitleHeroes();
  }

  setPlayerGhost(pm, ghost) {
    if (pm.isGhost === ghost) return;
    pm.isGhost = ghost;
    pm.castMeshes.forEach(m => { m.castShadow = !ghost; });
    if (pm.shadow) pm.shadow.visible = !ghost;
    pm.fadeMats.forEach(entry => {
      entry.mat.transparent = ghost ? true : entry.baseTransparent;
      entry.mat.opacity = ghost ? entry.baseOpacity * 0.22 : entry.baseOpacity;
      entry.mat.depthWrite = !ghost;
      entry.mat.needsUpdate = true;
    });
    if (pm.shieldRing?.material) {
      pm.shieldRing.material.opacity = ghost ? 0.18 : 0.82;
    }
    this.shadowDirty = true;
  }

  arrangeTitleHeroes(featuredCharIdx = null) {
    if (this.inMatch) return;
    const spots = [
      [3.1, 0.35, 7.6, 2.35, Math.PI + 0.35],
      [5.5, 0.35, 6.2, 1.65, Math.PI + 0.55],
      [1.0, 0.35, 6.0, 1.55, Math.PI + 0.1],
      [4.5, 0.35, 4.4, 1.45, Math.PI + 0.3]
    ];
    let ordered = this.playerModels;
    if (featuredCharIdx !== null && featuredCharIdx !== undefined) {
      const lead = this.playerModels.find(pm => pm.charIdx === featuredCharIdx);
      if (lead) {
        ordered = [lead, ...this.playerModels.filter(pm => pm !== lead)];
      }
    }
    ordered.forEach((pm, i) => {
      const sp = spots[i];
      if (!sp) return;
      pm.group.position.set(sp[0], sp[1], sp[2]);
      pm.targetPos.set(sp[0], sp[1], sp[2]);
      pm.group.scale.setScalar(sp[3]);
      pm.group.rotation.y = sp[4];
      if (i === 0 && featuredCharIdx !== null) {
        pm.hopT = 0.25;
        pm.reactExpr = 'happy';
        pm.reactTimer = 1.1;
      }
    });
    this.shadowDirty = true;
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
      const pm = this.playerModels[idx];
      pm.targetPos.set(base.x + ox, base.y, base.z + oz);
      if (idx === hopId) {
        pm.hopT = 0;
        const next = tilePos3D((p.pos + 1) % N_TILES);
        pm.group.lookAt(next.x, base.y, next.z);
        pm.extModel?.play('hop', true);
        this.pulseTile(p.pos);
        const colHex = typeof p.color === 'string' ? parseInt(p.color.replace('#', ''), 16) : 0xffd447;
        this.burstFootstep(p.pos, colHex);
      }
    });
    this.shadowDirty = true;
  }

  setPreviewTile(idx = -1) {
    const next = typeof idx === 'number' ? idx : -1;
    if (this.previewTileIdx === next) return;
    this.previewTileIdx = next;
    this.updateBeacons();
  }

  updateBeacons() {
    const S = this.cb.getState();
    if (!S) return;
    this.tileMeshes.forEach((tm, i) => {
      const t = S.tiles[i];
      if (S.phase === 'target' && this.cb.isValidTarget(S.target, t)) {
        tm.beacon.visible = true;
        tm.beacon.userData.ring.material.color.setHex(0xff4d6d);
        tm.beacon.userData.arrow.visible = true;
      } else if (this.previewTileIdx === i) {
        tm.beacon.visible = true;
        tm.beacon.userData.ring.material.color.setHex(0x38bdf8);
        tm.beacon.userData.arrow.visible = true;
      } else if (S.hl === i) {
        tm.beacon.visible = true;
        tm.beacon.userData.ring.material.color.setHex(0xffd447);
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
    this.spawnShockwave(pos, 0xffd447, 2.2);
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

  burstConfetti(tileIdx, colorHex = 0xffd447, count = 18) {
    const pos = tilePos3D(tileIdx);
    this.spawnShockwave(pos, colorHex, 2.5);
    const palette = [colorHex, 0xffd447, 0x56cfe1, 0xff758f, 0x52cc7a];
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshStandardMaterial({ color: palette[i % palette.length], roughness: 0.35 });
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
    this.spawnShockwave(pos, 0xff4d6d, 3.1);
    this.shake(0.42);
    const cols = [0xff4d6d, 0xff922b, 0xffd447, 0x475569];
    for (let i = 0; i < 20; i++) {
      const mat = new THREE.MeshStandardMaterial({ color: cols[i % cols.length], roughness: 0.4 });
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
    this.spawnShockwave(pos, 0x56cfe1, 2.8);
    this.spawnShockwave(new THREE.Vector3(pos.x, pos.y + 0.7, pos.z), 0xc77dff, 2.1);
    for (let i = 0; i < 16; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: i % 2 ? 0x56cfe1 : 0xc77dff });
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
    this.spawnShockwave(pos, 0x56cfe1, 2.8);
    this.spawnShockwave(new THREE.Vector3(pos.x, pos.y + 0.55, pos.z), 0x90e0ef, 2.2);
    this.punchFov(-1.2);
  }

  // Pillar 4: Marshmallow construction cloud puffs + rising gold stars when building/upgrading
  burstBuildPuffs(tileIdx, colorHex = 0xffd447) {
    const pos = tilePos3D(tileIdx);
    this.spawnShockwave(pos, colorHex, 2.5);
    this.punchFov(-1.35);
    const puffCount = this.powerSave ? 5 : 8;
    for (let i = 0; i < puffCount; i++) {
      const a = (i / puffCount) * Math.PI * 2 + Math.random() * 0.35;
      const mat = new THREE.MeshStandardMaterial({
        color: i % 3 === 0 ? 0xfff5d6 : 0xffffff,
        roughness: 0.85,
        transparent: true,
        opacity: 0.92
      });
      const m = new THREE.Mesh(this.geoPuff, mat);
      m.position.set(pos.x + Math.cos(a) * 0.45, pos.y + 0.22, pos.z + Math.sin(a) * 0.45);
      this.scene.add(m);
      this.particles.push({
        mesh: m, disposeMat: true, mode: 'puff',
        vx: Math.cos(a) * (1.25 + Math.random() * 0.55),
        vy: 1.45 + Math.random() * 0.85,
        vz: Math.sin(a) * (1.25 + Math.random() * 0.55),
        rotX: 2.2, rotY: 2.6,
        grav: 0.6, t: 0, dur: 0.68 + Math.random() * 0.16
      });
    }
    // Tiny rising celebration gold stars
    for (let i = 0; i < 6; i++) {
      const a = Math.random() * Math.PI * 2;
      const m = new THREE.Mesh(this.geoStar, this.matGold);
      m.position.set(pos.x + Math.cos(a) * 0.3, pos.y + 0.5, pos.z + Math.sin(a) * 0.3);
      this.scene.add(m);
      this.particles.push({
        mesh: m, disposeMat: false,
        vx: Math.cos(a) * 1.4, vy: 3.6 + Math.random() * 1.8, vz: Math.sin(a) * 1.4,
        rotX: 9, rotY: 11, grav: 7.5, t: 0, dur: 0.72
      });
    }
  }

  // Pillar 4: Soft pastel footstep dust puffs on every hop landing
  burstFootstep(tileIdx, colorHex = 0xfff3d6) {
    const pos = tilePos3D(tileIdx);
    this.spawnShockwave(pos, colorHex, 1.35);
    const cnt = this.powerSave ? 2 : 4;
    for (let i = 0; i < cnt; i++) {
      const a = (i / cnt) * Math.PI * 2 + Math.random() * 0.6;
      const mat = new THREE.MeshBasicMaterial({ color: 0xfff8eb, transparent: true, opacity: 0.75 });
      const m = new THREE.Mesh(this.geoCube, mat);
      m.position.set(pos.x + Math.cos(a) * 0.22, pos.y + 0.12, pos.z + Math.sin(a) * 0.22);
      this.scene.add(m);
      this.particles.push({
        mesh: m, disposeMat: true, mode: 'puff',
        vx: Math.cos(a) * 0.95, vy: 0.8 + Math.random() * 0.45, vz: Math.sin(a) * 0.95,
        rotX: 3, rotY: 3, grav: 1.2, t: 0, dur: 0.36
      });
    }
  }

  // Pillar 4: Dice impact shockwave + star burst on central porcelain pedestal
  burstDiceImpact() {
    const center = new THREE.Vector3(0, 0.74, 0);
    this.spawnShockwave(center, 0xffd447, 2.75);
    this.spawnShockwave(new THREE.Vector3(0, 0.82, 0), 0xfff8db, 1.85);
    this.shake(0.15);
    this.punchFov(-1.6);
    const cnt = this.powerSave ? 5 : 10;
    for (let i = 0; i < cnt; i++) {
      const a = (i / cnt) * Math.PI * 2 + Math.random() * 0.25;
      const spd = 1.8 + Math.random() * 1.5;
      const m = new THREE.Mesh(this.geoStar, this.matGold);
      m.position.set(0, 0.96, 0);
      this.scene.add(m);
      this.particles.push({
        mesh: m, disposeMat: false,
        vx: Math.cos(a) * spd, vy: 2.6 + Math.random() * 1.9, vz: Math.sin(a) * spd,
        rotX: 11, rotY: 13, grav: 10.5, t: 0, dur: 0.62
      });
    }
  }

  // Pillar 4: Glowing parabolic 3D energy comet arcing from one tile to another
  launchArc(fromTileIdx, toTileIdx, colorHex = 0xff5d8f) {
    const from = tilePos3D(fromTileIdx);
    const to = tilePos3D(toTileIdx);
    from.y += 0.95;
    to.y += 0.75;
    const mat = new THREE.MeshBasicMaterial({ color: colorHex });
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 10), mat);
    head.position.copy(from);
    this.scene.add(head);
    const dist = from.distanceTo(to);
    this.arcBolts.push({
      head, mat, from, to, colorHex,
      peak: Math.max(2.6, Math.min(5.2, dist * 0.42)),
      t: 0, dur: 0.46, trailAcc: 0
    });
  }

  // Pillar 4: Timed character live expression reaction ('happy' | 'shock')
  triggerReaction(playerIdx, expr = 'happy', dur = 1.25) {
    const pm = this.playerModels[playerIdx];
    if (!pm) return;
    pm.reactExpr = expr;
    pm.reactTimer = dur;
    if (expr === 'happy') {
      pm.hopT = Math.min(pm.hopT, 0.35);
    }
  }

  punchFov(delta = -1.5) {
    this.fovPunch = THREE.MathUtils.clamp(this.fovPunch + delta, -3.5, 3.5);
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

    // Update custom ocean shader colors & fog
    if (this.waterMat) {
      const baseSea = new THREE.Color(w.sea);
      this.waterMat.uniforms.uShallow.value.copy(baseSea).lerp(new THREE.Color(idx === 2 ? 0x4cc9f0 : 0xa8f9ff), 0.38);
      this.waterMat.uniforms.uDeep.value.copy(baseSea).multiplyScalar(idx === 2 ? 0.65 : 0.78);
      this.waterMat.uniforms.uFogColor.value.setHex(w.fog);
      this.waterMat.uniforms.uSunColor.value.setHex(w.sunColor);
    }

    // Lush lawn tints per theme (warm meadow / sakura spring / midnight indigo garden)
    const lawnCols = [0x82d67a, 0x9be28e, 0x353075];
    this.courtMesh.material.color.setHex(lawnCols[idx] ?? 0x82d67a);
    this.rimMesh.material.color.setHex(w.islandRim);
    this.sunLight.color.setHex(w.sunColor);
    this.ambLight.color.setHex(w.ambColor);
    this.scene.fog.color.setHex(w.fog);

    if ('environmentIntensity' in this.scene) {
      this.scene.environmentIntensity = idx === 2 ? 0.36 : 0.52;
    }
    if (this.bloomPass) {
      this.bloomPass.strength = idx === 2 ? 0.32 : 0.16;
    }
    // Glow miniature park lanterns warmly in neon night
    this.lanternBulbs.forEach(mat => {
      mat.emissiveIntensity = idx === 2 ? 2.4 : 1.15;
    });

    // Switch active world-specific 3D diorama landmarks, flora & watercraft (Pillar 5)
    this.worldDioramas.forEach((wd, i) => {
      wd.group.visible = i === idx;
    });
    if (this.sunDisc && this.sunHalo) {
      const discCols = [0xfff6cc, 0xfff0f6, 0xd8f3ff];
      const haloCols = [0xffd670, 0xffb3d9, 0x7c3aed];
      this.sunDisc.material.color.setHex(discCols[idx] ?? 0xfff6cc);
      this.sunHalo.material.color.setHex(haloCols[idx] ?? 0xffd670);
      this.sunHalo.material.opacity = idx === 2 ? 0.32 : 0.22;
    }

    const moteCols = idx === 1 ? [0xffb7d5, 0xffd6e7, 0xff8fb8] : (idx === 2 ? [0x56cfe1, 0xe879f9, 0x38bdf8] : [0xffe580, 0xffb36b]);
    this.ambientMotes.forEach((am, i) => {
      am.m.material.color.setHex(moteCols[i % moteCols.length]);
      if (idx === 1) am.m.scale.set(1.8, 0.35, 1.2); // flattened cherry blossom petals
      else if (idx === 2) am.m.scale.setScalar(1.15); // glowing neon fireflies
      else am.m.scale.setScalar(0.95); // warm sunset pollen
    });
    this.shadowDirty = true;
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

  // HUD-covered strips (CSS px) at the top and bottom of the canvas; the board is framed inside what is left.
  setViewInsets(top, bottom) {
    this.viewInsets.top = Math.max(0, top || 0);
    this.viewInsets.bottom = Math.max(0, bottom || 0);
  }

  applyViewShift() {
    if (!this.viewW) return;
    const shift = Math.round(this.viewShift);
    if (shift === 0) this.camera.clearViewOffset();
    else this.camera.setViewOffset(this.viewW, this.viewH, 0, shift, this.viewW, this.viewH);
  }

  getFitDistance(baseDist, elevRad, boardHalfSpan = 6.2) {
    const aspect = Math.max(0.35, this.camera.aspect || 1);
    const vTan = Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5));
    const hTan = vTan * aspect;
    const frontOffset = 4.35 * Math.cos(elevRad);
    const neededH = boardHalfSpan / hTan + frontOffset;
    const vertHalfSpan = 6.0 * Math.sin(elevRad) + 1.1;
    const freeFrac = this.viewH
      ? THREE.MathUtils.clamp(1 - (this.viewInsets.top + this.viewInsets.bottom) / this.viewH, 0.45, 1)
      : 0.72;
    const neededV = vertHalfSpan / (vTan * freeFrac * FIT_V_FILL) + frontOffset * 0.35;
    return Math.max(baseDist, neededH, neededV);
  }

  setDiceSpin(active, targetVal = null) {
    if (targetVal !== null && targetVal !== undefined) {
      this.animDice.targetVal = Math.max(1, Math.min(6, Math.round(targetVal)));
    }
    if (active) {
      this.animDice.active = true;
      this.animDice.landing = false;
      this.animDice.impactFired = false;
      this.animDice.t = 0;
    } else if (this.animDice.active) {
      this.animDice.active = false;
      this.animDice.landing = true;
      this.animDice.impactFired = false;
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
          this.userZoom = THREE.MathUtils.clamp(this.pinchStartZoom * (this.pinchStartDist / dist), 0.42, 1.45);
        }
        return;
      }
      if (this.dragging) {
        const dx = e.clientX - this.lastX;
        this.dragDist += Math.abs(dx);
        this.userYaw += dx * 0.0055;
        this.lastX = e.clientX;
        if (this.hoveredTileIdx !== -1) {
          this.hoveredTileIdx = -1;
          this.cb.onTileHover?.(null);
        }
      }
    });

    // Desktop hover detection: gently lift tile & show live preview tooltip
    const hoverRaycaster = new THREE.Raycaster();
    const hoverPtr = new THREE.Vector2();
    el.addEventListener('pointermove', e => {
      if (!this.inMatch || this.dragging || e.pointerType === 'touch') return;
      const now = performance.now();
      if (now - this.lastHoverCheck < 32) return;
      this.lastHoverCheck = now;
      const rect = el.getBoundingClientRect();
      hoverPtr.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      hoverPtr.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      hoverRaycaster.setFromCamera(hoverPtr, this.camera);
      const hits = hoverRaycaster.intersectObjects(this.tileMeshes.map(t => t.block), true);
      const hitIdx = hits.length && hits[0].object.userData.tileIdx !== undefined
        ? hits[0].object.userData.tileIdx
        : -1;
      el.style.cursor = hitIdx >= 0 ? 'pointer' : 'grab';
      if (hitIdx !== this.hoveredTileIdx) {
        this.hoveredTileIdx = hitIdx;
        this.cb.onTileHover?.(hitIdx >= 0 ? hitIdx : null, e.clientX, e.clientY);
      } else if (hitIdx >= 0) {
        this.cb.onTileHover?.(hitIdx, e.clientX, e.clientY);
      }
    });
    el.addEventListener('pointerleave', () => {
      if (this.hoveredTileIdx !== -1) {
        this.hoveredTileIdx = -1;
        this.cb.onTileHover?.(null);
      }
    });

    el.addEventListener('wheel', e => {
      if (!this.inMatch) return;
      e.preventDefault();
      this.userZoom = THREE.MathUtils.clamp(this.userZoom * (1 + Math.sign(e.deltaY) * 0.08), 0.42, 1.45);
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
      const hits = raycaster.intersectObjects(this.tileMeshes.map(t => t.block), true);
      if (!hits.length) return;
      const idx = hits[0].object.userData.tileIdx;
      if (idx === undefined) return;
      this.pulseTile(idx);
      if (S.phase === 'target') this.cb.onTileClick(idx);
      else if (this.cb.onTileInspect) this.cb.onTileInspect(idx);
    });
  }

  resize() {
    const r = this.container.getBoundingClientRect();
    const w = Math.max(240, Math.round(r.width));
    const h = Math.max(240, Math.round(r.height));
    const dpr = this.getTargetDpr();
    this.viewW = w;
    this.viewH = h;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.applyViewShift();
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    if (this.composer) {
      if (this.composer.setPixelRatio) this.composer.setPixelRatio(dpr);
      this.composer.setSize(w, h);
    }
  }

  animate(now = 0) {
    requestAnimationFrame(ts => this.animate(ts));
    if (this.pageHidden || this.contextLost) return;

    const isActiveAnim = this.dragging || this.activePointers.size > 0 ||
      this.animDice.active || this.animDice.landing ||
      this.particles.length > 0 || this.shockwaves.length > 0 || this.arcBolts.length > 0 ||
      this.shakeAmp > 0.01 || Math.abs(this.fovPunch) > 0.02 ||
      this.playerModels.some(pm => pm.hopT < 1 || (pm.reactTimer || 0) > 0) ||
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

    // Tick external GLB AnimationMixers
    this.models.update(dt);

    // Animated custom GLSL water shader
    if (this.waterMat) this.waterMat.uniforms.uTime.value = t;

    // Animated miniature courtyard fountain droplets
    this.fountainDrops.forEach(fd => {
      const cyc = (t * 1.15 + fd.phase) % 1;
      const r = 0.16 + cyc * 0.72;
      const y = 0.92 + Math.sin(cyc * Math.PI) * 0.56 - cyc * 0.65;
      fd.mesh.position.set(Math.cos(fd.angle) * r, Math.max(0.22, y), Math.sin(fd.angle) * r);
      fd.mesh.scale.setScalar(Math.sin(cyc * Math.PI) * 1.15 + 0.15);
    });

    // Environment animations
    if (this.ferrisWheel) this.ferrisWheel.rotation.z += dt * 0.22;
    this.balloons.forEach(b => { b.g.position.y = b.baseY + Math.sin(t * 1.1 + b.phase) * 0.55; });
    this.boats.forEach(b => {
      b.g.position.x = b.baseX + Math.sin(t * 0.35 + b.phase) * 1.4;
      b.g.rotation.z = Math.sin(t * 1.9 + b.phase) * 0.055;
    });
    this.palmTops.forEach((f, i) => { f.rotation.z = Math.sin(t * 1.35 + i) * 0.05; });
    this.clouds.forEach(c => {
      c.g.position.x = c.baseX + Math.sin(t * 0.12 * c.speed + c.phase) * 3.5;
      c.g.position.y = c.baseY + Math.sin(t * 0.6 + c.phase) * 0.35;
    });
    tickWorldDiorama(this.worldDioramas[this.worldIdx], dt, t);
    this.ambientMotes.forEach(am => {
      if (this.worldIdx === 1) {
        // Sakura petals spiraling gently downward across the garden
        const fall = ((t * (0.42 + am.spd * 0.22) + am.phase) % 7.5);
        am.m.position.x = am.bx + Math.sin(t * am.spd * 1.4 + am.phase) * 1.8;
        am.m.position.y = 8.2 - fall;
        am.m.position.z = am.bz + Math.cos(t * am.spd * 1.1 + am.phase) * 1.4;
        am.m.rotation.set(t * 2.2 + am.phase, t * 1.8, t * 1.3);
      } else if (this.worldIdx === 2) {
        // Neon bay fireflies drifting upward & pulsing softly
        const rise = ((t * (0.35 + am.spd * 0.2) + am.phase) % 6.5);
        am.m.position.x = am.bx + Math.sin(t * am.spd * 1.6 + am.phase) * 1.1;
        am.m.position.y = 1.0 + rise;
        am.m.position.z = am.bz + Math.cos(t * am.spd + am.phase) * 1.1;
        const pulse = 0.75 + Math.sin(t * 4.5 + am.phase) * 0.45;
        am.m.scale.setScalar(pulse);
      } else {
        am.m.position.x = am.bx + Math.sin(t * am.spd + am.phase) * 1.2;
        am.m.position.y = am.by + Math.cos(t * am.spd * 0.8 + am.phase) * 0.7;
      }
    });
    tickArchitecturalParts(this.animatedProps, dt, t);
    this.tileMeshes.forEach(tm => {
      if (tm.bldgAnimParts?.length) tickArchitecturalParts(tm.bldgAnimParts, dt, t);
      if (tm.bldgStars?.length) tm.bldgStars.forEach(st => { st.rotation.y += dt * 2.1; });
    });
    const sirenRedOn = Math.floor(t * 5) % 2 === 0;
    this.sirenLights.forEach(sl => {
      sl.l.scale.setScalar(sirenRedOn ? 1.28 : 0.75);
      sl.r.scale.setScalar(sirenRedOn ? 0.75 : 1.28);
    });
    this.rotatingStars.forEach(st => { st.rotation.y += dt * 2.1; });

    // Auto-orient tile text right-side-up to the nearest 90° camera side so text is NEVER upside down!
    const snapTileYaw = Math.round(this.userYaw / (Math.PI / 2)) * (Math.PI / 2);

    // Tile pops, beacons, roadblock blink & plop-style underdamped spring squash-and-stretch + hover lift
    this.tileMeshes.forEach((tm, idx) => {
      if (tm.topCap && tm.topCap.rotation.y !== snapTileYaw) {
        tm.topCap.rotation.y = snapTileYaw;
      }
      const targetHover = (this.inMatch && idx === this.hoveredTileIdx) ? 0.095 : 0;
      tm.hoverLift = THREE.MathUtils.lerp(tm.hoverLift || 0, targetHover, Math.min(1, dt * 14));

      if (tm.bldgGroup.userData.popT !== undefined && tm.bldgGroup.userData.popT < 1) {
        tm.bldgGroup.userData.popT = Math.min(1, tm.bldgGroup.userData.popT + dt * 2.1);
        const s = tm.bldgGroup.userData.popT;
        if (s >= 1) {
          tm.bldgGroup.scale.set(1, 1, 1);
        } else {
          const grow = 1 - Math.pow(1 - Math.min(1, s * 2.5), 3);
          const osc = Math.exp(-5.2 * s) * Math.sin(s * Math.PI * 3.2);
          const sy = Math.max(0.05, grow * (1 + osc * 0.42));
          const sxz = Math.max(0.05, grow * (1 - osc * 0.22));
          tm.bldgGroup.scale.set(sxz, sy, sxz);
        }
      }
      if (tm.springT < 1) {
        tm.springT = Math.min(1, tm.springT + dt * 2.9);
        const p = tm.springT;
        if (p >= 1) {
          tm.block.position.y = 0.17 + tm.hoverLift;
          tm.block.scale.set(1, 1, 1);
        } else {
          const wave = Math.exp(-5.4 * p) * Math.sin(p * Math.PI * 2.6);
          tm.block.position.y = 0.17 + tm.hoverLift - wave * 0.12;
          const sy = 1 - wave * 0.16;
          const sxz = 1 + wave * 0.055;
          tm.block.scale.set(sxz, sy, sxz);
        }
      } else {
        tm.block.position.y = 0.17 + tm.hoverLift;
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

    // Blind-box figurine animations + dynamic contact shadow scaling
    if (S) {
      const isMyActionTurn = this.inMatch && !S.over && Boolean(S.players[S.turn]?.human) && (S.phase === 'human' || S.phase === 'target');
      this.playerModels.forEach((pm, i) => {
        const p = S.players[i];
        pm.group.visible = !p.dead;
        if (p.dead) return;
        pm.group.position.lerp(pm.targetPos, Math.min(1, dt * 13));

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
          pm.hopT = Math.min(1, pm.hopT + dt * 4.8);
          const h = pm.hopT;
          const lift = Math.sin(h * Math.PI) * 1.08;
          pm.body.position.y = lift;
          const stretch = Math.sin(h * Math.PI) * 0.22 - Math.pow(Math.cos(h * Math.PI), 4) * 0.16;
          const sy = THREE.MathUtils.clamp(1 + stretch, 0.78, 1.24);
          const sxz = 1 / Math.sqrt(sy);
          pm.body.scale.set(sxz, sy, sxz);
          if (pm.shadow && !pm.isGhost) {
            pm.shadow.scale.setScalar(Math.max(0.45, 1 - lift * 0.35));
            pm.shadow.material.opacity = Math.max(0.2, 0.8 - lift * 0.42);
          }
          if (pm.armL && pm.armR && pm.legL && pm.legR) {
            const swing = Math.sin(h * Math.PI * 2) * 0.72;
            pm.armL.rotation.x = swing;
            pm.armR.rotation.x = -swing;
            pm.legL.rotation.x = -swing * 0.65;
            pm.legR.rotation.x = swing * 0.65;
          }
        } else {
          const idleBob = Math.sin(t * 3.1 + i * 1.3);
          pm.body.position.y = Math.abs(idleBob) * 0.065;
          const sy = 1 + idleBob * 0.032;
          const sxz = 1 / Math.sqrt(sy);
          pm.body.scale.set(sxz, sy, sxz);
          if (pm.shadow && !pm.isGhost) {
            pm.shadow.scale.setScalar(1 - Math.abs(idleBob) * 0.05);
            pm.shadow.material.opacity = 0.8;
          }
          if (pm.armL && pm.armR && pm.legL && pm.legR) {
            pm.armL.rotation.x = Math.sin(t * 2.5 + i) * 0.14;
            pm.armR.rotation.x = -Math.sin(t * 2.5 + i) * 0.14;
            pm.legL.rotation.x = 0;
            pm.legR.rotation.x = 0;
          }
        }

        const isActive = this.inMatch && !S.over && i === S.turn;
        pm.ptr.visible = isActive;
        pm.turnRing.visible = isActive;
        if (isActive) {
          pm.ptr.position.y = 1.92 + Math.sin(t * 6.5) * 0.14;
          pm.ptr.rotation.y += dt * 3.4;
          pm.turnRing.scale.setScalar(0.95 + Math.sin(t * 6) * 0.1);
        }

        pm.shieldRing.visible = this.inMatch && p.shields > 0;
        if (pm.shieldRing.visible) {
          pm.shieldRing.rotation.z += dt * 2.2;
          pm.shieldRing.position.y = 0.74 + Math.sin(t * 4) * 0.08;
        }
        pm.jailCage.visible = this.inMatch && p.jail > 0;
        if (pm.reactTimer > 0) {
          pm.reactTimer = Math.max(0, pm.reactTimer - dt);
        }
        if (pm.rig) {
          const expr = pm.reactTimer > 0 ? pm.reactExpr : (p.jail > 0 ? 'shock' : 'idle');
          pm.rig.setExpression(expr);
          pm.rig.tickLife(dt, t, i * 1.3, pm.hopT < 1);
        }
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
      if (pt.mesh.position.y < 0.36) {
        pt.mesh.position.y = 0.36;
        pt.vy = Math.abs(pt.vy) * 0.42;
        pt.vx *= 0.75; pt.vz *= 0.75;
      }
      pt.mesh.rotation.x += pt.rotX * dt;
      pt.mesh.rotation.y += pt.rotY * dt;
      const frac = pt.t / pt.dur;
      if (pt.mode === 'puff') {
        const sc = 0.55 + Math.sin(Math.min(1, frac * 1.2) * Math.PI * 0.5) * 1.15;
        pt.mesh.scale.setScalar(sc);
        if (pt.mesh.material && 'opacity' in pt.mesh.material) {
          pt.mesh.material.opacity = Math.max(0, (1 - frac) * 0.88);
        }
      } else {
        const fade = 1 - Math.max(0, (frac - 0.65) / 0.35);
        pt.mesh.scale.setScalar(Math.max(0.01, fade));
      }
    }

    // 3D Parabolic Energy Arcs
    for (let i = this.arcBolts.length - 1; i >= 0; i--) {
      const ab = this.arcBolts[i];
      ab.t += dt;
      const p = Math.min(1, ab.t / ab.dur);
      const x = THREE.MathUtils.lerp(ab.from.x, ab.to.x, p);
      const z = THREE.MathUtils.lerp(ab.from.z, ab.to.z, p);
      const y = THREE.MathUtils.lerp(ab.from.y, ab.to.y, p) + Math.sin(p * Math.PI) * ab.peak;
      ab.head.position.set(x, y, z);
      ab.head.scale.setScalar(0.85 + Math.sin(p * Math.PI) * 0.55);

      ab.trailAcc += dt;
      if (ab.trailAcc >= 0.025) {
        ab.trailAcc = 0;
        const tm = new THREE.Mesh(this.geoCube, new THREE.MeshBasicMaterial({ color: ab.colorHex, transparent: true, opacity: 0.78 }));
        tm.position.set(x, y, z);
        this.scene.add(tm);
        this.particles.push({
          mesh: tm, disposeMat: true, mode: 'puff',
          vx: (Math.random() - 0.5) * 0.4, vy: 0.25, vz: (Math.random() - 0.5) * 0.4,
          rotX: 4, rotY: 4, grav: 0.5, t: 0, dur: 0.28
        });
      }

      if (p >= 1) {
        this.spawnShockwave(new THREE.Vector3(ab.to.x, ab.to.y - 0.55, ab.to.z), ab.colorHex, 2.3);
        this.scene.remove(ab.head);
        ab.head.geometry.dispose();
        ab.mat.dispose();
        this.arcBolts.splice(i, 1);
      }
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

    // 3D Dice animation on the Porcelain Pedestal
    if (this.dice3D) {
      const restY = 0.96;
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
        const bounce = p < 0.68
          ? THREE.MathUtils.lerp(this.animDice.startY, restY, p / 0.68)
          : restY + Math.sin(((p - 0.68) / 0.32) * Math.PI) * 0.26;
        this.dice3D.position.y = Math.max(restY, bounce);
        if (p > 0.64) {
          if (!this.animDice.impactFired) {
            this.animDice.impactFired = true;
            this.burstDiceImpact();
          }
          const lp = (p - 0.64) / 0.36;
          const sq = 1 - Math.sin(lp * Math.PI) * 0.2;
          const sxz = 1 / Math.sqrt(sq);
          this.dice3D.scale.set(sxz, sq, sxz);
        } else {
          this.dice3D.scale.setScalar(THREE.MathUtils.lerp(1.22, 1.04, easeOut));
        }
        if (p >= 1) {
          this.animDice.landing = false;
          this.animDice.impactFired = false;
          this.dice3D.quaternion.copy(targetQ);
          this.dice3D.position.y = restY;
          this.dice3D.scale.set(1, 1, 1);
        }
      } else if (!this.inMatch) {
        this.dice3D.position.y = restY + 0.32 + Math.sin(t * 2.4) * 0.12;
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
        this.diceShadow.material.opacity = Math.max(0.18, 0.78 - lift * 0.18);
      }
    }

    // Responsive 3D Camera Framing + Screen Shake
    const aspect = Math.max(0.35, this.camera.aspect || 1);
    const portraitBlend = THREE.MathUtils.clamp((1.15 - aspect) / 0.65, 0, 1);

    if (!this.inMatch) {
      const sway = Math.sin(t * 0.35) * (1.4 - portraitBlend * 0.5);
      const distBoost = 1 + portraitBlend * 0.55;
      this.camTargetPos.set(sway + 1.8 * (1 - portraitBlend * 0.7), 5.2 + portraitBlend * 4.2, 17.2 * distBoost);
      this.camTargetLook.set(-1.2 * (1 - portraitBlend * 0.8), 2.1 - portraitBlend * 0.8, -3.2 + portraitBlend * 2.5);
      if (this.scene.fog) { this.scene.fog.near = 40; this.scene.fog.far = 124; }
    } else if (this.camMode === 0) {
      // Steeper tabletop pitch & tighter portrait framing so tiles fill the phone screen crisply!
      const elev = THREE.MathUtils.lerp(0.78, 0.94, portraitBlend);
      const rotSpan = THREE.MathUtils.lerp(6.45, 5.95, portraitBlend) + Math.abs(Math.sin(this.userYaw * 2)) * 0.92;
      const dist = this.getFitDistance(12, elev, rotSpan) * this.userZoom;
      const r = dist * Math.cos(elev);
      const y = dist * Math.sin(elev);
      this.camTargetPos.set(Math.sin(this.userYaw) * r, y, Math.cos(this.userYaw) * r);
      this.camTargetLook.set(0, 0.50 * (1 - portraitBlend * 0.8), THREE.MathUtils.lerp(1.0, 0.5, portraitBlend));
      if (this.scene.fog) {
        this.scene.fog.near = Math.max(38, dist + 18);
        this.scene.fog.far = this.scene.fog.near + 86;
      }
    } else if (this.camMode === 1 && S && this.playerModels[S.turn]) {
      const pos = this.playerModels[S.turn].group.position;
      const followScale = (1 + portraitBlend * 0.32) * this.userZoom;
      this.camTargetPos.set(pos.x * 0.85, 6.2 * followScale, pos.z + 7.4 * followScale);
      this.camTargetLook.set(pos.x, 0.65, pos.z);
      if (this.scene.fog) { this.scene.fog.near = 36; this.scene.fog.far = 110; }
    } else {
      const elev = THREE.MathUtils.lerp(1.21, 1.30, portraitBlend);
      const rotSpan = THREE.MathUtils.lerp(6.65, 6.1, portraitBlend) + Math.abs(Math.sin(this.userYaw * 2)) * 1.0;
      const dist = this.getFitDistance(14, elev, rotSpan) * this.userZoom;
      const r = dist * Math.cos(elev);
      const y = dist * Math.sin(elev);
      this.camTargetPos.set(Math.sin(this.userYaw) * r, y, Math.cos(this.userYaw) * r);
      this.camTargetLook.set(0, 0, 0.35 + portraitBlend * 0.35);
      if (this.scene.fog) {
        this.scene.fog.near = Math.max(40, dist + 18);
        this.scene.fog.far = this.scene.fog.near + 86;
      }
    }

    const shiftTarget = this.inMatch ? (this.viewInsets.bottom - this.viewInsets.top) * 0.5 : 0;
    if (Math.abs(shiftTarget - this.viewShift) > 0.5) {
      this.viewShift += (shiftTarget - this.viewShift) * Math.min(1, dt * 6);
      this.applyViewShift();
    }
    this.camera.position.lerp(this.camTargetPos, Math.min(1, dt * 6));
    if (Math.abs(this.fovPunch) > 0.01) {
      this.fovPunch *= Math.pow(0.008, dt);
      this.camera.fov = this.baseFov + this.fovPunch;
      this.camera.updateProjectionMatrix();
    } else if (this.camera.fov !== this.baseFov) {
      this.fovPunch = 0;
      this.camera.fov = this.baseFov;
      this.camera.updateProjectionMatrix();
    }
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
      this.renderer.render(this.scene, this.camera);
    } else if (this.composer) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }
}
