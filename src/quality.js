/**
 * Hardware-aware Quality Presets tuned for smooth controls on 4 GB RAM mobiles
 * while preserving full fidelity on desktop GPUs.
 *
 * Stored in localStorage (`empress_quality`) as 'auto' | 'low' | 'medium' | 'high'.
 */
const STORAGE_KEY = 'empress_quality';

export const QUALITY_PRESETS = {
  low: {
    id: 'low',
    label: 'LOW (4GB)',
    pixelRatio: 1.0,
    minPixelRatio: 0.72,
    antialias: false,
    shadowEnabled: true,
    shadowSize: 512,
    shadowSoft: false,
    enableVolumetricFog: false,
    enablePhysicalMat: false,
    enablePointLights: false,
    pbrSize: 256,
    chimeraPbrSize: 256,
    anisotropy: 1,
    maxProjectiles: 72,
    maxSparks: 220,
    maxDebris: 48,
    maxCraters: 8,
    maxFlashes: 6,
    rubbleProps: 6,
    maxClones: 2,
    maxGolems: 2,
    chimeraEmbers: 56,
    hybridParticles: 40,
    aiHz: 20,
    physicsHz: 30,
    portraitSize: 128,
    lazyPortraits: true,
    adaptiveScale: true
  },
  medium: {
    id: 'medium',
    label: 'MED',
    pixelRatio: 1.25,
    minPixelRatio: 0.85,
    antialias: false,
    shadowEnabled: true,
    shadowSize: 1024,
    shadowSoft: false,
    enableVolumetricFog: true,
    enablePhysicalMat: true,
    enablePointLights: true,
    pbrSize: 256,
    chimeraPbrSize: 256,
    anisotropy: 4,
    maxProjectiles: 108,
    maxSparks: 380,
    maxDebris: 96,
    maxCraters: 12,
    maxFlashes: 8,
    rubbleProps: 12,
    maxClones: 3,
    maxGolems: 3,
    chimeraEmbers: 96,
    hybridParticles: 68,
    aiHz: 30,
    physicsHz: 45,
    portraitSize: 192,
    lazyPortraits: true,
    adaptiveScale: true
  },
  high: {
    id: 'high',
    label: 'HIGH',
    pixelRatio: 2.0,
    minPixelRatio: 1.0,
    antialias: true,
    shadowEnabled: true,
    shadowSize: 2048,
    shadowSoft: true,
    enableVolumetricFog: true,
    enablePhysicalMat: true,
    enablePointLights: true,
    pbrSize: 512,
    chimeraPbrSize: 512,
    anisotropy: 8,
    maxProjectiles: 144,
    maxSparks: 640,
    maxDebris: 160,
    maxCraters: 16,
    maxFlashes: 12,
    rubbleProps: 18,
    maxClones: 4,
    maxGolems: 4,
    chimeraEmbers: 136,
    hybridParticles: 96,
    aiHz: 60,
    physicsHz: 60,
    portraitSize: 256,
    lazyPortraits: true,
    adaptiveScale: false
  }
};

export function detectAutoQuality() {
  const isTouch = typeof window !== 'undefined' &&
    (('ontouchstart' in window) || navigator.maxTouchPoints > 0 || window.innerWidth <= 900);
  const mem = typeof navigator !== 'undefined' ? (navigator.deviceMemory || 0) : 0;
  const cores = typeof navigator !== 'undefined' ? (navigator.hardwareConcurrency || 0) : 0;

  if (mem > 0 && mem <= 4) return 'low';
  if (isTouch && (cores > 0 && cores <= 6)) return 'low';
  if (isTouch) return 'medium';
  if (cores > 0 && cores <= 4) return 'medium';
  return 'high';
}

export function getSavedQualityMode() {
  try {
    const val = localStorage.getItem(STORAGE_KEY);
    if (val === 'low' || val === 'medium' || val === 'high' || val === 'auto') return val;
  } catch {}
  return 'auto';
}

export function setSavedQualityMode(mode) {
  try {
    localStorage.setItem(STORAGE_KEY, mode);
  } catch {}
}

export function resolveQuality(mode = getSavedQualityMode()) {
  const resolved = mode === 'auto' ? detectAutoQuality() : mode;
  return QUALITY_PRESETS[resolved] || QUALITY_PRESETS.medium;
}

export const ACTIVE_QUALITY_MODE = getSavedQualityMode();
export const QUALITY = resolveQuality(ACTIVE_QUALITY_MODE);
