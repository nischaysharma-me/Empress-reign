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
const _euler = new THREE.Euler();
const _pos = new THREE.Vector3();
const _scale = new THREE.Vector3();
const _color = new THREE.Color();
const _tmpColor = new THREE.Color();
const _whiteColor = new THREE.Color(0xffffff);
const _zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);

/**
 * Zero-allocation instanced & object-pooled VFX manager.
 * Renders up to 512 3D sparks in 1 single InstancedMesh draw call.
 */
export class EffectsManager {
  constructor(scene) {
    this.scene = scene;

    // 1. Instanced sparks pool (1 draw call total!)
    const sparkGeo = new THREE.OctahedronGeometry(0.18, 0);
    const sparkMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.sparkInst = new THREE.InstancedMesh(sparkGeo, sparkMat, MAX_SPARKS);
    this.sparkInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.sparkInst.frustumCulled = false;

    this.sparks = Array.from({ length: MAX_SPARKS }, (_, i) => {
      this.sparkInst.setMatrixAt(i, _zeroMat);
      this.sparkInst.setColorAt(i, _color.setHex(0xffffff));
      return {
        active: false,
        x: 0, y: 0, z: 0,
        vx: 0, vy: 0, vz: 0,
        rx: 0, ry: 0,
        scale: 1,
        life: 0,
        maxLife: 1
      };
    });
    this.sparkCursor = 0;
    this.activeSparkCount = 0;
    this._sparkColorDirty = false;
    this.scene.add(this.sparkInst);

    // 2. Pooled shockwave rings
    const ringGeo = new THREE.RingGeometry(0.72, 1.0, 40);
    this.ringPool = Array.from({ length: MAX_RINGS }, () => {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x27f584,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      const mesh = new THREE.Mesh(ringGeo, mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.visible = false;
      this.scene.add(mesh);
      return { mesh, mat, active: false, maxRadius: 10, life: 0, maxLife: 0.5 };
    });

    // 3. Pooled elimination beams
    const beamGeo = new THREE.CylinderGeometry(0.4, 1.35, 36, 16, 1, true);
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

    // 4. Pooled white impact flash spheres + flash light ("White Flash First")
    const flashGeo = new THREE.SphereGeometry(1, 14, 12);
    this.flashPool = Array.from({ length: MAX_FLASHES }, () => {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 1,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      const mesh = new THREE.Mesh(flashGeo, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      return { mesh, mat, active: false, maxScale: 3.5, life: 0, maxLife: 0.14 };
    });
    this.impactLight = new THREE.PointLight(0xffffff, 0, 28, 1.6);
    this.scene.add(this.impactLight);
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

    // 6. Instanced shattered floor stone debris chunks (lightweight Lambert avoids PBR stall)
    const debrisGeo = new THREE.DodecahedronGeometry(0.28, 0);
    const debrisMat = new THREE.MeshLambertMaterial({ color: 0x455068 });
    this.debrisInst = new THREE.InstancedMesh(debrisGeo, debrisMat, MAX_DEBRIS);
    this.debrisInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.debrisInst.frustumCulled = false;
    this.debris = Array.from({ length: MAX_DEBRIS }, (_, i) => {
      this.debrisInst.setMatrixAt(i, _zeroMat);
      return {
        active: false,
        x: 0, y: 0, z: 0,
        vx: 0, vy: 0, vz: 0,
        rx: 0, ry: 0, rz: 0,
        vrx: 0, vry: 0,
        scale: 1,
        life: 0,
        maxLife: 1.5
      };
    });
    this._debrisCursor = 0;
    this._activeDebris = 0;
    this._lastFlashAt = 0;
    this._lastCraterAt = 0;
    this.scene.add(this.debrisInst);
  }

  /**
   * Forces GPU shader compilation & crater texture upload during loading
   * so the very first Blast attack NEVER hitches/freezes a frame.
   */
  prewarm(renderer, camera) {
    const f = this.flashPool[0];
    const c = this.craterPool[0];
    const r = this.ringPool[0];
    const b = this.beamPool[0];
    const prev = [f.mesh.visible, c.mesh.visible, r.mesh.visible, b.mesh.visible];
    f.mesh.visible = c.mesh.visible = r.mesh.visible = b.mesh.visible = true;
    f.mesh.position.set(0, -100, 0);
    c.mesh.position.set(0, -100, 0);
    r.mesh.position.set(0, -100, 0);
    b.mesh.position.set(0, -100, 0);
    renderer.compile(this.scene, camera);
    f.mesh.visible = prev[0];
    c.mesh.visible = prev[1];
    r.mesh.visible = prev[2];
    b.mesh.visible = prev[3];
    // Pre-upload procedural crater texture immediately
    if (renderer.initTexture) renderer.initTexture(this._craterTex);
  }

  _makeCraterTexture() {
    const size = 256;
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const ctx = c.getContext('2d');
    const cx = size / 2;
    const cy = size / 2;

    // Dark scorched center radial gradient
    const grad = ctx.createRadialGradient(cx, cy, 4, cx, cy, cx * 0.92);
    grad.addColorStop(0, 'rgba(5, 6, 10, 0.96)');
    grad.addColorStop(0.32, 'rgba(18, 12, 22, 0.85)');
    grad.addColorStop(0.68, 'rgba(20, 22, 30, 0.35)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    // Jagged radiating crack fractures
    ctx.lineCap = 'round';
    const branches = 11;
    for (let i = 0; i < branches; i++) {
      let a = (i / branches) * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
      let px = cx;
      let py = cy;
      let len = 52 + Math.random() * 64;
      ctx.beginPath();
      ctx.moveTo(px, py);
      const segs = 5;
      for (let s = 1; s <= segs; s++) {
        a += (Math.random() - 0.5) * 0.55;
        px += Math.cos(a) * (len / segs);
        py += Math.sin(a) * (len / segs);
        ctx.lineTo(px, py);
      }
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.92)';
      ctx.lineWidth = 4.5;
      ctx.stroke();

      // Glowing magma/arcane rim inside fracture
      ctx.strokeStyle = 'rgba(255, 220, 140, 0.32)';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  whiteFlash(pos, scale = 3.2, color = 0xffffff, dur = 0.14) {
    const now = performance.now();
    if (now - this._lastFlashAt < 55) return;
    this._lastFlashAt = now;

    const slot = this.flashPool.find(f => !f.active) || this.flashPool[0];
    slot.active = true;
    slot.maxScale = scale;
    slot.life = dur;
    slot.maxLife = dur;
    slot.mat.color.setHex(0xffffff);
    slot.mat.opacity = 1.0;
    slot.mesh.position.copy(pos);
    slot.mesh.scale.setScalar(scale * 0.35);
    slot.mesh.visible = true;

    this.impactLight.position.copy(pos);
    this.impactLight.color.setHex(color);
    this.impactLight.intensity = 28;
    this._impactLightLife = 0.12;
  }

  burstAllWays(pos, color = 0x27f584, count = 28, speed = 18, life = 0.52) {
    _color.setHex(color);
    for (let i = 0; i < count; i++) {
      const idx = this.sparkCursor;
      this.sparkCursor = (this.sparkCursor + 1) % MAX_SPARKS;
      const p = this.sparks[idx];
      if (!p.active) this.activeSparkCount++;
      p.active = true;
      p.x = pos.x;
      p.y = pos.y;
      p.z = pos.z;
      p.scale = 0.85 + Math.random() * 1.35;
      // Uniform full-sphere 360° burst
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
  }

  tornTrail(pos, velDir, color = 0x27f584, radius = 0.4, count = 2) {
    _color.setHex(color);
    _tmpColor.copy(_color).lerp(_whiteColor, 0.35);
    for (let i = 0; i < count; i++) {
      const idx = this.sparkCursor;
      this.sparkCursor = (this.sparkCursor + 1) % MAX_SPARKS;
      const p = this.sparks[idx];
      if (!p.active) this.activeSparkCount++;
      p.active = true;
      const jitter = radius * 1.15;
      p.x = pos.x + (Math.random() - 0.5) * jitter;
      p.y = pos.y + (Math.random() - 0.5) * jitter;
      p.z = pos.z + (Math.random() - 0.5) * jitter;
      p.scale = 0.48 + radius * 0.95 + Math.random() * 0.45;
      // Torn jagged lateral shear backwards along wake
      const tear = 3.2 + radius * 4.5;
      p.vx = -velDir.x * 2.5 + (Math.random() - 0.5) * tear;
      p.vy = -velDir.y * 2.5 + (Math.random() - 0.5) * tear;
      p.vz = -velDir.z * 2.5 + (Math.random() - 0.5) * tear;
      p.rx = Math.random() * 6;
      p.ry = Math.random() * 6;
      p.life = 0.22 + Math.random() * 0.14;
      p.maxLife = p.life;
      // Zero-alloc alternating bright core & torn ember tint
      this.sparkInst.setColorAt(idx, i === 0 ? _color : _tmpColor);
    }
    this._sparkColorDirty = true;
  }

  breakFloor(x, z, size = 5.5, debrisCount = 12) {
    const now = performance.now();
    if (now - this._lastCraterAt < 90) return;
    this._lastCraterAt = now;

    const slot = this.craterPool[this._craterCursor];
    this._craterCursor = (this._craterCursor + 1) % MAX_CRATERS;
    slot.active = true;
    slot.life = 14;
    slot.maxLife = 14;
    slot.mat.opacity = 0.95;
    slot.mesh.position.set(x, 0.095, z);
    slot.mesh.rotation.z = Math.random() * Math.PI * 2;
    slot.mesh.scale.setScalar(size);
    slot.mesh.visible = true;

    // Erupt jagged stone chunks upward from the broken floor
    for (let i = 0; i < debrisCount; i++) {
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
      d.rx = Math.random() * 6;
      d.ry = Math.random() * 6;
      d.rz = Math.random() * 6;
      d.vrx = (Math.random() - 0.5) * 14;
      d.vry = (Math.random() - 0.5) * 14;
      d.scale = 0.65 + Math.random() * 1.15;
      d.life = 1.1 + Math.random() * 0.6;
      d.maxLife = d.life;
    }
  }

  burst(pos, color = 0x27f584, count = 14, speed = 12, life = 0.45) {
    _color.setHex(color);
    for (let i = 0; i < count; i++) {
      const idx = this.sparkCursor;
      this.sparkCursor = (this.sparkCursor + 1) % MAX_SPARKS;
      const p = this.sparks[idx];
      if (!p.active) this.activeSparkCount++;
      p.active = true;
      p.x = pos.x;
      p.y = pos.y;
      p.z = pos.z;
      p.scale = 0.6 + Math.random() * 1.1;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.random() * Math.PI * 0.85;
      const sp = speed * (0.4 + Math.random() * 0.85);
      p.vx = Math.sin(phi) * Math.cos(theta) * sp;
      p.vy = Math.cos(phi) * sp * 0.85 + 2.2;
      p.vz = Math.sin(phi) * Math.sin(theta) * sp;
      p.rx = Math.random() * 3;
      p.ry = Math.random() * 3;
      p.life = life;
      p.maxLife = life;
      this.sparkInst.setColorAt(idx, _color);
    }
    this._sparkColorDirty = true;
  }

  shockwave(pos, color = 0x27f584, maxRadius = 12, life = 0.55) {
    let slot = this.ringPool.find(r => !r.active) || this.ringPool[0];
    slot.active = true;
    slot.maxRadius = maxRadius;
    slot.life = life;
    slot.maxLife = life;
    slot.mat.color.setHex(color);
    slot.mat.opacity = 0.9;
    slot.mesh.position.set(pos.x, Math.max(0.22, pos.y * 0.15 + 0.18), pos.z);
    slot.mesh.scale.setScalar(0.5);
    slot.mesh.visible = true;
  }

  eliminationPillar(pos, color = 0xc77dff) {
    let slot = this.beamPool.find(b => !b.active) || this.beamPool[0];
    slot.active = true;
    slot.life = 1.1;
    slot.maxLife = 1.1;
    slot.mat.color.setHex(color);
    slot.mat.opacity = 0.72;
    slot.mesh.position.set(pos.x, 18, pos.z);
    slot.mesh.scale.set(1, 1, 1);
    slot.mesh.visible = true;

    this.shockwave(pos, color, 9, 0.7);
    _pos.set(pos.x, 1.5, pos.z);
    this.burst(_pos, color, 26, 16, 0.75);
  }

  update(dt) {
    if (this.activeSparkCount > 0) {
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
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        p.rx += dt * 7;
        p.ry += dt * 5;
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
    }

    for (let i = 0; i < MAX_RINGS; i++) {
      const r = this.ringPool[i];
      if (!r.active) continue;
      r.life -= dt;
      if (r.life <= 0) {
        r.active = false;
        r.mesh.visible = false;
        continue;
      }
      const progress = 1 - r.life / r.maxLife;
      r.mesh.scale.setScalar(0.6 + progress * r.maxRadius);
      r.mat.opacity = (1 - progress) * 0.9;
    }

    for (let i = 0; i < MAX_BEAMS; i++) {
      const b = this.beamPool[i];
      if (!b.active) continue;
      b.life -= dt;
      if (b.life <= 0) {
        b.active = false;
        b.mesh.visible = false;
        continue;
      }
      const t = b.life / b.maxLife;
      b.mat.opacity = t * 0.75;
      const w = 1 + (1 - t) * 1.4;
      b.mesh.scale.set(w, 1, w);
    }

    // White impact flash spheres
    for (let i = 0; i < MAX_FLASHES; i++) {
      const f = this.flashPool[i];
      if (!f.active) continue;
      f.life -= dt;
      if (f.life <= 0) {
        f.active = false;
        f.mesh.visible = false;
        continue;
      }
      const p = 1 - f.life / f.maxLife;
      f.mesh.scale.setScalar(f.maxScale * (0.35 + p * 0.85));
      f.mat.opacity = Math.pow(1 - p, 1.6);
    }

    if (this._impactLightLife > 0) {
      this._impactLightLife = Math.max(0, this._impactLightLife - dt);
      this.impactLight.intensity = 28 * (this._impactLightLife / 0.12);
    }

    // Cracked floor craters fade out slowly
    for (let i = 0; i < MAX_CRATERS; i++) {
      const c = this.craterPool[i];
      if (!c.active) continue;
      c.life -= dt;
      if (c.life <= 0) {
        c.active = false;
        c.mesh.visible = false;
        continue;
      }
      c.mat.opacity = c.life < 3 ? (c.life / 3) * 0.95 : 0.95;
    }

    // Shattered floor stone debris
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
        d.x += d.vx * dt;
        d.y += d.vy * dt;
        d.z += d.vz * dt;
        if (d.y < 0.14) {
          d.y = 0.14;
          d.vy = Math.abs(d.vy) * 0.28;
          d.vx *= 0.72;
          d.vz *= 0.72;
        }
        d.rx += d.vrx * dt;
        d.ry += d.vry * dt;
        const sc = d.scale * (d.life < 0.35 ? d.life / 0.35 : 1);
        _pos.set(d.x, d.y, d.z);
        _euler.set(d.rx, d.ry, d.rz);
        _quat.setFromEuler(_euler);
        _scale.setScalar(sc);
        _mat4.compose(_pos, _quat, _scale);
        this.debrisInst.setMatrixAt(i, _mat4);
      }
      this.debrisInst.instanceMatrix.needsUpdate = true;
    }
  }
}
