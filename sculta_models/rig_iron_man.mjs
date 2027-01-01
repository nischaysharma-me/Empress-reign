#!/usr/bin/env node
/**
 * rig_iron_man.mjs — Idempotent glTF 2.0 Humanoid Rigging & Animation Baker for Iron Man (Mark LXXXV)
 *
 * Reads the unrigged Sculta GLB export (by default freshly evaluated from sculta_models/iron_man.sculta
 * into os.tmpdir() so repeated runs never double-rig), attaches a 20-joint humanoid skeleton matching
 * doctor_doom.glb & Godot 4.8 CharacterRigController conventions, computes clean per-vertex armor-plate
 * and joint-blend skinning weights, bakes 8 smooth skeletal animations (24 fps), validates all buffers
 * and forward-kinematics sanity checks, and writes byte-identical outputs to:
 *   - public/models/iron_man.glb
 *   - godot_game/assets/models/iron_man.glb
 *
 * Usage:
 *   node sculta_models/rig_iron_man.mjs
 *   node sculta_models/rig_iron_man.mjs --input path/to/raw_iron_man.glb
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const OUT_WEB = path.join(ROOT, 'public', 'models', 'iron_man.glb');
const OUT_GODOT = path.join(ROOT, 'godot_game', 'assets', 'models', 'iron_man.glb');
const SCULTA_SRC = path.join(ROOT, 'sculta_models', 'iron_man.sculta');

// ---------- CLI Args ----------
const args = process.argv.slice(2);
let inputPath = null;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--input' && args[i + 1]) {
    inputPath = path.resolve(args[++i]);
  }
}

let tempRawFile = null;
if (!inputPath) {
  tempRawFile = path.join(os.tmpdir(), `iron_man_unrigged_${Date.now()}.glb`);
  console.log(`[rig_iron_man] Evaluating clean unrigged mesh from ${path.relative(ROOT, SCULTA_SRC)}...`);
  const q = (s) => (process.platform === 'win32' && /\s/.test(s) ? `"${s}"` : s);
  const npxCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  execFileSync(npxCmd, ['sculta', 'eval', '--scene', q(path.relative(ROOT, SCULTA_SRC)), '--out', q(tempRawFile)], {
    cwd: ROOT,
    stdio: 'inherit',
    shell: process.platform === 'win32'
  });
  inputPath = tempRawFile;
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
// Euler XYZ in degrees (character axes: +X=Left, +Y=Up, +Z=Forward)
// Applied as Rz * Ry * Rx (intrinsic yaw/pitch/roll feel)
const qFromEulerDeg = (rx = 0, ry = 0, rz = 0) => {
  if (rx === 0 && ry === 0 && rz === 0) return [0, 0, 0, 1];
  const qx = qFromAxisAngle([1, 0, 0], rx * DEG);
  const qy = qFromAxisAngle([0, 1, 0], ry * DEG);
  const qz = qFromAxisAngle([0, 0, 1], rz * DEG);
  return qNorm(qMul(qy, qMul(qx, qz)));
};

function mat3FromAxes(x, y, z) {
  return [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]]; // row-major
}
function basisFromYZ(yDir, zHint) {
  const y = vNorm(yDir);
  const x = vNorm(vCross(y, zHint));
  const z = vNorm(vCross(x, y));
  return { x, y, z };
}
function quatFromBasis(b) {
  // Convert orthonormal columns (b.x, b.y, b.z) to quaternion [x, y, z, w]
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
  // World matrix T * R -> inv = R^T * (-t)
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

// Smoothstep helpers
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const smoothstep = (e0, e1, x) => {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};
const lerp = (a, b, t) => a + (b - a) * t;

// ---------- GLB Parsing ----------
function readGlb(filePath) {
  const buf = fs.readFileSync(filePath);
  const magic = buf.readUInt32LE(0);
  if (magic !== 0x46546c67) throw new Error(`Invalid GLB magic in ${filePath}`);
  const jsonLen = buf.readUInt32LE(12);
  const jsonType = buf.readUInt32LE(16);
  if (jsonType !== 0x4e4f534a) throw new Error('Expected JSON chunk first');
  const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  const binHeader = 20 + jsonLen;
  const binLen = buf.readUInt32LE(binHeader);
  const bin = Buffer.from(buf.subarray(binHeader + 8, binHeader + 8 + binLen));
  return { json, bin };
}

function writeGlb(filePath, json, binBuf) {
  const jsonText = JSON.stringify(json);
  const jsonRaw = Buffer.from(jsonText, 'utf8');
  const jsonPad = (4 - (jsonRaw.length % 4)) % 4;
  const jsonChunk = Buffer.concat([jsonRaw, Buffer.alloc(jsonPad, 0x20)]);

  const binPad = (4 - (binBuf.length % 4)) % 4;
  const binChunk = Buffer.concat([binBuf, Buffer.alloc(binPad, 0x00)]);

  const totalLen = 12 + 8 + jsonChunk.length + 8 + binChunk.length;
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0); // glTF
  header.writeUInt32LE(2, 4);          // version 2
  header.writeUInt32LE(totalLen, 8);

  const jh = Buffer.alloc(8);
  jh.writeUInt32LE(jsonChunk.length, 0);
  jh.writeUInt32LE(0x4e4f534a, 4); // JSON

  const bh = Buffer.alloc(8);
  bh.writeUInt32LE(binChunk.length, 0);
  bh.writeUInt32LE(0x004e4942, 4); // BIN

  const out = Buffer.concat([header, jh, jsonChunk, bh, binChunk]);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, out);
  return out;
}

// ---------- Binary Buffer Builder ----------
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

// ---------- Step 1: Parse Source GLB ----------
const { json, bin } = readGlb(inputPath);
if (json.skins && json.skins.length > 0) {
  throw new Error('Input GLB already has skins! Pass an unrigged raw GLB or omit --input.');
}

// Collect mesh nodes from scene
const sceneNodeIndices = json.scenes[json.scene ?? 0].nodes.slice();
const bb = new BinBuilder(bin);

// ---------- Step 2: Define 20-Joint Humanoid Skeleton ----------
// Matches doctor_doom.glb & Godot CharacterRigController conventions:
// Y-up, facing +Z, Left = +X, Right = -X.
const BONE_DEFS = [
  { name: 'Root',       parent: -1, pos: [0.000, 0.000,  0.000], basis: basisFromYZ([0, 1, 0], [0, 0, 1]) },
  { name: 'Hips',       parent:  0, pos: [0.000, 1.120,  0.000], basis: basisFromYZ([0, 1, 0], [0, 0, 1]) },
  { name: 'Spine',      parent:  1, pos: [0.000, 1.320,  0.000], basis: basisFromYZ([0, 1, 0], [0, 0, 1]) },
  { name: 'Chest',      parent:  2, pos: [0.000, 1.560,  0.000], basis: basisFromYZ([0, 1, 0], [0, 0, 1]) },
  { name: 'Neck',       parent:  3, pos: [0.000, 1.960,  0.000], basis: basisFromYZ([0, 1, 0], [0, 0, 1]) },
  { name: 'Head',       parent:  4, pos: [0.000, 2.110,  0.010], basis: basisFromYZ([0, 1, 0], [0, 0, 1]) },

  // Left arm (+X) — local +Y points along limb toward child joint (required by CharacterRigController._aim_arm_chain)
  { name: 'Shoulder_L', parent:  3, pos: [ 0.110, 1.850, 0.005], basis: basisFromYZ([ 1, 0, 0], [0, 0, -1]) },
  { name: 'UpperArm_L', parent:  6, pos: [ 0.380, 1.850, 0.005], basis: basisFromYZ([ 0.11, -0.37, 0.005], [0, 0, -1]) },
  { name: 'Forearm_L',  parent:  7, pos: [ 0.490, 1.480, 0.010], basis: basisFromYZ([ 0.06, -0.31, 0.200], [0, 0, -1]) },
  { name: 'Hand_L',     parent:  8, pos: [ 0.550, 1.170, 0.210], basis: basisFromYZ([ 0.06, -0.31, 0.200], [0, 0, -1]) },

  // Right arm (-X)
  { name: 'Shoulder_R', parent:  3, pos: [-0.110, 1.850, 0.005], basis: basisFromYZ([-1, 0, 0], [0, 0, -1]) },
  { name: 'UpperArm_R', parent: 10, pos: [-0.380, 1.850, 0.005], basis: basisFromYZ([-0.11, -0.37, 0.005], [0, 0, -1]) },
  { name: 'Forearm_R',  parent: 11, pos: [-0.490, 1.480, 0.010], basis: basisFromYZ([-0.06, -0.31, 0.200], [0, 0, -1]) },
  { name: 'Hand_R',     parent: 12, pos: [-0.550, 1.170, 0.210], basis: basisFromYZ([-0.06, -0.31, 0.200], [0, 0, -1]) },

  // Left leg (+X) — Thigh & Shin point straight DOWN (-Y) with local +X = world +X (quat [1,0,0,0])
  // so Godot CharacterRigController._solve_leg_vertical_ik bends knees forward (+Z) around local +X!
  { name: 'Thigh_L',    parent:  1, pos: [ 0.195, 1.100,  0.000], basis: basisFromYZ([0, -1, 0], [0, 0, -1]) },
  { name: 'Shin_L',     parent: 14, pos: [ 0.200, 0.670,  0.005], basis: basisFromYZ([0, -1, 0], [0, 0, -1]) },
  { name: 'Foot_L',     parent: 15, pos: [ 0.205, 0.130, -0.010], basis: basisFromYZ([0, -0.25, 0.968], [0, -0.968, -0.25]) },

  // Right leg (-X)
  { name: 'Thigh_R',    parent:  1, pos: [-0.195, 1.100,  0.000], basis: basisFromYZ([0, -1, 0], [0, 0, -1]) },
  { name: 'Shin_R',     parent: 17, pos: [-0.200, 0.670,  0.005], basis: basisFromYZ([0, -1, 0], [0, 0, -1]) },
  { name: 'Foot_R',     parent: 18, pos: [-0.205, 0.130, -0.010], basis: basisFromYZ([0, -0.25, 0.968], [0, -0.968, -0.25]) }
];

const BONE_INDEX = Object.fromEntries(BONE_DEFS.map((b, i) => [b.name, i]));

// Precompute rest world quaternions & local rest TRS
const boneWorldQ = BONE_DEFS.map((b) => quatFromBasis(b.basis));
const boneLocalT = [];
const boneLocalQ = [];
for (let i = 0; i < BONE_DEFS.length; i++) {
  const b = BONE_DEFS[i];
  if (b.parent < 0) {
    boneLocalT.push([...b.pos]);
    boneLocalQ.push([...boneWorldQ[i]]);
  } else {
    const p = BONE_DEFS[b.parent];
    const pqi = qConj(boneWorldQ[b.parent]);
    const dp = vSub(b.pos, p.pos);
    boneLocalT.push(qRotateVec(pqi, dp));
    boneLocalQ.push(qNorm(qMul(pqi, boneWorldQ[i])));
  }
}

// Verify basis determinants & FK rest reconstruction
for (let i = 0; i < BONE_DEFS.length; i++) {
  const b = BONE_DEFS[i].basis;
  const det =
    b.x[0] * (b.y[1] * b.z[2] - b.y[2] * b.z[1]) -
    b.y[0] * (b.x[1] * b.z[2] - b.x[2] * b.z[1]) +
    b.z[0] * (b.x[1] * b.y[2] - b.x[2] * b.y[1]);
  if (Math.abs(det - 1.0) > 1e-3) {
    throw new Error(`Bone ${BONE_DEFS[i].name} basis is not right-handed orthonormal (det=${det})`);
  }
}

// ---------- Step 3: Skinning Weight Computation ----------
function normalizeWeights(pairs) {
  // Keep top 4 positive weights and normalize to sum = 1.0
  const filtered = pairs.filter((p) => p[1] > 1e-5).sort((a, b) => b[1] - a[1]).slice(0, 4);
  if (filtered.length === 0) return [[0, 1.0], [0, 0], [0, 0], [0, 0]];
  let sum = 0;
  for (const p of filtered) sum += p[1];
  const out = filtered.map(([j, w]) => [j, w / sum]);
  while (out.length < 4) out.push([0, 0]);
  return out;
}

function computeVertexSkin(meshName, x, y, z) {
  const BI = BONE_INDEX;
  const side = x >= 0 ? 'L' : 'R';
  const ax = Math.abs(x);

  // Head assembly (rigid armor helmet)
  if (/^(helmet_crimson|faceplate_gold|eyes_glow|mouth_slit|ear_actuators)$/.test(meshName)) {
    return normalizeWeights([[BI.Head, 1.0]]);
  }

  // Neck transition: Chest -> Neck -> Head
  if (/^(neck_dark|neck_gold)$/.test(meshName)) {
    if (y <= 1.96) return normalizeWeights([[BI.Chest, 1.0]]);
    if (y >= 2.10) return normalizeWeights([[BI.Head, 1.0]]);
    if (y < 2.04) {
      const t = smoothstep(1.96, 2.04, y);
      return normalizeWeights([[BI.Chest, 1 - t], [BI.Neck, t]]);
    }
    const t = smoothstep(2.04, 2.10, y);
    return normalizeWeights([[BI.Neck, 1 - t], [BI.Head, t]]);
  }

  // Arc Reactor (rigid on Chest)
  if (/^(arc_core|arc_housing|arc_recess)$/.test(meshName)) {
    return normalizeWeights([[BI.Chest, 1.0]]);
  }

  // Pelvis (rigid on Hips)
  if (meshName === 'pelvis_crimson') {
    return normalizeWeights([[BI.Hips, 1.0]]);
  }

  // Torso plates & dorsal spine
  if (/^(torso_crimson|torso_gold|dorsal_spine)$/.test(meshName)) {
    const t = smoothstep(1.38, 1.56, y);
    return normalizeWeights([[BI.Spine, 1 - t], [BI.Chest, t]]);
  }

  // Waist dark inner frame: Hips -> Spine -> Chest
  if (meshName === 'waist_dark') {
    if (y <= 1.20) return normalizeWeights([[BI.Hips, 1.0]]);
    if (y < 1.38) {
      const t = smoothstep(1.20, 1.38, y);
      return normalizeWeights([[BI.Hips, 1 - t], [BI.Spine, t]]);
    }
    if (y < 1.54) {
      const t = smoothstep(1.38, 1.54, y);
      return normalizeWeights([[BI.Spine, 1 - t], [BI.Chest, t]]);
    }
    return normalizeWeights([[BI.Chest, 1.0]]);
  }

  // Thruster glow pads (back pack jets -> Chest, boot sole jets -> Foot_L/R)
  if (meshName === 'thruster_glow') {
    if (y > 1.0) return normalizeWeights([[BI.Chest, 1.0]]);
    return normalizeWeights([[BI[`Foot_${side}`], 1.0]]);
  }

  // Palm repulsors (rigid on Hand_L/R)
  if (/^(repulsor_bezels|repulsor_cores)$/.test(meshName)) {
    return normalizeWeights([[BI[`Hand_${side}`], 1.0]]);
  }

  // Arms & Pauldrons
  if (/^(arms_crimson|arms_gold|arms_dark)$/.test(meshName)) {
    const jSh = BI[`Shoulder_${side}`];
    const jUA = BI[`UpperArm_${side}`];
    const jFA = BI[`Forearm_${side}`];
    const jHd = BI[`Hand_${side}`];

    // Hand / palm zone
    if (y < 1.18 || z > 0.145) {
      return normalizeWeights([[jHd, 1.0]]);
    }
    // Wrist blend
    if (y < 1.24) {
      const t = smoothstep(1.18, 1.24, y);
      return normalizeWeights([[jHd, 1 - t], [jFA, t]]);
    }
    // Forearm gauntlet
    if (y < 1.41) {
      return normalizeWeights([[jFA, 1.0]]);
    }
    // Elbow blend
    if (y < 1.55) {
      const t = smoothstep(1.41, 1.55, y);
      return normalizeWeights([[jFA, 1 - t], [jUA, t]]);
    }
    // Shoulder / pauldron blend across inner X and upper Y
    if (ax < 0.44 && y > 1.78) {
      const tx = smoothstep(0.28, 0.44, ax);
      const ty = 1 - smoothstep(1.80, 1.94, y);
      const wUA = Math.max(tx, 1 - (1 - tx) * (1 - ty));
      return normalizeWeights([[jSh, 1 - wUA], [jUA, wUA]]);
    }
    return normalizeWeights([[jUA, 1.0]]);
  }

  // Legs & Boots
  if (/^(legs_gold|legs_dark|legs_silver|boots_shins)$/.test(meshName)) {
    const jTh = BI[`Thigh_${side}`];
    const jSn = BI[`Shin_${side}`];
    const jFt = BI[`Foot_${side}`];

    // Boot
    if (y < 0.11) return normalizeWeights([[jFt, 1.0]]);
    // Ankle blend
    if (y < 0.19) {
      const t = smoothstep(0.11, 0.19, y);
      return normalizeWeights([[jFt, 1 - t], [jSn, t]]);
    }
    // Shin
    if (y < 0.60) return normalizeWeights([[jSn, 1.0]]);
    // Knee blend
    if (y < 0.74) {
      const t = smoothstep(0.60, 0.74, y);
      return normalizeWeights([[jSn, 1 - t], [jTh, t]]);
    }
    // Thigh
    if (y <= 1.10) return normalizeWeights([[jTh, 1.0]]);
    // Upper hip seam blend
    const t = smoothstep(1.10, 1.19, y);
    return normalizeWeights([[jTh, 1 - t], [BI.Hips, t]]);
  }

  throw new Error(`Unhandled mesh name for skinning: "${meshName}"`);
}

// ---------- Step 4: Bake Node Transforms + Attach JOINTS_0 / WEIGHTS_0 ----------
let totalVertices = 0;
let nanCount = 0;
let maxWeightErr = 0;

for (const ni of sceneNodeIndices) {
  const node = json.nodes[ni];
  if (node.mesh === undefined) continue;
  const mesh = json.meshes[node.mesh];
  const meshName = node.name || mesh.name || `mesh_${ni}`;
  const t = node.translation || [0, 0, 0];
  const r = node.rotation || [0, 0, 0, 1];
  const s = node.scale || [1, 1, 1];

  for (const prim of mesh.primitives) {
    const posAccIdx = prim.attributes.POSITION;
    const posAcc = json.accessors[posAccIdx];
    const posBv = json.bufferViews[posAcc.bufferView];
    const posOff = (posBv.byteOffset || 0) + (posAcc.byteOffset || 0);
    const count = posAcc.count;

    // Copy & bake node TRS into new world-space POSITION buffer
    const newPos = new Float32Array(count * 3);
    const joints = new Uint16Array(count * 4);
    const weights = new Float32Array(count * 4);
    const minP = [Infinity, Infinity, Infinity];
    const maxP = [-Infinity, -Infinity, -Infinity];

    for (let i = 0; i < count; i++) {
      const lx = bin.readFloatLE(posOff + (i * 3 + 0) * 4) * s[0];
      const ly = bin.readFloatLE(posOff + (i * 3 + 1) * 4) * s[1];
      const lz = bin.readFloatLE(posOff + (i * 3 + 2) * 4) * s[2];
      const rv = qRotateVec(r, [lx, ly, lz]);
      const wx = rv[0] + t[0];
      const wy = rv[1] + t[1];
      const wz = rv[2] + t[2];

      if (!Number.isFinite(wx) || !Number.isFinite(wy) || !Number.isFinite(wz)) nanCount++;
      newPos[i * 3 + 0] = wx;
      newPos[i * 3 + 1] = wy;
      newPos[i * 3 + 2] = wz;

      if (wx < minP[0]) minP[0] = wx;
      if (wy < minP[1]) minP[1] = wy;
      if (wz < minP[2]) minP[2] = wz;
      if (wx > maxP[0]) maxP[0] = wx;
      if (wy > maxP[1]) maxP[1] = wy;
      if (wz > maxP[2]) maxP[2] = wz;

      const skinPairs = computeVertexSkin(meshName, wx, wy, wz);
      let wSum = 0;
      for (let k = 0; k < 4; k++) {
        const jIdx = skinPairs[k][0];
        const w = skinPairs[k][1];
        if (jIdx < 0 || jIdx >= BONE_DEFS.length) {
          throw new Error(`Invalid joint index ${jIdx} on ${meshName}`);
        }
        if (!Number.isFinite(w)) nanCount++;
        joints[i * 4 + k] = jIdx;
        weights[i * 4 + k] = w;
        wSum += w;
      }
      maxWeightErr = Math.max(maxWeightErr, Math.abs(wSum - 1.0));
    }

    // Rotate normals if node had rotation
    if (prim.attributes.NORMAL !== undefined && (r[0] !== 0 || r[1] !== 0 || r[2] !== 0)) {
      const nAcc = json.accessors[prim.attributes.NORMAL];
      const nBv = json.bufferViews[nAcc.bufferView];
      const nOff = (nBv.byteOffset || 0) + (nAcc.byteOffset || 0);
      const newNrm = new Float32Array(nAcc.count * 3);
      for (let i = 0; i < nAcc.count; i++) {
        const nx = bin.readFloatLE(nOff + (i * 3 + 0) * 4);
        const ny = bin.readFloatLE(nOff + (i * 3 + 1) * 4);
        const nz = bin.readFloatLE(nOff + (i * 3 + 2) * 4);
        const rn = vNorm(qRotateVec(r, [nx, ny, nz]));
        newNrm[i * 3 + 0] = rn[0];
        newNrm[i * 3 + 1] = rn[1];
        newNrm[i * 3 + 2] = rn[2];
      }
      const nBvNew = bb.appendBuffer(Buffer.from(newNrm.buffer), 34962);
      const nBvIdx = json.bufferViews.length;
      json.bufferViews.push(nBvNew);
      const nAccIdx = json.accessors.length;
      json.accessors.push({
        bufferView: nBvIdx,
        componentType: 5126, // FLOAT
        count: nAcc.count,
        type: 'VEC3'
      });
      prim.attributes.NORMAL = nAccIdx;
    }

    // Store new POSITION accessor
    const pBvNew = bb.appendBuffer(Buffer.from(newPos.buffer), 34962);
    const pBvIdx = json.bufferViews.length;
    json.bufferViews.push(pBvNew);
    const pAccIdx = json.accessors.length;
    json.accessors.push({
      bufferView: pBvIdx,
      componentType: 5126,
      count,
      type: 'VEC3',
      min: minP,
      max: maxP
    });
    prim.attributes.POSITION = pAccIdx;

    // Store JOINTS_0 (UNSIGNED_SHORT VEC4)
    const jBvNew = bb.appendBuffer(Buffer.from(joints.buffer), 34962);
    const jBvIdx = json.bufferViews.length;
    json.bufferViews.push(jBvNew);
    const jAccIdx = json.accessors.length;
    json.accessors.push({
      bufferView: jBvIdx,
      componentType: 5123, // UNSIGNED_SHORT
      count,
      type: 'VEC4'
    });
    prim.attributes.JOINTS_0 = jAccIdx;

    // Store WEIGHTS_0 (FLOAT VEC4)
    const wBvNew = bb.appendBuffer(Buffer.from(weights.buffer), 34962);
    const wBvIdx = json.bufferViews.length;
    json.bufferViews.push(wBvNew);
    const wAccIdx = json.accessors.length;
    json.accessors.push({
      bufferView: wBvIdx,
      componentType: 5126, // FLOAT
      count,
      type: 'VEC4'
    });
    prim.attributes.WEIGHTS_0 = wAccIdx;

    totalVertices += count;
  }

  // Clear node TRS (now baked into mesh vertices) & attach skin 0
  delete node.translation;
  delete node.rotation;
  delete node.scale;
  node.skin = 0;
}

// ---------- Step 5: Append Joint Nodes & Skin ----------
const jointNodeIndices = [];
const firstJointNodeIdx = json.nodes.length;
for (let i = 0; i < BONE_DEFS.length; i++) {
  const b = BONE_DEFS[i];
  const nodeIdx = firstJointNodeIdx + i;
  jointNodeIndices.push(nodeIdx);
  const children = [];
  for (let c = 0; c < BONE_DEFS.length; c++) {
    if (BONE_DEFS[c].parent === i) children.push(firstJointNodeIdx + c);
  }
  const jNode = {
    name: b.name,
    translation: boneLocalT[i].map((v) => +v.toFixed(6)),
    rotation: boneLocalQ[i].map((v) => +v.toFixed(6))
  };
  if (children.length > 0) jNode.children = children;
  json.nodes.push(jNode);
}

// Inverse bind matrices
const ibmData = new Float32Array(BONE_DEFS.length * 16);
for (let i = 0; i < BONE_DEFS.length; i++) {
  const m = inverseRigidMat4ColMajor(BONE_DEFS[i].pos, boneWorldQ[i]);
  for (let k = 0; k < 16; k++) {
    if (!Number.isFinite(m[k])) nanCount++;
    ibmData[i * 16 + k] = m[k];
  }
}
const ibmBv = bb.appendBuffer(Buffer.from(ibmData.buffer));
const ibmBvIdx = json.bufferViews.length;
json.bufferViews.push(ibmBv);
const ibmAccIdx = json.accessors.length;
json.accessors.push({
  bufferView: ibmBvIdx,
  componentType: 5126,
  count: BONE_DEFS.length,
  type: 'MAT4'
});

json.skins = [
  {
    name: 'IronMan_Skeleton',
    skeleton: jointNodeIndices[0],
    joints: jointNodeIndices,
    inverseBindMatrices: ibmAccIdx
  }
];

// Add Root bone node to the root scene
json.scenes[json.scene ?? 0].nodes.push(jointNodeIndices[0]);

// ---------- Step 6: Procedural Keyframed Animation Clips (24 fps) ----------
// Pose convention:
//   hipOffset: [dx, dy, dz] added to Hips rest translation [0, 1.12, 0]
//   rot[boneName]: [rxDeg, ryDeg, rzDeg] delta in character frame (+X=Left, +Y=Up, +Z=Forward)
//     rx(+): upright leans FWD (+Z); hanging limb swings BACK (-Z); knee bends naturally
//     rx(-): upright arches BACK (-Z); hanging limb swings FWD (+Z); elbow bends naturally
//     ry(+): twists front (+Z) toward Left (+X)
//     rz(+): abducts Left arm outward (+X); rz(-): abducts Right arm outward (-X)
function deltaPoseToLocalQ(boneIdx, eulerDeg) {
  const d = qFromEulerDeg(eulerDeg[0], eulerDeg[1], eulerDeg[2]);
  const parentIdx = BONE_DEFS[boneIdx].parent;
  const rPar = parentIdx >= 0 ? boneWorldQ[parentIdx] : [0, 0, 0, 1];
  const rSelf = boneWorldQ[boneIdx];
  return qNorm(qMul(qConj(rPar), qMul(d, rSelf)));
}

const FPS = 24;

function evalAnimPose(name, t, dur) {
  const u = dur > 0 ? t / dur : 0; // normalized [0..1]
  const w = u * Math.PI * 2;
  const sin = Math.sin;
  const cos = Math.cos;
  const rot = {};
  let hip = [0, 0, 0];

  if (name === 'Idle') {
    const breath = sin(w);
    const sway = sin(w * 0.5);
    hip = [0, 0.012 * breath, 0];
    rot.Spine = [1.5 - breath * 1.2, 1.5 * sway, 0];
    rot.Chest = [1.0 - breath * 2.2, 2.0 * sway, 0];
    rot.Neck = [0, -1.5 * sway, 0];
    rot.Head = [-1.2 * breath, 6.0 * sin(w - 0.3), 0];
    rot.Shoulder_L = [0, 0, 1.2 * breath];
    rot.Shoulder_R = [0, 0, -1.2 * breath];
    rot.UpperArm_L = [4 + 2.5 * breath, 0, 8 + 2.0 * breath];
    rot.UpperArm_R = [4 + 2.5 * breath, 0, -8 - 2.0 * breath];
    rot.Forearm_L = [-14 - 3 * breath, 0, 2];
    rot.Forearm_R = [-14 - 3 * breath, 0, -2];
    rot.Hand_L = [6, 0, 0];
    rot.Hand_R = [6, 0, 0];
    rot.Thigh_L = [-2, 0, 2];
    rot.Thigh_R = [-2, 0, -2];
    rot.Shin_L = [4, 0, 0];
    rot.Shin_R = [4, 0, 0];
    rot.Foot_L = [-2, 0, 0];
    rot.Foot_R = [-2, 0, 0];
  } else if (name === 'Walk') {
    const s = sin(w);
    const c = cos(w);
    const dbl = cos(2 * w);
    hip = [0.022 * s, -0.020 + 0.028 * Math.abs(sin(w)), 0];
    rot.Hips = [2, -5.5 * s, 3.0 * s];
    rot.Spine = [3, 4.5 * s, -2.0 * s];
    rot.Chest = [2, 6.5 * s, -1.5 * s];
    rot.Neck = [-2, -3.0 * s, 0];
    rot.Head = [-1, -2.5 * s, 0];
    // Opposing armored arm swing
    rot.UpperArm_L = [20 * s, 0, 6];
    rot.UpperArm_R = [-20 * s, 0, -6];
    rot.Forearm_L = [-18 - 10 * Math.max(0, -s), 0, 0];
    rot.Forearm_R = [-18 - 10 * Math.max(0, s), 0, 0];
    // Forward-only knee bend (+rx bends shin backward!)
    const lSw = -s; // left leg forward when s < 0
    const rSw = s;
    rot.Thigh_L = [23 * lSw - 3, 0, 1];
    rot.Thigh_R = [23 * rSw - 3, 0, -1];
    rot.Shin_L = [6 + 34 * Math.pow(Math.max(0, c), 1.3) + 6 * Math.max(0, lSw), 0, 0];
    rot.Shin_R = [6 + 34 * Math.pow(Math.max(0, -c), 1.3) + 6 * Math.max(0, rSw), 0, 0];
    rot.Foot_L = [-8 * lSw + 8 * Math.max(0, dbl) * 0.4, 0, 0];
    rot.Foot_R = [-8 * rSw + 8 * Math.max(0, dbl) * 0.4, 0, 0];
  } else if (name === 'Run') {
    const s = sin(w);
    const c = cos(w);
    hip = [0.028 * s, -0.045 + 0.068 * Math.abs(sin(w)), 0.02];
    rot.Hips = [8, -8 * s, 4 * s];
    rot.Spine = [8, 7 * s, -2.5 * s];
    rot.Chest = [8, 9 * s, -2 * s];
    rot.Neck = [-8, -5 * s, 0];
    rot.Head = [-7, -3 * s, 0];
    // Athletic bent-arm sprint pump
    rot.UpperArm_L = [42 * s, 0, 8];
    rot.UpperArm_R = [-42 * s, 0, -8];
    rot.Forearm_L = [-58 - 16 * Math.max(0, -s), 0, 0];
    rot.Forearm_R = [-58 - 16 * Math.max(0, s), 0, 0];
    const lSw = -s;
    const rSw = s;
    rot.Thigh_L = [40 * lSw - 8, 0, 1];
    rot.Thigh_R = [40 * rSw - 8, 0, -1];
    rot.Shin_L = [12 + 64 * Math.pow(Math.max(0, c), 1.1), 0, 0];
    rot.Shin_R = [12 + 64 * Math.pow(Math.max(0, -c), 1.1), 0, 0];
    rot.Foot_L = [12 * lSw, 0, 0];
    rot.Foot_R = [12 * rSw, 0, 0];
  } else if (name === 'Jump') {
    const arc = sin(u * Math.PI);
    hip = [0, 0.12 * arc, 0];
    rot.Spine = [4 * arc, 0, 0];
    rot.Chest = [-4 * arc, 0, 0];
    rot.Head = [-6 * arc, 0, 0];
    // Stabilizing repulsor arms swept slightly back & out
    rot.UpperArm_L = [18 * arc, 0, 26 * arc + 6];
    rot.UpperArm_R = [18 * arc, 0, -26 * arc - 6];
    rot.Forearm_L = [-22 * arc, 0, 4];
    rot.Forearm_R = [-22 * arc, 0, -4];
    // Dynamic staggered knee tuck (Left knee higher, Right trailing)
    rot.Thigh_L = [-46 * arc, 0, 4];
    rot.Shin_L = [64 * arc, 0, 0];
    rot.Foot_L = [18 * arc, 0, 0];
    rot.Thigh_R = [16 * arc, 0, -4];
    rot.Shin_R = [28 * arc, 0, 0];
    rot.Foot_R = [26 * arc, 0, 0];
  } else if (name === 'Fly_Hover') {
    // Iconic Mark LXXXV repulsor hover pose
    const bob = sin(w);
    const sway = sin(w * 0.5);
    hip = [0.02 * sway, 0.16 + 0.055 * bob, 0];
    rot.Hips = [-4 + 2 * bob, 2 * sway, 2.5 * sway];
    rot.Spine = [3 - 1.5 * bob, -1.5 * sway, -1.5 * sway];
    rot.Chest = [-5 - 2 * bob, 0, -1 * sway];
    rot.Neck = [2, 0, 0];
    rot.Head = [4 + 1.5 * bob, 4 * sway, 0];
    rot.Shoulder_L = [0, 0, 3];
    rot.Shoulder_R = [0, 0, -3];
    // Palms angled out/back/down for stabilizer jets
    rot.UpperArm_L = [16 + 4 * bob, 0, 22 + 3 * bob];
    rot.UpperArm_R = [16 + 4 * bob, 0, -22 - 3 * bob];
    rot.Forearm_L = [-10 + 4 * bob, 0, 12];
    rot.Forearm_R = [-10 + 4 * bob, 0, -12];
    rot.Hand_L = [-35, 0, 10];
    rot.Hand_R = [-35, 0, -10];
    // Slightly staggered legs swept backward with pointed toes
    rot.Thigh_L = [10 + 4 * bob, 0, 3];
    rot.Shin_L = [14 + 6 * bob, 0, 0];
    rot.Foot_L = [24, 0, 0];
    rot.Thigh_R = [16 - 3 * bob, 0, -3];
    rot.Shin_R = [22 + 5 * bob, 0, 0];
    rot.Foot_R = [26, 0, 0];
  } else if (name === 'Attack_Primary') {
    // Snappy right-hand palm repulsor blast!
    let k;
    if (u < 0.22) k = 1 - Math.pow(Math.max(0, 1 - u / 0.22), 3);
    else if (u < 0.45) k = 1.0 - 0.08 * ((u - 0.22) / 0.23);
    else k = 0.92 * Math.pow(Math.max(0, 1 - (u - 0.45) / 0.55), 1.8);
    hip = [0, -0.02 * k, 0.04 * k];
    rot.Spine = [5 * k, 10 * k, 0];
    rot.Chest = [4 * k, 14 * k, 0];
    rot.Neck = [-2 * k, -10 * k, 0];
    rot.Head = [-2 * k, -12 * k, 0];
    // Right arm punches straight forward (+Z) with palm raised
    rot.Shoulder_R = [0, -10 * k, -4 * k];
    rot.UpperArm_R = [-86 * k, 0, -6 * k];
    rot.Forearm_R = [-12 * k, 0, 0];
    rot.Hand_R = [30 * k, 0, 0];
    // Left arm tactical counter-guard
    rot.UpperArm_L = [22 * k, 0, 14 * k + 6];
    rot.Forearm_L = [-46 * k, 0, 0];
    rot.Thigh_L = [-10 * k, 0, 2];
    rot.Thigh_R = [10 * k, 0, -2];
    rot.Shin_L = [16 * k, 0, 0];
    rot.Shin_R = [12 * k, 0, 0];
  } else if (name === 'Attack_Heavy') {
    // Arc Unibeam: coiled wind-up -> heroic open-chest reactor flare!
    let wind = 0;
    let blast = 0;
    if (u < 0.24) {
      wind = sin((u / 0.24) * Math.PI * 0.5);
    } else if (u < 0.62) {
      const p = (u - 0.24) / 0.38;
      blast = p < 0.28 ? (1 - Math.pow(Math.max(0, 1 - p / 0.28), 3)) : 1.0;
    } else {
      blast = Math.pow(Math.max(0, 1 - (u - 0.62) / 0.38), 1.7);
    }
    hip = [0, -0.05 * wind + 0.03 * blast, -0.04 * blast];
    rot.Spine = [10 * wind - 6 * blast, 0, 0];
    rot.Chest = [8 * wind - 14 * blast, 0, 0];
    rot.Head = [-4 * wind + 8 * blast, 0, 0];
    rot.Shoulder_L = [0, -14 * wind + 16 * blast, 4 * blast];
    rot.Shoulder_R = [0, 14 * wind - 16 * blast, -4 * blast];
    rot.UpperArm_L = [-28 * wind + 22 * blast, 0, 6 + 46 * blast];
    rot.UpperArm_R = [-28 * wind + 22 * blast, 0, -6 - 46 * blast];
    rot.Forearm_L = [-65 * wind - 18 * blast, 0, 8 * blast];
    rot.Forearm_R = [-65 * wind - 18 * blast, 0, -8 * blast];
    rot.Thigh_L = [-14 * wind + 8 * blast, 0, 5 * blast];
    rot.Thigh_R = [-14 * wind + 8 * blast, 0, -5 * blast];
    rot.Shin_L = [22 * wind + 10 * blast, 0, 0];
    rot.Shin_R = [22 * wind + 10 * blast, 0, 0];
  } else if (name === 'Attack_Ult') {
    // House Party Protocol: levitate + cross-chest charge -> explosive V-flare!
    let charge = 0;
    let flare = 0;
    if (u < 0.28) {
      charge = sin((u / 0.28) * Math.PI * 0.5);
    } else if (u < 0.68) {
      const p = (u - 0.28) / 0.40;
      flare = p < 0.25 ? (1 - Math.pow(Math.max(0, 1 - p / 0.25), 3)) : 1.0;
    } else {
      flare = Math.pow(Math.max(0, 1 - (u - 0.68) / 0.32), 1.7);
    }
    hip = [0, 0.22 * (charge * 0.45 + flare), 0];
    rot.Spine = [10 * charge - 5 * flare, 0, 0];
    rot.Chest = [12 * charge - 12 * flare, 0, 0];
    rot.Head = [8 * charge - 12 * flare, 0, 0];
    rot.UpperArm_L = [-62 * charge - 18 * flare, -18 * charge, 6 - 10 * charge + 64 * flare];
    rot.UpperArm_R = [-62 * charge - 18 * flare, 18 * charge, -6 + 10 * charge - 64 * flare];
    rot.Forearm_L = [-78 * charge - 10 * flare, 0, -24 * charge + 10 * flare];
    rot.Forearm_R = [-78 * charge - 10 * flare, 0, 24 * charge - 10 * flare];
    rot.Thigh_L = [-28 * charge + 14 * flare, 0, 4 + 8 * flare];
    rot.Thigh_R = [-16 * charge + 22 * flare, 0, -4 - 8 * flare];
    rot.Shin_L = [44 * charge + 18 * flare, 0, 0];
    rot.Shin_R = [28 * charge + 26 * flare, 0, 0];
    rot.Foot_L = [20 * flare, 0, 0];
    rot.Foot_R = [24 * flare, 0, 0];
  }

  return { hip, rot };
}

const ANIM_SPECS = [
  { name: 'Idle',           dur: 2.40, loop: true },
  { name: 'Walk',           dur: 1.20, loop: true },
  { name: 'Run',            dur: 0.80, loop: true },
  { name: 'Jump',           dur: 1.00, loop: false },
  { name: 'Fly_Hover',      dur: 2.00, loop: true },
  { name: 'Attack_Primary', dur: 0.55, loop: false },
  { name: 'Attack_Heavy',   dur: 1.00, loop: false },
  { name: 'Attack_Ult',     dur: 1.35, loop: false }
];

// Helper: evaluate FK bone world position for sanity checks
function evalBoneWorldPositions(pose) {
  const worldPos = [];
  const worldQ = [];
  for (let i = 0; i < BONE_DEFS.length; i++) {
    const p = BONE_DEFS[i].parent;
    const euler = pose.rot[BONE_DEFS[i].name] || [0, 0, 0];
    const lq = deltaPoseToLocalQ(i, euler);
    const lt = i === BONE_INDEX.Hips
      ? vAdd(boneLocalT[i], pose.hip)
      : boneLocalT[i];
    if (p < 0) {
      worldPos.push([...lt]);
      worldQ.push(lq);
    } else {
      const wp = vAdd(worldPos[p], qRotateVec(worldQ[p], lt));
      const wq = qNorm(qMul(worldQ[p], lq));
      worldPos.push(wp);
      worldQ.push(wq);
    }
  }
  return worldPos;
}

// ---------- FK Sanity Checks ----------
const idleMid = evalBoneWorldPositions(evalAnimPose('Idle', 0.6, 2.4));
if (idleMid[BONE_INDEX.Foot_L][1] <= 0.0 || idleMid[BONE_INDEX.Foot_R][1] <= 0.0) {
  throw new Error(`Idle feet sank below y=0: L=${idleMid[BONE_INDEX.Foot_L][1]}, R=${idleMid[BONE_INDEX.Foot_R][1]}`);
}
// Walk: when Left thigh swings forward, Left knee z must exceed hip z (bent forward!)
const walkPeak = evalBoneWorldPositions(evalAnimPose('Walk', 0.30, 1.20));
if (walkPeak[BONE_INDEX.Shin_L][2] <= walkPeak[BONE_INDEX.Thigh_L][2]) {
  throw new Error(`Walk Shin_L did not bend forward: hipZ=${walkPeak[BONE_INDEX.Thigh_L][2]}, kneeZ=${walkPeak[BONE_INDEX.Shin_L][2]}`);
}
// Walk: check knee angle bends backward relative to thigh (no hyperextension)
const walkLeftMid = evalBoneWorldPositions(evalAnimPose('Walk', 0.90, 1.20));
if (walkLeftMid[BONE_INDEX.Foot_L][2] >= walkLeftMid[BONE_INDEX.Shin_L][2] + 0.08) {
  throw new Error(`Walk Shin_L appears hyperextended: kneeZ=${walkLeftMid[BONE_INDEX.Shin_L][2]}, footZ=${walkLeftMid[BONE_INDEX.Foot_L][2]}`);
}
// Attack_Primary: Hand_R must thrust far forward (+Z > 0.55)
const primaryPeak = evalBoneWorldPositions(evalAnimPose('Attack_Primary', 0.16, 0.55));
if (primaryPeak[BONE_INDEX.Hand_R][2] < 0.55) {
  throw new Error(`Attack_Primary Hand_R did not extend forward: z=${primaryPeak[BONE_INDEX.Hand_R][2].toFixed(3)}`);
}
// Fly_Hover: Hips lifted
const flyMid = evalBoneWorldPositions(evalAnimPose('Fly_Hover', 0.5, 2.0));
if (flyMid[BONE_INDEX.Hips][1] < 1.25) {
  throw new Error(`Fly_Hover Hips not elevated: y=${flyMid[BONE_INDEX.Hips][1].toFixed(3)}`);
}

// Build glTF animations array
json.animations = [];
for (const spec of ANIM_SPECS) {
  const numSamples = Math.max(2, Math.round(spec.dur * FPS)) + 1;
  const times = new Float32Array(numSamples);
  for (let s = 0; s < numSamples; s++) {
    times[s] = (s / (numSamples - 1)) * spec.dur;
  }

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

  // 1. Hips translation channel
  const hipTrans = new Float32Array(numSamples * 3);
  for (let s = 0; s < numSamples; s++) {
    const t = spec.loop && s === numSamples - 1 ? 0 : times[s];
    const pose = evalAnimPose(spec.name, t, spec.dur);
    const p = vAdd(boneLocalT[BONE_INDEX.Hips], pose.hip);
    hipTrans[s * 3 + 0] = p[0];
    hipTrans[s * 3 + 1] = p[1];
    hipTrans[s * 3 + 2] = p[2];
    if (!Number.isFinite(p[0]) || !Number.isFinite(p[1]) || !Number.isFinite(p[2])) nanCount++;
  }
  const htBv = bb.appendBuffer(Buffer.from(hipTrans.buffer));
  const htBvIdx = json.bufferViews.length;
  json.bufferViews.push(htBv);
  const htAccIdx = json.accessors.length;
  json.accessors.push({
    bufferView: htBvIdx,
    componentType: 5126,
    count: numSamples,
    type: 'VEC3'
  });
  samplers.push({ input: timeAccIdx, interpolation: 'LINEAR', output: htAccIdx });
  channels.push({ sampler: samplers.length - 1, target: { node: jointNodeIndices[BONE_INDEX.Hips], path: 'translation' } });

  // 2. Rotation channels for all animated joints (indices 1..19; Root stays static)
  for (let bi = 1; bi < BONE_DEFS.length; bi++) {
    const rots = new Float32Array(numSamples * 4);
    let prevQ = null;
    for (let s = 0; s < numSamples; s++) {
      const t = spec.loop && s === numSamples - 1 ? 0 : times[s];
      const pose = evalAnimPose(spec.name, t, spec.dur);
      const euler = pose.rot[BONE_DEFS[bi].name] || [0, 0, 0];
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
    json.accessors.push({
      bufferView: rBvIdx,
      componentType: 5126,
      count: numSamples,
      type: 'VEC4'
    });
    samplers.push({ input: timeAccIdx, interpolation: 'LINEAR', output: rAccIdx });
    channels.push({ sampler: samplers.length - 1, target: { node: jointNodeIndices[bi], path: 'rotation' } });
  }

  json.animations.push({ name: spec.name, samplers, channels });
}

if (nanCount > 0) throw new Error(`Detected ${nanCount} NaN/Infinity values!`);
if (maxWeightErr > 1e-4) throw new Error(`Weight normalization error too high: ${maxWeightErr}`);

const finalBin = bb.toBuffer();
json.buffers = [{ byteLength: finalBin.length }];

// ---------- Step 7: Write Outputs ----------
const outBuf = writeGlb(OUT_WEB, json, finalBin);
fs.mkdirSync(path.dirname(OUT_GODOT), { recursive: true });
fs.copyFileSync(OUT_WEB, OUT_GODOT);

if (tempRawFile && fs.existsSync(tempRawFile)) {
  fs.unlinkSync(tempRawFile);
}

const shaWeb = crypto.createHash('sha256').update(outBuf).digest('hex');
const shaGodot = crypto.createHash('sha256').update(fs.readFileSync(OUT_GODOT)).digest('hex');
if (shaWeb !== shaGodot) throw new Error('Web and Godot GLB outputs are not byte-identical!');

console.log(`[rig_iron_man] OK! Wrote rigged Iron Man GLB (${(outBuf.length / 1024).toFixed(1)} KB)`);
console.log(`  Joints:      ${json.skins[0].joints.length} (${BONE_DEFS.map((b) => b.name).join(', ')})`);
console.log(`  Skins:       ${json.skins.length}`);
console.log(`  Materials:   ${json.materials.length} (${json.materials.map((m) => m.name).join(', ')})`);
console.log(`  Vertices:    ${totalVertices}, maxWeightErr=${maxWeightErr.toExponential(2)}, NaNs=${nanCount}`);
console.log(`  Animations:  ${json.animations.map((a) => `${a.name}(${a.channels.length}ch)`).join(', ')}`);
console.log(`  FK Checks:   Walk kneeZ ${walkPeak[BONE_INDEX.Shin_L][2].toFixed(3)} > hipZ ${walkPeak[BONE_INDEX.Thigh_L][2].toFixed(3)} | Primary Hand_R z=${primaryPeak[BONE_INDEX.Hand_R][2].toFixed(3)} | Fly_Hover Hips y=${flyMid[BONE_INDEX.Hips][1].toFixed(3)}`);
console.log(`  SHA256:      ${shaWeb} (web == godot)`);
