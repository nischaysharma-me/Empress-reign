import * as THREE from 'three';
import { createVoidDomeMaterial } from './forcefield.js';
import { QUALITY } from './quality.js';

export const SIGNATURE_POWERS = {
  empress: [
    { key: '1', id: 'dimension', name: 'DIMENSION', cd: 12 },
    { key: '2', id: 'fly',       name: 'FLY',       cd: 10 },
    { key: '3', id: 'golems',    name: 'GOLEMS',    cd: 16 },
    { key: '4', id: 'fireballs', name: 'FIREBALL',  cd: 5.5 },
    { key: '5', id: 'revive',    name: 'REVIVE',    cd: 0, passive: true }
  ],
  doom: [
    { key: '1', id: 'void',      name: 'VOID',      cd: 20 },
    { key: '2', id: 'swap',      name: 'SWAP',      cd: 8 },
    { key: '3', id: 'fireballs', name: 'FIREBALL',  cd: 5 },
    { key: '4', id: 'clone',     name: 'CLONE',     cd: 18 },
    { key: '5', id: 'infshield', name: 'INF SHLD',  cd: 18 }
  ],
  iron_man: [
    { key: '1', id: 'unibeam',    name: 'UNIBEAM',   cd: 9 },
    { key: '2', id: 'fly',        name: 'FLIGHT',    cd: 8 },
    { key: '3', id: 'missiles',   name: 'MISSILES',  cd: 6 },
    { key: '4', id: 'overdrive',  name: 'OVERDRIVE', cd: 14 },
    { key: '5', id: 'nanoshield', name: 'NANO SHLD', cd: 16 }
  ],
  void_serpent: [
    { key: '1', id: 'venom',   name: 'VENOM',   cd: 7 },
    { key: '2', id: 'slither', name: 'SLITHER', cd: 6 },
    { key: '3', id: 'coil',    name: 'COIL',    cd: 10 },
    { key: '4', id: 'fang',    name: 'FANG',    cd: 5.5 },
    { key: '5', id: 'ward',    name: 'WARD',    cd: 14 }
  ],
  iron_gorgon: [
    { key: '1', id: 'slam',   name: 'SLAM',   cd: 8 },
    { key: '2', id: 'charge', name: 'CHARGE', cd: 7 },
    { key: '3', id: 'cannon', name: 'CANNON', cd: 6.5 },
    { key: '4', id: 'roar',   name: 'ROAR',   cd: 11 },
    { key: '5', id: 'aegis',  name: 'AEGIS',  cd: 14 }
  ],
  astral_stalker: [
    { key: '1', id: 'blink',  name: 'BLINK',  cd: 6 },
    { key: '2', id: 'phase',  name: 'PHASE',  cd: 7 },
    { key: '3', id: 'shards', name: 'SHARDS', cd: 5.5 },
    { key: '4', id: 'slash',  name: 'SLASH',  cd: 6 },
    { key: '5', id: 'ward',   name: 'WARD',   cd: 14 }
  ],
  magma_titan: [
    { key: '1', id: 'erupt',  name: 'ERUPT',  cd: 9 },
    { key: '2', id: 'leap',   name: 'LEAP',   cd: 7 },
    { key: '3', id: 'meteor', name: 'METEOR', cd: 6.5 },
    { key: '4', id: 'quake',  name: 'QUAKE',  cd: 10 },
    { key: '5', id: 'armor',  name: 'ARMOR',  cd: 14 }
  ],
  frost_mantis: [
    { key: '1', id: 'frost',  name: 'FROST',  cd: 8 },
    { key: '2', id: 'glide',  name: 'GLIDE',  cd: 8 },
    { key: '3', id: 'scythe', name: 'SCYTHE', cd: 5.5 },
    { key: '4', id: 'shard',  name: 'SHARD',  cd: 5.5 },
    { key: '5', id: 'ward',   name: 'WARD',   cd: 14 }
  ],
  rune_chimera: [
    { key: '1', id: 'flare',  name: 'FLARE',  cd: 8 },
    { key: '2', id: 'pounce', name: 'POUNCE', cd: 7 },
    { key: '3', id: 'sting',  name: 'STING',  cd: 7 },
    { key: '4', id: 'rune',   name: 'RUNE',   cd: 10 },
    { key: '5', id: 'ward',   name: 'WARD',   cd: 14 }
  ]
};

const MAX_VOIDS = 3;
const MAX_GOLEMS = 12;
const MAX_CLONES = 12;

const _zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
const _mat = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _scale = new THREE.Vector3();
const _tmpDir = new THREE.Vector3();
const _barQuat = new THREE.Quaternion();
const _barPos = new THREE.Vector3();
const _barOff = new THREE.Vector3();
const _flatQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));

