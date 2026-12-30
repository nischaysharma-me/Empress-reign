import * as THREE from 'three';

export const SIGNATURE_POWERS = {
  empress: [
    { key: '1', id: 'dimension', name: 'DIMENSION', cd: 12 },
    { key: '2', id: 'fly',       name: 'FLY',       cd: 10 },
    { key: '3', id: 'golems',    name: 'GOLEMS',    cd: 16 },
    { key: '4', id: 'fireballs', name: 'FIREBALL',  cd: 5.5 },
    { key: '5', id: 'revive',    name: 'REVIVE',    cd: 0, passive: true }
  ],
  doom: [
    { key: '1', id: 'void',      name: 'VOID',      cd: 14 },
    { key: '2', id: 'swap',      name: 'SWAP',      cd: 8 },
    { key: '3', id: 'fireballs', name: 'FIREBALL',  cd: 5 },
    { key: '4', id: 'clone',     name: 'CLONE',     cd: 18 },
    { key: '5', id: 'infshield', name: 'INF SHLD',  cd: 18 }
  ]
};

/**
 * Manages bespoke world objects for Empress Reign & Doctor Doom signature powers:
 *  - Latverian Null-Void Dome (Doom 1)
 *  - Stone Monsters / Golems (Empress 3)
 *  - Astral Mirror Dimension state (Empress 1)
 *  - Royal Flight wing halo (Empress 2)
 */
