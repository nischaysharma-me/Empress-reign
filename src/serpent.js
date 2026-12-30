import * as THREE from 'three';
import { QUALITY } from './quality.js';
import { createForcefieldMaterial } from './forcefield.js';

let _serpentPBRCache = null;

/**
 * Generates cached procedural Hex-Scale Cyber-Serpent PBR texture maps:
 *  - map (sRGB carbon-obsidian hex scales)
 *  - normalMap (Sobel tangent-space scale bevel relief)
 *  - roughnessMap (glossy scale centers, matte crevices)
 *  - emissiveMap (glowing toxic-cyan circuit veins between scales)
 */
function getSerpentPBRMaps() {
  if (_serpentPBRCache) return _serpentPBRCache;

  const size = 256;
  const aC = document.createElement('canvas');
  const hC = document.createElement('canvas');
  const rC = document.createElement('canvas');
  const eC = document.createElement('canvas');
  [aC, hC, rC, eC].forEach(c => { c.width = c.height = size; });

  const a = aC.getContext('2d');
  const h = hC.getContext('2d');
  const r = rC.getContext('2d');
  const e = eC.getContext('2d');

  // Deep crevice base
  a.fillStyle = '#07131a';
  a.fillRect(0, 0, size, size);
  h.fillStyle = 'rgb(28,28,28)';
  h.fillRect(0, 0, size, size);
  r.fillStyle = 'rgb(210,210,210)';
  r.fillRect(0, 0, size, size);
  e.fillStyle = '#000000';
  e.fillRect(0, 0, size, size);

  // Interlocking hexagonal armor scales
  const hexR = 16;
  const dx = hexR * 1.732;
  const dy = hexR * 1.5;
  const drawHex = (ctx, cx, cy, rad) => {
    ctx.beginPath();
    for (let k = 0; k < 6; k++) {
      const ang = (Math.PI / 3) * k + Math.PI / 6;
      const px = cx + Math.cos(ang) * rad;
      const py = cy + Math.sin(ang) * rad;
      if (k === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  };

  for (let row = -1; row <= size / dy + 1; row++) {
    for (let col = -1; col <= size / dx + 1; col++) {
      const cx = col * dx + (row % 2 === 0 ? 0 : dx * 0.5);
      const cy = row * dy;
      const vein = (row + col) % 3 === 0;

      // Subtle bio-cyber tonal variation per scale
      const shift = ((row * 7 + col * 13) % 5) * 4;
      a.fillStyle = `rgb(${14 + shift}, ${46 + shift * 2}, ${62 + shift * 2})`;
      drawHex(a, cx, cy, hexR - 1.8);
      a.fill();

      // Raised bevel height
      const grad = h.createRadialGradient(cx, cy - 2, 1, cx, cy, hexR);
      grad.addColorStop(0, 'rgb(245,245,245)');
      grad.addColorStop(0.75, 'rgb(195,195,195)');
      grad.addColorStop(1, 'rgb(40,40,40)');
      h.fillStyle = grad;
      drawHex(h, cx, cy, hexR - 1.6);
      h.fill();

      // Glossy metallic center on scales
      r.fillStyle = vein ? 'rgb(52,52,52)' : 'rgb(74,74,74)';
      drawHex(r, cx, cy, hexR - 2.2);
      r.fill();

      // Glowing cyber-circuit seams on select hex edges
      if (vein) {
        e.strokeStyle = '#00f5d4';
        e.lineWidth = 2.0;
        drawHex(e, cx, cy, hexR - 0.8);
        e.stroke();
      }
    }
  }

  // Sobel normal map conversion
  const hSrc = h.getImageData(0, 0, size, size).data;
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
      const nx = -gx * 3.2;
      const ny = -gy * 3.2;
      const nz = 1.0;
      const len = Math.hypot(nx, ny, nz);
      const i = (y * size + x) * 4;
      dst[i] = Math.round(((nx / len) * 0.5 + 0.5) * 255);
      dst[i + 1] = Math.round(((ny / len) * 0.5 + 0.5) * 255);
      dst[i + 2] = Math.round(((nz / len) * 0.5 + 0.5) * 255);
      dst[i + 3] = 255;
    }
  }
  nCtx.putImageData(nOut, 0, 0);

  const prep = (canvas, isColor = false, repeat = [2, 3]) => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeat[0], repeat[1]);
    tex.anisotropy = QUALITY.anisotropy;
    if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  };

  _serpentPBRCache = {
    map: prep(aC, true),
    normalMap: prep(nC, false),
    roughnessMap: prep(rC, false),
    emissiveMap: prep(eC, true)
  };
  return _serpentPBRCache;
}

