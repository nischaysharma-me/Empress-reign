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

function _finalizeAO(canvas, repeat = [1, 1]) {
  const tex = finalizeTexture(canvas, { repeat });
  tex.channel = 0;
  return tex;
}

/**
 * 512x512 Machined Brushed Nano-Titanium Armor (Iron Man, Iron Gorgon, Frost Mantis Alloy)
 * Includes brushed grain, recessed panel seams, hex micro-weave, rivets, edge bevels, and AO.
 */
function createNanoArmorPBR(baseRgb, seamRgb, hiRgb, repeat = [2, 2], hexWeave = true) {
  const size = 512;
  const aC = document.createElement('canvas');
  const hC = document.createElement('canvas');
  const rC = document.createElement('canvas');
  const oC = document.createElement('canvas');
  [aC, hC, rC, oC].forEach(c => { c.width = c.height = size; });
  const a = aC.getContext('2d'), h = hC.getContext('2d'), r = rC.getContext('2d'), o = oC.getContext('2d');

  a.fillStyle = `rgb(${baseRgb[0]},${baseRgb[1]},${baseRgb[2]})`; a.fillRect(0, 0, size, size);
  h.fillStyle = 'rgb(168,168,168)'; h.fillRect(0, 0, size, size);
  r.fillStyle = 'rgb(64,64,64)'; r.fillRect(0, 0, size, size); // ~0.25 brushed metal target roughness
  o.fillStyle = 'rgb(248,248,248)'; o.fillRect(0, 0, size, size);

  // Subtle tonal panel patches
  const panels = 2;
  const step = size / panels;
  for (let py = 0; py < panels; py++) {
    for (let px = 0; px < panels; px++) {
      const sh = (px + py) % 2 === 0 ? 8 : -7;
      a.fillStyle = `rgb(${Math.min(255, Math.max(0, baseRgb[0] + sh))},${Math.min(255, Math.max(0, baseRgb[1] + sh))},${Math.min(255, Math.max(0, baseRgb[2] + sh))})`;
      a.fillRect(px * step + 6, py * step + 6, step - 12, step - 12);
      const rv = 54 + ((px * 2 + py) * 7) % 26;
      r.fillStyle = `rgb(${rv},${rv},${rv})`;
      r.fillRect(px * step + 6, py * step + 6, step - 12, step - 12);
    }
  }

  // Fine horizontal & diagonal brushed titanium grain
  for (let i = 0; i < 4200; i++) {
    const x = Math.random() * size, y = Math.random() * size, len = 18 + Math.random() * 88;
    const hi = Math.random() > 0.5;
    a.fillStyle = hi ? `rgba(${hiRgb[0]},${hiRgb[1]},${hiRgb[2]},0.06)` : 'rgba(0,0,0,0.065)';
    a.fillRect(x, y, len, 1.3);
    h.fillStyle = hi ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.14)';
    h.fillRect(x, y, len, 1.2);
    r.fillStyle = hi ? 'rgba(34,34,34,0.28)' : 'rgba(118,118,118,0.25)';
    r.fillRect(x, y, len, 1.3);
  }

  // Subtle Stark-tech micro hex nano-weave
  if (hexWeave) {
    a.strokeStyle = 'rgba(0,0,0,0.09)'; a.lineWidth = 1.0;
    h.strokeStyle = 'rgba(120,120,120,0.35)'; h.lineWidth = 1.2;
    const hr = 14, dx = hr * 1.5, dy = hr * Math.sqrt(3);
    for (let row = -1; row < size / dy + 2; row++) {
      for (let col = -1; col < size / dx + 2; col++) {
        const cx = col * dx, cy = row * dy + (col % 2 === 0 ? 0 : dy * 0.5);
        for (const ctx of [a, h]) {
          ctx.beginPath();
          for (let k = 0; k < 6; k++) {
            const ang = (Math.PI / 3) * k;
            const px = cx + Math.cos(ang) * hr, py = cy + Math.sin(ang) * hr;
            if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
          }
          ctx.closePath(); ctx.stroke();
        }
      }
    }
  }

  // Crisp recessed armor panel seams + AO darkening + beveled specular edge highlights
  const drawSeam = (vert, pos) => {
    o.fillStyle = 'rgba(88,88,88,0.68)';
    if (vert) o.fillRect(pos - 9, 0, 18, size); else o.fillRect(0, pos - 9, size, 18);
    a.fillStyle = `rgb(${seamRgb[0]},${seamRgb[1]},${seamRgb[2]})`;
    h.fillStyle = 'rgb(30,30,30)';
    r.fillStyle = 'rgb(168,168,168)';
    if (vert) {
      a.fillRect(pos - 2.5, 0, 5, size); h.fillRect(pos - 3, 0, 6, size); r.fillRect(pos - 3, 0, 6, size);
      a.fillStyle = `rgba(${hiRgb[0]},${hiRgb[1]},${hiRgb[2]},0.20)`;
      a.fillRect(pos + 3, 0, 2, size);
      h.fillStyle = 'rgb(232,232,232)'; h.fillRect(pos + 3, 0, 2.5, size);
    } else {
      a.fillRect(0, pos - 2.5, size, 5); h.fillRect(0, pos - 3, size, 6); r.fillRect(0, pos - 3, size, 6);
      a.fillStyle = `rgba(${hiRgb[0]},${hiRgb[1]},${hiRgb[2]},0.20)`;
      a.fillRect(0, pos + 3, size, 2);
      h.fillStyle = 'rgb(232,232,232)'; h.fillRect(0, pos + 3, size, 2.5);
    }
  };
  drawSeam(true, 0); drawSeam(true, step);
  drawSeam(false, 0); drawSeam(false, step);

  // Machined corner fasteners / micro rivets
  for (let py = 0; py < panels; py++) {
    for (let px = 0; px < panels; px++) {
      const bx = px * step, by = py * step;
      for (const [ox, oy] of [[18, 18], [step - 18, 18], [18, step - 18], [step - 18, step - 18]]) {
        a.fillStyle = 'rgba(0,0,0,0.45)'; a.beginPath(); a.arc(bx + ox, by + oy, 5.5, 0, Math.PI * 2); a.fill();
        a.fillStyle = `rgba(${hiRgb[0]},${hiRgb[1]},${hiRgb[2]},0.55)`; a.beginPath(); a.arc(bx + ox, by + oy, 3.6, 0, Math.PI * 2); a.fill();
        h.fillStyle = 'rgb(245,245,245)'; h.beginPath(); h.arc(bx + ox, by + oy, 4.5, 0, Math.PI * 2); h.fill();
        r.fillStyle = 'rgb(42,42,42)'; r.beginPath(); r.arc(bx + ox, by + oy, 4.5, 0, Math.PI * 2); r.fill();
      }
    }
  }

  return {
    map: finalizeTexture(aC, { isColor: true, repeat }),
    normalMap: heightCanvasToNormalTexture(hC, 2.1, repeat),
    roughnessMap: finalizeTexture(rC, { repeat }),
    aoMap: _finalizeAO(oC, repeat)
  };
}

