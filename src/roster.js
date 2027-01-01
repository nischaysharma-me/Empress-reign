import { CHARACTER_CONFIG } from './characters.js';
import { HYBRID_CREATURES } from './creatures.js';

/**
 * Unified Character Library containing ALL 9 characters currently in the game:
 *  - 3 Champions (Doctor Doom, Empress Reign, Iron Man)
 *  - 6 Procedural Hybrid Creatures
 */
export const CHARACTER_LIBRARY = [
  {
    id: 'doom',
    name: CHARACTER_CONFIG.doom.name,
    shortName: CHARACTER_CONFIG.doom.shortName,
    emblem: 'D',
    category: 'champion',
    badge: 'IRON & SORCERY',
    accentHex: '#27f584',
    maxHp: CHARACTER_CONFIG.doom.maxHp,
    maxShield: CHARACTER_CONFIG.doom.maxShield,
    moveSpeed: CHARACTER_CONFIG.doom.moveSpeed,
    desc: 'Null-Void Sanctuary • Place Swap • Infernal Fireballs • Cloning • Infinite Shield',
    tags: ['VOID', 'SWAP', 'CLONE', 'INF SHLD'],
    source: CHARACTER_CONFIG.doom
  },
  {
    id: 'empress',
    name: CHARACTER_CONFIG.empress.name,
    shortName: CHARACTER_CONFIG.empress.shortName,
    emblem: 'E',
    category: 'champion',
    badge: 'ASTRAL SOVEREIGN',
    accentHex: '#c77dff',
    maxHp: CHARACTER_CONFIG.empress.maxHp,
    maxShield: CHARACTER_CONFIG.empress.maxShield,
    moveSpeed: CHARACTER_CONFIG.empress.moveSpeed,
    desc: 'Mirror Dimension • Royal Flight • Stone Golems • Hitting Fireballs • Revive Once',
    tags: ['DIMENSION', 'FLY', 'GOLEMS', 'REVIVE'],
    source: CHARACTER_CONFIG.empress
  },
  {
    id: 'iron_man',
    name: CHARACTER_CONFIG.iron_man.name,
    shortName: CHARACTER_CONFIG.iron_man.shortName,
    emblem: 'IM',
    category: 'champion',
    badge: 'STARK MARK LXXXV',
    accentHex: '#ff3b30',
    maxHp: CHARACTER_CONFIG.iron_man.maxHp,
    maxShield: CHARACTER_CONFIG.iron_man.maxShield,
    moveSpeed: CHARACTER_CONFIG.iron_man.moveSpeed,
    desc: 'Chest Unibeam • Repulsor Flight • Micro-Missiles • Arc Overdrive • Nano-Shield',
    tags: ['UNIBEAM', 'FLIGHT', 'MISSILES', 'NANO SHLD'],
    source: CHARACTER_CONFIG.iron_man
  },
  ...HYBRID_CREATURES.map(c => {
    const meta = {
      void_serpent:   { badge: 'CYBER SERPENT',  emblem: 'VS', desc: 'Coiled hovering serpent with toxic-cyan spine fins and swift plasma strikes.', tags: ['HOVER', 'SWIFT', 'BOLTS'] },
      iron_gorgon:    { badge: 'ARMORED MECH',   emblem: 'IG', desc: 'Heavy bull-mech brute with amber visor, thick armor, and crushing blasts.',    tags: ['TANK', 'SHIELD', 'HEAVY'] },
      astral_stalker: { badge: 'SHADOW WRAITH',  emblem: 'AS', desc: 'Fastest hybrid hunter with crystal dorsal spikes and rapid arcane bolts.',     tags: ['FAST', 'BURST', 'DASH'] },
      magma_titan:    { badge: 'MOLTEN GOLEM',   emblem: 'MT', desc: 'Hulking basalt titan with a burning core, highest HP, and explosive force.',   tags: ['HP MAX', 'SPLASH', 'TITAN'] },
      frost_mantis:   { badge: 'CRYSTAL MECH',   emblem: 'FM', desc: 'Winged insectoid-mech with razor scythes, strong shields, and rapid fire.',    tags: ['HOVER', 'SHIELD', 'BLADES'] },
      rune_chimera:   { badge: 'MYTHIC CHIMERA', emblem: 'RC', desc: 'Sculpted bronze-rune chimera with skeletal wings, scorpion tail, and crimson volumetric mist.', tags: ['WINGS', 'VOLUMETRIC', 'RUNES'] }
    }[c.id];
    return {
      id: c.id,
      name: c.name,
      shortName: c.name,
      emblem: meta.emblem,
      category: 'hybrid',
      badge: meta.badge,
      accentHex: c.accentHex,
      maxHp: c.maxHp,
      maxShield: c.maxShield,
      moveSpeed: c.moveSpeed,
      desc: meta.desc,
      tags: meta.tags,
      source: {
        ...c,
        shortName: c.name,
        emblem: meta.emblem,
        primaryName: 'BOLT',
        heavyName: 'BLAST',
        multiName: 'VOLLEY',
        shieldName: 'WARD',
        dashName: 'DASH',
        ultName: 'NOVA'
      }
    };
  })
];

export const LIBRARY_BY_ID = Object.fromEntries(CHARACTER_LIBRARY.map(c => [c.id, c]));

export function getCharacterConfig(id) {
  return LIBRARY_BY_ID[id]?.source || CHARACTER_CONFIG.doom;
}
