import * as THREE from 'three';
import { spawnCyberSerpent } from './serpent.js';
import { spawnUpgradedHybrid } from './hybrids.js';
import { spawnRuneChimera } from './chimera.js';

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
const _shieldGeo = new THREE.SphereGeometry(1.82, 26, 18);

/**
 * Spawns one of the 6 upgraded hybrid creatures — ALL with real
 * Skeleton/SkinnedMesh animation, GLSL GPU particle auras, and procedural PBR!
 */
export function spawnHybridCreature(cfg) {
  if (cfg.id === 'void_serpent') {
    return spawnCyberSerpent(cfg, _auraGeo, _shieldGeo);
  }
  if (cfg.id === 'rune_chimera') {
    return spawnRuneChimera(cfg, _auraGeo, _shieldGeo);
  }
  return spawnUpgradedHybrid(cfg, _auraGeo, _shieldGeo);
}
