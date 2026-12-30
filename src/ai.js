import * as YUKA from 'yuka';

export const AI_DIFFICULTIES = {
  easy: {
    id: 'easy',
    label: 'EASY',
    speedMult: 0.56,
    bossSpeedMult: 0.64,
    aimSpread: 2.3,
    primaryChance: 0.042,
    heavyChance: 0.014,
    ultChance: 0.008,
    sigChance: 0.006, // occasional superpower usage
    dashChance: 0.0012,
    dodgeChance: 0.2,
    retreatHpPct: 0.35,
    sigCdScale: 1.55
  },
  medium: {
    id: 'medium',
    label: 'MEDIUM',
    speedMult: 0.72,
    bossSpeedMult: 0.80,
    aimSpread: 1.15,
    primaryChance: 0.072,
    heavyChance: 0.030,
    ultChance: 0.018,
    sigChance: 0.018, // actively casts Dimension, Fly, Golems, Fireballs, Void, Clone, Shield!
    dashChance: 0.0032,
    dodgeChance: 0.55,
    retreatHpPct: 0.45,
    sigCdScale: 1.15
  },
  hard: {
    id: 'hard',
    label: 'HARD',
    speedMult: 0.86,
    bossSpeedMult: 0.94,
    aimSpread: 0.52,
    primaryChance: 0.115,
    heavyChance: 0.048,
    ultChance: 0.030,
    sigChance: 0.032, // relentless superpower combos & prediction
    dashChance: 0.0065,
    dodgeChance: 0.85,
    retreatHpPct: 0.52,
    sigCdScale: 0.85
  }
};

class BaseAIState extends YUKA.State {
  constructor(name) {
    super();
    this.name = name;
  }
}

class ChaseState extends BaseAIState {
  constructor() { super('chase'); }
  enter(v) {
    v.userData.stateTimer = 1.4 + Math.random() * 1.2;
  }
  execute(v) {
    const ctx = v.userData.ctx;
    if (!ctx) return;
    if (ctx.needRetreat) return v.userData.fsm.changeTo('retreat');
    if (ctx.incomingThreat) return v.userData.fsm.changeTo('evade');
    if (ctx.targetDist < 21) return v.userData.fsm.changeTo('combat');
  }
}

class CombatState extends BaseAIState {
  constructor() { super('combat'); }
  enter(v) {
    v.userData.stateTimer = 1.8 + Math.random() * 1.6;
  }
  execute(v) {
    const ctx = v.userData.ctx;
    if (!ctx) return;
    if (ctx.needRetreat) return v.userData.fsm.changeTo('retreat');
    if (ctx.incomingThreat) return v.userData.fsm.changeTo('evade');
    if (ctx.targetDist > 26) return v.userData.fsm.changeTo('chase');
    if (v.userData.stateTimer <= 0 && Math.random() < 0.45) {
      v.userData.fsm.changeTo('flank');
    }
  }
}

class FlankState extends BaseAIState {
  constructor() { super('flank'); }
  enter(v) {
    v.userData.stateTimer = 1.1 + Math.random() * 1.0;
    v.userData.flankDir = Math.random() > 0.5 ? 1 : -1;
  }
  execute(v) {
    const ctx = v.userData.ctx;
    if (!ctx) return;
    if (ctx.needRetreat) return v.userData.fsm.changeTo('retreat');
    if (ctx.incomingThreat) return v.userData.fsm.changeTo('evade');
    if (v.userData.stateTimer <= 0) {
      v.userData.fsm.changeTo(ctx.targetDist > 24 ? 'chase' : 'combat');
    }
  }
}

class RetreatState extends BaseAIState {
  constructor() { super('retreat'); }
  enter(v) {
    v.userData.stateTimer = 1.6 + Math.random() * 1.0;
  }
  execute(v) {
    const ctx = v.userData.ctx;
    if (!ctx) return;
    if (!ctx.needRetreat && v.userData.stateTimer <= 0) {
      v.userData.fsm.changeTo('combat');
    }
  }
}