/**
 * 512x512 Engraved Antique Bronze / Gold Filigree Metal (Rune Chimera armor & trim)
 */
function createEngravedBronzePBR(baseRgb, hiRgb, patinaRgb, repeat = [2, 2]) {
  const size = 512;
  const aC = document.createElement('canvas');
  const hC = document.createElement('canvas');
  const rC = document.createElement('canvas');
  const oC = document.createElement('canvas');
  [aC, hC, rC, oC].forEach(c => { c.width = c.height = size; });
  const a = aC.getContext('2d'), h = hC.getContext('2d'), r = rC.getContext('2d'), o = oC.getContext('2d');

  a.fillStyle = `rgb(${baseRgb[0]},${baseRgb[1]},${baseRgb[2]})`; a.fillRect(0, 0, size, size);
  h.fillStyle = 'rgb(155,155,155)'; h.fillRect(0, 0, size, size);
  r.fillStyle = 'rgb(84,84,84)'; r.fillRect(0, 0, size, size); // ~0.33 target roughness
  o.fillStyle = 'rgb(240,240,240)'; o.fillRect(0, 0, size, size);

  // Hammered dimples & battle wear
  for (let i = 0; i < 1600; i++) {
    const x = Math.random() * size, y = Math.random() * size, rad = 3 + Math.random() * 10;
    const hi = Math.random() > 0.48;
    a.fillStyle = hi ? `rgba(${hiRgb[0]},${hiRgb[1]},${hiRgb[2]},0.08)` : `rgba(${patinaRgb[0]},${patinaRgb[1]},${patinaRgb[2]},0.10)`;
    a.beginPath(); a.arc(x, y, rad, 0, Math.PI * 2); a.fill();
    h.fillStyle = hi ? 'rgba(218,218,218,0.22)' : 'rgba(92,92,92,0.22)';
    h.beginPath(); h.arc(x, y, rad, 0, Math.PI * 2); h.fill();
    r.fillStyle = hi ? 'rgba(54,54,54,0.25)' : 'rgba(135,135,135,0.25)';
    r.beginPath(); r.arc(x, y, rad, 0, Math.PI * 2); r.fill();
  }
  // Ornate engraved horizontal filigree bands
  for (const by of [64, 256, 448]) {
    a.strokeStyle = `rgba(${hiRgb[0]},${hiRgb[1]},${hiRgb[2]},0.45)`; a.lineWidth = 4;
    h.strokeStyle = 'rgb(240,240,240)'; h.lineWidth = 5;
    r.strokeStyle = 'rgb(48,48,48)'; r.lineWidth = 5;
    o.strokeStyle = 'rgba(110,110,110,0.5)'; o.lineWidth = 10;
    for (const ctx of [a, h, r, o]) {
      ctx.beginPath(); ctx.moveTo(0, by); ctx.lineTo(size, by); ctx.stroke();
    }
    for (let x = 24; x < size; x += 48) {
      for (const ctx of [a, h, r]) {
        ctx.beginPath();
        ctx.moveTo(x, by - 16); ctx.lineTo(x + 14, by); ctx.lineTo(x, by + 16); ctx.lineTo(x - 14, by); ctx.closePath();
        ctx.stroke();
      }
    }
  }
  return {
    map: finalizeTexture(aC, { isColor: true, repeat }),
    normalMap: heightCanvasToNormalTexture(hC, 2.4, repeat),
    roughnessMap: finalizeTexture(rC, { repeat }),
    aoMap: _finalizeAO(oC, repeat)
  };
}

/**
 * 512x512 Beveled Overlapping Hex Scales + Crevice AO (Void Serpent, Astral Stalker Chitin)
 */