function createOrbitParticleMaterial(colorA, colorB) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uFade: { value: 1.0 },
      uColorA: { value: new THREE.Color(colorA) },
      uColorB: { value: new THREE.Color(colorB) }
    },
    vertexShader: /* glsl */ `
      attribute vec3 aSeed;
      uniform float uTime;
      varying float vMix;
      varying float vPulse;
      void main() {
        float t = uTime * aSeed.y + aSeed.x;
        vMix = fract(aSeed.x * 0.37);
        vPulse = 0.65 + 0.35 * sin(t * 3.2);
        float r = length(position.xz) * (0.82 + 0.18 * sin(t * 1.7));
        float ang = atan(position.z, position.x) + t * 0.95;
        float y = position.y + sin(t * 2.1 + aSeed.x) * 0.35;
        vec4 mvPos = modelViewMatrix * vec4(cos(ang) * r, y, sin(ang) * r, 1.0);
        gl_Position = projectionMatrix * mvPos;
        gl_PointSize = aSeed.z * (15.0 / max(1.5, -mvPos.z));
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uFade;
      uniform vec3 uColorA;
      uniform vec3 uColorB;
      varying float vMix;
      varying float vPulse;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        if (d > 0.5) discard;
        float core = smoothstep(0.24, 0.0, d);
        float halo = smoothstep(0.5, 0.04, d);
        vec3 col = mix(mix(uColorA, uColorB, vMix), vec3(1.0), core * 0.65);
        gl_FragColor = vec4(col * 1.3, halo * vPulse * uFade * 0.85);
      }
    `
  });
}

function makeInst(geo, mat, count) {
  const inst = new THREE.InstancedMesh(geo, mat, count);
  inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  inst.frustumCulled = false;
  inst.castShadow = false;
  inst.receiveShadow = false;
  for (let i = 0; i < count; i++) inst.setMatrixAt(i, _zeroMat);
  inst.instanceMatrix.needsUpdate = true;
  return inst;
}

/**
 * Manages signature powers with 100% GPU instancing & zero-alloc pooling:
 *  - Pre-pooled Null-Void Domes (zero mid-match shader compile/dispose!)
 *  - GPU-Instanced Stone Monsters / Golems (9 draw calls total for up to 12 golems!)
 *  - GPU-Instanced Doom Clones (10 draw calls total for up to 12 clones; NEVER counted as players!)
 *  - Mirror Dimension prism crown & Royal Flight halo
 */
export class PowersManager {
  constructor(scene) {
    this.scene = scene;
    this.voids = [];    // Active view of pooled void slots
    this.golems = [];   // Active golem objects (rendered via InstancedMesh!)
    this.clones = [];   // Active clone objects (rendered via InstancedMesh, NEVER counted as players!)
    this.dimensionTimer = 0;
    this.dimensionOwner = null;

    this._initVoidPool();
    this._initDimensionAndFlight();
    this._initGolemInstances();
    this._initCloneInstances();
  }

