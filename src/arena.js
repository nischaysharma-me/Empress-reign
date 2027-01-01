import * as THREE from 'three';
import { QUALITY } from './quality.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createStonePBRSet, createMetalPBRSet } from './pbr.js';
import { generateWFCGrid } from './wfc.js';

export const ARENA_RADIUS = 115;
const SPATIAL_CELL = 16;

const _mat4 = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _pos = new THREE.Vector3();
const _scale = new THREE.Vector3(1, 1, 1);
const _yAxis = new THREE.Vector3(0, 1, 0);

export class Arena {
  constructor(scene) {
    this.scene = scene;
    this.obstacles = [];
    this.spatialGrid = new Map();
    this.loot = [];
    this.braziers = [];
    this.horizonShards = [];
    this.crystalInstances = []; // { instMesh, index, x, z, baseY, phase }
    this.archGroup = new THREE.Group();
    this.scene.add(this.archGroup);
    this.destructibles = [];
    this.groundHazards = [];
    this._hazardCursor = 0;
    this.wfcResult = null;
    this.wfcVersion = 0;

    // Shared loot geometries & materials (never re-allocated across matches)
    this._lootTypes = [
      { id: 'heal', color: 0x27f584, geo: new THREE.OctahedronGeometry(0.75, 0) },
      { id: 'shield', color: 0x4cc9f0, geo: new THREE.IcosahedronGeometry(0.7, 0) },
      { id: 'power', color: 0xffd166, geo: new THREE.TetrahedronGeometry(0.85, 0) }
    ].map(t => ({
      ...t,
      coreMat: new THREE.MeshBasicMaterial({ color: t.color }),
      ringMat: new THREE.MeshBasicMaterial({ color: t.color, transparent: true, opacity: 0.7 })
    }));
    this._lootRingGeo = new THREE.TorusGeometry(1.15, 0.08, 8, 24);
    this._crystalGeo = new THREE.OctahedronGeometry(0.66, 0);
    this._flameGeo = new THREE.ConeGeometry(0.55, 1.4, 6);
    this._brazierDiscGeo = new THREE.RingGeometry(0.4, 2.8, 20);

    // Storm state
    this.storm = {
      centerX: 0,
      centerZ: 0,
      radius: 108,
      targetCenterX: 0,
      targetCenterZ: 0,
      targetRadius: 68,
      phase: 1,
      state: 'waiting',
      timer: 22,
      damagePerSec: 3.5,
      shrinkSpeed: 4.5
    };

    this._buildSkyAndLighting();
    this._buildGround();
    this._buildArchitecture();
    this._buildStormVisuals();
    this._buildAmbientParticles();
  }

