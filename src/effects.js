import * as THREE from 'three';
import { QUALITY } from './quality.js';

const MAX_SPARKS = QUALITY.maxSparks;
const MAX_RINGS = 28;
const MAX_BEAMS = 10;
const MAX_FLASHES = QUALITY.maxFlashes;
const MAX_CRATERS = QUALITY.maxCraters;
const MAX_DEBRIS = QUALITY.maxDebris;

const _mat4 = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _flatQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
const _euler = new THREE.Euler();
const _pos = new THREE.Vector3();
const _scale = new THREE.Vector3();
const _color = new THREE.Color();
const _tmpColor = new THREE.Color();
const _whiteColor = new THREE.Color(0xffffff);
const _zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);

/**
 * 100% GPU-Instanced & zero-allocation VFX manager.
 * Renders ALL sparks (1 draw call), ALL shockwave rings (1 draw call),
 * ALL white flashes (1 draw call), and ALL debris chunks (1 draw call)!
 */
export class EffectsManager {
  constructor(scene) {
    this.scene = scene;

    // 1. Instanced sparks pool (TetrahedronGeometry = 4 tris, 1 draw call TOTAL!)
    const sparkGeo = new THREE.TetrahedronGeometry(0.18, 0);
    const sparkMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.sparkInst = new THREE.InstancedMesh(sparkGeo, sparkMat, MAX_SPARKS);
    this.sparkInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.sparkInst.frustumCulled = false;

    this.sparks = Array.from({ length: MAX_SPARKS }, (_, i) => {
      this.sparkInst.setMatrixAt(i, _zeroMat);
      this.sparkInst.setColorAt(i, _color.setHex(0xffffff));
      return {
        active: false, x: 0, y: 0, z: 0,
        vx: 0, vy: 0, vz: 0, rx: 0, ry: 0,
        scale: 1, life: 0, maxLife: 1
      };
    });
    this.sparkCursor = 0;
    this.activeSparkCount = 0;
    this._sparkColorDirty = false;
    this._sparkFlushNeeded = false;
    this.scene.add(this.sparkInst);

    // 2. Instanced shockwave rings (1 draw call TOTAL for all 28 shockwaves!)
    const ringGeo = new THREE.RingGeometry(0.72, 1.0, 28);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    this.ringInst = new THREE.InstancedMesh(ringGeo, ringMat, MAX_RINGS);
    this.ringInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.ringInst.frustumCulled = false;
    this.rings = Array.from({ length: MAX_RINGS }, (_, i) => {
      this.ringInst.setMatrixAt(i, _zeroMat);
      this.ringInst.setColorAt(i, _whiteColor);
      return { active: false, x: 0, y: 0, z: 0, maxRadius: 10, life: 0, maxLife: 0.5 };
    });
    this._ringCursor = 0;
    this._activeRings = 0;
    this._ringColorDirty = false;
    this.scene.add(this.ringInst);

    // 3. Pooled elimination beams
    const beamGeo = new THREE.CylinderGeometry(0.4, 1.35, 36, 12, 1, true);
    this.beamPool = Array.from({ length: MAX_BEAMS }, () => {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xc77dff,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      const mesh = new THREE.Mesh(beamGeo, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      return { mesh, mat, active: false, life: 0, maxLife: 1.1 };
    });

    // 3b. Pooled 3D Collimated Dual-Cylinder Plasma Beams (Iron Man Plasma Beam, Chain Lightning, Siege Rail!)
    const pCoreGeo = new THREE.CylinderGeometry(0.18, 0.24, 1, 10, 1, false);
    pCoreGeo.rotateX(Math.PI / 2);
    pCoreGeo.translate(0, 0, 0.5);
    const pOuterGeo = new THREE.CylinderGeometry(0.46, 0.62, 1, 12, 1, true);
    pOuterGeo.rotateX(Math.PI / 2);
    pOuterGeo.translate(0, 0, 0.5);
    this.plasmaBeams = Array.from({ length: 10 }, () => {
      const group = new THREE.Group();
      const cMat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      const oMat = new THREE.MeshBasicMaterial({
        color: 0x38e8ff,
        transparent: true,
        opacity: 0.62,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      group.add(new THREE.Mesh(pCoreGeo, cMat), new THREE.Mesh(pOuterGeo, oMat));
      group.visible = false;
      this.scene.add(group);
      return { group, cMat, oMat, active: false, life: 0, maxLife: 0.36, length: 18, width: 1 };
    });
    this._plasmaBeamCursor = 0;

    // 4. Instanced white impact flash spheres (1 draw call TOTAL!)
    const flashGeo = new THREE.IcosahedronGeometry(1, 1);
    const flashMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    this.flashInst = new THREE.InstancedMesh(flashGeo, flashMat, MAX_FLASHES);
    this.flashInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.flashInst.frustumCulled = false;
    this.flashes = Array.from({ length: MAX_FLASHES }, (_, i) => {
      this.flashInst.setMatrixAt(i, _zeroMat);
      this.flashInst.setColorAt(i, _whiteColor);
      return { active: false, x: 0, y: 0, z: 0, maxScale: 3.2, life: 0, maxLife: 0.14, color: 0xffffff };
    });
    this._flashCursor = 0;
    this._activeFlashes = 0;
    this._flashColorDirty = false;
    this.scene.add(this.flashInst);

    this.impactLight = new THREE.PointLight(0xffffff, 0, 24, 1.8);
    if (QUALITY.enablePointLights) this.scene.add(this.impactLight);
    this._impactLightLife = 0;

    // 5. Procedural cracked-floor crater texture + pooled decals ("Break the floor")
    this._craterTex = this._makeCraterTexture();
    const craterGeo = new THREE.PlaneGeometry(1, 1);
    this.craterPool = Array.from({ length: MAX_CRATERS }, () => {
      const mat = new THREE.MeshBasicMaterial({
        map: this._craterTex,
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2
      });
      const mesh = new THREE.Mesh(craterGeo, mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.y = 0.09;
      mesh.visible = false;
      this.scene.add(mesh);
      return { mesh, mat, active: false, life: 0, maxLife: 12 };
    });
    this._craterCursor = 0;

    // 6. Instanced shattered floor stone debris chunks (lightweight Lambert!)
    const debrisGeo = new THREE.DodecahedronGeometry(0.28, 0);
    const debrisMat = new THREE.MeshLambertMaterial({ color: 0x455068 });
    this.debrisInst = new THREE.InstancedMesh(debrisGeo, debrisMat, MAX_DEBRIS);
    this.debrisInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.debrisInst.frustumCulled = false;
    this.debris = Array.from({ length: MAX_DEBRIS }, (_, i) => {
      this.debrisInst.setMatrixAt(i, _zeroMat);
      return {
        active: false, x: 0, y: 0, z: 0,
        vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, rz: 0,
        vrx: 0, vry: 0, scale: 1, life: 0, maxLife: 1.5
      };
    });
    this._debrisCursor = 0;
    this._activeDebris = 0;
    this._lastFlashAt = 0;
    this._lastCraterAt = 0;
    this.scene.add(this.debrisInst);
  }

  prewarm(renderer, camera) {
    const c = this.craterPool[0];
    const b = this.beamPool[0];
    const prev = [c.mesh.visible, b.mesh.visible];
    c.mesh.visible = b.mesh.visible = true;
    c.mesh.position.set(0, -100, 0);
    b.mesh.position.set(0, -100, 0);
    renderer.compile(this.scene, camera);
    c.mesh.visible = prev[0];
    b.mesh.visible = prev[1];
    if (renderer.initTexture) renderer.initTexture(this._craterTex);
  }

  _makeCraterTexture() {
    const size = QUALITY.id === 'low' ? 128 : 256;
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const ctx = c.getContext('2d');
    const cx = size / 2;
    const cy = size / 2;

    const grad = ctx.createRadialGradient(cx, cy, 4, cx, cy, cx * 0.92);
    grad.addColorStop(0, 'rgba(5, 6, 10, 0.96)');
    grad.addColorStop(0.32, 'rgba(18, 12, 22, 0.85)');
    grad.addColorStop(0.68, 'rgba(20, 22, 30, 0.35)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    ctx.lineCap = 'round';
    const branches = 10;
    for (let i = 0; i < branches; i++) {
      let a = (i / branches) * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
      let px = cx, py = cy;
      const len = size * (0.2 + Math.random() * 0.25);
      ctx.beginPath(); ctx.moveTo(px, py);
      for (let s = 1; s <= 5; s++) {
        a += (Math.random() - 0.5) * 0.55;
        px += Math.cos(a) * (len / 5);
        py += Math.sin(a) * (len / 5);
        ctx.lineTo(px, py);
      }
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.92)'; ctx.lineWidth = Math.max(2, size * 0.017); ctx.stroke();
      ctx.strokeStyle = 'rgba(255, 220, 140, 0.32)'; ctx.lineWidth = Math.max(1, size * 0.006); ctx.stroke();
    }

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  whiteFlash(pos, scale = 3.2, color = 0xffffff, life = 0.14) {
    const now = performance.now();
    if (now - this._lastFlashAt < 55) return;
    this._lastFlashAt = now;

    const idx = this._flashCursor;
    this._flashCursor = (this._flashCursor + 1) % MAX_FLASHES;
    const f = this.flashes[idx];
    if (!f.active) this._activeFlashes++;
    f.active = true;
    f.x = pos.x; f.y = pos.y; f.z = pos.z;
    f.maxScale = scale;
    f.life = life;
    f.maxLife = life;
    f.color = color;
    this.flashInst.setColorAt(idx, _whiteColor);
    this._flashColorDirty = true;

    if (QUALITY.enablePointLights) {
      this.impactLight.position.set(pos.x, pos.y + 0.4, pos.z);
      this.impactLight.color.setHex(color);
      this.impactLight.intensity = Math.min(30, scale * 7);
      this._impactLightLife = 0.12;
    }
  }

  plasmaBeam(origin, dir, length = 18, color = 0x38e8ff, width = 1.0, dur = 0.36) {
    if (!this.plasmaBeams || this.plasmaBeams.length === 0) return;
    const pb = this.plasmaBeams[this._plasmaBeamCursor];
    this._plasmaBeamCursor = (this._plasmaBeamCursor + 1) % this.plasmaBeams.length;
    pb.active = true;
    pb.life = dur;
    pb.maxLife = dur;
    pb.length = Math.max(1.5, length);
    pb.width = width;
    pb.oMat.color.setHex(color);
    pb.cMat.color.setHex(0xffffff);
    pb.group.position.set(origin.x, origin.y, origin.z);
    pb.group.lookAt(origin.x + dir.x * 10, origin.y + dir.y * 10, origin.z + dir.z * 10);
    pb.group.scale.set(width, width, pb.length);
    pb.group.visible = true;
  }

  burstAllWays(pos, color = 0x27f584, count = 18, speed = 15, life = 0.45) {
    const cap = QUALITY.id === 'low' ? Math.ceil(count * 0.55) : count;
    _color.setHex(color);
    for (let i = 0; i < cap; i++) {
      const idx = this.sparkCursor;
      this.sparkCursor = (this.sparkCursor + 1) % MAX_SPARKS;
      const p = this.sparks[idx];
      if (!p.active) this.activeSparkCount++;
      p.active = true;
      p.x = pos.x; p.y = pos.y; p.z = pos.z;
      p.scale = 0.78 + Math.random() * 1.1;
      const u = Math.random() * 2 - 1;
      const theta = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.max(0, 1 - u * u));
      const sp = speed * (0.45 + Math.random() * 0.9);
      p.vx = r * Math.cos(theta) * sp;
      p.vy = u * sp;
      p.vz = r * Math.sin(theta) * sp;
      p.rx = Math.random() * 6;
      p.ry = Math.random() * 6;
      p.life = life * (0.7 + Math.random() * 0.5);
      p.maxLife = p.life;
      this.sparkInst.setColorAt(idx, _color);
    }
    this._sparkColorDirty = true;
    this._sparkFlushNeeded = true;
  }

  tornTrail(pos, velDir, color = 0x27f584, radius = 0.4, count = 1) {
    const cap = QUALITY.id === 'low' ? 1 : count;
    _color.setHex(color);
    _tmpColor.copy(_color).lerp(_whiteColor, 0.35);
    for (let i = 0; i < cap; i++) {
      const idx = this.sparkCursor;
      this.sparkCursor = (this.sparkCursor + 1) % MAX_SPARKS;
      const p = this.sparks[idx];
      if (!p.active) this.activeSparkCount++;
      p.active = true;
      const jitter = radius * 1.15;
      p.x = pos.x + (Math.random() - 0.5) * jitter;
      p.y = pos.y + (Math.random() - 0.5) * jitter;
      p.z = pos.z + (Math.random() - 0.5) * jitter;
      p.scale = 0.46 + radius * 0.85 + Math.random() * 0.38;
      const tear = 3.2 + radius * 4.5;
      p.vx = -velDir.x * 2.5 + (Math.random() - 0.5) * tear;
      p.vy = -velDir.y * 2.5 + (Math.random() - 0.5) * tear;
      p.vz = -velDir.z * 2.5 + (Math.random() - 0.5) * tear;
      p.rx = Math.random() * 6;
      p.ry = Math.random() * 6;
      p.life = 0.2 + Math.random() * 0.12;
      p.maxLife = p.life;
      this.sparkInst.setColorAt(idx, i === 0 ? _color : _tmpColor);
    }
    this._sparkColorDirty = true;
    this._sparkFlushNeeded = true;
  }

  breakFloor(x, z, size = 5.5, debrisCount = 8) {
    const now = performance.now();
    if (now - this._lastCraterAt < 110) return;
    this._lastCraterAt = now;

    const slot = this.craterPool[this._craterCursor];
    this._craterCursor = (this._craterCursor + 1) % MAX_CRATERS;
    slot.active = true;
    slot.life = 12;
    slot.maxLife = 12;
    slot.mat.opacity = 0.92;
    slot.mesh.position.set(x, 0.095, z);
    slot.mesh.rotation.z = Math.random() * Math.PI * 2;
    slot.mesh.scale.setScalar(size);
    slot.mesh.visible = true;

    const cap = QUALITY.id === 'low' ? Math.min(4, debrisCount) : debrisCount;
    for (let i = 0; i < cap; i++) {
      const idx = this._debrisCursor;
      this._debrisCursor = (this._debrisCursor + 1) % MAX_DEBRIS;
      const d = this.debris[idx];
      if (!d.active) this._activeDebris++;
      d.active = true;
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * (size * 0.28);
      d.x = x + Math.cos(a) * r;
      d.y = 0.15;
      d.z = z + Math.sin(a) * r;
      const outSp = 4 + Math.random() * 9;
      d.vx = Math.cos(a) * outSp;
      d.vy = 7 + Math.random() * 11;
      d.vz = Math.sin(a) * outSp;
      d.rx = Math.random() * 6; d.ry = Math.random() * 6; d.rz = Math.random() * 6;
      d.vrx = (Math.random() - 0.5) * 14; d.vry = (Math.random() - 0.5) * 14;
      d.scale = 0.65 + Math.random() * 1.1;
      d.life = 0.95 + Math.random() * 0.5;
      d.maxLife = d.life;
    }
  }

  burst(pos, color = 0x27f584, count = 10, speed = 12, life = 0.42) {
    const cap = QUALITY.id === 'low' ? Math.ceil(count * 0.55) : count;
    _color.setHex(color);
    for (let i = 0; i < cap; i++) {
      const idx = this.sparkCursor;
      this.sparkCursor = (this.sparkCursor + 1) % MAX_SPARKS;
      const p = this.sparks[idx];
      if (!p.active) this.activeSparkCount++;
      p.active = true;
      p.x = pos.x; p.y = pos.y; p.z = pos.z;
      p.scale = 0.55 + Math.random() * 0.95;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.random() * Math.PI * 0.85;
      const sp = speed * (0.4 + Math.random() * 0.85);
      p.vx = Math.sin(phi) * Math.cos(theta) * sp;
      p.vy = Math.cos(phi) * sp * 0.85 + 2.2;
      p.vz = Math.sin(phi) * Math.sin(theta) * sp;
      p.rx = Math.random() * 3; p.ry = Math.random() * 3;
      p.life = life; p.maxLife = life;
      this.sparkInst.setColorAt(idx, _color);
    }
    this._sparkColorDirty = true;
    this._sparkFlushNeeded = true;
  }

  shockwave(pos, color = 0x27f584, maxRadius = 12, life = 0.55) {
    const idx = this._ringCursor;
    this._ringCursor = (this._ringCursor + 1) % MAX_RINGS;
    const r = this.rings[idx];
    if (!r.active) this._activeRings++;
    r.active = true;
    r.x = pos.x;
    r.y = Math.max(0.22, pos.y * 0.15 + 0.18);
    r.z = pos.z;
    r.maxRadius = maxRadius;
    r.life = life;
    r.maxLife = life;
    _color.setHex(color);
    this.ringInst.setColorAt(idx, _color);
    this._ringColorDirty = true;
  }

  eliminationPillar(pos, color = 0xc77dff) {
    let slot = this.beamPool.find(b => !b.active) || this.beamPool[0];
    slot.active = true;
    slot.life = 1.1; slot.maxLife = 1.1;
    slot.mat.color.setHex(color);
    slot.mat.opacity = 0.72;
    slot.mesh.position.set(pos.x, 18, pos.z);
    slot.mesh.scale.set(1, 1, 1);
    slot.mesh.visible = true;

    this.shockwave(pos, color, 9, 0.7);
    _pos.set(pos.x, 1.5, pos.z);
    this.burst(_pos, color, 20, 15, 0.65);
  }

  update(dt) {
    // 1. Instanced sparks
    if (this.activeSparkCount > 0 || this._sparkFlushNeeded) {
      for (let i = 0; i < MAX_SPARKS; i++) {
        const p = this.sparks[i];
        if (!p.active) continue;
        p.life -= dt;
        if (p.life <= 0) {
          p.active = false;
          this.activeSparkCount--;
          this.sparkInst.setMatrixAt(i, _zeroMat);
          continue;
        }
        p.vy -= 16 * dt;
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        p.rx += dt * 7; p.ry += dt * 5;
        const s = p.scale * (p.life / p.maxLife);
        _pos.set(p.x, p.y, p.z);
        _euler.set(p.rx, p.ry, 0);
        _quat.setFromEuler(_euler);
        _scale.setScalar(s);
        _mat4.compose(_pos, _quat, _scale);
        this.sparkInst.setMatrixAt(i, _mat4);
      }
      this.sparkInst.instanceMatrix.needsUpdate = true;
      if (this._sparkColorDirty && this.sparkInst.instanceColor) {
        this.sparkInst.instanceColor.needsUpdate = true;
        this._sparkColorDirty = false;
      }
      this._sparkFlushNeeded = false;
    }

    // 2. Instanced shockwave rings
    if (this._activeRings > 0 || this._ringColorDirty) {
      for (let i = 0; i < MAX_RINGS; i++) {
        const r = this.rings[i];
        if (!r.active) continue;
        r.life -= dt;
        if (r.life <= 0) {
          r.active = false;
          this._activeRings--;
          this.ringInst.setMatrixAt(i, _zeroMat);
          continue;
        }
        const t = 1 - r.life / r.maxLife;
        const rad = 0.5 + t * r.maxRadius;
        _pos.set(r.x, r.y, r.z);
        _scale.set(rad, rad, 1);
        _mat4.compose(_pos, _flatQuat, _scale);
        this.ringInst.setMatrixAt(i, _mat4);
      }
      this.ringInst.instanceMatrix.needsUpdate = true;
      if (this._ringColorDirty && this.ringInst.instanceColor) {
        this.ringInst.instanceColor.needsUpdate = true;
        this._ringColorDirty = false;
      }
    }

    // 3. Beams
    for (let i = 0; i < MAX_BEAMS; i++) {
      const b = this.beamPool[i];
      if (!b.active) continue;
      b.life -= dt;
      if (b.life <= 0) { b.active = false; b.mesh.visible = false; continue; }
      const p = b.life / b.maxLife;
      b.mat.opacity = p * 0.72;
      b.mesh.scale.set(p * 1.15 + 0.12, 1, p * 1.15 + 0.12);
    }

    // 3b. Collimated 3D Plasma Beams
    for (let i = 0; i < this.plasmaBeams.length; i++) {
      const pb = this.plasmaBeams[i];
      if (!pb.active) continue;
      pb.life -= dt;
      if (pb.life <= 0) {
        pb.active = false;
        pb.group.visible = false;
        continue;
      }
      const bt = 1 - pb.life / pb.maxLife;
      const w = pb.width * (bt < 0.18 ? 1.25 : Math.max(0.06, 1.25 * (1 - (bt - 0.18) / 0.82)));
      pb.group.scale.set(w, w, pb.length);
      pb.cMat.opacity = (1 - bt) * 0.96;
      pb.oMat.opacity = (1 - bt) * 0.65;
    }

    // 4. Instanced white flashes
    if (this._activeFlashes > 0 || this._flashColorDirty) {
      for (let i = 0; i < MAX_FLASHES; i++) {
        const f = this.flashes[i];
        if (!f.active) continue;
        f.life -= dt;
        if (f.life <= 0) {
          f.active = false;
          this._activeFlashes--;
          this.flashInst.setMatrixAt(i, _zeroMat);
          continue;
        }
        const p = f.life / f.maxLife;
        if (p < 0.72) {
          _color.setHex(f.color);
          this.flashInst.setColorAt(i, _color);
          this._flashColorDirty = true;
        }
        _pos.set(f.x, f.y, f.z);
        _scale.setScalar(f.maxScale * (0.45 + (1 - p) * 0.85) * Math.max(0.25, p));
        _mat4.compose(_pos, _quat.identity(), _scale);
        this.flashInst.setMatrixAt(i, _mat4);
      }
      this.flashInst.instanceMatrix.needsUpdate = true;
      if (this._flashColorDirty && this.flashInst.instanceColor) {
        this.flashInst.instanceColor.needsUpdate = true;
        this._flashColorDirty = false;
      }
    }

    if (QUALITY.enablePointLights && this._impactLightLife > 0) {
      this._impactLightLife -= dt;
      this.impactLight.intensity = this._impactLightLife <= 0 ? 0 : this.impactLight.intensity * Math.max(0, this._impactLightLife / 0.12);
    }

    // 5. Craters
    for (let i = 0; i < MAX_CRATERS; i++) {
      const c = this.craterPool[i];
      if (!c.active) continue;
      c.life -= dt;
      if (c.life <= 0) { c.active = false; c.mesh.visible = false; continue; }
      c.mat.opacity = c.life < 2.2 ? (c.life / 2.2) * 0.92 : 0.92;
    }

    // 6. Instanced debris chunks
    if (this._activeDebris > 0) {
      for (let i = 0; i < MAX_DEBRIS; i++) {
        const d = this.debris[i];
        if (!d.active) continue;
        d.life -= dt;
        if (d.life <= 0) {
          d.active = false;
          this._activeDebris--;
          this.debrisInst.setMatrixAt(i, _zeroMat);
          continue;
        }
        d.vy -= 26 * dt;
        d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt;
        if (d.y < 0.12 && d.vy < 0) { d.y = 0.12; d.vy = -d.vy * 0.35; d.vx *= 0.65; d.vz *= 0.65; }
        d.rx += d.vrx * dt; d.ry += d.vry * dt;
        const s = d.scale * Math.min(1, d.life / 0.35);
        _pos.set(d.x, d.y, d.z);
        _euler.set(d.rx, d.ry, d.rz);
        _quat.setFromEuler(_euler);
        _scale.setScalar(s);
        _mat4.compose(_pos, _quat, _scale);
        this.debrisInst.setMatrixAt(i, _mat4);
      }
      this.debrisInst.instanceMatrix.needsUpdate = true;
    }
  }
}