  _initVoidPool() {
    this._voidShellGeo = new THREE.SphereGeometry(1, 24, 16);
    this._voidRingGeo = new THREE.RingGeometry(0.92, 1.0, 40);
    this._voidCoreGeo = new THREE.SphereGeometry(0.72, 16, 12);
    this._voidAccGeo = new THREE.TorusGeometry(1.32, 0.065, 8, 28);

    this._voidCorePbrMat = new THREE.MeshStandardMaterial({
      color: 0x05030a,
      emissive: 0x10b981,
      emissiveIntensity: 0.72,
      metalness: 0.92,
      roughness: 0.1
    });
    this._voidAccPbrMat1 = new THREE.MeshStandardMaterial({
      color: 0x27f584,
      emissive: 0x27f584,
      emissiveIntensity: 1.4,
      metalness: 0.85,
      roughness: 0.2
    });
    this._voidAccPbrMat2 = new THREE.MeshStandardMaterial({
      color: 0xa855f7,
      emissive: 0x9333ea,
      emissiveIntensity: 1.3,
      metalness: 0.85,
      roughness: 0.2
    });

    const voidPCount = QUALITY.id === 'low' ? 36 : 64;
    this._voidParticleGeo = new THREE.BufferGeometry();
    {
      const pos = new Float32Array(voidPCount * 3);
      const seed = new Float32Array(voidPCount * 3);
      for (let i = 0; i < voidPCount; i++) {
        const a = Math.random() * Math.PI * 2;
        const r = 0.22 + Math.random() * 0.72;
        pos[i * 3] = Math.cos(a) * r;
        pos[i * 3 + 1] = 0.08 + Math.random() * 0.62;
        pos[i * 3 + 2] = Math.sin(a) * r;
        seed[i * 3] = Math.random() * Math.PI * 2;
        seed[i * 3 + 1] = 0.7 + Math.random() * 1.4;
        seed[i * 3 + 2] = 6.5 + Math.random() * 8.0;
      }
      this._voidParticleGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      this._voidParticleGeo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3));
    }

    // Pre-allocate ALL Void dome slots once (zero runtime shader compile!)
    this._voidPool = [];
    for (let i = 0; i < MAX_VOIDS; i++) {
      const group = new THREE.Group();
      group.visible = false;

      const shellMat = createVoidDomeMaterial();
      const shell = new THREE.Mesh(this._voidShellGeo, shellMat);
      shell.renderOrder = 3;

      const ringMat = new THREE.MeshBasicMaterial({
        color: 0x27f584,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      const ring = new THREE.Mesh(this._voidRingGeo, ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.14;

      const core = new THREE.Mesh(this._voidCoreGeo, this._voidCorePbrMat);
      core.position.y = 1.45;
      const accRing1 = new THREE.Mesh(this._voidAccGeo, this._voidAccPbrMat1);
      accRing1.position.y = 1.45;
      accRing1.rotation.x = Math.PI * 0.42;
      const accRing2 = new THREE.Mesh(this._voidAccGeo, this._voidAccPbrMat2);
      accRing2.position.y = 1.45;
      accRing2.rotation.x = -Math.PI * 0.35;

      const particlesMat = createOrbitParticleMaterial(0x27f584, 0xa855f7);
      const particles = new THREE.Points(this._voidParticleGeo, particlesMat);
      particles.frustumCulled = false;

      group.add(shell, ring, core, accRing1, accRing2, particles);
      this.scene.add(group);
      this._voidPool.push({
        group, shell, ring, core, accRing1, accRing2, particles,
        shellMat, ringMat, particlesMat,
        active: false, owner: null, x: 0, z: 0, radius: 9.5, life: 0, maxLife: 6.5
      });
    }
    this._voidCursor = 0;
  }

  _initDimensionAndFlight() {
    this.dimAuraGroup = new THREE.Group();
    this.dimAuraGroup.visible = false;
    this._dimPrismMat = new THREE.MeshStandardMaterial({
      color: 0xf5d0fe,
      emissive: 0xc026d3,
      emissiveIntensity: 0.95,
      metalness: 0.92,
      roughness: 0.08,
      transparent: true,
      opacity: 0.85
    });
    const prismGeo = new THREE.OctahedronGeometry(0.24, 0);
    this._dimPrisms = [];
    const prismCount = QUALITY.id === 'low' ? 5 : 7;
    for (let i = 0; i < prismCount; i++) {
      const m = new THREE.Mesh(prismGeo, this._dimPrismMat);
      m.scale.set(0.65, 1.8, 0.25);
      this.dimAuraGroup.add(m);
      this._dimPrisms.push(m);
    }
    const dimPCount = QUALITY.id === 'low' ? 32 : 64;
    const dimPGeo = new THREE.BufferGeometry();
    {
      const pos = new Float32Array(dimPCount * 3);
      const seed = new Float32Array(dimPCount * 3);
      for (let i = 0; i < dimPCount; i++) {
        const a = Math.random() * Math.PI * 2;
        const r = 0.8 + Math.random() * 2.1;
        pos[i * 3] = Math.cos(a) * r;
        pos[i * 3 + 1] = 0.2 + Math.random() * 2.4;
        pos[i * 3 + 2] = Math.sin(a) * r;
        seed[i * 3] = Math.random() * Math.PI * 2;
        seed[i * 3 + 1] = 0.8 + Math.random() * 1.5;
        seed[i * 3 + 2] = 6.0 + Math.random() * 8.0;
      }
      dimPGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      dimPGeo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3));
    }
    this._dimParticlesMat = createOrbitParticleMaterial(0xe0aaff, 0x38bdf8);
    const dimPts = new THREE.Points(dimPGeo, this._dimParticlesMat);
    dimPts.frustumCulled = false;
    this.dimAuraGroup.add(dimPts);
    this.scene.add(this.dimAuraGroup);

    this.flightHalo = new THREE.Group();
    const outerRing = new THREE.Mesh(
      new THREE.TorusGeometry(1.35, 0.06, 6, 26),
      new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    outerRing.rotation.x = Math.PI / 2;
    const innerRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.85, 0.08, 6, 20),
      new THREE.MeshBasicMaterial({ color: 0xc77dff, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    innerRing.rotation.x = Math.PI / 2;
    this.flightHalo.add(outerRing, innerRing);
    this.flightHalo.visible = false;
    this.scene.add(this.flightHalo);

    this._baseFogColor = null;
    this._baseBgColor = null;
    this._dimFogColor = new THREE.Color(0x280d45);
    this._dimBgColor = new THREE.Color(0x1b0630);
  }

  _initGolemInstances() {
    // 100% GPU-Instanced Stone Monsters (only 9 draw calls TOTAL for all 12 golems!)
    const stoneMat = new THREE.MeshLambertMaterial({ color: 0x525d70 });
    const stoneDarkMat = new THREE.MeshLambertMaterial({ color: 0x2d3340 });
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0xd8b4fe });
    const hpBgMat = new THREE.MeshBasicMaterial({ color: 0x0b0f18, side: THREE.DoubleSide });
    const hpFillMat = new THREE.MeshBasicMaterial({ color: 0xc77dff, side: THREE.DoubleSide });

    this._gTorsoInst = makeInst(new THREE.DodecahedronGeometry(0.85, 0), stoneMat, MAX_GOLEMS);
    this._gHeadInst  = makeInst(new THREE.DodecahedronGeometry(0.45, 0), stoneDarkMat, MAX_GOLEMS);
    this._gEyeLInst  = makeInst(new THREE.SphereGeometry(0.09, 6, 6), eyeMat, MAX_GOLEMS);
    this._gEyeRInst  = makeInst(new THREE.SphereGeometry(0.09, 6, 6), eyeMat, MAX_GOLEMS);
    this._gArmLInst  = makeInst(new THREE.BoxGeometry(0.48, 1.25, 0.48), stoneDarkMat, MAX_GOLEMS);
    this._gArmRInst  = makeInst(new THREE.BoxGeometry(0.48, 1.25, 0.48), stoneDarkMat, MAX_GOLEMS);
    this._gLegLInst  = makeInst(new THREE.BoxGeometry(0.44, 1.02, 0.44), stoneMat, MAX_GOLEMS);
    this._gLegRInst  = makeInst(new THREE.BoxGeometry(0.44, 1.02, 0.44), stoneMat, MAX_GOLEMS);
    this._gHpBgInst  = makeInst(new THREE.PlaneGeometry(1.5, 0.18), hpBgMat, MAX_GOLEMS);
    this._gHpFillInst = makeInst(new THREE.PlaneGeometry(1.4, 0.10), hpFillMat, MAX_GOLEMS);

    this._golemInstList = [
      this._gTorsoInst, this._gHeadInst, this._gEyeLInst, this._gEyeRInst,
      this._gArmLInst, this._gArmRInst, this._gLegLInst, this._gLegRInst,
      this._gHpBgInst, this._gHpFillInst
    ];
    for (let i = 0; i < this._golemInstList.length; i++) this.scene.add(this._golemInstList[i]);
    this._golemDirty = false;
  }

  _initCloneInstances() {
    // 100% GPU-Instanced Doombot Clones (zero SkeletonUtils.clone, zero material clones, NEVER counted as players!)
    const armorMat = new THREE.MeshStandardMaterial({
      color: 0x64748b, emissive: 0x052e1c, emissiveIntensity: 0.45, metalness: 0.85, roughness: 0.28
    });
    const cloakMat = new THREE.MeshStandardMaterial({
      color: 0x0d5c35, emissive: 0x00ffaa, emissiveIntensity: 0.22, metalness: 0.15, roughness: 0.65,
      side: THREE.DoubleSide
    });
    const visorMat = new THREE.MeshBasicMaterial({ color: 0x27f584 });
    const auraMat = new THREE.MeshBasicMaterial({
      color: 0x00ffaa, side: THREE.DoubleSide, transparent: true, opacity: 0.68, depthWrite: false
    });
    const hpBgMat = new THREE.MeshBasicMaterial({ color: 0x0b0f18, side: THREE.DoubleSide });
    const hpFillMat = new THREE.MeshBasicMaterial({ color: 0x00ffaa, side: THREE.DoubleSide });

    this._cTorsoInst = makeInst(new THREE.BoxGeometry(0.76, 0.92, 0.44), cloakMat, MAX_CLONES);
    this._cCapeInst  = makeInst(new THREE.PlaneGeometry(0.96, 1.55), cloakMat, MAX_CLONES);
    this._cHeadInst  = makeInst(new THREE.ConeGeometry(0.32, 0.62, 6), armorMat, MAX_CLONES);
    this._cVisorInst = makeInst(new THREE.BoxGeometry(0.34, 0.08, 0.12), visorMat, MAX_CLONES);
    this._cPaulLInst = makeInst(new THREE.SphereGeometry(0.24, 8, 6), armorMat, MAX_CLONES);
    this._cPaulRInst = makeInst(new THREE.SphereGeometry(0.24, 8, 6), armorMat, MAX_CLONES);
    this._cArmLInst  = makeInst(new THREE.CylinderGeometry(0.11, 0.09, 0.78, 6), armorMat, MAX_CLONES);
    this._cArmRInst  = makeInst(new THREE.CylinderGeometry(0.11, 0.09, 0.78, 6), armorMat, MAX_CLONES);
    this._cLegLInst  = makeInst(new THREE.CylinderGeometry(0.14, 0.11, 0.88, 6), armorMat, MAX_CLONES);
    this._cLegRInst  = makeInst(new THREE.CylinderGeometry(0.14, 0.11, 0.88, 6), armorMat, MAX_CLONES);
    this._cAuraInst  = makeInst(new THREE.RingGeometry(0.68, 0.92, 20), auraMat, MAX_CLONES);
    this._cHpBgInst  = makeInst(new THREE.PlaneGeometry(1.35, 0.16), hpBgMat, MAX_CLONES);
    this._cHpFillInst = makeInst(new THREE.PlaneGeometry(1.25, 0.09), hpFillMat, MAX_CLONES);

    this._cloneInstList = [
      this._cTorsoInst, this._cCapeInst, this._cHeadInst, this._cVisorInst,
      this._cPaulLInst, this._cPaulRInst, this._cArmLInst, this._cArmRInst,
      this._cLegLInst, this._cLegRInst, this._cAuraInst, this._cHpBgInst, this._cHpFillInst
    ];
    for (let i = 0; i < this._cloneInstList.length; i++) this.scene.add(this._cloneInstList[i]);
    this._cloneDirty = false;
  }

  prewarmStart() {
    this._voidPool[0].group.visible = true;
    this._voidPool[0].group.position.set(0, -120, 0);
    this.dimAuraGroup.visible = true;
    this.dimAuraGroup.position.set(0, -120, 0);
  }

  prewarmEnd() {
    if (!this._voidPool[0].active) this._voidPool[0].group.visible = false;
    if (!this.dimensionOwner) this.dimAuraGroup.visible = false;
  }

  clearAll() {
    for (let i = 0; i < this._voidPool.length; i++) {
      this._voidPool[i].active = false;
      this._voidPool[i].group.visible = false;
      this._voidPool[i].owner = null;
    }
    this.voids.length = 0;

    this.golems.length = 0;
    for (let i = 0; i < this._golemInstList.length; i++) {
      for (let j = 0; j < MAX_GOLEMS; j++) this._golemInstList[i].setMatrixAt(j, _zeroMat);
      this._golemInstList[i].instanceMatrix.needsUpdate = true;
    }

    this.clones.length = 0;
    for (let i = 0; i < this._cloneInstList.length; i++) {
      for (let j = 0; j < MAX_CLONES; j++) this._cloneInstList[i].setMatrixAt(j, _zeroMat);
      this._cloneInstList[i].instanceMatrix.needsUpdate = true;
    }

    this.dimensionTimer = 0;
    this.dimensionOwner = null;
    this.dimAuraGroup.visible = false;
    this._restoreAtmosphere();
    this.flightHalo.visible = false;
  }

  activateDimension(owner, duration = 6.0) {
    this.dimensionOwner = owner;
    if (owner && owner.isPlayer) {
      if (!this._baseFogColor && this.scene.fog) {
        this._baseFogColor = this.scene.fog.color.clone();
      }
      if (!this._baseBgColor && this.scene.background?.isColor) {
        this._baseBgColor = this.scene.background.clone();
      }
      this.dimensionTimer = duration;
      if (this.scene.fog) this.scene.fog.color.copy(this._dimFogColor);
      if (this.scene.background?.isColor) this.scene.background.copy(this._dimBgColor);
    }
  }

  breakDimension(fighter) {
    if (fighter && (this.dimensionOwner === fighter || fighter.isPlayer)) {
      this.dimensionTimer = 0;
      if (this.dimensionOwner === fighter) this.dimensionOwner = null;
      this.dimAuraGroup.visible = false;
      this._restoreAtmosphere();
    }
  }

  _restoreAtmosphere() {
    if (this._baseFogColor && this.scene.fog) this.scene.fog.color.copy(this._baseFogColor);
    if (this._baseBgColor && this.scene.background?.isColor) this.scene.background.copy(this._baseBgColor);
  }

  spawnVoid(owner, x, z, radius = 9.5, duration = 6.5) {
    const slot = this._voidPool[this._voidCursor];
    this._voidCursor = (this._voidCursor + 1) % MAX_VOIDS;

    const wasActive = slot.active;
    slot.active = true;
    slot.owner = owner;
    slot.x = x;
    slot.z = z;
    slot.radius = radius;
    slot.life = duration;
    slot.maxLife = duration;

    slot.group.position.set(x, 0, z);
    slot.group.visible = true;
    slot.shell.scale.setScalar(radius);
    slot.ring.scale.setScalar(radius);
    slot.particles.scale.setScalar(radius);
    slot.shellMat.uniforms.uFade.value = 1.0;
    slot.particlesMat.uniforms.uFade.value = 1.0;
    slot.ringMat.opacity = 0.9;

    if (!wasActive) this.voids.push(slot);
  }

  isProtectedByVoid(fighter) {
    for (let i = 0; i < this.voids.length; i++) {
      const v = this.voids[i];
      if (v.owner === fighter) {
        if (Math.hypot(fighter.x - v.x, fighter.z - v.z) <= v.radius) return true;
      }
    }
    return false;
  }

  isInsideEnemyVoid(fighter) {
    for (let i = 0; i < this.voids.length; i++) {
      const v = this.voids[i];
      if (v.owner === fighter || (fighter.teamOwner && fighter.teamOwner === v.owner)) continue;
      if (Math.hypot(fighter.x - v.x, fighter.z - v.z) <= v.radius) return true;
    }
    return false;
  }

  projectileBlockedByVoid(proj) {
    for (let i = 0; i < this.voids.length; i++) {
      const v = this.voids[i];
      if (proj.owner === v.owner || (proj.owner && proj.owner.teamOwner === v.owner)) continue;
      const dx = proj.pos.x - v.x;
      const dz = proj.pos.z - v.z;
      const dy = proj.pos.y;
      if (dx * dx + dy * dy + dz * dz <= v.radius * v.radius) return true;
    }
    return false;
  }

  spawnStoneMonsters(owner, count, arena) {
    for (let i = 0; i < count; i++) {
      if (this.golems.length >= MAX_GOLEMS) break;
      const a = owner.yaw + (i === 0 ? -0.75 : 0.75);
      const sx = owner.x - Math.sin(a) * 3.8;
      const sz = owner.z - Math.cos(a) * 3.8;
      const safe = arena.resolveMovement(sx, sz, 1.1);
      this.golems.push({
        owner,
        x: safe.x,
        y: 0,
        z: safe.z,
        yaw: owner.yaw,
        hp: 160,
        maxHp: 160,
        attackCd: 0.5,
        phase: Math.random() * 6
      });
    }
  }

  spawnClones(owner, count, arena) {
    const spawned = [];
    for (let i = 0; i < count; i++) {
      if (this.clones.length >= MAX_CLONES) break;
      const a = owner.yaw + (i === 0 ? -0.9 : 0.9);
      const safe = arena.resolveMovement(owner.x - Math.sin(a) * 3.5, owner.z - Math.cos(a) * 3.5, 1.1);
      const c = {
        owner,
        name: `DOOM CLONE ${i + 1}`,
        x: safe.x,
        y: 0,
        z: safe.z,
        yaw: owner.yaw,
        hp: 95,
        maxHp: 95,
        life: 18,
        attackCd: 0.4 + Math.random() * 0.4,
        strafeDir: i % 2 === 0 ? 1 : -1,
        phase: Math.random() * 6
      };
      this.clones.push(c);
      spawned.push(c);
    }
    return spawned;
  }

  _setPart(inst, idx, bx, by, bz, sinY, cosY, ox, oy, oz, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
    // Rotate local offset (ox, oy, oz) by entity yaw so all parts align with facing (-Z forward)
    const wx = bx + ox * cosY + oz * sinY;
    const wz = bz - ox * sinY + oz * cosY;
    _pos.set(wx, by + oy, wz);
    _euler.set(rx, ry, rz, 'YXZ');
    _quat.setFromEuler(_euler);
    _scale.set(sx, sy, sz);
    _mat.compose(_pos, _quat, _scale);
    inst.setMatrixAt(idx, _mat);
  }

  update(dt, elapsed, game) {
    const p = game.player;
    if (this.dimensionTimer > 0) {
      this.dimensionTimer = Math.max(0, this.dimensionTimer - dt);
      if (this.dimensionTimer <= 0 || !p || !p.alive || (p.dimensionTimer || 0) <= 0) {
        this.dimensionTimer = 0;
        this.dimAuraGroup.visible = false;
        this._restoreAtmosphere();
      }
    }
    if (p && p.alive && (p.dimensionTimer || 0) > 0) {
      this.dimAuraGroup.visible = true;
      this.dimAuraGroup.position.set(p.x, p.y, p.z);
      this._dimParticlesMat.uniforms.uTime.value = elapsed;
      const n = this._dimPrisms.length;
      for (let i = 0; i < n; i++) {
        const ang = (i / n) * Math.PI * 2 + elapsed * 1.85;
        const r = 1.45 + Math.sin(elapsed * 3.2 + i) * 0.18;
        const m = this._dimPrisms[i];
        m.position.set(Math.cos(ang) * r, 1.35 + Math.sin(elapsed * 2.6 + i * 1.3) * 0.35, Math.sin(ang) * r);
        m.rotation.set(elapsed * 1.9 + i, -ang, elapsed * 1.3);
      }
    } else {
      this.dimAuraGroup.visible = false;
    }

    if (p && p.alive && p.flyTimer > 0) {
      this.flightHalo.visible = true;
      this.flightHalo.position.set(p.x, Math.max(0.15, p.y + 0.15), p.z);
      this.flightHalo.rotation.y += dt * 3.2;
    } else {
      this.flightHalo.visible = false;
    }

    // Update pre-pooled Void Domes
    for (let i = this.voids.length - 1; i >= 0; i--) {
      const v = this.voids[i];
      v.life -= dt;
      if (v.life <= 0) {
        v.active = false;
        v.group.visible = false;
        v.owner = null;
        this.voids.splice(i, 1);
        continue;
      }
      const fade = v.life < 1.1 ? (v.life / 1.1) : 1.0;
      const pulse = 1 + Math.sin(elapsed * 4.2) * 0.015;
      v.shell.scale.setScalar(v.radius * pulse);
      v.shellMat.uniforms.uTime.value = elapsed;
      v.shellMat.uniforms.uFade.value = fade;
      v.ringMat.opacity = 0.9 * fade;
      v.ring.rotation.z = elapsed * 0.4;
      v.core.scale.setScalar(0.88 + Math.sin(elapsed * 5.5) * 0.14);
      v.accRing1.rotation.z = elapsed * 2.4;
      v.accRing1.rotation.y = elapsed * 1.2;
      v.accRing2.rotation.z = -elapsed * 2.1;
      v.particlesMat.uniforms.uTime.value = elapsed;
      v.particlesMat.uniforms.uFade.value = fade;

      if (v.owner && v.owner.alive && Math.hypot(v.owner.x - v.x, v.owner.z - v.z) <= v.radius) {
        v.owner.hp = Math.min(v.owner.maxHp, v.owner.hp + 12 * dt);
      }
    }

    // Precompute camera billboard quaternion once for all golem & clone HP bars
    _barQuat.copy(game.camera.quaternion);

    // --- UPDATE GPU-INSTANCED STONE GOLEMS ---
    const gLen = this.golems.length;
    if (gLen > 0 || this._golemDirty) {
      for (let i = gLen - 1; i >= 0; i--) {
        const g = this.golems[i];
        g.attackCd = Math.max(0, g.attackCd - dt);
        if (g.hp <= 0 || !g.owner?.alive) {
          game.fx.whiteFlash({ x: g.x, y: 1.5, z: g.z }, 3.0, 0xc77dff, 0.12);
          game.fx.burstAllWays({ x: g.x, y: 1.5, z: g.z }, 0xc77dff, 14, 14, 0.42);
          game.fx.breakFloor(g.x, g.z, 4.4, 6);
          this.golems.splice(i, 1);
          continue;
        }

        let tx = null, tz = null, targetFighter = null;
        let bestDist = Infinity;
        for (let j = 0; j < game.fighters.length; j++) {
          const f = game.fighters[j];
          if (!f.alive || f === g.owner || f.teamOwner === g.owner || (f.dimensionTimer || 0) > 0) continue;
          const d = Math.hypot(f.x - g.x, f.z - g.z);
          if (d < bestDist) { bestDist = d; tx = f.x; tz = f.z; targetFighter = f; }
        }
        for (let j = 0; j < game.practiceTargets.length; j++) {
          const t = game.practiceTargets[j];
          const d = Math.hypot(t.x - g.x, t.z - g.z);
          if (d < bestDist) { bestDist = d; tx = t.x; tz = t.z; targetFighter = null; }
        }

        if (tx !== null) {
          const dx = tx - g.x;
          const dz = tz - g.z;
          const dist = Math.hypot(dx, dz) || 1;
          g.yaw = Math.atan2(-dx, -dz);
          if (dist > 14) {
            const next = game.arena.resolveMovement(g.x + (dx / dist) * 6.2 * dt, g.z + (dz / dist) * 6.2 * dt, 1.0);
            g.x = next.x; g.z = next.z;
          }
          if (dist <= 48 && g.attackCd <= 0) {
            g.attackCd = 1.25;
            const ty = targetFighter ? targetFighter.y + 1.35 : 1.6;
            _tmpDir.set(dx, ty - 1.85, dz).normalize();
            const slot = game._allocProjectileSlot();
            game._configureProjectileSlot(slot, g.owner, _tmpDir, {
              speed: 50, damage: 20, radius: 0.45, splash: 3.4, color: 0xd946ef, life: 2.0, heavy: false
            });
            slot.pos.set(g.x, 1.9, g.z).addScaledVector(_tmpDir, 1.5);
            game._projColorDirty = true;
          }
        }
      }

      for (let i = 0; i < MAX_GOLEMS; i++) {
        if (i >= this.golems.length) {
          for (let k = 0; k < this._golemInstList.length; k++) this._golemInstList[k].setMatrixAt(i, _zeroMat);
          continue;
        }
        const g = this.golems[i];
        const sinY = Math.sin(g.yaw);
        const cosY = Math.cos(g.yaw);
        const by = Math.abs(Math.sin(elapsed * 5 + g.phase)) * 0.12;
        const sw = Math.sin(elapsed * 6 + g.phase) * 0.42;

        this._setPart(this._gTorsoInst, i, g.x, by, g.z, sinY, cosY, 0, 1.65, 0, 0, g.yaw, 0, 1.05, 1.2, 0.85);
        this._setPart(this._gHeadInst,  i, g.x, by, g.z, sinY, cosY, 0, 2.75, 0, 0, g.yaw, 0, 1, 1, 1);
        this._setPart(this._gEyeLInst,  i, g.x, by, g.z, sinY, cosY, -0.16, 2.78, -0.38, 0, g.yaw, 0, 1, 1, 1);
        this._setPart(this._gEyeRInst,  i, g.x, by, g.z, sinY, cosY,  0.16, 2.78, -0.38, 0, g.yaw, 0, 1, 1, 1);
        this._setPart(this._gArmLInst,  i, g.x, by, g.z, sinY, cosY, -1.05, 1.55, 0, sw, g.yaw, 0, 1, 1, 1);
        this._setPart(this._gArmRInst,  i, g.x, by, g.z, sinY, cosY,  1.05, 1.55, 0, -sw, g.yaw, 0, 1, 1, 1);
        this._setPart(this._gLegLInst,  i, g.x, by, g.z, sinY, cosY, -0.42, 0.52, 0, -sw * 0.4, g.yaw, 0, 1, 1, 1);
        this._setPart(this._gLegRInst,  i, g.x, by, g.z, sinY, cosY,  0.42, 0.52, 0,  sw * 0.4, g.yaw, 0, 1, 1, 1);

        _barPos.set(g.x, by + 3.55, g.z);
        _scale.set(1, 1, 1);
        _mat.compose(_barPos, _barQuat, _scale);
        this._gHpBgInst.setMatrixAt(i, _mat);

        const pct = Math.max(0.01, g.hp / g.maxHp);
        _barOff.set(-(1 - pct) * 0.7, 0, 0.02).applyQuaternion(_barQuat);
        _barPos.set(g.x + _barOff.x, by + 3.55 + _barOff.y, g.z + _barOff.z);
        _scale.set(pct, 1, 1);
        _mat.compose(_barPos, _barQuat, _scale);
        this._gHpFillInst.setMatrixAt(i, _mat);
      }
      for (let k = 0; k < this._golemInstList.length; k++) this._golemInstList[k].instanceMatrix.needsUpdate = true;
      this._golemDirty = this.golems.length > 0;
    }

    // --- UPDATE GPU-INSTANCED DOOM CLONES (never counted as players!) ---
    const cLen = this.clones.length;
    if (cLen > 0 || this._cloneDirty) {
      for (let i = cLen - 1; i >= 0; i--) {
        const c = this.clones[i];
        c.life -= dt;
        c.attackCd = Math.max(0, c.attackCd - dt);
        if (c.hp <= 0 || c.life <= 0 || !c.owner?.alive) {
          game.fx.burst({ x: c.x, y: 1.2, z: c.z }, 0x00ffaa, 10, 9, 0.32);
          this.clones.splice(i, 1);
          continue;
        }

        let tx = null, tz = null, targetFighter = null;
        let bestDist = Infinity;
        for (let j = 0; j < game.fighters.length; j++) {
          const f = game.fighters[j];
          if (!f.alive || f === c.owner || f.teamOwner === c.owner || (f.dimensionTimer || 0) > 0) continue;
          const d = Math.hypot(f.x - c.x, f.z - c.z);
          if (d < bestDist) { bestDist = d; tx = f.x; tz = f.z; targetFighter = f; }
        }
        if (tx !== null) {
          const dx = tx - c.x;
          const dz = tz - c.z;
          const dist = Math.hypot(dx, dz) || 1;
          c.yaw = Math.atan2(-dx, -dz);
          const nx = dx / dist, nz = dz / dist;
          const px = -nz * c.strafeDir, pz = nx * c.strafeDir;
          const radial = dist > 18 ? 0.9 : (dist < 10 ? -0.7 : 0);
          const next = game.arena.resolveMovement(c.x + (nx * radial + px * 0.7) * 7.8 * dt, c.z + (nz * radial + pz * 0.7) * 7.8 * dt, 0.95);
          c.x = next.x; c.z = next.z;

          if (dist < 42 && c.attackCd <= 0) {
            c.attackCd = 0.85;
            const ty = targetFighter ? targetFighter.y + 1.3 : 1.4;
            _tmpDir.set(dx + (Math.random() - 0.5) * 1.8, ty - 1.5, dz + (Math.random() - 0.5) * 1.8).normalize();
            const slot = game._allocProjectileSlot();
            game._configureProjectileSlot(slot, c.owner, _tmpDir, {
              speed: 62, damage: 11, radius: 0.34, splash: 0, color: 0x00ffaa, life: 1.75, heavy: false
            });
            slot.pos.set(c.x, 1.5, c.z).addScaledVector(_tmpDir, 1.2);
            game._projColorDirty = true;
          }
        }
      }

      for (let i = 0; i < MAX_CLONES; i++) {
        if (i >= this.clones.length) {
          for (let k = 0; k < this._cloneInstList.length; k++) this._cloneInstList[k].setMatrixAt(i, _zeroMat);
          continue;
        }
        const c = this.clones[i];
        const sinY = Math.sin(c.yaw);
        const cosY = Math.cos(c.yaw);
        const bob = Math.abs(Math.sin(elapsed * 7 + c.phase)) * 0.08;
        const sw = Math.sin(elapsed * 8 + c.phase) * 0.38;

        this._setPart(this._cTorsoInst, i, c.x, bob, c.z, sinY, cosY, 0, 1.32, 0, 0.08, c.yaw, 0, 1, 1, 1);
        this._setPart(this._cCapeInst,  i, c.x, bob, c.z, sinY, cosY, 0, 1.15, 0.34, 0.28 + Math.sin(elapsed * 6 + c.phase) * 0.08, c.yaw, 0, 1, 1, 1);
        this._setPart(this._cHeadInst,  i, c.x, bob, c.z, sinY, cosY, 0, 2.02, 0, 0, c.yaw, 0, 1, 1, 1);
        this._setPart(this._cVisorInst, i, c.x, bob, c.z, sinY, cosY, 0, 1.94, -0.22, 0, c.yaw, 0, 1, 1, 1);
        this._setPart(this._cPaulLInst, i, c.x, bob, c.z, sinY, cosY, -0.52, 1.62, 0, 0, c.yaw, 0, 1, 1, 1);
        this._setPart(this._cPaulRInst, i, c.x, bob, c.z, sinY, cosY,  0.52, 1.62, 0, 0, c.yaw, 0, 1, 1, 1);
        this._setPart(this._cArmLInst,  i, c.x, bob, c.z, sinY, cosY, -0.55, 1.24, -0.1, -0.6 + sw * 0.4, c.yaw, 0, 1, 1, 1);
        this._setPart(this._cArmRInst,  i, c.x, bob, c.z, sinY, cosY,  0.55, 1.24, -0.1, -0.6 - sw * 0.4, c.yaw, 0, 1, 1, 1);
        this._setPart(this._cLegLInst,  i, c.x, bob, c.z, sinY, cosY, -0.22, 0.44, 0, -sw, c.yaw, 0, 1, 1, 1);
        this._setPart(this._cLegRInst,  i, c.x, bob, c.z, sinY, cosY,  0.22, 0.44, 0,  sw, c.yaw, 0, 1, 1, 1);

        _pos.set(c.x, 0.07, c.z);
        _scale.set(1, 1, 1);
        _mat.compose(_pos, _flatQuat, _scale);
        this._cAuraInst.setMatrixAt(i, _mat);

        _barPos.set(c.x, bob + 2.68, c.z);
        _scale.set(1, 1, 1);
        _mat.compose(_barPos, _barQuat, _scale);
        this._cHpBgInst.setMatrixAt(i, _mat);

        const pct = Math.max(0.01, c.hp / c.maxHp);
        _barOff.set(-(1 - pct) * 0.625, 0, 0.02).applyQuaternion(_barQuat);
        _barPos.set(c.x + _barOff.x, bob + 2.68 + _barOff.y, c.z + _barOff.z);
        _scale.set(pct, 1, 1);
        _mat.compose(_barPos, _barQuat, _scale);
        this._cHpFillInst.setMatrixAt(i, _mat);
      }
      for (let k = 0; k < this._cloneInstList.length; k++) this._cloneInstList[k].instanceMatrix.needsUpdate = true;
      this._cloneDirty = this.clones.length > 0;
    }
  }
}
