import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { buildCharacterMaterialByName } from './pbr.js';
import { createForcefieldMaterial } from './forcefield.js';
import { ClothSpringRig } from './cloth_rig.js';

export const HYBRID_MODEL_CONFIG = {
  void_serpent:   { id: 'void_serpent',   name: 'VOID SERPENT',   modelUrl: '/models/void_serpent.glb',   accent: 0x00f5d4 },
  iron_gorgon:    { id: 'iron_gorgon',    name: 'IRON GORGON',    modelUrl: '/models/iron_gorgon.glb',    accent: 0xffb703 },
  astral_stalker: { id: 'astral_stalker', name: 'ASTRAL STALKER', modelUrl: '/models/astral_stalker.glb', accent: 0xd946ef },
  magma_titan:    { id: 'magma_titan',    name: 'MAGMA TITAN',    modelUrl: '/models/magma_titan.glb',    accent: 0xff5400 },
  frost_mantis:   { id: 'frost_mantis',   name: 'FROST MANTIS',   modelUrl: '/models/frost_mantis.glb',   accent: 0x38bdf8 },
  rune_chimera:   { id: 'rune_chimera',   name: 'RUNE CHIMERA',   modelUrl: '/models/rune_chimera.glb',   accent: 0xf43f5e }
};
const HYBRID_ID_SET = new Set(Object.keys(HYBRID_MODEL_CONFIG));

export const CHARACTER_CONFIG = {
  doom: {
    id: 'doom',
    name: 'DOCTOR DOOM',
    shortName: 'DOOM',
    heightScale: 1.12,
    modelUrl: '/models/doctor_doom.glb',
    fallbackUrl: '/models/doctor_doom.fbx',
    accent: 0x27f584,
    accentHex: '#27f584',
    secondary: 0x94a3b8,
    emblem: 'D',
    maxHp: 160,
    maxShield: 100,
    moveSpeed: 13.0,
    dashSpeed: 36,
    dashCooldown: 4.5,
    primaryName: 'PLASMA',
    heavyName: 'BLAST',
    multiName: 'VOLLEY',
    shieldName: 'FORCE',
    dashName: 'THRUST',
    ultName: 'DOOMSDAY',
    primaryCd: 0.24,
    heavyCd: 4.0,
    multiCd: 5.5,
    shieldCd: 9.0,
    ultCd: 18.0
  },
  empress: {
    id: 'empress',
    name: 'EMPRESS REIGN',
    shortName: 'EMPRESS REIGN',
    modelUrl: '/models/sorceress.glb',
    fallbackUrl: '/models/sorceress.fbx',
    accent: 0xc77dff,
    accentHex: '#c77dff',
    secondary: 0xffd166,
    emblem: 'E',
    maxHp: 145,
    maxShield: 115,
    moveSpeed: 14.0,
    dashSpeed: 40,
    dashCooldown: 4.0,
    primaryName: 'SHARDS',
    heavyName: 'NOVA',
    multiName: 'BARRAGE',
    shieldName: 'AEGIS',
    dashName: 'BLINK',
    ultName: 'DOMINION',
    primaryCd: 0.22,
    heavyCd: 3.8,
    multiCd: 5.0,
    shieldCd: 8.5,
    ultCd: 17.5
  },
  iron_man: {
    id: 'iron_man',
    name: 'IRON MAN',
    shortName: 'IRON MAN',
    modelUrl: '/models/iron_man.glb',
    fallbackUrl: '/models/iron_man.glb',
    accent: 0xff3b30,
    accentHex: '#ff3b30',
    secondary: 0xffc83d,
    emblem: 'IM',
    maxHp: 155,
    maxShield: 120,
    moveSpeed: 14.2,
    dashSpeed: 42,
    dashCooldown: 3.8,
    primaryName: 'REPULSOR',
    heavyName: 'UNIBEAM',
    multiName: 'MISSILES',
    shieldName: 'NANO-SHLD',
    dashName: 'THRUST',
    ultName: 'HOUSE PARTY',
    primaryCd: 0.21,
    heavyCd: 3.6,
    multiCd: 4.8,
    shieldCd: 8.5,
    ultCd: 17.0
  }
};

