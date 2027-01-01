import * as THREE from 'three';

/**
 * Generates a tangent-space normal map from a grayscale height canvas using a Sobel filter.
 */
function heightCanvasToNormalTexture(heightCanvas, strength = 2.2, repeat = [1, 1]) {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const hCtx = heightCanvas.getContext('2d');
  const src = hCtx.getImageData(0, 0, w, h).data;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = w;
  outCanvas.height = h;
  const oCtx = outCanvas.getContext('2d');
  const out = oCtx.createImageData(w, h);
  const dst = out.data;

  const sample = (x, y) => {
    const wx = ((x % w) + w) % w;
    const wy = ((y % h) + h) % h;
    return src[(wy * w + wx) * 4] / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tl = sample(x - 1, y - 1);
      const t  = sample(x,     y - 1);
      const tr = sample(x + 1, y - 1);
      const l  = sample(x - 1, y);
      const r  = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b  = sample(x,     y + 1);
      const br = sample(x + 1, y + 1);

      const dx = (tr + 2 * r + br) - (tl + 2 * l + bl);
      const dy = (bl + 2 * b + br) - (tl + 2 * t + tr);
      const nx = -dx * strength;
      const ny = -dy * strength;
      const nz = 1.0;
      const len = Math.hypot(nx, ny, nz);

      const idx = (y * w + x) * 4;
      dst[idx]     = Math.round(((nx / len) * 0.5 + 0.5) * 255);
      dst[idx + 1] = Math.round(((ny / len) * 0.5 + 0.5) * 255);
      dst[idx + 2] = Math.round(((nz / len) * 0.5 + 0.5) * 255);
      dst[idx + 3] = 255;
    }
  }
  oCtx.putImageData(out, 0, 0);

  const tex = new THREE.CanvasTexture(outCanvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat[0], repeat[1]);
  tex.anisotropy = 8;
  return tex;
}

function finalizeTexture(canvas, { isColor = false, repeat = [1, 1] } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat[0], repeat[1]);
  tex.anisotropy = 8;
  if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates a tileable PBR texture set for carved obsidian / Latverian citadel stone.
 */
