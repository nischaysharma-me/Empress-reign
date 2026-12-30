import * as THREE from 'three';
import { QUALITY } from './quality.js';
import { createForcefieldMaterial } from './forcefield.js';

let _pbrCache = null;
let _geoCache = null;

/**
 * Converts a grayscale height canvas into a tileable Sobel tangent-space normal map.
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

function prepTex(canvas, isColor = false, repeat = [2, 2], clamp = false) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.repeat.set(repeat[0], repeat[1]);
  tex.anisotropy = QUALITY.anisotropy;
  if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function drawRuneGlyph(ctx, cx, cy, r, lineW, stroke) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = stroke;
  ctx.lineWidth = lineW;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Outer sigil circle + diamond
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(0, -r * 1.18);
  ctx.lineTo(r * 0.72, 0);
  ctx.lineTo(0, r * 1.18);
  ctx.lineTo(-r * 0.72, 0);
  ctx.closePath();
  ctx.stroke();

  // Central arcane spire + cross ticks
  ctx.beginPath();
  ctx.moveTo(0, -r * 1.35);
  ctx.lineTo(0, r * 1.35);
  ctx.moveTo(-r * 0.45, -r * 0.35);
  ctx.lineTo(r * 0.45, -r * 0.35);
  ctx.moveTo(-r * 0.35, r * 0.4);
  ctx.lineTo(r * 0.35, r * 0.4);
  ctx.stroke();
  ctx.restore();
}

/**
 * Generates high-resolution 512×512 procedural PBR maps for Rune Chimera:
 *  - Hammered obsidian-bronze armor (albedo, Sobel normal, roughness, metalness, emissive runes)
 *  - Leathery crimson-veined wing membrane (albedo, normal, emissive arteries, alpha mask)
 */
function getChimeraPBR() {
  if (_pbrCache) return _pbrCache;

  // --- 1. ARMOR PBR SET (512 on HIGH, 256 on LOW/MED for 4GB RAM mobiles!) ---
  const size = QUALITY.chimeraPbrSize;
  const sc = size / 512;
  const aC = document.createElement('canvas');
  const hC = document.createElement('canvas');
  const rC = document.createElement('canvas');
  const mC = document.createElement('canvas');
  const eC = document.createElement('canvas');
  [aC, hC, rC, mC, eC].forEach(c => { c.width = c.height = size; });

  const a = aC.getContext('2d');
  const h = hC.getContext('2d');
  const r = rC.getContext('2d');
  const m = mC.getContext('2d');
  const e = eC.getContext('2d');

  // Deep smoked bronze-obsidian base
  a.fillStyle = '#2d1d17'; a.fillRect(0, 0, size, size);
  h.fillStyle = 'rgb(148,148,148)'; h.fillRect(0, 0, size, size);
  r.fillStyle = 'rgb(108,108,108)'; r.fillRect(0, 0, size, size);
  m.fillStyle = 'rgb(212,212,212)'; m.fillRect(0, 0, size, size);
  e.fillStyle = '#000000'; e.fillRect(0, 0, size, size);

  // Forged hammer dimples & micro patina
  for (let i = 0; i < 650; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const rad = 8 + Math.random() * 18;
    const gradH = h.createRadialGradient(x, y, 1, x, y, rad);
    gradH.addColorStop(0, 'rgb(105,105,105)');
    gradH.addColorStop(0.75, 'rgb(172,172,172)');
    gradH.addColorStop(1, 'rgba(148,148,148,0)');
    h.fillStyle = gradH;
    h.beginPath(); h.arc(x, y, rad, 0, Math.PI * 2); h.fill();

    a.fillStyle = Math.random() > 0.45 ? 'rgba(204,142,84,0.055)' : 'rgba(10,6,8,0.11)';
    a.beginPath(); a.arc(x, y, rad * 0.9, 0, Math.PI * 2); a.fill();

    r.fillStyle = Math.random() > 0.5 ? 'rgba(65,65,65,0.22)' : 'rgba(158,158,158,0.22)';
    r.beginPath(); r.arc(x, y, rad * 0.85, 0, Math.PI * 2); r.fill();
  }

  // Overlapping beveled lion-armor plate bands
  const bandH = 64;
  for (let row = 0; row < size / bandH; row++) {
    const y = row * bandH;
    // Recessed dark seam
    a.fillStyle = '#140c0a'; a.fillRect(0, y, size, 6);
    h.fillStyle = 'rgb(30,30,30)'; h.fillRect(0, y, size, 8);
    r.fillStyle = 'rgb(205,205,205)'; r.fillRect(0, y, size, 8);
    m.fillStyle = 'rgb(70,70,70)'; m.fillRect(0, y, size, 8);

    // Raised burnished gold bevel lip
    a.fillStyle = '#d4a359'; a.fillRect(0, y + 6, size, 4);
    h.fillStyle = 'rgb(245,245,245)'; h.fillRect(0, y + 6, size, 5);
    r.fillStyle = 'rgb(44,44,44)'; r.fillRect(0, y + 6, size, 5);
    m.fillStyle = 'rgb(248,248,248)'; m.fillRect(0, y + 6, size, 5);

    // Scalloped lion-scale dividers
    const cols = 4;
    const offset = (row % 2) * (size / cols / 2);
    for (let c = 0; c <= cols; c++) {
      const sx = ((c * size) / cols + offset) % size;
      a.strokeStyle = '#140c0a'; a.lineWidth = 4;
      a.beginPath(); a.moveTo(sx, y); a.lineTo(sx, y + bandH); a.stroke();
      h.strokeStyle = 'rgb(42,42,42)'; h.lineWidth = 5;
      h.beginPath(); h.moveTo(sx, y); h.lineTo(sx, y + bandH); h.stroke();
    }
  }

  // Carved glowing crimson-gold rune glyphs inlaid into armor
  const glyphCoords = [
    [128, 128], [384, 128], [256, 256], [128, 384], [384, 384], [256, 64], [256, 448]
  ];
  for (let i = 0; i < glyphCoords.length; i++) {
    const gx = glyphCoords[i][0] * sc;
    const gy = glyphCoords[i][1] * sc;
    const gr = 24 * sc;
    drawRuneGlyph(h, gx, gy, gr, 5.5 * sc, 'rgb(18,18,18)');
    drawRuneGlyph(m, gx, gy, gr, 5.0 * sc, 'rgb(50,50,50)');
    drawRuneGlyph(r, gx, gy, gr, 4.5 * sc, 'rgb(30,30,30)');
    drawRuneGlyph(a, gx, gy, gr, 4.0 * sc, i % 2 === 0 ? '#ff3b5c' : '#ffba3b');
    drawRuneGlyph(e, gx, gy, gr, 4.8 * sc, i % 2 === 0 ? '#f43f5e' : '#ff9f1c');
    drawRuneGlyph(e, gx, gy, gr, 2.0 * sc, '#ffe8d6');
  }

  // Brushed metallic directional streaks
  for (let i = 0; i < 1600; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const len = 12 + Math.random() * 40;
    a.fillStyle = Math.random() > 0.5 ? 'rgba(255,214,165,0.04)' : 'rgba(0,0,0,0.06)';
    a.fillRect(x, y, len, 1);
  }

  const nC = heightToNormal(hC, 3.2);

  // --- 2. WING MEMBRANE PBR SET (512x512) ---
  const waC = document.createElement('canvas');
  const whC = document.createElement('canvas');
  const weC = document.createElement('canvas');
  [waC, whC, weC].forEach(c => { c.width = c.height = size; });
  const wa = waC.getContext('2d');
  const wh = whC.getContext('2d');
  const we = weC.getContext('2d');

  const wGrad = wa.createLinearGradient(0, 0, size, size);
  wGrad.addColorStop(0, '#1e0b14');
  wGrad.addColorStop(0.55, '#3b1021');
  wGrad.addColorStop(1, '#12050c');
  wa.fillStyle = wGrad; wa.fillRect(0, 0, size, size);
  wh.fillStyle = 'rgb(110,110,110)'; wh.fillRect(0, 0, size, size);
  we.fillStyle = '#000000'; we.fillRect(0, 0, size, size);

  // Stretched membrane striations & glowing crimson arterial rune veins
  for (let i = 0; i < 24; i++) {
    const u = i / 23;
    const endX = size * (0.15 + u * 0.85);
    const endY = size * (0.15 + Math.sin(u * Math.PI) * 0.8);
    wa.strokeStyle = i % 3 === 0 ? 'rgba(244,63,94,0.38)' : 'rgba(90,22,42,0.45)';
    wa.lineWidth = i % 3 === 0 ? 4 : 2.5;
    wa.beginPath(); wa.moveTo(0, size * 0.1);
    wa.quadraticCurveTo(endX * 0.48, endY * 0.35 + (i % 2) * 28, endX, endY);
    wa.stroke();

    wh.strokeStyle = i % 3 === 0 ? 'rgb(215,215,215)' : 'rgb(155,155,155)';
    wh.lineWidth = i % 3 === 0 ? 6 : 3;
    wh.beginPath(); wh.moveTo(0, size * 0.1);
    wh.quadraticCurveTo(endX * 0.48, endY * 0.35 + (i % 2) * 28, endX, endY);
    wh.stroke();

    if (i % 2 === 0) {
      we.strokeStyle = i % 4 === 0 ? '#f43f5e' : '#fb923c';
      we.lineWidth = i % 4 === 0 ? 4.2 : 2.2;
      we.beginPath(); we.moveTo(0, size * 0.1);
      we.quadraticCurveTo(endX * 0.48, endY * 0.35 + (i % 2) * 28, endX, endY);
      we.stroke();
    }
  }
  // Arcane wing sigil near center membrane
  drawRuneGlyph(we, size * 0.48, size * 0.42, 68 * sc, 5.5 * sc, '#f43f5e');
  drawRuneGlyph(we, size * 0.48, size * 0.42, 68 * sc, 2.2 * sc, '#ffd166');
  drawRuneGlyph(wa, size * 0.48, size * 0.42, 68 * sc, 3.0 * sc, '#ff8fa3');
  const wnC = heightToNormal(whC, 2.4);

  _pbrCache = {
    map: prepTex(aC, true, [2, 2]),
    normalMap: prepTex(nC, false, [2, 2]),
    roughnessMap: prepTex(rC, false, [2, 2]),
    metalnessMap: prepTex(mC, false, [2, 2]),
    emissiveMap: prepTex(eC, true, [2, 2]),
    wingMap: prepTex(waC, true, [1, 1], true),
    wingNormal: prepTex(wnC, false, [1, 1], true),
    wingEmissive: prepTex(weC, true, [1, 1], true)
  };
  return _pbrCache;
}