class EvadeState extends BaseAIState {
  constructor() { super('evade'); }
  enter(v) {
    v.userData.stateTimer = 0.48 + Math.random() * 0.25;
  }
  execute(v) {
    const ctx = v.userData.ctx;
    if (!ctx) return;
    if (v.userData.stateTimer <= 0 || !ctx.incomingThreat) {
      v.userData.fsm.changeTo(ctx.needRetreat ? 'retreat' : 'combat');
    }
  }
}

const STATE_CHASE = new ChaseState();
const STATE_COMBAT = new CombatState();
const STATE_FLANK = new FlankState();
const STATE_RETREAT = new RetreatState();
const STATE_EVADE = new EvadeState();

/**
 * Yuka-powered NPC AI manager for Battle Royale combatants.
 * Combines Yuka Steering Behaviors (Seek, Flee, Wander, Separation) with a
 * 5-state Finite State Machine (Chase, Combat, Flank, Retreat, Evade).
 */
export class YukaAIManager {
  constructor() {
    this.entityManager = new YUKA.EntityManager();
    this.vehicles = new Map(); // fighter -> YUKA.Vehicle
    this.difficulty = 'medium';
    this._seekTarget = new YUKA.Vector3();
    this._fleeTarget = new YUKA.Vector3();
    this._steerOut = { x: 0, z: 0, state: 'chase' };
  }

  getDifficultyConfig() {
    return AI_DIFFICULTIES[this.difficulty] || AI_DIFFICULTIES.medium;
  }

  setDifficulty(diffId) {
    if (AI_DIFFICULTIES[diffId]) {
      this.difficulty = diffId;
    }
  }

  clear() {
    this.entityManager.clear();
    this.vehicles.clear();
  }

  register(fighter) {
    if (!fighter || fighter.isPlayer || this.vehicles.has(fighter)) return;

    const v = new YUKA.Vehicle();
    v.position.set(fighter.x, 0, fighter.z);
    v.maxSpeed = fighter.cfg.moveSpeed;
    v.maxForce = 28;
    v.mass = 1.0;
    v.updateOrientation = false; // We handle smooth yaw & lean ourselves in main.js

    const seek = new YUKA.SeekBehavior(new YUKA.Vector3(fighter.x, 0, fighter.z));
    seek.active = false;
    seek.weight = 1.4;

    const flee = new YUKA.FleeBehavior(new YUKA.Vector3(fighter.x, 0, fighter.z));
    flee.panicDistance = 18;
    flee.active = false;
    flee.weight = 1.7;

    const wander = new YUKA.WanderBehavior(1.6, 2.2, 1.8);
    wander.active = true;
    wander.weight = 0.42;

    const separation = new YUKA.SeparationBehavior();
    separation.weight = 1.85;

    v.steering.add(seek);
    v.steering.add(flee);
    v.steering.add(wander);
    v.steering.add(separation);

    const fsm = new YUKA.StateMachine(v);
    fsm.add('chase', STATE_CHASE);
    fsm.add('combat', STATE_COMBAT);
    fsm.add('flank', STATE_FLANK);
    fsm.add('retreat', STATE_RETREAT);
    fsm.add('evade', STATE_EVADE);

    v.userData = {
      fighter,
      seek,
      flee,
      wander,
      separation,
      fsm,
      stateName: 'chase',
      stateTimer: 1.0,
      flankDir: Math.random() > 0.5 ? 1 : -1,
      ctx: null
    };
    fsm.changeTo('chase');

    this.entityManager.add(v);
    this.vehicles.set(fighter, v);
  }

  unregister(fighter) {
    const v = this.vehicles.get(fighter);
    if (!v) return;
    this.entityManager.remove(v);
    this.vehicles.delete(fighter);
  }

