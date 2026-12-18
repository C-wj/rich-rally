import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';

/**
 * Production-ready external GLB/glTF + Draco + Skeletal Animation pipeline.
 * Reads `/models/manifest.json` so there are zero 404 errors when optional models
 * are not yet supplied. Drop Blender / Tripo / Meshy / Hunyuan3D `.glb` files into
 * `client/public/models/` and list them in `manifest.json` to hot-swap procedural assets.
 */
export class ModelPipeline {
  constructor(baseUrl = './models/') {
    this.baseUrl = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
    this.cache = new Map();
    this.manifest = null;
    this.mixers = new Set();

    this.loader = new GLTFLoader();
    try {
      const draco = new DRACOLoader();
      draco.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.7/');
      draco.setDecoderConfig({ type: 'js' });
      this.loader.setDRACOLoader(draco);
    } catch {
      // Non-Draco GLBs still work seamlessly
    }
  }

  async loadManifest(onUpdated) {
    try {
      const res = await fetch(`${this.baseUrl}manifest.json`, { cache: 'no-cache' });
      if (!res.ok) return false;
      const manifest = await res.json();
      this.manifest = manifest;

      const jobs = [];
      const queue = (key, entry) => {
        if (!entry) return;
        const cfg = typeof entry === 'string' ? { file: entry } : entry;
        if (!cfg.file) return;
        jobs.push(this.preload(key, cfg));
      };

      if (Array.isArray(manifest.heroes)) {
        manifest.heroes.forEach((entry, idx) => queue(`hero_${idx}`, entry));
      }
      if (manifest.buildings && typeof manifest.buildings === 'object') {
        Object.entries(manifest.buildings).forEach(([lvl, entry]) => queue(`bldg_${lvl}`, entry));
      }
      if (manifest.landmarks && typeof manifest.landmarks === 'object') {
        Object.entries(manifest.landmarks).forEach(([kind, entry]) => queue(`landmark_${kind}`, entry));
      }
      if (manifest.dice) {
        queue('dice', manifest.dice);
      }

      if (!jobs.length) return false;
      const results = await Promise.allSettled(jobs);
      const anyLoaded = results.some(r => r.status === 'fulfilled' && r.value);
      if (anyLoaded && typeof onUpdated === 'function') onUpdated();
      return anyLoaded;
    } catch {
      return false;
    }
  }

  async preload(key, cfg) {
    const url = cfg.file.startsWith('http') || cfg.file.startsWith('/')
      ? cfg.file
      : `${this.baseUrl}${cfg.file}`;
    try {
      const gltf = await this.loader.loadAsync(url);
      gltf.scene?.traverse(obj => {
        if (obj.geometry) obj.geometry.userData = { ...obj.geometry.userData, shared: true };
        const mats = Array.isArray(obj.material) ? obj.material : (obj.material ? [obj.material] : []);
        mats.forEach(mat => {
          if (mat?.map) mat.map.userData = { ...mat.map.userData, shared: true };
          if (mat?.emissiveMap) mat.emissiveMap.userData = { ...mat.emissiveMap.userData, shared: true };
        });
      });
      this.cache.set(key, { gltf, cfg });
      return true;
    } catch (err) {
      console.warn(`[ModelPipeline] Skipped ${key} (${url}):`, err?.message || err);
      return false;
    }
  }

  has(key) {
    return this.cache.has(key);
  }

  /**
   * Instantiate a normalized, ground-aligned clone of a loaded GLB asset.
   * Automatically centers X/Z, sits the lowest vertex flush on y=0, and scales to targetHeight.
   */
  instantiate(key, { targetHeight = 1.25, castShadow = true, receiveShadow = true } = {}) {
    const record = this.cache.get(key);
    if (!record) return null;

    const { gltf, cfg } = record;
    const cloned = SkeletonUtils.clone(gltf.scene);

    cloned.traverse(obj => {
      if (!obj.isMesh) return;
      obj.castShadow = castShadow;
      obj.receiveShadow = receiveShadow;
      if (obj.material) {
        obj.material = Array.isArray(obj.material)
          ? obj.material.map(m => m.clone())
          : obj.material.clone();
      }
    });

    // Normalize bounding box to targetHeight & align feet/base to y = 0
    const box = new THREE.Box3().setFromObject(cloned);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    const desiredH = Number(cfg.height) || targetHeight;
    const maxDim = Math.max(0.001, size.y || Math.max(size.x, size.z));
    const scale = desiredH / maxDim;

    const wrapper = new THREE.Group();
    cloned.scale.setScalar(scale);
    cloned.position.set(
      -center.x * scale,
      -box.min.y * scale + (Number(cfg.offsetY) || 0),
      -center.z * scale
    );
    if (cfg.rotationY) cloned.rotation.y = Number(cfg.rotationY);
    wrapper.add(cloned);

    // Optional skeletal / keyframe AnimationMixer
    let mixer = null;
    const actions = {};
    if (Array.isArray(gltf.animations) && gltf.animations.length > 0) {
      mixer = new THREE.AnimationMixer(cloned);
      this.mixers.add(mixer);
      gltf.animations.forEach(clip => {
        const name = clip.name.toLowerCase();
        const act = mixer.clipAction(clip);
        if (!actions.idle && /idle|stand|breathe|wait/.test(name)) actions.idle = act;
        else if (!actions.hop && /jump|hop|run|walk|move/.test(name)) actions.hop = act;
        else if (!actions.win && /win|cheer|dance|happy|victory/.test(name)) actions.win = act;
        actions[name] = act;
      });
      if (!actions.idle) actions.idle = mixer.clipAction(gltf.animations[0]);
      actions.idle.play();
    }

    const play = (clipKey, once = false) => {
      if (!mixer || !actions[clipKey]) return;
      const next = actions[clipKey];
      Object.values(actions).forEach(a => {
        if (a !== next) a.fadeOut(0.14);
      });
      next.reset();
      if (once) {
        next.setLoop(THREE.LoopOnce, 1);
        next.clampWhenFinished = false;
      } else {
        next.setLoop(THREE.LoopRepeat, Infinity);
      }
      next.fadeIn(0.14).play();
    };

    const dispose = () => {
      if (mixer) {
        mixer.stopAllAction();
        this.mixers.delete(mixer);
      }
    };

    return { root: wrapper, mixer, actions, play, dispose };
  }

  update(dt) {
    this.mixers.forEach(m => m.update(dt));
  }
}