/**
 * Procedural tapered tube along a CatmullRomCurve3 (used for ram/dragon horns & spiked tail).
 */
function buildTaperedTube(curve, tubularSegs, radialSegs, radiusFn, addSkin = false, boneCount = 0) {
  const frames = curve.computeFrenetFrames(tubularSegs, false);
  const verts = [];
  const uvs = [];
  const indices = [];
  const skinIdx = [];
  const skinW = [];
  const p = new THREE.Vector3();
  const v = new THREE.Vector3();

  for (let i = 0; i <= tubularSegs; i++) {
    const t = i / tubularSegs;
    curve.getPointAt(t, p);
    const r = radiusFn(t);
    const N = frames.normals[i];
    const B = frames.binormals[i];

    const bf = boneCount > 1 ? t * (boneCount - 1) : 0;
    const b0 = Math.floor(bf);
    const b1 = Math.min(Math.max(0, boneCount - 1), b0 + 1);
    const w1 = bf - b0;

    for (let j = 0; j <= radialSegs; j++) {
      const ang = (j / radialSegs) * Math.PI * 2;
      // Subtle sculpted armor/horn spiral ridge
      const ridge = 1 + 0.08 * Math.sin(t * 36 + ang * 2);
      const ca = Math.cos(ang) * r * ridge;
      const sa = Math.sin(ang) * r * ridge;
      v.copy(p).addScaledVector(N, ca).addScaledVector(B, sa);
      verts.push(v.x, v.y, v.z);
      uvs.push(j / radialSegs, t * 2);
      if (addSkin && boneCount > 0) {
        skinIdx.push(b0, b1, 0, 0);
        skinW.push(1 - w1, w1, 0, 0);
      }
    }
  }

  const row = radialSegs + 1;
  for (let i = 0; i < tubularSegs; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * row + j;
      const b = (i + 1) * row + j;
      const c = (i + 1) * row + (j + 1);
      const d = i * row + (j + 1);
      indices.push(a, b, d, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  if (addSkin && boneCount > 0) {
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIdx, 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinW, 4));
  }
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Custom scalloped multi-rib bat/griffin wing membrane skinned to 3 wing bones.
 */
function buildWingMembraneGeo(side) {
  const segX = 16;
  const segY = 10;
  const span = 2.45;
  const verts = [];
  const uvs = [];
  const indices = [];
  const skinIdx = [];
  const skinW = [];

  for (let ix = 0; ix <= segX; ix++) {
    const u = ix / segX; // 0 = shoulder, 1 = wingtip
    // Sweeping dragon-wing upper leading edge arch
    const topY = Math.sin(u * Math.PI * 0.72) * 1.12 + u * 0.16;
    // Dramatic scalloped bat-wing lower trailing edge (4 distinct rib arches!)
    const scallop = Math.abs(Math.sin(u * Math.PI * 3.0)) * 0.34;
    const botY = -0.68 + u * 0.72 - scallop * (1 - u * 0.25);
    const sweepZ = Math.sin(u * Math.PI * 0.65) * 0.38 + u * 0.22;

    const bf = u * 2.0; // 3 wing bones: 0, 1, 2
    const b0 = Math.min(1, Math.floor(bf));
    const b1 = Math.min(2, b0 + 1);
    const w1 = bf - b0;

    for (let iy = 0; iy <= segY; iy++) {
      const v = iy / segY; // 0 = lower trailing edge, 1 = upper leading edge
      const x = side * u * span;
      const y = THREE.MathUtils.lerp(botY, topY, v);
      // Slight billow camber like a real taut wing catching wind
      const camber = Math.sin(v * Math.PI) * 0.14 * (0.3 + 0.7 * Math.sin(u * Math.PI));
      const z = sweepZ + camber * (1 - v * 0.45);
      verts.push(x, y, z);
      uvs.push(u, v);
      skinIdx.push(b0, b1, 0, 0);
      skinW.push(1 - w1, w1, 0, 0);
    }
  }

  const row = segY + 1;
  for (let ix = 0; ix < segX; ix++) {
    for (let iy = 0; iy < segY; iy++) {
      const a = ix * row + iy;
      const b = (ix + 1) * row + iy;
      const c = (ix + 1) * row + (iy + 1);
      const d = ix * row + (iy + 1);
      indices.push(a, b, d, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIdx, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinW, 4));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Cached procedural geometry bundle for Rune Chimera (zero leaks, fast multi-spawn).
 */
function getChimeraGeometries() {
  if (_geoCache) return _geoCache;

  // 1. Sculpted LatheGeometry ribbed lion-armor torso (skinned to 5 spine bones)
  const torsoPts = [
    new THREE.Vector2(0.08, 0.0),
    new THREE.Vector2(0.42, 0.12),
    new THREE.Vector2(0.36, 0.36), // tucked waist
    new THREE.Vector2(0.39, 0.56),
    new THREE.Vector2(0.54, 0.88), // broad ribcage
    new THREE.Vector2(0.62, 1.12), // mighty lion chest
    new THREE.Vector2(0.55, 1.32),
    new THREE.Vector2(0.34, 1.46), // armored collar
    new THREE.Vector2(0.18, 1.54)
  ];
  const torsoGeo = new THREE.LatheGeometry(torsoPts, 16);
  torsoGeo.scale(1.06, 1.0, 0.88);
  torsoGeo.translate(0, 0.78, 0);
  // Assign 5-bone vertical skin weights
  const tPos = torsoGeo.attributes.position;
  const tIdx = [];
  const tW = [];
  for (let i = 0; i < tPos.count; i++) {
    const f = THREE.MathUtils.clamp((tPos.getY(i) - 0.78) / 1.54, 0, 1) * 4.0;
    const b0 = Math.min(3, Math.floor(f));
    const b1 = Math.min(4, b0 + 1);
    const w1 = f - b0;
    tIdx.push(b0, b1, 0, 0);
    tW.push(1 - w1, w1, 0, 0);
  }
  torsoGeo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(tIdx, 4));
  torsoGeo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(tW, 4));

  // 2. ExtrudeGeometry beveled chest rune emblem & pauldron armor plates
  const sigilShape = new THREE.Shape();
  sigilShape.moveTo(0, 0.34);
  sigilShape.lineTo(0.22, 0.08);
  sigilShape.lineTo(0.14, -0.26);
  sigilShape.lineTo(0, -0.36);
  sigilShape.lineTo(-0.14, -0.26);
  sigilShape.lineTo(-0.22, 0.08);
  sigilShape.closePath();
  const sigilGeo = new THREE.ExtrudeGeometry(sigilShape, {
    depth: 0.09,
    bevelEnabled: true,
    bevelThickness: 0.03,
    bevelSize: 0.025,
    bevelSegments: 2
  });
  sigilGeo.center();

  // Swept armored pauldron crescent
  const pShape = new THREE.Shape();
  pShape.moveTo(-0.18, -0.22);
  pShape.quadraticCurveTo(0.22, -0.28, 0.34, 0.14);
  pShape.quadraticCurveTo(0.16, 0.42, -0.22, 0.24);
  pShape.quadraticCurveTo(-0.34, 0.02, -0.18, -0.22);
  const pauldronGeo = new THREE.ExtrudeGeometry(pShape, {
    depth: 0.36,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.03,
    bevelSegments: 2
  });
  pauldronGeo.center();

  // Lion mane forged blade petal
  const maneShape = new THREE.Shape();
  maneShape.moveTo(-0.08, 0);
  maneShape.quadraticCurveTo(-0.14, 0.24, 0, 0.56);
  maneShape.quadraticCurveTo(0.14, 0.24, 0.08, 0);
  maneShape.closePath();
  const maneBladeGeo = new THREE.ExtrudeGeometry(maneShape, {
    depth: 0.05,
    bevelEnabled: true,
    bevelThickness: 0.018,
    bevelSize: 0.014,
    bevelSegments: 1
  });

  // 3. Swept curved ram/dragon horns (left & right mirrored)
  const makeHorn = (s) => {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(s * 0.18, 0.2, 0.04),
      new THREE.Vector3(s * 0.42, 0.46, 0.22),
      new THREE.Vector3(s * 0.54, 0.72, 0.54),
      new THREE.Vector3(s * 0.38, 1.02, 0.72)
    ]);
    return buildTaperedTube(curve, 18, 9, (t) => 0.105 * Math.pow(1 - t, 0.78) + 0.014);
  };
  const hornLGeo = makeHorn(-1);
  const hornRGeo = makeHorn(1);

  // 4. Swept 6-bone scorpion-serpent tail (curves up over back!)
  const tailCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.08, 0.32),
    new THREE.Vector3(0, 0.03, 0.85),
    new THREE.Vector3(0, 0.38, 1.38),
    new THREE.Vector3(0, 1.02, 1.56),
    new THREE.Vector3(0, 1.62, 1.32),
    new THREE.Vector3(0, 1.94, 0.92)
  ]);
  const tailGeo = buildTaperedTube(tailCurve, 28, 10, (t) => 0.16 * (1 - t * 0.62) + 0.025, true, 6);

  // 5. Scalloped bat/griffin wing membranes (skinned to 3 bones each)
  const wingMemLGeo = buildWingMembraneGeo(-1);
  const wingMemRGeo = buildWingMembraneGeo(1);

  // Leading wing bone spar hugging the exact upper edge, skinned to the 3 wing bones!
  const makeSpar = (s) => {
    const pts = [];
    for (let k = 0; k <= 8; k++) {
      const u = k / 8;
      const topY = Math.sin(u * Math.PI * 0.72) * 1.12 + u * 0.16;
      const sweepZ = Math.sin(u * Math.PI * 0.65) * 0.38 + u * 0.22;
      pts.push(new THREE.Vector3(s * u * 2.45, topY, sweepZ));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    return buildTaperedTube(curve, 18, 7, (t) => 0.075 * (1 - t * 0.62) + 0.016, true, 3);
  };
  const sparLGeo = makeSpar(-1);
  const sparRGeo = makeSpar(1);

  // 6. Sculpted crown head & jaw + claws + hooves
  const skullGeo = new THREE.IcosahedronGeometry(0.41, 1);
  skullGeo.scale(0.95, 0.88, 1.15);

  const snoutGeo = new THREE.CylinderGeometry(0.16, 0.24, 0.42, 7);
  snoutGeo.rotateX(Math.PI / 2);

  const jawGeo = new THREE.BoxGeometry(0.28, 0.12, 0.38);
  const fangGeo = new THREE.ConeGeometry(0.035, 0.14, 5);
  const clawGeo = new THREE.ConeGeometry(0.045, 0.22, 5);
  const stingerGeo = new THREE.ConeGeometry(0.11, 0.42, 6);
  const haloGeo = new THREE.TorusGeometry(0.92, 0.038, 8, 42);
  const shardGeo = new THREE.OctahedronGeometry(0.14, 0);
  const eyeGeo = new THREE.SphereGeometry(0.075, 10, 10);
  const upperArmGeo = new THREE.CylinderGeometry(0.15, 0.12, 0.62, 8);
  const foreArmGeo = new THREE.CylinderGeometry(0.13, 0.1, 0.62, 8);
  const thighGeo = new THREE.CylinderGeometry(0.19, 0.14, 0.52, 8);
  const shinGeo = new THREE.CylinderGeometry(0.13, 0.17, 0.46, 8);
  const volSphereGeo = new THREE.SphereGeometry(2.8, 22, 16);
  const groundFogGeo = new THREE.PlaneGeometry(5.6, 5.6);
  const rayConeGeo = new THREE.ConeGeometry(0.95, 3.4, 16, 1, true);

  _geoCache = {
    torsoGeo, sigilGeo, pauldronGeo, maneBladeGeo,
    hornLGeo, hornRGeo, tailGeo, tailCurve,
    wingMemLGeo, wingMemRGeo, sparLGeo, sparRGeo,
    skullGeo, snoutGeo, jawGeo, fangGeo, clawGeo, stingerGeo,
    haloGeo, shardGeo, eyeGeo,
    upperArmGeo, foreArmGeo, thighGeo, shinGeo,
    volSphereGeo, groundFogGeo, rayConeGeo
  };
  return _geoCache;
}