function createHexScalePBR(baseHex, seamHex, repeat = [3, 3]) {
  const size = 512;
  const aC = document.createElement('canvas');
  const hC = document.createElement('canvas');
  const rC = document.createElement('canvas');
  const oC = document.createElement('canvas');
  [aC, hC, rC, oC].forEach(c => { c.width = c.height = size; });
  const a = aC.getContext('2d'), h = hC.getContext('2d'), r = rC.getContext('2d'), o = oC.getContext('2d');
  a.fillStyle = seamHex; a.fillRect(0, 0, size, size);
  h.fillStyle = 'rgb(20,20,20)'; h.fillRect(0, 0, size, size);
  r.fillStyle = 'rgb(225,225,225)'; r.fillRect(0, 0, size, size); // rough dark seams
  o.fillStyle = 'rgb(75,75,75)'; o.fillRect(0, 0, size, size);

  const rad = 26, dx = rad * 1.5, dy = rad * Math.sqrt(3);
  const drawHex = (ctx, cx, cy, rr) => {
    ctx.beginPath();
    for (let k = 0; k < 6; k++) {
      const ang = (Math.PI / 3) * k;
      const px = cx + Math.cos(ang) * rr, py = cy + Math.sin(ang) * rr;
      if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath(); ctx.fill();
  };
  for (let row = -1; row < size / dy + 2; row++) {
    for (let col = -1; col < size / dx + 2; col++) {
      const cx = col * dx, cy = row * dy + (col % 2 === 0 ? 0 : dy * 0.5);
      o.fillStyle = 'rgb(245,245,245)'; drawHex(o, cx, cy, rad - 3.5);
      a.fillStyle = baseHex; drawHex(a, cx, cy, rad - 3.0);
      a.fillStyle = 'rgba(255,255,255,0.09)'; drawHex(a, cx, cy - 2, rad - 8.5);
      h.fillStyle = 'rgb(195,195,195)'; drawHex(h, cx, cy, rad - 3.0);
      h.fillStyle = 'rgb(250,250,250)'; drawHex(h, cx, cy, rad - 9.0);
      r.fillStyle = 'rgb(68,68,68)'; drawHex(r, cx, cy, rad - 3.0); // glossy dome ~0.27
    }
  }
  return {
    map: finalizeTexture(aC, { isColor: true, repeat }),
    normalMap: heightCanvasToNormalTexture(hC, 3.1, repeat),
    roughnessMap: finalizeTexture(rC, { repeat }),
    aoMap: _finalizeAO(oC, repeat)
  };
}

/**
 * 512x512 Multi-Octave Volcanic Basalt + Glowing Tectonic Cracks + Deep AO
 */
function createBasaltPBR(baseHex, crackHex, repeat = [2, 2]) {
  const size = 512;
  const aC = document.createElement('canvas');
  const hC = document.createElement('canvas');
  const rC = document.createElement('canvas');
  const oC = document.createElement('canvas');
  [aC, hC, rC, oC].forEach(c => { c.width = c.height = size; });
  const a = aC.getContext('2d'), h = hC.getContext('2d'), r = rC.getContext('2d'), o = oC.getContext('2d');
  a.fillStyle = baseHex; a.fillRect(0, 0, size, size);
  h.fillStyle = 'rgb(165,165,165)'; h.fillRect(0, 0, size, size);
  r.fillStyle = 'rgb(220,220,220)'; r.fillRect(0, 0, size, size); // matte volcanic stone ~0.86
  o.fillStyle = 'rgb(235,235,235)'; o.fillRect(0, 0, size, size);

  // Coarse rock strata + fine pits
  for (let i = 0; i < 3200; i++) {
    const x = Math.random() * size, y = Math.random() * size, rad = 2 + Math.random() * 10;
    const hi = Math.random() > 0.54;
    a.fillStyle = hi ? 'rgba(255,255,255,0.055)' : 'rgba(0,0,0,0.14)';
    a.beginPath(); a.arc(x, y, rad, 0, Math.PI * 2); a.fill();
    h.fillStyle = hi ? 'rgba(238,238,238,0.34)' : 'rgba(35,35,35,0.40)';
    h.beginPath(); h.arc(x, y, rad, 0, Math.PI * 2); h.fill();
    r.fillStyle = hi ? 'rgba(170,170,170,0.22)' : 'rgba(248,248,248,0.28)';
    r.beginPath(); r.arc(x, y, rad, 0, Math.PI * 2); r.fill();
    if (!hi && rad > 5) {
      o.fillStyle = 'rgba(120,120,120,0.28)';
      o.beginPath(); o.arc(x, y, rad * 0.85, 0, Math.PI * 2); o.fill();
    }
  }
  // Jagged volcanic magma fissures with AO trench + glossy molten core
  for (let c = 0; c < 18; c++) {
    let px = Math.random() * size, py = Math.random() * size;
    const pts = [[px, py]];
    for (let s = 0; s < 6; s++) {
      px += (Math.random() - 0.5) * 86;
      py += (Math.random() - 0.5) * 86;
      pts.push([px, py]);
    }
    const strokePts = (ctx, color, width) => {
      ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
      for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k][0], pts[k][1]);
      ctx.stroke();
    };
    strokePts(o, 'rgba(55,55,55,0.75)', 12);
    strokePts(h, 'rgb(15,15,15)', 6);
    strokePts(r, 'rgb(75,75,75)', 5);
    strokePts(a, crackHex, 3.6);
  }
  return {
    map: finalizeTexture(aC, { isColor: true, repeat }),
    normalMap: heightCanvasToNormalTexture(hC, 3.4, repeat),
    roughnessMap: finalizeTexture(rC, { repeat }),
    aoMap: _finalizeAO(oC, repeat)
  };
}

