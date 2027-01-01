import * as THREE from 'three';
import { createForcefieldMaterial } from './forcefield.js';
import { QUALITY } from './quality.js';

/**
 * Custom GLSL GPU Particle Attack Composer for Doctor Doom.
 * Designed around Effekseer-style layered emitter architecture (core flash,
 * helical plasma ribbons, expanding shockwave rings, lightning arcs, and
 * additive GPU spark bursts).
 *
 * Used automatically by EffekseerManager whenever the matching `.efkefc`
 * binary effect file is not yet placed in `public/effects/`.
 */

const PARTICLE_VERT = /* glsl */ `
  attribute vec3 aVel;
  attribute float aPhase;
  attribute float aSize;
  attribute float aSpin;
  attribute float aMode; // 0=burst, 1=helix-rise, 2=orbit-in, 3=ring-expand, 4=meteor

  uniform float uTime;
  uniform float uDuration;
  uniform float uScale;
  uniform float uPointScale;

  varying float vLife;
  varying float vPhase;
  varying float vMode;

  void main() {
    float p = clamp(uTime / uDuration, 0.0, 1.0);
    vLife = p;
    vPhase = aPhase;
    vMode = aMode;

    vec3 pos = position;
    float t = uTime;

    if (aMode < 0.5) {
      // Radial plasma burst with drag + subtle curl
      float drag = 1.0 - exp(-t * 2.8);
      pos += aVel * (drag * 0.65) * uScale;
      pos.y += (aVel.y * t - 2.6 * t * t) * 0.25;
      float swirl = aSpin * t * 1.6;
      float cs = cos(swirl), sn = sin(swirl);
      pos.xz = mat2(cs, -sn, sn, cs) * pos.xz;
    } else if (aMode < 1.5) {
      // Rising helical vortex (Cataclysm / Heavy Charge / Swap)
      float radius = length(aVel.xz) * (0.45 + p * 1.15) * uScale;
      float angle = aPhase * 6.28318 + aSpin * t * 4.2;
      pos.x += cos(angle) * radius;
      pos.z += sin(angle) * radius;
      pos.y += (t * aVel.y) * uScale;
    } else if (aMode < 2.5) {
      // Inward-spiraling void singularity motes
      float shrink = mix(1.35, 0.14, p * p);
      float radius = length(aVel.xz) * shrink * uScale;
      float angle = aPhase * 6.28318 + aSpin * t * 3.1;
      pos.x += cos(angle) * radius;
      pos.z += sin(angle) * radius;
      pos.y += sin(t * 3.5 + aPhase * 12.56) * 0.65 * uScale + (0.5 - p) * aVel.y * 0.35;
    } else if (aMode < 3.5) {
      // Fast expanding shockwave ring
      float r = mix(0.2, 1.0, 1.0 - pow(1.0 - p, 3.0)) * length(aVel.xz) * uScale;
      float angle = aPhase * 6.28318 + aSpin * t * 1.4;
      pos.x += cos(angle) * r;
      pos.z += sin(angle) * r;
      pos.y += sin(angle * 4.0 + t * 8.0) * 0.12 * (1.0 - p) * uScale;
    } else {
      // Falling emerald meteor sparks
      pos += aVel * t * uScale;
      pos.y -= 7.2 * t * t * uScale;
    }

    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    float fade = sin(p * 3.14159);
    gl_PointSize = max(1.0, aSize * uPointScale * (210.0 / max(1.0, -mvPos.z)) * (0.45 + 0.85 * fade));
    gl_Position = projectionMatrix * mvPos;
  }
`;

const PARTICLE_FRAG = /* glsl */ `
  uniform vec3 uColorA;
  uniform vec3 uColorB;
  uniform float uIntensity;

  varying float vLife;
  varying float vPhase;
  varying float vMode;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float d = length(uv);
    if (d > 0.5) discard;

    // Hot white-emerald core with soft plasma halo
    float core = smoothstep(0.26, 0.0, d);
    float halo = pow(max(0.0, 1.0 - d * 2.0), 2.1);

    // Subtle flicker along particle lifetime
    float pulse = 0.82 + 0.18 * sin(vLife * 26.0 + vPhase * 18.0);
    float alpha = halo * (1.0 - pow(vLife, 1.7)) * smoothstep(0.0, 0.08, vLife);

    vec3 baseCol = mix(uColorA, uColorB, clamp(vLife * 1.15 + vPhase * 0.25, 0.0, 1.0));
    vec3 finalCol = mix(baseCol, vec3(1.0, 1.0, 0.96), core * (0.85 - vLife * 0.45));

    gl_FragColor = vec4(finalCol * uIntensity * pulse, alpha);
  }
`;

function createEmitterGeometry(count, cfgFn) {
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(count * 3);
  const vel = new Float32Array(count * 3);
  const phase = new Float32Array(count);
  const size = new Float32Array(count);
  const spin = new Float32Array(count);
  const mode = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    const c = cfgFn(i, count);
    pos[i * 3]     = c.px || 0;
    pos[i * 3 + 1] = c.py || 0;
    pos[i * 3 + 2] = c.pz || 0;
    vel[i * 3]     = c.vx || 0;
    vel[i * 3 + 1] = c.vy || 0;
    vel[i * 3 + 2] = c.vz || 0;
    phase[i] = c.phase !== undefined ? c.phase : Math.random();
    size[i]  = c.size  !== undefined ? c.size  : 1.0;
    spin[i]  = c.spin  !== undefined ? c.spin  : (Math.random() < 0.5 ? -1 : 1) * (1.2 + Math.random() * 1.5);
    mode[i]  = c.mode  !== undefined ? c.mode  : 0;
  }

  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aVel', new THREE.BufferAttribute(vel, 3));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  geo.setAttribute('aSpin', new THREE.BufferAttribute(spin, 1));
  geo.setAttribute('aMode', new THREE.BufferAttribute(mode, 1));
  return geo;
}

function makeMaterial(colorA, colorB, duration, scale, intensity = 1.65) {
  return new THREE.ShaderMaterial({
    vertexShader: PARTICLE_VERT,
    fragmentShader: PARTICLE_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uDuration: { value: duration },
      uScale: { value: scale },
      uPointScale: { value: scale },
      uColorA: { value: new THREE.Color(colorA) },
      uColorB: { value: new THREE.Color(colorB) },
      uIntensity: { value: intensity }
    }
  });
}

function randDir(speedMin, speedMax) {
  const th = Math.random() * Math.PI * 2;
  const ph = Math.acos(2 * Math.random() - 1);
  const spd = speedMin + Math.random() * (speedMax - speedMin);
  return [
    Math.sin(ph) * Math.cos(th) * spd,
    Math.cos(ph) * spd,
    Math.sin(ph) * Math.sin(th) * spd
  ];
}