  _buildSkyAndLighting() {
    this.scene.background = new THREE.Color(0x0b0f1c);
    this.scene.fog = new THREE.FogExp2(0x0c1122, 0.0056);

    const skyGeo = new THREE.SphereGeometry(280, 28, 18);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        topColor: { value: new THREE.Color(0x080b18) },
        midColor: { value: new THREE.Color(0x161a36) },
        horizonColor: { value: new THREE.Color(0x14332d) }
      },
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 midColor;
        uniform vec3 horizonColor;
        varying vec3 vWorldPos;
        void main() {
          float h = normalize(vWorldPos).y;
          vec3 col = mix(horizonColor, midColor, smoothstep(-0.08, 0.25, h));
          col = mix(col, topColor, smoothstep(0.22, 0.85, h));
          gl_FragColor = vec4(col, 1.0);
        }
      `
    });
    this.scene.add(new THREE.Mesh(skyGeo, skyMat));

    const hemi = new THREE.HemisphereLight(0xbcd3ff, 0x1a2a24, 1.2);
    this.scene.add(hemi);

    // Key moonlight with tight player-following shadow frustum
    this.dirLight = new THREE.DirectionalLight(0xeef4ff, 2.05);
    this._lightOffset = new THREE.Vector3(36, 72, 32);
    this.dirLight.position.copy(this._lightOffset);
    this.dirLight.castShadow = QUALITY.shadowEnabled;
    this.dirLight.shadow.mapSize.set(QUALITY.shadowSize, QUALITY.shadowSize);
    this.dirLight.shadow.camera.near = 10;
    this.dirLight.shadow.camera.far = 180;
    const d = 48;
    this.dirLight.shadow.camera.left = -d;
    this.dirLight.shadow.camera.right = d;
    this.dirLight.shadow.camera.top = d;
    this.dirLight.shadow.camera.bottom = -d;
    this.dirLight.shadow.bias = -0.0005;
    this.scene.add(this.dirLight);
    this.scene.add(this.dirLight.target);

    const doomLight = new THREE.DirectionalLight(0x27f584, 0.85);
    doomLight.position.set(-80, 30, -40);
    this.scene.add(doomLight);

    const empressLight = new THREE.DirectionalLight(0xc77dff, 0.9);
    empressLight.position.set(80, 32, -55);
    this.scene.add(empressLight);

    // Stars (1 draw call)
    const starGeo = new THREE.BufferGeometry();
    const starCount = 600;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(Math.random() * 0.82 + 0.18);
      const r = 240;
      starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPos[i * 3 + 1] = r * Math.cos(phi);
      starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    const starMat = new THREE.PointsMaterial({ color: 0xdbeafe, size: 1.25, sizeAttenuation: true, transparent: true, opacity: 0.78 });
    this.scene.add(new THREE.Points(starGeo, starMat));
  }

  updateShadowFocus(x, z) {
    // Snap to texel-ish grid to avoid shadow swimming while following player
    const sx = Math.round(x / 4) * 4;
    const sz = Math.round(z / 4) * 4;
    this.dirLight.target.position.set(sx, 0, sz);
    this.dirLight.position.set(sx + this._lightOffset.x, this._lightOffset.y, sz + this._lightOffset.z);
  }

  _buildGround() {
    const stone = createStonePBRSet([18, 18], [32, 40, 54], [10, 14, 22]);
    const groundGeo = new THREE.CylinderGeometry(ARENA_RADIUS + 4, ARENA_RADIUS + 14, 8, 64);
    const groundMat = new THREE.MeshStandardMaterial({
      map: stone.map,
      normalMap: stone.normalMap,
      normalScale: new THREE.Vector2(1.2, 1.2),
      roughnessMap: stone.roughnessMap,
      aoMap: stone.aoMap,
      aoMapIntensity: 0.85,
      roughness: 0.82,
      metalness: 0.18,
      envMapIntensity: 0.95
    });
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.position.y = -4;
    ground.receiveShadow = true;
    this.scene.add(ground);

    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(ARENA_RADIUS + 2, 0.7, 10, 80),
      new THREE.MeshBasicMaterial({ color: 0x27f584, transparent: true, opacity: 0.35 })
    );
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.08;
    this.scene.add(rim);

    const plazaRing = new THREE.Mesh(
      new THREE.RingGeometry(10, 10.7, 64),
      new THREE.MeshBasicMaterial({ color: 0xc77dff, side: THREE.DoubleSide, transparent: true, opacity: 0.55 })
    );
    plazaRing.rotation.x = -Math.PI / 2;
    plazaRing.position.y = 0.04;
    this.scene.add(plazaRing);

    const innerRing = new THREE.Mesh(
      new THREE.RingGeometry(4.2, 4.7, 64),
      new THREE.MeshBasicMaterial({ color: 0x27f584, side: THREE.DoubleSide, transparent: true, opacity: 0.65 })
    );
    innerRing.rotation.x = -Math.PI / 2;
    innerRing.position.y = 0.05;
    this.scene.add(innerRing);

    [34, 64, 92].forEach((r, idx) => {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(r, r + 0.45, 80),
        new THREE.MeshBasicMaterial({
          color: idx % 2 === 0 ? 0x27f584 : 0x9b5de5,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.16
        })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.03;
      this.scene.add(ring);
    });
  }

  _buildArchitecture() {
    const pillarStone = createStonePBRSet([2, 3], [44, 54, 72], [16, 20, 28]);
    this.stoneMat = new THREE.MeshStandardMaterial({
      map: pillarStone.map,
      normalMap: pillarStone.normalMap,
      normalScale: new THREE.Vector2(1.15, 1.15),
      roughnessMap: pillarStone.roughnessMap,
      aoMap: pillarStone.aoMap,
      aoMapIntensity: 0.75,
      roughness: 0.82,
      metalness: 0.2,
      envMapIntensity: 0.85
    });
    const darkMetal = createMetalPBRSet([2, 2], [44, 52, 66]);
    this.darkMetalMat = new THREE.MeshStandardMaterial({
      map: darkMetal.map,
      normalMap: darkMetal.normalMap,
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughnessMap: darkMetal.roughnessMap,
      metalnessMap: darkMetal.metalnessMap,
      roughness: 0.42,
      metalness: 0.92,
      envMapIntensity: 1.35
    });
    this.walkwayMat = new THREE.MeshStandardMaterial({
      color: 0x3b4861,
      roughness: 0.62,
      metalness: 0.32,
      envMapIntensity: 1.0
    });
    // Shared Elemental & Destruction State Materials (Molten Lava, Frozen Glacier Ice, Lightning Strike, Cracked)
    this.crackedStoneMat = this.stoneMat.clone();
    this.crackedStoneMat.color.setHex(0x6d7484);
    this.crackedStoneMat.emissive = new THREE.Color(0x281208);

    this.moltenLavaMat = this.stoneMat.clone();
    this.moltenLavaMat.color.setHex(0x3b160c);
    this.moltenLavaMat.emissive = new THREE.Color(0xff4800);
    this.moltenLavaMat.emissiveIntensity = 1.65;
    this.moltenLavaMat.roughness = 0.42;

    this.frozenIceMat = new THREE.MeshStandardMaterial({
      color: 0x7dd3fc,
      emissive: 0x1e6091,
      emissiveIntensity: 0.65,
      roughness: 0.09,
      metalness: 0.16,
      envMapIntensity: 1.6
    });

    this.shockLightningMat = this.stoneMat.clone();
    this.shockLightningMat.color.setHex(0x4c3f78);
    this.shockLightningMat.emissive = new THREE.Color(0x8b5cf6);
    this.shockLightningMat.emissiveIntensity = 1.45;

    this._iceFlameMat = new THREE.MeshBasicMaterial({ color: 0x67e8f9, transparent: true, opacity: 0.92 });
    this._lavaFlameMat = new THREE.MeshBasicMaterial({ color: 0xff5400, transparent: true, opacity: 0.95 });

    // Pooled Elemental Ground Hazard Zones (Molten Lava Pools, Slick Frozen Ice Sheets, Lightning Craters)
    const hazGeo = new THREE.CircleGeometry(1, 24);
    hazGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 16; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xff4800,
        transparent: true,
        opacity: 0.68,
        side: THREE.DoubleSide,
        depthWrite: false
      });
      const mesh = new THREE.Mesh(hazGeo, mat);
      mesh.position.y = 0.07;
      mesh.visible = false;
      this.scene.add(mesh);
      this.groundHazards.push({ active: false, mesh, mat, elem: 'lava', x: 0, z: 0, radius: 4, life: 0, maxLife: 8 });
    }
    this.doomGlowMat = new THREE.MeshBasicMaterial({ color: 0x27f584 });
    this.empressGlowMat = new THREE.MeshBasicMaterial({ color: 0xc77dff });
    this._doomFlameMat = new THREE.MeshBasicMaterial({ color: 0x27f584, transparent: true, opacity: 0.9 });
    this._empressFlameMat = new THREE.MeshBasicMaterial({ color: 0xc77dff, transparent: true, opacity: 0.9 });
    this._doomDiscMat = new THREE.MeshBasicMaterial({
      color: 0x27f584,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.22,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    this._empressDiscMat = new THREE.MeshBasicMaterial({
      color: 0xc77dff,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.22,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });

    // Instanced outer horizon shards (1 draw call instead of 14)
    const shardGeo = new THREE.OctahedronGeometry(3.6, 0);
    this.horizonInst = new THREE.InstancedMesh(shardGeo, this.stoneMat, 14);
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      const r = 138 + Math.random() * 44;
      const h = 18 + Math.random() * 35;
      const s = 0.8 + Math.random() * 0.7;
      this.horizonShards.push({
        x: Math.cos(a) * r,
        baseY: h,
        z: Math.sin(a) * r,
        scale: s,
        phase: Math.random() * Math.PI * 2,
        rot: Math.random() * Math.PI * 2
      });
    }
    this.scene.add(this.horizonInst);

    this.regenerateWFC();
  }

  _disposeArchGroup() {
    for (let i = this.archGroup.children.length - 1; i >= 0; i--) {
      const child = this.archGroup.children[i];
      if (child.userData.ownsGeometry && child.geometry) {
        child.geometry.dispose();
      }
      this.archGroup.remove(child);
    }
  }

  _rebuildSpatialGrid() {
    this.spatialGrid.clear();
    for (let i = 0; i < this.obstacles.length; i++) {
      const o = this.obstacles[i];
      const minCX = Math.floor((o.x - o.radius) / SPATIAL_CELL);
      const maxCX = Math.floor((o.x + o.radius) / SPATIAL_CELL);
      const minCZ = Math.floor((o.z - o.radius) / SPATIAL_CELL);
      const maxCZ = Math.floor((o.z + o.radius) / SPATIAL_CELL);
      for (let cz = minCZ; cz <= maxCZ; cz++) {
        for (let cx = minCX; cx <= maxCX; cx++) {
          const key = (cx << 16) ^ (cz & 0xffff);
          let bucket = this.spatialGrid.get(key);
          if (!bucket) {
            bucket = [];
            this.spatialGrid.set(key, bucket);
          }
          bucket.push(o);
        }
      }
    }
  }

  regenerateWFC(seed) {
    this._disposeArchGroup();
    this.obstacles = [];
    this.destructibles = [];
    this.braziers = [];
    this.crystalInstances = [];
    for (let i = 0; i < this.groundHazards.length; i++) {
      this.groundHazards[i].active = false;
      this.groundHazards[i].mesh.visible = false;
    }
    this.wfcVersion++;

    const gridSize = 11;
    const tileSize = 16;
    const halfSpan = ((gridSize - 1) * tileSize) / 2;
    const result = generateWFCGrid(gridSize, seed);
    this.wfcResult = result;

    const walkwayGeos = [];
    const doomCrystals = [];
    const empressCrystals = [];

    const registerItem = (spec) => {
      const item = {
        hp: spec.maxHp,
        maxHp: spec.maxHp,
        stage: 0,
        destroyed: false,
        elem: '',
        lava: 0,
        freeze: 0,
        shock: 0,
        ...spec
      };
      this.destructibles.push(item);
      if (item.obs) {
        item.obs.item = item;
        this.obstacles.push(item.obs);
      }
      return item;
    };

    const addWalkwaySlab = (x, z, w, d) => {
      const geo = new THREE.BoxGeometry(w, 0.08, d);
      const mesh = new THREE.Mesh(geo, this.walkwayMat);
      mesh.position.set(x, -0.02, z);
      mesh.receiveShadow = true;
      mesh.userData.ownsGeometry = true;
      this.archGroup.add(mesh);
      registerItem({ kind: 'walkway', x, y: 0.05, z, radius: Math.max(w, d) * 0.45, height: 0.2, maxHp: 90, group: mesh, meshes: [mesh], caps: [] });
    };

    const addPillar = (x, z, h, isDoom) => {
      const g = new THREE.Group();
      g.position.set(x, 0, z);
      const base = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.1, 3.2), this.darkMetalMat);
      base.position.y = 0.55;
      base.userData.ownsGeometry = true;
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.38, h, 6), this.stoneMat);
      shaft.position.y = h / 2 + 1.0;
      shaft.castShadow = true;
      shaft.receiveShadow = true;
      shaft.userData.ownsGeometry = true;
      const band = new THREE.Mesh(new THREE.CylinderGeometry(1.18, 1.18, 0.36, 6), isDoom ? this.doomGlowMat : this.empressGlowMat);
      band.position.y = h * 0.68;
      band.userData.ownsGeometry = true;
      g.add(base, shaft, band);
      this.archGroup.add(g);

      const stump = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.48, 1.15, 6), this.crackedStoneMat);
      stump.position.set(x, 0.58, z);
      stump.visible = false;
      stump.userData.ownsGeometry = true;
      this.archGroup.add(stump);

      (isDoom ? doomCrystals : empressCrystals).push({ x, z, baseY: h + 2.2, phase: (x + z) * 0.2 });
      const obs = { x, z, radius: 1.85, height: h + 1.2 };
      return registerItem({ kind: 'pillar', x, y: h * 0.5, z, radius: 1.9, height: h + 1.2, maxHp: 125, group: g, meshes: [shaft, base], caps: [band], stump, obs });
    };

    const addBrazier = (x, z, isDoom) => {
      const g = new THREE.Group();
      g.position.set(x, 0, z);
      const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.92, 1.5, 6), this.darkMetalMat);
      ped.position.y = 0.75;
      ped.userData.ownsGeometry = true;
      const flame = new THREE.Mesh(this._flameGeo, isDoom ? this._doomFlameMat : this._empressFlameMat);
      flame.position.y = 2.0;
      const disc = new THREE.Mesh(this._brazierDiscGeo, isDoom ? this._doomDiscMat : this._empressDiscMat);
      disc.rotation.x = -Math.PI / 2;
      disc.position.y = 0.06;
      g.add(ped, flame, disc);
      this.archGroup.add(g);

      const brObj = { flame, disc, phase: Math.random() * 10, frozen: false };
      this.braziers.push(brObj);
      const obs = { x, z, radius: 1.05, height: 2.2 };
      return registerItem({ kind: 'brazier', isMetal: true, x, y: 1.1, z, radius: 1.2, height: 2.2, maxHp: 72, group: g, meshes: [ped], caps: [flame], brazier: brObj, obs });
    };

    const addWallSegment = (x, z, len, isNS, h = 4.6) => {
      const w = isNS ? 2.4 : len;
      const d = isNS ? len : 2.4;
      const g = new THREE.Group();
      g.position.set(x, 0, z);
      const wall = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), this.stoneMat);
      wall.position.y = h / 2;
      wall.castShadow = true;
      wall.receiveShadow = true;
      wall.userData.ownsGeometry = true;
      const cap = new THREE.Mesh(new THREE.BoxGeometry(w + 0.45, 0.42, d + 0.45), this.darkMetalMat);
      cap.position.y = h + 0.2;
      cap.userData.ownsGeometry = true;
      g.add(wall, cap);
      this.archGroup.add(g);

      const stump = new THREE.Mesh(new THREE.BoxGeometry(w * 0.92, 0.55, d * 0.92), this.crackedStoneMat);
      stump.position.set(x, 0.26, z);
      stump.visible = false;
      stump.userData.ownsGeometry = true;
      this.archGroup.add(stump);

      const subObs = [];
      const steps = Math.max(2, Math.round(len / 3.8));
      for (let i = 0; i < steps; i++) {
        const off = -len / 2 + (i + 0.5) * (len / steps);
        const o = { x: isNS ? x : x + off, z: isNS ? z + off : z, radius: 1.75, height: h, boxW: isNS ? w : len / steps, boxD: isNS ? len / steps : d };
        subObs.push(o);
      }
      const item = registerItem({ kind: 'wall', x, y: h * 0.5, z, radius: Math.max(w, d) * 0.52, height: h, maxHp: 105, group: g, meshes: [wall, cap], caps: [cap], stump, obsList: subObs });
      for (let i = 0; i < subObs.length; i++) {
        subObs[i].item = item;
        this.obstacles.push(subObs[i]);
      }
      return item;
    };

    const addArch = (x, z, isNS, isDoom) => {
      const span = 10.5;
      const h = 9.2;
      const p1 = addPillar(isNS ? x - span / 2 : x, isNS ? z : z - span / 2, h, isDoom);
      const p2 = addPillar(isNS ? x + span / 2 : x, isNS ? z : z + span / 2, h, isDoom);
      const lw = isNS ? span + 2.4 : 2.6;
      const ld = isNS ? 2.6 : span + 2.4;
      const lintel = new THREE.Mesh(new THREE.BoxGeometry(lw, 1.5, ld), this.darkMetalMat);
      lintel.position.set(x, h + 0.9, z);
      lintel.castShadow = true;
      lintel.userData.ownsGeometry = true;
      this.archGroup.add(lintel);
      registerItem({ kind: 'lintel', isMetal: true, x, y: h + 0.9, z, radius: Math.max(lw, ld) * 0.5, height: 1.5, maxHp: 95, group: lintel, meshes: [lintel], caps: [], supports: [p1, p2] });
    };

    for (let gy = 0; gy < gridSize; gy++) {
      for (let gx = 0; gx < gridSize; gx++) {
        const tile = result.tiles[gy][gx];
        const wx = gx * tileSize - halfSpan;
        const wz = gy * tileSize - halfSpan;
        if (Math.hypot(wx, wz) > ARENA_RADIUS - 10) continue;

        const isDoomSide = (gx + gy) % 2 === 0;

        switch (tile) {
          case 'pillar':
            addPillar(wx, wz, 9 + ((gx * 3 + gy) % 3) * 2.2, isDoomSide);
            break;
          case 'brazier':
            addBrazier(wx, wz, isDoomSide);
            break;
          case 'spire': {
            const h = 15 + ((gx + gy * 2) % 3) * 4.5;
            const cone = new THREE.Mesh(new THREE.ConeGeometry(3.1, h, 5), this.darkMetalMat);
            cone.position.set(wx, h / 2, wz);
            cone.castShadow = true;
            cone.userData.ownsGeometry = true;
            this.archGroup.add(cone);
            (isDoomSide ? doomCrystals : empressCrystals).push({ x: wx, z: wz, baseY: h + 2.3, phase: gx + gy, scale: 1.5 });
            const obs = { x: wx, z: wz, radius: 2.8, height: h };
            registerItem({ kind: 'spire', isMetal: true, x: wx, y: h * 0.5, z: wz, radius: 2.9, height: h, maxHp: 165, group: cone, meshes: [cone], caps: [], obs });
            break;
          }
          case 'road_ns':
            addWalkwaySlab(wx, wz, 5.2, tileSize);
            break;
          case 'road_ew':
            addWalkwaySlab(wx, wz, tileSize, 5.2);
            break;
          case 'crossroad':
            addWalkwaySlab(wx, wz, 5.4, tileSize);
            addWalkwaySlab(wx, wz, tileSize, 5.4);
            break;
          case 'corner_ne':
            addWalkwaySlab(wx, wz - tileSize / 4, 5.2, tileSize / 2 + 2.6);
            addWalkwaySlab(wx + tileSize / 4, wz, tileSize / 2 + 2.6, 5.2);
            break;
          case 'corner_es':
            addWalkwaySlab(wx, wz + tileSize / 4, 5.2, tileSize / 2 + 2.6);
            addWalkwaySlab(wx + tileSize / 4, wz, tileSize / 2 + 2.6, 5.2);
            break;
          case 'corner_sw':
            addWalkwaySlab(wx, wz + tileSize / 4, 5.2, tileSize / 2 + 2.6);
            addWalkwaySlab(wx - tileSize / 4, wz, tileSize / 2 + 2.6, 5.2);
            break;
          case 'corner_nw':
            addWalkwaySlab(wx, wz - tileSize / 4, 5.2, tileSize / 2 + 2.6);
            addWalkwaySlab(wx - tileSize / 4, wz, tileSize / 2 + 2.6, 5.2);
            break;
          case 'arch_ns':
            addWalkwaySlab(wx, wz, 5.2, tileSize);
            addArch(wx, wz, true, isDoomSide);
            break;
          case 'arch_ew':
            addWalkwaySlab(wx, wz, tileSize, 5.2);
            addArch(wx, wz, false, isDoomSide);
            break;
          case 'wall_ns':
            addWallSegment(wx, wz - tileSize / 4, tileSize / 2, true);
            addWallSegment(wx, wz + tileSize / 4, tileSize / 2, true);
            break;
          case 'wall_ew':
            addWallSegment(wx - tileSize / 4, wz, tileSize / 2, false);
            addWallSegment(wx + tileSize / 4, wz, tileSize / 2, false);
            break;
          case 'wall_end_n':
            addWallSegment(wx, wz - tileSize / 4, tileSize / 2, true);
            addPillar(wx, wz, 5.8, isDoomSide);
            break;
          case 'wall_end_s':
            addWallSegment(wx, wz + tileSize / 4, tileSize / 2, true);
            addPillar(wx, wz, 5.8, isDoomSide);
            break;
          case 'wall_end_e':
            addWallSegment(wx + tileSize / 4, wz, tileSize / 2, false);
            addPillar(wx, wz, 5.8, isDoomSide);
            break;
          case 'wall_end_w':
            addWallSegment(wx - tileSize / 4, wz, tileSize / 2, false);
            addPillar(wx, wz, 5.8, isDoomSide);
            break;
          default:
            break;
        }
      }
    }
    void walkwayGeos;

    // Instanced floating crystals (at most 2 draw calls)
    const buildCrystalInst = (list, mat) => {
      if (list.length === 0) return;
      const inst = new THREE.InstancedMesh(this._crystalGeo, mat, list.length);
      for (let i = 0; i < list.length; i++) {
        const c = list[i];
        this.crystalInstances.push({
          instMesh: inst,
          index: i,
          x: c.x,
          z: c.z,
          baseY: c.baseY,
          phase: c.phase,
          scale: c.scale || 1,
          rot: Math.random() * Math.PI * 2
        });
      }
      this.archGroup.add(inst);
    };
    buildCrystalInst(doomCrystals, this.doomGlowMat);
    buildCrystalInst(empressCrystals, this.empressGlowMat);

    this._rebuildSpatialGrid();
    return result;
  }

  _buildStormVisuals() {
    const wallGeo = new THREE.CylinderGeometry(1, 1, 90, 56, 1, true);
    this.stormMat = new THREE.MeshBasicMaterial({
      color: 0xa832ff,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });
    this.stormWall = new THREE.Mesh(wallGeo, this.stormMat);
    this.stormWall.position.y = 44;
    this.scene.add(this.stormWall);

    const edgeGeo = new THREE.RingGeometry(0.985, 1.0, 80);
    const edgeMat = new THREE.MeshBasicMaterial({
      color: 0xe07aff,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.95
    });
    this.stormEdge = new THREE.Mesh(edgeGeo, edgeMat);
    this.stormEdge.rotation.x = -Math.PI / 2;
    this.stormEdge.position.y = 0.2;
    this.scene.add(this.stormEdge);

    const nextGeo = new THREE.RingGeometry(0.99, 1.0, 80);
    const nextMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.55
    });
    this.nextZoneRing = new THREE.Mesh(nextGeo, nextMat);
    this.nextZoneRing.rotation.x = -Math.PI / 2;
    this.nextZoneRing.position.y = 0.14;
    this.scene.add(this.nextZoneRing);

    this.resetStorm(false);
  }

  _buildAmbientParticles() {
    const count = 180;
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * 100;
      pos[i * 3] = Math.cos(a) * r;
      pos[i * 3 + 1] = Math.random() * 18 + 0.5;
      pos[i * 3 + 2] = Math.sin(a) * r;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      color: 0x7affc8,
      size: 0.35,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    this.embers = new THREE.Points(geo, mat);
    this.scene.add(this.embers);
  }

  resetStorm(mode = 'royale') {
    const isDuel = mode === 'duel';
    const isPractice = mode === 'practice';
    this.storm.phase = 1;
    this.storm.state = 'waiting';
    this.storm.centerX = 0;
    this.storm.centerZ = 0;
    this.storm.radius = isPractice ? ARENA_RADIUS + 8 : (isDuel ? 56 : 108);
    this.storm.timer = isDuel ? 18 : 22;
    this.storm.damagePerSec = isPractice ? 0 : (isDuel ? 5 : 3.5);
    if (isPractice) {
      this.storm.targetRadius = this.storm.radius;
      this.storm.targetCenterX = 0;
      this.storm.targetCenterZ = 0;
    } else {
      this._pickNextZone(isDuel);
    }
    this._syncStormMeshes();
  }

  _pickNextZone(isDuel = false) {
    const radii = isDuel ? [34, 18, 8, 2] : [70, 44, 24, 10, 2];
    const idx = Math.min(this.storm.phase - 1, radii.length - 1);
    const nextR = radii[idx];
    const maxOffset = Math.max(0, (this.storm.radius - nextR) * 0.45);
    const angle = Math.random() * Math.PI * 2;
    const dist = Math.random() * maxOffset;
    this.storm.targetRadius = nextR;
    this.storm.targetCenterX = this.storm.centerX + Math.cos(angle) * dist;
    this.storm.targetCenterZ = this.storm.centerZ + Math.sin(angle) * dist;
    this.storm.shrinkSpeed = Math.max(2.2, (this.storm.radius - nextR) / 14);
  }

  _syncStormMeshes() {
    const s = this.storm;
    this.stormWall.position.set(s.centerX, 44, s.centerZ);
    this.stormWall.scale.set(s.radius, 1, s.radius);
    this.stormEdge.position.set(s.centerX, 0.2, s.centerZ);
    this.stormEdge.scale.set(s.radius, s.radius, 1);
    this.nextZoneRing.position.set(s.targetCenterX, 0.14, s.targetCenterZ);
    this.nextZoneRing.scale.set(s.targetRadius, s.targetRadius, 1);
  }

  spawnLoot(count = 16) {
    this.loot.forEach(l => this.scene.remove(l.mesh));
    this.loot = [];

    for (let i = 0; i < count; i++) {
      const type = this._lootTypes[i % this._lootTypes.length];
      let x = 0, z = 0;
      for (let tries = 0; tries < 20; tries++) {
        const a = Math.random() * Math.PI * 2;
        const r = 14 + Math.random() * 72;
        x = Math.cos(a) * r;
        z = Math.sin(a) * r;
        if (!this._overlapsObstacle(x, z, 2.5)) break;
      }

      const group = new THREE.Group();
      const core = new THREE.Mesh(type.geo, type.coreMat);
      const ring = new THREE.Mesh(this._lootRingGeo, type.ringMat);
      ring.rotation.x = Math.PI / 2;
      group.add(core, ring);
      group.position.set(x, 1.35, z);
      this.scene.add(group);

      this.loot.push({
        mesh: group,
        core,
        ring,
        type: type.id,
        x,
        z,
        active: true,
        bobOffset: Math.random() * Math.PI * 2,
        respawnTimer: 0
      });
    }
  }

  _overlapsObstacle(x, z, extraR) {
    const minCX = Math.floor((x - extraR - 3) / SPATIAL_CELL);
    const maxCX = Math.floor((x + extraR + 3) / SPATIAL_CELL);
    const minCZ = Math.floor((z - extraR - 3) / SPATIAL_CELL);
    const maxCZ = Math.floor((z + extraR + 3) / SPATIAL_CELL);
    for (let cz = minCZ; cz <= maxCZ; cz++) {
      for (let cx = minCX; cx <= maxCX; cx++) {
        const bucket = this.spatialGrid.get((cx << 16) ^ (cz & 0xffff));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const o = bucket[i];
          if (Math.hypot(o.x - x, o.z - z) < o.radius + extraR) return true;
        }
      }
    }
    return false;
  }

  isInsideStorm(x, z) {
    return Math.hypot(x - this.storm.centerX, z - this.storm.centerZ) > this.storm.radius;
  }

  resolveMovement(x, z, radius = 0.85) {
    let nx = x;
    let nz = z;

    const d = Math.hypot(nx, nz);
    const maxR = ARENA_RADIUS - radius - 1;
    if (d > maxR) {
      const s = maxR / d;
      nx *= s;
      nz *= s;
    }

    // O(1) spatial hash lookup across neighboring cells
    const cx0 = Math.floor(nx / SPATIAL_CELL);
    const cz0 = Math.floor(nz / SPATIAL_CELL);
    for (let cz = cz0 - 1; cz <= cz0 + 1; cz++) {
      for (let cx = cx0 - 1; cx <= cx0 + 1; cx++) {
        const bucket = this.spatialGrid.get((cx << 16) ^ (cz & 0xffff));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const o = bucket[i];
          const dx = nx - o.x;
          const dz = nz - o.z;
          const minD = o.radius + radius;
          const distSq = dx * dx + dz * dz;
          if (distSq < minD * minD) {
            const dist = Math.sqrt(distSq);
            if (dist > 0.0001) {
              nx = o.x + (dx / dist) * minD;
              nz = o.z + (dz / dist) * minD;
            } else {
              nx = o.x + minD;
            }
          }
        }
      }
    }
    return { x: nx, z: nz };
  }

  findHitObstacle(x1, y1, z1, x2, y2, z2) {
    const dx = x2 - x1;
    const dz = z2 - z1;
    const lenSq = dx * dx + dz * dz;
    if (lenSq < 0.0001) return null;

    const minY = Math.min(y1, y2);
    const minCX = Math.floor((Math.min(x1, x2) - 3) / SPATIAL_CELL);
    const maxCX = Math.floor((Math.max(x1, x2) + 3) / SPATIAL_CELL);
    const minCZ = Math.floor((Math.min(z1, z2) - 3) / SPATIAL_CELL);
    const maxCZ = Math.floor((Math.max(z1, z2) + 3) / SPATIAL_CELL);

    for (let cz = minCZ; cz <= maxCZ; cz++) {
      for (let cx = minCX; cx <= maxCX; cx++) {
        const bucket = this.spatialGrid.get((cx << 16) ^ (cz & 0xffff));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const o = bucket[i];
          if (o.destroyed || minY > o.height) continue;
          let t = ((o.x - x1) * dx + (o.z - z1) * dz) / lenSq;
          t = Math.max(0, Math.min(1, t));
          const px = x1 + dx * t - o.x;
          const pz = z1 + dz * t - o.z;
          const hr = o.radius * 0.92;
          if (px * px + pz * pz < hr * hr) return o;
        }
      }
    }
    return null;
  }

  lineHitsObstacle(x1, y1, z1, x2, y2, z2) {
    return this.findHitObstacle(x1, y1, z1, x2, y2, z2) !== null;
  }

  static classifyElement(archetype) {
    if (archetype === 'magma' || archetype === 'fire' || archetype === 'plasma_beam' || archetype === 'rune') return 'lava';
    if (archetype === 'cryo' || archetype === 'ice' || archetype === 'phase') return 'ice';
    return 'lightning';
  }

  spawnGroundHazard(x, z, elem, radius = 4.2) {
    const h = this.groundHazards[this._hazardCursor];
    this._hazardCursor = (this._hazardCursor + 1) % this.groundHazards.length;
    h.active = true;
    h.elem = elem;
    h.x = x;
    h.z = z;
    h.radius = radius;
    h.maxLife = elem === 'lightning' ? 6.5 : 8.5;
    h.life = h.maxLife;
    h.mat.color.setHex(elem === 'lava' ? 0xff4500 : (elem === 'ice' ? 0x67e8f9 : 0xa855f7));
    h.mat.opacity = elem === 'ice' ? 0.62 : 0.72;
    h.mesh.position.set(x, 0.07, z);
    h.mesh.scale.setScalar(radius);
    h.mesh.visible = true;
  }

  getGroundHazardAt(x, z) {
    for (let i = 0; i < this.groundHazards.length; i++) {
      const h = this.groundHazards[i];
      if (!h.active) continue;
      const dx = x - h.x, dz = z - h.z;
      if (dx * dx + dz * dz <= h.radius * h.radius) return h.elem;
    }
    return '';
  }

  applyAttackImpact(hitObs, hitPos, dir, dmg, splash, archetype, isHeavy, physics, fx) {
    const elem = Arena.classifyElement(archetype);
    if (hitObs && hitObs.item) {
      this._damageItem(hitObs.item, dmg * (isHeavy ? 1.35 : 0.95), elem, dir, physics, fx);
    } else if (hitPos.y <= 1.2 && (isHeavy || splash >= 2.5 || dmg >= 28)) {
      this.spawnGroundHazard(hitPos.x, hitPos.z, elem, Math.min(6.8, Math.max(3.2, splash * 0.65)));
      physics?.spawnFractureDebris(hitPos.x, 0.35, hitPos.z, { x: -dir.x, y: 1.1, z: -dir.z }, 4, 0.42, elem);
    }
    const r = Math.max(splash || 0, isHeavy ? 2.4 : 0);
    if (r > 0.5) {
      this.applyRadialDevastation(hitPos.x, hitPos.y, hitPos.z, r, dmg * 0.78, archetype, physics, fx, hitObs?.item);
    }
  }

  applyRadialDevastation(cx, cy, cz, radius, baseDmg, archetype, physics, fx, skipItem = null) {
    const elem = Arena.classifyElement(archetype);
    if (cy <= 3.2 && radius >= 3.2) {
      this.spawnGroundHazard(cx, cz, elem, Math.min(7.0, Math.max(3.2, radius * 0.6)));
    }
    physics?.damagePropsInRadius(cx, cy, cz, radius, baseDmg, elem);
    for (let i = 0; i < this.destructibles.length; i++) {
      const it = this.destructibles[i];
      if (it.destroyed || it === skipItem) continue;
      const dist = Math.hypot(it.x - cx, it.z - cz);
      const effR = radius + it.radius;
      if (dist <= effR) {
        const fall = Math.max(0.28, 1 - (dist / Math.max(1, effR)) * 0.55);
        this._damageItem(it, baseDmg * fall, elem, { x: it.x - cx, y: 0.5, z: it.z - cz }, physics, fx);
      }
    }
  }

  _damageItem(item, dmg, elem, dir, physics, fx) {
    if (item.destroyed) return;
    let structDmg = (item.elem === 'ice' && elem !== 'ice') ? dmg * 1.55 : dmg;
    item.elem = elem;
    item.hp = Math.max(0, item.hp - structDmg);

    const targetMat = elem === 'lava' ? this.moltenLavaMat : (elem === 'ice' ? this.frozenIceMat : this.shockLightningMat);
    for (let i = 0; i < item.meshes.length; i++) {
      item.meshes[i].material = targetMat;
    }
    if (elem === 'lava' && item.kind !== 'walkway') {
      item.group.scale.y = Math.max(0.76, item.group.scale.y * 0.94);
      item.group.scale.x = Math.min(1.18, item.group.scale.x * 1.03);
      item.group.scale.z = Math.min(1.18, item.group.scale.z * 1.03);
    }
    if (item.brazier) {
      item.brazier.frozen = (elem === 'ice');
      item.brazier.flame.material = elem === 'ice' ? this._iceFlameMat : this._lavaFlameMat;
    }

    if (item.hp <= 0) {
      this._destroyItem(item, elem, dir, physics, fx);
      return;
    }
    const ratio = item.hp / item.maxHp;
    const nextStage = ratio < 0.36 ? 2 : (ratio < 0.72 ? 1 : 0);
    if (nextStage > item.stage) {
      item.stage = nextStage;
      physics?.spawnFractureDebris(item.x, item.y, item.z, dir, nextStage === 2 ? 3 : 2, 0.45, elem);
      if (nextStage === 2) {
        for (let c = 0; c < item.caps.length; c++) item.caps[c].visible = false;
        if (item.kind !== 'walkway') {
          item.group.rotation.z = (Math.random() - 0.5) * 0.14;
          item.group.rotation.x = (Math.random() - 0.5) * 0.12;
        }
      }
    }
  }

  _destroyItem(item, elem, dir, physics, fx) {
    if (item.destroyed) return;
    item.destroyed = true;
    item.group.visible = false;
    if (item.stump) {
      item.stump.material = elem === 'lava' ? this.moltenLavaMat : (elem === 'ice' ? this.frozenIceMat : this.crackedStoneMat);
      item.stump.visible = true;
    }

    const removeObs = (o) => {
      o.destroyed = true;
      physics?.removeObstacleBody(o);
      const idx = this.obstacles.indexOf(o);
      if (idx >= 0) this.obstacles.splice(idx, 1);
    };
    if (item.obs) removeObs(item.obs);
    if (item.obsList) item.obsList.forEach(removeObs);
    this._rebuildSpatialGrid();

    const cnt = (item.kind === 'wall' || item.kind === 'spire') ? 7 : 5;
    physics?.spawnFractureDebris(item.x, Math.max(0.6, item.y), item.z, dir, cnt, 0.65, elem);
    if (item.y <= 6.5) this.spawnGroundHazard(item.x, item.z, elem, Math.min(5.6, Math.max(2.8, item.radius * 1.4)));
    fx?.shockwave({ x: item.x, y: 0.2, z: item.z }, elem === 'lava' ? 0xff4800 : (elem === 'ice' ? 0x67e8f9 : 0xa855f7), 5.5, 0.36);

    if (item.kind === 'pillar') {
      for (let i = 0; i < this.destructibles.length; i++) {
        const o = this.destructibles[i];
        if (!o.destroyed && o.kind === 'lintel' && o.supports && o.supports.includes(item)) {
          this._destroyItem(o, elem, { x: 0, y: -1, z: 0 }, physics, fx);
        }
      }
    }
  }

  update(dt, elapsed, isMatchActive, mode = 'royale') {
    const isDuel = mode === 'duel';
    const isPractice = mode === 'practice';
    // Update instanced outer horizon shards
    for (let i = 0; i < this.horizonShards.length; i++) {
      const s = this.horizonShards[i];
      s.rot += dt * 0.18;
      _pos.set(s.x, s.baseY + Math.sin(elapsed * 0.55 + s.phase) * 1.1, s.z);
      _quat.setFromAxisAngle(_yAxis, s.rot);
      _scale.set(s.scale, s.scale * 2.2, s.scale);
      _mat4.compose(_pos, _quat, _scale);
      this.horizonInst.setMatrixAt(i, _mat4);
    }
    this.horizonInst.instanceMatrix.needsUpdate = true;

    // Update instanced WFC crystals
    let lastInst = null;
    for (let i = 0; i < this.crystalInstances.length; i++) {
      const c = this.crystalInstances[i];
      c.rot += dt * 0.9;
      _pos.set(c.x, c.baseY + Math.sin(elapsed * 1.7 + c.phase) * 0.35, c.z);
      _quat.setFromAxisAngle(_yAxis, c.rot);
      _scale.setScalar(c.scale);
      _mat4.compose(_pos, _quat, _scale);
      c.instMesh.setMatrixAt(c.index, _mat4);
      if (c.instMesh !== lastInst) {
        c.instMesh.instanceMatrix.needsUpdate = true;
        lastInst = c.instMesh;
      }
    }

    // Braziers flicker (frozen braziers stand crystallized!)
    for (let i = 0; i < this.braziers.length; i++) {
      const b = this.braziers[i];
      if (b.frozen) {
        b.flame.scale.set(1.05, 1.15, 1.05);
        continue;
      }
      const flick = Math.sin(elapsed * 9 + b.phase) * 0.18 + Math.sin(elapsed * 15 + b.phase) * 0.08;
      b.flame.scale.set(1 + flick * 0.4, 1 + flick, 1 + flick * 0.4);
      const ds = 1 + flick * 0.25;
      b.disc.scale.set(ds, ds, 1);
    }

    // Tick elemental ground hazard pools
    for (let i = 0; i < this.groundHazards.length; i++) {
      const h = this.groundHazards[i];
      if (!h.active) continue;
      h.life -= dt;
      if (h.life <= 0) {
        h.active = false;
        h.mesh.visible = false;
      } else if (h.life < 1.4) {
        h.mesh.scale.setScalar(h.radius * Math.max(0.1, h.life / 1.4));
      }
    }

    if (this.embers) {
      this.embers.rotation.y += dt * 0.018;
      const pos = this.embers.geometry.attributes.position.array;
      for (let i = 1; i < pos.length; i += 3) {
        pos[i] += dt * 0.45;
        if (pos[i] > 20) pos[i] = 0.5;
      }
      this.embers.geometry.attributes.position.needsUpdate = true;
    }

    for (let i = 0; i < this.loot.length; i++) {
      const item = this.loot[i];
      if (!item.active) {
        item.respawnTimer -= dt;
        if (item.respawnTimer <= 0) {
          item.active = true;
          item.mesh.visible = true;
        }
        continue;
      }
      item.mesh.position.y = 1.35 + Math.sin(elapsed * 2.8 + item.bobOffset) * 0.28;
      item.core.rotation.y += dt * 1.9;
      item.core.rotation.x += dt * 0.8;
      item.ring.rotation.z -= dt * 1.4;
    }

    this.stormMat.opacity = isPractice ? 0.08 : (0.2 + Math.sin(elapsed * 3.2) * 0.05);

    if (!isMatchActive || isPractice) return null;

    const s = this.storm;
    let announcement = null;
    if (s.state === 'waiting') {
      s.timer -= dt;
      if (s.timer <= 0) {
        s.state = 'shrinking';
        announcement = `ZONE ${s.phase} SHRINKING!`;
      }
    } else if (s.state === 'shrinking') {
      const diffR = s.radius - s.targetRadius;
      const step = s.shrinkSpeed * dt;
      if (diffR <= step) {
        s.radius = s.targetRadius;
        s.centerX = s.targetCenterX;
        s.centerZ = s.targetCenterZ;
        s.phase += 1;
        s.damagePerSec = Math.min(20, s.damagePerSec + (isDuel ? 3.5 : 2.8));
        s.state = 'waiting';
        s.timer = Math.max(8, 20 - s.phase * 2.5);
        this._pickNextZone(isDuel);
      } else {
        const frac = step / diffR;
        s.radius -= step;
        s.centerX += (s.targetCenterX - s.centerX) * frac;
        s.centerZ += (s.targetCenterZ - s.centerZ) * frac;
      }
    }
    this._syncStormMeshes();
    return announcement;
  }
}
