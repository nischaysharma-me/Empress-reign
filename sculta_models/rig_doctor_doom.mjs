#!/usr/bin/env node
/**
 * rig_doctor_doom.mjs — Idempotent glTF 2.0 Rigging, Flame Stripper & AAA Animation Baker for Doctor Doom
 *
 * Reads clean source GLB (default: sculta_models/doctor_doom_source.glb, auto-seeded from
 * godot_game/assets/models/doctor_doom.glb on first run so repeated runs are 100% idempotent):
 *   1. Strips DoomMesh_MysticFlameCore (node + Flame_Core_L.001 mesh + Mat_MysticFlameCore material)
 *      completely so the two green hand flames are gone everywhere (Godot + Web twins).
 *   2. Preserves all 16 remaining sculpted meshes, UVs, normals, indices, and original 20-joint IBMs.
 *   3. Upgrades the skeleton from 20 -> 23 joints by adding native Cape_1, Cape_2, Cape_3 under Chest
 *      matching Godot CharacterRigController rest transforms & right-hand bend rule.
 *   4. Re-skins rear cape vertices of DoomMesh_WovenHoodGreen (z < -0.22 && y < 1.32) with smoothstep
 *      blending across [Cape_1, Cape_2, Cape_3], supporting both UNSIGNED_BYTE & UNSIGNED_SHORT joints.
 *   5. Corrects Doom's raised flame-holding rest arm posture in animations and bakes 8 weighty,
 *      non-cartoony Latverian monarch animations at 30 fps:
 *        Idle, Walk, Run, Jump, Fly_Hover, Attack_Primary, Attack_Heavy, Attack_Ult
 *   6. Runs automated FK & geometry sanity checks and writes byte-identical GLBs to:
 *        - godot_game/assets/models/doctor_doom.glb
 *        - public/models/doctor_doom.glb
 *
 * Usage:
 *   node sculta_models/rig_doctor_doom.mjs
 *   node sculta_models/rig_doctor_doom.mjs --input path/to/source_doom.glb
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const SOURCE_BACKUP = path.join(ROOT, 'sculta_models', 'doctor_doom_source.glb');
const OUT_GODOT = path.join(ROOT, 'godot_game', 'assets', 'models', 'doctor_doom.glb');
const OUT_WEB = path.join(ROOT, 'public', 'models', 'doctor_doom.glb');

// ---------- CLI Args ----------
const args = process.argv.slice(2);
let inputPath = null;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--input' && args[i + 1]) {
    inputPath = path.resolve(args[++i]);
  }
}

if (!inputPath) {
  if (!fs.existsSync(SOURCE_BACKUP)) {
    fs.mkdirSync(path.dirname(SOURCE_BACKUP), { recursive: true });
    fs.copyFileSync(OUT_GODOT, SOURCE_BACKUP);
    console.log(`[rig_doctor_doom] Seeded clean backup: ${path.relative(ROOT, SOURCE_BACKUP)}`);
  }
  inputPath = SOURCE_BACKUP;
}

// ---------- Vector / Quaternion / Matrix Math ----------
const DEG = Math.PI / 180;

const vAdd = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const vSub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const vLen = (a) => Math.hypot(a[0], a[1], a[2]);
const vNorm = (a) => {
  const l = vLen(a);
  return l > 1e-8 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 1, 0];
};
const vCross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0]
];
const vDot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

const qNorm = (q) => {
  const l = Math.hypot(q[0], q[1], q[2], q[3]);
  return l > 1e-8 ? [q[0] / l, q[1] / l, q[2] / l, q[3] / l] : [0, 0, 0, 1];
};
const qConj = (q) => [-q[0], -q[1], -q[2], q[3]];
const qDot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
const qMul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]
];
const qFromAxisAngle = (axis, rad) => {
  const n = vNorm(axis);
  const s = Math.sin(rad * 0.5);
  return qNorm([n[0] * s, n[1] * s, n[2] * s, Math.cos(rad * 0.5)]);
};
const qRotateVec = (q, v) => {
  const u = [q[0], q[1], q[2]];
  const s = q[3];
  const uv = vCross(u, v);
  const uuv = vCross(u, uv);
  return [
    v[0] + 2 * (s * uv[0] + uuv[0]),
    v[1] + 2 * (s * uv[1] + uuv[1]),
    v[2] + 2 * (s * uv[2] + uuv[2])
  ];
};
// World-frame Euler delta in degrees (+X=Left, +Y=Up, +Z=Forward)
// Applied as Ry * Rx * Rz (yaw -> pitch -> roll)
const qFromEulerDeg = (rx = 0, ry = 0, rz = 0) => {
  if (rx === 0 && ry === 0 && rz === 0) return [0, 0, 0, 1];
  const qx = qFromAxisAngle([1, 0, 0], rx * DEG);
  const qy = qFromAxisAngle([0, 1, 0], ry * DEG);
  const qz = qFromAxisAngle([0, 0, 1], rz * DEG);
  return qNorm(qMul(qy, qMul(qx, qz)));
};

function makeCapeBasis(a, b) {
  // Exact match to godot_game/scripts/character_rig.gd _inject_doom_cape_bones()
  // x = +X (RIGHT), y = normalize(b - a), z = normalize(x × y), y = normalize(z × x)
  const x = [1, 0, 0];
  let y = vNorm(vSub(b, a));
  const z = vNorm(vCross(x, y));
  y = vNorm(vCross(z, x));
  return { x, y, z };
}

function quatFromBasis(b) {
  const m00 = b.x[0], m01 = b.y[0], m02 = b.z[0];
  const m10 = b.x[1], m11 = b.y[1], m12 = b.z[1];
  const m20 = b.x[2], m21 = b.y[2], m22 = b.z[2];
  const tr = m00 + m11 + m22;
  let q;
  if (tr > 0) {
    const s = Math.sqrt(tr + 1.0) * 2;
    q = [(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, 0.25 * s];
  } else if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1.0 + m00 - m11 - m22) * 2;
    q = [0.25 * s, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s];
  } else if (m11 > m22) {
    const s = Math.sqrt(1.0 + m11 - m00 - m22) * 2;
    q = [(m01 + m10) / s, 0.25 * s, (m12 + m21) / s, (m02 - m20) / s];
  } else {
    const s = Math.sqrt(1.0 + m22 - m00 - m11) * 2;
    q = [(m02 + m20) / s, (m12 + m21) / s, 0.25 * s, (m10 - m01) / s];
  }
  return qNorm(q);
}

function inverseRigidMat4ColMajor(pos, q) {
  const qi = qConj(q);
  const rx = qRotateVec(qi, [1, 0, 0]);
  const ry = qRotateVec(qi, [0, 1, 0]);
  const rz = qRotateVec(qi, [0, 0, 1]);
  const invT = qRotateVec(qi, [-pos[0], -pos[1], -pos[2]]);
  return [
    rx[0], rx[1], rx[2], 0,
    ry[0], ry[1], ry[2], 0,
    rz[0], rz[1], rz[2], 0,
    invT[0], invT[1], invT[2], 1
  ];
}

const clamp01 = (x) => Math.max(0, Math.min(1, x));
const smoothstep = (e0, e1, x) => {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};

// ---------- GLB I/O ----------
function readGlb(filePath) {
  const buf = fs.readFileSync(filePath);
  if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error(`Invalid GLB magic in ${filePath}`);
  const jsonLen = buf.readUInt32LE(12);
  if (buf.readUInt32LE(16) !== 0x4e4f534a) throw new Error('Expected JSON chunk first');
  const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  const binHeader = 20 + jsonLen;
  const binLen = buf.readUInt32LE(binHeader);
  const bin = Buffer.from(buf.subarray(binHeader + 8, binHeader + 8 + binLen));
  return { json, bin };
}

function writeGlb(filePath, json, binBuf) {
  const jsonRaw = Buffer.from(JSON.stringify(json), 'utf8');
  const jsonPad = (4 - (jsonRaw.length % 4)) % 4;
  const jsonChunk = Buffer.concat([jsonRaw, Buffer.alloc(jsonPad, 0x20)]);

  const binPad = (4 - (binBuf.length % 4)) % 4;
  const binChunk = Buffer.concat([binBuf, Buffer.alloc(binPad, 0x00)]);

  const totalLen = 12 + 8 + jsonChunk.length + 8 + binChunk.length;
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(totalLen, 8);

  const jh = Buffer.alloc(8);
  jh.writeUInt32LE(jsonChunk.length, 0);
  jh.writeUInt32LE(0x4e4f534a, 4);

  const bh = Buffer.alloc(8);
  bh.writeUInt32LE(binChunk.length, 0);
  bh.writeUInt32LE(0x004e4942, 4);

  const out = Buffer.concat([header, jh, jsonChunk, bh, binChunk]);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, out);
  return out;
}

class BinBuilder {
  constructor(initialBuf) {
    this.chunks = [Buffer.from(initialBuf)];
    this.length = initialBuf.length;
  }
  appendBuffer(buf, target = undefined) {
    const pad = (4 - (this.length % 4)) % 4;
    if (pad > 0) {
      this.chunks.push(Buffer.alloc(pad, 0));
      this.length += pad;
    }
    const byteOffset = this.length;
    this.chunks.push(buf);
    this.length += buf.length;
    const bv = { buffer: 0, byteOffset, byteLength: buf.length };
    if (target !== undefined) bv.target = target;
    return bv;
  }
  toBuffer() {
    return Buffer.concat(this.chunks);
  }
}

function readAccessorSlice(json, bin, accIdx) {
  const acc = json.accessors[accIdx];
  const bv = json.bufferViews[acc.bufferView];
  const start = (bv.byteOffset || 0) + (acc.byteOffset || 0);
  const comps = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[acc.type];
  const count = acc.count * comps;
  const raw = bin.subarray(start, start + count * (
    acc.componentType === 5126 ? 4 :
    acc.componentType === 5125 ? 4 :
    acc.componentType === 5123 ? 2 :
    acc.componentType === 5121 ? 1 : 4
  ));
  if (bv.byteStride && bv.byteStride !== comps * (
    acc.componentType === 5126 ? 4 : acc.componentType === 5123 ? 2 : 1
  )) {
    throw new Error(`Interleaved bufferView stride not supported for accessor ${accIdx}`);
  }
  // Copy into aligned typed array
  if (acc.componentType === 5126) {
    const out = new Float32Array(count);
    Buffer.from(out.buffer).set(raw);
    return { acc, data: out, comps };
  }
  if (acc.componentType === 5123) {
    const out = new Uint16Array(count);
    Buffer.from(out.buffer).set(raw);
    return { acc, data: out, comps };
  }
  if (acc.componentType === 5121) {
    const out = new Uint8Array(count);
    out.set(raw);
    return { acc, data: out, comps };
  }
  throw new Error(`Unsupported componentType ${acc.componentType} on accessor ${accIdx}`);
}

// ---------- Step 1: Parse Source GLB ----------
console.log(`[rig_doctor_doom] Reading source: ${path.relative(ROOT, inputPath)}`);
const { json, bin } = readGlb(inputPath);
if (!json.skins || json.skins.length !== 1) {
  throw new Error(`Expected exactly 1 skin in source Doom GLB, found ${json.skins ? json.skins.length : 0}`);
}

// Guard against running twice on an already-upgraded file via --input
const existingJointNames = json.skins[0].joints.map((ni) => json.nodes[ni].name);
if (existingJointNames.includes('Cape_1')) {
  throw new Error('Input GLB already contains native Cape_1 bone! Pass clean source GLB (doctor_doom_source.glb).');
}

// ---------- Step 2: Strip Mystic Flame Core Node, Mesh & Material ----------
const dropNodeNames = new Set(['DoomMesh_MysticFlameCore']);
const dropMeshNames = new Set(['Flame_Core_L.001']);
const dropMatNames = new Set(['Mat_MysticFlameCore']);

const removedNodes = [];
const nodeRemap = new Array(json.nodes.length).fill(-1);
const newNodes = [];
for (let i = 0; i < json.nodes.length; i++) {
  const n = json.nodes[i];
  if (dropNodeNames.has(n.name)) {
    removedNodes.push(`${i}:${n.name}`);
    continue;
  }
  nodeRemap[i] = newNodes.length;
  newNodes.push(n);
}

const removedMeshes = [];
const meshRemap = new Array(json.meshes.length).fill(-1);
const newMeshes = [];
for (let i = 0; i < json.meshes.length; i++) {
  const m = json.meshes[i];
  if (dropMeshNames.has(m.name)) {
    removedMeshes.push(`${i}:${m.name}`);
    continue;
  }
  meshRemap[i] = newMeshes.length;
  newMeshes.push(m);
}

const removedMats = [];
const matRemap = new Array(json.materials.length).fill(-1);
const newMats = [];
for (let i = 0; i < json.materials.length; i++) {
  const m = json.materials[i];
  if (dropMatNames.has(m.name)) {
    removedMats.push(`${i}:${m.name}`);
    continue;
  }
  matRemap[i] = newMats.length;
  newMats.push(m);
}

if (removedNodes.length === 0 || removedMeshes.length === 0 || removedMats.length === 0) {
  throw new Error(
    `Expected flame core node/mesh/material to strip! Found nodes=[${removedNodes}], meshes=[${removedMeshes}], mats=[${removedMats}]`
  );
}

// Apply remaps
for (const n of newNodes) {
  if (n.children) {
    n.children = n.children.map((ci) => nodeRemap[ci]).filter((ci) => ci >= 0);
    if (n.children.length === 0) delete n.children;
  }
  if (n.mesh !== undefined) {
    const nm = meshRemap[n.mesh];
    if (nm < 0) throw new Error(`Kept node ${n.name} references stripped mesh ${n.mesh}`);
    n.mesh = nm;
  }
}
for (const m of newMeshes) {
  for (const p of m.primitives) {
    if (p.material !== undefined) {
      const nmat = matRemap[p.material];
      if (nmat < 0) throw new Error(`Kept mesh ${m.name} references stripped material ${p.material}`);
      p.material = nmat;
    }
  }
}
for (const sc of json.scenes) {
  sc.nodes = sc.nodes.map((ni) => nodeRemap[ni]).filter((ni) => ni >= 0);
}
for (const sk of json.skins) {
  sk.joints = sk.joints.map((ni) => {
    const nn = nodeRemap[ni];
    if (nn < 0) throw new Error(`Skin joint references stripped node ${ni}`);
    return nn;
  });
  if (sk.skeleton !== undefined) sk.skeleton = nodeRemap[sk.skeleton];
}

json.nodes = newNodes;
json.meshes = newMeshes;
json.materials = newMats;

// Check if KHR_materials_emissive_strength is still used by any remaining material
const stillUsesEmissiveExt = json.materials.some(
  (m) => m.extensions && m.extensions.KHR_materials_emissive_strength
);
if (!stillUsesEmissiveExt && json.extensionsUsed) {
  json.extensionsUsed = json.extensionsUsed.filter((e) => e !== 'KHR_materials_emissive_strength');
  if (json.extensionsUsed.length === 0) delete json.extensionsUsed;
}

console.log(`[rig_doctor_doom] Stripped nodes=[${removedNodes}], meshes=[${removedMeshes}], mats=[${removedMats}]`);

// ---------- Step 3.5: Heroic Sovereign Proportion Warp (Body + Skeleton + Pleated Cape) ----------
const bb = new BinBuilder(bin);
const skin = json.skins[0];
const origJointCount = skin.joints.length;
const parentOfNode = new Array(json.nodes.length).fill(-1);
for (let i = 0; i < json.nodes.length; i++) {
  const ch = json.nodes[i].children || [];
  for (const ci of ch) parentOfNode[ci] = i;
}

// Compute exact rest world pos/quat for every node starting from identity at scene root
const nodeWorldT = new Array(json.nodes.length);
const nodeWorldQ = new Array(json.nodes.length);
function computeRestWorld(nodeIdx) {
  if (nodeWorldQ[nodeIdx]) return;
  const n = json.nodes[nodeIdx];
  const lt = n.translation ? [...n.translation] : [0, 0, 0];
  const lq = n.rotation ? qNorm(n.rotation) : [0, 0, 0, 1];
  const p = parentOfNode[nodeIdx];
  if (p < 0) {
    nodeWorldT[nodeIdx] = lt;
    nodeWorldQ[nodeIdx] = lq;
  } else {
    computeRestWorld(p);
    nodeWorldT[nodeIdx] = vAdd(nodeWorldT[p], qRotateVec(nodeWorldQ[p], lt));
    nodeWorldQ[nodeIdx] = qNorm(qMul(nodeWorldQ[p], lq));
  }
}
for (let i = 0; i < json.nodes.length; i++) computeRestWorld(i);

// Validate hierarchy world poses against original IBMs before modifying skin
const { data: origIbms } = readAccessorSlice(json, bin, skin.inverseBindMatrices);
let maxIbmErr = 0;
for (let j = 0; j < origJointCount; j++) {
  const ni = skin.joints[j];
  const m = origIbms.subarray(j * 16, j * 16 + 16);
  const ibmPos = [
    -(m[0] * m[12] + m[1] * m[13] + m[2] * m[14]),
    -(m[4] * m[12] + m[5] * m[13] + m[6] * m[14]),
    -(m[8] * m[12] + m[9] * m[13] + m[10] * m[14])
  ];
  const d = vLen(vSub(ibmPos, nodeWorldT[ni]));
  if (d > maxIbmErr) maxIbmErr = d;
}
if (maxIbmErr > 0.005) {
  throw new Error(`Hierarchy rest positions diverge from original IBMs by ${maxIbmErr.toFixed(4)}m`);
}
console.log(`[rig_doctor_doom] Verified 20-joint hierarchy vs original IBMs (max pos err=${maxIbmErr.toFixed(6)}m)`);

// Check armature root is identity (if not, abort to re-plan)
const rootJointNode = skin.joints[0];
const armatureNodeIdx = parentOfNode[rootJointNode];
if (armatureNodeIdx >= 0) {
  const arm = json.nodes[armatureNodeIdx];
  if (arm.translation || arm.rotation || arm.scale) {
    throw new Error(`Unexpected non-identity armature node ${arm.name}`);
  }
}

// Continuous heroic Latverian sovereign proportion warp (~6.2 heads -> ~8.1 heroic heads):
//   y <= 0.94: *1.16 (longer commanding legs; Hips 0.94 -> 1.09m)
//   0.94..1.50: *1.14 (tall V-taper torso; Chest 1.28 -> 1.478m, Neck 1.50 -> 1.729m)
//   y > 1.50: *0.98 (sleek regal iron mask & hood)
function warpVerticalY(y) {
  if (y <= 0.94) return y * 1.16;
  if (y <= 1.50) return 0.94 * 1.16 + (y - 0.94) * 1.14;
  return 0.94 * 1.16 + 0.56 * 1.14 + (y - 1.50) * 0.98;
}

function warpDoomPos(p, isCape = false) {
  const [x, y, z] = p;
  const ny = warpVerticalY(y);
  let sx = 1.0;
  let sz = 1.0;
  if (!isCape) {
    // Subtle athletic waist taper (~1.05), bold commanding shoulder V-taper (~1.38..1.66), sleeker head (>1.70)
    const waistBell = smoothstep(0.75, 1.05, y) * (1.0 - smoothstep(1.05, 1.26, y));
    const shoulderBell = smoothstep(1.16, 1.44, y) * (1.0 - smoothstep(1.54, 1.72, y));
    const headMask = smoothstep(1.54, 1.68, y);
    sx = 1.0 - 0.04 * waistBell + 0.14 * shoulderBell - 0.06 * headMask;
    sz = 1.0 + 0.05 * shoulderBell - 0.04 * headMask;
  } else {
    // Upper hood gets sleeker framing; shoulders broaden to embrace the pauldrons
    const shoulderBell = smoothstep(1.22, 1.45, y) * (1.0 - smoothstep(1.56, 1.70, y));
    const headMask = smoothstep(1.58, 1.72, y);
    sx = 1.0 + 0.08 * shoulderBell - 0.05 * headMask;
    sz = 1.0 - 0.04 * headMask;
  }
  return [x * sx, ny, z * sz];
}

// Warp all 20 original skeleton joint world positions, keeping original world orientations
// and recomputing exact child local translations & exact rigid-body IBMs
const warpedWorldT = nodeWorldT.map((t) => [...t]);
const jointSet = new Set(skin.joints);
for (let j = 0; j < origJointCount; j++) {
  const ni = skin.joints[j];
  const nm = json.nodes[ni].name;
  const orig = nodeWorldT[ni];
  const isHeadOrNeck = nm === 'Head' || nm === 'Neck';
  const np = warpDoomPos(orig, isHeadOrNeck);
  // KeepRoot grounded at 0,0,0
  warpedWorldT[ni] = nm === 'Root' ? [0, 0, 0] : np;
}
for (let j = 0; j < origJointCount; j++) {
  const ni = skin.joints[j];
  const p = parentOfNode[ni];
  if (p >= 0 && jointSet.has(p)) {
    const pqi = qConj(nodeWorldQ[p]);
    json.nodes[ni].translation = qRotateVec(pqi, vSub(warpedWorldT[ni], warpedWorldT[p]));
  } else if (json.nodes[ni].name === 'Root') {
    json.nodes[ni].translation = [0, 0, 0];
  }
  nodeWorldT[ni] = warpedWorldT[ni];
}
// Rebuild original 20 IBMs from warped world positions (exact orientation preserved)
const warpedOrigIbms = new Float32Array(origJointCount * 16);
for (let j = 0; j < origJointCount; j++) {
  const ni = skin.joints[j];
  const ibm = inverseRigidMat4ColMajor(nodeWorldT[ni], nodeWorldQ[ni]);
  warpedOrigIbms.set(ibm, j * 16);
}

// Helper to lookup warped joint world pos by name
function origJointPos(name) {
  const j = skin.joints.findIndex((ni) => json.nodes[ni].name === name);
  if (j < 0) throw new Error(`Missing joint ${name}`);
  return [...nodeWorldT[skin.joints[j]]];
}
console.log(
  `[rig_doctor_doom] Warped sovereign skeleton: Hips.y=${origJointPos('Hips')[1].toFixed(3)}, ` +
  `Chest.y=${origJointPos('Chest')[1].toFixed(3)}, Neck.y=${origJointPos('Neck')[1].toFixed(3)}, ` +
  `Head.y=${origJointPos('Head')[1].toFixed(3)}, UpperArm span=${(origJointPos('UpperArm_L')[0] - origJointPos('UpperArm_R')[0]).toFixed(3)}m`
);

// Helper to read indices (supports Uint16/Uint32)
function readIndices(accIdx) {
  const acc = json.accessors[accIdx];
  const bv = json.bufferViews[acc.bufferView];
  const start = (bv.byteOffset || 0) + (acc.byteOffset || 0);
  if (acc.componentType === 5125) {
    const out = new Uint32Array(acc.count);
    Buffer.from(out.buffer).set(bin.subarray(start, start + acc.count * 4));
    return out;
  }
  if (acc.componentType === 5123) {
    const out = new Uint16Array(acc.count);
    Buffer.from(out.buffer).set(bin.subarray(start, start + acc.count * 2));
    return out;
  }
  const out = new Uint8Array(acc.count);
  out.set(bin.subarray(start, start + acc.count));
  return out;
}

function calcMinMax(arr, comps) {
  const min = new Array(comps).fill(Infinity);
  const max = new Array(comps).fill(-Infinity);
  for (let i = 0; i < arr.length; i += comps) {
    for (let c = 0; c < comps; c++) {
      const v = arr[i + c];
      if (v < min[c]) min[c] = v;
      if (v > max[c]) max[c] = v;
    }
  }
  return { min, max };
}

function addFloatAccessor(typedArr, type, target = undefined) {
  const buf = Buffer.from(typedArr.buffer, typedArr.byteOffset, typedArr.byteLength);
  const bv = bb.appendBuffer(buf, target);
  const bvIdx = json.bufferViews.length;
  json.bufferViews.push(bv);
  const comps = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[type];
  const acc = {
    bufferView: bvIdx,
    componentType: 5126,
    count: typedArr.length / comps,
    type
  };
  if (type === 'VEC3' || type === 'VEC2') {
    const mm = calcMinMax(typedArr, comps);
    acc.min = mm.min;
    acc.max = mm.max;
  }
  const accIdx = json.accessors.length;
  json.accessors.push(acc);
  return accIdx;
}

function addIndexAccessor(typedArr) {
  const isU32 = typedArr instanceof Uint32Array;
  const buf = Buffer.from(typedArr.buffer, typedArr.byteOffset, typedArr.byteLength);
  const bv = bb.appendBuffer(buf, 34963);
  const bvIdx = json.bufferViews.length;
  json.bufferViews.push(bv);
  const accIdx = json.accessors.length;
  json.accessors.push({
    bufferView: bvIdx,
    componentType: isU32 ? 5125 : 5123,
    count: typedArr.length,
    type: 'SCALAR'
  });
  return accIdx;
}

function addJointAccessor(typedArr) {
  const isU16 = typedArr instanceof Uint16Array;
  const buf = Buffer.from(typedArr.buffer, typedArr.byteOffset, typedArr.byteLength);
  const bv = bb.appendBuffer(buf, 34962);
  const bvIdx = json.bufferViews.length;
  json.bufferViews.push(bv);
  const accIdx = json.accessors.length;
  json.accessors.push({
    bufferView: bvIdx,
    componentType: isU16 ? 5123 : 5121,
    count: typedArr.length / 4,
    type: 'VEC4'
  });
  return accIdx;
}

// ---------- Step 3.6: Reshape All 16 Original Meshes + Sculpt Pleated Royal Cape ----------
const capeMeshNodePre = json.nodes.find((n) => n.name === 'DoomMesh_WovenHoodGreen');
if (!capeMeshNodePre || capeMeshNodePre.mesh === undefined) {
  throw new Error('Could not find DoomMesh_WovenHoodGreen node');
}

// Store per-vertex pleat depth and trim mask for Doom_Cape.002 so COLOR_0 baking uses exact sculpt data
let capePleatValues = null;
let capeTrimValues = null;
let reshapedCapePositions = null;
let reshapedCapeIndices = null;
let reshapedCapeUVs = null;
let reshapedCapeOrigJoints = null;
let reshapedCapeOrigWeights = null;

for (const node of json.nodes) {
  if (node.mesh === undefined) continue;
  const isCape = node.name === 'DoomMesh_WovenHoodGreen';
  const mesh = json.meshes[node.mesh];
  for (const prim of mesh.primitives) {
    const { data: srcPos, acc: pAcc } = readAccessorSlice(json, bin, prim.attributes.POSITION);
    const vCount = pAcc.count;
    const newPos = new Float32Array(vCount * 3);

    // First pass: apply vertical + heroic V-taper warp
    let capeSliceMaxX = new Array(24).fill(0.01);
    for (let i = 0; i < vCount; i++) {
      const wp = warpDoomPos([srcPos[i * 3], srcPos[i * 3 + 1], srcPos[i * 3 + 2]], isCape);
      newPos[i * 3] = wp[0];
      newPos[i * 3 + 1] = wp[1];
      newPos[i * 3 + 2] = wp[2];
    }

    if (isCape) {
      // Reshape excessive 1.78m A-frame bell cone into a sleek pleated calf-length royal mantle!
      // Target half-width: 0.31m at shoulders (y'=1.64) -> 0.46m at hem (y'=0.24) => total width ~0.92m
      // Rear Z projection: glides cleanly from -0.20m at shoulders to -0.40m at hem (was -0.82m!)
      // Hem floor raised smoothly above y'=0.24m so heavy armored boots & greaves show clearly!
      const rawBins = Array.from({ length: 24 }, () => ({ maxX: 0.01, minZ: 0, maxZ: -10, cnt: 0 }));
      for (let i = 0; i < vCount; i++) {
        const x = newPos[i * 3], y = newPos[i * 3 + 1], z = newPos[i * 3 + 2];
        if (y < 1.68 && z < -0.06) {
          const b = Math.max(0, Math.min(23, Math.floor((y - 0.12) / 0.068)));
          const s = rawBins[b];
          s.cnt++;
          s.maxX = Math.max(s.maxX, Math.abs(x));
          s.minZ = Math.min(s.minZ, z);
          s.maxZ = Math.max(s.maxZ, z);
        }
      }
      // Fill empty bins smoothly
      for (let b = 0; b < 24; b++) {
        if (rawBins[b].cnt === 0) {
          rawBins[b].maxX = b > 0 ? rawBins[b - 1].maxX : 0.42;
          rawBins[b].minZ = b > 0 ? rawBins[b - 1].minZ : -0.35;
          rawBins[b].maxZ = b > 0 ? rawBins[b - 1].maxZ : -0.25;
        }
      }
      // Find global min Y of rear cape for calf-length hem lifting
      let rawMinY = 99;
      for (let i = 0; i < vCount; i++) {
        if (newPos[i * 3 + 2] < -0.08 && newPos[i * 3 + 1] < 1.60) {
          rawMinY = Math.min(rawMinY, newPos[i * 3 + 1]);
        }
      }
      if (!isFinite(rawMinY)) rawMinY = 0.20;

      capePleatValues = new Float32Array(vCount);
      capeTrimValues = new Float32Array(vCount);
      const postBins = new Array(24).fill(0.01);

      for (let i = 0; i < vCount; i++) {
        let x = newPos[i * 3];
        let y = newPos[i * 3 + 1];
        let z = newPos[i * 3 + 2];

        const rearMask = smoothstep(-0.05, -0.18, z) * smoothstep(1.68, 1.48, y);
        if (rearMask > 0.001) {
          // Lift bottom hem smoothly so ankle/boot armor reads cleanly below the mantle
          const hemLiftT = smoothstep(1.56, rawMinY, y);
          const liftedY = y + hemLiftT * Math.max(0, 0.25 - rawMinY);
          y = y + (liftedY - y) * rearMask;

          const hFrac = clamp01((1.62 - y) / 1.38); // 0=shoulders, 1=hem
          const b = Math.max(0, Math.min(23, Math.floor((y - 0.12) / 0.068)));
          const srcMaxX = Math.max(0.28, rawBins[b].maxX);
          const xNorm = Math.max(-1.0, Math.min(1.0, x / srcMaxX));

          // Graceful narrow heroic flare: 0.30m half-width at shoulder yoke -> 0.45m at calf hem
          const targetHalfW = 0.30 + 0.15 * Math.pow(hFrac, 0.85);
          const targetX = xNorm * targetHalfW;
          x = x + (targetX - x) * rearMask;

          // Pull Z inward from -0.82m bell flare to sleek draped silhouette (-0.20 -> -0.40)
          const srcCenterZ = (rawBins[b].minZ + rawBins[b].maxZ) * 0.5;
          const localThickness = Math.max(-0.08, Math.min(0.08, z - srcCenterZ));
          const targetZ = (-0.20 - 0.20 * Math.pow(hFrac, 0.92)) + localThickness * 0.55;
          z = z + (targetZ - z) * rearMask;

          // Sculpt 7 deep organic vertical drapery pleats directly into cape geometry
          const foldAmp = smoothstep(1.62, 0.52, y) * 0.044;
          const pleat = Math.cos(xNorm * Math.PI * 6.0) * 0.72 + Math.cos(xNorm * Math.PI * 12.0 + 0.55) * 0.28;
          // Gentle convex center-back arch + deep vertical pleats
          const arch = (1.0 - xNorm * xNorm) * 0.025 * smoothstep(1.62, 0.95, y);
          z -= (pleat * foldAmp + arch) * rearMask;
          capePleatValues[i] = pleat * rearMask;
          postBins[b] = Math.max(postBins[b], Math.abs(x));
        }

        // Hood rim shaping: crisp slightly pulled forward cowl frame around iron mask
        if (y > 1.72 && z > 0.05) {
          capeTrimValues[i] = Math.max(capeTrimValues[i], smoothstep(0.06, 0.14, z));
        }
        newPos[i * 3] = x;
        newPos[i * 3 + 1] = y;
        newPos[i * 3 + 2] = z;
      }

      // Compute crisp ornate trim border mask (bottom hem band + vertical side edges + hood rim)
      for (let i = 0; i < vCount; i++) {
        const x = newPos[i * 3], y = newPos[i * 3 + 1], z = newPos[i * 3 + 2];
        const b = Math.max(0, Math.min(23, Math.floor((y - 0.12) / 0.068)));
        const sliceW = Math.max(0.28, postBins[b]);
        let trim = capeTrimValues[i];
        if (z < -0.10 && y < 1.58) {
          const hemBand = smoothstep(0.41, 0.34, y);
          const sideBand = smoothstep(0.81, 0.90, Math.abs(x) / sliceW);
          trim = Math.max(trim, hemBand, sideBand);
        }
        // Smooth collar yoke trim across upper shoulders (clean royal curve, zero jagged edge!)
        if (y > 1.48 && y < 1.66 && z > -0.26) {
          const yokeArch = 1.0 - smoothstep(0.0, 0.34, Math.abs(x));
          const band = smoothstep(1.48, 1.54, y) * (1.0 - smoothstep(1.61, 1.65, y));
          trim = Math.max(trim, band * (0.45 + 0.55 * yokeArch));
        }
        // Subtle regal center-back gold crest line running slightly down from hood crown
        if (y > 1.72 && z < -0.02 && Math.abs(x) < 0.026) {
          trim = Math.max(trim, smoothstep(0.026, 0.008, Math.abs(x)) * 0.72);
        }
        capeTrimValues[i] = clamp01(trim);
      }

      reshapedCapePositions = newPos;
      reshapedCapeIndices = readIndices(prim.indices);
      reshapedCapeUVs = prim.attributes.TEXCOORD_0 !== undefined
        ? readAccessorSlice(json, bin, prim.attributes.TEXCOORD_0).data
        : new Float32Array(vCount * 2);
      reshapedCapeOrigJoints = readAccessorSlice(json, bin, prim.attributes.JOINTS_0).data;
      reshapedCapeOrigWeights = readAccessorSlice(json, bin, prim.attributes.WEIGHTS_0).data;
      capeSliceMaxX = postBins;
    }

    prim.attributes.POSITION = addFloatAccessor(newPos, 'VEC3', 34962);
  }
}

// ---------- Step 4: Append Native Cape_1, Cape_2, Cape_3 Under Chest ----------
const chestJointIdx = skin.joints.findIndex((ni) => json.nodes[ni].name === 'Chest');
if (chestJointIdx < 0) throw new Error('Could not find Chest joint');
const chestNodeIdx = skin.joints[chestJointIdx];
const chestWP = nodeWorldT[chestNodeIdx];
const chestWQ = nodeWorldQ[chestNodeIdx];

// Updated taller pleated mantle rest positions
const CAPE_P1 = [0.0, 1.52, -0.19];
const CAPE_P2 = [0.0, 1.10, -0.28];
const CAPE_P3 = [0.0, 0.67, -0.35];
const CAPE_TIP = [0.0, 0.24, -0.42];

const capeDefs = [
  { name: 'Cape_1', pos: CAPE_P1, basis: makeCapeBasis(CAPE_P1, CAPE_P2) },
  { name: 'Cape_2', pos: CAPE_P2, basis: makeCapeBasis(CAPE_P2, CAPE_P3) },
  { name: 'Cape_3', pos: CAPE_P3, basis: makeCapeBasis(CAPE_P3, CAPE_TIP) }
];

const capeWorldQs = capeDefs.map((d) => quatFromBasis(d.basis));
const capeNodeIndices = [];
const capeJointIndices = [];

for (let k = 0; k < capeDefs.length; k++) {
  const def = capeDefs[k];
  const parentWP = k === 0 ? chestWP : capeDefs[k - 1].pos;
  const parentWQ = k === 0 ? chestWQ : capeWorldQs[k - 1];
  const parentNode = k === 0 ? chestNodeIdx : capeNodeIndices[k - 1];
  const pqi = qConj(parentWQ);
  const lt = qRotateVec(pqi, vSub(def.pos, parentWP));
  const lq = qNorm(qMul(pqi, capeWorldQs[k]));

  const newNodeIdx = json.nodes.length;
  json.nodes.push({
    name: def.name,
    translation: lt,
    rotation: lq
  });
  if (!json.nodes[parentNode].children) json.nodes[parentNode].children = [];
  json.nodes[parentNode].children.push(newNodeIdx);
  parentOfNode.push(parentNode);
  nodeWorldT.push([...def.pos]);
  nodeWorldQ.push([...capeWorldQs[k]]);

  const newJointIdx = skin.joints.length;
  skin.joints.push(newNodeIdx);
  capeNodeIndices.push(newNodeIdx);
  capeJointIndices.push(newJointIdx);
}

// Build new 23-joint IBM array (warped original 20 IBMs + 3 taller cape IBMs)
const totalJointCount = skin.joints.length; // 23
const newIbms = new Float32Array(totalJointCount * 16);
newIbms.set(warpedOrigIbms, 0);
for (let k = 0; k < capeDefs.length; k++) {
  const ibm = inverseRigidMat4ColMajor(capeDefs[k].pos, capeWorldQs[k]);
  newIbms.set(ibm, (origJointCount + k) * 16);
}
const ibmBv = bb.appendBuffer(Buffer.from(newIbms.buffer));
const ibmBvIdx = json.bufferViews.length;
json.bufferViews.push(ibmBv);
const ibmAccIdx = json.accessors.length;
json.accessors.push({
  bufferView: ibmBvIdx,
  componentType: 5126,
  count: totalJointCount,
  type: 'MAT4'
});
skin.inverseBindMatrices = ibmAccIdx;

// Map joint names & rest data for FK + animation baking
const BONE_NAMES = skin.joints.map((ni) => json.nodes[ni].name);
const BONE_INDEX = Object.fromEntries(BONE_NAMES.map((name, i) => [name, i]));
const jointNodeIndices = skin.joints.slice();
const jointParent = jointNodeIndices.map((ni) => {
  const pNode = parentOfNode[ni];
  return jointNodeIndices.indexOf(pNode);
});
const boneLocalT = jointNodeIndices.map((ni) => (json.nodes[ni].translation ? [...json.nodes[ni].translation] : [0, 0, 0]));
const boneLocalQ = jointNodeIndices.map((ni) => (json.nodes[ni].rotation ? qNorm(json.nodes[ni].rotation) : [0, 0, 0, 1]));
const boneWorldQ = jointNodeIndices.map((ni) => nodeWorldQ[ni]);

console.log(`[rig_doctor_doom] Upgraded skeleton: ${origJointCount} -> ${totalJointCount} joints (added taller Cape_1..3 under Chest)`);

// ---------- Step 5: Re-Skin Rear Cape Vertices of DoomMesh_WovenHoodGreen ----------
const capePrim = json.meshes[capeMeshNodePre.mesh].primitives[0];
const capePos = reshapedCapePositions;
const vertCount = capePos.length / 3;
const origJoints = reshapedCapeOrigJoints;
const origWeights = reshapedCapeOrigWeights;

const useUint16 = totalJointCount > 255 || origJoints instanceof Uint16Array;
const newJoints = useUint16 ? new Uint16Array(vertCount * 4) : new Uint8Array(vertCount * 4);
const newWeights = new Float32Array(vertCount * 4);
newJoints.set(origJoints);
newWeights.set(origWeights);

const [c1, c2, c3] = capeJointIndices;
let reskinnedVerts = 0;
let maxWeightErr = 0;

for (let i = 0; i < vertCount; i++) {
  const y = capePos[i * 3 + 1];
  const z = capePos[i * 3 + 2];
  // Strictly rear hanging cape only (taller coordinate thresholds!)
  if (z >= -0.16 || y >= 1.58) continue;

  const tZ = smoothstep(-0.16, -0.26, z);
  const tY = smoothstep(1.58, 1.36, y);
  const mask = tZ * tY;
  if (mask < 0.05) continue;

  const s = clamp01((1.52 - y) / 1.28);
  let w1 = 0, w2 = 0, w3 = 0;
  if (s < 0.40) {
    const k = s / 0.40;
    w1 = 1.0 - k * 0.65;
    w2 = k * 0.65;
  } else if (s < 0.78) {
    const k = (s - 0.40) / 0.38;
    w1 = (1.0 - k) * 0.35;
    w2 = 0.65 - k * 0.30;
    w3 = k * 0.65;
  } else {
    const k = (s - 0.78) / 0.22;
    w2 = (1.0 - k) * 0.35;
    w3 = 0.65 + k * 0.35;
  }

  const o = i * 4;
  if (mask >= 0.92) {
    newJoints[o] = c1; newWeights[o] = w1;
    newJoints[o + 1] = c2; newWeights[o + 1] = w2;
    newJoints[o + 2] = c3; newWeights[o + 2] = w3;
    newJoints[o + 3] = 0;  newWeights[o + 3] = 0.0;
  } else {
    const origB = origJoints[o];
    newJoints[o] = origB; newWeights[o] = 1.0 - mask;
    newJoints[o + 1] = c1; newWeights[o + 1] = w1 * mask;
    newJoints[o + 2] = c2; newWeights[o + 2] = w2 * mask;
    newJoints[o + 3] = c3; newWeights[o + 3] = w3 * mask;
  }

  // Strictly normalize 4 weights to sum to 1.0
  const sum = newWeights[o] + newWeights[o + 1] + newWeights[o + 2] + newWeights[o + 3];
  if (sum > 1e-6) {
    const inv = 1.0 / sum;
    newWeights[o] *= inv;
    newWeights[o + 1] *= inv;
    newWeights[o + 2] *= inv;
    newWeights[o + 3] *= inv;
  }
  const err = Math.abs((newWeights[o] + newWeights[o + 1] + newWeights[o + 2] + newWeights[o + 3]) - 1.0);
  if (err > maxWeightErr) maxWeightErr = err;
  reskinnedVerts++;
}

if (reskinnedVerts === 0) throw new Error('No rear cape vertices matched mask (z < -0.16 && y < 1.58)!');
if (maxWeightErr > 1e-4) throw new Error(`Cape weight normalization error too high: ${maxWeightErr}`);

capePrim.attributes.JOINTS_0 = addJointAccessor(newJoints);
capePrim.attributes.WEIGHTS_0 = addFloatAccessor(newWeights, 'VEC4', 34962);
console.log(`[rig_doctor_doom] Re-skinned ${reskinnedVerts}/${vertCount} rear cape verts (JOINTS_0=${useUint16 ? 'UINT16' : 'UINT8'}, maxWErr=${maxWeightErr.toExponential(2)})`);

// ---------- Step 5.5: Build 4 New AAA Materials + 5 Hard-Surface Skinned Meshes ----------
function addMat(name, baseColor, metallic, roughness, emissive = null) {
  const mat = {
    name,
    pbrMetallicRoughness: {
      baseColorFactor: baseColor,
      metallicFactor: metallic,
      roughnessFactor: roughness
    },
    doubleSided: true
  };
  if (emissive) mat.emissiveFactor = emissive;
  const idx = json.materials.length;
  json.materials.push(mat);
  return idx;
}

const matCapeLining = addMat('Mat_DoomCapeLining', [0.16, 0.04, 0.07, 1.0], 0.08, 0.62);
const matTitanium = addMat('Mat_DoomTitanium', [0.66, 0.71, 0.77, 1.0], 0.96, 0.28);
const matGoldTrim = addMat('Mat_DoomGoldTrim', [0.83, 0.65, 0.24, 1.0], 0.96, 0.24);
const matArcaneRune = addMat('Mat_DoomArcaneRune', [0.15, 0.96, 0.52, 1.0], 0.05, 0.15, [0.15, 0.96, 0.52]);
const matBlackLeatherIdx = json.materials.findIndex((m) => m.name === 'Mat_BlackLeather');

// Geometry builder for crisp beveled hard-surface armor plates, cylinders, rings & arches
class SkinnedPrimBuilder {
  constructor(matIdx) {
    this.matIdx = matIdx;
    this.pos = [];
    this.uv = [];
    this.norm = [];
    this.idx = [];
    this.joints = [];
    this.weights = [];
    this.trim = [];
  }

  _pushVert(p, n, uv, j4, w4, trim = 0.0) {
    const vi = this.pos.length / 3;
    this.pos.push(p[0], p[1], p[2]);
    const nl = vNorm(n);
    this.norm.push(nl[0], nl[1], nl[2]);
    this.uv.push(uv[0], uv[1]);
    // Normalize weights
    let s = w4[0] + w4[1] + w4[2] + w4[3];
    if (s < 1e-6) { j4 = [0, 0, 0, 0]; w4 = [1, 0, 0, 0]; s = 1; }
    this.joints.push(j4[0], j4[1], j4[2], j4[3]);
    this.weights.push(w4[0] / s, w4[1] / s, w4[2] / s, w4[3] / s);
    this.trim.push(trim);
    return vi;
  }

  _tri(a, b, c) {
    this.idx.push(a, b, c);
  }

  _quad(a, b, c, d) {
    this.idx.push(a, b, c, a, c, d);
  }

  // Adds an oriented hard-edged beveled box (chamfered top/bottom corners for crisp specular highlights!)
  addBeveledBox(center, size, eulerDeg, j4, w4, trim = 0.0, bevel = 0.008) {
    const q = qFromEulerDeg(eulerDeg[0], eulerDeg[1], eulerDeg[2]);
    const hx = size[0] * 0.5, hy = size[1] * 0.5, hz = size[2] * 0.5;
    const bv = Math.min(bevel, Math.min(hx, hy, hz) * 0.28);
    const xf = (lp) => vAdd(center, qRotateVec(q, lp));
    const xfN = (ln) => qRotateVec(q, ln);

    // 6 main faces inset by bevel (clean flat normals -> crisp metallic catchlights!)
    const faces = [
      { n: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0], d: hz, su: hx - bv, sv: hy - bv },
      { n: [0, 0, -1], u: [-1, 0, 0], v: [0, 1, 0], d: hz, su: hx - bv, sv: hy - bv },
      { n: [1, 0, 0], u: [0, 0, -1], v: [0, 1, 0], d: hx, su: hz - bv, sv: hy - bv },
      { n: [-1, 0, 0], u: [0, 0, 1], v: [0, 1, 0], d: hx, su: hz - bv, sv: hy - bv },
      { n: [0, 1, 0], u: [1, 0, 0], v: [0, 0, -1], d: hy, su: hx - bv, sv: hz - bv },
      { n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1], d: hy, su: hx - bv, sv: hz - bv }
    ];
    for (const f of faces) {
      const wn = xfN(f.n);
      const pts = [
        [-f.su, -f.sv], [f.su, -f.sv], [f.su, f.sv], [-f.su, f.sv]
      ];
      const uvs = [[0, 0], [1, 0], [1, 1], [0, 1]];
      const vs = pts.map(([pu, pv], k) => {
        const lp = [
          f.n[0] * f.d + f.u[0] * pu + f.v[0] * pv,
          f.n[1] * f.d + f.u[1] * pu + f.v[1] * pv,
          f.n[2] * f.d + f.u[2] * pu + f.v[2] * pv
        ];
        return this._pushVert(xf(lp), wn, uvs[k], j4, w4, trim);
      });
      this._quad(vs[0], vs[1], vs[2], vs[3]);
    }
    // Bevel cap edges (12 chamfer strips connecting inset faces)
    const edges = [
      [[hx - bv, hy - bv, hz], [hx, hy - bv, hz - bv], [1, 0, 1], [hx - bv, -hy + bv, hz], [hx, -hy + bv, hz - bv]],
      [[-hx, hy - bv, hz - bv], [-hx + bv, hy - bv, hz], [-1, 0, 1], [-hx, -hy + bv, hz - bv], [-hx + bv, -hy + bv, hz]],
      [[hx, hy - bv, -hz + bv], [hx - bv, hy - bv, -hz], [1, 0, -1], [hx, -hy + bv, -hz + bv], [hx - bv, -hy + bv, -hz]],
      [[-hx + bv, hy - bv, -hz], [-hx, hy - bv, -hz + bv], [-1, 0, -1], [-hx + bv, -hy + bv, -hz], [-hx, -hy + bv, -hz + bv]],
      [[-hx + bv, hy, hz - bv], [hx - bv, hy, hz - bv], [0, 1, 1], [-hx + bv, hy - bv, hz], [hx - bv, hy - bv, hz]],
      [[hx - bv, hy, -hz + bv], [-hx + bv, hy, -hz + bv], [0, 1, -1], [hx - bv, hy - bv, -hz], [-hx + bv, hy - bv, -hz]],
      [[-hx + bv, -hy + bv, hz], [hx - bv, -hy + bv, hz], [0, -1, 1], [-hx + bv, -hy, hz - bv], [hx - bv, -hy, hz - bv]],
      [[hx - bv, -hy + bv, -hz], [-hx + bv, -hy + bv, -hz], [0, -1, -1], [hx - bv, -hy, -hz + bv], [-hx + bv, -hy, -hz + bv]],
      [[hx - bv, hy, -hz + bv], [hx - bv, hy, hz - bv], [1, 1, 0], [hx, hy - bv, -hz + bv], [hx, hy - bv, hz - bv]],
      [[-hx, hy - bv, -hz + bv], [-hx, hy - bv, hz - bv], [-1, 1, 0], [-hx + bv, hy, -hz + bv], [-hx + bv, hy, hz - bv]],
      [[hx, -hy + bv, -hz + bv], [hx, -hy + bv, hz - bv], [1, -1, 0], [hx - bv, -hy, -hz + bv], [hx - bv, -hy, hz - bv]],
      [[-hx + bv, -hy, -hz + bv], [-hx + bv, -hy, hz - bv], [-1, -1, 0], [-hx, -hy + bv, -hz + bv], [-hx, -hy + bv, hz - bv]]
    ];
    for (const [p0, p1, ln, p3, p2] of edges) {
      const wn = xfN(ln);
      const a = this._pushVert(xf(p0), wn, [0, 0], j4, w4, Math.max(trim, 0.35));
      const b = this._pushVert(xf(p1), wn, [1, 0], j4, w4, Math.max(trim, 0.35));
      const c = this._pushVert(xf(p2), wn, [1, 1], j4, w4, Math.max(trim, 0.35));
      const d = this._pushVert(xf(p3), wn, [0, 1], j4, w4, Math.max(trim, 0.35));
      this._quad(a, b, c, d);
    }
  }

  // Adds a curved armored shell arc (great for pauldrons, gorget, belt, vambraces, greaves!)
  addCurvedPlate(center, rx, rz, height, angStart, angEnd, thickness, segs, j4, w4, tiltX = 0, taperTop = 1.0, trim = 0.0) {
    const q = qFromEulerDeg(tiltX, 0, 0);
    const xf = (p) => vAdd(center, qRotateVec(q, p));
    const xfN = (n) => qRotateVec(q, n);
    const h2 = height * 0.5;
    const outerBot = [], outerTop = [], innerBot = [], innerTop = [];
    for (let s = 0; s <= segs; s++) {
      const u = s / segs;
      const a = angStart + (angEnd - angStart) * u;
      const ca = Math.cos(a), sa = Math.sin(a);
      const nOut = xfN([ca, 0, sa]);
      const nIn = xfN([-ca, 0, -sa]);
      outerBot.push(this._pushVert(xf([ca * rx, -h2, sa * rz]), nOut, [u, 0], j4, w4, trim));
      outerTop.push(this._pushVert(xf([ca * rx * taperTop, h2, sa * rz * taperTop]), nOut, [u, 1], j4, w4, trim));
      innerBot.push(this._pushVert(xf([ca * (rx - thickness), -h2, sa * (rz - thickness)]), nIn, [u, 0], j4, w4, trim));
      innerTop.push(this._pushVert(xf([ca * (rx - thickness) * taperTop, h2, sa * (rz - thickness) * taperTop]), nIn, [u, 1], j4, w4, trim));
    }
    for (let s = 0; s < segs; s++) {
      this._quad(outerBot[s], outerBot[s + 1], outerTop[s + 1], outerTop[s]);
      this._quad(innerBot[s + 1], innerBot[s], innerTop[s], innerTop[s + 1]);
      this._quad(outerTop[s], outerTop[s + 1], innerTop[s + 1], innerTop[s]);
      this._quad(innerBot[s], innerBot[s + 1], outerBot[s + 1], outerBot[s]);
    }
    // End caps
    this._quad(innerBot[0], outerBot[0], outerTop[0], innerTop[0]);
    this._quad(outerBot[segs], innerBot[segs], innerTop[segs], outerTop[segs]);
  }

  // Adds a beveled medallion / rivet / disc aligned along axis normal
  addDisc(center, radius, thickness, segs, eulerDeg, j4, w4, trim = 0.0) {
    const q = qFromEulerDeg(eulerDeg[0], eulerDeg[1], eulerDeg[2]);
    const xf = (p) => vAdd(center, qRotateVec(q, p));
    const xfN = (n) => qRotateVec(q, n);
    const hz = thickness * 0.5;
    const fCenter = this._pushVert(xf([0, 0, hz]), xfN([0, 0, 1]), [0.5, 0.5], j4, w4, trim);
    const bCenter = this._pushVert(xf([0, 0, -hz]), xfN([0, 0, -1]), [0.5, 0.5], j4, w4, trim);
    const fRing = [], bRing = [], sF = [], sB = [];
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const cx = Math.cos(a), cy = Math.sin(a);
      fRing.push(this._pushVert(xf([cx * radius, cy * radius, hz]), xfN([0, 0, 1]), [0.5 + cx * 0.5, 0.5 + cy * 0.5], j4, w4, trim));
      bRing.push(this._pushVert(xf([cx * radius, cy * radius, -hz]), xfN([0, 0, -1]), [0.5 + cx * 0.5, 0.5 + cy * 0.5], j4, w4, trim));
      sF.push(this._pushVert(xf([cx * radius, cy * radius, hz]), xfN([cx, cy, 0]), [i / segs, 1], j4, w4, trim));
      sB.push(this._pushVert(xf([cx * radius, cy * radius, -hz]), xfN([cx, cy, 0]), [i / segs, 0], j4, w4, trim));
    }
    for (let i = 0; i < segs; i++) {
      this._tri(fCenter, fRing[i], fRing[i + 1]);
      this._tri(bCenter, bRing[i + 1], bRing[i]);
      this._quad(sB[i], sB[i + 1], sF[i + 1], sF[i]);
    }
  }

  // Adds a crisp torus / chain link
  addTorus(center, majorR, minorR, majSegs, minSegs, eulerDeg, j4, w4, trim = 0.0) {
    const q = qFromEulerDeg(eulerDeg[0], eulerDeg[1], eulerDeg[2]);
    const xf = (p) => vAdd(center, qRotateVec(q, p));
    const xfN = (n) => qRotateVec(q, n);
    const grid = [];
    for (let i = 0; i <= majSegs; i++) {
      const u = i / majSegs;
      const theta = u * Math.PI * 2;
      const ct = Math.cos(theta), st = Math.sin(theta);
      const row = [];
      for (let j = 0; j <= minSegs; j++) {
        const v = j / minSegs;
        const phi = v * Math.PI * 2;
        const cp = Math.cos(phi), sp = Math.sin(phi);
        const r = majorR + minorR * cp;
        const lp = [r * ct, r * st, minorR * sp];
        const ln = [cp * ct, cp * st, sp];
        row.push(this._pushVert(xf(lp), xfN(ln), [u, v], j4, w4, trim));
      }
      grid.push(row);
    }
    for (let i = 0; i < majSegs; i++) {
      for (let j = 0; j < minSegs; j++) {
        this._quad(grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]);
      }
    }
  }

  // Adds a sculpted dome-arched layered pauldron shell
  addPauldronDome(center, side, rx, ry, rz, thick, j4, w4, trim = 0.0) {
    const segU = 10, segV = 6;
    const outer = [], inner = [];
    for (let v = 0; v <= segV; v++) {
      const vf = v / segV;
      // Curve down over the deltoid outward (+X for L, -X for R)
      const phi = vf * Math.PI * 0.56;
      const oRow = [], iRow = [];
      for (let u = 0; u <= segU; u++) {
        const uf = u / segU;
        const theta = (uf - 0.5) * Math.PI * 0.92; // front-to-back sweep
        const sp = Math.sin(phi), cp = Math.cos(phi);
        const ct = Math.cos(theta), st = Math.sin(theta);
        const ox = side * (rx * sp * ct + rx * 0.16);
        const oy = ry * cp - ry * 0.25 * vf;
        const oz = rz * sp * st * 1.12;
        const ln = [side * sp * ct, cp, st * sp];
        const nOut = vNorm(ln);
        const nIn = [-nOut[0], -nOut[1], -nOut[2]];
        oRow.push(this._pushVert(vAdd(center, [ox, oy, oz]), nOut, [uf, vf], j4, w4, trim));
        iRow.push(this._pushVert(vAdd(center, [ox - nOut[0] * thick, oy - nOut[1] * thick, oz - nOut[2] * thick]), nIn, [uf, vf], j4, w4, trim));
      }
      outer.push(oRow);
      inner.push(iRow);
    }
    for (let v = 0; v < segV; v++) {
      for (let u = 0; u < segU; u++) {
        if (side > 0) {
          this._quad(outer[v][u], outer[v][u + 1], outer[v + 1][u + 1], outer[v + 1][u]);
          this._quad(inner[v][u + 1], inner[v][u], inner[v + 1][u], inner[v + 1][u + 1]);
        } else {
          this._quad(outer[v][u + 1], outer[v][u], outer[v + 1][u], outer[v + 1][u + 1]);
          this._quad(inner[v][u], inner[v][u + 1], inner[v + 1][u + 1], inner[v + 1][u]);
        }
      }
    }
  }

  toPrimitive() {
    if (this.idx.length === 0) return null;
    const posArr = new Float32Array(this.pos);
    const uvArr = new Float32Array(this.uv);
    const normArr = new Float32Array(this.norm);
    const idxArr = this.pos.length / 3 > 65535 ? new Uint32Array(this.idx) : new Uint16Array(this.idx);
    const jArr = useUint16 ? new Uint16Array(this.joints) : new Uint8Array(this.joints);
    const wArr = new Float32Array(this.weights);
    return {
      attributes: {
        POSITION: addFloatAccessor(posArr, 'VEC3', 34962),
        NORMAL: addFloatAccessor(normArr, 'VEC3', 34962),
        TEXCOORD_0: addFloatAccessor(uvArr, 'VEC2', 34962),
        JOINTS_0: addJointAccessor(jArr),
        WEIGHTS_0: addFloatAccessor(wArr, 'VEC4', 34962)
      },
      indices: addIndexAccessor(idxArr),
      material: this.matIdx,
      _customTrim: new Float32Array(this.trim),
      _preserveNormals: true
    };
  }
}

function attachSkinnedMesh(nodeName, builders) {
  const primitives = builders.map((b) => b.toPrimitive()).filter(Boolean);
  if (primitives.length === 0) return;
  const meshIdx = json.meshes.length;
  json.meshes.push({ name: nodeName + '_Mesh', primitives });
  const nodeIdx = json.nodes.length;
  json.nodes.push({ name: nodeName, mesh: meshIdx, skin: 0 });
  const armIdx = parentOfNode[skin.joints[0]];
  if (armIdx >= 0) {
    if (!json.nodes[armIdx].children) json.nodes[armIdx].children = [];
    json.nodes[armIdx].children.push(nodeIdx);
  } else {
    json.scenes[0].nodes.push(nodeIdx);
  }
}

// Joint position shortcuts (all POST-WARP!)
const jHips = origJointPos('Hips');
const jSpine = origJointPos('Spine');
const jChest = origJointPos('Chest');
const jNeck = origJointPos('Neck');
const jShL = origJointPos('Shoulder_L'), jShR = origJointPos('Shoulder_R');
const jUaL = origJointPos('UpperArm_L'), jUaR = origJointPos('UpperArm_R');
const jFaL = origJointPos('Forearm_L'), jFaR = origJointPos('Forearm_R');
const jHaL = origJointPos('Hand_L'), jHaR = origJointPos('Hand_R');
const jThL = origJointPos('Thigh_L'), jThR = origJointPos('Thigh_R');
const jKnL = origJointPos('Shin_L'), jKnR = origJointPos('Shin_R');
const jFtL = origJointPos('Foot_L'), jFtR = origJointPos('Foot_R');

const biHips = BONE_INDEX.Hips;
const biSpine = BONE_INDEX.Spine;
const biChest = BONE_INDEX.Chest;
const biNeck = BONE_INDEX.Neck;
const biShL = BONE_INDEX.Shoulder_L, biShR = BONE_INDEX.Shoulder_R;
const biUaL = BONE_INDEX.UpperArm_L, biUaR = BONE_INDEX.UpperArm_R;
const biFaL = BONE_INDEX.Forearm_L, biFaR = BONE_INDEX.Forearm_R;
const biHaL = BONE_INDEX.Hand_L, biHaR = BONE_INDEX.Hand_R;
const biThL = BONE_INDEX.Thigh_L, biThR = BONE_INDEX.Thigh_R;
const biKnL = BONE_INDEX.Shin_L, biKnR = BONE_INDEX.Shin_R;
const biFtL = BONE_INDEX.Foot_L, biFtR = BONE_INDEX.Foot_R;

// 1. DoomAAA_CapeLining — deep quilted crimson-obsidian inner lining covering ONLY inner-facing (+Z) shell triangles!
{
  const liningTris = [];
  for (let t = 0; t < reshapedCapeIndices.length; t += 3) {
    const a = reshapedCapeIndices[t], b = reshapedCapeIndices[t + 1], c = reshapedCapeIndices[t + 2];
    const ax = capePos[a * 3], ay = capePos[a * 3 + 1], az = capePos[a * 3 + 2];
    const bx = capePos[b * 3], by = capePos[b * 3 + 1], bz = capePos[b * 3 + 2];
    const cx = capePos[c * 3], cy = capePos[c * 3 + 1], cz = capePos[c * 3 + 2];
    if (az < -0.15 && bz < -0.15 && cz < -0.15 && ay < 1.56 && by < 1.56 && cy < 1.56) {
      // Compute true triangle face normal — strictly keep ONLY inner forward-facing (+Z) triangles!
      const e1x = bx - ax, e1y = by - ay, e1z = bz - az;
      const e2x = cx - ax, e2y = cy - ay, e2z = cz - az;
      const nx = e1y * e2z - e1z * e2y;
      const ny = e1z * e2x - e1x * e2z;
      const nz = e1x * e2y - e1y * e2x;
      const nLen = Math.hypot(nx, ny, nz);
      if (nLen > 1e-6 && (nz / nLen) > 0.25) {
        liningTris.push(a, b, c); // preserve true inward-facing winding (+Z)
      }
    }
  }
  const remap = new Map();
  const lPos = [], lUv = [], lJ = [], lW = [], lIdx = [];
  for (const vi of liningTris) {
    let nvi = remap.get(vi);
    if (nvi === undefined) {
      nvi = lPos.length / 3;
      remap.set(vi, nvi);
      // Offset +0.011m forward off the inner surface (zero poke-through, zero pinholes!)
      lPos.push(capePos[vi * 3], capePos[vi * 3 + 1], capePos[vi * 3 + 2] + 0.011);
      lUv.push(reshapedCapeUVs[vi * 2], reshapedCapeUVs[vi * 2 + 1]);
      const o = vi * 4;
      lJ.push(newJoints[o], newJoints[o + 1], newJoints[o + 2], newJoints[o + 3]);
      lW.push(newWeights[o], newWeights[o + 1], newWeights[o + 2], newWeights[o + 3]);
    }
    lIdx.push(nvi);
  }
  if (lIdx.length > 0) {
    const meshIdx = json.meshes.length;
    json.meshes.push({
      name: 'DoomAAA_CapeLining_Mesh',
      primitives: [{
        attributes: {
          POSITION: addFloatAccessor(new Float32Array(lPos), 'VEC3', 34962),
          TEXCOORD_0: addFloatAccessor(new Float32Array(lUv), 'VEC2', 34962),
          JOINTS_0: addJointAccessor(useUint16 ? new Uint16Array(lJ) : new Uint8Array(lJ)),
          WEIGHTS_0: addFloatAccessor(new Float32Array(lW), 'VEC4', 34962)
        },
        indices: addIndexAccessor(lPos.length / 3 > 65535 ? new Uint32Array(lIdx) : new Uint16Array(lIdx)),
        material: matCapeLining
      }]
    });
    const nodeIdx = json.nodes.length;
    json.nodes.push({ name: 'DoomAAA_CapeLining', mesh: meshIdx, skin: 0 });
    const armIdx = parentOfNode[skin.joints[0]];
    json.nodes[armIdx].children.push(nodeIdx);
  }
}

// 2. DoomAAA_Pauldrons — Commanding 3-tier titanium shoulder pauldrons with gold ribs & emerald rune vents
{
  const pTit = new SkinnedPrimBuilder(matTitanium);
  const pGold = new SkinnedPrimBuilder(matGoldTrim);
  const pRune = new SkinnedPrimBuilder(matArcaneRune);

  for (const side of [1, -1]) {
    const sh = side > 0 ? jShL : jShR;
    const ua = side > 0 ? jUaL : jUaR;
    const biSh = side > 0 ? biShL : biShR;
    const biUa = side > 0 ? biUaL : biUaR;
    const base = [side * (Math.abs(ua[0]) + 0.015), ua[1] + 0.065, ua[2] * 0.5];
    const jTop = [biChest, biSh, 0, 0], wTop = [0.45, 0.55, 0, 0];
    const jMid = [biSh, biUa, 0, 0], wMid = [0.35, 0.65, 0, 0];

    // Main outer sculpted layered titanium dome (sweeps boldly wider & slightly higher than hood!)
    pTit.addPauldronDome([base[0] - side * 0.02, base[1] + 0.04, base[2]], side, 0.165, 0.125, 0.165, 0.024, jTop, wTop, 0.35);
    pTit.addPauldronDome([base[0] + side * 0.018, base[1] - 0.028, base[2]], side, 0.148, 0.102, 0.150, 0.020, jMid, wMid, 0.25);
    pTit.addPauldronDome([base[0] + side * 0.036, base[1] - 0.088, base[2]], side, 0.130, 0.082, 0.134, 0.018, jMid, wMid, 0.20);

    // Raised dorsal/shoulder titanium bevel crest (gives sharp heroic silhouette from behind!)
    pTit.addBeveledBox([base[0] + side * 0.055, base[1] + 0.072, base[2] - 0.01], [0.17, 0.042, 0.10], [0, 0, side * -18], jTop, wTop, 0.65, 0.010);
    // Gold trim ribs tracing front, middle & rear contours of the pauldron
    pGold.addBeveledBox([base[0] + side * 0.072, base[1] + 0.095, base[2] - 0.01], [0.18, 0.018, 0.036], [0, 0, side * -18], jTop, wTop, 1.0, 0.005);
    pGold.addBeveledBox([base[0] + side * 0.068, base[1] + 0.012, base[2] - 0.115], [0.15, 0.022, 0.022], [12, side * 14, side * -28], jTop, wTop, 1.0, 0.005);
    pGold.addBeveledBox([base[0] + side * 0.068, base[1] + 0.012, base[2] + 0.105], [0.15, 0.022, 0.022], [-12, side * -14, side * -28], jTop, wTop, 1.0, 0.005);
    // Corner studs/rivets
    for (const rzOff of [-0.095, 0.0, 0.095]) {
      pGold.addDisc([base[0] + side * 0.145, base[1] - 0.02, base[2] + rzOff], 0.013, 0.014, 8, [0, side > 0 ? 90 : -90, 0], jMid, wMid, 1.0);
    }
    // Recessed glowing emerald Latverian arcane channel (visible from BOTH front and rear gameplay camera!)
    pRune.addBeveledBox([base[0] + side * 0.078, base[1] + 0.056, base[2] - 0.085], [0.10, 0.014, 0.016], [10, side * 10, side * -22], jTop, wTop, 1.0, 0.002);
    pRune.addBeveledBox([base[0] + side * 0.078, base[1] + 0.056, base[2] + 0.075], [0.10, 0.014, 0.016], [-10, side * -10, side * -22], jTop, wTop, 1.0, 0.002);
  }
  attachSkinnedMesh('DoomAAA_Pauldrons', [pTit, pGold, pRune]);
}

// 3. DoomAAA_GorgetClasps — High royal gorget, rear yoke clasp bar, twin front medallions & heavy chain
{
  const gTit = new SkinnedPrimBuilder(matTitanium);
  const gGold = new SkinnedPrimBuilder(matGoldTrim);
  const gRune = new SkinnedPrimBuilder(matArcaneRune);
  const jCol = [biChest, biNeck, 0, 0], wCol = [0.70, 0.30, 0, 0];
  const jCh = [biChest, 0, 0, 0], wCh = [1.0, 0, 0, 0];

  // High armored royal gorget wrapping sides & rear neck/hood base
  gTit.addCurvedPlate([0, jNeck[1] - 0.04, -0.015], 0.215, 0.175, 0.125, Math.PI * 0.62, Math.PI * 2.38, 0.022, 16, jCol, wCol, 0, 1.06, 0.35);
  gGold.addCurvedPlate([0, jNeck[1] + 0.022, -0.015], 0.224, 0.184, 0.020, Math.PI * 0.62, Math.PI * 2.38, 0.026, 16, jCol, wCol, 0, 1.02, 1.0);

  // Regal REAR mantle yoke clasp bar across shoulder blades (primary rear focal anchor — sits cleanly flush outside cape!)
  const yokeY = jChest[1] + 0.145;
  gTit.addCurvedPlate([0, yokeY, -0.04], 0.225, 0.205, 0.068, Math.PI * 1.18, Math.PI * 1.82, 0.026, 12, jCh, wCh, 4, 1.0, 0.5);
  gGold.addCurvedPlate([0, yokeY + 0.032, -0.04], 0.232, 0.212, 0.016, Math.PI * 1.16, Math.PI * 1.84, 0.028, 12, jCh, wCh, 4, 1.0, 1.0);
  gGold.addCurvedPlate([0, yokeY - 0.032, -0.04], 0.228, 0.208, 0.015, Math.PI * 1.20, Math.PI * 1.80, 0.026, 12, jCh, wCh, 4, 1.0, 1.0);
  gGold.addDisc([0, yokeY, -0.252], 0.044, 0.020, 12, [6, 0, 0], jCh, wCh, 1.0);
  gRune.addDisc([0, yokeY, -0.263], 0.020, 0.012, 10, [6, 0, 0], jCh, wCh, 1.0);
  for (const side of [1, -1]) {
    gGold.addDisc([side * 0.148, yokeY, -0.226], 0.028, 0.018, 12, [6, side * -28, 0], jCh, wCh, 1.0);
    gTit.addDisc([side * 0.151, yokeY, -0.234], 0.016, 0.012, 10, [6, side * -28, 0], jCh, wCh, 0.5);
  }

  // Twin embossed front Latverian sovereign cape medallions
  const claspY = jChest[1] + 0.145;
  for (const side of [1, -1]) {
    gGold.addDisc([side * 0.19, claspY, 0.150], 0.046, 0.024, 16, [-6, side * 18, 0], jCh, wCh, 1.0);
    gTit.addDisc([side * 0.19, claspY, 0.163], 0.032, 0.018, 12, [-6, side * 18, 0], jCh, wCh, 0.6);
    gRune.addDisc([side * 0.19, claspY, 0.172], 0.014, 0.012, 10, [-6, side * 18, 0], jCh, wCh, 1.0);
  }

  // Draped 11-link heavy gold sovereign chain across upper chest
  const links = 11;
  for (let i = 0; i < links; i++) {
    const t = i / (links - 1);
    const u = t * 2 - 1; // -1..1
    const lx = u * 0.175;
    const ly = claspY - (1 - u * u) * 0.055;
    const lz = 0.162 + (1 - u * u) * 0.026;
    const twist = (i % 2 === 0) ? 0 : 78;
    gGold.addTorus([lx, ly, lz], 0.016, 0.0055, 10, 6, [twist, u * 18, 0], jCh, wCh, 1.0);
  }
  attachSkinnedMesh('DoomAAA_GorgetClasps', [gTit, gGold, gRune]);
}

// 4. DoomAAA_WarBeltTassets — Riveted leather belt, Latverian gold crest buckle, pouches, tassets & dorsal spine
{
  const bLeath = new SkinnedPrimBuilder(matBlackLeatherIdx >= 0 ? matBlackLeatherIdx : matTitanium);
  const bTit = new SkinnedPrimBuilder(matTitanium);
  const bGold = new SkinnedPrimBuilder(matGoldTrim);
  const bRune = new SkinnedPrimBuilder(matArcaneRune);

  const beltY = jHips[1] + 0.045;
  const jBelt = [biHips, biSpine, 0, 0], wBelt = [0.65, 0.35, 0, 0];
  const jChSp = [biChest, biSpine, 0, 0], wChSp = [0.65, 0.35, 0, 0];

  // Thick leather war-belt wrapping entire waist
  bLeath.addCurvedPlate([0, beltY, 0.01], 0.228, 0.178, 0.105, 0, Math.PI * 2, 0.028, 22, jBelt, wBelt, 0, 1.0, 0.0);
  // Gold upper & lower belt piping rails
  bGold.addCurvedPlate([0, beltY + 0.046, 0.01], 0.233, 0.183, 0.014, 0, Math.PI * 2, 0.016, 22, jBelt, wBelt, 0, 1.0, 1.0);
  bGold.addCurvedPlate([0, beltY - 0.046, 0.01], 0.233, 0.183, 0.014, 0, Math.PI * 2, 0.016, 22, jBelt, wBelt, 0, 1.0, 1.0);

  // Ornate Latverian crest buckle (front)
  bGold.addBeveledBox([0, beltY, 0.192], [0.118, 0.112, 0.032], [0, 0, 0], jBelt, wBelt, 1.0, 0.009);
  bTit.addBeveledBox([0, beltY, 0.205], [0.082, 0.078, 0.024], [0, 0, 0], jBelt, wBelt, 0.6, 0.007);
  bRune.addDisc([0, beltY, 0.219], 0.020, 0.010, 8, [0, 0, 0], jBelt, wBelt, 1.0);

  // 4 armored tactical pouches on hips & rear flanks
  for (const angDeg of [62, 128, 232, 298]) {
    const rad = angDeg * DEG;
    const px = Math.sin(rad) * 0.242;
    const pz = Math.cos(rad) * 0.190 + 0.01;
    bLeath.addBeveledBox([px, beltY - 0.008, pz], [0.068, 0.088, 0.046], [0, angDeg, 0], jBelt, wBelt, 0.0, 0.006);
    bTit.addBeveledBox([px * 1.06, beltY + 0.020, pz * 1.06], [0.064, 0.028, 0.026], [0, angDeg, 0], jBelt, wBelt, 0.4, 0.004);
    bGold.addDisc([px * 1.11, beltY + 0.006, pz * 1.11], 0.010, 0.010, 6, [0, angDeg, 0], jBelt, wBelt, 1.0);
  }

  // Layered armored waist tassets (side & front-flank plates clearly visible beneath cloak)
  for (const side of [1, -1]) {
    const biTh = side > 0 ? biThL : biThR;
    const jTas = [biHips, biTh, 0, 0], wTas = [0.55, 0.45, 0, 0];
    // Sculpted curved thigh-to-waist armored tassets (rounded silhouette instead of boxy slabs!)
    bTit.addCurvedPlate([0, beltY - 0.115, 0.01], 0.242, 0.194, 0.145, Math.PI * 1.80, Math.PI * 2.20, 0.024, 8, jTas, wTas, 0, 0.94, 0.42);
    if (side < 0) {
      bTit.addCurvedPlate([0, beltY - 0.115, 0.01], 0.242, 0.194, 0.145, Math.PI * 0.80, Math.PI * 1.20, 0.024, 8, jTas, wTas, 0, 0.94, 0.42);
    }
    bGold.addCurvedPlate([0, beltY - 0.184, 0.01], 0.248, 0.200, 0.018, side > 0 ? Math.PI * 1.80 : Math.PI * 0.80, side > 0 ? Math.PI * 2.20 : Math.PI * 1.20, 0.024, 8, jTas, wTas, 0, 1.0, 1.0);
    bTit.addCurvedPlate([0, beltY - 0.110, 0.01], 0.236, 0.192, 0.120, side > 0 ? Math.PI * 0.18 : Math.PI * 0.56, side > 0 ? Math.PI * 0.44 : Math.PI * 0.82, 0.022, 6, jTas, wTas, 0, 0.94, 0.42);
    bGold.addCurvedPlate([0, beltY - 0.168, 0.01], 0.242, 0.198, 0.016, side > 0 ? Math.PI * 0.18 : Math.PI * 0.56, side > 0 ? Math.PI * 0.44 : Math.PI * 0.82, 0.022, 6, jTas, wTas, 0, 1.0, 1.0);
  }

  // Beveled dorsal spine armor ridge down back torso
  for (let i = 0; i < 4; i++) {
    const sy = jSpine[1] + 0.06 + i * 0.105;
    bTit.addBeveledBox([0, sy, -0.175 - i * 0.004], [0.088 - i * 0.006, 0.082, 0.034], [6, 0, 0], jChSp, wChSp, 0.5, 0.007);
    bGold.addBeveledBox([0, sy, -0.192 - i * 0.004], [0.026, 0.070, 0.016], [6, 0, 0], jChSp, wChSp, 1.0, 0.003);
  }
  attachSkinnedMesh('DoomAAA_WarBeltTassets', [bLeath, bTit, bGold, bRune]);
}

// 5. DoomAAA_GauntletsGreaves — Vambraces, emerald vents, knuckle plates, knee cops, shin greaves & boot spurs
{
  const gTit = new SkinnedPrimBuilder(matTitanium);
  const gGold = new SkinnedPrimBuilder(matGoldTrim);
  const gRune = new SkinnedPrimBuilder(matArcaneRune);

  for (const side of [1, -1]) {
    const fa = side > 0 ? jFaL : jFaR;
    const ha = side > 0 ? jHaL : jHaR;
    const kn = side > 0 ? jKnL : jKnR;
    const ft = side > 0 ? jFtL : jFtR;
    const biFa = side > 0 ? biFaL : biFaR;
    const biHa = side > 0 ? biHaL : biHaR;
    const biKn = side > 0 ? biKnL : biKnR;
    const biFt = side > 0 ? biFtL : biFtR;
    const jFa = [biFa, 0, 0, 0], wFa = [1, 0, 0, 0];
    const jHa = [biHa, biFa, 0, 0], wHa = [0.85, 0.15, 0, 0];
    const jKn = [biKn, 0, 0, 0], wKn = [1, 0, 0, 0];
    const jFt = [biFt, biKn, 0, 0], wFt = [0.8, 0.2, 0, 0];

    // Forearm vambrace outer ridge + emerald arcane vent + gold wrist cuff
    const midArm = vAdd(fa, [side * 0.065, 0.015, 0.135]);
    gTit.addBeveledBox([midArm[0] + side * 0.032, midArm[1] + 0.01, midArm[2]], [0.044, 0.082, 0.195], [-10, side * 26, 0], jFa, wFa, 0.45, 0.008);
    gGold.addBeveledBox([midArm[0] + side * 0.048, midArm[1] + 0.01, midArm[2] + 0.07], [0.028, 0.088, 0.024], [-10, side * 26, 0], jFa, wFa, 1.0, 0.004);
    gRune.addBeveledBox([midArm[0] + side * 0.056, midArm[1] + 0.012, midArm[2] - 0.015], [0.012, 0.016, 0.095], [-10, side * 26, 0], jFa, wFa, 1.0, 0.002);

    // Armored dorsal hand / knuckle guard
    gTit.addBeveledBox([ha[0] + side * 0.015, ha[1] + 0.018, ha[2] + 0.035], [0.074, 0.032, 0.082], [-8, side * 12, 0], jHa, wHa, 0.5, 0.006);
    gGold.addBeveledBox([ha[0] + side * 0.015, ha[1] + 0.024, ha[2] + 0.068], [0.076, 0.018, 0.020], [-8, side * 12, 0], jHa, wHa, 1.0, 0.004);

    // Sleek contoured curved-plate knee cop wrapping smoothly around front/sides of knee (zero boxy slabs!)
    gTit.addCurvedPlate([kn[0], kn[1] + 0.022, kn[2] + 0.01], 0.098, 0.104, 0.125, Math.PI * 0.12, Math.PI * 0.88, 0.022, 10, jKn, wKn, 4, 0.94, 0.50);
    gGold.addCurvedPlate([kn[0], kn[1] + 0.082, kn[2] + 0.012], 0.101, 0.108, 0.016, Math.PI * 0.12, Math.PI * 0.88, 0.022, 10, jKn, wKn, 4, 1.0, 1.0);
    gGold.addCurvedPlate([kn[0], kn[1] - 0.036, kn[2] + 0.012], 0.100, 0.106, 0.014, Math.PI * 0.14, Math.PI * 0.86, 0.020, 10, jKn, wKn, 4, 1.0, 1.0);

    // Sculpted wrap-around shin greave shell + thin central gold ridge crest
    const midShinY = (kn[1] + ft[1]) * 0.5;
    const shinH = (kn[1] - ft[1]) * 0.72;
    gTit.addCurvedPlate([kn[0], midShinY, kn[2] + 0.008], 0.092, 0.098, shinH, Math.PI * 0.16, Math.PI * 0.84, 0.018, 10, jKn, wKn, 0, 1.06, 0.42);
    gGold.addBeveledBox([kn[0], midShinY, kn[2] + 0.104], [0.016, shinH * 0.92, 0.016], [0, 0, 0], jKn, wKn, 1.0, 0.004);
    // Heavy armored boot cuff & rounded heel spur (visible beneath the pleated cape!)
    gTit.addCurvedPlate([ft[0], ft[1] + 0.06, ft[2]], 0.096, 0.110, 0.090, 0, Math.PI * 2, 0.020, 14, jFt, wFt, 0, 1.05, 0.35);
    gGold.addCurvedPlate([ft[0], ft[1] + 0.105, ft[2]], 0.100, 0.114, 0.016, 0, Math.PI * 2, 0.022, 14, jFt, wFt, 0, 1.0, 1.0);
    gTit.addCurvedPlate([ft[0], ft[1] + 0.036, ft[2] - 0.015], 0.092, 0.125, 0.058, Math.PI * 1.25, Math.PI * 1.75, 0.022, 8, jFt, wFt, -6, 0.92, 0.50);
  }
  attachSkinnedMesh('DoomAAA_GauntletsGreaves', [gTit, gGold, gRune]);
}

// ---------- Step 5.6: Recompute Smooth Normals, Analytic TANGENT (VEC4) & Baked COLOR_0 on ALL Primitives ----------
function computeGeometryChannelsForPrimitive(prim, meshName, binViewBuf) {
  const posSlice = readAccessorSlice(json, binViewBuf, prim.attributes.POSITION);
  const pos = posSlice.data;
  const vCount = posSlice.acc.count;
  const idx = readIndices(prim.indices);
  const uv = prim.attributes.TEXCOORD_0 !== undefined
    ? readAccessorSlice(json, binViewBuf, prim.attributes.TEXCOORD_0).data
    : new Float32Array(vCount * 2);

  // 1. Recompute area-weighted smooth normals (unless hard-surface builder explicitly preserved crisp face normals)
  let norm;
  if (prim._preserveNormals && prim.attributes.NORMAL !== undefined) {
    norm = readAccessorSlice(json, binViewBuf, prim.attributes.NORMAL).data;
  } else {
    norm = new Float32Array(vCount * 3);
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t], b = idx[t + 1], c = idx[t + 2];
      const ax = pos[a * 3], ay = pos[a * 3 + 1], az = pos[a * 3 + 2];
      const e1x = pos[b * 3] - ax, e1y = pos[b * 3 + 1] - ay, e1z = pos[b * 3 + 2] - az;
      const e2x = pos[c * 3] - ax, e2y = pos[c * 3 + 1] - ay, e2z = pos[c * 3 + 2] - az;
      const nx = e1y * e2z - e1z * e2y;
      const ny = e1z * e2x - e1x * e2z;
      const nz = e1x * e2y - e1y * e2x;
      norm[a * 3] += nx; norm[a * 3 + 1] += ny; norm[a * 3 + 2] += nz;
      norm[b * 3] += nx; norm[b * 3 + 1] += ny; norm[b * 3 + 2] += nz;
      norm[c * 3] += nx; norm[c * 3 + 1] += ny; norm[c * 3 + 2] += nz;
    }
    for (let i = 0; i < vCount; i++) {
      const nx = norm[i * 3], ny = norm[i * 3 + 1], nz = norm[i * 3 + 2];
      const l = Math.hypot(nx, ny, nz);
      if (l > 1e-8) { norm[i * 3] = nx / l; norm[i * 3 + 1] = ny / l; norm[i * 3 + 2] = nz / l; }
      else { norm[i * 3] = 0; norm[i * 3 + 1] = 1; norm[i * 3 + 2] = 0; }
    }
  }

  // 2. Analytic per-vertex TANGENT (VEC4 float: tangent xyz + handedness w)
  const tan1 = new Float32Array(vCount * 3);
  const tan2 = new Float32Array(vCount * 3);
  for (let t = 0; t < idx.length; t += 3) {
    const i0 = idx[t], i1 = idx[t + 1], i2 = idx[t + 2];
    const x1 = pos[i1 * 3] - pos[i0 * 3], y1 = pos[i1 * 3 + 1] - pos[i0 * 3 + 1], z1 = pos[i1 * 3 + 2] - pos[i0 * 3 + 2];
    const x2 = pos[i2 * 3] - pos[i0 * 3], y2 = pos[i2 * 3 + 1] - pos[i0 * 3 + 1], z2 = pos[i2 * 3 + 2] - pos[i0 * 3 + 2];
    const s1 = uv[i1 * 2] - uv[i0 * 2], t1 = uv[i1 * 2 + 1] - uv[i0 * 2 + 1];
    const s2 = uv[i2 * 2] - uv[i0 * 2], t2 = uv[i2 * 2 + 1] - uv[i0 * 2 + 1];
    const det = s1 * t2 - s2 * t1;
    if (Math.abs(det) < 1e-8) continue;
    const r = 1.0 / det;
    const sx = (t2 * x1 - t1 * x2) * r, sy = (t2 * y1 - t1 * y2) * r, sz = (t2 * z1 - t1 * z2) * r;
    const tx = (s1 * x2 - s2 * x1) * r, ty = (s1 * y2 - s2 * y1) * r, tz = (s1 * z2 - s2 * z1) * r;
    for (const ii of [i0, i1, i2]) {
      tan1[ii * 3] += sx; tan1[ii * 3 + 1] += sy; tan1[ii * 3 + 2] += sz;
      tan2[ii * 3] += tx; tan2[ii * 3 + 1] += ty; tan2[ii * 3 + 2] += tz;
    }
  }
  const tangents = new Float32Array(vCount * 4);
  for (let i = 0; i < vCount; i++) {
    const nx = norm[i * 3], ny = norm[i * 3 + 1], nz = norm[i * 3 + 2];
    let tx = tan1[i * 3], ty = tan1[i * 3 + 1], tz = tan1[i * 3 + 2];
    const ndt = nx * tx + ny * ty + nz * tz;
    tx -= nx * ndt; ty -= ny * ndt; tz -= nz * ndt;
    let tl = Math.hypot(tx, ty, tz);
    if (tl < 1e-6) {
      // Safe orthonormal fallback for degenerate UV verts
      const ax = Math.abs(nx) < 0.9 ? 1 : 0;
      const ay = Math.abs(nx) < 0.9 ? 0 : 1;
      tx = ny * 0 - nz * ay; ty = nz * ax - nx * 0; tz = nx * ay - ny * ax;
      tl = Math.hypot(tx, ty, tz);
      if (tl < 1e-6) { tx = 1; ty = 0; tz = 0; tl = 1; }
    }
    tx /= tl; ty /= tl; tz /= tl;
    const cx = ny * tz - nz * ty, cy = nz * tx - nx * tz, cz = nx * ty - ny * tx;
    const w = (cx * tan2[i * 3] + cy * tan2[i * 3 + 1] + cz * tan2[i * 3 + 2]) < 0 ? -1.0 : 1.0;
    tangents[i * 4] = tx; tangents[i * 4 + 1] = ty; tangents[i * 4 + 2] = tz; tangents[i * 4 + 3] = w;
  }

  // 3. Baked COLOR_0: R=AO, G=Curvature/Edge-Wear, B=Vertical Weathering Height, A=Trim/Embroidery Mask
  const curvSum = new Float32Array(vCount);
  const curvCnt = new Uint16Array(vCount);
  const nbrPos = new Float32Array(vCount * 3);
  for (let t = 0; t < idx.length; t += 3) {
    const tri = [idx[t], idx[t + 1], idx[t + 2]];
    for (let k = 0; k < 3; k++) {
      const a = tri[k], b = tri[(k + 1) % 3];
      const dot = Math.max(-1, Math.min(1,
        norm[a * 3] * norm[b * 3] + norm[a * 3 + 1] * norm[b * 3 + 1] + norm[a * 3 + 2] * norm[b * 3 + 2]
      ));
      const ang = 1.0 - dot; // 0 flat -> 1 sharp crease
      curvSum[a] += ang; curvCnt[a]++;
      curvSum[b] += ang; curvCnt[b]++;
      nbrPos[a * 3] += pos[b * 3]; nbrPos[a * 3 + 1] += pos[b * 3 + 1]; nbrPos[a * 3 + 2] += pos[b * 3 + 2];
      nbrPos[b * 3] += pos[a * 3]; nbrPos[b * 3 + 1] += pos[a * 3 + 1]; nbrPos[b * 3 + 2] += pos[a * 3 + 2];
    }
  }

  const isCapeMesh = meshName === 'Doom_Cape.002';
  const isLiningMesh = meshName === 'DoomAAA_CapeLining_Mesh';
  const colors = new Float32Array(vCount * 4);
  for (let i = 0; i < vCount; i++) {
    const px = pos[i * 3], py = pos[i * 3 + 1], pz = pos[i * 3 + 2];
    const nx = norm[i * 3], ny = norm[i * 3 + 1], nz = norm[i * 3 + 2];
    const cnt = curvCnt[i];
    const avgCurv = cnt > 0 ? Math.min(1.0, (curvSum[i] / cnt) * 3.8) : 0.0;
    // Local geometric convexity vs concavity (for AO & edge-wear!)
    let convex = 0;
    if (cnt > 0) {
      const dx = px - nbrPos[i * 3] / cnt;
      const dy = py - nbrPos[i * 3 + 1] / cnt;
      const dz = pz - nbrPos[i * 3 + 2] / cnt;
      convex = (dx * nx + dy * ny + dz * nz) * 18.0;
    }

    let ao = clamp01(0.72 + ny * 0.16 + Math.max(-0.28, Math.min(0.24, convex * 0.45)));
    let edgeWear = clamp01(avgCurv * 0.72 + Math.max(0, convex) * 0.45);
    let heightCoord = clamp01((py - 0.05) / 2.05);
    let trimMask = prim._customTrim ? prim._customTrim[i] : (edgeWear > 0.68 ? (edgeWear - 0.68) / 0.32 : 0.0);

    if (isCapeMesh && capePleatValues && capeTrimValues) {
      // Deep pleat valley occlusion (0.38 valleys -> 1.0 ridges) + inner-hood shadow around mask!
      const pleatAO = clamp01(0.68 + capePleatValues[i] * 0.34);
      const hoodInterior = (py > 1.72 && pz > 0.04 && nz < 0.15) ? 0.46 : 1.0;
      const underCollar = smoothstep(1.48, 1.62, py) * (1.0 - smoothstep(1.62, 1.70, py)) * 0.22;
      ao = clamp01(pleatAO * hoodInterior - underCollar);
      edgeWear = clamp01(Math.max(0, capePleatValues[i]) * 0.65);
      heightCoord = clamp01((py - 0.22) / 1.40);
      trimMask = capeTrimValues[i];
    } else if (isLiningMesh) {
      ao = clamp01(0.45 + Math.abs(nz) * 0.25);
      edgeWear = 0.0;
      heightCoord = clamp01((py - 0.22) / 1.40);
      trimMask = 0.0;
    } else if (meshName.startsWith('DoomAAA_')) {
      edgeWear = clamp01(Math.max(edgeWear, prim._customTrim ? prim._customTrim[i] * 0.62 : 0));
      ao = clamp01(0.76 + ny * 0.18);
    }

    colors[i * 4] = ao;
    colors[i * 4 + 1] = edgeWear;
    colors[i * 4 + 2] = heightCoord;
    colors[i * 4 + 3] = clamp01(trimMask);
  }

  prim.attributes.NORMAL = addFloatAccessor(norm, 'VEC3', 34962);
  prim.attributes.TANGENT = addFloatAccessor(tangents, 'VEC4', 34962);
  prim.attributes.COLOR_0 = addFloatAccessor(colors, 'VEC4', 34962);
  delete prim._customTrim;
  delete prim._preserveNormals;
}

// Snapshot full buffer built so far so readAccessorSlice can read all new accessors cleanly
const combinedPreBakeBuf = bb.toBuffer();
for (const mesh of json.meshes) {
  for (const prim of mesh.primitives) {
    computeGeometryChannelsForPrimitive(prim, mesh.name || '', combinedPreBakeBuf);
  }
}
console.log(`[rig_doctor_doom] Built 5 AAA skinned meshes + computed smooth normals, TANGENT & COLOR_0 across all ${json.meshes.length} meshes`);

// ---------- Step 6: Bake 8 AAA Non-Cartoony Doctor Doom Animations (30 fps) ----------
// World-frame delta Euler helper:
//   rx(+): upright leans FWD (+Z); hanging limb swings BACK (-Z); forward forearm lowers DOWN (-Y); knee bends naturally
//   rx(-): upright arches BACK (-Z); hanging limb swings FWD (+Z); forearm raises UP (+Y)
//   ry(+): twists front (+Z) toward Left (+X)
//   rz(+): abducts Left arm outward (+X); rz(-): abducts Right arm outward (-X)
function deltaPoseToLocalQ(boneIdx, eulerDeg) {
  const d = qFromEulerDeg(eulerDeg[0], eulerDeg[1], eulerDeg[2]);
  const pIdx = jointParent[boneIdx];
  const rPar = pIdx >= 0 ? boneWorldQ[pIdx] : [0, 0, 0, 1];
  const rSelf = boneWorldQ[boneIdx];
  return qNorm(qMul(qConj(rPar), qMul(d, rSelf)));
}

// Doom's raw rest pose holds both forearms raised up & forward (originally holding the green flames).
// ARM_BASE lowers both gauntlets naturally to his imposing armored flanks!
const ARM_BASE = {
  UpperArm_L: [0, 0, 7],
  UpperArm_R: [0, 0, -7],
  Forearm_L:  [62, -8, -4],
  Forearm_R:  [62, 8, 4],
  Hand_L:     [10, 0, 0],
  Hand_R:     [10, 0, 0]
};
function addArmBase(rot, weight = 1.0) {
  for (const [bone, base] of Object.entries(ARM_BASE)) {
    const cur = rot[bone] || [0, 0, 0];
    rot[bone] = [
      cur[0] + base[0] * weight,
      cur[1] + base[1] * weight,
      cur[2] + base[2] * weight
    ];
  }
}

// Subtle regal baked cape sway (Godot overrides Cape_1..3 with live inertia & leg-kick collision)
function setCape(rot, pitch1, pitch2, pitch3, roll = 0) {
  rot.Cape_1 = [pitch1, 0, roll * 0.25];
  rot.Cape_2 = [pitch2, 0, roll * 0.35];
  rot.Cape_3 = [pitch3, 0, roll * 0.40];
}

function evalAnimPose(name, t, dur) {
  const u = dur > 0 ? t / dur : 0;
  const w = u * Math.PI * 2;
  const sin = Math.sin;
  const cos = Math.cos;
  const rot = {};
  let hip = [0, 0, 0];

  if (name === 'Idle') {
    // Sovereign Latverian stillness: heavy measured breathing, lowered armored gauntlets, slow gaze
    const breath = sin(w);
    const sway = sin(w * 0.5);
    hip = [0, 0.007 * breath, 0];
    rot.Hips = [1.0, 0.8 * sway, 0];
    rot.Spine = [1.5 - 0.8 * breath, 1.0 * sway, 0];
    rot.Chest = [1.5 - 1.5 * breath, 1.2 * sway, 0];
    rot.Neck = [-1.0, -1.0 * sway, 0];
    rot.Head = [-1.5 * breath, 4.2 * sin(w - 0.4), 0];
    rot.Shoulder_L = [0, 0, 0.8 * breath];
    rot.Shoulder_R = [0, 0, -0.8 * breath];
    rot.UpperArm_L = [2 + 1.2 * breath, 0, 1.5 * breath];
    rot.UpperArm_R = [2 + 1.2 * breath, 0, -1.5 * breath];
    rot.Forearm_L = [-2 * breath, 0, 0];
    rot.Forearm_R = [-2 * breath, 0, 0];
    // Grounded broad armored stance
    rot.Thigh_L = [-2.5, 0, 2.5];
    rot.Thigh_R = [-2.5, 0, -2.5];
    rot.Shin_L = [5, 0, 0];
    rot.Shin_R = [5, 0, 0];
    rot.Foot_L = [-2.5, 0, 0];
    rot.Foot_R = [-2.5, 0, 0];
    addArmBase(rot, 1.0);
    setCape(rot, 3 + 0.8 * breath, 4 + 1.2 * breath, 5 + 1.6 * sin(w - 0.4), 1.0 * sway);
  } else if (name === 'Walk') {
    // Heavy armored Latverian warlord march — NOT a bouncy cartoon stroll!
    const s = sin(w);
    const c = cos(w);
    const weightDip = Math.abs(s);
    hip = [0.016 * s, -0.032 + 0.022 * weightDip, 0];
    rot.Hips = [2.5, -3.2 * s, 2.2 * s];
    rot.Spine = [2.5, 2.4 * s, -1.5 * s];
    rot.Chest = [2.5, 3.5 * s, -1.0 * s];
    rot.Neck = [-2.5, -2.2 * s, 0];
    rot.Head = [-1.5, -2.0 * s, 0];
    // Restrained, commanding arm swing with heavy gauntlets lowered
    rot.UpperArm_L = [11 * s, 0, 1.5];
    rot.UpperArm_R = [-11 * s, 0, -1.5];
    rot.Forearm_L = [-6 - 5 * Math.max(0, -s), 0, 0];
    rot.Forearm_R = [-6 - 5 * Math.max(0, s), 0, 0];
    // Controlled heel-strike march stride (knee max ~36°, zero cartoon hyper-bend!)
    const lSw = -s;
    const rSw = s;
    rot.Thigh_L = [19 * lSw - 2, 0, 1.5];
    rot.Thigh_R = [19 * rSw - 2, 0, -1.5];
    rot.Shin_L = [4 + 28 * Math.pow(Math.max(0, c), 1.35) + 4 * Math.max(0, lSw), 0, 0];
    rot.Shin_R = [4 + 28 * Math.pow(Math.max(0, -c), 1.35) + 4 * Math.max(0, rSw), 0, 0];
    rot.Foot_L = [-6 * lSw + 4 * Math.max(0, -c), 0, 0];
    rot.Foot_R = [-6 * rSw + 4 * Math.max(0, c), 0, 0];
    addArmBase(rot, 1.0);
    setCape(rot, 6 + 1.5 * weightDip, 8 + 2.2 * sin(2 * w - 0.5), 11 + 2.8 * sin(2 * w - 0.9), -2.5 * s);
  } else if (name === 'Run') {
    // Armored juggernaut charge: lean forward, grounded heavy hips, compact arms, strong anatomical knees
    const s = sin(w);
    const c = cos(w);
    const bounce = Math.abs(s);
    hip = [0.020 * s, -0.052 + 0.042 * bounce, 0.025];
    rot.Hips = [9, -5.5 * s, 2.8 * s];
    rot.Spine = [10, 4.5 * s, -2.0 * s];
    rot.Chest = [13, 6.0 * s, -1.5 * s];
    rot.Neck = [-12, -3.5 * s, 0];
    rot.Head = [-10, -2.5 * s, 0];
    // Compact armored bent-arm drive (not flailing windmills!)
    rot.UpperArm_L = [26 * s, 0, 2];
    rot.UpperArm_R = [-26 * s, 0, -2];
    rot.Forearm_L = [-34 - 10 * Math.max(0, -s), 0, 0];
    rot.Forearm_R = [-34 - 10 * Math.max(0, s), 0, 0];
    // Grounded powerful stride: knee bends cleanly forward (~56° peak)
    const lSw = -s;
    const rSw = s;
    rot.Thigh_L = [32 * lSw - 8, 0, 1.5];
    rot.Thigh_R = [32 * rSw - 8, 0, -1.5];
    rot.Shin_L = [8 + 44 * Math.pow(Math.max(0, c), 1.2) + 4 * Math.max(0, lSw), 0, 0];
    rot.Shin_R = [8 + 44 * Math.pow(Math.max(0, -c), 1.2) + 4 * Math.max(0, rSw), 0, 0];
    rot.Foot_L = [8 * lSw + 4 * Math.max(0, c), 0, 0];
    rot.Foot_R = [8 * rSw + 4 * Math.max(0, -c), 0, 0];
    addArmBase(rot, 0.85);
    setCape(rot, 5 + 1.8 * bounce, 8 + 2.4 * sin(2 * w - 0.5), 11 + 3.0 * sin(2 * w - 0.9), -3.2 * s);
  } else if (name === 'Strafe_Left') {
    // Authentic heavy Latverian lateral strafe LEFT (+X):
    // Lower body angles +34° toward travel; upper torso counter-twists onto forward target.
    const s = sin(w);
    const c = cos(w);
    const lift = Math.abs(s);
    const leadPhase = Math.max(0, s);
    const pushPhase = Math.max(0, -s);
    const drawKneeL = Math.pow(Math.max(0, c), 1.2);
    const drawKneeR = Math.pow(Math.max(0, -c), 1.2);
    hip = [0.040 * s, -0.044 + 0.028 * lift, 0];
    rot.Hips = [3, 34, -3.5 + 1.8 * s];
    rot.Spine = [4, -14, 1.5 - 0.8 * s];
    rot.Chest = [4, -18, 1.2 - 0.6 * s];
    rot.Neck = [-3, -2, 0];
    rot.Head = [-1, 0, 0];
    // Compact armored arms braced for sideways combat footing
    rot.UpperArm_L = [4 + 6 * s, 0, 6 + 4 * leadPhase];
    rot.UpperArm_R = [4 - 6 * s, 0, -4 - 3 * pushPhase];
    rot.Forearm_L = [-10 - 6 * leadPhase, 0, 0];
    rot.Forearm_R = [-10 - 6 * pushPhase, 0, 0];
    // True lateral stepping legs — Left leads outward (+X), Right pushes & draws underneath without crossing!
    rot.Thigh_L = [-12 * leadPhase - 3, 0, 14 + 16 * leadPhase];
    rot.Thigh_R = [-8 * pushPhase - 2, 0, -10 - 12 * pushPhase];
    rot.Shin_L = [8 + 30 * drawKneeL + 8 * leadPhase, 0, 0];
    rot.Shin_R = [10 + 36 * drawKneeR + 6 * pushPhase, 0, 0];
    rot.Foot_L = [-4 * leadPhase, 0, -6 * leadPhase];
    rot.Foot_R = [-4 * pushPhase, 0, 6 * pushPhase];
    addArmBase(rot, 0.92);
    // Heavy wool cape trails rightward (-X) opposite travel direction
    setCape(rot, 5 + 1.6 * lift, 8 + 2.2 * lift, 11 + 2.8 * lift, 7.5 + 3.0 * s);
  } else if (name === 'Strafe_Right') {
    // Exact horizontal mirror of Strafe_Left: travel RIGHT (-X), torso locked forward (+Z).
    const s = sin(w);
    const c = cos(w);
    const lift = Math.abs(s);
    const leadPhase = Math.max(0, s);
    const pushPhase = Math.max(0, -s);
    const drawKneeR = Math.pow(Math.max(0, c), 1.2);
    const drawKneeL = Math.pow(Math.max(0, -c), 1.2);
    hip = [-0.040 * s, -0.044 + 0.028 * lift, 0];
    rot.Hips = [3, -34, 3.5 - 1.8 * s];
    rot.Spine = [4, 14, -1.5 + 0.8 * s];
    rot.Chest = [4, 18, -1.2 + 0.6 * s];
    rot.Neck = [-3, 2, 0];
    rot.Head = [-1, 0, 0];
    rot.UpperArm_R = [4 + 6 * s, 0, -6 - 4 * leadPhase];
    rot.UpperArm_L = [4 - 6 * s, 0, 4 + 3 * pushPhase];
    rot.Forearm_R = [-10 - 6 * leadPhase, 0, 0];
    rot.Forearm_L = [-10 - 6 * pushPhase, 0, 0];
    rot.Thigh_R = [-12 * leadPhase - 3, 0, -14 - 16 * leadPhase];
    rot.Thigh_L = [-8 * pushPhase - 2, 0, 10 + 12 * pushPhase];
    rot.Shin_R = [8 + 30 * drawKneeR + 8 * leadPhase, 0, 0];
    rot.Shin_L = [10 + 36 * drawKneeL + 6 * pushPhase, 0, 0];
    rot.Foot_R = [-4 * leadPhase, 0, 6 * leadPhase];
    rot.Foot_L = [-4 * pushPhase, 0, -6 * pushPhase];
    addArmBase(rot, 0.92);
    // Heavy wool cape trails leftward (+X) opposite travel direction
    setCape(rot, 5 + 1.6 * lift, 8 + 2.2 * lift, 11 + 2.8 * lift, -7.5 - 3.0 * s);
  } else if (name === 'Walk_Back') {
    // Heavy armored combat backpedal: grounded hips, forward-braced torso, lifted knees on retreat.
    const s = sin(w);
    const c = cos(w);
    const weightDip = Math.abs(s);
    const lSw = s;
    const rSw = -s;
    hip = [0.014 * s, -0.036 + 0.022 * weightDip, -0.012];
    rot.Hips = [-3, -3.5 * s, 1.8 * s];
    rot.Spine = [3, 2.5 * s, -1.2 * s];
    rot.Chest = [5, 3.5 * s, -0.8 * s];
    rot.Neck = [-2, -2.0 * s, 0];
    rot.Head = [-1, -2.0 * s, 0];
    rot.UpperArm_L = [-8 * s, 0, 2];
    rot.UpperArm_R = [8 * s, 0, -2];
    rot.Forearm_L = [-10 - 5 * Math.max(0, s), 0, 0];
    rot.Forearm_R = [-10 - 5 * Math.max(0, -s), 0, 0];
    rot.Thigh_L = [17 * lSw - 2, 0, 2];
    rot.Thigh_R = [17 * rSw - 2, 0, -2];
    rot.Shin_L = [8 + 34 * Math.pow(Math.max(0, -c), 1.25) + 4 * Math.max(0, -lSw), 0, 0];
    rot.Shin_R = [8 + 34 * Math.pow(Math.max(0, c), 1.25) + 4 * Math.max(0, -rSw), 0, 0];
    rot.Foot_L = [-5 * lSw + 4 * Math.max(0, c), 0, 0];
    rot.Foot_R = [-5 * rSw + 4 * Math.max(0, -c), 0, 0];
    addArmBase(rot, 0.95);
    setCape(rot, 2.5 + 1.0 * weightDip, 4 + 1.4 * weightDip, 5 + 1.8 * weightDip, -2.0 * s);
  } else if (name === 'Jump') {
    // Controlled sovereign vault — poised, armored, never goofy star-jump
    const arc = sin(u * Math.PI);
    hip = [0, 0.11 * arc, 0];
    rot.Hips = [4 * arc, 0, 0];
    rot.Spine = [5 * arc, 0, 0];
    rot.Chest = [-2 * arc, 0, 0];
    rot.Head = [-5 * arc, 0, 0];
    rot.UpperArm_L = [12 * arc, 0, 16 * arc];
    rot.UpperArm_R = [12 * arc, 0, -16 * arc];
    rot.Forearm_L = [-14 * arc, 0, 0];
    rot.Forearm_R = [-14 * arc, 0, 0];
    rot.Thigh_L = [-36 * arc, 0, 3];
    rot.Shin_L = [52 * arc, 0, 0];
    rot.Foot_L = [14 * arc, 0, 0];
    rot.Thigh_R = [12 * arc, 0, -3];
    rot.Shin_R = [24 * arc, 0, 0];
    rot.Foot_R = [20 * arc, 0, 0];
    addArmBase(rot, 0.92);
    setCape(rot, 10 + 10 * arc, 14 + 14 * arc, 18 + 16 * arc, 0);
  } else if (name === 'Fly_Hover') {
    // Levitating Sorcerer-Monarch hover — cold effortless mastery
    const bob = sin(w);
    const sway = sin(w * 0.5);
    hip = [0.015 * sway, 0.15 + 0.045 * bob, 0];
    rot.Hips = [-3 + 1.5 * bob, 2 * sway, 1.5 * sway];
    rot.Spine = [2 - 1.2 * bob, -1.5 * sway, -1.0 * sway];
    rot.Chest = [-4 - 1.5 * bob, 0, -0.8 * sway];
    rot.Neck = [2, 0, 0];
    rot.Head = [4 + 1.2 * bob, 3.5 * sway, 0];
    rot.Shoulder_L = [0, 0, 2];
    rot.Shoulder_R = [0, 0, -2];
    rot.UpperArm_L = [10 + 3 * bob, 0, 15 + 2 * bob];
    rot.UpperArm_R = [10 + 3 * bob, 0, -15 - 2 * bob];
    rot.Forearm_L = [14 + 3 * bob, 0, 6];
    rot.Forearm_R = [14 + 3 * bob, 0, -6];
    rot.Hand_L = [-10, 0, 0];
    rot.Hand_R = [-10, 0, 0];
    rot.Thigh_L = [8 + 3 * bob, 0, 3];
    rot.Shin_L = [12 + 4 * bob, 0, 0];
    rot.Foot_L = [20, 0, 0];
    rot.Thigh_R = [14 - 2.5 * bob, 0, -3];
    rot.Shin_R = [20 + 4 * bob, 0, 0];
    rot.Foot_R = [22, 0, 0];
    addArmBase(rot, 0.65);
    setCape(rot, 10 + 2.5 * bob, 15 + 3.5 * sin(w - 0.5), 20 + 4.5 * sin(w - 0.9), 2.5 * sway);
  } else if (name === 'Attack_Primary') {
    // Ruthless snapping right-gauntlet arcane bolt thrust straight forward!
    let k;
    if (u < 0.22) k = 1 - Math.pow(Math.max(0, 1 - u / 0.22), 3);
    else if (u < 0.44) k = 1.0 - 0.08 * ((u - 0.22) / 0.22);
    else k = 0.92 * Math.pow(Math.max(0, 1 - (u - 0.44) / 0.56), 1.8);
    hip = [0, -0.025 * k, 0.03 * k];
    rot.Spine = [4 * k, 7 * k, 0];
    rot.Chest = [4 * k, 10 * k, 0];
    rot.Neck = [-2 * k, -7 * k, 0];
    rot.Head = [-2 * k, -9 * k, 0];
    // Right arm thrusts straight forward (+Z) horizontally at shoulder height
    rot.Shoulder_R = [0, -10 * k, -2 * k];
    rot.UpperArm_R = [-80 * k, 0, 4 * k];
    rot.Forearm_R = [76 * k, 18 * k, 0];
    rot.Hand_R = [8 * k, 0, 0];
    // Left arm stays heavy & disciplined at side guard
    rot.UpperArm_L = [14 * k, 0, 6 * k];
    rot.Forearm_L = [-8 * k, 0, 0];
    rot.Thigh_L = [-8 * k, 0, 2.5];
    rot.Thigh_R = [8 * k, 0, -2.5];
    rot.Shin_L = [14 * k, 0, 0];
    rot.Shin_R = [10 * k, 0, 0];
    addArmBase(rot, 1.0 - 0.85 * k);
    setCape(rot, 6 + 6 * k, 9 + 9 * k, 12 + 12 * k, -3 * k);
  } else if (name === 'Attack_Heavy') {
    // Twin-gauntlet Arcane Annihilation: coiled inward gather -> commanding dual forward blast
    let wind = 0, blast = 0;
    if (u < 0.28) {
      wind = sin((u / 0.28) * Math.PI * 0.5);
    } else if (u < 0.60) {
      const p = (u - 0.28) / 0.32;
      blast = p < 0.25 ? (1 - Math.pow(Math.max(0, 1 - p / 0.25), 3)) : 1.0;
    } else {
      blast = Math.pow(Math.max(0, 1 - (u - 0.60) / 0.40), 1.8);
    }
    hip = [0, -0.045 * wind + 0.015 * blast, -0.03 * wind + 0.04 * blast];
    rot.Spine = [7 * wind + 6 * blast, 0, 0];
    rot.Chest = [8 * wind + 8 * blast, 0, 0];
    rot.Head = [-5 * wind - 6 * blast, 0, 0];
    rot.Shoulder_L = [0, -10 * wind + 10 * blast, 2 * blast];
    rot.Shoulder_R = [0, 10 * wind - 10 * blast, -2 * blast];
    rot.UpperArm_L = [-24 * wind - 74 * blast, 0, 12 * wind - 6 * blast];
    rot.UpperArm_R = [-24 * wind - 74 * blast, 0, -12 * wind + 6 * blast];
    rot.Forearm_L = [-22 * wind + 70 * blast, -18 * blast, 0];
    rot.Forearm_R = [-22 * wind + 70 * blast, 18 * blast, 0];
    rot.Hand_L = [8 * blast, 0, 0];
    rot.Hand_R = [8 * blast, 0, 0];
    rot.Thigh_L = [-12 * wind - 6 * blast, 0, 4];
    rot.Thigh_R = [-12 * wind + 6 * blast, 0, -4];
    rot.Shin_L = [18 * wind + 12 * blast, 0, 0];
    rot.Shin_R = [18 * wind + 8 * blast, 0, 0];
    addArmBase(rot, Math.max(0, 1.0 - 0.9 * Math.max(wind, blast)));
    setCape(rot, 6 + 10 * blast, 10 + 14 * blast, 14 + 18 * blast, 0);
  } else if (name === 'Attack_Ult') {
    // Doomsday Cataclysm: sovereign levitation -> gather power -> wide imperious skyward command flare
    let charge = 0, flare = 0;
    if (u < 0.30) {
      charge = sin((u / 0.30) * Math.PI * 0.5);
    } else if (u < 0.70) {
      const p = (u - 0.30) / 0.40;
      flare = p < 0.22 ? (1 - Math.pow(Math.max(0, 1 - p / 0.22), 3)) : 1.0;
    } else {
      flare = Math.pow(Math.max(0, 1 - (u - 0.70) / 0.30), 1.8);
    }
    hip = [0, 0.20 * (charge * 0.45 + flare), 0];
    rot.Spine = [8 * charge - 5 * flare, 0, 0];
    rot.Chest = [10 * charge - 12 * flare, 0, 0];
    rot.Head = [6 * charge - 14 * flare, 0, 0];
    rot.UpperArm_L = [-42 * charge - 28 * flare, -14 * charge, -8 * charge + 56 * flare];
    rot.UpperArm_R = [-42 * charge - 28 * flare, 14 * charge, 8 * charge - 56 * flare];
    rot.Forearm_L = [-32 * charge + 32 * flare, 0, -12 * charge + 10 * flare];
    rot.Forearm_R = [-32 * charge + 32 * flare, 0, 12 * charge - 10 * flare];
    rot.Thigh_L = [-22 * charge + 10 * flare, 0, 4 + 5 * flare];
    rot.Thigh_R = [-14 * charge + 16 * flare, 0, -4 - 5 * flare];
    rot.Shin_L = [36 * charge + 14 * flare, 0, 0];
    rot.Shin_R = [22 * charge + 20 * flare, 0, 0];
    rot.Foot_L = [16 * flare, 0, 0];
    rot.Foot_R = [20 * flare, 0, 0];
    addArmBase(rot, Math.max(0, 1.0 - 0.85 * Math.max(charge, flare)));
    setCape(rot, 10 + 14 * flare, 16 + 18 * flare, 22 + 22 * flare, 0);
  }

  return { hip, rot };
}

const FPS = 30;
const ANIM_SPECS = [
  { name: 'Idle',           dur: 3.20, loop: true },
  { name: 'Walk',           dur: 1.36, loop: true },
  { name: 'Run',            dur: 0.76, loop: true },
  { name: 'Strafe_Left',    dur: 0.92, loop: true },
  { name: 'Strafe_Right',   dur: 0.92, loop: true },
  { name: 'Walk_Back',      dur: 0.96, loop: true },
  { name: 'Jump',           dur: 0.95, loop: false },
  { name: 'Fly_Hover',      dur: 2.20, loop: true },
  { name: 'Attack_Primary', dur: 0.50, loop: false },
  { name: 'Attack_Heavy',   dur: 0.95, loop: false },
  { name: 'Attack_Ult',     dur: 1.35, loop: false }
];

// Forward kinematics evaluator starting from Doom_Armature identity
function evalBoneWorldPositions(pose) {
  const worldPos = new Array(totalJointCount);
  const worldQ = new Array(totalJointCount);
  const visit = (i) => {
    if (worldQ[i]) return;
    const p = jointParent[i];
    const euler = pose.rot[BONE_NAMES[i]] || [0, 0, 0];
    const lq = deltaPoseToLocalQ(i, euler);
    const lt = i === BONE_INDEX.Hips
      ? vAdd(boneLocalT[i], p >= 0 ? qRotateVec(qConj(boneWorldQ[p]), pose.hip) : pose.hip)
      : boneLocalT[i];
    if (p < 0) {
      worldPos[i] = [...lt];
      worldQ[i] = lq;
    } else {
      visit(p);
      worldPos[i] = vAdd(worldPos[p], qRotateVec(worldQ[p], lt));
      worldQ[i] = qNorm(qMul(worldQ[p], lq));
    }
  };
  for (let i = 0; i < totalJointCount; i++) visit(i);
  return worldPos;
}

// Compute knee flexion angle in degrees (0 = straight, + = natural backward shin bend)
function kneeFlexionDeg(wp, thighIdx, shinIdx, footIdx) {
  const u = vNorm(vSub(wp[shinIdx], wp[thighIdx]));
  const l = vNorm(vSub(wp[footIdx], wp[shinIdx]));
  const cosA = Math.max(-1, Math.min(1, vDot(u, l)));
  return Math.acos(cosA) / DEG;
}

// ---------- Automated FK & Rig Sanity Checks ----------
const checks = [];
const assertCheck = (ok, msg) => {
  if (!ok) throw new Error(`FK CHECK FAILED: ${msg}`);
  checks.push(msg);
};

// 1. Flame core completely stripped
assertCheck(
  !json.nodes.some((n) => n.name && n.name.includes('MysticFlameCore')),
  '0 MysticFlameCore nodes'
);
assertCheck(
  !json.meshes.some((m) => m.name && m.name.includes('Flame_Core')),
  '0 Flame_Core meshes'
);
assertCheck(
  !json.materials.some((m) => m.name && m.name.includes('MysticFlameCore')),
  '0 MysticFlameCore materials'
);

// 2. Skeleton count & cape bones
assertCheck(skin.joints.length === 23, `23 skin joints (actual=${skin.joints.length})`);
assertCheck(
  BONE_INDEX.Cape_1 !== undefined && BONE_INDEX.Cape_2 !== undefined && BONE_INDEX.Cape_3 !== undefined,
  'Native Cape_1..3 present'
);

// 3. Idle lowered arms & planted feet (scaled for taller heroic ~2.18m Doom skeleton)
const idleMid = evalBoneWorldPositions(evalAnimPose('Idle', 0.8, 3.2));
const hl = idleMid[BONE_INDEX.Hand_L];
const hr = idleMid[BONE_INDEX.Hand_R];
assertCheck(
  hl[1] >= 0.90 && hl[1] <= 1.28 && hr[1] >= 0.90 && hr[1] <= 1.28,
  `Idle hands lowered (L.y=${hl[1].toFixed(3)}, R.y=${hr[1].toFixed(3)})`
);
assertCheck(
  hl[2] <= 0.28 && hr[2] <= 0.28,
  `Idle hands tucked back near flanks (L.z=${hl[2].toFixed(3)}, R.z=${hr[2].toFixed(3)})`
);
assertCheck(
  idleMid[BONE_INDEX.Foot_L][1] >= 0.0 && idleMid[BONE_INDEX.Foot_R][1] >= 0.0,
  `Idle feet grounded (L.y=${idleMid[BONE_INDEX.Foot_L][1].toFixed(3)}, R.y=${idleMid[BONE_INDEX.Foot_R][1].toFixed(3)})`
);

// 4. Walk forward knee bend & grounded weight
let walkMaxKnee = 0;
for (let s = 0; s < 32; s++) {
  const wp = evalBoneWorldPositions(evalAnimPose('Walk', (s / 32) * 1.36, 1.36));
  walkMaxKnee = Math.max(
    walkMaxKnee,
    kneeFlexionDeg(wp, BONE_INDEX.Thigh_L, BONE_INDEX.Shin_L, BONE_INDEX.Foot_L),
    kneeFlexionDeg(wp, BONE_INDEX.Thigh_R, BONE_INDEX.Shin_R, BONE_INDEX.Foot_R)
  );
}
const walkSwing = evalBoneWorldPositions(evalAnimPose('Walk', 0.34, 1.36));
assertCheck(
  walkSwing[BONE_INDEX.Shin_L][2] > walkSwing[BONE_INDEX.Thigh_L][2],
  `Walk Shin_L bends forward (kneeZ=${walkSwing[BONE_INDEX.Shin_L][2].toFixed(3)} > thighZ=${walkSwing[BONE_INDEX.Thigh_L][2].toFixed(3)})`
);
const walkBack = evalBoneWorldPositions(evalAnimPose('Walk', 1.02, 1.36));
assertCheck(
  walkBack[BONE_INDEX.Foot_L][2] < walkBack[BONE_INDEX.Shin_L][2] + 0.05,
  `Walk Shin_L no hyperextension (footZ=${walkBack[BONE_INDEX.Foot_L][2].toFixed(3)}, kneeZ=${walkBack[BONE_INDEX.Shin_L][2].toFixed(3)})`
);
assertCheck(
  walkMaxKnee >= 20 && walkMaxKnee <= 45,
  `Walk knee flexion heavy/grounded (max=${walkMaxKnee.toFixed(1)}°)`
);

// 5. Run grounded hips & anatomical knee bend
let runMaxKnee = 0;
let runMinHipY = 99;
let runMaxHipY = -99;
for (let s = 0; s < 32; s++) {
  const wp = evalBoneWorldPositions(evalAnimPose('Run', (s / 32) * 0.76, 0.76));
  runMinHipY = Math.min(runMinHipY, wp[BONE_INDEX.Hips][1]);
  runMaxHipY = Math.max(runMaxHipY, wp[BONE_INDEX.Hips][1]);
  runMaxKnee = Math.max(
    runMaxKnee,
    kneeFlexionDeg(wp, BONE_INDEX.Thigh_L, BONE_INDEX.Shin_L, BONE_INDEX.Foot_L),
    kneeFlexionDeg(wp, BONE_INDEX.Thigh_R, BONE_INDEX.Shin_R, BONE_INDEX.Foot_R)
  );
}
assertCheck(
  runMaxHipY - runMinHipY <= 0.07 && runMinHipY < 1.07,
  `Run hips heavy/grounded (y=${runMinHipY.toFixed(3)}..${runMaxHipY.toFixed(3)})`
);
assertCheck(
  runMaxKnee >= 38 && runMaxKnee <= 66,
  `Run knee flexion anatomical (max=${runMaxKnee.toFixed(1)}°)`
);

// 6. Strafe_Left / Strafe_Right lateral step & zero leg crossover checks
let slMaxFootLX = -99, slMinSep = 99, slMinFootY = 99, slMaxKnee = 0;
for (let s = 0; s < 32; s++) {
  const wp = evalBoneWorldPositions(evalAnimPose('Strafe_Left', (s / 32) * 0.92, 0.92));
  const fl = wp[BONE_INDEX.Foot_L];
  const fr = wp[BONE_INDEX.Foot_R];
  slMaxFootLX = Math.max(slMaxFootLX, fl[0]);
  slMinSep = Math.min(slMinSep, fl[0] - fr[0]);
  slMinFootY = Math.min(slMinFootY, fl[1], fr[1]);
  slMaxKnee = Math.max(
    slMaxKnee,
    kneeFlexionDeg(wp, BONE_INDEX.Thigh_L, BONE_INDEX.Shin_L, BONE_INDEX.Foot_L),
    kneeFlexionDeg(wp, BONE_INDEX.Thigh_R, BONE_INDEX.Shin_R, BONE_INDEX.Foot_R)
  );
}
assertCheck(
  slMaxFootLX > 0.34 && slMinSep > 0.06 && slMinFootY >= 0.04 && slMaxKnee <= 64,
  `Strafe_Left lateral step ok (maxLX=${slMaxFootLX.toFixed(3)}, minSep=${slMinSep.toFixed(3)}, minY=${slMinFootY.toFixed(3)}, maxKnee=${slMaxKnee.toFixed(1)}°)`
);

let srMinFootRX = 99, srMinSep = 99, srMinFootY = 99, srMaxKnee = 0;
for (let s = 0; s < 32; s++) {
  const wp = evalBoneWorldPositions(evalAnimPose('Strafe_Right', (s / 32) * 0.92, 0.92));
  const fl = wp[BONE_INDEX.Foot_L];
  const fr = wp[BONE_INDEX.Foot_R];
  srMinFootRX = Math.min(srMinFootRX, fr[0]);
  srMinSep = Math.min(srMinSep, fl[0] - fr[0]);
  srMinFootY = Math.min(srMinFootY, fl[1], fr[1]);
  srMaxKnee = Math.max(
    srMaxKnee,
    kneeFlexionDeg(wp, BONE_INDEX.Thigh_L, BONE_INDEX.Shin_L, BONE_INDEX.Foot_L),
    kneeFlexionDeg(wp, BONE_INDEX.Thigh_R, BONE_INDEX.Shin_R, BONE_INDEX.Foot_R)
  );
}
assertCheck(
  srMinFootRX < -0.34 && srMinSep > 0.06 && srMinFootY >= 0.04 && srMaxKnee <= 64,
  `Strafe_Right lateral step ok (minRX=${srMinFootRX.toFixed(3)}, minSep=${srMinSep.toFixed(3)}, minY=${srMinFootY.toFixed(3)}, maxKnee=${srMaxKnee.toFixed(1)}°)`
);

// 7. Walk_Back grounded feet & anatomical knee flexion
let wbMinFootY = 99, wbMaxKnee = 0;
for (let s = 0; s < 32; s++) {
  const wp = evalBoneWorldPositions(evalAnimPose('Walk_Back', (s / 32) * 0.96, 0.96));
  wbMinFootY = Math.min(wbMinFootY, wp[BONE_INDEX.Foot_L][1], wp[BONE_INDEX.Foot_R][1]);
  wbMaxKnee = Math.max(
    wbMaxKnee,
    kneeFlexionDeg(wp, BONE_INDEX.Thigh_L, BONE_INDEX.Shin_L, BONE_INDEX.Foot_L),
    kneeFlexionDeg(wp, BONE_INDEX.Thigh_R, BONE_INDEX.Shin_R, BONE_INDEX.Foot_R)
  );
}
assertCheck(
  wbMinFootY >= 0.04 && wbMaxKnee >= 20 && wbMaxKnee <= 56,
  `Walk_Back grounded/anatomical (minY=${wbMinFootY.toFixed(3)}, maxKnee=${wbMaxKnee.toFixed(1)}°)`
);

// 8. Attack_Primary forward right gauntlet thrust
const primPeak = evalBoneWorldPositions(evalAnimPose('Attack_Primary', 0.14, 0.50));
assertCheck(
  primPeak[BONE_INDEX.Hand_R][2] > 0.50,
  `Attack_Primary Hand_R thrust (z=${primPeak[BONE_INDEX.Hand_R][2].toFixed(3)})`
);

// 9. Fly_Hover elevated hips
const flyMid = evalBoneWorldPositions(evalAnimPose('Fly_Hover', 0.55, 2.20));
assertCheck(
  flyMid[BONE_INDEX.Hips][1] >= 1.22,
  `Fly_Hover Hips elevated (y=${flyMid[BONE_INDEX.Hips][1].toFixed(3)})`
);

// 10. Strict AAA proportions, tangents, baked COLOR_0 & hard-surface mesh checks
const finalCheckBuf = bb.toBuffer();
let minBX = 1e9, maxBX = -1e9, minBY = 1e9, maxBY = -1e9, minBZ = 1e9, maxBZ = -1e9;
let primsTotal = 0, primsTan = 0, primsCol = 0, totalTris = 0;
for (const m of json.meshes) {
  for (const p of m.primitives) {
    primsTotal++;
    const pa = json.accessors[p.attributes.POSITION];
    if (pa.min && pa.max) {
      minBX = Math.min(minBX, pa.min[0]); maxBX = Math.max(maxBX, pa.max[0]);
      minBY = Math.min(minBY, pa.min[1]); maxBY = Math.max(maxBY, pa.max[1]);
      minBZ = Math.min(minBZ, pa.min[2]); maxBZ = Math.max(maxBZ, pa.max[2]);
    }
    if (p.attributes.TANGENT !== undefined) primsTan++;
    if (p.attributes.COLOR_0 !== undefined) primsCol++;
    if (p.indices !== undefined) totalTris += json.accessors[p.indices].count / 3;
    const wSlice = readAccessorSlice(json, finalCheckBuf, p.attributes.WEIGHTS_0).data;
    for (let vi = 0; vi < pa.count; vi++) {
      const ws = wSlice[vi * 4] + wSlice[vi * 4 + 1] + wSlice[vi * 4 + 2] + wSlice[vi * 4 + 3];
      if (!Number.isFinite(ws) || ws < 0.95 || ws > 1.05) {
        throw new Error(`Invalid WEIGHTS_0 sum=${ws} in mesh ${m.name} vert ${vi}`);
      }
    }
  }
}
const bboxH = maxBY - minBY;
const bboxW = maxBX - minBX;
const bboxD = maxBZ - minBZ;
const hwRatio = bboxH / Math.max(0.001, bboxW);
assertCheck(bboxH >= 2.10, `AAA heroic height >= 2.10m (actual=${bboxH.toFixed(3)}m)`);
assertCheck(bboxW <= 1.15, `AAA sleek cape width <= 1.15m (actual=${bboxW.toFixed(3)}m)`);
assertCheck(hwRatio >= 1.85, `AAA H/W ratio >= 1.85 (actual=${hwRatio.toFixed(2)}, depth=${bboxD.toFixed(3)}m, tris=${Math.round(totalTris)})`);
assertCheck(primsTan === primsTotal && primsCol === primsTotal, `100% TANGENT & COLOR_0 (${primsTan}/${primsTotal})`);
for (const req of ['DoomAAA_CapeLining', 'DoomAAA_Pauldrons', 'DoomAAA_GorgetClasps', 'DoomAAA_WarBeltTassets', 'DoomAAA_GauntletsGreaves']) {
  assertCheck(json.nodes.some((n) => n.name === req), `Hard-surface mesh present: ${req}`);
}

// 8. Export all 8 animations at 30 fps
let nanCount = 0;
json.animations = [];
for (const spec of ANIM_SPECS) {
  const numSamples = Math.max(2, Math.round(spec.dur * FPS)) + 1;
  const times = new Float32Array(numSamples);
  for (let s = 0; s < numSamples; s++) times[s] = (s / (numSamples - 1)) * spec.dur;

  const timeBv = bb.appendBuffer(Buffer.from(times.buffer));
  const timeBvIdx = json.bufferViews.length;
  json.bufferViews.push(timeBv);
  const timeAccIdx = json.accessors.length;
  json.accessors.push({
    bufferView: timeBvIdx,
    componentType: 5126,
    count: numSamples,
    type: 'SCALAR',
    min: [times[0]],
    max: [times[numSamples - 1]]
  });

  const samplers = [];
  const channels = [];

  // Hips translation channel (transform world-frame hip offset into Root's local frame!)
  const hipTrans = new Float32Array(numSamples * 3);
  const hipsParent = jointParent[BONE_INDEX.Hips];
  const hipsParentQi = hipsParent >= 0 ? qConj(boneWorldQ[hipsParent]) : [0, 0, 0, 1];
  for (let s = 0; s < numSamples; s++) {
    const t = spec.loop && s === numSamples - 1 ? 0 : times[s];
    const pose = evalAnimPose(spec.name, t, spec.dur);
    const p = vAdd(boneLocalT[BONE_INDEX.Hips], qRotateVec(hipsParentQi, pose.hip));
    hipTrans[s * 3 + 0] = p[0];
    hipTrans[s * 3 + 1] = p[1];
    hipTrans[s * 3 + 2] = p[2];
    if (!Number.isFinite(p[0]) || !Number.isFinite(p[1]) || !Number.isFinite(p[2])) nanCount++;
  }
  const htBv = bb.appendBuffer(Buffer.from(hipTrans.buffer));
  const htBvIdx = json.bufferViews.length;
  json.bufferViews.push(htBv);
  const htAccIdx = json.accessors.length;
  json.accessors.push({ bufferView: htBvIdx, componentType: 5126, count: numSamples, type: 'VEC3' });
  samplers.push({ input: timeAccIdx, interpolation: 'LINEAR', output: htAccIdx });
  channels.push({ sampler: samplers.length - 1, target: { node: jointNodeIndices[BONE_INDEX.Hips], path: 'translation' } });

  // Rotation channels for all non-Root joints (indices 1..22)
  for (let bi = 1; bi < totalJointCount; bi++) {
    const rots = new Float32Array(numSamples * 4);
    let prevQ = null;
    for (let s = 0; s < numSamples; s++) {
      const t = spec.loop && s === numSamples - 1 ? 0 : times[s];
      const pose = evalAnimPose(spec.name, t, spec.dur);
      const euler = pose.rot[BONE_NAMES[bi]] || [0, 0, 0];
      let q = deltaPoseToLocalQ(bi, euler);
      if (prevQ && qDot(prevQ, q) < 0) q = [-q[0], -q[1], -q[2], -q[3]];
      prevQ = q;
      if (!Number.isFinite(q[0]) || !Number.isFinite(q[1]) || !Number.isFinite(q[2]) || !Number.isFinite(q[3])) nanCount++;
      rots[s * 4 + 0] = q[0];
      rots[s * 4 + 1] = q[1];
      rots[s * 4 + 2] = q[2];
      rots[s * 4 + 3] = q[3];
    }
    const rBv = bb.appendBuffer(Buffer.from(rots.buffer));
    const rBvIdx = json.bufferViews.length;
    json.bufferViews.push(rBv);
    const rAccIdx = json.accessors.length;
    json.accessors.push({ bufferView: rBvIdx, componentType: 5126, count: numSamples, type: 'VEC4' });
    samplers.push({ input: timeAccIdx, interpolation: 'LINEAR', output: rAccIdx });
    channels.push({ sampler: samplers.length - 1, target: { node: jointNodeIndices[bi], path: 'rotation' } });
  }

  json.animations.push({ name: spec.name, samplers, channels });
}

if (nanCount > 0) throw new Error(`Detected ${nanCount} NaN/Infinity values in animation data!`);
assertCheck(json.animations.length === 11, `11 animations baked at ${FPS} fps`);

const finalBin = bb.toBuffer();
json.buffers = [{ byteLength: finalBin.length }];

// ---------- Step 7: Write Byte-Identical GLB Outputs ----------
const outGodotBuf = writeGlb(OUT_GODOT, json, finalBin);
const outWebBuf = writeGlb(OUT_WEB, json, finalBin);
const shaGodot = crypto.createHash('sha256').update(outGodotBuf).digest('hex');
const shaWeb = crypto.createHash('sha256').update(outWebBuf).digest('hex');
if (shaGodot !== shaWeb) throw new Error('Godot and Web GLB output hashes differ!');

console.log('[rig_doctor_doom] All FK & geometry sanity checks passed:');
for (const msg of checks) console.log(`  ✓ ${msg}`);
console.log(`[rig_doctor_doom] Wrote ${outGodotBuf.length} bytes (SHA-256 ${shaGodot.slice(0, 16)}...) to:`);
console.log(`  - ${path.relative(ROOT, OUT_GODOT)}`);
console.log(`  - ${path.relative(ROOT, OUT_WEB)}`);
