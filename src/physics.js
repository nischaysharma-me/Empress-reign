import initJolt from 'jolt-physics/wasm';
import joltWasmUrl from 'jolt-physics/jolt-physics.wasm.wasm?url';
import * as THREE from 'three';

const LAYER_NON_MOVING = 0;
const LAYER_MOVING = 1;
const NUM_OBJECT_LAYERS = 2;

const MAX_PROPS = 28;

const _mat4 = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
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
    this.fighterBodies = new Map(); // fighter -> { bodyId, halfH, radius }
    this.props = [];                // { bodyId, halfSize }

    // Pre-allocated Jolt-driven instanced physics props (1 draw call!)
    const propGeo = new THREE.BoxGeometry(1, 1, 1);
    const propMat = new THREE.MeshStandardMaterial({
      color: 0x45536e,
      roughness: 0.68,
      metalness: 0.35
    });
    this.propInst = new THREE.InstancedMesh(propGeo, propMat, MAX_PROPS);
    this.propInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.propInst.castShadow = true;
    this.propInst.receiveShadow = true;
    this.propInst.frustumCulled = false;
    for (let i = 0; i < MAX_PROPS; i++) {
      this.propInst.setMatrixAt(i, _zeroMat);
    }
    this.scene.add(this.propInst);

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

    // Remove previous WFC static bodies
    for (let i = 0; i < this.staticBodyIds.length; i++) {
      const id = this.staticBodyIds[i];
      this.bodyInterface.RemoveBody(id);
      this.bodyInterface.DestroyBody(id);
    }
    this.staticBodyIds = [];

    const rot = Jolt.Quat.prototype.sIdentity();
    for (let i = 0; i < obstacles.length; i++) {
      const o = obstacles[i];
      const halfH = Math.max(1.0, o.height * 0.5);
      const shape = new Jolt.CylinderShape(halfH, o.radius, 0.05);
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
      Jolt.destroy(cs);
      Jolt.destroy(pos);
    }
  }

  clearProps() {
    if (!this.ready) return;
    for (let i = 0; i < this.props.length; i++) {
      const id = this.props[i].bodyId;
      this.bodyInterface.RemoveBody(id);
      this.bodyInterface.DestroyBody(id);
      this.propInst.setMatrixAt(i, _zeroMat);
    }
    this.props = [];
    this.propInst.instanceMatrix.needsUpdate = true;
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
      this.props.push({ bodyId: id, size });

      Jolt.destroy(cs);
      Jolt.destroy(pos);
      Jolt.destroy(halfExt);
    }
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
  }
}
