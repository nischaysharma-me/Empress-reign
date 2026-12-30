import * as THREE from 'three';
import { QUALITY } from './quality.js';
import { createForcefieldMaterial } from './forcefield.js';

const _pbrCache = {};

/**
 * Generates a Sobel tangent-space normal map from a grayscale height canvas.
 */
function heightToNormal(hCanvas, strength = 2.8) {
  const size = hCanvas.width;
  const hSrc = hCanvas.getContext('2d').getImageData(0, 0, size, size).data;
  const nC = document.createElement('canvas');
  nC.width = nC.height = size;
  const nCtx = nC.getContext('2d');
  const nOut = nCtx.createImageData(size, size);
  const dst = nOut.data;
  const sample = (x, y) => hSrc[((((y + size) % size) * size) + ((x + size) % size)) * 4] / 255;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const gx = (sample(x + 1, y - 1) + 2 * sample(x + 1, y) + sample(x + 1, y + 1)) -
                 (sample(x - 1, y - 1) + 2 * sample(x - 1, y) + sample(x - 1, y + 1));
      const gy = (sample(x - 1, y + 1) + 2 * sample(x, y + 1) + sample(x + 1, y + 1)) -
                 (sample(x - 1, y - 1) + 2 * sample(x, y - 1) + sample(x + 1, y - 1));
      const nx = -gx * strength;
      const ny = -gy * strength;
      const nz = 1.0;
      const len = Math.hypot(nx, ny, nz);
      const i = (y * size + x) * 4;
      dst[i]     = Math.round(((nx / len) * 0.5 + 0.5) * 255);
      dst[i + 1] = Math.round(((ny / len) * 0.5 + 0.5) * 255);
      dst[i + 2] = Math.round(((nz / len) * 0.5 + 0.5) * 255);
      dst[i + 3] = 255;
    }
  }
  nCtx.putImageData(nOut, 0, 0);
  return nC;
}

function finalizeTex(canvas, isColor = false, repeat = [2, 2]) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat[0], repeat[1]);
  tex.anisotropy = QUALITY.anisotropy;
  if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates cached procedural PBR map sets tailored to each hybrid creature.
 */