export function createStonePBRSet(repeat = [14, 14], baseRgb = [34, 42, 56], mortarRgb = [12, 16, 24]) {
  const size = 256;
  const albedoC = document.createElement('canvas');
  const heightC = document.createElement('canvas');
  const roughC  = document.createElement('canvas');
  const aoC     = document.createElement('canvas');
  [albedoC, heightC, roughC, aoC].forEach(c => { c.width = size; c.height = size; });

  const aCtx = albedoC.getContext('2d');
  const hCtx = heightC.getContext('2d');
  const rCtx = roughC.getContext('2d');
  const oCtx = aoC.getContext('2d');

  // Base fill
  aCtx.fillStyle = `rgb(${baseRgb[0]},${baseRgb[1]},${baseRgb[2]})`;
  aCtx.fillRect(0, 0, size, size);
  hCtx.fillStyle = 'rgb(205,205,205)';
  hCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = 'rgb(138,138,138)'; // polished stone center ~0.54 roughness
  rCtx.fillRect(0, 0, size, size);
  oCtx.fillStyle = 'rgb(245,245,245)';
  oCtx.fillRect(0, 0, size, size);

  // Subtle tile-to-tile tonal variation
  const tiles = 4;
  const step = size / tiles;
  for (let ty = 0; ty < tiles; ty++) {
    for (let tx = 0; tx < tiles; tx++) {
      const shift = Math.round((Math.random() - 0.5) * 16);
      aCtx.fillStyle = `rgb(${baseRgb[0] + shift},${baseRgb[1] + shift},${baseRgb[2] + shift})`;
      aCtx.fillRect(tx * step + 4, ty * step + 4, step - 8, step - 8);

      const hShift = Math.round(190 + Math.random() * 40);
      hCtx.fillStyle = `rgb(${hShift},${hShift},${hShift})`;
      hCtx.fillRect(tx * step + 4, ty * step + 4, step - 8, step - 8);

      const rShift = Math.round(115 + Math.random() * 55); // specular puddles vs worn stone
      rCtx.fillStyle = `rgb(${rShift},${rShift},${rShift})`;
      rCtx.fillRect(tx * step + 4, ty * step + 4, step - 8, step - 8);
    }
  }

  // Micro mineral speckles & pitting
  for (let i = 0; i < 2200; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const s = Math.random() > 0.8 ? 3 : 2;
    const bright = Math.random() > 0.5;
    aCtx.fillStyle = bright ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.075)';
    aCtx.fillRect(x, y, s, s);
    hCtx.fillStyle = bright ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.18)';
    hCtx.fillRect(x, y, s, s);
    rCtx.fillStyle = bright ? 'rgba(90,90,90,0.16)' : 'rgba(220,220,220,0.16)';
    rCtx.fillRect(x, y, s, s);
  }

  // Mortar seams & bevels
  const drawSeam = (isVert, pos) => {
    // AO soft darkening around seam
    oCtx.fillStyle = 'rgba(70,70,70,0.55)';
    if (isVert) oCtx.fillRect(pos - 6, 0, 12, size);
    else oCtx.fillRect(0, pos - 6, size, 12);

    // Deep rough mortar groove
    aCtx.fillStyle = `rgb(${mortarRgb[0]},${mortarRgb[1]},${mortarRgb[2]})`;
    hCtx.fillStyle = 'rgb(30,30,30)';
    rCtx.fillStyle = 'rgb(245,245,245)';
    if (isVert) {
      aCtx.fillRect(pos - 3, 0, 6, size);
      hCtx.fillRect(pos - 4, 0, 8, size);
      rCtx.fillRect(pos - 4, 0, 8, size);
    } else {
      aCtx.fillRect(0, pos - 3, size, 6);
      hCtx.fillRect(0, pos - 4, size, 8);
      rCtx.fillRect(0, pos - 4, size, 8);
    }
  };
  for (let i = 0; i <= tiles; i++) {
    drawSeam(true, i * step);
    drawSeam(false, i * step);
  }

  return {
    map: finalizeTexture(albedoC, { isColor: true, repeat }),
    normalMap: heightCanvasToNormalTexture(heightC, 2.8, repeat),
    roughnessMap: finalizeTexture(roughC, { repeat }),
    aoMap: finalizeTexture(aoC, { repeat })
  };
}

/**
 * Generates a tileable PBR texture set for brushed Latverian forged dark steel.
 */
export function createMetalPBRSet(repeat = [2, 2], baseRgb = [56, 66, 82]) {
  const size = 256;
  const albedoC = document.createElement('canvas');
  const heightC = document.createElement('canvas');
  const roughC  = document.createElement('canvas');
  const metalC  = document.createElement('canvas');
  [albedoC, heightC, roughC, metalC].forEach(c => { c.width = size; c.height = size; });

  const aCtx = albedoC.getContext('2d');
  const hCtx = heightC.getContext('2d');
  const rCtx = roughC.getContext('2d');
  const mCtx = metalC.getContext('2d');

  aCtx.fillStyle = `rgb(${baseRgb[0]},${baseRgb[1]},${baseRgb[2]})`;
  aCtx.fillRect(0, 0, size, size);
  hCtx.fillStyle = 'rgb(160,160,160)';
  hCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = 'rgb(78,78,78)'; // crisp metallic reflections ~0.30 roughness
  rCtx.fillRect(0, 0, size, size);
  mCtx.fillStyle = 'rgb(235,235,235)'; // ~0.92 metallic
  mCtx.fillRect(0, 0, size, size);

  // Horizontal brushed steel grain
  for (let i = 0; i < 1600; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const len = 18 + Math.random() * 58;
    const v = Math.random() > 0.5;
    aCtx.fillStyle = v ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.06)';
    aCtx.fillRect(x, y, len, 1);
    hCtx.fillStyle = v ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.14)';
    hCtx.fillRect(x, y, len, 1);
    rCtx.fillStyle = v ? 'rgba(45,45,45,0.22)' : 'rgba(135,135,135,0.22)';
    rCtx.fillRect(x, y, len, 1);
  }

  // Subtle panel seam & rivets
  aCtx.strokeStyle = 'rgba(0,0,0,0.45)';
  aCtx.lineWidth = 3;
  aCtx.strokeRect(2, 2, size - 4, size - 4);
  hCtx.strokeStyle = 'rgb(60,60,60)';
  hCtx.lineWidth = 4;
  hCtx.strokeRect(2, 2, size - 4, size - 4);

  const rivets = [
    [16, 16], [size - 16, 16], [16, size - 16], [size - 16, size - 16],
    [size / 2, 16], [size / 2, size - 16]
  ];
  rivets.forEach(([rx, ry]) => {
    hCtx.fillStyle = 'rgb(245,245,245)';
    hCtx.beginPath(); hCtx.arc(rx, ry, 5, 0, Math.PI * 2); hCtx.fill();
    aCtx.fillStyle = 'rgba(255,255,255,0.18)';
    aCtx.beginPath(); aCtx.arc(rx, ry, 4, 0, Math.PI * 2); aCtx.fill();
    rCtx.fillStyle = 'rgb(52,52,52)';
    rCtx.beginPath(); rCtx.arc(rx, ry, 5, 0, Math.PI * 2); rCtx.fill();
  });

  return {
    map: finalizeTexture(albedoC, { isColor: true, repeat }),
    normalMap: heightCanvasToNormalTexture(heightC, 1.9, repeat),
    roughnessMap: finalizeTexture(roughC, { repeat }),
    metalnessMap: finalizeTexture(metalC, { repeat })
  };
}