/**
 * Custom GLSL ray-marched Volumetric Fog sphere centered on the Chimera's chest core.
 * WebGL1/WebGL2 safe (no matrix inverse in GLSL), uses Beer-Lambert attenuation +
 * Henyey-Greenstein anisotropic scattering around the glowing crimson-gold rune core.
 */
function createVolumetricFogVolume(geo) {
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uRadius: { value: 2.8 },
      uPulse: { value: 1.0 },
      uFogColor: { value: new THREE.Color(0x9d174d) },
      uScatterColor: { value: new THREE.Color(0xff758f) },
      uGoldColor: { value: new THREE.Color(0xfbbf24) }
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      varying vec3 vCenter;
      varying float vScale;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        vCenter = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        vScale = max(0.01, length(modelMatrix[0].xyz));
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uRadius;
      uniform float uPulse;
      uniform vec3 uFogColor;
      uniform vec3 uScatterColor;
      uniform vec3 uGoldColor;

      varying vec3 vWorldPos;
      varying vec3 vCenter;
      varying float vScale;

      float hash(vec3 p) {
        p = fract(p * 0.3183099 + 0.1);
        p *= 17.0;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
      }

      float noise3(vec3 x) {
        vec3 i = floor(x);
        vec3 f = fract(x);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(mix(hash(i + vec3(0,0,0)), hash(i + vec3(1,0,0)), f.x),
              mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
          mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x),
              mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y),
          f.z
        );
      }

      float fbm(vec3 p) {
        float v = 0.0;
        float a = 0.55;
        for (int i = 0; i < 3; i++) {
          v += a * noise3(p);
          p = p * 2.07 + vec3(1.7, -0.9, 1.1);
          a *= 0.48;
        }
        return v;
      }

      void main() {
        float R = uRadius * vScale;
        vec3 ro = cameraPosition;
        vec3 rd = normalize(vWorldPos - cameraPosition);

        // Analytical ray-sphere intersection (safe even when camera is inside sphere)
        vec3 oc = ro - vCenter;
        float b = dot(oc, rd);
        float c = dot(oc, oc) - R * R;
        float h = b * b - c;
        if (h < 0.0) discard;
        float sq = sqrt(h);
        float t0 = max(0.0, -b - sq);
        float t1 = max(t0, -b + sq);

        float dist = t1 - t0;
        if (dist <= 0.001) discard;

        const int STEPS = 10;
        float stepLen = dist / float(STEPS);
        float dither = hash(vec3(gl_FragCoord.xy * 0.1, uTime)) * 0.7;

        vec3 accum = vec3(0.0);
        float trans = 1.0;

        for (int i = 0; i < STEPS; i++) {
          float t = t0 + (float(i) + dither) * stepLen;
          vec3 sampleW = ro + rd * t;
          vec3 p = (sampleW - vCenter) / vScale;

          float rNorm = length(p) / uRadius;
          if (rNorm > 1.0) continue;

          // Swirling upward animated FBM mist
          vec3 q = p * 1.15 + vec3(sin(uTime * 0.4) * 0.35, -uTime * 0.42, cos(uTime * 0.35) * 0.35);
          float n = fbm(q);

          // Denser around the lower aura & chest core, smoothly zero at outer boundary
          float edgeFade = pow(max(0.0, 1.0 - rNorm), 2.0);
          float lowBoost = smoothstep(0.6, -1.2, p.y) * 0.65 + 0.55;
          float density = max(0.0, (n - 0.36) * 2.2) * edgeFade * lowBoost;

          if (density > 0.002) {
            // Henyey-Greenstein-inspired forward scattering from chest core light
            float coreDist = length(p - vec3(0.0, 0.25, -0.35));
            float atten = 1.0 / (1.0 + coreDist * coreDist * 0.85);
            vec3 toLight = normalize(vCenter - sampleW + vec3(0.0001));
            float cosT = dot(rd, toLight);
            float phase = 0.45 + 0.55 * pow(max(0.0, cosT), 2.0);

            vec3 litCol = mix(uFogColor, uScatterColor, clamp(atten * 1.4, 0.0, 1.0));
            litCol = mix(litCol, uGoldColor, clamp(atten * atten * 0.85 * uPulse, 0.0, 1.0));

            float alphaStep = density * stepLen * 0.42;
            accum += trans * litCol * alphaStep * phase * (0.85 + 0.45 * uPulse);
            trans *= exp(-density * stepLen * 0.65);
            if (trans < 0.08) break;
          }
        }

        float lum = length(accum);
        if (lum < 0.004) discard;
        gl_FragColor = vec4(accum * 0.95, clamp(lum * 1.25, 0.0, 0.9));
      }
    `
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(0, 1.38, 0.05);
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  return { mesh, mat };
}

/**
 * Swirling low-lying volumetric crimson mist disc hugging the ground under Chimera's hooves.
 */
function createGroundMist(geo) {
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uColorA: { value: new THREE.Color(0xbe123c) },
      uColorB: { value: new THREE.Color(0xfbbf24) }
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColorA;
      uniform vec3 uColorB;
      varying vec2 vUv;

      float hash2(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }
      float noise2(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash2(i), hash2(i + vec2(1,0)), f.x),
          mix(hash2(i + vec2(0,1)), hash2(i + vec2(1,1)), f.x),
          f.y
        );
      }
      void main() {
        vec2 p = vUv - 0.5;
        float r = length(p) * 2.0;
        if (r > 1.0) discard;
        float ang = atan(p.y, p.x);
        float swirl1 = noise2(vec2(ang * 2.2 - uTime * 0.65, r * 4.2 - uTime * 0.45));
        float swirl2 = noise2(p * 6.5 + vec2(uTime * 0.3, -uTime * 0.25));
        float mist = smoothstep(0.28, 0.88, swirl1 * 0.62 + swirl2 * 0.38);
        float ring = smoothstep(1.0, 0.22, r) * smoothstep(0.0, 0.26, r);
        float alpha = mist * ring * 0.52;
        vec3 col = mix(uColorA, uColorB, smoothstep(0.65, 0.15, r) * swirl2);
        gl_FragColor = vec4(col * 1.15, alpha);
      }
    `
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.08;
  mesh.renderOrder = 1;
  return { mesh, mat };
}

