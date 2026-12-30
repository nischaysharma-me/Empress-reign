import * as THREE from 'three';

// Pre-allocated scratch math objects (zero per-frame GC allocations!)
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vC = new THREE.Vector3();
const _qDelta = new THREE.Quaternion();
const _qParentWorld = new THREE.Quaternion();
const _qInvParent = new THREE.Quaternion();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _xAxis = new THREE.Vector3(1, 0, 0);
const _yAxis = new THREE.Vector3(0, 1, 0);
const _zAxis = new THREE.Vector3(0, 0, 1);

function clamp(x, lo, hi) {
  return x < lo ? lo : (x > hi ? hi : x);
}

function createSpringState(stiffness, damping) {
  return {
    x: 0, z: 0,
    vx: 0, vz: 0,
    stiffness,
    damping
  };
}

function stepSpring(s, targetX, targetZ, dt) {
  const safeDt = Math.min(0.04, dt);
  const ax = (targetX - s.x) * s.stiffness - s.vx * s.damping;
  const az = (targetZ - s.z) * s.stiffness - s.vz * s.damping;
  s.vx = clamp(s.vx + ax * safeDt, -18, 18);
  s.vz = clamp(s.vz + az * safeDt, -18, 18);
  s.x = clamp(s.x + s.vx * safeDt, -1.15, 1.15);
  s.z = clamp(s.z + s.vz * safeDt, -1.15, 1.15);
}

function applyWorldAxisDelta(bone, worldAxis, angle) {
  if (!bone || Math.abs(angle) < 0.0004) return;
  if (bone.parent) {
    bone.parent.getWorldQuaternion(_qParentWorld);
    _qInvParent.copy(_qParentWorld).invert();
    _vA.copy(worldAxis).applyQuaternion(_qInvParent).normalize();
  } else {
    _vA.copy(worldAxis);
  }
  _qDelta.setFromAxisAngle(_vA, angle);
  bone.quaternion.premultiply(_qDelta);
}

/**
 * Procedural Character Rig Dynamics:
 *  1. Ground Alignment (surface height & normal slope matching)
 *  2. Analytic 2-Bone Foot IK + Sole Leveling (prevents sinking / hovering)
 *  3. Look At (damped Neck + Head target tracking with anatomical clamps)
 *  4. Spring Bones (second-order physics on cloaks, spells, shoulders, spine)
 */
export class CharacterRigDynamics {
  constructor(model, activeClip = null) {
    this.model = model;
    this.bones = {};
    this.restQuats = {};
    this.animatedBones = new Set();
    this.animatedPosBones = new Set();
    this.hasSkeleton = false;

    model.traverse(obj => {
      if (obj.isBone && obj.name) {
        this.bones[obj.name] = obj;
        this.restQuats[obj.name] = obj.quaternion.clone();
        this.hasSkeleton = true;
      }
    });

    if (activeClip && activeClip.tracks) {
      for (let i = 0; i < activeClip.tracks.length; i++) {
        const trackName = activeClip.tracks[i].name || '';
        const dotIdx = trackName.indexOf('.');
        const nodeName = dotIdx >= 0 ? trackName.slice(0, dotIdx) : trackName;
        if (trackName.endsWith('.quaternion')) {
          this.animatedBones.add(nodeName);
        } else if (trackName.endsWith('.position')) {
          this.animatedPosBones.add(nodeName);
        }
      }
    }

    this.hips = this.bones.Hips || null;
    this.spine = this.bones.Spine || null;
    this.chest = this.bones.Chest || null;
    this.neck = this.bones.Neck || null;
    this.head = this.bones.Head || null;

    this.legs = [
      this._initLeg('L', this.bones.Thigh_L, this.bones.Shin_L, this.bones.Foot_L),
      this._initLeg('R', this.bones.Thigh_R, this.bones.Shin_R, this.bones.Foot_R)
    ].filter(Boolean);

    // Secondary motion bone chains (Empress Cloak_1..3, Spell_L/R, Doom Shoulders, Chest/Spine)
    this.cloakBones = [this.bones.Cloak_1, this.bones.Cloak_2, this.bones.Cloak_3].filter(Boolean);
    this.cloakSprings = this.cloakBones.map((_, idx) =>
      createSpringState(46 - idx * 8, 7.2 - idx * 0.9)
    );
    this.spellBones = [this.bones.Spell_L, this.bones.Spell_R].filter(Boolean);
    this.spellSprings = this.spellBones.map(() => createSpringState(34, 6.0));
    this.shoulderBones = [this.bones.Shoulder_L, this.bones.Shoulder_R].filter(Boolean);
    this.shoulderSprings = this.shoulderBones.map(() => createSpringState(58, 9.5));
    this.torsoSpring = createSpringState(52, 8.8);

    // Persistent smoothed states
    this.lookYaw = 0;
    this.lookPitch = 0;
    this.hipsDrop = 0;
    this.hipsBaseY = this.hips ? this.hips.position.y : 0;
    this.groundPitch = 0;
    this.groundRoll = 0;
    this.ikWeight = 0;
  }