function getHybridPBR(kind) {
  if (_pbrCache[kind]) return _pbrCache[kind];
  const size = 256;
  const aC = document.createElement('canvas');
  const hC = document.createElement('canvas');
  const rC = document.createElement('canvas');
  const eC = document.createElement('canvas');
  [aC, hC, rC, eC].forEach(c => { c.width = c.height = size; });
  const a = aC.getContext('2d'), h = hC.getContext('2d'), r = rC.getContext('2d'), e = eC.getContext('2d');

  e.fillStyle = '#000'; e.fillRect(0, 0, size, size);

  if (kind === 'iron_gorgon') {
    // Riveted brushed steel armor plates with glowing amber vents
    a.fillStyle = '#475264'; a.fillRect(0, 0, size, size);
    h.fillStyle = 'rgb(165,165,165)'; h.fillRect(0, 0, size, size);
    r.fillStyle = 'rgb(76,76,76)'; r.fillRect(0, 0, size, size);
    for (let i = 0; i < 1400; i++) {
      const x = Math.random() * size, y = Math.random() * size, len = 14 + Math.random() * 44;
      const hi = Math.random() > 0.5;
      a.fillStyle = hi ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.07)'; a.fillRect(x, y, len, 1);
      h.fillStyle = hi ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.14)'; h.fillRect(x, y, len, 1);
      r.fillStyle = hi ? 'rgba(45,45,45,0.2)' : 'rgba(130,130,130,0.2)'; r.fillRect(x, y, len, 1);
    }
    // Panel borders & rivets
    a.strokeStyle = '#18202c'; a.lineWidth = 4; a.strokeRect(4, 4, size - 8, size - 8);
    a.beginPath(); a.moveTo(0, size / 2); a.lineTo(size, size / 2); a.stroke();
    h.strokeStyle = 'rgb(40,40,40)'; h.lineWidth = 6; h.strokeRect(4, 4, size - 8, size - 8);
    h.beginPath(); h.moveTo(0, size / 2); h.lineTo(size, size / 2); h.stroke();
    e.strokeStyle = '#ffb703'; e.lineWidth = 2.5;
    e.beginPath(); e.moveTo(24, size / 2); e.lineTo(size - 24, size / 2); e.stroke();
    [[18, 18], [size - 18, 18], [18, size - 18], [size - 18, size - 18]].forEach(([rx, ry]) => {
      h.fillStyle = 'rgb(245,245,245)'; h.beginPath(); h.arc(rx, ry, 5, 0, Math.PI * 2); h.fill();
      a.fillStyle = '#9aa8bd'; a.beginPath(); a.arc(rx, ry, 4, 0, Math.PI * 2); a.fill();
    });
  } else if (kind === 'astral_stalker') {
    // Sleek obsidian-violet chitin scales with magenta astral veins
    a.fillStyle = '#1b0d2c'; a.fillRect(0, 0, size, size);
    h.fillStyle = 'rgb(80,80,80)'; h.fillRect(0, 0, size, size);
    r.fillStyle = 'rgb(108,108,108)'; r.fillRect(0, 0, size, size);
    for (let i = 0; i < 42; i++) {
      const y = (i / 42) * size;
      a.fillStyle = i % 2 === 0 ? '#2d1646' : '#160a24';
      a.fillRect(0, y, size, 4);
      h.fillStyle = i % 2 === 0 ? 'rgb(210,210,210)' : 'rgb(70,70,70)';
      h.fillRect(0, y, size, 4);
    }
    e.strokeStyle = '#d946ef'; e.lineWidth = 2.2;
    for (let i = 0; i < 6; i++) {
      e.beginPath();
      const sx = (i / 6) * size + 16;
      e.moveTo(sx, 0);
      e.bezierCurveTo(sx + 18, size * 0.35, sx - 18, size * 0.65, sx + 8, size);
      e.stroke();
    }
  } else if (kind === 'magma_titan') {
    // Cracked volcanic basalt with blazing molten magma veins
    a.fillStyle = '#281f1d'; a.fillRect(0, 0, size, size);
    h.fillStyle = 'rgb(205,205,205)'; h.fillRect(0, 0, size, size);
    r.fillStyle = 'rgb(220,220,220)'; r.fillRect(0, 0, size, size);
    for (let i = 0; i < 2400; i++) {
      const x = Math.random() * size, y = Math.random() * size;
      const hi = Math.random() > 0.5;
      a.fillStyle = hi ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.09)'; a.fillRect(x, y, 3, 3);
      h.fillStyle = hi ? 'rgba(255,255,255,0.16)' : 'rgba(0,0,0,0.22)'; h.fillRect(x, y, 3, 3);
    }
    for (let c = 0; c < 11; c++) {
      let px = Math.random() * size, py = Math.random() * size;
      let ang = Math.random() * Math.PI * 2;
      h.strokeStyle = 'rgb(20,20,20)'; h.lineWidth = 7;
      r.strokeStyle = 'rgb(65,65,65)'; r.lineWidth = 7;
      e.strokeStyle = c % 2 === 0 ? '#ff5400' : '#ffbd00'; e.lineWidth = 3.5;
      a.strokeStyle = '#ff6d00'; a.lineWidth = 3.0;
      [h, r, e, a].forEach(ctx => { ctx.beginPath(); ctx.moveTo(px, py); });
      for (let s = 0; s < 5; s++) {
        ang += (Math.random() - 0.5) * 0.9;
        px += Math.cos(ang) * 28;
        py += Math.sin(ang) * 28;
        [h, r, e, a].forEach(ctx => ctx.lineTo(px, py));
      }
      [h, r, e, a].forEach(ctx => ctx.stroke());
    }
  } else if (kind === 'frost_mantis') {
    // Faceted crystalline ice-alloy with glowing cyan internal refractions
    a.fillStyle = '#183b5d'; a.fillRect(0, 0, size, size);
    h.fillStyle = 'rgb(140,140,140)'; h.fillRect(0, 0, size, size);
    r.fillStyle = 'rgb(42,42,42)'; r.fillRect(0, 0, size, size);
    for (let i = 0; i < 34; i++) {
      const cx = Math.random() * size, cy = Math.random() * size, rad = 16 + Math.random() * 28;
      const g = Math.round(120 + Math.random() * 130);
      a.fillStyle = i % 2 === 0 ? 'rgba(56,189,248,0.22)' : 'rgba(14,116,144,0.28)';
      h.fillStyle = `rgb(${g},${g},${g})`;
      a.beginPath(); a.moveTo(cx, cy - rad); a.lineTo(cx + rad * 0.7, cy); a.lineTo(cx, cy + rad); a.lineTo(cx - rad * 0.7, cy); a.closePath(); a.fill();
      h.beginPath(); h.moveTo(cx, cy - rad); h.lineTo(cx + rad * 0.7, cy); h.lineTo(cx, cy + rad); h.lineTo(cx - rad * 0.7, cy); h.closePath(); h.fill();
      if (i % 3 === 0) {
        e.strokeStyle = '#38bdf8'; e.lineWidth = 1.6;
        e.beginPath(); e.moveTo(cx, cy - rad); e.lineTo(cx + rad * 0.7, cy); e.lineTo(cx, cy + rad); e.lineTo(cx - rad * 0.7, cy); e.closePath(); e.stroke();
      }
    }
  } else {
    // Rune Chimera: engraved bronze-obsidian armor with glowing crimson-gold runes
    a.fillStyle = '#4e3124'; a.fillRect(0, 0, size, size);
    h.fillStyle = 'rgb(160,160,160)'; h.fillRect(0, 0, size, size);
    r.fillStyle = 'rgb(96,96,96)'; r.fillRect(0, 0, size, size);
    for (let y = 0; y < size; y += 32) {
      a.strokeStyle = '#b0894c'; a.lineWidth = 3;
      a.beginPath(); a.moveTo(0, y); a.lineTo(size, y); a.stroke();
      h.strokeStyle = 'rgb(235,235,235)'; h.lineWidth = 3.5;
      h.beginPath(); h.moveTo(0, y); h.lineTo(size, y); h.stroke();
    }
    e.strokeStyle = '#f43f5e'; e.lineWidth = 2.4;
    for (let i = 0; i < 6; i++) {
      const cx = (i % 3) * 85 + 42, cy = Math.floor(i / 3) * 128 + 64;
      e.beginPath(); e.arc(cx, cy, 18, 0, Math.PI * 2); e.stroke();
      e.beginPath(); e.moveTo(cx, cy - 22); e.lineTo(cx, cy + 22); e.stroke();
    }
  }

  const nC = heightToNormal(hC, kind === 'magma_titan' ? 3.2 : 2.2);
  _pbrCache[kind] = {
    map: finalizeTex(aC, true, [2, 2]),
    normalMap: finalizeTex(nC, false, [2, 2]),
    roughnessMap: finalizeTex(rC, false, [2, 2]),
    emissiveMap: finalizeTex(eC, true, [2, 2])
  };
  return _pbrCache[kind];
}