/**
 * 512x512 Sharp Faceted Crystal with Internal Refraction Ridges
 */
function createCrystalPBR(baseHex, hiHex, repeat = [2, 2]) {
  const size = 512;
  const aC = document.createElement('canvas');
  const hC = document.createElement('canvas');
  const rC = document.createElement('canvas');
  const oC = document.createElement('canvas');
  [aC, hC, rC, oC].forEach(c => { c.width = c.height = size; });
  const a = aC.getContext('2d'), h = hC.getContext('2d'), r = rC.getContext('2d'), o = oC.getContext('2d');
  a.fillStyle = baseHex; a.fillRect(0, 0, size, size);
  h.fillStyle = 'rgb(138,138,138)'; h.fillRect(0, 0, size, size);
  r.fillStyle = 'rgb(42,42,42)'; r.fillRect(0, 0, size, size); // mirror crystal ~0.16
  o.fillStyle = 'rgb(240,240,240)'; o.fillRect(0, 0, size, size);

  for (let i = 0; i < 95; i++) {
    const cx = Math.random() * size, cy = Math.random() * size, rad = 26 + Math.random() * 88;
    const hi = Math.random() > 0.44;
    a.fillStyle = hi ? hiHex : baseHex; a.globalAlpha = hi ? 0.34 : 0.25;
    h.fillStyle = hi ? 'rgb(245,245,245)' : 'rgb(65,65,65)';
    r.fillStyle = hi ? 'rgb(22,22,22)' : 'rgb(88,88,88)';
    for (const ctx of [a, h, r]) {
      ctx.beginPath();
      ctx.moveTo(cx, cy - rad);
      ctx.lineTo(cx + rad * 0.72, cy + rad * 0.24);
      ctx.lineTo(cx - rad * 0.68, cy + rad * 0.85);
      ctx.closePath(); ctx.fill();
    }
    a.globalAlpha = 1;
    a.strokeStyle = 'rgba(255,255,255,0.22)'; a.lineWidth = 1.6; a.stroke();
  }
  return {
    map: finalizeTexture(aC, { isColor: true, repeat }),
    normalMap: heightCanvasToNormalTexture(hC, 2.7, repeat),
    roughnessMap: finalizeTexture(rC, { repeat }),
    aoMap: _finalizeAO(oC, repeat)
  };
}

/**
 * 512x512 Woven Royal/Battle Cloak with Ornate Embroidered Border Trim on UV [0..1]
 */
