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
  ]
};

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
        gl_PointSize = aSeed.z * (16.0 / max(1.5, -mvPos.z));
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
        gl_FragColor = vec4(col * 1.35, halo * vPulse * uFade * 0.9);
      }
    `
  });
}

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
    this.voids = [];    // { group, shell, ring, core, accRing1, accRing2, particlesMat, owner, x, z, radius, life }
    this.golems = [];   // { group, leftArm, rightArm, hpBar, hpFill, owner, x, z, yaw, hp, maxHp, life, attackCd, phase }
    this.dimensionTimer = 0;
    this.dimensionOwner = null;

    // Shared geometries & PBR materials for Void & Mirror Dimension
    this._voidShellGeo = new THREE.SphereGeometry(1, 32, 22);
    this._voidRingGeo = new THREE.RingGeometry(0.92, 1.0, 56);
    this._voidCoreGeo = new THREE.SphereGeometry(0.72, 22, 16);
    this._voidAccGeo = new THREE.TorusGeometry(1.32, 0.065, 10, 40);

    const MatClass = QUALITY.enablePhysicalMat ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial;
    this._voidCorePbrMat = new MatClass({
      color: 0x05030a,
      emissive: 0x10b981,
      emissiveIntensity: 0.65,
      metalness: 0.95,
      roughness: 0.07,
      ...(QUALITY.enablePhysicalMat ? { clearcoat: 1.0, iridescence: 1.0, iridescenceIOR: 1.65 } : {})
    });
    this._voidAccPbrMat1 = new MatClass({
      color: 0x27f584,
      emissive: 0x27f584,
      emissiveIntensity: 1.45,
      metalness: 0.9,
      roughness: 0.16
    });
    this._voidAccPbrMat2 = new MatClass({
      color: 0xa855f7,
      emissive: 0x9333ea,
      emissiveIntensity: 1.35,
      metalness: 0.9,
      roughness: 0.18
    });

    // Shared GPU particle geometry for Void singularity domes
    const voidPCount = QUALITY.id === 'low' ? 48 : 96;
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
        seed[i * 3 + 2] = 7.0 + Math.random() * 9.0;
      }
      this._voidParticleGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      this._voidParticleGeo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3));
    }

    // Persistent PBR Iridescent Mirror-Prism Crown + Astral Particles for Player Empress Mirror Dimension
    this.dimAuraGroup = new THREE.Group();
    this.dimAuraGroup.visible = false;
    this._dimPrismMat = new MatClass({
      color: 0xf5d0fe,
      emissive: 0xc026d3,
      emissiveIntensity: 0.85,
      metalness: 0.96,
      roughness: 0.04,
      ...(QUALITY.enablePhysicalMat ? { clearcoat: 1.0, iridescence: 1.0, iridescenceIOR: 1.85 } : {}),
      transparent: true,
      opacity: 0.88
    });
    const prismGeo = new THREE.OctahedronGeometry(0.24, 0);
    this._dimPrisms = [];
    const prismCount = QUALITY.id === 'low' ? 6 : 8;
    for (let i = 0; i < prismCount; i++) {
      const m = new THREE.Mesh(prismGeo, this._dimPrismMat);
      m.scale.set(0.65, 1.8, 0.25);
      this.dimAuraGroup.add(m);
      this._dimPrisms.push(m);
    }
    const dimPCount = QUALITY.id === 'low' ? 40 : 84;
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
        seed[i * 3 + 2] = 6.5 + Math.random() * 8.5;
      }
      dimPGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      dimPGeo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3));
    }
    this._dimParticlesMat = createOrbitParticleMaterial(0xe0aaff, 0x38bdf8);
    const dimPts = new THREE.Points(dimPGeo, this._dimParticlesMat);
    dimPts.frustumCulled = false;
    this.dimAuraGroup.add(dimPts);
    this.scene.add(this.dimAuraGroup);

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
      this.voids[i].particlesMat?.dispose();
    }
    this.voids = [];

    for (let i = 0; i < this.golems.length; i++) {
      this.scene.remove(this.golems[i].group);
      this.golems[i].hpFillMat.dispose();
    }
    this.golems = [];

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

  spawnVoid(owner, x, z, radius = 9.5, duration = 6.0) {
    const group = new THREE.Group();
    group.position.set(x, 0, z);

    const shellMat = createVoidDomeMaterial();
    const shell = new THREE.Mesh(this._voidShellGeo, shellMat);
    shell.scale.setScalar(radius);
    shell.renderOrder = 3;

    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x27f584,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    const ring = new THREE.Mesh(this._voidRingGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.14;
    ring.scale.setScalar(radius);

    // Floating PBR Iridescent Dark-Matter Singularity Core + Accretion Rings
    const core = new THREE.Mesh(this._voidCoreGeo, this._voidCorePbrMat);
    core.position.y = 1.45;
    const accRing1 = new THREE.Mesh(this._voidAccGeo, this._voidAccPbrMat1);
    accRing1.position.y = 1.45;
    accRing1.rotation.x = Math.PI * 0.42;
    const accRing2 = new THREE.Mesh(this._voidAccGeo, this._voidAccPbrMat2);
    accRing2.position.y = 1.45;
    accRing2.rotation.x = -Math.PI * 0.35;

    // Swirling GPU Void Singularity Particles
    const particlesMat = createOrbitParticleMaterial(0x27f584, 0xa855f7);
    const particles = new THREE.Points(this._voidParticleGeo, particlesMat);
    particles.scale.setScalar(radius);
    particles.frustumCulled = false;

    group.add(shell, ring, core, accRing1, accRing2, particles);
    this.scene.add(group);
    this.voids.push({
      group, shell, ring, core, accRing1, accRing2,
      shellMat, ringMat, particlesMat,
      owner, x, z, radius, life: duration, maxLife: duration
    });
  }

  isInsideEnemyVoid(fighter) {
    for (let i = 0; i < this.voids.length; i++) {
      const v = this.voids[i];
      if (v.owner === fighter || (fighter.teamOwner && fighter.teamOwner === v.owner)) continue;
      if (Math.hypot(fighter.x - v.x, fighter.z - v.z) <= v.radius) {
        return true;
      }
    }
    return false;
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
    // Update Player Astral Mirror Dimension timer & PBR prism crown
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

    // Update Flight halo under flying player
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
        v.ringMat.dispose();
        v.particlesMat?.dispose();
        this.voids.splice(i, 1);
        continue;
      }
      const fade = v.life < 1.1 ? (v.life / 1.1) : 1.0;
      const pulse = 1 + Math.sin(elapsed * 4.2) * 0.015;
      v.shell.scale.setScalar(v.radius * pulse);
      v.shellMat.uniforms.uTime.value = elapsed;
      v.shellMat.uniforms.uFade.value = fade;
      v.ringMat.opacity = 0.92 * fade;
      v.ring.rotation.z = elapsed * 0.4;
      v.core.scale.setScalar(0.88 + Math.sin(elapsed * 5.5) * 0.14);
      v.accRing1.rotation.z = elapsed * 2.4;
      v.accRing1.rotation.y = elapsed * 1.2;
      v.accRing2.rotation.z = -elapsed * 2.1;
      v.accRing2.rotation.x = -Math.PI * 0.35 + Math.sin(elapsed * 1.8) * 0.25;
      if (v.particlesMat) {
        v.particlesMat.uniforms.uTime.value = elapsed;
        v.particlesMat.uniforms.uFade.value = fade;
      }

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
        // Empress Reign is completely invisible to enemy Stone Golems while in Mirror Dimension!
        if ((f.dimensionTimer || 0) > 0) continue;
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