/**
 * Reusable zero-CPU-overhead GLSL GPU particle aura.
 */
function createGPUParticles(count, colorA, colorB, mode = 'rise') {
  const geo = new THREE.BufferGeometry();
  const basePos = new Float32Array(count * 3);
  const seed = new Float32Array(count * 3); // phase, speed, size

  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const rad = 0.5 + Math.random() * 0.95;
    basePos[i * 3] = Math.cos(a) * rad;
    basePos[i * 3 + 1] = Math.random() * 2.4;
    basePos[i * 3 + 2] = Math.sin(a) * rad;
    seed[i * 3] = Math.random() * Math.PI * 2;
    seed[i * 3 + 1] = 0.7 + Math.random() * 1.4;
    seed[i * 3 + 2] = 6.0 + Math.random() * 8.0;
  }

  geo.setAttribute('position', new THREE.BufferAttribute(basePos, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3));

  const swirlStrength = mode === 'swirl' ? '1.8' : (mode === 'ember' ? '0.65' : '1.15');
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uColorA: { value: new THREE.Color(colorA) },
      uColorB: { value: new THREE.Color(colorB) }
    },
    vertexShader: `
      attribute vec3 aSeed;
      uniform float uTime;
      varying float vLife;
      varying float vMix;
      void main() {
        float t = uTime * aSeed.y + aSeed.x;
        float cycle = fract(t * 0.3);
        vLife = cycle;
        vMix = sin(aSeed.x * 2.7) * 0.5 + 0.5;
        float r = length(position.xz) * (0.78 + 0.42 * sin(cycle * 3.14159));
        float ang = atan(position.z, position.x) + t * ${swirlStrength};
        vec3 p = vec3(cos(ang) * r, 0.25 + cycle * 2.8, sin(ang) * r);
        vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mvPos;
        gl_PointSize = aSeed.z * (1.0 - cycle * 0.4) * (12.0 / max(1.5, -mvPos.z));
      }
    `,
    fragmentShader: `
      uniform vec3 uColorA;
      uniform vec3 uColorB;
      varying float vLife;
      varying float vMix;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        if (d > 0.5) discard;
        float glow = smoothstep(0.5, 0.06, d);
        gl_FragColor = vec4(mix(uColorA, uColorB, vMix), glow * sin(vLife * 3.14159) * 0.9);
      }
    `
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  return { points, mat };
}