/**
 * Rising GPU rune ember & ash particle aura swirling through the volumetric fog.
 */
function createChimeraEmbers(count = 136) {
  const geo = new THREE.BufferGeometry();
  const basePos = new Float32Array(count * 3);
  const seed = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const rad = 0.45 + Math.random() * 1.55;
    basePos[i * 3] = Math.cos(a) * rad;
    basePos[i * 3 + 1] = Math.random() * 2.8;
    basePos[i * 3 + 2] = Math.sin(a) * rad;
    seed[i * 3] = Math.random() * Math.PI * 2;
    seed[i * 3 + 1] = 0.65 + Math.random() * 1.35;
    seed[i * 3 + 2] = 6.5 + Math.random() * 9.0;
  }
  geo.setAttribute('position', new THREE.BufferAttribute(basePos, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3));

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uColorA: { value: new THREE.Color(0xf43f5e) },
      uColorB: { value: new THREE.Color(0xfbbf24) }
    },
    vertexShader: /* glsl */ `
      attribute vec3 aSeed;
      uniform float uTime;
      varying float vLife;
      varying float vMix;
      void main() {
        float t = uTime * aSeed.y + aSeed.x;
        float cycle = fract(t * 0.28);
        vLife = cycle;
        vMix = fract(aSeed.x * 0.41 + cycle * 0.5);
        float r = length(position.xz) * (0.72 + 0.48 * sin(cycle * 3.14159));
        float ang = atan(position.z, position.x) + t * 0.95;
        vec3 p = vec3(cos(ang) * r, 0.16 + cycle * 3.2, sin(ang) * r);
        vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mvPos;
        gl_PointSize = aSeed.z * (1.0 - cycle * 0.35) * (13.0 / max(1.5, -mvPos.z));
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColorA;
      uniform vec3 uColorB;
      varying float vLife;
      varying float vMix;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        if (d > 0.5) discard;
        float core = smoothstep(0.24, 0.0, d);
        float halo = smoothstep(0.5, 0.06, d);
        vec3 col = mix(mix(uColorA, uColorB, vMix), vec3(1.0, 0.95, 0.88), core * 0.7);
        gl_FragColor = vec4(col, halo * sin(vLife * 3.14159) * 0.92);
      }
    `
  });

  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  return { points, mat };
}