// Per-attack recipes for Doctor Doom
const DOOM_RECIPES = {
  doom_primary: {
    duration: 0.42,
    build(group, scale) {
      const geo = createEmitterGeometry(56, (i) => {
        if (i < 34) {
          const [vx, vy, vz] = randDir(3.2, 8.5);
          return { vx, vy, vz, size: 0.55 + Math.random() * 0.6, mode: 0 };
        }
        const a = Math.random() * Math.PI * 2;
        return {
          vx: Math.cos(a) * 2.1, vy: 0.2, vz: Math.sin(a) * 2.1,
          phase: a / (Math.PI * 2), size: 0.5, mode: 3
        };
      });
      const mat = makeMaterial(0xbaffc9, 0x16d96e, 0.42, scale, 1.85);
      const pts = new THREE.Points(geo, mat);
      pts.frustumCulled = false;
      group.add(pts);
      return { mats: [mat], geos: [geo] };
    }
  },

  doom_heavy: {
    duration: 0.85,
    build(group, scale) {
      const geo = createEmitterGeometry(180, (i) => {
        if (i < 72) {
          // Explosive emerald plasma burst
          const [vx, vy, vz] = randDir(4.5, 13.5);
          return { vx, vy: Math.abs(vy) * 0.85, vz, size: 0.8 + Math.random() * 0.9, mode: 0 };
        }
        if (i < 132) {
          // Rising double-helix arcane vortex
          const r = 1.6 + Math.random() * 1.4;
          return {
            vx: r, vy: 4.5 + Math.random() * 3.5, vz: 0,
            phase: (i - 72) / 60, size: 0.95 + Math.random() * 0.7,
            spin: (i % 2 === 0 ? 1 : -1) * 1.9, mode: 1
          };
        }
        // Expanding arcane ground ring
        const r = 5.4 + Math.random() * 1.1;
        return {
          py: -0.9,
          vx: r, vy: 0, vz: 0,
          phase: (i - 132) / 48, size: 1.05, mode: 3
        };
      });
      const mat = makeMaterial(0xd8ffe6, 0x0ed47e, 0.85, scale, 1.95);
      const pts = new THREE.Points(geo, mat);
      pts.frustumCulled = false;
      group.add(pts);

      // Rotating arcane energy ring mesh
      const ringGeo = new THREE.TorusGeometry(2.1 * scale, 0.085 * scale, 8, 36);
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0x27f584,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.rotation.x = Math.PI / 2;
      group.add(ring);

      // Vertical lightning spire flashes
      const boltGeo = new THREE.CylinderGeometry(0.06 * scale, 0.24 * scale, 6.2 * scale, 6, 1, true);
      const boltMat = new THREE.MeshBasicMaterial({
        color: 0xb6ffdb,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      const bolts = [];
      for (let b = 0; b < 4; b++) {
        const bm = new THREE.Mesh(boltGeo, boltMat);
        const ang = (b / 4) * Math.PI * 2 + Math.random() * 0.6;
        bm.position.set(Math.cos(ang) * 1.4 * scale, 1.8 * scale, Math.sin(ang) * 1.4 * scale);
        bm.rotation.z = (Math.random() - 0.5) * 0.45;
        bm.rotation.x = (Math.random() - 0.5) * 0.45;
        group.add(bm);
        bolts.push(bm);
      }

      return {
        mats: [mat, ringMat, boltMat],
        geos: [geo, ringGeo, boltGeo],
        update(p) {
          const s = 0.35 + (1 - Math.pow(1 - p, 3)) * 2.1;
          ring.scale.set(s, s, s);
          ring.rotation.z = p * 5.2;
          ringMat.opacity = (1 - p) * 0.92;
          const bAlpha = Math.max(0, 1 - p * 2.2) * 0.85;
          boltMat.opacity = bAlpha;
          for (const bm of bolts) bm.scale.y = 0.7 + p * 0.9;
        }
      };
    }
  },

  doom_multi: {
    duration: 0.68,
    build(group, scale) {
      const geo = createEmitterGeometry(120, (i) => {
        if (i < 72) {
          // Fan-shaped emerald barrage sparks
          const fan = ((i / 72) - 0.5) * Math.PI * 1.4;
          const spd = 6.5 + Math.random() * 6.5;
          return {
            vx: Math.sin(fan) * spd, vy: (Math.random() - 0.3) * 4.5, vz: Math.cos(fan) * spd,
            size: 0.72 + Math.random() * 0.65, mode: 0
          };
        }
        // Twin orbiting charge ribbons
        return {
          vx: 1.55 + Math.random() * 0.9, vy: 2.2 + Math.random() * 1.8, vz: 0,
          phase: (i - 72) / 48, size: 0.82,
          spin: (i % 2 === 0 ? 1 : -1) * 2.8, mode: 1
        };
      });
      const mat = makeMaterial(0x88ffd0, 0x10b981, 0.68, scale, 1.8);
      const pts = new THREE.Points(geo, mat);
      pts.frustumCulled = false;
      group.add(pts);
      return { mats: [mat], geos: [geo] };
    }
  },

  doom_ult: {
    duration: 1.45,
    build(group, scale) {
      const geo = createEmitterGeometry(280, (i) => {
        if (i < 130) {
          // Sky-piercing helical plasma pillar
          const r = 1.4 + Math.random() * 2.8;
          return {
            py: -0.6,
            vx: r, vy: 6.5 + Math.random() * 6.5, vz: 0,
            phase: i / 130, size: 1.05 + Math.random() * 0.9,
            spin: (i % 2 === 0 ? 1 : -1) * (1.8 + Math.random() * 1.2), mode: 1
          };
        }
        if (i < 200) {
          // Expanding rune shockwave ring
          return {
            py: -0.5,
            vx: 7.5 + Math.random() * 2.0, vy: 0, vz: 0,
            phase: (i - 130) / 70, size: 1.15, mode: 3
          };
        }
        // Falling emerald-violet meteor sparks
        const [vx, , vz] = randDir(2.0, 7.5);
        return {
          px: vx * 0.6, py: 5.5 + Math.random() * 3.5, pz: vz * 0.6,
          vx: vx * 0.65, vy: 0.4 + Math.random() * 1.4, vz: vz * 0.65,
          size: 0.9 + Math.random() * 0.8, mode: 4
        };
      });
      const mat = makeMaterial(0x27f584, 0x9b5de5, 1.45, scale, 2.0);
      const pts = new THREE.Points(geo, mat);
      pts.frustumCulled = false;
      group.add(pts);

      // Counter-rotating dual arcane halos
      const ringGeo1 = new THREE.TorusGeometry(2.6 * scale, 0.1 * scale, 8, 42);
      const ringMat1 = new THREE.MeshBasicMaterial({
        color: 0x27f584, transparent: true, opacity: 0.95,
        blending: THREE.AdditiveBlending, depthWrite: false
      });
      const ring1 = new THREE.Mesh(ringGeo1, ringMat1);
      ring1.rotation.x = Math.PI / 2;
      group.add(ring1);

      const ringGeo2 = new THREE.TorusGeometry(3.4 * scale, 0.08 * scale, 8, 42);
      const ringMat2 = new THREE.MeshBasicMaterial({
        color: 0xb066ff, transparent: true, opacity: 0.85,
        blending: THREE.AdditiveBlending, depthWrite: false
      });
      const ring2 = new THREE.Mesh(ringGeo2, ringMat2);
      ring2.rotation.x = Math.PI / 2;
      group.add(ring2);

      // Central vortex energy column
      const colGeo = new THREE.CylinderGeometry(0.65 * scale, 1.85 * scale, 14 * scale, 16, 1, true);
      const colMat = new THREE.MeshBasicMaterial({
        color: 0x27f584, transparent: true, opacity: 0.42,
        side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false
      });
      const col = new THREE.Mesh(colGeo, colMat);
      col.position.y = 6.2 * scale;
      group.add(col);

      return {
        mats: [mat, ringMat1, ringMat2, colMat],
        geos: [geo, ringGeo1, ringGeo2, colGeo],
        update(p) {
          const ease = 1 - Math.pow(1 - p, 3);
          ring1.scale.setScalar(0.35 + ease * 2.2);
          ring1.rotation.z = p * 4.5;
          ringMat1.opacity = (1 - p) * 0.95;

          ring2.scale.setScalar(0.5 + ease * 2.6);
          ring2.rotation.z = -p * 3.8;
          ring2.position.y = p * 2.8 * scale;
          ringMat2.opacity = (1 - p) * 0.82;

          col.scale.set(0.45 + ease * 1.15, 1.0, 0.45 + ease * 1.15);
          colMat.opacity = Math.sin(p * Math.PI) * 0.48;
        }
      };
    }
  },

  doom_void: {
    duration: 1.35,
    build(group, scale) {
      const pCount = QUALITY.id === 'low' ? 110 : 220;
      const split1 = Math.floor(pCount * 0.42);
      const split2 = Math.floor(pCount * 0.76);
      const geo = createEmitterGeometry(pCount, (i) => {
        if (i < split1) {
          // Dark-matter inward spiraling singularity motes
          return {
            vx: 3.4 + Math.random() * 3.0, vy: (Math.random() - 0.5) * 3.4, vz: 0,
            phase: i / split1, size: 0.9 + Math.random() * 0.75,
            spin: 2.2 + Math.random() * 1.3, mode: 2
          };
        }
        if (i < split2) {
          // Violent radial gravitational knockback blast wave (-60 power pulse)
          const [vx, vy, vz] = randDir(7.5, 16.5);
          return { vx, vy: Math.abs(vy) * 0.45, vz, size: 0.95 + Math.random() * 0.8, mode: 0 };
        }
        // Expanding event-horizon ground shockwave motes
        return {
          vx: 8.8 + Math.random() * 1.2, vy: 0, vz: 0,
          phase: (i - split2) / Math.max(1, pCount - split2), size: 1.15, mode: 3
        };
      });
      const mat = makeMaterial(0x27f584, 0x9333ea, 1.35, scale, 2.05);
      const pts = new THREE.Points(geo, mat);
      pts.frustumCulled = false;
      group.add(pts);

      const coreMat = new THREE.MeshStandardMaterial({
        color: 0x05020c,
        emissive: 0x27f584,
        emissiveIntensity: 0.65,
        metalness: 0.9,
        roughness: 0.12,
        transparent: true,
        opacity: 0.92
      });
      const coreGeo = new THREE.SphereGeometry(1.05 * scale, 16, 12);
      const core = new THREE.Mesh(coreGeo, coreMat);
      core.position.y = 1.15 * scale;
      group.add(core);

      const rimGeo = new THREE.TorusGeometry(1.7 * scale, 0.095 * scale, 8, 36);
      const rimMat = new THREE.MeshBasicMaterial({
        color: 0x27f584, transparent: true, opacity: 0.95,
        blending: THREE.AdditiveBlending, depthWrite: false
      });
      const rim = new THREE.Mesh(rimGeo, rimMat);
      rim.position.y = 1.15 * scale;
      rim.rotation.x = Math.PI / 2;
      group.add(rim);

      const rim2Mat = new THREE.MeshBasicMaterial({
        color: 0xa855f7, transparent: true, opacity: 0.9,
        blending: THREE.AdditiveBlending, depthWrite: false
      });
      const rim2 = new THREE.Mesh(rimGeo, rim2Mat);
      rim2.position.y = 1.15 * scale;
      rim2.rotation.x = Math.PI / 3;
      group.add(rim2);

      return {
        mats: [mat, coreMat, rimMat, rim2Mat],
        geos: [geo, coreGeo, rimGeo],
        update(p) {
          const pulse = Math.sin(p * Math.PI);
          core.scale.setScalar(0.45 + pulse * 1.15);
          coreMat.opacity = pulse * 0.92;
          rim.scale.setScalar(0.55 + p * 3.8);
          rim.rotation.y = p * 5.2;
          rim.rotation.z = p * 2.8;
          rimMat.opacity = (1 - p) * 0.95;

          rim2.scale.setScalar(0.45 + p * 2.6);
          rim2.rotation.y = -p * 6.0;
          rim2.rotation.x = Math.PI / 3 + p * 3.2;
          rim2Mat.opacity = (1 - p) * 0.9;
        }
      };
    }
  },

  doom_shield: {
    duration: 0.95,
    build(group, scale) {
      const pCount = QUALITY.id === 'low' ? 76 : 140;
      const split = Math.floor(pCount * 0.58);
      const geo = createEmitterGeometry(pCount, (i) => {
        if (i < split) {
          const th = Math.random() * Math.PI * 2;
          const ph = Math.acos(2 * Math.random() - 1);
          const r = 1.85;
          return {
            px: Math.sin(ph) * Math.cos(th) * r * scale,
            py: Math.cos(ph) * r * scale,
            pz: Math.sin(ph) * Math.sin(th) * r * scale,
            vx: r * 1.25, vy: 1.4, vz: 0,
            phase: i / split, size: 0.75, mode: 1
          };
        }
        return {
          vx: 3.4 + Math.random() * 0.5, vy: 0, vz: 0,
          phase: (i - split) / Math.max(1, pCount - split), size: 0.95, mode: 3
        };
      });
      const mat = makeMaterial(0x6ee7b7, 0xfacc15, 0.95, scale, 1.95);
      const pts = new THREE.Points(geo, mat);
      pts.frustumCulled = false;
      group.add(pts);

      const domeGeo = new THREE.SphereGeometry(1.8 * scale, 26, 18);
      const domeMat = createForcefieldMaterial(0x27f584, 0xffd166, 0.92);
      const dome = new THREE.Mesh(domeGeo, domeMat);
      group.add(dome);

      return {
        mats: [mat, domeMat],
        geos: [geo, domeGeo],
        update(p, elapsed) {
          dome.scale.setScalar(0.72 + (1 - Math.pow(1 - p, 3)) * 1.15);
          dome.rotation.y = p * 2.4;
          domeMat.uniforms.uTime.value = elapsed * 2.2;
          domeMat.uniforms.uOvercharge.value = 1.0;
          domeMat.uniforms.uOpacity.value = (1 - p) * 0.92;
        }
      };
    }
  },

  empress_shield: {
    duration: 0.85,
    build(group, scale) {
      const pCount = QUALITY.id === 'low' ? 64 : 110;
      const geo = createEmitterGeometry(pCount, (i) => ({
        vx: 2.8 + Math.random() * 0.8, vy: 1.2 + Math.random() * 1.2, vz: 0,
        phase: i / pCount, size: 0.78, mode: i % 2 === 0 ? 1 : 3
      }));
      const mat = makeMaterial(0xe0aaff, 0xffd166, 0.85, scale, 1.9);
      const pts = new THREE.Points(geo, mat);
      pts.frustumCulled = false;
      group.add(pts);

      const domeGeo = new THREE.SphereGeometry(1.8 * scale, 24, 18);
      const domeMat = createForcefieldMaterial(0xc77dff, 0xffe066, 0.9);
      const dome = new THREE.Mesh(domeGeo, domeMat);
      group.add(dome);

      return {
        mats: [mat, domeMat],
        geos: [geo, domeGeo],
        update(p, elapsed) {
          dome.scale.setScalar(0.75 + (1 - Math.pow(1 - p, 3)) * 1.05);
          domeMat.uniforms.uTime.value = elapsed * 2.0;
          domeMat.uniforms.uOpacity.value = (1 - p) * 0.88;
        }
      };
    }
  },

  empress_dim: {
    duration: 1.25,
    build(group, scale) {
      const pCount = QUALITY.id === 'low' ? 96 : 190;
      const split = Math.floor(pCount * 0.62);
      const geo = createEmitterGeometry(pCount, (i) => {
        if (i < split) {
          // Swirling astral mirror-prism helix motes
          return {
            py: -0.6,
            vx: 1.6 + Math.random() * 2.4, vy: 4.2 + Math.random() * 3.8, vz: 0,
            phase: i / split, size: 0.95 + Math.random() * 0.7,
            spin: (i % 2 === 0 ? 1 : -1) * 2.9, mode: 1
          };
        }
        return {
          py: -0.4,
          vx: 7.5 + Math.random() * 1.8, vy: 0, vz: 0,
          phase: (i - split) / Math.max(1, pCount - split), size: 1.1, mode: 3
        };
      });
      const mat = makeMaterial(0xe0aaff, 0x38bdf8, 1.25, scale, 2.05);
      const pts = new THREE.Points(geo, mat);
      pts.frustumCulled = false;
      group.add(pts);

      // Iridescent PBR mirror-prism shards unfolding into another dimension
      const shardMat = new THREE.MeshStandardMaterial({
        color: 0xf5d0fe,
        emissive: 0xc026d3,
        emissiveIntensity: 0.9,
        metalness: 0.92,
        roughness: 0.08,
        transparent: true,
        opacity: 0.92
      });
      const shardGeo = new THREE.OctahedronGeometry(0.38 * scale, 0);
      const shards = [];
      for (let s = 0; s < 6; s++) {
        const sm = new THREE.Mesh(shardGeo, shardMat);
        sm.scale.set(0.65, 1.85, 0.22);
        group.add(sm);
        shards.push(sm);
      }

      const riftGeo = new THREE.SphereGeometry(1.9 * scale, 24, 18);
      const riftMat = createForcefieldMaterial(0xc77dff, 0x38bdf8, 0.85);
      const rift = new THREE.Mesh(riftGeo, riftMat);
      group.add(rift);

      return {
        mats: [mat, shardMat, riftMat],
        geos: [geo, shardGeo, riftGeo],
        update(p, elapsed) {
          const ease = 1 - Math.pow(1 - p, 3);
          for (let s = 0; s < shards.length; s++) {
            const ang = (s / shards.length) * Math.PI * 2 + p * 4.2;
            const rad = (0.7 + ease * 2.8) * scale;
            shards[s].position.set(Math.cos(ang) * rad, (0.2 + p * 1.8) * scale, Math.sin(ang) * rad);
            shards[s].rotation.set(p * 5 + s, ang, p * 3);
          }
          shardMat.opacity = (1 - p) * 0.95;
          rift.scale.setScalar(0.5 + ease * 2.2);
          riftMat.uniforms.uTime.value = elapsed * 2.5;
          riftMat.uniforms.uOvercharge.value = 1.0;
          riftMat.uniforms.uOpacity.value = (1 - p) * 0.88;
        }
      };
    }
  },

  empress_dim_break: {
    duration: 1.05,
    build(group, scale) {
      const pCount = QUALITY.id === 'low' ? 90 : 180;
      const geo = createEmitterGeometry(pCount, (i) => {
        if (i < pCount * 0.68) {
          const [vx, vy, vz] = randDir(6.5, 16.5);
          return { vx, vy: Math.abs(vy) * 0.7 + 1.5, vz, size: 0.95 + Math.random() * 0.85, mode: 0 };
        }
        return {
          vx: 8.2 + Math.random() * 1.5, vy: 0, vz: 0,
          phase: i / pCount, size: 1.15, mode: 3
        };
      });
      const mat = makeMaterial(0xf5d0fe, 0x27f584, 1.05, scale, 2.2);
      const pts = new THREE.Points(geo, mat);
      pts.frustumCulled = false;
      group.add(pts);

      // Shattering PBR mirror glass fragments flying outward
      const fragMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: 0xd946ef,
        emissiveIntensity: 1.2,
        metalness: 0.92,
        roughness: 0.08,
        transparent: true,
        opacity: 0.95
      });
      const fragGeo = new THREE.OctahedronGeometry(0.32 * scale, 0);
      const frags = [];
      for (let k = 0; k < 8; k++) {
        const fm = new THREE.Mesh(fragGeo, fragMat);
        fm.scale.set(0.8, 1.4, 0.18);
        group.add(fm);
        frags.push(fm);
      }

      return {
        mats: [mat, fragMat],
        geos: [geo, fragGeo],
        update(p) {
          const ease = 1 - Math.pow(1 - p, 2.4);
          for (let k = 0; k < frags.length; k++) {
            const ang = (k / frags.length) * Math.PI * 2 + 0.35;
            const r = (0.4 + ease * 3.8) * scale;
            frags[k].position.set(Math.cos(ang) * r, (0.8 + Math.sin(p * Math.PI) * 1.4 - p * p * 1.6) * scale, Math.sin(ang) * r);
            frags[k].rotation.set(p * 9 + k, p * 7, p * 6 + k);
          }
          fragMat.opacity = (1 - p) * 0.95;
        }
      };
    }
  },

  doom_swap: {
    duration: 0.78,
    build(group, scale) {
      const geo = createEmitterGeometry(140, (i) => {
        if (i < 88) {
          // Emerald-gold vertical teleport rift spiral
          return {
            py: -0.9,
            vx: 1.15 + Math.random() * 1.2, vy: 5.5 + Math.random() * 3.0, vz: 0,
            phase: i / 88, size: 0.85 + Math.random() * 0.6,
            spin: (i % 2 === 0 ? 1 : -1) * 3.6, mode: 1
          };
        }
        return {
          py: -0.5,
          vx: 4.5 + Math.random() * 0.8, vy: 0, vz: 0,
          phase: (i - 88) / 52, size: 0.9, mode: 3
        };
      });
      const mat = makeMaterial(0x27f584, 0xfacc15, 0.78, scale, 2.0);
      const pts = new THREE.Points(geo, mat);
      pts.frustumCulled = false;
      group.add(pts);

      const portalGeo = new THREE.TorusGeometry(1.5 * scale, 0.08 * scale, 8, 32);
      const portalMat = new THREE.MeshBasicMaterial({
        color: 0xfde047, transparent: true, opacity: 0.9,
        blending: THREE.AdditiveBlending, depthWrite: false
      });
      const portal = new THREE.Mesh(portalGeo, portalMat);
      portal.rotation.x = Math.PI / 2;
      group.add(portal);

      return {
        mats: [mat, portalMat],
        geos: [geo, portalGeo],
        update(p) {
          portal.scale.setScalar(0.35 + p * 1.9);
          portal.position.y = p * 2.2 * scale;
          portalMat.opacity = (1 - p) * 0.92;
        }
      };
    }
  },

  // ==================== IRON MAN (MARK LXXXV) ====================

  iron_primary: {
    duration: 0.34,
    build(group, scale) {
      const pCount = QUALITY.id === 'low' ? 36 : 64;
      const geo = createEmitterGeometry(pCount, (i) => {
        if (i < pCount * 0.6) {
          // Tight forward cyan-white repulsor muzzle sparks along -Z
          const spread = 0.45;
          const spd = 6.5 + Math.random() * 8.5;
          return {
            vx: (Math.random() - 0.5) * spd * spread,
            vy: (Math.random() - 0.5) * spd * spread,
            vz: -spd,
            size: 0.55 + Math.random() * 0.55,
            mode: 0
          };
        }
        const a = Math.random() * Math.PI * 2;
        return {
          vx: Math.cos(a) * 1.8, vy: 0.1, vz: Math.sin(a) * 1.8,
          phase: a / (Math.PI * 2), size: 0.48, mode: 3
        };
      });
      const mat = makeMaterial(0xe0fbff, 0x38e8ff, 0.34, scale, 2.2);
      const pts = new THREE.Points(geo, mat);
      pts.frustumCulled = false;
      group.add(pts);

      // Perpendicular Mach shock-ring facing downrange (-Z)
      const ringGeo = new THREE.TorusGeometry(0.55 * scale, 0.045 * scale, 8, 24);
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0x38e8ff, transparent: true, opacity: 0.95,
        blending: THREE.AdditiveBlending, depthWrite: false
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.z = -0.35 * scale;
      group.add(ring);

      const coreGeo = new THREE.SphereGeometry(0.28 * scale, 10, 8);
      const coreMat = new THREE.MeshBasicMaterial({
        color: 0xffffff, transparent: true, opacity: 0.95,
        blending: THREE.AdditiveBlending, depthWrite: false
      });
      const core = new THREE.Mesh(coreGeo, coreMat);
      core.position.z = -0.25 * scale;
      group.add(core);

      return {
        mats: [mat, ringMat, coreMat],
        geos: [geo, ringGeo, coreGeo],
        update(p) {
          const ease = 1 - Math.pow(1 - p, 3);
          ring.scale.setScalar(0.45 + ease * 1.8);
          ring.position.z = -(0.35 + ease * 1.45) * scale;
          ringMat.opacity = (1 - p) * 0.92;
          core.scale.setScalar(Math.max(0.05, 1 - p * 1.6));
          coreMat.opacity = Math.max(0, 1 - p * 1.7);
        }
      };
    }
  },

  iron_unibeam: {
    duration: 0.72,
    build(group, scale) {
      const pCount = QUALITY.id === 'low' ? 100 : 180;
      const geo = createEmitterGeometry(pCount, (i) => {
        if (i < pCount * 0.6) {
          // Spiraling cyan energy sheath around the beam
          const z = -Math.random() * 16.0;
          return {
            pz: z * scale,
            vx: 0.65 + Math.random() * 1.15, vy: 0.8, vz: 0,
            phase: i / pCount, size: 0.88 + Math.random() * 0.65,
            spin: (i % 2 === 0 ? 1 : -1) * 4.5, mode: 1
          };
        }
        const [vx, vy, vz] = randDir(4.5, 13.0);
        return { vx, vy, vz: -Math.abs(vz) * 1.1, size: 0.82, mode: 0 };
      });
      const mat = makeMaterial(0xffffff, 0x38e8ff, 0.72, scale, 2.4);
      const pts = new THREE.Points(geo, mat);
      pts.frustumCulled = false;
      group.add(pts);

      const len = 18.0 * scale;
      // Blazing white core laser cylinder pointing along -Z
      const coreGeo = new THREE.CylinderGeometry(0.18 * scale, 0.28 * scale, len, 12, 1, true);
      coreGeo.rotateX(Math.PI / 2);
      const coreMat = new THREE.MeshBasicMaterial({
        color: 0xffffff, transparent: true, opacity: 0.96,
        side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false
      });
      const core = new THREE.Mesh(coreGeo, coreMat);
      core.position.z = -len * 0.5;
      group.add(core);

      // Outer translucent cyan plasma sheath
      const sheathGeo = new THREE.CylinderGeometry(0.48 * scale, 0.72 * scale, len, 14, 1, true);
      sheathGeo.rotateX(Math.PI / 2);
      const sheathMat = new THREE.MeshBasicMaterial({
        color: 0x38e8ff, transparent: true, opacity: 0.58,
        side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false
      });
      const sheath = new THREE.Mesh(sheathGeo, sheathMat);
      sheath.position.z = -len * 0.5;
      group.add(sheath);

      // 3 expanding gold-cyan Mach shock rings spaced downrange
      const ringGeo = new THREE.TorusGeometry(0.85 * scale, 0.065 * scale, 8, 28);
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0xffc83d, transparent: true, opacity: 0.9,
        blending: THREE.AdditiveBlending, depthWrite: false
      });
      const rings = [];
      for (let r = 0; r < 3; r++) {
        const rm = new THREE.Mesh(ringGeo, ringMat);
        rm.position.z = -(1.2 + r * 3.8) * scale;
        group.add(rm);
        rings.push(rm);
      }

      return {
        mats: [mat, coreMat, sheathMat, ringMat],
        geos: [geo, coreGeo, sheathGeo, ringGeo],
        update(p) {
          const beamW = p < 0.16 ? (0.4 + (p / 0.16) * 0.95) : Math.max(0.05, 1.35 * (1 - (p - 0.16) / 0.84));
          core.scale.set(beamW, beamW, 1);
          sheath.scale.set(beamW * 1.15, beamW * 1.15, 1);
          coreMat.opacity = Math.max(0, 1 - Math.pow(p, 1.6));
          sheathMat.opacity = Math.max(0, (1 - p) * 0.62);
          ringMat.opacity = Math.max(0, (1 - p) * 0.92);
          for (let r = 0; r < rings.length; r++) {
            const rp = Math.min(1, p * 1.25);
            rings[r].scale.setScalar(0.5 + rp * (1.8 + r * 0.45));
            rings[r].position.z = -(1.0 + r * 3.5 + rp * 5.0) * scale;
          }
        }
      };
    }
  },

  iron_heavy: {
    duration: 0.72,
    build(group, scale) {
      return DOOM_RECIPES.iron_unibeam.build(group, scale * 0.88);
    }
  },

  iron_missiles: {
    duration: 0.64,
    build(group, scale) {
      const pCount = QUALITY.id === 'low' ? 68 : 130;
      const geo = createEmitterGeometry(pCount, (i) => {
        if (i < pCount * 0.72) {
          const fan = ((i / pCount) - 0.5) * Math.PI * 0.95;
          const spd = 7.0 + Math.random() * 8.0;
          return {
            vx: Math.sin(fan) * spd, vy: (Math.random() - 0.25) * 4.5, vz: -Math.cos(fan) * spd,
            size: 0.78 + Math.random() * 0.68, mode: 0
          };
        }
        return {
          vx: 2.2 + Math.random() * 0.9, vy: 1.5, vz: 0,
          phase: i / pCount, size: 0.85, mode: 3
        };
      });
      const mat = makeMaterial(0xffe066, 0xff3b30, 0.64, scale, 2.05);
      const pts = new THREE.Points(geo, mat);
      pts.frustumCulled = false;
      group.add(pts);
      return { mats: [mat], geos: [geo] };
    }
  },

  iron_multi: {
    duration: 0.64,
    build(group, scale) {
      return DOOM_RECIPES.iron_missiles.build(group, scale);
    }
  },

  iron_ult: {
    duration: 1.4,
    build(group, scale) {
      const pCount = QUALITY.id === 'low' ? 140 : 260;
      const geo = createEmitterGeometry(pCount, (i) => {
        if (i < pCount * 0.48) {
          return {
            py: -0.5,
            vx: 1.5 + Math.random() * 3.0, vy: 7.0 + Math.random() * 6.5, vz: 0,
            phase: i / pCount, size: 1.0 + Math.random() * 0.85,
            spin: (i % 2 === 0 ? 1 : -1) * 2.4, mode: 1
          };
        }
        if (i < pCount * 0.78) {
          const [vx, vy, vz] = randDir(7.5, 16.5);
          return { vx, vy: Math.abs(vy) * 0.7, vz, size: 0.95 + Math.random() * 0.75, mode: 0 };
        }
        return {
          py: -0.4,
          vx: 8.5 + Math.random() * 1.5, vy: 0, vz: 0,
          phase: i / pCount, size: 1.15, mode: 3
        };
      });
      const mat = makeMaterial(0x38e8ff, 0xffc83d, 1.4, scale, 2.25);
      const pts = new THREE.Points(geo, mat);
      pts.frustumCulled = false;
      group.add(pts);

      const colGeo = new THREE.CylinderGeometry(0.55 * scale, 2.2 * scale, 16 * scale, 16, 1, true);
      const colMat = new THREE.MeshBasicMaterial({
        color: 0x38e8ff, transparent: true, opacity: 0.5,
        side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false
      });
      const col = new THREE.Mesh(colGeo, colMat);
      col.position.y = 7.0 * scale;
      group.add(col);

      const ringGeo = new THREE.TorusGeometry(2.5 * scale, 0.11 * scale, 8, 40);
      const ringMat1 = new THREE.MeshBasicMaterial({
        color: 0xffc83d, transparent: true, opacity: 0.95,
        blending: THREE.AdditiveBlending, depthWrite: false
      });
      const ringMat2 = new THREE.MeshBasicMaterial({
        color: 0xff3b30, transparent: true, opacity: 0.88,
        blending: THREE.AdditiveBlending, depthWrite: false
      });
      const r1 = new THREE.Mesh(ringGeo, ringMat1); r1.rotation.x = Math.PI / 2;
      const r2 = new THREE.Mesh(ringGeo, ringMat2); r2.rotation.x = Math.PI / 2;
      group.add(r1, r2);

      return {
        mats: [mat, colMat, ringMat1, ringMat2],
        geos: [geo, colGeo, ringGeo],
        update(p) {
          const ease = 1 - Math.pow(1 - p, 3);
          col.scale.set(0.45 + ease * 1.25, 1, 0.45 + ease * 1.25);
          colMat.opacity = Math.sin(p * Math.PI) * 0.55;
          r1.scale.setScalar(0.35 + ease * 2.5);
          r1.rotation.z = p * 5.0;
          ringMat1.opacity = (1 - p) * 0.95;
          r2.scale.setScalar(0.45 + ease * 3.1);
          r2.position.y = p * 3.2 * scale;
          r2.rotation.z = -p * 4.2;
          ringMat2.opacity = (1 - p) * 0.85;
        }
      };
    }
  },

  iron_overdrive: {
    duration: 0.95,
    build(group, scale) {
      const pCount = QUALITY.id === 'low' ? 76 : 140;
      const geo = createEmitterGeometry(pCount, (i) => ({
        py: -0.5,
        vx: 1.5 + Math.random() * 1.8, vy: 4.5 + Math.random() * 3.0, vz: 0,
        phase: i / pCount, size: 0.88,
        spin: (i % 2 === 0 ? 1 : -1) * 3.2, mode: i % 3 === 0 ? 3 : 1
      }));
      const mat = makeMaterial(0x38e8ff, 0xffc83d, 0.95, scale, 2.2);
      const pts = new THREE.Points(geo, mat);
      pts.frustumCulled = false;
      group.add(pts);

      const sphGeo = new THREE.SphereGeometry(1.4 * scale, 22, 16);
      const sphMat = createForcefieldMaterial(0x38e8ff, 0xffc83d, 0.9);
      const sph = new THREE.Mesh(sphGeo, sphMat);
      group.add(sph);

      return {
        mats: [mat, sphMat],
        geos: [geo, sphGeo],
        update(p, elapsed) {
          sph.scale.setScalar(0.5 + (1 - Math.pow(1 - p, 3)) * 1.9);
          sphMat.uniforms.uTime.value = elapsed * 2.8;
          sphMat.uniforms.uOvercharge.value = 1.0;
          sphMat.uniforms.uOpacity.value = (1 - p) * 0.9;
        }
      };
    }
  },

  iron_shield: {
    duration: 0.88,
    build(group, scale) {
      const pCount = QUALITY.id === 'low' ? 68 : 120;
      const geo = createEmitterGeometry(pCount, (i) => ({
        vx: 3.1 + Math.random() * 0.8, vy: 1.4, vz: 0,
        phase: i / pCount, size: 0.78, mode: i % 2 === 0 ? 1 : 3
      }));
      const mat = makeMaterial(0x38e8ff, 0xffc83d, 0.88, scale, 2.05);
      const pts = new THREE.Points(geo, mat);
      pts.frustumCulled = false;
      group.add(pts);

      const domeGeo = new THREE.SphereGeometry(1.8 * scale, 24, 18);
      const domeMat = createForcefieldMaterial(0x38e8ff, 0xffc83d, 0.92);
      const dome = new THREE.Mesh(domeGeo, domeMat);
      group.add(dome);

      return {
        mats: [mat, domeMat],
        geos: [geo, domeGeo],
        update(p, elapsed) {
          dome.scale.setScalar(0.75 + (1 - Math.pow(1 - p, 3)) * 1.08);
          domeMat.uniforms.uTime.value = elapsed * 2.4;
          domeMat.uniforms.uOvercharge.value = 1.0;
          domeMat.uniforms.uOpacity.value = (1 - p) * 0.92;
        }
      };
    }
  },

  iron_flight: {
    duration: 0.65,
    build(group, scale) {
      const pCount = QUALITY.id === 'low' ? 56 : 100;
      const geo = createEmitterGeometry(pCount, (i) => {
        if (i < pCount * 0.55) {
          return {
            vx: (Math.random() - 0.5) * 3.0, vy: -8.0 - Math.random() * 5.0, vz: (Math.random() - 0.5) * 3.0,
            size: 0.85, mode: 0
          };
        }
        return {
          py: -0.2,
          vx: 4.8 + Math.random() * 1.0, vy: 0, vz: 0,
          phase: i / pCount, size: 1.0, mode: 3
        };
      });
      const mat = makeMaterial(0xe0fbff, 0x38e8ff, 0.65, scale, 2.2);
      const pts = new THREE.Points(geo, mat);
      pts.frustumCulled = false;
      group.add(pts);

      const coneGeo = new THREE.ConeGeometry(1.15 * scale, 2.8 * scale, 16, 1, true);
      const coneMat = new THREE.MeshBasicMaterial({
        color: 0x38e8ff, transparent: true, opacity: 0.78,
        side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false
      });
      const cone = new THREE.Mesh(coneGeo, coneMat);
      cone.position.y = -0.8 * scale;
      group.add(cone);

      return {
        mats: [mat, coneMat],
        geos: [geo, coneGeo],
        update(p) {
          cone.scale.set(0.6 + p * 1.1, 1.0 + p * 0.5, 0.6 + p * 1.1);
          coneMat.opacity = (1 - p) * 0.82;
        }
      };
    }
  },

  // ==================== EMPRESS REIGN ====================

  empress_primary: {
    duration: 0.4,
    build(group, scale) {
      const pCount = QUALITY.id === 'low' ? 36 : 60;
      const geo = createEmitterGeometry(pCount, (i) => {
        if (i < pCount * 0.6) {
          const [vx, vy, vz] = randDir(3.2, 8.2);
          return { vx, vy, vz, size: 0.55 + Math.random() * 0.55, mode: 0 };
        }
        return { vx: 2.2, vy: 0.2, vz: 0, phase: i / pCount, size: 0.52, mode: 3 };
      });
      const mat = makeMaterial(0xf5d0fe, 0xa855f7, 0.4, scale, 2.0);
      const pts = new THREE.Points(geo, mat);
      pts.frustumCulled = false;
      group.add(pts);
      return { mats: [mat], geos: [geo] };
    }
  },

  empress_heavy: {
    duration: 0.85,
    build(group, scale) {
      const pCount = QUALITY.id === 'low' ? 96 : 165;
      const geo = createEmitterGeometry(pCount, (i) => {
        if (i < pCount * 0.45) {
          const [vx, vy, vz] = randDir(4.8, 13.0);
          return { vx, vy: Math.abs(vy) * 0.8, vz, size: 0.85 + Math.random() * 0.8, mode: 0 };
        }
        if (i < pCount * 0.78) {
          return {
            vx: 1.8 + Math.random() * 1.4, vy: 4.5 + Math.random() * 3.0, vz: 0,
            phase: i / pCount, size: 0.92, spin: (i % 2 === 0 ? 1 : -1) * 2.4, mode: 1
          };
        }
        return { py: -0.6, vx: 5.5 + Math.random(), vy: 0, vz: 0, phase: i / pCount, size: 1.05, mode: 3 };
      });
      const mat = makeMaterial(0xffd166, 0xc77dff, 0.85, scale, 2.1);
      const pts = new THREE.Points(geo, mat);
      pts.frustumCulled = false;
      group.add(pts);

      const ringGeo = new THREE.TorusGeometry(2.0 * scale, 0.08 * scale, 8, 34);
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0xc77dff, transparent: true, opacity: 0.9,
        blending: THREE.AdditiveBlending, depthWrite: false
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.rotation.x = Math.PI / 2;
      group.add(ring);

      return {
        mats: [mat, ringMat],
        geos: [geo, ringGeo],
        update(p) {
          ring.scale.setScalar(0.35 + (1 - Math.pow(1 - p, 3)) * 2.2);
          ring.rotation.z = p * 4.8;
          ringMat.opacity = (1 - p) * 0.92;
        }
      };
    }
  },

  empress_multi: {
    duration: 0.68,
    build(group, scale) {
      const pCount = QUALITY.id === 'low' ? 68 : 120;
      const geo = createEmitterGeometry(pCount, (i) => {
        if (i < pCount * 0.62) {
          const fan = ((i / pCount) - 0.5) * Math.PI * 1.4;
          const spd = 6.5 + Math.random() * 6.5;
          return {
            vx: Math.sin(fan) * spd, vy: (Math.random() - 0.3) * 4.2, vz: -Math.cos(fan) * spd,
            size: 0.72 + Math.random() * 0.65, mode: 0
          };
        }
        return {
          vx: 1.55 + Math.random() * 0.9, vy: 2.2 + Math.random() * 1.8, vz: 0,
          phase: i / pCount, size: 0.82, spin: (i % 2 === 0 ? 1 : -1) * 2.8, mode: 1
        };
      });
      const mat = makeMaterial(0xe0aaff, 0xffd166, 0.68, scale, 1.95);
      const pts = new THREE.Points(geo, mat);
      pts.frustumCulled = false;
      group.add(pts);
      return { mats: [mat], geos: [geo] };
    }
  },

  empress_ult: {
    duration: 1.45,
    build(group, scale) {
      const pCount = QUALITY.id === 'low' ? 140 : 260;
      const geo = createEmitterGeometry(pCount, (i) => {
        if (i < pCount * 0.45) {
          return {
            py: -0.6, vx: 1.6 + Math.random() * 2.8, vy: 6.8 + Math.random() * 6.2, vz: 0,
            phase: i / pCount, size: 1.05 + Math.random() * 0.85,
            spin: (i % 2 === 0 ? 1 : -1) * 2.2, mode: 1
          };
        }
        if (i < pCount * 0.74) {
          return { py: -0.5, vx: 8.0 + Math.random() * 1.8, vy: 0, vz: 0, phase: i / pCount, size: 1.15, mode: 3 };
        }
        const [vx, , vz] = randDir(2.0, 7.5);
        return {
          px: vx * 0.6, py: 5.5 + Math.random() * 3.5, pz: vz * 0.6,
          vx: vx * 0.65, vy: 0.4 + Math.random() * 1.2, vz: vz * 0.65,
          size: 0.92 + Math.random() * 0.75, mode: 4
        };
      });
      const mat = makeMaterial(0xc77dff, 0xffd166, 1.45, scale, 2.15);
      const pts = new THREE.Points(geo, mat);
      pts.frustumCulled = false;
      group.add(pts);

      const colGeo = new THREE.CylinderGeometry(0.75 * scale, 2.0 * scale, 15 * scale, 16, 1, true);
      const colMat = new THREE.MeshBasicMaterial({
        color: 0xc77dff, transparent: true, opacity: 0.45,
        side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false
      });
      const col = new THREE.Mesh(colGeo, colMat);
      col.position.y = 6.8 * scale;
      group.add(col);

      return {
        mats: [mat, colMat],
        geos: [geo, colGeo],
        update(p) {
          const ease = 1 - Math.pow(1 - p, 3);
          col.scale.set(0.45 + ease * 1.2, 1, 0.45 + ease * 1.2);
          colMat.opacity = Math.sin(p * Math.PI) * 0.5;
        }
      };
    }
  },

  empress_golem: {
    duration: 1.0,
    build(group, scale) {
      const pCount = QUALITY.id === 'low' ? 68 : 130;
      const geo = createEmitterGeometry(pCount, (i) => {
        if (i < pCount * 0.55) {
          return {
            py: -0.3, vx: (Math.random() - 0.5) * 7.5, vy: 5.5 + Math.random() * 6.5, vz: (Math.random() - 0.5) * 7.5,
            size: 0.95, mode: 0
          };
        }
        return { py: -0.2, vx: 5.2 + Math.random(), vy: 0, vz: 0, phase: i / pCount, size: 1.1, mode: 3 };
      });
      const mat = makeMaterial(0xd946ef, 0xffd166, 1.0, scale, 2.05);
      const pts = new THREE.Points(geo, mat);
      pts.frustumCulled = false;
      group.add(pts);
      return { mats: [mat], geos: [geo] };
    }
  },

  empress_revive: {
    duration: 1.35,
    build(group, scale) {
      const pCount = QUALITY.id === 'low' ? 110 : 200;
      const geo = createEmitterGeometry(pCount, (i) => ({
        py: -0.5,
        vx: 1.8 + Math.random() * 2.5, vy: 5.5 + Math.random() * 5.0, vz: 0,
        phase: i / pCount, size: 1.05 + Math.random() * 0.75,
        spin: (i % 2 === 0 ? 1 : -1) * 3.0, mode: i % 3 === 0 ? 3 : 1
      }));
      const mat = makeMaterial(0xffe066, 0xc77dff, 1.35, scale, 2.35);
      const pts = new THREE.Points(geo, mat);
      pts.frustumCulled = false;
      group.add(pts);

      const ringGeo = new THREE.TorusGeometry(2.2 * scale, 0.12 * scale, 8, 36);
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0xffd166, transparent: true, opacity: 0.95,
        blending: THREE.AdditiveBlending, depthWrite: false
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.rotation.x = Math.PI / 2;
      group.add(ring);

      return {
        mats: [mat, ringMat],
        geos: [geo, ringGeo],
        update(p) {
          ring.scale.setScalar(0.35 + (1 - Math.pow(1 - p, 3)) * 3.2);
          ring.position.y = p * 2.8 * scale;
          ringMat.opacity = (1 - p) * 0.95;
        }
      };
    }
  },

  // ==================== UNIVERSAL HIT & DASH ====================

  hit_flash: {
    duration: 0.28,
    build(group, scale) {
      const pCount = QUALITY.id === 'low' ? 28 : 48;
      const geo = createEmitterGeometry(pCount, () => {
        const [vx, vy, vz] = randDir(4.5, 11.5);
        return { vx, vy, vz, size: 0.6 + Math.random() * 0.5, mode: 0 };
      });
      const mat = makeMaterial(0xffffff, 0xffd166, 0.28, scale, 2.3);
      const pts = new THREE.Points(geo, mat);
      pts.frustumCulled = false;
      group.add(pts);
      return { mats: [mat], geos: [geo] };
    }
  },

  dash: {
    duration: 0.36,
    build(group, scale) {
      const pCount = QUALITY.id === 'low' ? 32 : 56;
      const geo = createEmitterGeometry(pCount, (i) => {
        if (i < pCount * 0.6) {
          return {
            vx: (Math.random() - 0.5) * 2.4, vy: (Math.random() - 0.5) * 2.0, vz: 6.5 + Math.random() * 6.5,
            size: 0.65, mode: 0
          };
        }
        return { vx: 2.2, vy: 0, vz: 0, phase: i / pCount, size: 0.72, mode: 3 };
      });
      const mat = makeMaterial(0xe0fbff, 0x38bdf8, 0.36, scale, 1.9);
      const pts = new THREE.Points(geo, mat);
      pts.frustumCulled = false;
      group.add(pts);

      const coneGeo = new THREE.TorusGeometry(0.95 * scale, 0.055 * scale, 8, 24);
      const coneMat = new THREE.MeshBasicMaterial({
        color: 0xffffff, transparent: true, opacity: 0.85,
        blending: THREE.AdditiveBlending, depthWrite: false
      });
      const ring = new THREE.Mesh(coneGeo, coneMat);
      group.add(ring);

      return {
        mats: [mat, coneMat],
        geos: [geo, coneGeo],
        update(p) {
          ring.scale.setScalar(0.45 + p * 1.9);
          ring.position.z = p * 2.2 * scale;
          coneMat.opacity = (1 - p) * 0.82;
        }
      };
    }
  },

  hit_heavy: {
    duration: 0.48,
    build(group, scale) {
      const pCount = QUALITY.id === 'low' ? 48 : 88;
      const geo = createEmitterGeometry(pCount, (i) => {
        if (i < pCount * 0.65) {
          const [vx, vy, vz] = randDir(6.5, 16.0);
          return { vx, vy, vz, size: 0.82 + Math.random() * 0.72, mode: 0 };
        }
        return { vx: 4.5 + Math.random() * 1.2, vy: 0, vz: 0, phase: i / pCount, size: 1.05, mode: 3 };
      });
      const mat = makeMaterial(0xffffff, 0xff5400, 0.48, scale, 2.5);
      const pts = new THREE.Points(geo, mat);
      pts.frustumCulled = false;
      group.add(pts);

      const ringGeo = new THREE.TorusGeometry(1.1 * scale, 0.09 * scale, 8, 28);
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0xffffff, transparent: true, opacity: 0.95,
        blending: THREE.AdditiveBlending, depthWrite: false
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      group.add(ring);

      return {
        mats: [mat, ringMat],
        geos: [geo, ringGeo],
        update(p) {
          const ease = 1 - Math.pow(1 - p, 3);
          ring.scale.setScalar(0.45 + ease * 2.6);
          ringMat.opacity = (1 - p) * 0.95;
        }
      };
    }
  },

  hit_block: {
    duration: 0.34,
    build(group, scale) {
      const pCount = QUALITY.id === 'low' ? 28 : 52;
      const geo = createEmitterGeometry(pCount, (i) => {
        const a = (i / pCount) * Math.PI * 2;
        return {
          vx: Math.cos(a) * 4.2, vy: Math.sin(a) * 4.2, vz: 3.5,
          size: 0.65, mode: 0
        };
      });
      const mat = makeMaterial(0xe0fbff, 0x38e8ff, 0.34, scale, 2.3);
      const pts = new THREE.Points(geo, mat);
      pts.frustumCulled = false;
      group.add(pts);

      const ringGeo = new THREE.TorusGeometry(0.9 * scale, 0.075 * scale, 6, 6);
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0x38e8ff, transparent: true, opacity: 0.95,
        blending: THREE.AdditiveBlending, depthWrite: false
      });
      const hex = new THREE.Mesh(ringGeo, ringMat);
      group.add(hex);

      return {
        mats: [mat, ringMat],
        geos: [geo, ringGeo],
        update(p) {
          hex.scale.setScalar(0.6 + (1 - Math.pow(1 - p, 3)) * 1.9);
          hex.rotation.z = p * 1.2;
          ringMat.opacity = (1 - p) * 0.95;
        }
      };
    }
  },

  slam_burst: {
    duration: 0.85,
    build(group, scale) {
      const pCount = QUALITY.id === 'low' ? 68 : 135;
      const geo = createEmitterGeometry(pCount, (i) => {
        if (i < pCount * 0.52) {
          const [vx, , vz] = randDir(6.0, 14.5);
          return { py: -0.2, vx, vy: 5.5 + Math.random() * 6.5, vz, size: 0.98, mode: 0 };
        }
        return { py: -0.2, vx: 8.2 + Math.random() * 1.8, vy: 0, vz: 0, phase: i / pCount, size: 1.2, mode: 3 };
      });
      const mat = makeMaterial(0xffffff, 0xff5400, 0.85, scale, 2.25);
      const pts = new THREE.Points(geo, mat);
      pts.frustumCulled = false;
      group.add(pts);

      const ringGeo = new THREE.TorusGeometry(2.2 * scale, 0.14 * scale, 8, 36);
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0xffd166, transparent: true, opacity: 0.95,
        blending: THREE.AdditiveBlending, depthWrite: false
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.rotation.x = Math.PI / 2;
      group.add(ring);

      return {
        mats: [mat, ringMat],
        geos: [geo, ringGeo],
        update(p) {
          ring.scale.setScalar(0.35 + (1 - Math.pow(1 - p, 3)) * 3.8);
          ringMat.opacity = (1 - p) * 0.95;
        }
      };
    }
  },

  slash_arc: {
    duration: 0.42,
    build(group, scale) {
      const pCount = QUALITY.id === 'low' ? 40 : 76;
      const geo = createEmitterGeometry(pCount, (i) => {
        const arc = ((i / pCount) - 0.5) * Math.PI * 0.95;
        const spd = 6.5 + Math.random() * 6.0;
        return {
          vx: Math.sin(arc) * spd, vy: (Math.random() - 0.5) * 2.2, vz: -Math.cos(arc) * spd,
          size: 0.85, mode: 0
        };
      });
      const mat = makeMaterial(0xffffff, 0x38bdf8, 0.42, scale, 2.4);
      const pts = new THREE.Points(geo, mat);
      pts.frustumCulled = false;
      group.add(pts);

      const arcGeo = new THREE.TorusGeometry(1.9 * scale, 0.14 * scale, 6, 22, Math.PI * 0.85);
      arcGeo.rotateX(Math.PI / 2);
      arcGeo.rotateY(-Math.PI * 0.42);
      const arcMat = new THREE.MeshBasicMaterial({
        color: 0xffffff, transparent: true, opacity: 0.96,
        blending: THREE.AdditiveBlending, depthWrite: false
      });
      const slash = new THREE.Mesh(arcGeo, arcMat);
      group.add(slash);

      return {
        mats: [mat, arcMat],
        geos: [geo, arcGeo],
        update(p) {
          const ease = 1 - Math.pow(1 - p, 3);
          slash.scale.setScalar(0.65 + ease * 1.65);
          slash.position.z = -(0.5 + ease * 3.0) * scale;
          arcMat.opacity = (1 - p) * 0.95;
        }
      };
    }
  },

  beam_lance: {
    duration: 0.62,
    build(group, scale) {
      return DOOM_RECIPES.iron_unibeam.build(group, scale * 0.92);
    }
  },

  ko_burst: {
    duration: 1.25,
    build(group, scale) {
      return DOOM_RECIPES.iron_ult.build(group, scale * 1.05);
    }
  }
};

