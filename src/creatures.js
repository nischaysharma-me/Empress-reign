import * as THREE from 'three';
import { spawnCyberSerpent } from './serpent.js';

export const HYBRID_CREATURES = [
  {
    id: 'void_serpent',
    name: 'VOID SERPENT',
    accent: 0x00f5d4,
    accentHex: '#00f5d4',
    primary: 0x102a36,
    secondary: 0x0a1720,
    maxHp: 135,
    maxShield: 75,
    moveSpeed: 13.4,
    dashSpeed: 34,
    dashCooldown: 4.8,
    primaryCd: 0.34,
    heavyCd: 4.6,
    shieldCd: 10,
    ultCd: 20
  },
  {
    id: 'iron_gorgon',
    name: 'IRON GORGON',
    accent: 0xffb703,
    accentHex: '#ffb703',
    primary: 0x4b5563,
    secondary: 0x1f2937,
    maxHp: 155,
    maxShield: 85,
    moveSpeed: 11.8,
    dashSpeed: 30,
    dashCooldown: 5.2,
    primaryCd: 0.38,
    heavyCd: 4.5,
    shieldCd: 9.5,
    ultCd: 20
  },
  {
    id: 'astral_stalker',
    name: 'ASTRAL STALKER',
    accent: 0xd946ef,
    accentHex: '#d946ef',
    primary: 0x261438,
    secondary: 0x12081c,
    maxHp: 125,
    maxShield: 80,
    moveSpeed: 14.2,
    dashSpeed: 38,
    dashCooldown: 4.2,
    primaryCd: 0.3,
    heavyCd: 4.4,
    shieldCd: 10,
    ultCd: 19
  },
  {
    id: 'magma_titan',
    name: 'MAGMA TITAN',
    accent: 0xff5400,
    accentHex: '#ff5400',
    primary: 0x2e2220,
    secondary: 0x1b1412,
    maxHp: 165,
    maxShield: 70,
    moveSpeed: 11.2,
    dashSpeed: 28,
    dashCooldown: 5.6,
    primaryCd: 0.42,
    heavyCd: 4.2,
    shieldCd: 10.5,
    ultCd: 21
  },
  {
    id: 'frost_mantis',
    name: 'FROST MANTIS',
    accent: 0x38bdf8,
    accentHex: '#38bdf8',
    primary: 0x1e3a5f,
    secondary: 0x0f1f36,
    maxHp: 130,
    maxShield: 90,
    moveSpeed: 13.8,
    dashSpeed: 36,
    dashCooldown: 4.4,
    primaryCd: 0.31,
    heavyCd: 4.5,
    shieldCd: 9.5,
    ultCd: 19.5
  },
  {
    id: 'rune_chimera',
    name: 'RUNE CHIMERA',
    accent: 0xf43f5e,
    accentHex: '#f43f5e',
    primary: 0x5c3d2e,
    secondary: 0x2b1b15,
    maxHp: 145,
    maxShield: 85,
    moveSpeed: 12.6,
    dashSpeed: 34,
    dashCooldown: 4.8,
    primaryCd: 0.35,
    heavyCd: 4.3,
    shieldCd: 9.8,
    ultCd: 20
  }
];

export const HYBRID_BY_ID = Object.fromEntries(HYBRID_CREATURES.map(c => [c.id, c]));

const _auraGeo = new THREE.RingGeometry(0.8, 1.05, 24);
const _shieldGeo = new THREE.SphereGeometry(1.8, 18, 12);

/**
 * Spawns one of 6 unique procedural PBR hybrid creatures (grounded at y = 0).
 * Returns the exact same instance shape as CharacterLibrary.spawnInstance()
 * plus an optional `animate(dt, elapsed)` callback for wings/limbs/tails.
 */