const TARGET_HEIGHT = 2.45;
const TINY_SUBMESH_RE = /(chainlink|stud|eye|pupil|iris|lash|eyebrow|teeth|tongue|mouth|flame|wisp|smoke|vein|corner|clasp_ray|rivet|finger|thumb|cone\.\d+)/i;
const VFX_SUBMESH_RE = /(flame|wisp|smoke|vein|spell_)/i;
const FOOT_SUBMESH_RE = /(boot|shoe|heel|toe|sole|foot|ankle)/i;
const _tmpVert = new THREE.Vector3();

export class CharacterLibrary {
  constructor() {
    this.loader = new FBXLoader();
    this.gltfLoader = new GLTFLoader();
    this.templates = {};
    this.textureCache = {};
    this._auraRingGeo = new THREE.RingGeometry(0.75, 0.98, 28);
    this._shieldDomeGeo = new THREE.SphereGeometry(1.78, 28, 20);
  }

  async loadAll(onProgress) {
    const entries = [...Object.values(CHARACTER_CONFIG), ...Object.values(HYBRID_MODEL_CONFIG)];
    for (let i = 0; i < entries.length; i++) {
      const cfg = entries[i];
      if (onProgress) onProgress(`Loading ${cfg.name}...`, (i / entries.length) * 0.85 + 0.08);
      try {
        const gltf = await this.loadGLTF(cfg.modelUrl);
        const scene = gltf.scene;
        scene.animations = gltf.animations || [];
        this.templates[cfg.id] = this._normalizeModel(scene, cfg);
      } catch (glbErr) {
        console.warn(`GLB failed for ${cfg.id}, falling back to FBX:`, glbErr);
        try {
          const fbx = await this.loadFBX(cfg.fallbackUrl || cfg.modelUrl);
          this.templates[cfg.id] = this._normalizeModel(fbx, cfg);
        } catch (err) {
          console.warn(`Could not load model for ${cfg.id}, using fallback figure:`, err);
          this.templates[cfg.id] = this._createFallback(cfg);
        }
      }
    }
    if (onProgress) onProgress('Arena ready!', 1);
  }

  loadGLTF(url) {
    return new Promise((resolve, reject) => {
      this.gltfLoader.load(url, resolve, undefined, reject);
    });
  }

  loadFBX(url) {
    return new Promise((resolve, reject) => {
      this.loader.load(url, resolve, undefined, reject);
    });
  }

  _measureBodyBounds(root, onlyFeet = false) {
    root.updateMatrixWorld(true);
    const box = new THREE.Box3();
    let found = false;

    root.traverse(obj => {
      if (!obj.isMesh || !obj.geometry) return;
      const name = obj.name || '';
      if (VFX_SUBMESH_RE.test(name)) return;
      if (onlyFeet && !FOOT_SUBMESH_RE.test(name)) return;

      const posAttr = obj.geometry.attributes?.position;
      if (!posAttr || posAttr.count === 0) return;

      // Sample vertices using true skinning transform when SkinnedMesh
      const stride = Math.max(1, Math.floor(posAttr.count / 240));
      for (let i = 0; i < posAttr.count; i += stride) {
        if (obj.isSkinnedMesh && typeof obj.getVertexPosition === 'function') {
          obj.getVertexPosition(i, _tmpVert);
        } else {
          _tmpVert.fromBufferAttribute(posAttr, i);
        }
        _tmpVert.applyMatrix4(obj.matrixWorld);
        box.expandByPoint(_tmpVert);
        found = true;
      }
    });

    return found ? box : null;
  }