const POOL_SIZES = {
  doom_primary: 5,
  doom_heavy: 3,
  doom_multi: 2,
  doom_ult: 2,
  doom_void: 2,
  doom_shield: 2,
  doom_swap: 3,
  iron_primary: 5,
  iron_unibeam: 2,
  iron_heavy: 2,
  iron_missiles: 2,
  iron_multi: 2,
  iron_ult: 2,
  iron_overdrive: 2,
  iron_shield: 2,
  iron_flight: 2,
  empress_primary: 5,
  empress_heavy: 3,
  empress_multi: 2,
  empress_ult: 2,
  empress_shield: 2,
  empress_dim: 2,
  empress_dim_break: 2,
  empress_golem: 2,
  empress_revive: 1,
  hit_flash: 6,
  hit_heavy: 4,
  hit_block: 4,
  slam_burst: 3,
  slash_arc: 3,
  beam_lance: 2,
  ko_burst: 2,
  dash: 4
};

const _fwdVec = new THREE.Vector3(0, 0, -1);
const _dirVec = new THREE.Vector3();
const _orientQuat = new THREE.Quaternion();

export class DoomParticleVFX {
  constructor(scene) {
    this.scene = scene;
    this.pools = new Map();
    this.cursors = new Map();
    this.active = [];
    this._prewarmed = false;
    this._lastPlayAt = {};
    if (scene) this._initPools();
  }