/**
 * Creates a zero-CPU-overhead GPU particle aura (animated purely in GLSL vertex shader).
 */
function createSerpentGPUParticles(count = 120) {
  const geo = new THREE.BufferGeometry();
  const basePos = new Float32Array(count * 3);
  const seed = new Float32Array(count * 3); // x: phase, y: speed, z: size

  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2;
    const radius = 0.55 + Math.random() * 0.72;
    const height = Math.random() * 2.5;
    basePos[i * 3] = Math.cos(angle) * radius;
    basePos[i * 3 + 1] = height;
    basePos[i * 3 + 2] = Math.sin(angle) * radius;
    seed[i * 3] = Math.random() * Math.PI * 2;
    seed[i * 3 + 1] = 0.8 + Math.random() * 1.4;
    seed[i * 3 + 2] = 6.0 + Math.random() * 8.0;
  }

  geo.setAttribute('position', new THREE.BufferAttribute(basePos, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3));

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uColorA: { value: new THREE.Color(0x00f5d4) },
      uColorB: { value: new THREE.Color(0x38bdf8) }
    },
    vertexShader: `
      attribute vec3 aSeed;
      uniform float uTime;
      varying float vLife;
      varying float vMix;
      void main() {
        float t = uTime * aSeed.y + aSeed.x;
        float cycle = fract(t * 0.28);
        vLife = cycle;
        vMix = sin(aSeed.x * 3.1) * 0.5 + 0.5;

        // Helical upward cyber-plasma swirl computed 100% on GPU
        float r = length(position.xz) * (0.72 + 0.48 * sin(cycle * 3.14159));
        float ang = atan(position.z, position.x) + t * 1.35;
        vec3 p = vec3(cos(ang) * r, 0.2 + cycle * 2.55, sin(ang) * r);

        vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mvPos;
        gl_PointSize = aSeed.z * (1.0 - cycle * 0.45) * (12.0 / max(1.5, -mvPos.z));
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
        float glow = smoothstep(0.5, 0.05, d);
        float alpha = glow * sin(vLife * 3.14159) * 0.88;
        vec3 col = mix(uColorA, uColorB, vMix);
        gl_FragColor = vec4(col, alpha);
      }
    `
  });

  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  return { points, mat, geo };
}

/**
 * Builds the upgraded VOID SERPENT (Cyber Serpent) with:
 *  1. Real hierarchical Bone/Skeleton + SkinnedMesh spine animation
 *  2. Custom GLSL GPU particle aura (0 CPU particle loop!)
 *  3. Procedural Hex-Scale PBR MeshPhysicalMaterial (clearcoat + iridescence + emissive veins)
 */