/**
 * Micro-detail normal & roughness maps for character surfaces (armor vs arcane silk).
 */
export function createCharacterMicroPBR(kind = 'doom') {
  const size = 256;
  const heightC = document.createElement('canvas');
  const roughC  = document.createElement('canvas');
  heightC.width = roughC.width = size;
  heightC.height = roughC.height = size;
  const hCtx = heightC.getContext('2d');
  const rCtx = roughC.getContext('2d');

  if (kind === 'doom') {
    // Hammered brushed Latverian armor micro-grain
    hCtx.fillStyle = 'rgb(150,150,150)';
    hCtx.fillRect(0, 0, size, size);
    rCtx.fillStyle = 'rgb(88,88,88)';
    rCtx.fillRect(0, 0, size, size);
    for (let i = 0; i < 1800; i++) {
      const x = Math.random() * size;
      const y = Math.random() * size;
      const w = 8 + Math.random() * 24;
      const hi = Math.random() > 0.5;
      hCtx.fillStyle = hi ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.12)';
      hCtx.fillRect(x, y, w, 1.5);
      rCtx.fillStyle = hi ? 'rgba(55,55,55,0.22)' : 'rgba(145,145,145,0.22)';
      rCtx.fillRect(x, y, w, 1.5);
    }
  } else {
    // Fine woven royal silk/brocade pattern for The Empress
    hCtx.fillStyle = 'rgb(130,130,130)';
    hCtx.fillRect(0, 0, size, size);
    rCtx.fillStyle = 'rgb(142,142,142)';
    rCtx.fillRect(0, 0, size, size);
    for (let y = 0; y < size; y += 4) {
      for (let x = 0; x < size; x += 4) {
        const checker = ((x + y) / 4) % 2 === 0;
        hCtx.fillStyle = checker ? 'rgb(185,185,185)' : 'rgb(115,115,115)';
        hCtx.fillRect(x, y, 2, 2);
        rCtx.fillStyle = checker ? 'rgb(118,118,118)' : 'rgb(172,172,172)';
        rCtx.fillRect(x, y, 2, 2);
      }
    }
  }

  return {
    normalMap: heightCanvasToNormalTexture(heightC, kind === 'doom' ? 0.9 : 0.7, [3, 3]),
    roughnessMap: finalizeTexture(roughC, { repeat: [3, 3] })
  };
}

/**
 * Generates a high-contrast procedural twilight citadel IBL environment map via PMREMGenerator.
 * Gives metallic armor and stone realistic moonlight, emerald Doom, and violet Empress reflections.
 */