/**
 * Spawns the upgraded mythic **RUNE CHIMERA** featuring:
 *  1. Multi-chain Skeletal Animation (5-bone spine + 3-bone wings + 6-bone scorpion tail + articulated limbs & jaw)
 *  2. Procedural Geometry (Lathe torso, Extrude bevel armor/mane/sigil, swept horns & tail, scalloped wings)
 *  3. High-res 512×512 PBR Materials (albedo, Sobel normal, roughness, metalness, emissive runes, wing sheen)
 *  4. Dynamic Emissive Lighting (pulsing PointLight in chest rune core + animated emissive runes/halo/shards)
 *  5. Real-time GLSL Volumetric Fog (ray-marched scattering sphere + swirling ground mist + god-ray cones + GPU embers)
 */
export function spawnRuneChimera(cfg, auraGeo, shieldGeo) {
  const root = new THREE.Group();
  const model = new THREE.Group();
  root.add(model);

  const pbr = getChimeraPBR();
  const geo = getChimeraGeometries();

  // --- PBR MATERIALS (MeshStandardMaterial on LOW mobile tier for 4GB RAM) ---
  const MatClass = QUALITY.enablePhysicalMat ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial;
  const mainMat = new MatClass({
    map: pbr.map,
    normalMap: pbr.normalMap,
    normalScale: new THREE.Vector2(1.45, 1.45),
    roughnessMap: pbr.roughnessMap,
    metalnessMap: pbr.metalnessMap,
    emissive: new THREE.Color(cfg.accent),
    emissiveMap: pbr.emissiveMap,
    emissiveIntensity: 1.35,
    metalness: 0.88,
    roughness: 0.42,
    ...(QUALITY.enablePhysicalMat ? { clearcoat: 0.78, clearcoatRoughness: 0.16, iridescence: 0.55, iridescenceIOR: 1.45 } : {}),
    envMapIntensity: 1.7
  });

  const wingMat = new MatClass({
    map: pbr.wingMap,
    normalMap: pbr.wingNormal,
    normalScale: new THREE.Vector2(1.15, 1.15),
    emissive: new THREE.Color(0xf43f5e),
    emissiveMap: pbr.wingEmissive,
    emissiveIntensity: 1.25,
    metalness: 0.08,
    roughness: 0.58,
    ...(QUALITY.enablePhysicalMat ? { sheen: 0.75, sheenColor: new THREE.Color(0xff5c8a), sheenRoughness: 0.42 } : {}),
    transparent: true,
    opacity: 0.9,
    side: THREE.DoubleSide,
    envMapIntensity: 1.1
  });

  const trimMat = new MatClass({
    color: 0xc9964c,
    normalMap: pbr.normalMap,
    normalScale: new THREE.Vector2(0.75, 0.75),
    metalness: 0.94,
    roughness: 0.24,
    ...(QUALITY.enablePhysicalMat ? { clearcoat: 0.6, clearcoatRoughness: 0.14 } : {}),
    envMapIntensity: 1.85
  });

  const runeMat = new THREE.MeshStandardMaterial({
    color: 0xff4d6d,
    emissive: 0xf43f5e,
    emissiveIntensity: 2.35,
    roughness: 0.12,
    metalness: 0.25
  });

  // --- 1. 5-BONE SPINE SKELETON + SCULPTED TORSO ---
  const spineBones = [];
  const spineStep = 1.54 / 4;
  let prev = null;
  for (let i = 0; i < 5; i++) {
    const b = new THREE.Bone();
    b.position.set(0, i === 0 ? 0.78 : spineStep, 0);
    if (prev) prev.add(b);
    spineBones.push(b);
    prev = b;
  }

  const torsoMesh = new THREE.SkinnedMesh(geo.torsoGeo, mainMat);
  torsoMesh.castShadow = true;
  torsoMesh.receiveShadow = true;
  torsoMesh.add(spineBones[0]);
  model.add(torsoMesh);
  model.updateMatrixWorld(true);
  torsoMesh.bind(new THREE.Skeleton(spineBones));

  // Beveled chest rune sigil & glowing core heart
  const chestSigil = new THREE.Mesh(geo.sigilGeo, runeMat);
  chestSigil.position.set(0, 0.04, -0.54);
  spineBones[3].add(chestSigil);

  // --- DYNAMIC EMISSIVE POINT LIGHT inside chest rune core (skipped on LOW mobile tier) ---
  const coreLight = QUALITY.enablePointLights ? new THREE.PointLight(0xf43f5e, 7.5, 11.5, 1.75) : null;
  if (coreLight) {
    coreLight.position.set(0, 0.08, -0.85);
    spineBones[3].add(coreLight);
  }

  // Floating spinning arcane rune halo behind shoulders + orbiting rune shards
  const haloMat = new THREE.MeshBasicMaterial({
    color: 0xfbbf24,
    transparent: true,
    opacity: 0.78,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const haloRing = new THREE.Mesh(geo.haloGeo, haloMat);
  haloRing.position.set(0, 0.15, 0.42);
  spineBones[3].add(haloRing);

  const shardPivots = [];
  for (let i = 0; i < 3; i++) {
    const s = new THREE.Mesh(geo.shardGeo, runeMat);
    const ang = (i / 3) * Math.PI * 2;
    s.position.set(Math.cos(ang) * 1.15, Math.sin(ang) * 0.4, Math.sin(ang) * 0.65);
    haloRing.add(s);
    shardPivots.push(s);
  }

  // --- 2. HEAD, ARTICULATED JAW, FORGED LION MANE & SWEPT HORNS ---
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.24, -0.14);
  spineBones[4].add(headPivot);

  const skull = new THREE.Mesh(geo.skullGeo, mainMat);
  skull.castShadow = true;
  const snout = new THREE.Mesh(geo.snoutGeo, trimMat);
  snout.position.set(0, -0.02, -0.44);
  const hornL = new THREE.Mesh(geo.hornLGeo, trimMat); hornL.castShadow = true;
  const hornR = new THREE.Mesh(geo.hornRGeo, trimMat); hornR.castShadow = true;

  const eyeL = new THREE.Mesh(geo.eyeGeo, runeMat); eyeL.position.set(-0.17, 0.09, -0.42);
  const eyeR = new THREE.Mesh(geo.eyeGeo, runeMat); eyeR.position.set(0.17, 0.09, -0.42);

  // Articulated snapping lower jaw + glowing fangs
  const jawPivot = new THREE.Group();
  jawPivot.position.set(0, -0.14, -0.22);
  const jawMesh = new THREE.Mesh(geo.jawGeo, trimMat);
  jawMesh.position.set(0, -0.03, -0.16);
  const fangL = new THREE.Mesh(geo.fangGeo, runeMat);
  fangL.position.set(-0.08, 0.07, -0.32); fangL.rotation.x = Math.PI;
  const fangR = new THREE.Mesh(geo.fangGeo, runeMat);
  fangR.position.set(0.08, 0.07, -0.32); fangR.rotation.x = Math.PI;
  jawPivot.add(jawMesh, fangL, fangR);

  // Radial forged golden-bronze lion mane crown (10 beveled blades)
  const maneGroup = new THREE.Group();
  maneGroup.position.set(0, 0.02, 0.08);
  for (let i = 0; i < 10; i++) {
    const ang = (i / 10) * Math.PI * 2;
    const blade = new THREE.Mesh(geo.maneBladeGeo, i % 2 === 0 ? trimMat : mainMat);
    blade.position.set(Math.sin(ang) * 0.28, Math.cos(ang) * 0.26, 0.06);
    blade.rotation.z = -ang;
    blade.rotation.x = -0.32;
    blade.scale.setScalar(i % 2 === 0 ? 0.92 : 0.72);
    maneGroup.add(blade);
  }
  headPivot.add(skull, snout, hornL, hornR, eyeL, eyeR, jawPivot, maneGroup);

  // --- 3. TWO 3-BONE SKELETAL SCALLOPED WINGS (membrane, bones & spar aligned to mm) ---
  const buildWing = (side) => {
    const b0 = new THREE.Bone();
    b0.position.set(0, 0, 0);
    const b1 = new THREE.Bone();
    b1.position.set(side * 1.15, 0.48, 0.24);
    const b2 = new THREE.Bone();
    b2.position.set(side * 1.05, -0.06, 0.14);
    b0.add(b1); b1.add(b2);

    const wMesh = new THREE.SkinnedMesh(side < 0 ? geo.wingMemLGeo : geo.wingMemRGeo, wingMat);
    wMesh.position.set(side * 0.34, 0.16, 0.24);
    wMesh.castShadow = true;
    wMesh.add(b0);

    // Skinned forged wing leading spar sharing the exact same wing skeleton!
    const spar = new THREE.SkinnedMesh(side < 0 ? geo.sparLGeo : geo.sparRGeo, trimMat);
    spar.position.set(side * 0.34, 0.16, 0.24);
    spar.castShadow = true;

    spineBones[3].add(wMesh, spar);
    model.updateMatrixWorld(true);
    const skel = new THREE.Skeleton([b0, b1, b2]);
    wMesh.bind(skel);
    spar.bind(skel);
    return { mesh: wMesh, bones: [b0, b1, b2] };
  };
  const wingL = buildWing(-1);
  const wingR = buildWing(1);

  // --- 4. 6-BONE SKELETAL SCORPION-SERPENT TAIL + BARB STINGER ---
  const tailBones = [];
  let prevTail = null;
  for (let i = 0; i < 6; i++) {
    const tb = new THREE.Bone();
    const t0 = i === 0 ? 0 : (i - 1) / 5;
    const t1 = i / 5;
    if (i === 0) {
      tb.position.set(0, 0.08, 0.32);
    } else {
      const p0 = geo.tailCurve.getPointAt(t0);
      const p1 = geo.tailCurve.getPointAt(t1);
      tb.position.copy(p1).sub(p0);
      prevTail.add(tb);
    }
    tailBones.push(tb);
    prevTail = tb;
  }
  const tailMesh = new THREE.SkinnedMesh(geo.tailGeo, mainMat);
  tailMesh.castShadow = true;
  tailMesh.add(tailBones[0]);
  spineBones[0].add(tailMesh);
  model.updateMatrixWorld(true);
  tailMesh.bind(new THREE.Skeleton(tailBones));

  // Glowing venom rune stinger mounted at tail tip bone[5]
  const stinger = new THREE.Mesh(geo.stingerGeo, runeMat);
  stinger.position.set(0, 0.06, -0.18);
  stinger.rotation.x = -Math.PI * 0.58;
  tailBones[5].add(stinger);

  // --- 5. ARTICULATED PAULDRON ARMS & LEGS (grounded precisely to y=0) ---
  const makeArm = (side) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.68, 0.08, -0.02);
    const pauldron = new THREE.Mesh(geo.pauldronGeo, trimMat);
    pauldron.position.set(side * 0.08, 0.14, 0);
    pauldron.rotation.y = side * 0.28;
    pauldron.scale.x = side;
    pauldron.castShadow = true;

    const upper = new THREE.Mesh(geo.upperArmGeo, mainMat);
    upper.position.set(0, -0.32, 0);
    upper.castShadow = true;

    const elbow = new THREE.Group();
    elbow.position.set(0, -0.58, 0);
    const fore = new THREE.Mesh(geo.foreArmGeo, trimMat);
    fore.position.set(0, -0.26, -0.08);
    fore.rotation.x = -0.35;
    fore.castShadow = true;

    for (let c = -1; c <= 1; c++) {
      const cl = new THREE.Mesh(geo.clawGeo, runeMat);
      cl.position.set(c * 0.065, -0.56, -0.24);
      cl.rotation.x = -Math.PI * 0.68;
      elbow.add(cl);
    }

    elbow.add(fore);
    shoulder.add(pauldron, upper, elbow);
    spineBones[3].add(shoulder);
    return { shoulder, elbow };
  };
  const armL = makeArm(-1);
  const armR = makeArm(1);

  const makeLeg = (side) => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.34, 0.88, 0.04);
    const thigh = new THREE.Mesh(geo.thighGeo, mainMat);
    thigh.position.set(0, -0.22, 0);
    thigh.castShadow = true;
    const knee = new THREE.Group();
    knee.position.set(0, -0.46, 0);
    const shin = new THREE.Mesh(geo.shinGeo, trimMat);
    shin.position.set(0, -0.19, 0);
    shin.castShadow = true;
    knee.add(shin);
    hip.add(thigh, knee);
    model.add(hip);
    return { hip, knee };
  };
  const legL = makeLeg(-1);
  const legR = makeLeg(1);

  // --- 6. VOLUMETRIC FOG LAYERS + GOD-RAY CONES + GPU EMBER PARTICLES ---
  // Skip expensive 10-step ray-marched sphere on LOW mobile tier (keeps ground mist + rays + embers!)
  const volFog = QUALITY.enableVolumetricFog ? createVolumetricFogVolume(geo.volSphereGeo) : null;
  if (volFog) root.add(volFog.mesh);

  const groundMist = createGroundMist(geo.groundFogGeo);
  root.add(groundMist.mesh);

  const rayMat = new THREE.MeshBasicMaterial({
    color: 0xf43f5e,
    transparent: true,
    opacity: 0.14,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const rays = [];
  for (let i = 0; i < 3; i++) {
    const rm = new THREE.Mesh(geo.rayConeGeo, rayMat);
    rm.position.set(0, 1.85, -0.35);
    rm.rotation.z = (i - 1) * 0.52;
    rm.rotation.x = 0.28 + (i === 1 ? -0.18 : 0.12);
    root.add(rm);
    rays.push(rm);
  }

  const gpuParticles = createChimeraEmbers(QUALITY.chimeraEmbers);
  root.add(gpuParticles.points);

  // Standard game aura ring & shield dome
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

  const shieldMat = createForcefieldMaterial(cfg.accent, 0xfbbf24, 0.86);
  const shieldDome = new THREE.Mesh(shieldGeo, shieldMat);
  shieldDome.position.y = 1.45;
  shieldDome.visible = false;
  shieldDome.renderOrder = 4;
  root.add(shieldDome);

  const materials = [mainMat, wingMat, trimMat, runeMat];
  materials.forEach(m => {
    m.userData.baseEmissiveIntensity = m.emissiveIntensity ?? 0;
    m.userData.baseEmissiveHex = m.emissive ? m.emissive.getHex() : cfg.accent;
  });

  const baseY = 0;
  model.position.y = baseY;

  const extraMaterials = [ringMat, shieldMat, haloMat, gpuParticles.mat, groundMist.mat, rayMat];
  if (volFog) extraMaterials.push(volFog.mat);

  return {
    root,
    model,
    baseY,
    materials,
    extraMaterials,
    ring,
    shieldDome,
    mixer: null,
    action: null,
    isCreature: true,
    animate(elapsed, seedOffset = 0) {
      const t = elapsed + seedOffset;
      const pulse = 0.65 + 0.35 * Math.sin(t * 3.8);

      // 1. 5-bone Spine breathing & predatory sway
      for (let i = 0; i < spineBones.length; i++) {
        const ph = t * 3.2 - i * 0.5;
        spineBones[i].rotation.z = Math.sin(ph) * 0.035;
        spineBones[i].rotation.x = Math.cos(ph * 0.85) * 0.025;
      }

      // 2. Layered 3-bone Wing flapping (shoulder -> elbow -> tip lag!)
      const flapBase = Math.sin(t * 5.2);
      const flapMid = Math.sin(t * 5.2 - 0.55);
      const flapTip = Math.sin(t * 5.2 - 1.05);
      wingL.bones[0].rotation.y = flapBase * 0.38;
      wingL.bones[1].rotation.y = flapMid * 0.24;
      wingL.bones[2].rotation.y = flapTip * 0.18;
      wingL.bones[0].rotation.z = Math.cos(t * 5.2) * 0.09;

      wingR.bones[0].rotation.y = -flapBase * 0.38;
      wingR.bones[1].rotation.y = -flapMid * 0.24;
      wingR.bones[2].rotation.y = -flapTip * 0.18;
      wingR.bones[0].rotation.z = -Math.cos(t * 5.2) * 0.09;

      // 3. 6-bone Scorpion-Serpent Tail sinuous whipping wave
      for (let i = 0; i < tailBones.length; i++) {
        const tp = t * 4.4 - i * 0.62;
        tailBones[i].rotation.y = Math.sin(tp) * 0.14;
        tailBones[i].rotation.x = Math.cos(tp * 0.72) * 0.09;
      }

      // 4. Articulated stalking limbs & snapping jaw
      const stride = Math.sin(t * 4.2);
      armL.shoulder.rotation.x = stride * 0.28;
      armL.elbow.rotation.x = -0.18 + Math.max(0, -stride) * 0.32;
      armR.shoulder.rotation.x = -stride * 0.28;
      armR.elbow.rotation.x = -0.18 + Math.max(0, stride) * 0.32;

      legL.hip.rotation.x = -stride * 0.22;
      legL.knee.rotation.x = Math.max(0, stride) * 0.24;
      legR.hip.rotation.x = stride * 0.22;
      legR.knee.rotation.x = Math.max(0, -stride) * 0.24;

      jawPivot.rotation.x = 0.08 + Math.max(0, Math.sin(t * 2.1)) * 0.24;
      headPivot.rotation.y = Math.sin(t * 1.6) * 0.08;

      // 5. Spinning arcane halo & orbiting shards
      haloRing.rotation.z = t * 0.85;
      for (let i = 0; i < shardPivots.length; i++) {
        shardPivots[i].rotation.y = t * 2.4 + i;
        shardPivots[i].rotation.x = t * 1.7 + i;
      }

      // 6. Dynamic emissive lighting & pulsing runes (respect white hit-flash!)
      if (coreLight) {
        coreLight.intensity = 5.5 + pulse * 5.2;
        coreLight.color.setHex(pulse > 0.86 ? 0xfbbf24 : 0xf43f5e);
      }

      const isHitWhite = mainMat.emissive.r > 0.98 && mainMat.emissive.g > 0.98 && mainMat.emissive.b > 0.98;
      if (!isHitWhite) {
        mainMat.emissiveIntensity = 1.05 + pulse * 0.72;
        wingMat.emissiveIntensity = 0.95 + pulse * 0.65;
        runeMat.emissiveIntensity = 1.9 + pulse * 1.15;
      }

      // 7. Update Volumetric Fog, Ground Mist, God-Rays, and GPU Embers
      if (volFog) {
        volFog.mat.uniforms.uTime.value = t;
        volFog.mat.uniforms.uPulse.value = pulse;
      }
      groundMist.mat.uniforms.uTime.value = t;
      gpuParticles.mat.uniforms.uTime.value = t;
      rayMat.opacity = 0.09 + pulse * 0.1;
      for (let i = 0; i < rays.length; i++) {
        rays[i].rotation.y = t * (0.28 + i * 0.08);
      }
    }
  };
}