  _initPools() {
    for (const [key, size] of Object.entries(POOL_SIZES)) {
      const recipe = DOOM_RECIPES[key];
      if (!recipe) continue;
      const list = [];
      for (let i = 0; i < size; i++) {
        const group = new THREE.Group();
        group.visible = false;
        const built = recipe.build(group, 1.0);
        this.scene.add(group);
        list.push({
          key,
          group,
          active: false,
          elapsed: 0,
          duration: recipe.duration,
          mats: built.mats || [],
          geos: built.geos || [],
          updateFn: built.update || null
        });
      }
      this.pools.set(key, list);
      this.cursors.set(key, 0);
    }
  }

  /**
   * Forces WebGL shader compilation for every Doom particle effect during loading
   * so firing BLAST / heavy / ultimate attacks NEVER stalls or hangs a frame!
   */
  prewarm() {
    if (this._prewarmed) return;
    this._prewarmed = true;
    for (const list of this.pools.values()) {
      const slot = list[0];
      if (!slot) continue;
      slot.group.position.set(0, -120, 0);
      slot.group.scale.setScalar(1);
      slot.group.visible = true;
      for (const m of slot.mats) {
        if (m.uniforms?.uTime) m.uniforms.uTime.value = 0.05;
      }
      if (slot.updateFn) slot.updateFn(0.1, 0.05);
    }
  }

