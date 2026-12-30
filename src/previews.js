import * as THREE from 'three';
import { CHARACTER_LIBRARY } from './roster.js';
import { HYBRID_BY_ID, spawnHybridCreature } from './creatures.js';
import { buildCitadelEnvironment } from './pbr.js';
import { QUALITY } from './quality.js';

/**
 * Bakes crisp full-body 3D hero portraits for ALL 8 characters in the Character Library
 * using the existing WebGLRenderer + a single offscreen WebGLRenderTarget.
 * Zero extra WebGL contexts — safe and fast on mobile and desktop!
 */
export function bakeCharacterPortraits(renderer, charLib, sharedEnv = null) {
  const size = QUALITY.portraitSize || 256;
  const rt = new THREE.WebGLRenderTarget(size, size, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat
  });

  const scene = new THREE.Scene();
  scene.environment = sharedEnv || buildCitadelEnvironment(renderer);
  scene.environmentIntensity = 1.35;

  // Dramatic 3-point hero portrait lighting
  const hemi = new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 1.45);
  const key = new THREE.DirectionalLight(0xffffff, 2.35);
  key.position.set(3.2, 5.2, -4.2);
  const rim = new THREE.DirectionalLight(0xc77dff, 1.4);
  rim.position.set(-4.0, 3.0, 3.8);
  const accentLight = new THREE.PointLight(0x27f584, 14, 12, 1.5);
  accentLight.position.set(0, 1.6, -2.5);
  scene.add(hemi, key, rim, accentLight);

  // Subtle glowing pedestal disc beneath each character's feet
  const pedGeo = new THREE.RingGeometry(0.1, 1.15, 32);
  const pedMat = new THREE.MeshBasicMaterial({
    color: 0x27f584,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.25
  });
  const ped = new THREE.Mesh(pedGeo, pedMat);
  ped.rotation.x = -Math.PI / 2;
  ped.position.y = 0.02;
  scene.add(ped);

  // Camera placed on -Z side looking at +Z so the FRONT of every character faces the camera!
  const camera = new THREE.PerspectiveCamera(34, 1, 0.2, 40);
  camera.position.set(1.25, 1.58, -5.05);
  camera.lookAt(0, 1.28, 0);

  const pixels = new Uint8Array(size * size * 4);
  const outCanvas = document.createElement('canvas');
  outCanvas.width = size;
  outCanvas.height = size;
  const ctx = outCanvas.getContext('2d');
  const imgData = ctx.createImageData(size, size);

  const prevTarget = renderer.getRenderTarget();
  const prevClearAlpha = renderer.getClearAlpha();
  const prevClearColor = new THREE.Color();
  renderer.getClearColor(prevClearColor);

  renderer.setRenderTarget(rt);
  renderer.setClearColor(0x0b1020, 0);

  // Fast linear-to-sRGB LUT (WebGLRenderTarget outputs linear values; boost slightly to match ACES exposure)
  const srgbLut = new Uint8Array(256);
  for (let v = 0; v < 256; v++) {
    const lin = (v / 255) * 1.18;
    const tone = lin / (1 + lin * 0.25); // gentle filmic rolloff
    const srgb = tone <= 0.0031308 ? tone * 12.92 : 1.055 * Math.pow(Math.min(1, tone), 1 / 2.2) - 0.055;
    srgbLut[v] = Math.max(0, Math.min(255, Math.round(srgb * 255)));
  }

  const portraits = {};

  for (let i = 0; i < CHARACTER_LIBRARY.length; i++) {
    const entry = CHARACTER_LIBRARY[i];
    const isHybrid = Boolean(HYBRID_BY_ID[entry.id]);
    const inst = isHybrid
      ? spawnHybridCreature(entry.source)
      : charLib.spawnInstance(entry.id);

    // Hide shield dome and pose idle slightly forward
    inst.shieldDome.visible = false;
    inst.root.position.set(0, 0, 0);
    if (inst.mixer) {
      inst.mixer.update(0.05);
    }
    if (inst.animate) {
      inst.animate(1.25, 0);
    }

    // Auto-frame height cleanly so tall wings/crowns and compact creatures both fill the card
    inst.root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(inst.model);
    const bSize = new THREE.Vector3();
    const bCenter = new THREE.Vector3();
    box.getSize(bSize);
    box.getCenter(bCenter);
    const maxDim = Math.max(bSize.y, bSize.x * 0.9, 1.5);
    const dist = (maxDim * 0.56) / Math.tan(THREE.MathUtils.degToRad(17));
    camera.position.set(dist * 0.28, Math.max(1.2, bCenter.y + 0.14), -dist * 1.15);
    camera.lookAt(0, bCenter.y, 0);

    const accentColor = new THREE.Color(entry.accentHex);
    accentLight.color.copy(accentColor);
    pedMat.color.copy(accentColor);

    scene.add(inst.root);
    renderer.clear();
    renderer.render(scene, camera);
    renderer.readRenderTargetPixels(rt, 0, 0, size, size, pixels);
    scene.remove(inst.root);
    charLib.disposeInstance(inst);

    // Flip vertically & convert linear RGB -> sRGB for crisp vibrant PNG output
    const dst = imgData.data;
    for (let y = 0; y < size; y++) {
      const srcRow = (size - 1 - y) * size * 4;
      const dstRow = y * size * 4;
      for (let x = 0; x < size; x++) {
        const si = srcRow + x * 4;
        const di = dstRow + x * 4;
        dst[di]     = srgbLut[pixels[si]];
        dst[di + 1] = srgbLut[pixels[si + 1]];
        dst[di + 2] = srgbLut[pixels[si + 2]];
        dst[di + 3] = pixels[si + 3];
      }
    }
    ctx.putImageData(imgData, 0, 0);
    portraits[entry.id] = outCanvas.toDataURL('image/png');
  }

  // Restore renderer state & free temporary GPU target
  renderer.setRenderTarget(prevTarget);
  renderer.setClearColor(prevClearColor, prevClearAlpha);
  rt.dispose();
  pedGeo.dispose();
  pedMat.dispose();
  outCanvas.width = outCanvas.height = 0;

  return portraits;
}