  _initLeg(side, thigh, shin, foot) {
    if (!thigh || !shin || !foot) return null;
    this.model.updateMatrixWorld(true);
    thigh.getWorldPosition(_vA);
    shin.getWorldPosition(_vB);
    foot.getWorldPosition(_vC);
    const len1 = Math.max(0.15, _vA.distanceTo(_vB));
    const len2 = Math.max(0.15, _vB.distanceTo(_vC));
    // Measure rest ankle height offset above model base so soles kiss floor precisely
    const footRestY = Math.max(0.04, _vC.y - this.model.position.y);
    return {
      side, thigh, shin, foot,
      len1, len2,
      footRestY: Math.min(0.24, footRestY),
      ikOffset: 0
    };
  }

  /**
   * Call immediately AFTER mixer.update(dt) for every visible fighter.
   */
  update(dt, {
    arena,
    x, y, z, yaw,
    localFwd, localRight,
    vy, yawRate,
    grounded,
    isDashing,
    isFlying,
    lookTarget,
    elapsed,
    seed = 0
  }) {
    const safeDt = Math.min(0.05, Math.max(0.001, dt));
    const sinY = Math.sin(yaw);
    const cosY = Math.cos(yaw);

    // Prevent drift/infinite spin on any bone not keyed by the active animation clip
    for (const bName in this.restQuats) {
      if (!this.animatedBones.has(bName)) {
        this.bones[bName].quaternion.copy(this.restQuats[bName]);
      }
    }

    // World basis aligned to fighter (-Z forward, +X right)
    const fwdWorldX = -sinY;
    const fwdWorldZ = -cosY;
    const rightWorldX = cosY;
    const rightWorldZ = -sinY;

    // ------------------------------------------------------------
    // 1. GROUND ALIGNMENT (surface height & normal slope matching)
    // ------------------------------------------------------------
    let gNormalX = 0, gNormalY = 1, gNormalZ = 0;
    if (arena && grounded && !isFlying) {
      arena.getGroundNormal(x, z, _vA);
      gNormalX = _vA.x;
      gNormalY = _vA.y;
      gNormalZ = _vA.z;
    }
    const localNormFwd = gNormalX * fwdWorldX + gNormalZ * fwdWorldZ;
    const localNormRight = gNormalX * rightWorldX + gNormalZ * rightWorldZ;
    const targetPitch = grounded ? clamp(Math.atan2(localNormFwd, gNormalY), -0.22, 0.22) : 0;
    const targetRoll = grounded ? clamp(-Math.atan2(localNormRight, gNormalY), -0.22, 0.22) : 0;
    const alignBlend = 1 - Math.exp(-10 * safeDt);
    this.groundPitch += (targetPitch - this.groundPitch) * alignBlend;
    this.groundRoll += (targetRoll - this.groundRoll) * alignBlend;

    // ------------------------------------------------------------
    // 2. FOOT IK (analytic 2-bone leg IK + pelvis drop + sole level)
    // ------------------------------------------------------------
    const targetIk = (grounded && !isFlying && !isDashing && this.legs.length === 2) ? 1.0 : 0.0;
    this.ikWeight += (targetIk - this.ikWeight) * (1 - Math.exp(-11 * safeDt));

    if (this.hasSkeleton && this.ikWeight > 0.02 && arena) {
      // Ensure animated matrixWorld is current before sampling foot positions
      this.model.updateMatrixWorld(true);
      let maxDrop = 0;
      const rightAxisWorld = _vB.set(rightWorldX, 0, rightWorldZ).normalize();
      const fwdAxisWorld = _vC.set(fwdWorldX, 0, fwdWorldZ).normalize();

      for (let i = 0; i < this.legs.length; i++) {
        const leg = this.legs[i];
        leg.foot.getWorldPosition(_vA);
        const footGroundY = arena.getGroundHeight(_vA.x, _vA.z);
        const desiredFootY = footGroundY + leg.footRestY * 0.65;
        const heightErr = clamp(desiredFootY - _vA.y, -0.22, 0.24);
        leg.ikOffset += (heightErr - leg.ikOffset) * (1 - Math.exp(-16 * safeDt));

        // Track downward drop needed for pelvis so lower leg reaches ground cleanly
        if (leg.ikOffset < -0.005) {
          maxDrop = Math.min(maxDrop, leg.ikOffset);
        }

        // Apply analytic 2-bone hip-pitch + knee-flexion via law of cosines
        const adj = leg.ikOffset * this.ikWeight;
        if (Math.abs(adj) > 0.006) {
          const totalLen = leg.len1 + leg.len2;
          const curReach = clamp(totalLen - Math.max(0, adj) * 1.15, totalLen * 0.68, totalLen * 0.998);
          const cosKnee = clamp(
            (leg.len1 * leg.len1 + leg.len2 * leg.len2 - curReach * curReach) / (2 * leg.len1 * leg.len2),
            -1, 1
          );
          const kneeBend = clamp(Math.PI - Math.acos(cosKnee), 0, 0.62) * (adj > 0 ? 1 : -0.35);
          const hipFlex = -kneeBend * 0.56;

          applyWorldAxisDelta(leg.thigh, rightAxisWorld, hipFlex);
          applyWorldAxisDelta(leg.shin, rightAxisWorld, kneeBend);
          // Ankle counter-rotation + ground normal leveling so soles stay flat!
          applyWorldAxisDelta(leg.foot, rightAxisWorld, -(hipFlex + kneeBend) + this.groundPitch * 0.65);
          applyWorldAxisDelta(leg.foot, fwdAxisWorld, this.groundRoll * 0.55);
        } else {
          // Even at zero height error, level the boot sole to ground slope
          applyWorldAxisDelta(leg.foot, rightAxisWorld, this.groundPitch * 0.55 * this.ikWeight);
          applyWorldAxisDelta(leg.foot, fwdAxisWorld, this.groundRoll * 0.45 * this.ikWeight);
        }
      }

      // Smooth pelvis drop when straddling walkway edges
      const targetDrop = clamp(maxDrop * 0.55 * this.ikWeight, -0.14, 0.04);
      this.hipsDrop += (targetDrop - this.hipsDrop) * (1 - Math.exp(-12 * safeDt));
      if (this.hips) {
        this.hips.position.y = this.animatedPosBones.has(this.hips.name)
          ? this.hips.position.y + this.hipsDrop
          : this.hipsBaseY + this.hipsDrop;
      }
    } else if (this.hips) {
      this.hipsDrop += (0 - this.hipsDrop) * (1 - Math.exp(-10 * safeDt));
      this.hips.position.y = this.animatedPosBones.has(this.hips.name)
        ? this.hips.position.y + this.hipsDrop
        : this.hipsBaseY + this.hipsDrop;
    }

    // ------------------------------------------------------------
    // 3. LOOK AT (smooth damped Neck + Head target tracking)
    // ------------------------------------------------------------
    if (this.head || this.neck) {
      let targetLookYaw = 0;
      let targetLookPitch = 0;

      if (lookTarget) {
        const hx = x;
        const hy = y + 2.05;
        const hz = z;
        const dx = lookTarget.x - hx;
        const dy = (lookTarget.y !== undefined ? lookTarget.y : hy) - hy;
        const dz = lookTarget.z - hz;
        const horizDist = Math.hypot(dx, dz);

        if (horizDist > 0.25) {
          const desiredWorldYaw = Math.atan2(-dx, -dz);
          let relYaw = desiredWorldYaw - yaw;
          while (relYaw > Math.PI) relYaw -= Math.PI * 2;
          while (relYaw < -Math.PI) relYaw += Math.PI * 2;

          // Only turn head toward targets roughly in front hemisphere (±115°)
          if (Math.abs(relYaw) < 2.0) {
            targetLookYaw = clamp(relYaw, -0.95, 0.95);
            targetLookPitch = clamp(Math.atan2(dy, horizDist), -0.48, 0.48);
          }
        }
      }

      const lookBlend = 1 - Math.exp(-10.5 * safeDt);
      this.lookYaw += (targetLookYaw - this.lookYaw) * lookBlend;
      this.lookPitch += (targetLookPitch - this.lookPitch) * lookBlend;

      const rightAxisWorld = _vB.set(rightWorldX, 0, rightWorldZ).normalize();
      if (this.neck) {
        applyWorldAxisDelta(this.neck, _yAxis, this.lookYaw * 0.36);
        applyWorldAxisDelta(this.neck, rightAxisWorld, this.lookPitch * 0.36);
      }
      if (this.head) {
        applyWorldAxisDelta(this.head, _yAxis, this.lookYaw * 0.64);
        applyWorldAxisDelta(this.head, rightAxisWorld, this.lookPitch * 0.64);
      }
    }

    // ------------------------------------------------------------
    // 4. SPRING BONES (second-order physics for cloak, spells, shoulders, torso)
    // ------------------------------------------------------------
    const windX = Math.sin(elapsed * 2.1 + seed) * 0.065 + Math.sin(elapsed * 5.3 + seed * 1.7) * 0.025;
    const windZ = Math.cos(elapsed * 1.7 + seed * 0.8) * 0.045;
    const rightAxisWorld = _vB.set(rightWorldX, 0, rightWorldZ).normalize();
    const fwdAxisWorld = _vC.set(fwdWorldX, 0, fwdWorldZ).normalize();

    // Torso acceleration/inertia settle spring (Doom heavy chest & Empress lean follow-through)
    const torsoTargetX = clamp(localFwd * 0.011, -0.14, 0.14) + windZ * 0.25;
    const torsoTargetZ = clamp(-localRight * 0.012 + yawRate * 0.022, -0.16, 0.16) + windX * 0.25;
    stepSpring(this.torsoSpring, torsoTargetX, torsoTargetZ, safeDt);
    if (this.chest) {
      applyWorldAxisDelta(this.chest, rightAxisWorld, -this.torsoSpring.x * 0.55);
      applyWorldAxisDelta(this.chest, fwdAxisWorld, this.torsoSpring.z * 0.55);
    }

    // Empress Reign 3-bone cascading Cloak chain (billows behind velocity & whips on turns!)
    if (this.cloakBones.length > 0) {
      const liftFromFall = clamp(-vy * 0.032, -0.22, 0.42);
      const speedTrail = clamp(localFwd * 0.045, -0.25, 0.62) + liftFromFall;
      const sideWhip = clamp(-localRight * 0.038 + yawRate * 0.085, -0.58, 0.58);

      for (let i = 0; i < this.cloakBones.length; i++) {
        const s = this.cloakSprings[i];
        const wave = Math.sin(elapsed * 4.2 - i * 0.9 + seed) * (0.045 + Math.abs(localFwd) * 0.008);
        const parentDriveX = i === 0 ? speedTrail + wave : this.cloakSprings[i - 1].x * 1.18 + wave;
        const parentDriveZ = i === 0 ? sideWhip + windX * 1.4 : this.cloakSprings[i - 1].z * 1.15 + windX;
        stepSpring(s, parentDriveX, parentDriveZ, safeDt);

        applyWorldAxisDelta(this.cloakBones[i], rightAxisWorld, s.x * (0.48 + i * 0.14));
        applyWorldAxisDelta(this.cloakBones[i], fwdAxisWorld, -s.z * (0.42 + i * 0.14));
      }
    }

    // Empress Reign floating hand Spell bones trail dynamically behind motion
    for (let i = 0; i < this.spellBones.length; i++) {
      const sp = this.spellSprings[i];
      const sign = i === 0 ? -1 : 1;
      const hover = Math.sin(elapsed * 3.8 + i * Math.PI + seed) * 0.14;
      stepSpring(sp, clamp(localFwd * 0.025, -0.35, 0.35) + hover, clamp(-localRight * 0.025 + yawRate * 0.04, -0.35, 0.35) * sign, safeDt);
      applyWorldAxisDelta(this.spellBones[i], rightAxisWorld, sp.x * 0.65);
      applyWorldAxisDelta(this.spellBones[i], fwdAxisWorld, sp.z * 0.65);
    }

    // Doctor Doom & Empress Shoulder pauldron inertia spring
    for (let i = 0; i < this.shoulderBones.length; i++) {
      const ss = this.shoulderSprings[i];
      const sign = i === 0 ? -1 : 1;
      stepSpring(ss, clamp(vy * 0.015, -0.16, 0.16), clamp(yawRate * 0.018 * sign, -0.14, 0.14), safeDt);
      applyWorldAxisDelta(this.shoulderBones[i], fwdAxisWorld, ss.x * 0.5 + ss.z * 0.4);
    }

    return {
      groundPitch: this.groundPitch,
      groundRoll: this.groundRoll
    };
  }
}