export function buildCitadelEnvironment(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();

  // Dark moody sky shell
  const skyGeo = new THREE.SphereGeometry(20, 32, 16);
  const skyMat = new THREE.MeshBasicMaterial({ color: 0x0e1426, side: THREE.BackSide });
  envScene.add(new THREE.Mesh(skyGeo, skyMat));

  // Overhead cool moonlight softbox
  const moon = new THREE.Mesh(
    new THREE.PlaneGeometry(14, 14),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 2.4, 3.0), side: THREE.DoubleSide })
  );
  moon.position.set(6, 12, 5);
  moon.lookAt(0, 0, 0);
  envScene.add(moon);

  // Emerald Latverian reflection strip (Doom side)
  const doomPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(14, 8),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0.25, 2.1, 1.05), side: THREE.DoubleSide })
  );
  doomPanel.position.set(-12, 3, -4);
  doomPanel.lookAt(0, 0, 0);
  envScene.add(doomPanel);

  // Violet-gold astral reflection strip (Empress side)
  const empressPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(14, 8),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(1.65, 0.85, 2.35), side: THREE.DoubleSide })
  );
  empressPanel.position.set(12, 3.5, -5);
  empressPanel.lookAt(0, 0, 0);
  envScene.add(empressPanel);

  // Subtle warm gold horizon bounce
  const goldStrip = new THREE.Mesh(
    new THREE.PlaneGeometry(18, 3.5),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(1.3, 1.05, 0.65), side: THREE.DoubleSide })
  );
  goldStrip.position.set(0, 1.5, 13);
  goldStrip.lookAt(0, 0, 0);
  envScene.add(goldStrip);

  // Dark slate ground bounce
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(40, 40),
    new THREE.MeshBasicMaterial({ color: 0x162229, side: THREE.DoubleSide })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -4;
  envScene.add(ground);

  const rt = pmrem.fromScene(envScene, 0.035);
  pmrem.dispose();
  return rt.texture;
}

// ---------- Per-Material Procedural PBR Texture Atlas ----------

function _cachedSet(cache, key, factory) {
  if (!cache[key]) cache[key] = factory();
  return cache[key];
}

function createChainmailPBR(repeat = [4, 4]) {
  const size = 256;
  const aC = document.createElement('canvas');
  const hC = document.createElement('canvas');
  const rC = document.createElement('canvas');
  [aC, hC, rC].forEach(c => { c.width = c.height = size; });
  const a = aC.getContext('2d'), h = hC.getContext('2d'), r = rC.getContext('2d');
  a.fillStyle = '#1b2029'; a.fillRect(0, 0, size, size);
  h.fillStyle = 'rgb(20,20,20)'; h.fillRect(0, 0, size, size);
  r.fillStyle = 'rgb(210,210,210)'; r.fillRect(0, 0, size, size);

  const step = 16;
  for (let row = -1; row < size / step + 2; row++) {
    for (let col = -1; col < size / step + 2; col++) {
      const cx = col * step + (row % 2 === 0 ? 0 : step / 2);
      const cy = row * (step * 0.72);
      a.strokeStyle = '#9aa6b8'; a.lineWidth = 3.6;
      a.beginPath(); a.arc(cx, cy, 6.2, 0, Math.PI * 2); a.stroke();
      h.strokeStyle = 'rgb(235,235,235)'; h.lineWidth = 4.0;
      h.beginPath(); h.arc(cx, cy, 6.2, 0, Math.PI * 2); h.stroke();
      r.strokeStyle = 'rgb(65,65,65)'; r.lineWidth = 3.6;
      r.beginPath(); r.arc(cx, cy, 6.2, 0, Math.PI * 2); r.stroke();
    }
  }
  return {
    map: finalizeTexture(aC, { isColor: true, repeat }),
    normalMap: heightCanvasToNormalTexture(hC, 3.0, repeat),
    roughnessMap: finalizeTexture(rC, { repeat })
  };
}

