import initJolt from 'jolt-physics/wasm';
import joltWasmUrl from 'jolt-physics/jolt-physics.wasm.wasm?url';
import * as THREE from 'three';

const LAYER_NON_MOVING = 0;
const LAYER_MOVING = 1;
const NUM_OBJECT_LAYERS = 2;

const MAX_PROPS = 28;
const MAX_DEBRIS_BODIES = 72;

const _mat4 = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _color = new THREE.Color();
const _zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);

/**
 * WebAssembly Jolt Physics wrapper for the Battle Royale arena.
 * Manages:
 *  - Static floor & WFC obstacle rigid bodies
 *  - Dynamic capsule bodies for fighters (gravity, wall slides, jumps, blast impulses)
 *  - Instanced dynamic citadel rubble/rune blocks blasted by fireballs & Ultimates
 */
export class JoltPhysicsWorld {
  constructor(scene) {
    this.scene = scene;
    this.ready = false;
    this.Jolt = null;
    this.joltInterface = null;
    this.physicsSystem = null;
    this.bodyInterface = null;

    this.staticBodyIds = [];
    this.obstacleBodyMap = new Map(); // obstacle -> bodyId
    this.fighterBodies = new Map();   // fighter -> { bodyId, halfH, radius }
    this.props = [];                  // { bodyId, size, hp, maxHp, elem, destroyed }
    this.debris = [];                 // { bodyId, active, sx, sy, sz, life, maxLife }
    this._debrisCursor = 0;

    // Pre-allocated Jolt-driven instanced physics props (1 draw call, per-instance elemental tint!)
    const propGeo = new THREE.BoxGeometry(1, 1, 1);
    const propMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.62,
      metalness: 0.35
    });
    this.propInst = new THREE.InstancedMesh(propGeo, propMat, MAX_PROPS);
    this.propInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.propInst.castShadow = true;
    this.propInst.receiveShadow = true;
    this.propInst.frustumCulled = false;
    _color.setHex(0x45536e);
    for (let i = 0; i < MAX_PROPS; i++) {
      this.propInst.setMatrixAt(i, _zeroMat);
      this.propInst.setColorAt(i, _color);
    }
    this.scene.add(this.propInst);

    // Pre-allocated 72-body Jolt WASM fracture rubble pool (1 draw call!)
    const debMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.58,
      metalness: 0.25,
      emissive: 0x111111
    });
    this.debrisInst = new THREE.InstancedMesh(propGeo, debMat, MAX_DEBRIS_BODIES);
    this.debrisInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.debrisInst.castShadow = false;
    this.debrisInst.receiveShadow = true;
    this.debrisInst.frustumCulled = false;
    for (let i = 0; i < MAX_DEBRIS_BODIES; i++) {
      this.debrisInst.setMatrixAt(i, _zeroMat);
      this.debrisInst.setColorAt(i, _color);
    }
    this.scene.add(this.debrisInst);

    this._tmpRVec = null;
    this._tmpVec = null;
    this._tmpQuat = null;
  }

  async init(onProgress) {
    if (this.ready) return true;
    try {
      if (onProgress) onProgress('Initializing Jolt Physics WASM...', 0.05);
      const Jolt = await initJolt({
        locateFile: () => joltWasmUrl
      });
      this.Jolt = Jolt;

      // Required Jolt settings & layer filters
      const settings = new Jolt.JoltSettings();
      const objFilter = new Jolt.ObjectLayerPairFilterTable(NUM_OBJECT_LAYERS);
      objFilter.EnableCollision(LAYER_NON_MOVING, LAYER_MOVING);
      objFilter.EnableCollision(LAYER_MOVING, LAYER_MOVING);

      const bpInterface = new Jolt.BroadPhaseLayerInterfaceTable(NUM_OBJECT_LAYERS, 2);
      const bpNonMoving = new Jolt.BroadPhaseLayer(0);
      const bpMoving = new Jolt.BroadPhaseLayer(1);
      bpInterface.MapObjectToBroadPhaseLayer(LAYER_NON_MOVING, bpNonMoving);
      bpInterface.MapObjectToBroadPhaseLayer(LAYER_MOVING, bpMoving);
      Jolt.destroy(bpNonMoving);
      Jolt.destroy(bpMoving);

      settings.mObjectLayerPairFilter = objFilter;
      settings.mBroadPhaseLayerInterface = bpInterface;
      settings.mObjectVsBroadPhaseLayerFilter = new Jolt.ObjectVsBroadPhaseLayerFilterTable(
        settings.mBroadPhaseLayerInterface,
        2,
        settings.mObjectLayerPairFilter,
        NUM_OBJECT_LAYERS
      );

      this.joltInterface = new Jolt.JoltInterface(settings);
      Jolt.destroy(settings);

      this.physicsSystem = this.joltInterface.GetPhysicsSystem();
      this.bodyInterface = this.physicsSystem.GetBodyInterface();

      // Snappy action-game gravity
      const grav = new Jolt.Vec3(0, -28.0, 0);
      this.physicsSystem.SetGravity(grav);
      Jolt.destroy(grav);

      // Reusable scratch vectors on WASM heap
      this._tmpRVec = new Jolt.RVec3(0, 0, 0);
      this._tmpVec = new Jolt.Vec3(0, 0, 0);
      this._tmpQuat = new Jolt.Quat(0, 0, 0, 1);

      // Permanent static arena floor slab (top surface squarely at y = 0)
      this._buildFloor();

      this.ready = true;
      return true;
    } catch (err) {
      console.warn('Jolt Physics failed to initialize, using fallback kinematics:', err);
      return false;
    }
  }

  _buildFloor() {
    const Jolt = this.Jolt;
    const halfExt = new Jolt.Vec3(128, 2.0, 128);
    const shape = new Jolt.BoxShape(halfExt, 0.05);
    const pos = new Jolt.RVec3(0, -2.0, 0);
    const rot = Jolt.Quat.prototype.sIdentity();
    const cs = new Jolt.BodyCreationSettings(
      shape, pos, rot, Jolt.EMotionType_Static, LAYER_NON_MOVING
    );
    cs.mFriction = 0.82;
    cs.mRestitution = 0.15;
    const body = this.bodyInterface.CreateBody(cs);
    this.bodyInterface.AddBody(body.GetID(), Jolt.EActivation_DontActivate);
    this.floorBodyId = body.GetID();
    Jolt.destroy(cs);
    Jolt.destroy(pos);
    Jolt.destroy(halfExt);
  }

  syncArenaObstacles(obstacles) {
    if (!this.ready) return;
    const Jolt = this.Jolt;

    for (let i = 0; i < this.staticBodyIds.length; i++) {
      const id = this.staticBodyIds[i];
      this.bodyInterface.RemoveBody(id);
      this.bodyInterface.DestroyBody(id);
    }
    this.staticBodyIds = [];
    this.obstacleBodyMap.clear();

    const rot = Jolt.Quat.prototype.sIdentity();
    for (let i = 0; i < obstacles.length; i++) {
      const o = obstacles[i];
      if (o.destroyed) continue;
      const halfH = Math.max(0.5, (o.height || 4.6) * 0.5);
      let shape;
      if (o.boxW && o.boxD) {
        const he = new Jolt.Vec3(o.boxW * 0.5, halfH, o.boxD * 0.5);
        shape = new Jolt.BoxShape(he, 0.05);
        Jolt.destroy(he);
      } else {
        shape = new Jolt.CylinderShape(halfH, Math.max(0.5, o.radius), 0.05);
      }
      const pos = new Jolt.RVec3(o.x, halfH, o.z);
      const cs = new Jolt.BodyCreationSettings(
        shape, pos, rot, Jolt.EMotionType_Static, LAYER_NON_MOVING
      );
      cs.mFriction = 0.55;
      cs.mRestitution = 0.2;
      const body = this.bodyInterface.CreateBody(cs);
      const id = body.GetID();
      this.bodyInterface.AddBody(id, Jolt.EActivation_DontActivate);
      this.staticBodyIds.push(id);
      this.obstacleBodyMap.set(o, id);
      Jolt.destroy(cs);
      Jolt.destroy(pos);
    }
  }

  removeObstacleBody(obs) {
    if (!this.ready || !obs) return;
    const id = this.obstacleBodyMap.get(obs);
    if (!id) return;
    this.obstacleBodyMap.delete(obs);
    const idx = this.staticBodyIds.indexOf(id);
    if (idx >= 0) this.staticBodyIds.splice(idx, 1);
    this.bodyInterface.RemoveBody(id);
    this.bodyInterface.DestroyBody(id);
  }

  clearProps() {
    if (!this.ready) return;
    for (let i = 0; i < this.props.length; i++) {
      if (this.props[i].bodyId) {
        this.bodyInterface.RemoveBody(this.props[i].bodyId);
        this.bodyInterface.DestroyBody(this.props[i].bodyId);
      }
      this.propInst.setMatrixAt(i, _zeroMat);
    }
    this.props = [];
    this.propInst.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < this.debris.length; i++) {
      if (this.debris[i].bodyId) {
        this.bodyInterface.RemoveBody(this.debris[i].bodyId);
        this.bodyInterface.DestroyBody(this.debris[i].bodyId);
      }
      this.debrisInst.setMatrixAt(i, _zeroMat);
    }
    this.debris = [];
    this._debrisCursor = 0;
    this.debrisInst.instanceMatrix.needsUpdate = true;
  }

  spawnArenaProps(arena, count = 18) {
    if (!this.ready) return;
    this.clearProps();
    const Jolt = this.Jolt;
    const total = Math.min(count, MAX_PROPS);
    const rot = Jolt.Quat.prototype.sIdentity();

    for (let i = 0; i < total; i++) {
      const a = (i / total) * Math.PI * 2 + 0.17;
      const r = 13 + (i % 3) * 14;
      let px = Math.cos(a) * r;
      let pz = Math.sin(a) * r;
      const safe = arena.resolveMovement(px, pz, 1.4);
      px = safe.x;
      pz = safe.z;

      const size = 1.05 + (i % 3) * 0.35;
      const half = size * 0.5;
      const halfExt = new Jolt.Vec3(half, half, half);
      const shape = new Jolt.BoxShape(halfExt, 0.05);
      const pos = new Jolt.RVec3(px, half + 2.5 + (i % 4) * 0.6, pz);
      const cs = new Jolt.BodyCreationSettings(
        shape, pos, rot, Jolt.EMotionType_Dynamic, LAYER_MOVING
      );
      cs.mFriction = 0.68;
      cs.mRestitution = 0.32;
      cs.mLinearDamping = 0.18;
      cs.mAngularDamping = 0.2;
      cs.mOverrideMassProperties = Jolt.EOverrideMassProperties_CalculateInertia;
      cs.mMassPropertiesOverride.mMass = 22 * size;

      const body = this.bodyInterface.CreateBody(cs);
      const id = body.GetID();
      this.bodyInterface.AddBody(id, Jolt.EActivation_Activate);
      this.props.push({ bodyId: id, size, hp: 65, maxHp: 65, elem: '', destroyed: false });
      this.propInst.setColorAt(i, _color.setHex(0x45536e));

      Jolt.destroy(cs);
      Jolt.destroy(pos);
      Jolt.destroy(halfExt);
    }
    if (this.propInst.instanceColor) this.propInst.instanceColor.needsUpdate = true;
  }

  spawnFractureDebris(x, y, z, dir, count = 5, baseSize = 0.62, elem = '') {
    if (!this.ready) return;
    const Jolt = this.Jolt;
    const rot = Jolt.Quat.prototype.sIdentity();
    const colHex = elem === 'lava' ? 0xff4d0a : (elem === 'ice' ? 0x67e8f9 : (elem === 'lightning' ? 0xa855f7 : 0x3b475e));

    for (let k = 0; k < count; k++) {
      const idx = this._debrisCursor;
      this._debrisCursor = (this._debrisCursor + 1) % MAX_DEBRIS_BODIES;
      const old = this.debris[idx];
      if (old && old.bodyId) {
        this.bodyInterface.RemoveBody(old.bodyId);
        this.bodyInterface.DestroyBody(old.bodyId);
      }

      const sx = baseSize * (0.7 + Math.random() * 0.6);
      const sy = baseSize * (elem === 'ice' ? 1.25 : 0.75) * (0.7 + Math.random() * 0.55);
      const sz = baseSize * (0.7 + Math.random() * 0.6);
      const halfExt = new Jolt.Vec3(Math.max(0.15, sx * 0.5), Math.max(0.15, sy * 0.5), Math.max(0.15, sz * 0.5));
      const shape = new Jolt.BoxShape(halfExt, 0.03);
      const pos = new Jolt.RVec3(
        x + (Math.random() - 0.5) * 1.2,
        Math.max(0.35, y + Math.random() * 0.9),
        z + (Math.random() - 0.5) * 1.2
      );
      const cs = new Jolt.BodyCreationSettings(shape, pos, rot, Jolt.EMotionType_Dynamic, LAYER_MOVING);
      cs.mFriction = elem === 'ice' ? 0.05 : (elem === 'lava' ? 0.88 : 0.62);
      cs.mRestitution = elem === 'ice' ? 0.44 : 0.25;
      cs.mLinearDamping = 0.20;
      cs.mAngularDamping = 0.25;
      cs.mOverrideMassProperties = Jolt.EOverrideMassProperties_CalculateInertia;
      cs.mMassPropertiesOverride.mMass = 10;

      const body = this.bodyInterface.CreateBody(cs);
      const id = body.GetID();
      this.bodyInterface.AddBody(id, Jolt.EActivation_Activate);

      const spd = (8 + Math.random() * 11) * (elem === 'ice' ? 1.2 : 1.0);
      const dx = (dir?.x || 0) * 0.5 + (Math.random() - 0.5) * 1.6;
      const dy = Math.max(0.35, (dir?.y || 0.3) * 0.4 + 0.45 + Math.random() * 0.8);
      const dz = (dir?.z || 0) * 0.5 + (Math.random() - 0.5) * 1.6;
      const dl = Math.hypot(dx, dy, dz) || 1;
      this._tmpVec.Set((dx / dl) * spd, (dy / dl) * spd, (dz / dl) * spd);
      this.bodyInterface.SetLinearVelocity(id, this._tmpVec);
      this._tmpVec.Set((Math.random() - 0.5) * 16, (Math.random() - 0.5) * 16, (Math.random() - 0.5) * 16);
      this.bodyInterface.SetAngularVelocity(id, this._tmpVec);

      const life = 7.0 + Math.random() * 2.5;
      this.debris[idx] = { bodyId: id, active: true, sx, sy, sz, life, maxLife: life };
      this.debrisInst.setColorAt(idx, _color.setHex(colHex));

      Jolt.destroy(cs);
      Jolt.destroy(pos);
      Jolt.destroy(halfExt);
    }
    if (this.debrisInst.instanceColor) this.debrisInst.instanceColor.needsUpdate = true;
  }

  damagePropsInRadius(x, y, z, radius, dmg, elem) {
    if (!this.ready || this.props.length === 0) return;
    let colorChanged = false;
    for (let i = 0; i < this.props.length; i++) {
      const p = this.props[i];
      if (p.destroyed || !p.bodyId) continue;
      const pos = this.bodyInterface.GetPosition(p.bodyId);
      const px = pos.GetX(), py = pos.GetY(), pz = pos.GetZ();
      const dist = Math.hypot(px - x, py - y, pz - z);
      if (dist > radius + p.size) continue;
      const mult = (p.elem === 'ice' && elem !== 'ice') ? 1.55 : 1.0;
      p.hp -= dmg * mult * Math.max(0.3, 1 - dist / (radius + p.size + 0.5));
      p.elem = elem;
      if (elem === 'ice') this.bodyInterface.SetFriction(p.bodyId, 0.04);
      if (p.hp <= 0) {
        p.destroyed = true;
        this.bodyInterface.RemoveBody(p.bodyId);
        this.bodyInterface.DestroyBody(p.bodyId);
        p.bodyId = null;
        this.propInst.setMatrixAt(i, _zeroMat);
        this.spawnFractureDebris(px, py, pz, { x: px - x, y: 0.6, z: pz - z }, 4, p.size * 0.42, elem);
      } else {
        const colHex = elem === 'lava' ? 0xff5400 : (elem === 'ice' ? 0x67e8f9 : (elem === 'lightning' ? 0xc084fc : 0x2f384a));
        this.propInst.setColorAt(i, _color.setHex(colHex));
        colorChanged = true;
      }
    }
    if (colorChanged && this.propInst.instanceColor) this.propInst.instanceColor.needsUpdate = true;
  }

  addFighter(fighter) {
    if (!this.ready) return;
    const Jolt = this.Jolt;
    const radius = 0.68;
    const halfCyl = 0.62; // total height = 2*(0.62 + 0.68) = 2.60m
    const centerY = halfCyl + radius;

    const shape = new Jolt.CapsuleShape(halfCyl, radius);
    const pos = new Jolt.RVec3(fighter.x, fighter.y + centerY, fighter.z);
    const rot = Jolt.Quat.prototype.sIdentity();
    const cs = new Jolt.BodyCreationSettings(
      shape, pos, rot, Jolt.EMotionType_Dynamic, LAYER_MOVING
    );
    // Keep capsule upright while letting Jolt drive full X/Y/Z collisions & impulses
    cs.mAllowedDOFs =
      Jolt.EAllowedDOFs_TranslationX |
      Jolt.EAllowedDOFs_TranslationY |
      Jolt.EAllowedDOFs_TranslationZ;
    cs.mFriction = 0.15;
    cs.mRestitution = 0.0;
    cs.mLinearDamping = 0.05;
    cs.mOverrideMassProperties = Jolt.EOverrideMassProperties_CalculateInertia;
    cs.mMassPropertiesOverride.mMass = 85;

    const body = this.bodyInterface.CreateBody(cs);
    const id = body.GetID();
    this.bodyInterface.AddBody(id, Jolt.EActivation_Activate);
    this.fighterBodies.set(fighter, { bodyId: id, centerY, radius });

    Jolt.destroy(cs);
    Jolt.destroy(pos);
  }

  removeFighter(fighter) {
    if (!this.ready) return;
    const entry = this.fighterBodies.get(fighter);
    if (!entry) return;
    this.bodyInterface.RemoveBody(entry.bodyId);
    this.bodyInterface.DestroyBody(entry.bodyId);
    this.fighterBodies.delete(fighter);
  }

  setFighterPosition(fighter, x, y, z) {
    if (!this.ready) {
      fighter.x = x;
      fighter.y = y;
      fighter.z = z;
      return;
    }
    const entry = this.fighterBodies.get(fighter);
    if (!entry) return;
    this._tmpRVec.Set(x, y + entry.centerY, z);
    this.bodyInterface.SetPosition(entry.bodyId, this._tmpRVec, this.Jolt.EActivation_Activate);
    fighter.x = x;
    fighter.y = y;
    fighter.z = z;
  }

  setFighterVelocity(fighter, vx, vy, vz) {
    if (!this.ready) return;
    const entry = this.fighterBodies.get(fighter);
    if (!entry) return;
    this._tmpVec.Set(vx, vy, vz);
    this.bodyInterface.SetLinearVelocity(entry.bodyId, this._tmpVec);
    this.bodyInterface.ActivateBody(entry.bodyId);
  }

  getFighterVelocityY(fighter) {
    if (!this.ready) return 0;
    const entry = this.fighterBodies.get(fighter);
    if (!entry) return 0;
    return this.bodyInterface.GetLinearVelocity(entry.bodyId).GetY();
  }

  addFighterImpulse(fighter, ix, iy, iz) {
    if (!this.ready) return;
    const entry = this.fighterBodies.get(fighter);
    if (!entry) return;
    this._tmpVec.Set(ix, iy, iz);
    this.bodyInterface.AddImpulse(entry.bodyId, this._tmpVec);
    this.bodyInterface.ActivateBody(entry.bodyId);
  }

  /**
   * Radial explosion impulse affecting all dynamic Jolt rubble/rune props
   * (and optionally fighters) within radius.
   */
  applyExplosionImpulse(x, y, z, radius, strength, lift = 0.55) {
    if (!this.ready) return;
    for (let i = 0; i < this.props.length; i++) {
      const p = this.props[i];
      if (p.destroyed || !p.bodyId) continue;
      const pos = this.bodyInterface.GetPosition(p.bodyId);
      const dx = pos.GetX() - x;
      const dy = pos.GetY() - y;
      const dz = pos.GetZ() - z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist > radius || dist < 0.01) continue;
      const falloff = 1 - dist / radius;
      const imp = strength * falloff;
      this._tmpVec.Set(
        (dx / dist) * imp,
        (Math.max(0.25, dy / dist) + lift) * imp,
        (dz / dist) * imp
      );
      this.bodyInterface.AddImpulse(p.bodyId, this._tmpVec);
      this.bodyInterface.ActivateBody(p.bodyId);
    }
    for (let i = 0; i < this.debris.length; i++) {
      const d = this.debris[i];
      if (!d || !d.active || !d.bodyId) continue;
      const pos = this.bodyInterface.GetPosition(d.bodyId);
      const dx = pos.GetX() - x, dy = pos.GetY() - y, dz = pos.GetZ() - z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist > radius || dist < 0.01) continue;
      const imp = strength * 0.38 * (1 - dist / radius);
      this._tmpVec.Set((dx / dist) * imp, (Math.max(0.25, dy / dist) + lift) * imp, (dz / dist) * imp);
      this.bodyInterface.AddImpulse(d.bodyId, this._tmpVec);
      this.bodyInterface.ActivateBody(d.bodyId);
    }
  }

  step(dt) {
    if (!this.ready) return;
    const steps = dt > 0.025 ? 2 : 1;
    this.joltInterface.Step(dt, steps);

    // Sync fighter positions back from Jolt capsule bodies
    for (const [fighter, entry] of this.fighterBodies) {
      if (!fighter.alive) continue;
      const p = this.bodyInterface.GetPosition(entry.bodyId);
      let fx = p.GetX();
      let fy = p.GetY() - entry.centerY;
      let fz = p.GetZ();

      // Keep fighters inside circular island cliff rim
      const r = Math.hypot(fx, fz);
      const maxR = 113;
      if (r > maxR) {
        const s = maxR / r;
        fx *= s;
        fz *= s;
        this._tmpRVec.Set(fx, fy + entry.centerY, fz);
        this.bodyInterface.SetPosition(entry.bodyId, this._tmpRVec, this.Jolt.EActivation_Activate);
      }
      if (fy < 0) {
        fy = 0;
      }
      fighter.x = fx;
      fighter.y = fy;
      fighter.z = fz;
    }

    // Sync instanced dynamic citadel blocks from Jolt rigid bodies
    if (this.props.length > 0) {
      for (let i = 0; i < this.props.length; i++) {
        const prop = this.props[i];
        if (prop.destroyed || !prop.bodyId) continue;
        const p = this.bodyInterface.GetPosition(prop.bodyId);
        const q = this.bodyInterface.GetRotation(prop.bodyId);
        _pos.set(p.GetX(), p.GetY(), p.GetZ());
        _quat.set(q.GetX(), q.GetY(), q.GetZ(), q.GetW());
        _scale.setScalar(prop.size);
        _mat4.compose(_pos, _quat, _scale);
        this.propInst.setMatrixAt(i, _mat4);
      }
      this.propInst.instanceMatrix.needsUpdate = true;
    }

    // Sync 72-body Jolt fracture rubble chunks
    if (this.debris.length > 0) {
      let debDirty = false;
      for (let i = 0; i < this.debris.length; i++) {
        const d = this.debris[i];
        if (!d || !d.active || !d.bodyId) continue;
        d.life -= dt;
        if (d.life <= 0) {
          d.active = false;
          this.bodyInterface.RemoveBody(d.bodyId);
          this.bodyInterface.DestroyBody(d.bodyId);
          d.bodyId = null;
          this.debrisInst.setMatrixAt(i, _zeroMat);
          debDirty = true;
          continue;
        }
        const p = this.bodyInterface.GetPosition(d.bodyId);
        const q = this.bodyInterface.GetRotation(d.bodyId);
        const fade = d.life < 1.2 ? Math.max(0.05, d.life / 1.2) : 1.0;
        _pos.set(p.GetX(), p.GetY(), p.GetZ());
        _quat.set(q.GetX(), q.GetY(), q.GetZ(), q.GetW());
        _scale.set(d.sx * fade, d.sy * fade, d.sz * fade);
        _mat4.compose(_pos, _quat, _scale);
        this.debrisInst.setMatrixAt(i, _mat4);
        debDirty = true;
      }
      if (debDirty) this.debrisInst.instanceMatrix.needsUpdate = true;
    }
  }
}
