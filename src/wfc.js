/**
 * Wave Function Collapse (WFC) generator for the Latverian Citadel Battle Royale arena.
 * Uses socket-based adjacency rules, weighted Shannon entropy selection,
 * BFS constraint propagation, and contradiction retry.
 */

// Seeded PRNG (Mulberry32)
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Sockets: O = open courtyard, W = stone walkway, R = ruined wall line
export const WFC_TILES = [
  { id: 'open',      sockets: { N: 'O', E: 'O', S: 'O', W: 'O' }, weight: 5.5 },
  { id: 'pillar',    sockets: { N: 'O', E: 'O', S: 'O', W: 'O' }, weight: 2.2 },
  { id: 'brazier',   sockets: { N: 'O', E: 'O', S: 'O', W: 'O' }, weight: 1.4 },
  { id: 'spire',     sockets: { N: 'O', E: 'O', S: 'O', W: 'O' }, weight: 1.0, outerOnly: true },

  { id: 'road_ns',   sockets: { N: 'W', E: 'O', S: 'W', W: 'O' }, weight: 2.4 },
  { id: 'road_ew',   sockets: { N: 'O', E: 'W', S: 'O', W: 'W' }, weight: 2.4 },
  { id: 'crossroad', sockets: { N: 'W', E: 'W', S: 'W', W: 'W' }, weight: 1.8 },
  { id: 'corner_ne', sockets: { N: 'W', E: 'W', S: 'O', W: 'O' }, weight: 1.6 },
  { id: 'corner_es', sockets: { N: 'O', E: 'W', S: 'W', W: 'O' }, weight: 1.6 },
  { id: 'corner_sw', sockets: { N: 'O', E: 'O', S: 'W', W: 'W' }, weight: 1.6 },
  { id: 'corner_nw', sockets: { N: 'W', E: 'O', S: 'O', W: 'W' }, weight: 1.6 },
  { id: 'arch_ns',   sockets: { N: 'W', E: 'O', S: 'W', W: 'O' }, weight: 1.5 },
  { id: 'arch_ew',   sockets: { N: 'O', E: 'W', S: 'O', W: 'W' }, weight: 1.5 },

  { id: 'wall_ns',    sockets: { N: 'R', E: 'O', S: 'R', W: 'O' }, weight: 2.0 },
  { id: 'wall_ew',    sockets: { N: 'O', E: 'R', S: 'O', W: 'R' }, weight: 2.0 },
  { id: 'wall_end_n', sockets: { N: 'R', E: 'O', S: 'O', W: 'O' }, weight: 1.7 },
  { id: 'wall_end_s', sockets: { N: 'O', E: 'O', S: 'R', W: 'O' }, weight: 1.7 },
  { id: 'wall_end_e', sockets: { N: 'O', E: 'R', S: 'O', W: 'O' }, weight: 1.7 },
  { id: 'wall_end_w', sockets: { N: 'O', E: 'O', S: 'O', W: 'R' }, weight: 1.7 }
];

const TILE_BY_ID = Object.fromEntries(WFC_TILES.map(t => [t.id, t]));
const DIRS = [
  { name: 'N', opp: 'S', dx: 0, dy: -1 },
  { name: 'E', opp: 'W', dx: 1, dy: 0 },
  { name: 'S', opp: 'N', dx: 0, dy: 1 },
  { name: 'W', opp: 'E', dx: -1, dy: 0 }
];

function shannonEntropy(options, rand) {
  let sumW = 0;
  let sumWLogW = 0;
  for (let i = 0; i < options.length; i++) {
    const w = TILE_BY_ID[options[i]].weight;
    sumW += w;
    sumWLogW += w * Math.log(w);
  }
  return Math.log(sumW) - sumWLogW / sumW + rand() * 0.001;
}

function weightedPick(options, rand) {
  let total = 0;
  for (const id of options) total += TILE_BY_ID[id].weight;
  let r = rand() * total;
  for (const id of options) {
    r -= TILE_BY_ID[id].weight;
    if (r <= 0) return id;
  }
  return options[options.length - 1];
}