  finishPrewarm() {
    for (const list of this.pools.values()) {
      const slot = list[0];
      if (slot && !slot.active) {
        slot.group.visible = false;
      }
    }
  }

  has(key) {
    return Object.prototype.hasOwnProperty.call(DOOM_RECIPES, key);
  }

  play(key, x, y, z, scale = 1.0, opts = null) {
    const list = this.pools.get(key);
    if (!list || !this.scene) return false;

    // Throttle high-frequency bursts so rapid firing never piles up additive overdraw!
    const minGap = key.endsWith('_primary') ? 95 : (key === 'hit_flash' ? 55 : (key.endsWith('_heavy') ? 90 : 60));
    const now = performance.now();
    if (now - (this._lastPlayAt[key] || 0) < minGap) return false;
    this._lastPlayAt[key] = now;

    const cur = this.cursors.get(key) || 0;
    const slot = list[cur];
    this.cursors.set(key, (cur + 1) % list.length);

    const wasActive = slot.active;
    slot.active = true;
    slot.elapsed = 0;
    slot.group.position.set(x, y, z);
    if (opts?.dir) {
      _dirVec.set(opts.dir.x, opts.dir.y, opts.dir.z);
      if (_dirVec.lengthSq() > 0.0001) {
        _dirVec.normalize();
        _orientQuat.setFromUnitVectors(_fwdVec, _dirVec);
        slot.group.quaternion.copy(_orientQuat);
      } else {
        slot.group.quaternion.identity();
      }
    } else if (opts?.yaw !== undefined) {
      slot.group.rotation.set(opts.pitch || 0, opts.yaw, 0);
    } else {
      slot.group.quaternion.identity();
    }
    slot.group.scale.setScalar(scale);
    slot.group.visible = true;

    for (let i = 0; i < slot.mats.length; i++) {
      const m = slot.mats[i];
      if (m.uniforms) {
        if (m.uniforms.uTime) m.uniforms.uTime.value = 0;
        if (m.uniforms.uScale) m.uniforms.uScale.value = 1.0;
        if (m.uniforms.uPointScale) m.uniforms.uPointScale.value = scale;
        if (opts?.color !== undefined && i === 0 && m.uniforms.uColorB) {
          m.uniforms.uColorB.value.setHex(opts.color);
        }
      }
    }
    if (slot.updateFn) slot.updateFn(0, 0);
    if (!wasActive) this.active.push(slot);
    return true;
  }

  update(dt) {
    if (!this.active.length) return;
    for (let i = this.active.length - 1; i >= 0; i--) {
      const fx = this.active[i];
      fx.elapsed += dt;
      const p = Math.min(1, fx.elapsed / fx.duration);

      for (let j = 0; j < fx.mats.length; j++) {
        const m = fx.mats[j];
        if (m.uniforms && m.uniforms.uTime) {
          m.uniforms.uTime.value = fx.elapsed;
        }
      }
      if (fx.updateFn) fx.updateFn(p, fx.elapsed);

      if (fx.elapsed >= fx.duration) {
        fx.active = false;
        fx.group.visible = false;
        this.active.splice(i, 1);
      }
    }
  }

  dispose() {
    for (const list of this.pools.values()) {
      for (const fx of list) {
        this.scene.remove(fx.group);
        for (const g of fx.geos) g.dispose();
        for (const m of fx.mats) m.dispose();
      }
    }
    this.pools.clear();
    this.cursors.clear();
    this.active.length = 0;
  }
}