function createEmbroideredClothPBR(baseHex, weaveHex, borderHex, repeat = [1, 1]) {
  const size = 512;
  const aC = document.createElement('canvas');
  const hC = document.createElement('canvas');
  const rC = document.createElement('canvas');
  const oC = document.createElement('canvas');
  [aC, hC, rC, oC].forEach(c => { c.width = c.height = size; });
  const a = aC.getContext('2d'), h = hC.getContext('2d'), r = rC.getContext('2d'), o = oC.getContext('2d');
  a.fillStyle = baseHex; a.fillRect(0, 0, size, size);
  h.fillStyle = 'rgb(122,122,122)'; h.fillRect(0, 0, size, size);
  r.fillStyle = 'rgb(218,218,218)'; r.fillRect(0, 0, size, size); // matte velvet ~0.85
  o.fillStyle = 'rgb(240,240,240)'; o.fillRect(0, 0, size, size);

  // Fine twill fabric weave
  const weave = 6;
  for (let y = 0; y < size; y += weave) {
    for (let x = 0; x < size; x += weave) {
      const over = ((x / weave) + (y / weave)) % 2 === 0;
      a.fillStyle = over ? weaveHex : baseHex;
      a.globalAlpha = over ? 0.16 : 0.12;
      a.fillRect(x, y, weave - 1, weave - 1);
      a.globalAlpha = 1;
      h.fillStyle = over ? 'rgb(198,198,198)' : 'rgb(88,88,88)';
      h.fillRect(x, y, weave - 1, weave - 1);
      r.fillStyle = over ? 'rgb(196,196,196)' : 'rgb(236,236,236)';
      r.fillRect(x, y, weave - 1, weave - 1);
    }
  }
  // Subtle vertical pleat AO shading
  for (let x = 0; x < size; x += 2) {
    const shade = Math.cos((x / size) * Math.PI * 6);
    if (shade < 0) {
      o.fillStyle = `rgba(90,90,90,${(-shade * 0.30).toFixed(3)})`;
      o.fillRect(x, 0, 2, size);
    }
  }
  // Ornate metallic/glowing embroidered hem & side border trim!
  const drawBorder = (x0, y0, bw, bh) => {
    a.fillStyle = borderHex; a.fillRect(x0, y0, bw, bh);
    h.fillStyle = 'rgb(242,242,242)'; h.fillRect(x0, y0, bw, bh);
    r.fillStyle = 'rgb(76,76,76)'; r.fillRect(x0, y0, bw, bh); // satin metallic thread!
  };
  drawBorder(18, 0, 12, size);
  drawBorder(size - 30, 0, 12, size);
  drawBorder(36, 0, 4, size);
  drawBorder(size - 40, 0, 4, size);
  drawBorder(0, size - 48, size, 16);
  drawBorder(0, size - 24, size, 8);
  // Repeating diamond embroidery motif along bottom hem
  a.fillStyle = weaveHex; h.fillStyle = 'rgb(252,252,252)';
  for (let x = 24; x < size - 16; x += 36) {
    for (const ctx of [a, h]) {
      ctx.beginPath();
      ctx.moveTo(x, size - 78); ctx.lineTo(x + 12, size - 64); ctx.lineTo(x, size - 50); ctx.lineTo(x - 12, size - 64);
      ctx.closePath(); ctx.fill();
    }
  }
  return {
    map: finalizeTexture(aC, { isColor: true, repeat }),
    normalMap: heightCanvasToNormalTexture(hC, 1.9, repeat),
    roughnessMap: finalizeTexture(rC, { repeat }),
    aoMap: _finalizeAO(oC, repeat)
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

  // --- Doctor Doom Materials (AAA Forged Titanium + Royal Embroidered Velvet) ---
  if (charId === 'doom') {
    if (n.includes('doomarcanerune')) {
      return new THREE.MeshStandardMaterial({ color: 0x9bffcb, emissive: 0x27f584, emissiveIntensity: 2.6, roughness: 0.14, metalness: 0.05, vertexColors: false, side });
    }
    if (n.includes('doomcapelining')) {
      return makeMat({ color: 0x2c0e18, roughness: 0.62, metalness: 0.08, sheen: 0.75, sheenRoughness: 0.45, sheenColor: new THREE.Color(0x7a1c34), vertexColors: false, side });
    }
    if (n.includes('mysticflamecore')) {
      return new THREE.MeshStandardMaterial({ color: 0xc8ffe0, emissive: 0x7effb8, emissiveIntensity: 2.8, roughness: 0.1, vertexColors: false, side });
    }
    if (n.includes('mysticflame')) {
      return new THREE.MeshStandardMaterial({ color: 0x27f584, emissive: 0x18e06f, emissiveIntensity: 2.1, roughness: 0.15, transparent: true, opacity: 0.88, vertexColors: false, side });
    }
    if (n.includes('chainmail')) {
      const s = _cachedSet(cache, 'chainmail', () => createChainmailPBR([5, 5]));
      return makeMat({ ...s, metalness: 0.94, roughness: 0.42, envMapIntensity: 1.7, vertexColors: false, side });
    }
    if (n.includes('doomgoldtrim') || n.includes('silverclasp')) {
      const s = _cachedSet(cache, 'doomGold512', () => createNanoArmorPBR([212, 168, 66], [84, 58, 16], [250, 224, 134], [2, 2], false));
      return makeMat({ ...s, normalScale: new THREE.Vector2(1.05, 1.05), aoMapIntensity: 0.85, metalness: 0.96, roughness: 0.30, clearcoat: 0.72, clearcoatRoughness: 0.14, envMapIntensity: 1.95, vertexColors: false, side });
    }
    if (n.includes('doomsilverdark') || n.includes('forgediron') || n.includes('ironcrevice')) {
      const s = _cachedSet(cache, 'doomDarkIron512', () => createNanoArmorPBR([70, 78, 92], [22, 26, 34], [148, 160, 178], [2, 2], true));
      return makeMat({ ...s, normalScale: new THREE.Vector2(1.15, 1.15), aoMapIntensity: 0.9, metalness: 0.94, roughness: 0.44, clearcoat: 0.38, clearcoatRoughness: 0.20, envMapIntensity: 1.7, vertexColors: false, side });
    }
    if (n.includes('doomtitanium') || n.includes('doomsilver')) {
      const s = _cachedSet(cache, 'doomTitanium512', () => createNanoArmorPBR([166, 178, 194], [48, 56, 68], [234, 240, 248], [2, 2], false));
      return makeMat({ ...s, normalScale: new THREE.Vector2(1.05, 1.05), aoMapIntensity: 0.85, metalness: 0.96, roughness: 0.36, clearcoat: 0.55, clearcoatRoughness: 0.16, envMapIntensity: 1.9, vertexColors: false, side });
    }
    if (n.includes('doomembossedgreen') || n.includes('wovenhoodgreen') || n.includes('doompants')) {
      const s = _cachedSet(cache, 'doomRoyalCloth512', () => createEmbroideredClothPBR('#0e3c23', '#1f663d', '#d4af37', [1, 1]));
      return makeMat({ ...s, normalScale: new THREE.Vector2(1.15, 1.15), aoMapIntensity: 0.88, metalness: 0.10, roughness: 0.92, sheen: 0.85, sheenRoughness: 0.42, sheenColor: new THREE.Color(0x27b86a), envMapIntensity: 0.95, vertexColors: false, side });
    }
    if (n.includes('blackleather')) {
      const s = _cachedSet(cache, 'doomLeather', () => createLeatherPBR('#1d1e24', [2, 2]));
      return makeMat({ ...s, metalness: 0.12, roughness: 0.78, clearcoat: 0.25, clearcoatRoughness: 0.40, envMapIntensity: 1.0, vertexColors: false, side });
    }
    if (n.includes('armbandage')) {
      const s = _cachedSet(cache, 'bandage', () => createWovenFabricPBR('#cfc6b2', '#9e927c', [4, 4], 4));
      return new THREE.MeshStandardMaterial({ ...s, metalness: 0.0, roughness: 0.95, vertexColors: false, side });
    }
    if (n.includes('doomskin')) {
      return makeMat({ color: n.includes('shadow') ? 0x5c473f : 0x8f6b58, roughness: 0.62, metalness: 0.0, sheen: 0.2, sheenColor: new THREE.Color(0xc99c85), vertexColors: false, side });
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

  // --- Iron Man (Mark LXXXV 512x512 Nano-Titanium PBR) ---
  if (charId === 'iron_man') {
    if (n.includes('iron_arc_cyan') || n.includes('iron_eye_glow')) {
      return new THREE.MeshStandardMaterial({
        color: 0xcffaff,
        emissive: 0x38e8ff,
        emissiveIntensity: n.includes('eye') ? 3.2 : 2.8,
        roughness: 0.1,
        metalness: 0.08,
        side
      });
    }
    if (n.includes('iron_gold')) {
      const s = _cachedSet(cache, 'ironGold512', () => createNanoArmorPBR([240, 188, 56], [88, 58, 12], [255, 232, 148], [2, 2], true));
      return makeMat({
        ...s,
        normalScale: new THREE.Vector2(1.05, 1.05),
        aoMapIntensity: 0.85,
        metalness: 0.95,
        roughness: 0.92,
        clearcoat: 0.94,
        clearcoatRoughness: 0.10,
        envMapIntensity: 1.85,
        side
      });
    }
    if (n.includes('iron_silver')) {
      const s = _cachedSet(cache, 'ironSilver512', () => createNanoArmorPBR([202, 214, 228], [62, 72, 86], [244, 248, 255], [2, 2], false));
      return makeMat({
        ...s,
        normalScale: new THREE.Vector2(0.95, 0.95),
        aoMapIntensity: 0.85,
        metalness: 0.96,
        roughness: 0.85,
        clearcoat: 0.78,
        clearcoatRoughness: 0.08,
        envMapIntensity: 1.9,
        side
      });
    }
    if (n.includes('iron_dark_frame')) {
      const s = _cachedSet(cache, 'ironDark512', () => createNanoArmorPBR([48, 56, 68], [18, 22, 28], [96, 108, 124], [3, 3], true));
      return makeMat({
        ...s,
        normalScale: new THREE.Vector2(1.15, 1.15),
        aoMapIntensity: 0.9,
        metalness: 0.86,
        roughness: 1.0,
        envMapIntensity: 1.45,
        side
      });
    }
    // iron_crimson + fallback
    const s = _cachedSet(cache, 'ironCrimson512', () => createNanoArmorPBR([204, 24, 30], [64, 8, 12], [255, 118, 108], [2, 2], true));
    return makeMat({
      ...s,
      normalScale: new THREE.Vector2(1.05, 1.05),
      aoMapIntensity: 0.85,
      metalness: 0.92,
      roughness: 0.90,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
      envMapIntensity: 1.85,
      side
    });
  }

  // --- Void Serpent (512x512 Cyber Reptile PBR + Embroidered Void-Silk Cloak) ---
  if (charId === 'void_serpent') {
    if (n.includes('cyan_glow')) {
      return new THREE.MeshStandardMaterial({ color: 0x8effed, emissive: 0x00f5d4, emissiveIntensity: 2.7, roughness: 0.12, side });
    }
    if (n.includes('sky_accent')) {
      return makeMat({ color: 0x38bdf8, emissive: 0x0ea5e9, emissiveIntensity: 1.45, metalness: 0.65, roughness: 0.22, clearcoat: 0.88, side });
    }
    if (n.includes('cloth')) {
      const s = _cachedSet(cache, 'serpentCloth512', () => createEmbroideredClothPBR('#0e3440', '#2ad6be', '#00f5d4', [1, 1]));
      return makeMat({ ...s, normalScale: new THREE.Vector2(1.15, 1.15), aoMapIntensity: 0.85, metalness: 0.14, roughness: 0.95, sheen: 0.90, sheenRoughness: 0.40, sheenColor: new THREE.Color(0x00f5d4), envMapIntensity: 1.1, side });
    }
    if (n.includes('hex_scale')) {
      const s = _cachedSet(cache, 'serpentHex512', () => createHexScalePBR('#155064', '#031218', [3, 3]));
      return makeMat({ ...s, normalScale: new THREE.Vector2(1.25, 1.25), aoMapIntensity: 0.9, metalness: 0.72, roughness: 0.92, clearcoat: 0.92, clearcoatRoughness: 0.14, envMapIntensity: 1.7, side });
    }
    const s = _cachedSet(cache, 'serpentObs512', () => createNanoArmorPBR([34, 52, 68], [10, 18, 26], [84, 148, 178], [2, 2], true));
    return makeMat({ ...s, normalScale: new THREE.Vector2(1.1, 1.1), aoMapIntensity: 0.85, metalness: 0.88, roughness: 0.90, clearcoat: 0.78, envMapIntensity: 1.6, side });
  }

  // --- Iron Gorgon (512x512 Heavy Forged Bull-Mech + Embroidered War-Banner) ---
  if (charId === 'iron_gorgon') {
    if (n.includes('amber_glow')) {
      return new THREE.MeshStandardMaterial({ color: 0xffe082, emissive: 0xff8c00, emissiveIntensity: 2.9, roughness: 0.12, side });
    }
    if (n.includes('cloth')) {
      const s = _cachedSet(cache, 'gorgonCloth512', () => createEmbroideredClothPBR('#452512', '#9c6222', '#ffb703', [1, 1]));
      return makeMat({ ...s, normalScale: new THREE.Vector2(1.15, 1.15), aoMapIntensity: 0.85, metalness: 0.16, roughness: 0.96, sheen: 0.80, sheenRoughness: 0.48, sheenColor: new THREE.Color(0xffb703), envMapIntensity: 1.0, side });
    }
    if (n.includes('chrome')) {
      const s = _cachedSet(cache, 'gorgonChrome512', () => createNanoArmorPBR([194, 206, 222], [68, 76, 88], [244, 248, 255], [2, 2], false));
      return makeMat({ ...s, normalScale: new THREE.Vector2(1.0, 1.0), aoMapIntensity: 0.85, metalness: 0.96, roughness: 0.86, clearcoat: 0.70, envMapIntensity: 1.9, side });
    }
    if (n.includes('steel')) {
      const s = _cachedSet(cache, 'gorgonSteel512', () => createNanoArmorPBR([86, 102, 126], [28, 34, 44], [156, 174, 198], [2, 2], false));
      return makeMat({ ...s, normalScale: new THREE.Vector2(1.2, 1.2), aoMapIntensity: 0.9, metalness: 0.92, roughness: 0.95, clearcoat: 0.45, envMapIntensity: 1.65, side });
    }
    const s = _cachedSet(cache, 'gorgonDark512', () => createNanoArmorPBR([48, 56, 68], [16, 20, 26], [108, 120, 138], [2, 2], true));
    return makeMat({ ...s, normalScale: new THREE.Vector2(1.2, 1.2), aoMapIntensity: 0.9, metalness: 0.90, roughness: 1.0, envMapIntensity: 1.5, side });
  }

  // --- Astral Stalker (512x512 Shadow Chitin + Amethyst Crystal + Embroidered Shroud) ---
  if (charId === 'astral_stalker') {
    if (n.includes('magenta')) {
      return new THREE.MeshStandardMaterial({ color: 0xf7b2ff, emissive: 0xd946ef, emissiveIntensity: 2.6, roughness: 0.12, side });
    }
    if (n.includes('cloth')) {
      const s = _cachedSet(cache, 'stalkerCloth512', () => createEmbroideredClothPBR('#291042', '#7d2ea8', '#e879f9', [1, 1]));
      return makeMat({ ...s, normalScale: new THREE.Vector2(1.15, 1.15), aoMapIntensity: 0.85, metalness: 0.12, roughness: 0.94, sheen: 0.92, sheenRoughness: 0.34, sheenColor: new THREE.Color(0xe879f9), envMapIntensity: 1.1, side });
    }
    if (n.includes('violet')) {
      const s = _cachedSet(cache, 'stalkerCrystal512', () => createCrystalPBR('#5b21b6', '#f0abfc', [2, 2]));
      return makeMat({ ...s, normalScale: new THREE.Vector2(1.25, 1.25), aoMapIntensity: 0.85, emissive: 0x6d28d9, emissiveIntensity: 0.62, metalness: 0.35, roughness: 0.88, clearcoat: 1.0, clearcoatRoughness: 0.06, envMapIntensity: 1.85, side });
    }
    if (n.includes('chitin')) {
      const s = _cachedSet(cache, 'stalkerChitin512', () => createHexScalePBR('#321a52', '#0b0414', [3, 3]));
      return makeMat({ ...s, normalScale: new THREE.Vector2(1.2, 1.2), aoMapIntensity: 0.9, metalness: 0.66, roughness: 0.92, clearcoat: 0.86, envMapIntensity: 1.6, side });
    }
    const s = _cachedSet(cache, 'stalkerObs512', () => createNanoArmorPBR([42, 32, 62], [14, 10, 22], [116, 86, 162], [2, 2], true));
    return makeMat({ ...s, normalScale: new THREE.Vector2(1.1, 1.1), aoMapIntensity: 0.85, metalness: 0.86, roughness: 0.92, clearcoat: 0.72, envMapIntensity: 1.55, side });
  }

  // --- Magma Titan (512x512 Volcanic Basalt + Glowing Cracks + Ember-Trimmed Mantle) ---
  if (charId === 'magma_titan') {
    if (n.includes('solar_fire')) {
      return new THREE.MeshStandardMaterial({ color: 0xffe8a3, emissive: 0xff9100, emissiveIntensity: 3.2, roughness: 0.12, side });
    }
    if (n.includes('magma_core')) {
      return new THREE.MeshStandardMaterial({ color: 0xff7043, emissive: 0xff3d00, emissiveIntensity: 2.6, roughness: 0.18, side });
    }
    if (n.includes('cloth')) {
      const s = _cachedSet(cache, 'titanCloth512', () => createEmbroideredClothPBR('#38160c', '#8c3114', '#ff6b1a', [1, 1]));
      return makeMat({ ...s, normalScale: new THREE.Vector2(1.2, 1.2), aoMapIntensity: 0.9, metalness: 0.08, roughness: 0.96, sheen: 0.75, sheenRoughness: 0.50, sheenColor: new THREE.Color(0xff8c3a), envMapIntensity: 0.95, side });
    }
    const isObs = n.includes('obsidian');
    const s = _cachedSet(cache, isObs ? 'titanObs512' : 'titanBasalt512', () => createBasaltPBR(isObs ? '#241e20' : '#3a2b27', '#ff5400', [2, 2]));
    return makeMat({ ...s, normalScale: new THREE.Vector2(1.35, 1.35), aoMapIntensity: 0.95, metalness: isObs ? 0.58 : 0.20, roughness: isObs ? 0.72 : 1.0, clearcoat: isObs ? 0.48 : 0.0, envMapIntensity: isObs ? 1.45 : 1.15, side });
  }

  // --- Frost Mantis (512x512 Ice Alloy + Faceted Crystal Wings + Embroidered Frost Veil) ---
  if (charId === 'frost_mantis') {
    if (n.includes('white_frost')) {
      return makeMat({ color: 0xe6f9ff, emissive: 0x7dd3fc, emissiveIntensity: 1.9, metalness: 0.22, roughness: 0.14, clearcoat: 1.0, clearcoatRoughness: 0.04, envMapIntensity: 1.9, side });
    }
    if (n.includes('frost_crystal')) {
      const s = _cachedSet(cache, 'mantisCrystal512', () => createCrystalPBR('#0284c7', '#e0f2fe', [2, 2]));
      return makeMat({ ...s, normalScale: new THREE.Vector2(1.25, 1.25), aoMapIntensity: 0.85, emissive: 0x0ea5e9, emissiveIntensity: 0.78, metalness: 0.34, roughness: 0.86, clearcoat: 1.0, clearcoatRoughness: 0.05, envMapIntensity: 1.95, side });
    }
    if (n.includes('cloth')) {
      const s = _cachedSet(cache, 'mantisCloth512', () => createEmbroideredClothPBR('#173b5e', '#4fa8d8', '#bae6fd', [1, 1]));
      return makeMat({ ...s, normalScale: new THREE.Vector2(1.15, 1.15), aoMapIntensity: 0.85, metalness: 0.14, roughness: 0.92, sheen: 0.92, sheenRoughness: 0.30, sheenColor: new THREE.Color(0xcffafe), envMapIntensity: 1.15, side });
    }
    if (n.includes('ice_alloy')) {
      const s = _cachedSet(cache, 'mantisAlloy512', () => createNanoArmorPBR([56, 114, 168], [18, 42, 68], [168, 224, 255], [2, 2], true));
      return makeMat({ ...s, normalScale: new THREE.Vector2(1.1, 1.1), aoMapIntensity: 0.85, metalness: 0.86, roughness: 0.90, clearcoat: 0.88, clearcoatRoughness: 0.10, envMapIntensity: 1.75, side });
    }
    const s = _cachedSet(cache, 'mantisSteel512', () => createNanoArmorPBR([36, 54, 82], [12, 20, 34], [116, 152, 198], [2, 2], false));
    return makeMat({ ...s, normalScale: new THREE.Vector2(1.1, 1.1), aoMapIntensity: 0.85, metalness: 0.90, roughness: 0.95, clearcoat: 0.58, envMapIntensity: 1.6, side });
  }

  // --- Rune Chimera (512x512 Engraved Bronze/Gold + Wing Leather + Embroidered Royal Mantle) ---
  if (charId === 'rune_chimera') {
    if (n.includes('crimson_rune')) {
      return new THREE.MeshStandardMaterial({ color: 0xff94a8, emissive: 0xf43f5e, emissiveIntensity: 2.8, roughness: 0.12, side });
    }
    if (n.includes('cloth')) {
      const s = _cachedSet(cache, 'chimeraCloth512', () => createEmbroideredClothPBR('#631120', '#b8324a', '#ffd166', [1, 1]));
      return makeMat({ ...s, normalScale: new THREE.Vector2(1.2, 1.2), aoMapIntensity: 0.85, metalness: 0.18, roughness: 0.94, sheen: 0.90, sheenRoughness: 0.36, sheenColor: new THREE.Color(0xfb7185), envMapIntensity: 1.05, side });
    }
    if (n.includes('gold_trim')) {
      const s = _cachedSet(cache, 'chimeraGold512', () => createEngravedBronzePBR([218, 162, 64], [255, 228, 148], [108, 72, 24], [2, 2]));
      return makeMat({ ...s, normalScale: new THREE.Vector2(1.2, 1.2), aoMapIntensity: 0.9, metalness: 0.95, roughness: 0.88, clearcoat: 0.78, envMapIntensity: 1.85, side });
    }
    if (n.includes('wing_membrane')) {
      const s = _cachedSet(cache, 'chimeraWing', () => createLeatherPBR('#38121a', [2, 2]));
      return makeMat({ ...s, normalScale: new THREE.Vector2(1.25, 1.25), metalness: 0.08, roughness: 0.86, sheen: 0.78, sheenColor: new THREE.Color(0xf43f5e), envMapIntensity: 1.0, side });
    }
    if (n.includes('bronze')) {
      const s = _cachedSet(cache, 'chimeraBronze512', () => createEngravedBronzePBR([134, 78, 48], [218, 152, 92], [54, 28, 18], [2, 2]));
      return makeMat({ ...s, normalScale: new THREE.Vector2(1.25, 1.25), aoMapIntensity: 0.9, metalness: 0.90, roughness: 0.92, clearcoat: 0.52, envMapIntensity: 1.65, side });
    }
    const s = _cachedSet(cache, 'chimeraObs512', () => createBasaltPBR('#281c1e', '#6e1a2a', [2, 2]));
    return makeMat({ ...s, normalScale: new THREE.Vector2(1.2, 1.2), aoMapIntensity: 0.9, metalness: 0.48, roughness: 0.85, clearcoat: 0.38, envMapIntensity: 1.4, side });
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