/**
 * Solves a gridSize x gridSize Wave Function Collapse map.
 * Returns { seed, gridSize, tiles: string[][], stats }.
 */
export function generateWFCGrid(gridSize = 11, seed = Math.floor(Math.random() * 90000) + 10000) {
  const maxAttempts = 24;
  const center = Math.floor(gridSize / 2);

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const runSeed = seed + attempt * 137;
    const rand = mulberry32(runSeed);

    // Initialize domain for every cell
    const wave = Array.from({ length: gridSize }, (_, y) =>
      Array.from({ length: gridSize }, (_, x) => {
        const distFromCenter = Math.hypot(x - center, y - center);
        // Keep exact center tile a grand crossroad, adjacent ring open for showcase
        if (x === center && y === center) return ['crossroad'];
        if (distFromCenter <= 1.5) return ['open', 'road_ns', 'road_ew', 'brazier'];
        // Exclude tiles that fall outside the circular island
        if (distFromCenter > gridSize * 0.48) return ['open'];
        return WFC_TILES.filter(t => !t.outerOnly || distFromCenter >= gridSize * 0.32).map(t => t.id);
      })
    );

    const propagate = (startX, startY) => {
      const queue = [[startX, startY]];
      while (queue.length > 0) {
        const [cx, cy] = queue.shift();
        const curOptions = wave[cy][cx];
        if (curOptions.length === 0) return false;

        for (const d of DIRS) {
          const nx = cx + d.dx;
          const ny = cy + d.dy;
          if (nx < 0 || ny < 0 || nx >= gridSize || ny >= gridSize) continue;

          const allowedSockets = new Set(curOptions.map(id => TILE_BY_ID[id].sockets[d.name]));
          const neighOptions = wave[ny][nx];
          const filtered = neighOptions.filter(id => allowedSockets.has(TILE_BY_ID[id].sockets[d.opp]));
          if (filtered.length === 0) return false;
          if (filtered.length < neighOptions.length) {
            wave[ny][nx] = filtered;
            queue.push([nx, ny]);
          }
        }
      }
      return true;
    };

    // Initial propagation from constrained center/rim
    let ok = true;
    for (let y = 0; y < gridSize && ok; y++) {
      for (let x = 0; x < gridSize && ok; x++) {
        if (wave[y][x].length < WFC_TILES.length) {
          ok = propagate(x, y);
        }
      }
    }

    // Main WFC collapse loop
    while (ok) {
      let bestX = -1, bestY = -1, bestEntropy = Infinity;
      for (let y = 0; y < gridSize; y++) {
        for (let x = 0; x < gridSize; x++) {
          const len = wave[y][x].length;
          if (len > 1) {
            const e = shannonEntropy(wave[y][x], rand);
            if (e < bestEntropy) {
              bestEntropy = e;
              bestX = x;
              bestY = y;
            }
          }
        }
      }
      if (bestX === -1) break; // All cells collapsed!

      const chosen = weightedPick(wave[bestY][bestX], rand);
      wave[bestY][bestX] = [chosen];
      ok = propagate(bestX, bestY);
    }

    if (ok) {
      const tiles = wave.map(row => row.map(cell => cell[0]));
      const counts = {};
      for (const row of tiles) {
        for (const id of row) counts[id] = (counts[id] || 0) + 1;
      }
      return {
        seed: runSeed,
        gridSize,
        tiles,
        stats: {
          attempts: attempt + 1,
          counts
        }
      };
    }
  }

  // Safe guaranteed fallback grid if all retries hit a rare contradiction
  const tiles = Array.from({ length: gridSize }, () => Array(gridSize).fill('open'));
  tiles[center][center] = 'crossroad';
  return { seed, gridSize, tiles, stats: { attempts: maxAttempts, fallback: true } };
}