  /**
   * Computes steering velocity (moveX, moveZ) and current FSM state for one NPC.
   */
  computeSteering(fighter, dt, context) {
    let v = this.vehicles.get(fighter);
    if (!v) {
      this.register(fighter);
      v = this.vehicles.get(fighter);
    }

    const diff = this.getDifficultyConfig();
    const speedScale = fighter.isClone
      ? diff.speedMult * 0.88
      : (fighter.isRivalBoss ? diff.bossSpeedMult : diff.speedMult);
    v.maxSpeed = fighter.cfg.moveSpeed * speedScale * (context.dimSlow || 1.0);

    // Sync world position from Jolt/physics into Yuka vehicle (zero array alloc!)
    v.position.set(fighter.x, 0, fighter.z);
    v.neighbors.length = 0;
    for (const [other, ov] of this.vehicles.entries()) {
      if (other === fighter || !other.alive) continue;
      const dSq = v.position.squaredDistanceTo(ov.position);
      if (dSq < 36) v.neighbors.push(ov);
    }

    v.userData.stateTimer -= dt;
    v.userData.ctx = context;

    const fsm = v.userData.fsm;
    const stateName = v.userData.stateName || 'chase';
    const nextState = this._evalFSM(stateName, v, context);
    if (nextState !== stateName) {
      v.userData.stateName = nextState;
      fsm.changeTo(nextState);
    }

    const { seek, flee, wander } = v.userData;
    seek.active = false;
    flee.active = false;
    wander.active = false;

    const target = context.target;
    const healLoot = context.healLoot;
    const stormCenter = context.stormCenter;

    // Storm safety overrides everything
    if (context.inStorm) {
      seek.target.set(stormCenter.x, 0, stormCenter.z);
      seek.active = true;
      seek.weight = 2.6;
    } else if (nextState === 'retreat' && healLoot) {
      seek.target.set(healLoot.x, 0, healLoot.z);
      seek.active = true;
      seek.weight = 2.1;
      if (target) {
        flee.target.set(target.x, 0, target.z);
        flee.active = true;
        flee.weight = 1.1;
      }
    } else if (nextState === 'retreat' && target) {
      flee.target.set(target.x, 0, target.z);
      flee.active = true;
      flee.weight = 2.2;
    } else if (nextState === 'evade' && context.threatPos) {
      flee.target.set(context.threatPos.x, 0, context.threatPos.z);
      flee.active = true;
      flee.weight = 2.8;
    } else if (nextState === 'chase' && target) {
      seek.target.set(target.x, 0, target.z);
      seek.active = true;
      seek.weight = 1.8;
      wander.active = true;
      wander.weight = 0.45;
    } else if ((nextState === 'combat' || nextState === 'flank') && target) {
      const dx = target.x - fighter.x;
      const dz = target.z - fighter.z;
      const dist = Math.hypot(dx, dz) || 1;
      const nx = dx / dist;
      const nz = dz / dist;
      const px = -nz * v.userData.flankDir;
      const pz = nx * v.userData.flankDir;

      // Orbit / flank target at optimal range (12-19m)
      const radialPush = dist > 20 ? 1.0 : (dist < 10 ? -0.9 : 0.1);
      const flankScale = nextState === 'flank' ? 1.55 : 0.95;
      seek.target.set(
        fighter.x + (nx * radialPush + px * flankScale) * 14,
        0,
        fighter.z + (nz * radialPush + pz * flankScale) * 14
      );
      seek.active = true;
      seek.weight = nextState === 'flank' ? 2.0 : 1.5;
      wander.active = true;
      wander.weight = 0.25;
    } else {
      wander.active = true;
      wander.weight = 1.0;
    }

    v.update(dt);
    this._steerOut.x = v.velocity.x;
    this._steerOut.z = v.velocity.z;
    this._steerOut.state = nextState;
    return this._steerOut;
  }

  _evalFSM(state, v, ctx) {
    if (ctx.needRetreat) return 'retreat';
    if (ctx.incomingThreat && state !== 'retreat') return 'evade';
    if (state === 'chase') {
      if (ctx.targetDist < 21) return 'combat';
    } else if (state === 'combat') {
      if (ctx.targetDist > 26) return 'chase';
      if (v.userData.stateTimer <= 0 && Math.random() < 0.45) return 'flank';
    } else if (state === 'flank') {
      if (v.userData.stateTimer <= 0) return ctx.targetDist > 24 ? 'chase' : 'combat';
    } else if (state === 'retreat') {
      if (!ctx.needRetreat && v.userData.stateTimer <= 0) return 'combat';
    } else if (state === 'evade') {
      if (v.userData.stateTimer <= 0 || !ctx.incomingThreat) return 'combat';
    }
    return state;
  }
}