  _normalizeModel(fbx, cfg) {
    // Measure raw body bounds (ignoring hand flames/spell smoke VFX)
    const rawBox = this._measureBodyBounds(fbx, false) || new THREE.Box3().setFromObject(fbx);
    const size = new THREE.Vector3();
    rawBox.getSize(size);

    const scale = size.y > 0.001 ? (TARGET_HEIGHT * (cfg.heightScale || 1.0)) / size.y : 1;
    fbx.scale.setScalar(scale);

    // Compute center & true boot-sole minimum Y (preferring boot/shoe/foot meshes)
    const scaledBox = this._measureBodyBounds(fbx, false) || new THREE.Box3().setFromObject(fbx);
    const footBox = this._measureBodyBounds(fbx, true);
    const scaledCenter = new THREE.Vector3();
    scaledBox.getCenter(scaledCenter);
    const minY = footBox ? footBox.min.y : scaledBox.min.y;
    fbx.position.set(-scaledCenter.x, -minY + 0.03, -scaledCenter.z);

    // Deduplicate template materials by material key so sub-meshes share materials
    const tplMats = new Map();
    fbx.traverse(obj => {
      if (obj.isMesh) {
        const isTiny = TINY_SUBMESH_RE.test(obj.name || '');
        obj.castShadow = !isTiny;
        obj.receiveShadow = !isTiny;

        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        const enhanced = mats.map(m => {
          const key = (m?.name || obj.name || 'default').toLowerCase();
          if (!tplMats.has(key)) {
            const mat = buildCharacterMaterialByName(key, cfg.id, this.textureCache, false);
            mat.userData.matKey = key;
            mat.userData.baseEmissiveIntensity = mat.emissiveIntensity ?? 0;
            mat.userData.baseEmissiveHex = mat.emissive ? mat.emissive.getHex() : cfg.accent;
            tplMats.set(key, mat);
          }
          return tplMats.get(key);
        });
        obj.material = Array.isArray(obj.material) ? enhanced : enhanced[0];
      }
    });

    // Rotate 180° around Y so FBX models (+Z forward) align with Three.js (-Z forward / back to camera)
    const facingGroup = new THREE.Group();
    facingGroup.rotation.y = Math.PI;
    facingGroup.add(fbx);

    const wrapper = new THREE.Group();
    wrapper.add(facingGroup);

    // Pre-sample embedded animation frames once to find lowest animated boot Y
    // so knees/boots never sink below ground when the AnimationMixer plays!
    let baseY = 0;
    const animations = fbx.animations || [];
    if (animations.length > 0) {
      const clip = animations.find(a => /Idle$/i.test(a.name)) || animations.find(a => /Walk$/i.test(a.name)) || animations[0];
      if (clip && clip.duration > 0.05) {
      const probe = SkeletonUtils.clone(wrapper);
      const probeMixer = new THREE.AnimationMixer(probe);
      const probeAction = probeMixer.clipAction(clip);
      probeAction.play();

      let lowestY = Infinity;
      const samples = 5;
      for (let s = 0; s < samples; s++) {
        probeMixer.setTime((s / samples) * clip.duration);
        probe.updateMatrixWorld(true);
        const animFoot = this._measureBodyBounds(probe, true) || this._measureBodyBounds(probe, false);
        if (animFoot && animFoot.min.y < lowestY) lowestY = animFoot.min.y;
      }
      probeMixer.stopAllAction();
      if (isFinite(lowestY) && lowestY < 0.03) {
        baseY = 0.03 - lowestY;
      }
      }
    }

    return {
      root: wrapper,
      animations,
      baseY,
      isFBX: true
    };
  }