export class PowersManager {
  constructor(scene) {
    this.scene = scene;
    this.voids = [];    // { group, shell, ring, owner, x, z, radius, life }
    this.golems = [];   // { group, leftArm, rightArm, hpBar, hpFill, owner, x, z, yaw, hp, maxHp, life, attackCd, phase }
    this.dimensionTimer = 0;

    // Shared geometries & materials for crisp performance
    this._voidShellGeo = new THREE.SphereGeometry(1, 28, 20);
    this._voidRingGeo = new THREE.RingGeometry(0.94, 1.0, 48);

    this._stoneMat = new THREE.MeshStandardMaterial({ color: 0x4b5563, roughness: 0.88, metalness: 0.12 });
    this._stoneDarkMat = new THREE.MeshStandardMaterial({ color: 0x2d3340, roughness: 0.9, metalness: 0.18 });
    this._runeEyeMat = new THREE.MeshBasicMaterial({ color: 0xd8b4fe });
    this._golemBodyGeo = new THREE.DodecahedronGeometry(0.85, 0);
    this._golemHeadGeo = new THREE.DodecahedronGeometry(0.45, 0);
    this._golemArmGeo = new THREE.BoxGeometry(0.48, 1.25, 0.48);
    this._golemEyeGeo = new THREE.SphereGeometry(0.09, 8, 8);
    this._hpBgGeo = new THREE.PlaneGeometry(1.5, 0.18);
    this._hpFillGeo = new THREE.PlaneGeometry(1.4, 0.1);
    this._hpBgMat = new THREE.MeshBasicMaterial({ color: 0x0b0f18, side: THREE.DoubleSide });

    // Royal Flight golden-violet halo attached lazily to player
    this.flightHalo = new THREE.Group();
    const outerRing = new THREE.Mesh(
      new THREE.TorusGeometry(1.35, 0.06, 8, 32),
      new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    outerRing.rotation.x = Math.PI / 2;
    const innerRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.85, 0.08, 8, 24),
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

  clearAll() {
    for (let i = 0; i < this.voids.length; i++) {
      this.scene.remove(this.voids[i].group);
      this.voids[i].shellMat.dispose();
      this.voids[i].ringMat.dispose();
    }
    this.voids = [];

    for (let i = 0; i < this.golems.length; i++) {
      this.scene.remove(this.golems[i].group);
      this.golems[i].hpFillMat.dispose();
    }
    this.golems = [];

    this.dimensionTimer = 0;
    this._restoreAtmosphere();
    this.flightHalo.visible = false;
  }

  activateDimension(duration = 6.0) {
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

  _restoreAtmosphere() {
    if (this._baseFogColor && this.scene.fog) this.scene.fog.color.copy(this._baseFogColor);
    if (this._baseBgColor && this.scene.background?.isColor) this.scene.background.copy(this._baseBgColor);
  }

  spawnVoid(owner, x, z, radius = 9.5, duration = 6.0) {
    const group = new THREE.Group();
    group.position.set(x, 0, z);

    const shellMat = new THREE.MeshBasicMaterial({
      color: 0x051a12,
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    const shell = new THREE.Mesh(this._voidShellGeo, shellMat);
    shell.scale.setScalar(radius);

    const wireMat = new THREE.MeshBasicMaterial({
      color: 0x27f584,
      transparent: true,
      opacity: 0.32,
      wireframe: true
    });
    const wire = new THREE.Mesh(this._voidShellGeo, wireMat);
    wire.scale.setScalar(radius * 1.005);

    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x27f584,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9
    });
    const ring = new THREE.Mesh(this._voidRingGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.14;
    ring.scale.setScalar(radius);

    group.add(shell, wire, ring);
    this.scene.add(group);
    this.voids.push({ group, shell, wire, ring, shellMat, wireMat, ringMat, owner, x, z, radius, life: duration, maxLife: duration });
  }

  isProtectedByVoid(fighter) {
    for (let i = 0; i < this.voids.length; i++) {
      const v = this.voids[i];
      if (v.owner === fighter) {
        if (Math.hypot(fighter.x - v.x, fighter.z - v.z) <= v.radius) {
          return true;
        }
      }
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
      if (dx * dx + dy * dy + dz * dz <= v.radius * v.radius) {
        return true;
      }
    }
    return false;
  }

  spawnStoneMonsters(owner, count, arena) {
    for (let i = 0; i < count; i++) {
      const a = owner.yaw + (i === 0 ? -0.75 : 0.75);
      const sx = owner.x - Math.sin(a) * 3.8;
      const sz = owner.z - Math.cos(a) * 3.8;
      const safe = arena.resolveMovement(sx, sz, 1.1);

      const group = new THREE.Group();
      group.position.set(safe.x, 0, safe.z);

      const torso = new THREE.Mesh(this._golemBodyGeo, this._stoneMat);
      torso.position.y = 1.65;
      torso.scale.set(1.05, 1.2, 0.85);
      torso.castShadow = true;

      const head = new THREE.Mesh(this._golemHeadGeo, this._stoneDarkMat);
      head.position.set(0, 2.75, 0);
      head.castShadow = true;

      const eyeL = new THREE.Mesh(this._golemEyeGeo, this._runeEyeMat);
      eyeL.position.set(-0.16, 2.78, -0.38);
      const eyeR = new THREE.Mesh(this._golemEyeGeo, this._runeEyeMat);
      eyeR.position.set(0.16, 2.78, -0.38);

      const leftArm = new THREE.Mesh(this._golemArmGeo, this._stoneDarkMat);
      leftArm.position.set(-1.05, 1.55, 0);
      leftArm.castShadow = true;
      const rightArm = new THREE.Mesh(this._golemArmGeo, this._stoneDarkMat);
      rightArm.position.set(1.05, 1.55, 0);
      rightArm.castShadow = true;

      const legL = new THREE.Mesh(this._golemArmGeo, this._stoneMat);
      legL.scale.set(0.95, 0.82, 0.95);
      legL.position.set(-0.42, 0.55, 0);
      const legR = new THREE.Mesh(this._golemArmGeo, this._stoneMat);
      legR.scale.set(0.95, 0.82, 0.95);
      legR.position.set(0.42, 0.55, 0);

      // Floating HP bar
      const hpBar = new THREE.Group();
      const bg = new THREE.Mesh(this._hpBgGeo, this._hpBgMat);
      const hpFillMat = new THREE.MeshBasicMaterial({ color: 0xc77dff, side: THREE.DoubleSide });
      const hpFill = new THREE.Mesh(this._hpFillGeo, hpFillMat);
      hpFill.position.z = 0.01;
      hpBar.add(bg, hpFill);
      hpBar.position.y = 3.55;

      group.add(torso, head, eyeL, eyeR, leftArm, rightArm, legL, legR, hpBar);
      this.scene.add(group);

      this.golems.push({
        group,
        leftArm,
        rightArm,
        hpBar,
        hpFill,
        hpFillMat,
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

  update(dt, elapsed, game) {
    // Update Astral Dimension timer
    if (this.dimensionTimer > 0) {
      this.dimensionTimer = Math.max(0, this.dimensionTimer - dt);
      if (this.dimensionTimer <= 0) {
        this._restoreAtmosphere();
      }
    }

    // Update Flight halo under flying player
    const p = game.player;
    if (p && p.alive && p.flyTimer > 0) {
      this.flightHalo.visible = true;
      this.flightHalo.position.set(p.x, Math.max(0.15, p.y + 0.15), p.z);
      this.flightHalo.rotation.y += dt * 3.2;
    } else {
      this.flightHalo.visible = false;
    }

    // Update Null-Void Domes (heal owner slowly while inside!)
    for (let i = this.voids.length - 1; i >= 0; i--) {
      const v = this.voids[i];
      v.life -= dt;
      if (v.life <= 0) {
        this.scene.remove(v.group);
        v.shellMat.dispose();
        v.wireMat.dispose();
        v.ringMat.dispose();
        this.voids.splice(i, 1);
        continue;
      }
      v.wire.rotation.y += dt * 0.45;
      const pulse = 1 + Math.sin(elapsed * 4) * 0.015;
      v.shell.scale.setScalar(v.radius * pulse);
      v.shellMat.opacity = v.life < 1.2 ? (v.life / 1.2) * 0.42 : 0.42;

      if (v.owner && v.owner.alive && Math.hypot(v.owner.x - v.x, v.owner.z - v.z) <= v.radius) {
        v.owner.hp = Math.min(v.owner.maxHp, v.owner.hp + 12 * dt);
      }
    }

    // Update Stone Monsters AI — NEVER self-destroy, fire real fireballs at enemies!
    for (let i = this.golems.length - 1; i >= 0; i--) {
      const g = this.golems[i];
      g.attackCd = Math.max(0, g.attackCd - dt);
      if (g.hp <= 0 || !g.owner?.alive) {
        game.fx.whiteFlash({ x: g.x, y: 1.5, z: g.z }, 3.4, 0xc77dff, 0.14);
        game.fx.burstAllWays({ x: g.x, y: 1.5, z: g.z }, 0xc77dff, 22, 16, 0.5);
        game.fx.breakFloor(g.x, g.z, 4.8, 10);
        game.physics.applyExplosionImpulse(g.x, 1.0, g.z, 8.5, 480, 0.6);
        this.scene.remove(g.group);
        g.hpFillMat.dispose();
        this.golems.splice(i, 1);
        continue;
      }

      // Find nearest enemy fighter or Practice target crystal
      let tx = null, tz = null, targetFighter = null, targetCrystal = null;
      let bestDist = Infinity;

      for (let j = 0; j < game.fighters.length; j++) {
        const f = game.fighters[j];
        if (!f.alive || f === g.owner || f.teamOwner === g.owner) continue;
        const d = Math.hypot(f.x - g.x, f.z - g.z);
        if (d < bestDist) {
          bestDist = d;
          tx = f.x; tz = f.z;
          targetFighter = f;
          targetCrystal = null;
        }
      }
      for (let j = 0; j < game.practiceTargets.length; j++) {
        const t = game.practiceTargets[j];
        const d = Math.hypot(t.x - g.x, t.z - g.z);
        if (d < bestDist) {
          bestDist = d;
          tx = t.x; tz = t.z;
          targetCrystal = t;
          targetFighter = null;
        }
      }

      if (tx !== null) {
        const dx = tx - g.x;
        const dz = tz - g.z;
        const dist = Math.hypot(dx, dz);
        g.yaw = Math.atan2(-dx, -dz);

        if (dist > 14) {
          const speed = 6.2;
          const next = game.arena.resolveMovement(
            g.x + (dx / dist) * speed * dt,
            g.z + (dz / dist) * speed * dt,
            1.0
          );
          g.x = next.x;
          g.z = next.z;
        }
        // Fire real spinning fireballs at enemies from range (and smash up close!)
        if (dist <= 48 && g.attackCd <= 0) {
          g.attackCd = 1.25;
          const ty = targetFighter ? targetFighter.y + 1.35 : 1.6;
          const dir = new THREE.Vector3(dx, ty - 1.85, dz).normalize();
          const fakeOwner = {
            x: g.x,
            y: 0.35,
            z: g.z,
            id: 'empress',
            powerTimer: g.owner.powerTimer || 0,
            isPlayer: g.owner.isPlayer,
            teamOwner: g.owner,
            __isGolemShot: true
          };
          // Credit owner properly while firing from golem's position
          game._spawnProjectile(fakeOwner, dir, {
            speed: 50,
            damage: 20,
            radius: 0.45,
            splash: 3.4,
            color: 0xd946ef,
            life: 2.0,
            heavy: false
          });
          // Reassign projectile owner to g.owner so eliminations/friendly-fire work properly
          const lastIdx = (game._projCursor - 1 + game.projectilePool.length) % game.projectilePool.length;
          const proj = game.projectilePool[lastIdx];
          if (proj) {
            proj.owner = g.owner;
            proj.pos.set(g.x, 1.9, g.z).addScaledVector(dir, 1.5);
          }
          game.fx.burst({ x: g.x, y: 1.9, z: g.z }, 0xd946ef, 8, 9, 0.28);
        }
      }

      g.group.position.set(g.x, Math.abs(Math.sin(elapsed * 5 + g.phase)) * 0.12, g.z);
      g.group.rotation.y = g.yaw;
      const swing = Math.sin(elapsed * 6 + g.phase) * 0.45;
      g.leftArm.rotation.x = swing;
      g.rightArm.rotation.x = -swing;

      g.hpBar.lookAt(game.camera.position);
      const pct = Math.max(0.01, g.hp / g.maxHp);
      g.hpFill.scale.x = pct;
      g.hpFill.position.x = -(1 - pct) * 0.7;
    }
  }
}