function createWovenFabricPBR(baseHex, accentHex, repeat = [3, 3], weave = 6) {
  const size = 256;
  const aC = document.createElement('canvas');
  const hC = document.createElement('canvas');
  const rC = document.createElement('canvas');
  [aC, hC, rC].forEach(c => { c.width = c.height = size; });
  const a = aC.getContext('2d'), h = hC.getContext('2d'), r = rC.getContext('2d');
  a.fillStyle = baseHex; a.fillRect(0, 0, size, size);
  h.fillStyle = 'rgb(120,120,120)'; h.fillRect(0, 0, size, size);
  r.fillStyle = 'rgb(195,195,195)'; r.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y += weave) {
    for (let x = 0; x < size; x += weave) {
      const over = ((x / weave) + (y / weave)) % 2 === 0;
      a.fillStyle = over ? accentHex : baseHex;
      a.globalAlpha = over ? 0.24 : 0.14;
      a.fillRect(x, y, weave - 1, weave - 1);
      a.globalAlpha = 1;
      h.fillStyle = over ? 'rgb(205,205,205)' : 'rgb(85,85,85)';
      h.fillRect(x, y, weave - 1, weave - 1);
      r.fillStyle = over ? 'rgb(172,172,172)' : 'rgb(225,225,225)';
      r.fillRect(x, y, weave - 1, weave - 1);
    }
  }
  // Subtle organic wear
  for (let i = 0; i < 1200; i++) {
    const x = Math.random() * size, y = Math.random() * size;
    a.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.05)';
    a.fillRect(x, y, 2, 2);
  }
  return {
    map: finalizeTexture(aC, { isColor: true, repeat }),
    normalMap: heightCanvasToNormalTexture(hC, 1.35, repeat),
    roughnessMap: finalizeTexture(rC, { repeat })
  };
}

function createLeatherPBR(baseHex, repeat = [2, 2]) {
  const size = 256;
  const aC = document.createElement('canvas');
  const hC = document.createElement('canvas');
  const rC = document.createElement('canvas');
  [aC, hC, rC].forEach(c => { c.width = c.height = size; });
  const a = aC.getContext('2d'), h = hC.getContext('2d'), r = rC.getContext('2d');
  a.fillStyle = baseHex; a.fillRect(0, 0, size, size);
  h.fillStyle = 'rgb(140,140,140)'; h.fillRect(0, 0, size, size);
  r.fillStyle = 'rgb(142,142,142)'; r.fillRect(0, 0, size, size);

  // Pebbled leather grain
  for (let i = 0; i < 950; i++) {
    const x = Math.random() * size, y = Math.random() * size, rad = 2 + Math.random() * 4;
    a.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.08)';
    a.beginPath(); a.arc(x, y, rad, 0, Math.PI * 2); a.fill();
    h.fillStyle = Math.random() > 0.4 ? 'rgba(220,220,220,0.28)' : 'rgba(65,65,65,0.28)';
    h.beginPath(); h.arc(x, y, rad, 0, Math.PI * 2); h.fill();
    r.fillStyle = Math.random() > 0.5 ? 'rgba(110,110,110,0.25)' : 'rgba(180,180,180,0.25)';
    r.beginPath(); r.arc(x, y, rad, 0, Math.PI * 2); r.fill();
  }
  return {
    map: finalizeTexture(aC, { isColor: true, repeat }),
    normalMap: heightCanvasToNormalTexture(hC, 1.5, repeat),
    roughnessMap: finalizeTexture(rC, { repeat })
  };
}

function createHairOrFurPBR(baseHex, highlightHex, repeat = [2, 2], dense = false) {
  const size = 256;
  const aC = document.createElement('canvas');
  const hC = document.createElement('canvas');
  const rC = document.createElement('canvas');
  [aC, hC, rC].forEach(c => { c.width = c.height = size; });
  const a = aC.getContext('2d'), h = hC.getContext('2d'), r = rC.getContext('2d');
  a.fillStyle = baseHex; a.fillRect(0, 0, size, size);
  h.fillStyle = 'rgb(110,110,110)'; h.fillRect(0, 0, size, size);
  r.fillStyle = dense ? 'rgb(205,205,205)' : 'rgb(108,108,108)'; r.fillRect(0, 0, size, size);

  const count = dense ? 2200 : 1100;
  for (let i = 0; i < count; i++) {
    const x = Math.random() * size;
    const w = 1 + Math.random() * 1.6;
    const hi = Math.random() > 0.55;
    a.fillStyle = hi ? highlightHex : 'rgba(0,0,0,0.18)';
    a.globalAlpha = hi ? 0.32 : 0.25;
    a.fillRect(x, 0, w, size);
    a.globalAlpha = 1;
    h.fillStyle = hi ? 'rgb(225,225,225)' : 'rgb(70,70,70)';
    h.fillRect(x, 0, w, size);
    r.fillStyle = hi ? 'rgb(88,88,88)' : 'rgb(175,175,175)';
    r.fillRect(x, 0, w, size);
  }
  return {
    map: finalizeTexture(aC, { isColor: true, repeat }),
    normalMap: heightCanvasToNormalTexture(hC, dense ? 1.8 : 1.15, repeat),
    roughnessMap: finalizeTexture(rC, { repeat })
  };
}