/**
 * Helper to create a tapered 4-bone SkinnedMesh torso bound to a real Skeleton.
 */
function buildSkinnedTorso(topR, botR, height, baseY, radialSegs, mat) {
  const boneCount = 4;
  const bones = [];
  const stepH = height / (boneCount - 1);
  let prev = null;
  for (let i = 0; i < boneCount; i++) {
    const b = new THREE.Bone();
    b.position.set(0, i === 0 ? baseY : stepH, 0);
    if (prev) prev.add(b);
    bones.push(b);
    prev = b;
  }

  const geo = new THREE.CylinderGeometry(topR, botR, height, radialSegs, boneCount * 3);
  geo.translate(0, baseY + height * 0.5, 0);

  const pos = geo.attributes.position;
  const skinIdx = [];
  const skinW = [];
  for (let i = 0; i < pos.count; i++) {
    const y = Math.max(0, pos.getY(i) - baseY);
    const f = Math.min(1, y / height) * (boneCount - 1);
    const b0 = Math.floor(f);
    const b1 = Math.min(boneCount - 1, b0 + 1);
    const w1 = f - b0;
    skinIdx.push(b0, b1, 0, 0);
    skinW.push(1 - w1, w1, 0, 0);
  }
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIdx, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinW, 4));

  const mesh = new THREE.SkinnedMesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.add(bones[0]);
  mesh.bind(new THREE.Skeleton(bones));
  return { mesh, bones };
}

/**
 * Spawns upgraded Armored Mech, Shadow Wraith, Molten Golem, Crystal Mech, or Winged Beast
 * — ALL with real Skeleton/SkinnedMesh animation, GLSL GPU particles, and procedural PBR!
 */