  _createFallback(cfg) {
    const g = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({
      color: cfg.id === 'doom' ? 0x195c38 : (cfg.id === 'iron_man' ? 0x991b1b : 0x672d9c),
      emissive: cfg.accent,
      emissiveIntensity: 0.16,
      roughness: 0.35,
      metalness: 0.6
    });
    mat.userData.matKey = 'fallback';
    mat.userData.baseEmissiveIntensity = 0.16;
    mat.userData.baseEmissiveHex = cfg.accent;
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.42, 1.0, 8, 12), mat);
    body.position.y = 1.1;
    body.castShadow = true;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 12), mat);
    head.position.y = 2.05;
    head.castShadow = true;
    g.add(body, head);
    return { root: g, animations: [], isFBX: false };
  }

  spawnInstance(charId, { isClone = false, tint = null } = {}) {
    const cfg = CHARACTER_CONFIG[charId] || HYBRID_MODEL_CONFIG[charId];
    const tpl = this.templates[charId];
    const root = new THREE.Group();

    const modelClone = tpl.isFBX
      ? SkeletonUtils.clone(tpl.root)
      : tpl.root.clone(true);

    // Deduplicated per-fighter materials (AI clones use lighter MeshStandardMaterial tier)
    const instMatMap = new Map();
    const tintColor = tint !== null ? new THREE.Color(tint) : null;

    const getInstanceMat = (srcMat) => {
      if (!srcMat) return srcMat;
      if (instMatMap.has(srcMat)) return instMatMap.get(srcMat);

      let mat;
      if (isClone && srcMat.userData?.matKey && srcMat.userData.matKey !== 'fallback') {
        mat = buildCharacterMaterialByName(srcMat.userData.matKey, charId, this.textureCache, true);
        mat.userData.baseEmissiveIntensity = mat.emissiveIntensity ?? 0;
        mat.userData.baseEmissiveHex = mat.emissive ? mat.emissive.getHex() : cfg.accent;
      } else {
        mat = srcMat.clone();
        mat.userData = { ...srcMat.userData };
      }

      if (isClone && tintColor) {
        if (mat.color) mat.color.lerp(tintColor, 0.35);
        if (mat.emissive && (mat.userData.baseEmissiveIntensity ?? 0) < 0.5) {
          mat.emissive.setHex(tint);
          mat.emissiveIntensity = 0.16;
          mat.userData.baseEmissiveHex = tint;
          mat.userData.baseEmissiveIntensity = 0.16;
        }
      }
      instMatMap.set(srcMat, mat);
      return mat;
    };

    modelClone.traverse(obj => {
      if (obj.isMesh && obj.material) {
        if (Array.isArray(obj.material)) {
          obj.material = obj.material.map(getInstanceMat);
        } else {
          obj.material = getInstanceMat(obj.material);
        }
      }
    });

    const baseY = tpl.baseY || 0;
    modelClone.position.y = baseY;
    const materials = Array.from(instMatMap.values());
    root.add(modelClone);

    const ringColor = tint !== null ? tint : cfg.accent;
    const ringMat = new THREE.MeshBasicMaterial({
      color: ringColor,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: isClone ? 0.45 : 0.78
    });
    const ring = new THREE.Mesh(this._auraRingGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.06;
    root.add(ring);

    const shieldMat = createForcefieldMaterial(
      cfg.id === 'doom' ? 0x27f584 : (cfg.id === 'iron_man' ? 0x38e8ff : 0xc77dff),
      cfg.id === 'doom' ? 0xffd166 : (cfg.id === 'iron_man' ? 0xffc83d : 0xffe066),
      0.86
    );
    const extraMats = [ringMat, shieldMat];
    const shieldDome = new THREE.Mesh(this._shieldDomeGeo, shieldMat);
    shieldDome.position.y = 1.25;
    shieldDome.visible = false;
    shieldDome.renderOrder = 4;
    root.add(shieldDome);

    // Iron Man repulsor thruster jet cones (attached directly to Foot_L, Foot_R & Chest bones when rigged!)
    let thrusters = null;
    let thrusterNodes = null;
    if (cfg.id === 'iron_man') {
      const jetMat = new THREE.MeshBasicMaterial({
        color: 0x38e8ff,
        transparent: true,
        opacity: 0.88,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide
      });
      const coreMat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide
      });
      const bootGeo = new THREE.ConeGeometry(0.11, 0.95, 10, 1, true);
      bootGeo.translate(0, 0.475, 0); // base at y=0, tip at y=+0.95
      const backGeo = new THREE.ConeGeometry(0.08, 0.65, 8, 1, true);
      backGeo.translate(0, 0.325, 0); // base at y=0, tip at y=+0.65

      const footL = modelClone.getObjectByName('Foot_L');
      const footR = modelClone.getObjectByName('Foot_R');
      const chest = modelClone.getObjectByName('Chest');

      if (footL && footR && chest) {
        thrusterNodes = [];
        for (const foot of [footL, footR]) {
          // Foot local +Z points downward out the boot sole; local +Y points toward toes.
          const g = new THREE.Group();
          g.position.set(0, -0.02, 0.14);
          g.rotation.x = Math.PI * 0.5; // local +Y plume shoots straight along Foot +Z (downward)
          const bOuter = new THREE.Mesh(bootGeo, jetMat);
          const bCore = new THREE.Mesh(bootGeo, coreMat);
          bCore.scale.set(0.55, 0.72, 0.55);
          g.add(bOuter, bCore);
          g.visible = false;
          foot.add(g);
          thrusterNodes.push(g);
        }
        for (const sx of [-1, 1]) {
          // Chest rest pose at [0, 1.56, 0], basis I (+Z forward, -Z back).
          const g = new THREE.Group();
          g.position.set(sx * 0.21, 0.16, -0.24);
          g.rotation.x = -Math.PI * 0.62; // local +Y plume shoots backward-down (-Z, -Y)
          const bk = new THREE.Mesh(backGeo, jetMat);
          g.add(bk);
          g.visible = false;
          chest.add(g);
          thrusterNodes.push(g);
        }
      } else {
        thrusters = new THREE.Group();
        const fBootGeo = new THREE.ConeGeometry(0.11, 0.95, 10, 1, true);
        fBootGeo.rotateX(Math.PI);
        const fBackGeo = new THREE.ConeGeometry(0.08, 0.65, 8, 1, true);
        fBackGeo.rotateX(Math.PI * 0.62);
        for (const sx of [-1, 1]) {
          const bOuter = new THREE.Mesh(fBootGeo, jetMat);
          bOuter.position.set(sx * 0.21, -0.45, 0.04);
          const bCore = new THREE.Mesh(fBootGeo, coreMat);
          bCore.scale.set(0.55, 0.72, 0.55);
          bCore.position.set(sx * 0.21, -0.32, 0.04);
          const bk = new THREE.Mesh(fBackGeo, jetMat);
          bk.position.set(sx * 0.21, 1.72, -0.48);
          thrusters.add(bOuter, bCore, bk);
        }
        thrusters.visible = false;
        root.add(thrusters);
      }
      extraMats.push(jetMat, coreMat);
    }

    let mixer = null;
    let action = null;
    const actions = {};
    if (tpl.animations && tpl.animations.length > 0) {
      mixer = new THREE.AnimationMixer(modelClone);
      for (let i = 0; i < tpl.animations.length; i++) {
        const clip = tpl.animations[i];
        if (!clip || clip.duration <= 0.05) continue;
        // Strip legacy prefixes like "Doom_Armature|Doom_Idle" -> "Idle"
        const cleanName = clip.name.split('|').pop().replace(/^(Doom|Sorceress)_/, '');
        const act = mixer.clipAction(clip);
        actions[cleanName] = act;
        actions[clip.name] = act;
      }
      // Start smoothly on Idle clip
      action = actions.Idle || actions[tpl.animations[0].name] || null;
      if (action) action.play();
    }

    const clothRig = HYBRID_ID_SET.has(charId) ? new ClothSpringRig(modelClone, charId) : null;

    return {
      root,
      model: modelClone,
      baseY,
      materials,
      extraMaterials: extraMats,
      ring,
      shieldDome,
      thrusters,
      thrusterNodes,
      clothRig,
      mixer,
      action,
      actions,
      currentAnim: action ? 'Idle' : '',
      actionLockTimer: 0
    };
  }

  /**
   * Smoothly cross-fades between locomotion (Idle/Walk/Run/Jump/Fly_Hover)
   * and one-shot combat animations (Attack_Primary/Attack_Heavy/Attack_Ult).
   */
  playAnim(inst, name, { loop = true, fade = 0.18, speed = 1.0, force = false } = {}) {
    if (!inst || !inst.mixer || !inst.actions) return false;
    const next = inst.actions[name];
    if (!next) return false;
    if (!force && inst.currentAnim === name && loop) {
      next.timeScale = speed;
      return true;
    }

    const prev = inst.action;
    next.enabled = true;
    next.timeScale = speed;
    next.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
    next.clampWhenFinished = !loop;

    if (prev && prev !== next) {
      next.reset();
      next.crossFadeFrom(prev, fade, false);
      next.play();
    } else {
      next.reset();
      next.fadeIn(fade);
      next.play();
    }

    inst.action = next;
    inst.currentAnim = name;
    if (!loop) {
      inst.actionLockTimer = Math.max(0.18, (next.getClip().duration / Math.max(0.25, speed)) * 0.88);
    }
    return true;
  }

  disposeInstance(inst) {
    if (!inst) return;
    if (inst.mixer) inst.mixer.stopAllAction();
    if (inst.materials) {
      for (let i = 0; i < inst.materials.length; i++) inst.materials[i].dispose();
    }
    if (inst.extraMaterials) {
      for (let i = 0; i < inst.extraMaterials.length; i++) inst.extraMaterials[i].dispose();
    }
  }
}