export function spawnCyberSerpent(cfg, auraGeo, shieldGeo) {
  const root = new THREE.Group();
  const model = new THREE.Group();
  root.add(model);

  const pbr = getSerpentPBRMaps();

  // Primary hex-scale bio-cyber PBR armor
  const MatClass = QUALITY.enablePhysicalMat ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial;
  const scaleMat = new MatClass({
    map: pbr.map,
    normalMap: pbr.normalMap,
    normalScale: new THREE.Vector2(1.4, 1.4),
    roughnessMap: pbr.roughnessMap,
    emissive: new THREE.Color(0x00f5d4),
    emissiveMap: pbr.emissiveMap,
    emissiveIntensity: 1.05,
    metalness: 0.78,
    roughness: 0.42,
    clearcoat: 0.85,
    clearcoatRoughness: 0.16,
    iridescence: 0.55,
    iridescenceIOR: 1.45,
    envMapIntensity: 1.6
  });

  const darkPlateMat = new MatClass({
    color: 0x0b1620,
    normalMap: pbr.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughness: 0.32,
    metalness: 0.88,
    clearcoat: 0.7,
    clearcoatRoughness: 0.2,
    envMapIntensity: 1.5
  });

  const glowMat = new THREE.MeshStandardMaterial({
    color: cfg.accent,
    emissive: cfg.accent,
    emissiveIntensity: 2.0,
    roughness: 0.14,
    metalness: 0.15
  });

  // --- 1. Real Skeletal Rig (6-bone spine chain + jaw + hood flaps) ---
  const segCount = 6;
  const segH = 0.38;
  const bones = [];
  let prevBone = null;
  for (let i = 0; i < segCount; i++) {
    const b = new THREE.Bone();
    b.position.set(0, i === 0 ? 0.18 : segH, 0);
    if (prevBone) prevBone.add(b);
    bones.push(b);
    prevBone = b;
  }

  // Build tapered segmented serpent body bound to the real Skeleton as a SkinnedMesh!
  const bodyGeo = new THREE.CylinderGeometry(0.28, 0.56, segCount * segH, 16, segCount * 4, false);
  // Shift cylinder so bottom sits at y = 0.18 matching bone[0]
  bodyGeo.translate(0, (segCount * segH) * 0.5 + 0.18, 0);

  const posAttr = bodyGeo.attributes.position;
  const skinIndices = [];
  const skinWeights = [];
  for (let i = 0; i < posAttr.count; i++) {
    const y = Math.max(0, posAttr.getY(i) - 0.18);
    // Taper slightly near upper neck and swell mid-chest for organic cobra silhouette
    const frac = Math.max(0, Math.min(1, y / (segCount * segH)));
    const flare = 1.0 + Math.sin(frac * Math.PI) * 0.18;
    posAttr.setX(i, posAttr.getX(i) * flare);
    posAttr.setZ(i, posAttr.getZ(i) * flare);

    const boneF = frac * (segCount - 1);
    const b0 = Math.min(segCount - 1, Math.floor(boneF));
    const b1 = Math.min(segCount - 1, b0 + 1);
    const w1 = boneF - b0;
    const w0 = 1.0 - w1;
    skinIndices.push(b0, b1, 0, 0);
    skinWeights.push(w0, w1, 0, 0);
  }
  bodyGeo.computeVertexNormals();
  bodyGeo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
  bodyGeo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));

  const skinnedBody = new THREE.SkinnedMesh(bodyGeo, scaleMat);
  skinnedBody.castShadow = true;
  skinnedBody.receiveShadow = true;
  skinnedBody.add(bones[0]);
  const skeleton = new THREE.Skeleton(bones);
  skinnedBody.bind(skeleton);
  model.add(skinnedBody);

  // Articulated cobra hood flaps mounted onto bone[4] (upper chest)
  const hoodL = new THREE.Bone(); hoodL.position.set(-0.22, 0.05, 0.06);
  const hoodR = new THREE.Bone(); hoodR.position.set(0.22, 0.05, 0.06);
  bones[4].add(hoodL, hoodR);
  const hoodGeo = new THREE.BoxGeometry(0.48, 0.85, 0.12);
  const hoodMeshL = new THREE.Mesh(hoodGeo, scaleMat);
  hoodMeshL.position.set(-0.22, -0.05, 0.08);
  hoodMeshL.rotation.z = -0.3;
  hoodMeshL.castShadow = true;
  const hoodEdgeL = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.82, 0.14), glowMat);
  hoodEdgeL.position.set(-0.44, -0.05, 0.08);
  hoodEdgeL.rotation.z = -0.3;
  hoodL.add(hoodMeshL, hoodEdgeL);

  const hoodMeshR = new THREE.Mesh(hoodGeo, scaleMat);
  hoodMeshR.position.set(0.22, -0.05, 0.08);
  hoodMeshR.rotation.z = 0.3;
  hoodMeshR.castShadow = true;
  const hoodEdgeR = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.82, 0.14), glowMat);
  hoodEdgeR.position.set(0.44, -0.05, 0.08);
  hoodEdgeR.rotation.z = 0.3;
  hoodR.add(hoodMeshR, hoodEdgeR);

  // Head + articulated jaw + crests + glowing eyes mounted onto top bone[5]
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.22, -0.05);
  bones[5].add(headGroup);

  const skull = new THREE.Mesh(new THREE.ConeGeometry(0.36, 0.86, 6), darkPlateMat);
  skull.rotation.x = -Math.PI / 2;
  skull.position.set(0, 0.06, -0.32);
  skull.castShadow = true;

  const jaw = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.12, 0.62), darkPlateMat);
  jaw.position.set(0, -0.1, -0.26);

  const eyeGeo = new THREE.SphereGeometry(0.075, 8, 8);
  const eyeL = new THREE.Mesh(eyeGeo, glowMat); eyeL.position.set(-0.18, 0.1, -0.48);
  const eyeR = new THREE.Mesh(eyeGeo, glowMat); eyeR.position.set(0.18, 0.1, -0.48);

  const crestGeo = new THREE.ConeGeometry(0.08, 0.68, 5);
  const crestL = new THREE.Mesh(crestGeo, glowMat); crestL.position.set(-0.26, 0.38, 0.08); crestL.rotation.z = 0.42; crestL.rotation.x = 0.35;
  const crestR = new THREE.Mesh(crestGeo, glowMat); crestR.position.set(0.26, 0.38, 0.08); crestR.rotation.z = -0.42; crestR.rotation.x = 0.35;

  headGroup.add(skull, jaw, eyeL, eyeR, crestL, crestR);

  // Coiled armored base mounted to bone[0]
  const baseCoil = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.2, 10, 24), darkPlateMat);
  baseCoil.rotation.x = Math.PI / 2;
  baseCoil.position.y = 0.08;
  baseCoil.castShadow = true;
  bones[0].add(baseCoil);

  // --- 2. GPU Particle Aura (GLSL ShaderMaterial) ---
  const gpuParticles = createSerpentGPUParticles(QUALITY.hybridParticles);
  model.add(gpuParticles.points);

  // Ground aura ring & shield dome
  const ringMat = new THREE.MeshBasicMaterial({
    color: cfg.accent,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.78
  });
  const ring = new THREE.Mesh(auraGeo, ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.06;
  root.add(ring);

  const shieldMat = createForcefieldMaterial(cfg.accent, 0x80ffea, 0.84);
  const shieldDome = new THREE.Mesh(shieldGeo, shieldMat);
  shieldDome.position.y = 1.35;
  shieldDome.visible = false;
  shieldDome.renderOrder = 4;
  root.add(shieldDome);

  const materials = [scaleMat, darkPlateMat, glowMat];
  materials.forEach(m => {
    m.userData.baseEmissiveIntensity = m.emissiveIntensity ?? 0;
    m.userData.baseEmissiveHex = m.emissive ? m.emissive.getHex() : cfg.accent;
  });

  const baseY = 0.14;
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
      // Travelling serpentine skeletal wave along all 6 spine bones
      for (let i = 0; i < bones.length; i++) {
        const phase = t * 4.2 - i * 0.65;
        bones[i].rotation.z = Math.sin(phase) * (0.06 + i * 0.025);
        bones[i].rotation.x = Math.cos(phase * 0.85) * 0.04;
      }
      // Cobra hood flare & breathing
      const flare = 0.18 + Math.sin(t * 2.8) * 0.12;
      hoodL.rotation.y = flare;
      hoodR.rotation.y = -flare;
      // Predatory jaw hiss
      jaw.rotation.x = Math.max(0, Math.sin(t * 2.2)) * 0.28;
      // Drive GPU particle shader entirely via uTime uniform
      gpuParticles.mat.uniforms.uTime.value = t;
    }
  };
}