/**
 * Builds a rich MeshPhysicalMaterial tailored to the exact FBX material name
 * so untextured Doom & Empress FBX files look genuinely PBR-textured.
 */
export function buildCharacterMaterialByName(matName, charId, cache = {}, lite = false) {
  const n = (matName || '').toLowerCase();
  const side = THREE.DoubleSide;
  const makeMat = (physProps) => {
    if (!lite) return new THREE.MeshPhysicalMaterial(physProps);
    const { clearcoat, clearcoatRoughness, sheen, sheenRoughness, sheenColor, ...stdProps } = physProps;
    return new THREE.MeshStandardMaterial(stdProps);
  };

  // --- Shared eye/mouth parts ---
  if (n.includes('sclera')) return makeMat({ color: 0xf4f1ec, roughness: 0.14, clearcoat: 0.9, clearcoatRoughness: 0.08, side });
  if (n.includes('pupil') || n.includes('lash')) return new THREE.MeshStandardMaterial({ color: 0x111318, roughness: 0.3, metalness: 0.1, side });
  if (n.includes('iris')) return makeMat({ color: charId === 'doom' ? 0x26d97e : 0x8a4fff, emissive: charId === 'doom' ? 0x10a85b : 0x5c20cc, emissiveIntensity: 0.65, roughness: 0.12, clearcoat: 1.0, side });
  if (n.includes('teeth')) return new THREE.MeshStandardMaterial({ color: 0xeee8dc, roughness: 0.25, side });
  if (n.includes('tongue') || n.includes('mouthcavity')) return new THREE.MeshStandardMaterial({ color: 0x6e2330, roughness: 0.55, side });

  // --- Doctor Doom Materials ---
  if (charId === 'doom') {
    if (n.includes('mysticflamecore')) {
      return new THREE.MeshStandardMaterial({ color: 0xc8ffe0, emissive: 0x7effb8, emissiveIntensity: 2.8, roughness: 0.1, side });
    }
    if (n.includes('mysticflame')) {
      return new THREE.MeshStandardMaterial({ color: 0x27f584, emissive: 0x18e06f, emissiveIntensity: 2.1, roughness: 0.15, transparent: true, opacity: 0.88, side });
    }
    if (n.includes('chainmail')) {
      const s = _cachedSet(cache, 'chainmail', () => createChainmailPBR([5, 5]));
      return makeMat({ ...s, metalness: 0.92, roughness: 0.72, envMapIntensity: 1.5, side });
    }
    if (n.includes('doomsilverdark') || n.includes('forgediron') || n.includes('ironcrevice')) {
      const s = _cachedSet(cache, 'doomDarkIron', () => createMetalPBRSet([2, 2], n.includes('crevice') ? [36, 42, 50] : [86, 94, 106]));
      return makeMat({ ...s, metalness: 0.95, roughness: 0.85, clearcoat: 0.35, clearcoatRoughness: 0.22, envMapIntensity: 1.55, side });
    }
    if (n.includes('doomsilver') || n.includes('silverclasp')) {
      const s = _cachedSet(cache, 'doomSilver', () => createMetalPBRSet([2, 2], [182, 192, 206]));
      return makeMat({ ...s, metalness: 0.96, roughness: 0.72, clearcoat: 0.45, clearcoatRoughness: 0.16, envMapIntensity: 1.75, side });
    }
    if (n.includes('doomembossedgreen') || n.includes('wovenhoodgreen') || n.includes('doompants')) {
      const key = n.includes('hood') ? 'doomHood' : (n.includes('pants') ? 'doomPants' : 'doomTunic');
      const base = n.includes('pants') ? '#133a27' : '#175434';
      const acc  = n.includes('hood') ? '#2c8a56' : '#35a664';
      const s = _cachedSet(cache, key, () => createWovenFabricPBR(base, acc, [3, 3], 6));
      return makeMat({ ...s, metalness: 0.08, roughness: 0.92, sheen: 0.65, sheenRoughness: 0.5, sheenColor: new THREE.Color(0x3ad97e), envMapIntensity: 0.85, side });
    }
    if (n.includes('blackleather')) {
      const s = _cachedSet(cache, 'doomLeather', () => createLeatherPBR('#1d1e24', [2, 2]));
      return makeMat({ ...s, metalness: 0.12, roughness: 0.88, clearcoat: 0.25, clearcoatRoughness: 0.42, envMapIntensity: 1.0, side });
    }
    if (n.includes('armbandage')) {
      const s = _cachedSet(cache, 'bandage', () => createWovenFabricPBR('#cfc6b2', '#9e927c', [4, 4], 4));
      return new THREE.MeshStandardMaterial({ ...s, metalness: 0.0, roughness: 0.95, side });
    }
    if (n.includes('doomskin')) {
      return makeMat({ color: n.includes('shadow') ? 0x5c473f : 0x8f6b58, roughness: 0.62, metalness: 0.0, sheen: 0.2, sheenColor: new THREE.Color(0xc99c85), side });
    }
  }

  // --- Empress (Sorceress) Materials ---
  if (charId === 'empress') {
    if (n.includes('antiquebrass')) {
      const s = _cachedSet(cache, 'brass', () => createMetalPBRSet([2, 2], [198, 160, 88]));
      return makeMat({ ...s, metalness: 0.94, roughness: 0.78, clearcoat: 0.4, clearcoatRoughness: 0.2, envMapIntensity: 1.65, side });
    }
    if (n.includes('rubygem')) {
      return makeMat({ color: 0xe6194b, emissive: 0x990026, emissiveIntensity: 0.7, roughness: 0.08, metalness: 0.15, clearcoat: 1.0, clearcoatRoughness: 0.05, envMapIntensity: 1.8, side });
    }
    if (n.includes('potionglass')) {
      return makeMat({ color: 0xe8f4ff, roughness: 0.08, metalness: 0.05, transparent: true, opacity: 0.42, clearcoat: 1.0, envMapIntensity: 1.8, side });
    }
    if (n.includes('potionliquid')) {
      return new THREE.MeshStandardMaterial({ color: 0xff2a6d, emissive: 0xd9044d, emissiveIntensity: 1.8, roughness: 0.12, side });
    }
    if (n.includes('crimsonsmoke') || n.includes('scarletvein')) {
      return new THREE.MeshStandardMaterial({ color: 0xe040fb, emissive: n.includes('vein') ? 0xff2e88 : 0x9d29ff, emissiveIntensity: 1.9, roughness: 0.2, transparent: true, opacity: n.includes('smoke') ? 0.72 : 0.95, side });
    }
    if (n.includes('burgundycloak') || n.includes('crimsonberet')) {
      const key = n.includes('beret') ? 'beret' : 'burgundy';
      const base = n.includes('beret') ? '#7a1932' : '#5e1428';
      const s = _cachedSet(cache, key, () => createWovenFabricPBR(base, '#b53a5a', [3, 3], 6));
      return makeMat({ ...s, metalness: 0.06, roughness: 0.9, sheen: 0.85, sheenRoughness: 0.38, sheenColor: new THREE.Color(0xe36b8c), envMapIntensity: 0.9, side });
    }
    if (n.includes('creamwool') || n.includes('creamknit')) {
      const key = n.includes('knit') ? 'creamKnit' : 'creamWool';
      const s = _cachedSet(cache, key, () => createWovenFabricPBR('#e6dcc8', '#c8b89b', [4, 4], n.includes('knit') ? 4 : 6));
      return makeMat({ ...s, metalness: 0.0, roughness: 0.96, sheen: 0.55, sheenRoughness: 0.65, sheenColor: new THREE.Color(0xfff4de), side });
    }
    if (n.includes('embroideredtrim')) {
      const s = _cachedSet(cache, 'goldTrim', () => createWovenFabricPBR('#b88b3a', '#ffe299', [4, 4], 4));
      return makeMat({ ...s, metalness: 0.72, roughness: 0.55, clearcoat: 0.25, envMapIntensity: 1.4, side });
    }
    if (n.includes('fluffyfur') || n.includes('furstrands')) {
      const s = _cachedSet(cache, 'fur', () => createHairOrFurPBR('#d8cfc4', '#fff7eb', [3, 3], true));
      return makeMat({ ...s, metalness: 0.0, roughness: 0.98, sheen: 0.7, sheenRoughness: 0.7, sheenColor: new THREE.Color(0xffffff), side });
    }
    if (n.includes('hair')) {
      const s = _cachedSet(cache, 'hair', () => createHairOrFurPBR('#1d1522', '#6a4a7a', [3, 3], false));
      return makeMat({ ...s, metalness: 0.12, roughness: 0.68, sheen: 0.85, sheenRoughness: 0.28, sheenColor: new THREE.Color(0xc792ea), envMapIntensity: 1.15, side });
    }
    if (n.includes('brownsuede') || n.includes('warmleather') || n.includes('grimoirecover')) {
      const base = n.includes('grimoire') ? '#3d1f26' : (n.includes('suede') ? '#593b2a' : '#4a2c1d');
      const s = _cachedSet(cache, base, () => createLeatherPBR(base, [2, 2]));
      return makeMat({ ...s, metalness: 0.05, roughness: 0.9, clearcoat: n.includes('suede') ? 0.0 : 0.22, envMapIntensity: 0.9, side });
    }
    if (n.includes('oldpages')) {
      const s = _cachedSet(cache, 'pages', () => createWovenFabricPBR('#ded0ad', '#b8a278', [2, 2], 4));
      return new THREE.MeshStandardMaterial({ ...s, roughness: 0.92, metalness: 0.0, side });
    }
    if (n.includes('sheertights')) {
      return makeMat({ color: 0x2a2030, roughness: 0.58, metalness: 0.05, sheen: 0.65, sheenColor: new THREE.Color(0x9b72b5), side });
    }
    if (n.includes('humanskin')) {
      return makeMat({ color: 0xe6bfa6, roughness: 0.54, metalness: 0.0, sheen: 0.28, sheenRoughness: 0.55, sheenColor: new THREE.Color(0xffd6c2), side });
    }
  }

  // --- Iron Man (Mark LXXXV Sculta GLB) Materials ---
  if (charId === 'iron_man') {
    if (n.includes('iron_arc_cyan') || n.includes('iron_eye_glow')) {
      return new THREE.MeshStandardMaterial({
        color: 0xbef8ff,
        emissive: 0x38e8ff,
        emissiveIntensity: n.includes('eye') ? 3.0 : 2.6,
        roughness: 0.1,
        metalness: 0.1,
        side
      });
    }
    const micro = _cachedSet(cache, 'ironMicro', () => createCharacterMicroPBR('doom'));
    if (n.includes('iron_gold')) {
      return makeMat({
        color: 0xf0bc38,
        normalMap: micro.normalMap,
        normalScale: new THREE.Vector2(0.28, 0.28),
        metalness: 0.95,
        roughness: 0.19,
        clearcoat: 0.92,
        clearcoatRoughness: 0.10,
        envMapIntensity: 1.85,
        side
      });
    }
    if (n.includes('iron_silver')) {
      return makeMat({
        color: 0xc8d2de,
        metalness: 0.96,
        roughness: 0.16,
        clearcoat: 0.75,
        clearcoatRoughness: 0.08,
        envMapIntensity: 1.9,
        side
      });
    }
    if (n.includes('iron_dark_frame')) {
      return makeMat({
        color: 0x222731,
        metalness: 0.86,
        roughness: 0.40,
        envMapIntensity: 1.35,
        side
      });
    }
    // iron_crimson + fallback
    return makeMat({
      color: 0xc8151b,
      normalMap: micro.normalMap,
      normalScale: new THREE.Vector2(0.25, 0.25),
      metalness: 0.92,
      roughness: 0.22,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
      envMapIntensity: 1.85,
      side
    });
  }

  // Fallback by character theme
  const isDoom = charId === 'doom';
  const fallback = _cachedSet(cache, isDoom ? 'doomSilver' : 'burgundy', () =>
    isDoom ? createMetalPBRSet([2, 2], [140, 152, 166]) : createWovenFabricPBR('#5e1428', '#b53a5a', [3, 3], 6)
  );
  return makeMat({
    ...fallback,
    metalness: isDoom ? 0.85 : 0.12,
    roughness: isDoom ? 0.72 : 0.88,
    envMapIntensity: isDoom ? 1.45 : 1.0,
    side
  });
}