export function spawnUpgradedHybrid(cfg, auraGeo, shieldGeo) {
  const root = new THREE.Group();
  const model = new THREE.Group();
  root.add(model);

  const pbr = getHybridPBR(cfg.id);
  const presets = {
    iron_gorgon:    { metal: 0.9,  rough: 0.36, cc: 0.6,  iri: 0.2,  em: 0.9,  pA: 0xffb703, pB: 0xfb8500, pMode: 'ember', hover: false },
    astral_stalker: { metal: 0.45, rough: 0.42, cc: 0.65, iri: 0.78, em: 1.15, pA: 0xd946ef, pB: 0x7e22ce, pMode: 'swirl', hover: false },
    magma_titan:    { metal: 0.22, rough: 0.72, cc: 0.2,  iri: 0.1,  em: 1.4,  pA: 0xff5400, pB: 0xffd166, pMode: 'ember', hover: false },
    frost_mantis:   { metal: 0.68, rough: 0.2,  cc: 1.0,  iri: 0.92, em: 1.0,  pA: 0x38bdf8, pB: 0xe0f2fe, pMode: 'swirl', hover: true  },
    rune_chimera:   { metal: 0.74, rough: 0.4,  cc: 0.72, iri: 0.45, em: 1.1,  pA: 0xf43f5e, pB: 0xffd166, pMode: 'rise',  hover: false }
  };
  const pr = presets[cfg.id];

  const MatClass = QUALITY.enablePhysicalMat ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial;
  const mainMat = new MatClass({
    map: pbr.map,
    normalMap: pbr.normalMap,
    normalScale: new THREE.Vector2(1.3, 1.3),
    roughnessMap: pbr.roughnessMap,
    emissive: new THREE.Color(cfg.accent),
    emissiveMap: pbr.emissiveMap,
    emissiveIntensity: pr.em,
    metalness: pr.metal,
    roughness: pr.rough,
    ...(QUALITY.enablePhysicalMat ? { clearcoat: pr.cc, clearcoatRoughness: 0.18, iridescence: pr.iri } : {}),
    envMapIntensity: 1.55
  });

  const darkMat = new MatClass({
    color: cfg.secondary,
    normalMap: pbr.normalMap,
    normalScale: new THREE.Vector2(0.8, 0.8),
    roughness: 0.36,
    metalness: 0.72,
    ...(QUALITY.enablePhysicalMat ? { clearcoat: 0.45 } : {}),
    envMapIntensity: 1.35
  });

  const glowMat = new THREE.MeshStandardMaterial({
    color: cfg.accent,
    emissive: cfg.accent,
    emissiveIntensity: 2.0,
    roughness: 0.15,
    metalness: 0.2
  });

  // Build real Skeleton + SkinnedMesh torso
  const isHeavy = cfg.id === 'iron_gorgon' || cfg.id === 'magma_titan';
  const { mesh: torso, bones } = buildSkinnedTorso(
    isHeavy ? 0.62 : 0.42,
    isHeavy ? 0.56 : 0.36,
    isHeavy ? 1.35 : 1.25,
    isHeavy ? 0.82 : 0.85,
    isHeavy ? 8 : 10,
    mainMat
  );
  model.add(torso);

  const arms = [];
  const legs = [];
  const wings = [];
  const tails = [];

  // Head & eyes attached directly to top spine bone[3]
  const headPivot = new THREE.Group();
  headPivot.position.set(0, isHeavy ? 0.62 : 0.55, -0.05);
  bones[3].add(headPivot);

  const addEyes = (y, z, spread, r = 0.08) => {
    const eGeo = new THREE.SphereGeometry(r, 8, 8);
    const eL = new THREE.Mesh(eGeo, glowMat); eL.position.set(-spread, y, z);
    const eR = new THREE.Mesh(eGeo, glowMat); eR.position.set(spread, y, z);
    headPivot.add(eL, eR);
  };

  if (cfg.id === 'iron_gorgon') {
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.62, 0.74), darkMat);
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.16, 0.1), glowMat);
    visor.position.set(0, 0.05, -0.38);
    const hornGeo = new THREE.ConeGeometry(0.14, 0.86, 6);
    const hL = new THREE.Mesh(hornGeo, glowMat); hL.position.set(-0.56, 0.28, -0.05); hL.rotation.z = 0.85;
    const hR = new THREE.Mesh(hornGeo, glowMat); hR.position.set(0.56, 0.28, -0.05); hR.rotation.z = -0.85;
    headPivot.add(head, visor, hL, hR);

    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.26, 0), glowMat);
    core.position.set(0, 0.1, -0.58);
    bones[2].add(core);

    const armGeo = new THREE.BoxGeometry(0.46, 1.28, 0.46);
    const aL = new THREE.Mesh(armGeo, darkMat); aL.position.set(-0.88, -0.15, 0); aL.castShadow = true;
    const aR = new THREE.Mesh(armGeo, darkMat); aR.position.set(0.88, -0.15, 0); aR.castShadow = true;
    bones[2].add(aL, aR); arms.push(aL, aR);

    const legGeo = new THREE.BoxGeometry(0.44, 0.92, 0.5);
    const lL = new THREE.Mesh(legGeo, mainMat); lL.position.set(-0.36, 0.46, 0);
    const lR = new THREE.Mesh(legGeo, mainMat); lR.position.set(0.36, 0.46, 0);
    model.add(lL, lR); legs.push(lL, lR);
  } else if (cfg.id === 'astral_stalker') {
    const head = new THREE.Mesh(new THREE.OctahedronGeometry(0.38, 0), darkMat);
    head.scale.set(0.9, 0.9, 1.3);
    const earGeo = new THREE.ConeGeometry(0.1, 0.45, 4);
    const eL = new THREE.Mesh(earGeo, glowMat); eL.position.set(-0.2, 0.34, 0.08);
    const eR = new THREE.Mesh(earGeo, glowMat); eR.position.set(0.2, 0.34, 0.08);
    headPivot.add(head, eL, eR);
    addEyes(0.06, -0.34, 0.14, 0.075);

    const armGeo = new THREE.BoxGeometry(0.22, 1.15, 0.24);
    const aL = new THREE.Mesh(armGeo, darkMat); aL.position.set(-0.56, -0.1, -0.1);
    const aR = new THREE.Mesh(armGeo, darkMat); aR.position.set(0.56, -0.1, -0.1);
    bones[2].add(aL, aR); arms.push(aL, aR);

    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.11, 1.45, 5), glowMat);
    tail.position.set(0, -0.15, 0.72); tail.rotation.x = 1.05;
    bones[0].add(tail); tails.push(tail);

    const legGeo = new THREE.BoxGeometry(0.26, 0.96, 0.28);
    const lL = new THREE.Mesh(legGeo, mainMat); lL.position.set(-0.24, 0.48, 0.05);
    const lR = new THREE.Mesh(legGeo, mainMat); lR.position.set(0.24, 0.48, 0.05);
    model.add(lL, lR); legs.push(lL, lR);
  } else if (cfg.id === 'magma_titan') {
    const head = new THREE.Mesh(new THREE.DodecahedronGeometry(0.42, 0), darkMat);
    const crown = new THREE.Mesh(new THREE.TorusGeometry(0.48, 0.07, 6, 12), glowMat);
    crown.rotation.x = Math.PI / 2; crown.position.y = 0.42;
    headPivot.add(head, crown);
    addEyes(0.05, -0.38, 0.16, 0.085);

    const core = new THREE.Mesh(new THREE.SphereGeometry(0.36, 10, 10), glowMat);
    core.position.set(0, 0.08, -0.58);
    bones[2].add(core);

    const armGeo = new THREE.DodecahedronGeometry(0.44, 0);
    const aL = new THREE.Mesh(armGeo, darkMat); aL.position.set(-1.05, -0.15, 0); aL.scale.set(0.88, 1.6, 0.88); aL.castShadow = true;
    const aR = new THREE.Mesh(armGeo, darkMat); aR.position.set(1.05, -0.15, 0); aR.scale.set(0.88, 1.6, 0.88); aR.castShadow = true;
    bones[2].add(aL, aR); arms.push(aL, aR);

    const legGeo = new THREE.BoxGeometry(0.46, 0.94, 0.46);
    const lL = new THREE.Mesh(legGeo, mainMat); lL.position.set(-0.38, 0.47, 0);
    const lR = new THREE.Mesh(legGeo, mainMat); lR.position.set(0.38, 0.47, 0);
    model.add(lL, lR); legs.push(lL, lR);
  } else if (cfg.id === 'frost_mantis') {
    const head = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.56, 4), darkMat);
    head.rotation.x = Math.PI;
    headPivot.add(head);
    addEyes(0.04, -0.26, 0.15, 0.08);

    const wingGeo = new THREE.BoxGeometry(1.65, 0.07, 0.68);
    const wL = new THREE.Mesh(wingGeo, glowMat); wL.position.set(-0.98, 0.28, 0.28);
    const wR = new THREE.Mesh(wingGeo, glowMat); wR.position.set(0.98, 0.28, 0.28);
    bones[2].add(wL, wR); wings.push(wL, wR);

    const bladeGeo = new THREE.ConeGeometry(0.14, 1.48, 4);
    const aL = new THREE.Mesh(bladeGeo, glowMat); aL.position.set(-0.78, -0.12, -0.35); aL.rotation.x = -Math.PI * 0.65;
    const aR = new THREE.Mesh(bladeGeo, glowMat); aR.position.set(0.78, -0.12, -0.35); aR.rotation.x = -Math.PI * 0.65;
    bones[2].add(aL, aR); arms.push(aL, aR);

    const legGeo = new THREE.CylinderGeometry(0.08, 0.14, 0.92, 5);
    const lL = new THREE.Mesh(legGeo, darkMat); lL.position.set(-0.26, 0.46, 0);
    const lR = new THREE.Mesh(legGeo, darkMat); lR.position.set(0.26, 0.46, 0);
    model.add(lL, lR); legs.push(lL, lR);
  } else {
    // Winged Beast (Rune Chimera)
    const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.4, 0), darkMat);
    const hornGeo = new THREE.ConeGeometry(0.09, 0.58, 5);
    const hL = new THREE.Mesh(hornGeo, glowMat); hL.position.set(-0.32, 0.34, 0.08); hL.rotation.z = 0.48;
    const hR = new THREE.Mesh(hornGeo, glowMat); hR.position.set(0.32, 0.34, 0.08); hR.rotation.z = -0.48;
    headPivot.add(head, hL, hR);
    addEyes(0.06, -0.36, 0.14, 0.08);

    const wingGeo = new THREE.BoxGeometry(1.82, 0.96, 0.12);
    const wL = new THREE.Mesh(wingGeo, darkMat); wL.position.set(-1.12, 0.25, 0.36);
    const wR = new THREE.Mesh(wingGeo, darkMat); wR.position.set(1.12, 0.25, 0.36);
    bones[2].add(wL, wR); wings.push(wL, wR);

    const armGeo = new THREE.BoxGeometry(0.32, 1.15, 0.32);
    const aL = new THREE.Mesh(armGeo, mainMat); aL.position.set(-0.68, -0.15, 0);
    const aR = new THREE.Mesh(armGeo, mainMat); aR.position.set(0.68, -0.15, 0);
    bones[2].add(aL, aR); arms.push(aL, aR);

    const legGeo = new THREE.BoxGeometry(0.34, 0.88, 0.38);
    const lL = new THREE.Mesh(legGeo, darkMat); lL.position.set(-0.28, 0.44, 0);
    const lR = new THREE.Mesh(legGeo, darkMat); lR.position.set(0.28, 0.44, 0);
    model.add(lL, lR); legs.push(lL, lR);
  }

  // GPU Particle Aura (zero CPU particle loop!)
  const gpuParticles = createGPUParticles(QUALITY.hybridParticles, pr.pA, pr.pB, pr.pMode);
  model.add(gpuParticles.points);

  const ringMat = new THREE.MeshBasicMaterial({
    color: cfg.accent,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.75
  });
  const ring = new THREE.Mesh(auraGeo, ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.06;
  root.add(ring);

  const shieldMat = createForcefieldMaterial(cfg.accent, null, 0.84);
  const shieldDome = new THREE.Mesh(shieldGeo, shieldMat);
  shieldDome.position.y = 1.35;
  shieldDome.visible = false;
  shieldDome.renderOrder = 4;
  root.add(shieldDome);

  const materials = [mainMat, darkMat, glowMat];
  materials.forEach(m => {
    m.userData.baseEmissiveIntensity = m.emissiveIntensity ?? 0;
    m.userData.baseEmissiveHex = m.emissive ? m.emissive.getHex() : cfg.accent;
  });

  const baseY = pr.hover ? 0.22 : 0;
  model.position.y = baseY;

  return {
    root,
    model,
    baseY,
    materials,
    extraMaterials: [ringMat, shieldMat, gpuParticles.mat],
    ring,
    shieldDome,
    mixer: null,
    action: null,
    isCreature: true,
    animate(elapsed, seedOffset = 0) {
      const t = elapsed + seedOffset;
      // Real skeletal breathing & swaying spine wave
      for (let i = 0; i < bones.length; i++) {
        const ph = t * (isHeavy ? 2.8 : 4.2) - i * 0.55;
        bones[i].rotation.z = Math.sin(ph) * (isHeavy ? 0.025 : 0.05);
        bones[i].rotation.x = Math.cos(ph * 0.8) * 0.03;
      }
      if (wings.length === 2) {
        const flap = Math.sin(t * 7.8) * 0.48;
        wings[0].rotation.y = flap;
        wings[1].rotation.y = -flap;
      }
      if (arms.length === 2) {
        const sw = Math.sin(t * 4.8) * 0.36;
        arms[0].rotation.x = sw;
        arms[1].rotation.x = -sw;
      }
      if (legs.length === 2 && !pr.hover) {
        const st = Math.sin(t * 4.8) * 0.16;
        legs[0].rotation.x = -st;
        legs[1].rotation.x = st;
      }
      if (tails.length > 0) {
        tails[0].rotation.z = Math.sin(t * 5.0) * 0.32;
      }
      gpuParticles.mat.uniforms.uTime.value = t;
    }
  };
}