export function spawnHybridCreature(cfg) {
  if (cfg.id === 'void_serpent') {
    return spawnCyberSerpent(cfg, _auraGeo, _shieldGeo);
  }
  const root = new THREE.Group();
  const model = new THREE.Group();
  root.add(model);

  const mainMat = new THREE.MeshStandardMaterial({
    color: cfg.primary,
    roughness: 0.48,
    metalness: cfg.id === 'iron_gorgon' || cfg.id === 'frost_mantis' ? 0.78 : 0.36
  });
  const darkMat = new THREE.MeshStandardMaterial({
    color: cfg.secondary,
    roughness: 0.65,
    metalness: 0.28
  });
  const glowMat = new THREE.MeshStandardMaterial({
    color: cfg.accent,
    emissive: cfg.accent,
    emissiveIntensity: 1.5,
    roughness: 0.18,
    metalness: 0.2
  });

  const materials = [mainMat, darkMat, glowMat];
  materials.forEach(m => {
    m.userData.baseEmissiveIntensity = m.emissiveIntensity ?? 0;
    m.userData.baseEmissiveHex = m.emissive ? m.emissive.getHex() : cfg.accent;
  });

  const animParts = { wings: [], arms: [], tails: [], hover: false };

  const addEyes = (y, z = -0.38, spread = 0.16, r = 0.08) => {
    const eGeo = new THREE.SphereGeometry(r, 8, 8);
    const eL = new THREE.Mesh(eGeo, glowMat);
    eL.position.set(-spread, y, z);
    const eR = new THREE.Mesh(eGeo, glowMat);
    eR.position.set(spread, y, z);
    model.add(eL, eR);
  };

  if (cfg.id === 'void_serpent') {
    // Coiled cyber-serpent floating upright with glowing spine fins
    animParts.hover = true;
    const coilBase = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.22, 8, 20), darkMat);
    coilBase.rotation.x = Math.PI / 2;
    coilBase.position.y = 0.28;
    coilBase.castShadow = true;

    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.52, 1.55, 8), mainMat);
    torso.position.y = 1.15;
    torso.castShadow = true;

    const hood = new THREE.Mesh(new THREE.ConeGeometry(0.75, 0.9, 6), mainMat);
    hood.scale.set(1.25, 1.0, 0.45);
    hood.position.set(0, 1.95, 0.06);

    const head = new THREE.Mesh(new THREE.ConeGeometry(0.36, 0.85, 6), darkMat);
    head.rotation.x = -Math.PI / 2;
    head.position.set(0, 2.22, -0.32);
    head.castShadow = true;

    const crestL = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.72, 5), glowMat);
    crestL.position.set(-0.28, 2.55, 0.05); crestL.rotation.z = 0.4;
    const crestR = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.72, 5), glowMat);
    crestR.position.set(0.28, 2.55, 0.05); crestR.rotation.z = -0.4;

    const spineFin = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.2, 0.45), glowMat);
    spineFin.position.set(0, 1.3, 0.42);
    animParts.tails.push(spineFin);

    model.add(coilBase, torso, hood, head, crestL, crestR, spineFin);
    addEyes(2.26, -0.58, 0.16, 0.075);
  } else if (cfg.id === 'iron_gorgon') {
    // Heavy armored bull-mech hybrid with glowing visor & massive gauntlets
    const torso = new THREE.Mesh(new THREE.BoxGeometry(1.35, 1.25, 0.92), mainMat);
    torso.position.y = 1.48;
    torso.castShadow = true;

    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.28, 0), glowMat);
    core.position.set(0, 1.55, -0.48);

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.62, 0.75), darkMat);
    head.position.set(0, 2.38, -0.14);
    head.castShadow = true;

    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.16, 0.1), glowMat);
    visor.position.set(0, 2.42, -0.52);

    const hornL = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.85, 6), glowMat);
    hornL.position.set(-0.56, 2.66, -0.16); hornL.rotation.z = 0.85;
    const hornR = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.85, 6), glowMat);
    hornR.position.set(0.56, 2.66, -0.16); hornR.rotation.z = -0.85;

    const armGeo = new THREE.BoxGeometry(0.46, 1.25, 0.46);
    const armL = new THREE.Mesh(armGeo, darkMat); armL.position.set(-0.96, 1.38, 0); armL.castShadow = true;
    const armR = new THREE.Mesh(armGeo, darkMat); armR.position.set(0.96, 1.38, 0); armR.castShadow = true;
    animParts.arms.push(armL, armR);

    const legGeo = new THREE.BoxGeometry(0.44, 0.92, 0.5);
    const legL = new THREE.Mesh(legGeo, mainMat); legL.position.set(-0.38, 0.46, 0);
    const legR = new THREE.Mesh(legGeo, mainMat); legR.position.set(0.38, 0.46, 0);

    model.add(torso, core, head, visor, hornL, hornR, armL, armR, legL, legR);
  } else if (cfg.id === 'astral_stalker') {
    // Sleek shadow-panther / arcane wraith hybrid with crystal dorsal spikes
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.42, 0.95, 6, 10), mainMat);
    torso.position.y = 1.38;
    torso.rotation.x = 0.25;
    torso.castShadow = true;

    const head = new THREE.Mesh(new THREE.OctahedronGeometry(0.38, 0), darkMat);
    head.position.set(0, 2.18, -0.22);
    head.scale.set(0.9, 0.9, 1.25);

    const earL = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.42, 4), glowMat);
    earL.position.set(-0.22, 2.55, -0.1);
    const earR = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.42, 4), glowMat);
    earR.position.set(0.22, 2.55, -0.1);

    const armGeo = new THREE.BoxGeometry(0.24, 1.1, 0.26);
    const armL = new THREE.Mesh(armGeo, darkMat); armL.position.set(-0.56, 1.26, -0.1);
    const armR = new THREE.Mesh(armGeo, darkMat); armR.position.set(0.56, 1.26, -0.1);
    animParts.arms.push(armL, armR);

    const legL = new THREE.Mesh(armGeo, mainMat); legL.position.set(-0.28, 0.55, 0.12);
    const legR = new THREE.Mesh(armGeo, mainMat); legR.position.set(0.28, 0.55, 0.12);

    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.12, 1.35, 5), glowMat);
    tail.position.set(0, 1.15, 0.72); tail.rotation.x = 1.0;
    animParts.tails.push(tail);

    model.add(torso, head, earL, earR, armL, armR, legL, legR, tail);
    addEyes(2.22, -0.56, 0.14, 0.075);
  } else if (cfg.id === 'magma_titan') {
    // Hulking molten basalt demon-golem hybrid
    const torso = new THREE.Mesh(new THREE.DodecahedronGeometry(0.88, 0), mainMat);
    torso.position.y = 1.62;
    torso.scale.set(1.12, 1.18, 0.88);
    torso.castShadow = true;

    const core = new THREE.Mesh(new THREE.SphereGeometry(0.38, 10, 10), glowMat);
    core.position.set(0, 1.58, -0.58);

    const head = new THREE.Mesh(new THREE.DodecahedronGeometry(0.42, 0), darkMat);
    head.position.set(0, 2.66, -0.08);
    head.castShadow = true;

    const crown = new THREE.Mesh(new THREE.TorusGeometry(0.48, 0.07, 6, 12), glowMat);
    crown.rotation.x = Math.PI / 2;
    crown.position.set(0, 3.05, -0.08);

    const armGeo = new THREE.DodecahedronGeometry(0.44, 0);
    const armL = new THREE.Mesh(armGeo, darkMat); armL.position.set(-1.18, 1.48, 0); armL.scale.set(0.9, 1.55, 0.9); armL.castShadow = true;
    const armR = new THREE.Mesh(armGeo, darkMat); armR.position.set(1.18, 1.48, 0); armR.scale.set(0.9, 1.55, 0.9); armR.castShadow = true;
    animParts.arms.push(armL, armR);

    const legGeo = new THREE.BoxGeometry(0.46, 0.95, 0.46);
    const legL = new THREE.Mesh(legGeo, mainMat); legL.position.set(-0.42, 0.48, 0);
    const legR = new THREE.Mesh(legGeo, mainMat); legR.position.set(0.42, 0.48, 0);

    model.add(torso, core, head, crown, armL, armR, legL, legR);
    addEyes(2.68, -0.44, 0.16, 0.085);
  } else if (cfg.id === 'frost_mantis') {
    // Winged crystalline insectoid-mech hybrid with glowing scythe blades
    animParts.hover = true;
    const torso = new THREE.Mesh(new THREE.OctahedronGeometry(0.55, 0), mainMat);
    torso.scale.set(0.85, 1.65, 0.72);
    torso.position.y = 1.48;
    torso.castShadow = true;

    const head = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.58, 4), darkMat);
    head.rotation.x = Math.PI;
    head.position.set(0, 2.38, -0.1);

    const wingGeo = new THREE.BoxGeometry(1.55, 0.08, 0.65);
    const wingL = new THREE.Mesh(wingGeo, glowMat);
    wingL.position.set(-0.98, 1.85, 0.28);
    const wingR = new THREE.Mesh(wingGeo, glowMat);
    wingR.position.set(0.98, 1.85, 0.28);
    animParts.wings.push(wingL, wingR);

    const bladeGeo = new THREE.ConeGeometry(0.14, 1.45, 4);
    const armL = new THREE.Mesh(bladeGeo, glowMat);
    armL.position.set(-0.78, 1.38, -0.35); armL.rotation.x = -Math.PI * 0.65;
    const armR = new THREE.Mesh(bladeGeo, glowMat);
    armR.position.set(0.78, 1.38, -0.35); armR.rotation.x = -Math.PI * 0.65;
    animParts.arms.push(armL, armR);

    const legGeo = new THREE.CylinderGeometry(0.08, 0.14, 0.95, 5);
    const legL = new THREE.Mesh(legGeo, darkMat); legL.position.set(-0.28, 0.5, 0);
    const legR = new THREE.Mesh(legGeo, darkMat); legR.position.set(0.28, 0.5, 0);

    model.add(torso, head, wingL, wingR, armL, armR, legL, legR);
    addEyes(2.4, -0.3, 0.16, 0.085);
  } else {
    // Rune Chimera: armored winged lion-sorcerer hybrid
    const torso = new THREE.Mesh(new THREE.BoxGeometry(1.05, 1.28, 0.78), mainMat);
    torso.position.y = 1.48;
    torso.castShadow = true;

    const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.4, 0), darkMat);
    head.position.set(0, 2.42, -0.12);
    head.castShadow = true;

    const hornL = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.56, 5), glowMat);
    hornL.position.set(-0.34, 2.75, 0.05); hornL.rotation.z = 0.45;
    const hornR = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.56, 5), glowMat);
    hornR.position.set(0.34, 2.75, 0.05); hornR.rotation.z = -0.45;

    const wingGeo = new THREE.BoxGeometry(1.75, 0.95, 0.12);
    const wingL = new THREE.Mesh(wingGeo, darkMat);
    wingL.position.set(-1.12, 1.95, 0.36);
    const wingR = new THREE.Mesh(wingGeo, darkMat);
    wingR.position.set(1.12, 1.95, 0.36);
    animParts.wings.push(wingL, wingR);

    const armGeo = new THREE.BoxGeometry(0.32, 1.15, 0.32);
    const armL = new THREE.Mesh(armGeo, mainMat); armL.position.set(-0.74, 1.38, 0);
    const armR = new THREE.Mesh(armGeo, mainMat); armR.position.set(0.74, 1.38, 0);
    animParts.arms.push(armL, armR);

    const legGeo = new THREE.BoxGeometry(0.34, 0.88, 0.38);
    const legL = new THREE.Mesh(legGeo, darkMat); legL.position.set(-0.3, 0.44, 0);
    const legR = new THREE.Mesh(legGeo, darkMat); legR.position.set(0.3, 0.44, 0);

    model.add(torso, head, hornL, hornR, wingL, wingR, armL, armR, legL, legR);
    addEyes(2.44, -0.46, 0.14, 0.08);
  }

  const ringMat = new THREE.MeshBasicMaterial({
    color: cfg.accent,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.72
  });
  const ring = new THREE.Mesh(_auraGeo, ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.06;
  root.add(ring);

  const shieldMat = new THREE.MeshBasicMaterial({
    color: cfg.accent,
    transparent: true,
    opacity: 0.28,
    wireframe: true
  });
  const shieldDome = new THREE.Mesh(_shieldGeo, shieldMat);
  shieldDome.position.y = 1.35;
  shieldDome.visible = false;
  root.add(shieldDome);

  const baseY = animParts.hover ? 0.25 : 0;
  model.position.y = baseY;

  return {
    root,
    model,
    baseY,
    materials,
    extraMaterials: [ringMat, shieldMat],
    ring,
    shieldDome,
    mixer: null,
    action: null,
    isCreature: true,
    animate(elapsed, seedOffset = 0) {
      const t = elapsed + seedOffset;
      if (animParts.wings.length === 2) {
        const flap = Math.sin(t * 7.5) * 0.45;
        animParts.wings[0].rotation.y = flap;
        animParts.wings[1].rotation.y = -flap;
      }
      if (animParts.arms.length === 2) {
        const swing = Math.sin(t * 5.2) * 0.35;
        animParts.arms[0].rotation.x = swing;
        animParts.arms[1].rotation.x = -swing;
      }
      if (animParts.tails.length > 0) {
        animParts.tails[0].rotation.z = Math.sin(t * 4.5) * 0.25;
      }
    }
  };
}
