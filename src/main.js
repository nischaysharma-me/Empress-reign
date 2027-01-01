import './style.css';
import * as THREE from 'three';
import { Arena } from './arena.js';
import { CharacterLibrary, CHARACTER_CONFIG } from './characters.js';
import { EffectsManager } from './effects.js';
import { UIController } from './ui.js';
import { sound } from './audio.js';
import { buildCitadelEnvironment } from './pbr.js';
import { JoltPhysicsWorld } from './physics.js';
import { PowersManager, SIGNATURE_POWERS } from './powers.js';
import { MobileControls } from './mobile.js';
import { HYBRID_CREATURES, HYBRID_BY_ID, spawnHybridCreature } from './creatures.js';
import { CHARACTER_LIBRARY, LIBRARY_BY_ID, getCharacterConfig } from './roster.js';
import { bakeCharacterPortraits } from './previews.js';
import { EffekseerManager, getPlasmaProfile } from './effekseer.js';
import { YukaAIManager } from './ai.js';
import { QUALITY, ACTIVE_QUALITY_MODE, setSavedQualityMode } from './quality.js';

const ROSTER_NAMES = {
  doom: ['DOOMBOT ALPHA', 'DOOMBOT IRON', 'LATVERIAN GUARD'],
  empress: ['ASTRAL ARCHON', 'VOID SOVEREIGN', 'RUNE VALKYRIE']
};

const MAX_PROJECTILES = QUALITY.maxProjectiles;

// Pre-allocated scratch vectors to avoid per-frame GC allocations
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _v4 = new THREE.Vector3();
const _aimVec = new THREE.Vector3();
const _camTarget = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _camOffset = new THREE.Vector3();
const _camDesired = new THREE.Vector3();
const _camLook = new THREE.Vector3();
const _camFwd = new THREE.Vector3();

// Pre-allocated scratch transforms for instanced fireballs
const _pMat = new THREE.Matrix4();
const _pZeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
const _pQuat = new THREE.Quaternion();
const _pSpinQuat = new THREE.Quaternion();
const _zFwd = new THREE.Vector3(0, 0, 1);
const _aimCamFwd = new THREE.Vector3();
const _aimMuz = new THREE.Vector3();
const _aimTarget = new THREE.Vector3();
const _pFlatQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
const _pEuler = new THREE.Euler();
const _pPos = new THREE.Vector3();
const _pScale = new THREE.Vector3();
const _pColor = new THREE.Color();
const _pWhite = new THREE.Color(0xffffff);
const _frustum = new THREE.Frustum();
const _projScreenMatrix = new THREE.Matrix4();
const _cullSphere = new THREE.Sphere();
const _batchDir = new THREE.Vector3();
const _yAxis = new THREE.Vector3(0, 1, 0);

class BattleRoyaleGame {
  constructor() {
    this.canvas = document.getElementById('game-canvas');
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: QUALITY.antialias,
      powerPreference: 'high-performance'
    });
    this._currentPixelRatio = Math.min(window.devicePixelRatio || 1, QUALITY.pixelRatio);
    this.renderer.setPixelRatio(this._currentPixelRatio);
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = QUALITY.shadowEnabled;
    this.renderer.shadowMap.type = QUALITY.shadowSoft ? THREE.PCFSoftShadowMap : THREE.BasicShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;

    this._paused = false;
    this._frameCounter = 0;
    this._physAccum = 0;
    this._fpsAccum = 0;
    this._fpsFrames = 0;
    this._portraitsBaked = false;

    this.scene = new THREE.Scene();
    this.scene.environment = buildCitadelEnvironment(this.renderer);
    this.scene.environmentIntensity = 1.25;
    this.camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.2, 420);

    this.ui = new UIController();
    this.arena = new Arena(this.scene);
    this.fx = new EffectsManager(this.scene);
    this.chars = new CharacterLibrary();
    this.physics = new JoltPhysicsWorld(this.scene);
    this.powers = new PowersManager(this.scene);
    this.effekseer = new EffekseerManager(this.renderer, this.scene);
    this.ai = new YukaAIManager();
    this.mobile = new MobileControls(this);
    this.ui.onSignatureClick = (idx) => this._triggerSignatureByIndex(idx);

    this.state = 'loading'; // loading | title | playing | ended
    this.selectedChar = 'doom';
    this.selectedRoster = new Set(CHARACTER_LIBRARY.map(c => c.id)); // multi-select library pool
    this.libraryFilter = 'all';
    this.charPortraits = {};
    this.selectedMode = 'royale'; // royale | duel | practice
    this.practiceFastCd = true;
    this.practiceTargets = [];
    this._targetCrystalGeo = new THREE.OctahedronGeometry(0.95, 0);
    this._targetBaseGeo = new THREE.CylinderGeometry(0.7, 1.0, 0.45, 6);
    this._targetRingGeo = new THREE.TorusGeometry(1.25, 0.06, 8, 24);

    this.fighters = [];
    this.showcaseGroup = new THREE.Group();
    this.scene.add(this.showcaseGroup);

    // Shared floating HP bar geometries & background material
    this._hpBgGeo = new THREE.PlaneGeometry(1.9, 0.24);
    this._hpFillGeo = new THREE.PlaneGeometry(1.78, 0.14);
    this._hpBgMat = new THREE.MeshBasicMaterial({ color: 0x0b0f18, side: THREE.DoubleSide });

    // Pre-allocated projectile object pool
    this._initProjectilePool();

    this.player = null;
    this._camFollow = new THREE.Vector3();
    this._camFollowReady = false;
    this.matchTime = 0;
    this.elapsed = 0;
    this.dropTimer = 0;
    this._lastDropSec = 0;
    this._dropEl = document.getElementById('drop-countdown');
    this._dropSecEl = document.getElementById('drop-sec');
    this.screenShake = 0;
    this._minimapAccum = 0;

    // Camera control
    this.camYaw = 0;
    this.camPitch = 0.15;
    this.isPointerLocked = false;
    this.isDragging = false;
    this.lastMouse = { x: 0, y: 0 };

    // Input state
    this.keys = {};
    this.mouseDownLeft = false;
    this.mouseDownRight = false;
    // Auto-Fire defaults ON for mobile/touch devices, OFF for desktop PC
    this.autoFire = Boolean(this.mobile?.isTouchDevice);
    this._userToggledAutoFire = false;
    this.autoLockedTarget = false;
    this.ui.setAutoFireUI(this.autoFire, false);

    // Player charge-up state
    this.chargeState = {
      active: false,
      type: null, // 'primary' | 'heavy'
      holdTime: 0,
      level: 0,   // 0..1
      maxPlayed: false
    };
    this._createChargeOrb();

    this._projVec = new THREE.Vector3();
    this._lastTime = performance.now();

    this._bindEvents();
    this._init();
  }

  _initProjectilePool() {
    // GPU-instanced fireball layers: 5 draw calls TOTAL for all 72 fireballs (was up to 216!)
    const boltGeo = new THREE.SphereGeometry(1, 8, 8);
    const heavyGeo = new THREE.IcosahedronGeometry(1, 1);
    const haloGeo = new THREE.SphereGeometry(1.75, 8, 8);
    const ringGeo = new THREE.TorusGeometry(1.42, 0.14, 5, 16);
    const groundGlowGeo = new THREE.RingGeometry(0.12, 2.75, 16);

    const coreMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const haloMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.34,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    const groundGlowMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.24,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide
    });

    this._projCoreInst = new THREE.InstancedMesh(boltGeo, coreMat, MAX_PROJECTILES);
    this._projHeavyInst = new THREE.InstancedMesh(heavyGeo, coreMat, MAX_PROJECTILES);
    this._projHaloInst = new THREE.InstancedMesh(haloGeo, haloMat, MAX_PROJECTILES);
    this._projRingInst = new THREE.InstancedMesh(ringGeo, ringMat, MAX_PROJECTILES);
    this._projGroundGlowInst = new THREE.InstancedMesh(groundGlowGeo, groundGlowMat, MAX_PROJECTILES);

    this._projInstList = [
      this._projCoreInst,
      this._projHeavyInst,
      this._projHaloInst,
      this._projRingInst,
      this._projGroundGlowInst
    ];
    for (let k = 0; k < this._projInstList.length; k++) {
      const inst = this._projInstList[k];
      inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      inst.frustumCulled = false;
      this.scene.add(inst);
    }

    // 1 single recycled dynamic PointLight (prevents multi-light PBR shader lag)
    this._projLight = new THREE.PointLight(0x27f584, 0, 18, 1.6);
    this.scene.add(this._projLight);

    this.projectilePool = Array.from({ length: MAX_PROJECTILES }, (_, i) => {
      for (let k = 0; k < this._projInstList.length; k++) {
        this._projInstList[k].setMatrixAt(i, _pZeroMat);
        this._projInstList[k].setColorAt(i, _pWhite);
      }
      return {
        idx: i,
        active: false,
        owner: null,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        dir: new THREE.Vector3(),
        rx: 0, ry: 0, rz: 0,
        rrx: 0, rrz: 0,
        damage: 0,
        radius: 0.3,
        splash: 0,
        color: 0x27f584,
        life: 0,
        heavy: false,
        culled: false,
        trailAccum: 0,
        trailStep: 0,
        charId: 'doom',
        boltScale: [1, 1, 1.8],
        ringScale: 1.2
      };
    });
    this._projCursor = 0;
    this._activeProjCount = 0;
    this._projColorDirty = false;
  }

  async _init() {
    await this.physics.init((text, frac) => this.ui.setLoading(text, frac));
    // Non-blocking Effekseer runtime probe (activates automatically if public/effekseer/ is present)
    this.effekseer.init().catch(() => {});
    await this.chars.loadAll((text, frac) => this.ui.setLoading(text, 0.1 + frac * 0.9));
    this.physics.syncArenaObstacles(this.arena.obstacles);
    this._buildShowcase();
    this._updateWfcLabel();
    // Lazy-bake Character Library portraits only when the user opens the Library
    // (saves ~25-40 MB peak RAM & cuts mobile startup time cleanly!)
    if (!QUALITY.lazyPortraits) {
      try {
        this.charPortraits = bakeCharacterPortraits(this.renderer, this.chars, this.scene.environment);
        this._portraitsBaked = true;
      } catch (err) {
        console.warn('Could not bake character portraits:', err);
      }
    }
    this._syncQualityLabel();
    document.addEventListener('visibilitychange', () => {
      this._paused = document.hidden;
      if (!document.hidden) this._lastTime = performance.now();
    });
    // Pre-compile all Blast/VFX, Forcefield, Void & Doom/Empress GPU particle shaders during loading!
    this.chargeOrb.visible = true;
    const sampleShield = this.showcaseModels?.[0]?.shieldDome;
    if (sampleShield) sampleShield.visible = true;
    this.powers.prewarmStart();
    this.effekseer.prewarmStart();
    this.fx.prewarm(this.renderer, this.camera);
    this.effekseer.prewarmEnd();
    this.powers.prewarmEnd();
    if (sampleShield) sampleShield.visible = false;
    this.chargeOrb.visible = false;
    this.state = 'title';
    this.ui.showTitle();
    this._loop();
  }

  _syncQualityLabel() {
    const el = document.getElementById('quality-btn');
    if (el) {
      const modeTag = ACTIVE_QUALITY_MODE === 'auto' ? `AUTO·${QUALITY.id.toUpperCase()}` : QUALITY.label;
      el.textContent = `GFX: ${modeTag}`;
    }
  }

  _updateWfcLabel() {
    const el = document.getElementById('wfc-seed-label');
    if (el && this.arena.wfcResult) {
      el.textContent = `WFC MAP #${this.arena.wfcResult.seed}`;
    }
  }

  _tryLockLandscape() {
    if (!this.mobile?.isTouchDevice) return;
    const root = document.documentElement;
    const enterFs = root.requestFullscreen || root.webkitRequestFullscreen;
    const doLock = () => {
      try {
        screen.orientation?.lock?.('landscape').catch(() => {});
      } catch {}
    };
    if (enterFs && !document.fullscreenElement) {
      Promise.resolve(enterFs.call(root)).then(doLock).catch(doLock);
    } else {
      doLock();
    }
  }

  _buildShowcase() {
    if (this.showcaseModels) {
      this.showcaseModels.forEach(m => this.chars.disposeInstance(m));
    }
    this.showcaseGroup.clear();
    const doom = this.chars.spawnInstance('doom');
    doom.root.position.set(-2.85, 0, 0);
    doom.root.rotation.y = -Math.PI / 2 - 0.15;

    const ironMan = this.chars.spawnInstance('iron_man');
    ironMan.root.position.set(0, 0, -0.85);
    ironMan.root.rotation.y = Math.PI;

    const empress = this.chars.spawnInstance('empress');
    empress.root.position.set(2.85, 0, 0);
    empress.root.rotation.y = Math.PI / 2 + 0.15;

    this.showcaseGroup.add(doom.root, ironMan.root, empress.root);
    this.showcaseModels = [doom, ironMan, empress];
  }

  _bindEvents() {
    // If DevTools mobile emulation or touch screen sends a touch pointer event, enable Auto-Fire automatically
    window.addEventListener('pointerdown', e => {
      if (e.pointerType === 'touch' && !this._userToggledAutoFire && !this.autoFire) {
        this.autoFire = true;
        this.ui.setAutoFireUI(true, false);
      }
    }, { passive: true });

    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    });

    document.querySelectorAll('.char-card').forEach(btn => {
      btn.addEventListener('click', () => {
        sound.unlock();
        sound.pickup();
        this.selectedChar = btn.dataset.char;
        document.querySelectorAll('.char-card').forEach(b => b.classList.toggle('selected', b === btn));
      });
    });

    document.querySelectorAll('.mode-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        sound.unlock();
        this.selectedMode = btn.dataset.mode;
        document.querySelectorAll('.mode-btn').forEach(b => b.classList.toggle('active', b === btn));
      });
    });

    document.querySelectorAll('.diff-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        sound.unlock();
        const diff = btn.dataset.diff;
        this.ai.setDifficulty(diff);
        document.querySelectorAll('.diff-btn').forEach(b => b.classList.toggle('active', b === btn));
      });
    });

    document.getElementById('quality-btn')?.addEventListener('click', () => {
      const order = ['auto', 'low', 'medium', 'high'];
      const next = order[(order.indexOf(ACTIVE_QUALITY_MODE) + 1) % order.length];
      setSavedQualityMode(next);
      window.location.reload();
    });

    document.getElementById('open-library-btn')?.addEventListener('click', () => {
      sound.unlock();
      sound.pickup();
      if (!this._portraitsBaked) {
        try {
          this.charPortraits = bakeCharacterPortraits(this.renderer, this.chars, this.scene.environment);
          this._portraitsBaked = true;
        } catch (err) {
          console.warn('Could not bake character portraits:', err);
        }
      }
      this._renderLibrary();
      document.getElementById('char-library-modal')?.classList.remove('hidden');
    });

    document.getElementById('close-library-btn')?.addEventListener('click', () => {
      sound.unlock();
      document.getElementById('char-library-modal')?.classList.add('hidden');
      this._syncLibraryBadge();
    });

    document.querySelectorAll('.lib-tab').forEach(tab => {
      tab.addEventListener('click', () => {
        sound.unlock();
        this.libraryFilter = tab.dataset.filter;
        document.querySelectorAll('.lib-tab').forEach(t => t.classList.toggle('active', t === tab));
        this._renderLibrary();
      });
    });

    document.getElementById('lib-select-all-btn')?.addEventListener('click', () => {
      sound.unlock();
      CHARACTER_LIBRARY.forEach(c => this.selectedRoster.add(c.id));
      this._renderLibrary();
      this._syncLibraryBadge();
    });

    document.getElementById('lib-reset-btn')?.addEventListener('click', () => {
      sound.unlock();
      this.selectedRoster = new Set(CHARACTER_LIBRARY.map(c => c.id));
      this.selectedChar = 'doom';
      this._renderLibrary();
      this._syncLibraryBadge();
    });

    document.getElementById('play-btn').addEventListener('click', () => {
      sound.unlock();
      this._tryLockLandscape();
      this.startMatch();
    });

    document.getElementById('force-landscape-btn')?.addEventListener('click', () => {
      sound.unlock();
      this._tryLockLandscape();
    });

    // Attempt landscape lock automatically on first mobile touch gesture
    window.addEventListener('touchstart', () => {
      this._tryLockLandscape();
    }, { once: true, passive: true });

    document.getElementById('retry-btn').addEventListener('click', () => {
      sound.unlock();
      this.startMatch();
    });

    document.getElementById('menu-btn').addEventListener('click', () => {
      this.returnToTitle();
    });

    document.getElementById('wfc-regen-btn')?.addEventListener('click', () => {
      sound.unlock();
      sound.pickup();
      this.arena.regenerateWFC();
      this.physics.syncArenaObstacles(this.arena.obstacles);
      this._updateWfcLabel();
    });

    // Instant multi-touch response helper for HUD buttons
    const bindInstant = (id, fn) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('pointerdown', e => {
        e.preventDefault();
        e.stopPropagation();
        sound.unlock();
        try { navigator.vibrate?.(10); } catch {}
        fn();
      });
      el.addEventListener('click', e => e.stopPropagation());
    };

    bindInstant('prac-exit-btn', () => this.returnToTitle());
    bindInstant('prac-reset-btn', () => this._practiceResetCds());
    bindInstant('prac-fastcd-btn', () => this._practiceToggleFastCd());
    bindInstant('prac-swap-btn', () => this._practiceSwapCharacter());
    bindInstant('prac-wfc-btn', () => this._practiceRerollWfc());
    bindInstant('auto-fire-btn', () => this._toggleAutoFire());

    window.addEventListener('keydown', e => {
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
        e.preventDefault();
      }
      if (e.repeat) return;
      this.keys[e.code] = true;
      if (this.state === 'playing' && this.player && this.player.alive) {
        if (e.code === 'KeyE') this._beginCharge('heavy');
        if (e.code === 'KeyV') this._tryMultifire(this.player);
        if (e.code === 'KeyZ') this._toggleAutoFire();
        if (e.code === 'KeyF') this._tryShield(this.player);
        if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') this._tryDash(this.player);
        if (e.code === 'KeyQ') this._tryUlt(this.player);
        if (e.code === 'Space') this._tryJump(this.player);

        // Keys 1-5 trigger signature powers!
        if (e.code === 'Digit1') this._triggerSignatureByIndex(0);
        if (e.code === 'Digit2') this._triggerSignatureByIndex(1);
        if (e.code === 'Digit3') this._triggerSignatureByIndex(2);
        if (e.code === 'Digit4') this._triggerSignatureByIndex(3);
        if (e.code === 'Digit5') this._triggerSignatureByIndex(4);

        if (this.selectedMode === 'practice') {
          if (e.code === 'KeyR') this._practiceResetCds();
          if (e.code === 'KeyC') this._practiceToggleFastCd();
          if (e.code === 'KeyT') this._practiceSwapCharacter();
          if (e.code === 'KeyG') this._practiceRerollWfc();
          if (e.code === 'KeyM') this.returnToTitle();
        }
      }
    });

    window.addEventListener('keyup', e => {
      this.keys[e.code] = false;
      if (this.state === 'playing' && this.player && this.player.alive) {
        if (e.code === 'KeyE' && this.chargeState.active && this.chargeState.type === 'heavy') {
          this._releaseCharge();
        }
      }
    });

    this.canvas.addEventListener('click', () => {
      sound.unlock();
      if (this.state === 'playing' && !this.isPointerLocked && !this.mobile.isTouchDevice) {
        this.canvas.requestPointerLock?.();
      }
    });

    document.addEventListener('pointerlockchange', () => {
      this.isPointerLocked = document.pointerLockElement === this.canvas;
      if (this.state === 'playing') {
        this.ui.setLockHint(!this.isPointerLocked && !this.mobile.isTouchDevice);
      }
    });

    window.addEventListener('mousemove', e => {
      if (this.state !== 'playing') return;
      if (this.isPointerLocked) {
        this.camYaw -= e.movementX * 0.0024;
        this.camPitch = Math.max(-0.22, Math.min(0.82, this.camPitch + e.movementY * 0.002));
      } else if (this.isDragging) {
        const dx = e.clientX - this.lastMouse.x;
        const dy = e.clientY - this.lastMouse.y;
        this.camYaw -= dx * 0.0045;
        this.camPitch = Math.max(-0.22, Math.min(0.82, this.camPitch + dy * 0.0035));
        this.lastMouse = { x: e.clientX, y: e.clientY };
      }
    });

    this.canvas.addEventListener('mousedown', e => {
      if (this.state !== 'playing') return;
      sound.unlock();
      if (e.button === 0) {
        this.mouseDownLeft = true;
        this.isDragging = true;
        this.lastMouse = { x: e.clientX, y: e.clientY };
        if (this.player && this.player.alive) this._beginCharge('primary');
      } else if (e.button === 2) {
        this.mouseDownRight = true;
        if (this.player && this.player.alive) this._beginCharge('heavy');
      }
    });

    window.addEventListener('mouseup', e => {
      if (e.button === 0) {
        this.mouseDownLeft = false;
        this.isDragging = false;
        if (this.state === 'playing' && this.chargeState.active && this.chargeState.type === 'primary') {
          this._releaseCharge();
        }
      } else if (e.button === 2) {
        this.mouseDownRight = false;
        if (this.state === 'playing' && this.chargeState.active && this.chargeState.type === 'heavy') {
          this._releaseCharge();
        }
      }
    });

    window.addEventListener('contextmenu', e => {
      if (this.state === 'playing') e.preventDefault();
    });
  }

  _createChargeOrb() {
    this.chargeOrb = new THREE.Group();
    this.chargeCoreMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.chargeHaloMat = new THREE.MeshBasicMaterial({
      color: 0x27f584,
      transparent: true,
      opacity: 0.46,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.24, 1), this.chargeCoreMat);
    const halo = new THREE.Mesh(new THREE.SphereGeometry(0.48, 12, 12), this.chargeHaloMat);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.58, 0.045, 8, 24),
      this.chargeHaloMat
    );
    const ring2 = new THREE.Mesh(
      new THREE.TorusGeometry(0.54, 0.038, 8, 24),
      this.chargeHaloMat
    );
    ring2.rotation.z = Math.PI * 0.5;
    this.chargeOrbRing = ring;
    this.chargeOrbRing2 = ring2;
    this.chargeLight = new THREE.PointLight(0x27f584, 0, 12, 1.8);
    this.chargeOrb.add(core, halo, ring, ring2, this.chargeLight);
    this.chargeOrb.visible = false;
    this._chargeEfkAccum = 0;
    this.scene.add(this.chargeOrb);
  }

  _beginCharge(type) {
    if (this.dropTimer > 0) return;
    const p = this.player;
    if (!p || !p.alive) return;
    if (type === 'heavy' && p.cds.heavy > 0) return;
    this.chargeState.active = true;
    this.chargeState.type = type;
    this.chargeState.holdTime = 0;
    this.chargeState.level = 0;
    this.chargeState.maxPlayed = false;
  }

  _cancelCharge() {
    this.chargeState.active = false;
    this.chargeState.type = null;
    this.chargeState.holdTime = 0;
    this.chargeState.level = 0;
    this.chargeState.maxPlayed = false;
    this.chargeOrb.visible = false;
    this.chargeLight.intensity = 0;
    sound.stopCharge();
    this.ui.updateChargeUI(0, false, this.player ? this.player.id : 'doom');
  }

  _releaseCharge() {
    const p = this.player;
    const cs = this.chargeState;
    if (!cs.active || !p || !p.alive) {
      this._cancelCharge();
      return;
    }
    const type = cs.type;
    const level = cs.level;
    this._cancelCharge();

    if (type === 'primary') {
      if (level < 0.12) {
        this._tryPrimary(p);
      } else {
        this._fireChargedPrimary(p, level);
      }
    } else if (type === 'heavy') {
      this._tryHeavy(p, null, level);
    }
  }

  _fireChargedPrimary(f, charge) {
    const prof = getPlasmaProfile(f.id);
    f.cds.primary = f.cfg.primaryCd * (1.2 + charge * 0.8);
    f.recoil = 1 + charge * 1.1;
    const dir = this._getAimDirection(f, _aimVec);
    const isDoom = f.id === 'doom';
    const isIron = f.id === 'iron_man';
    const isMax = charge >= 0.99;
    const theme = this._getAttackTheme(f);
    const shotCol = isMax ? 0xffd166 : prof.color;

    f.yaw = Math.atan2(-dir.x, -dir.z);
    this._spawnProjectile(f, dir, {
      speed: prof.speed * (1 + charge * 0.32),
      damage: (isIron ? 18 : 16) * (1 + charge * 2.2),
      radius: 0.30 + charge * 0.54,
      splash: charge >= 0.45 ? 3.6 + charge * 4.4 : 0,
      color: shotCol,
      life: 2.15,
      heavy: charge >= 0.5,
      charId: f.id
    });

    this._triggerAttackAnim(f, charge >= 0.5 ? (prof.isBeam ? 'unibeam' : 'heavy') : 'primary');
    _v1.set(f.x + dir.x * 1.15, f.y + 1.5, f.z + dir.z * 1.15);
    if (prof.isBeam || charge >= 0.65) {
      this.fx.plasmaBeam(_v1, dir, 18 + charge * 16, shotCol, 0.55 + charge * 0.55, 0.28 + charge * 0.16);
    }
    this.effekseer.play(charge >= 0.5 ? prof.heavyEfk : prof.shootEfk, _v1.x, _v1.y, _v1.z, 1.0 + charge * 0.55, { dir, color: shotCol });
    this.fx.burst(_v1, shotCol, Math.round(8 + charge * 18), 8 + charge * 8, 0.32);
    if (f.isPlayer) {
      sound.releaseCharged(isDoom || isIron, charge);
      this.screenShake = Math.max(this.screenShake, 0.1 + charge * 0.3);
      this._fovPunch = Math.max(this._fovPunch || 0, 2.5 + charge * 3.5);
      if (isMax) this.ui.showBanner(`MAX ${prof.label}!`, 950);
    }
  }

  _clearMatch() {
    this._cancelCharge();
    for (let i = 0; i < this.fighters.length; i++) {
      const f = this.fighters[i];
      this.physics.removeFighter(f);
      this.scene.remove(f.inst.root);
      this.chars.disposeInstance(f.inst);
      if (f.hpBarGroup) {
        this.scene.remove(f.hpBarGroup);
        f.hpFillMat?.dispose();
      }
    }
    this.fighters = [];
    this._camFollowReady = false;
    this.dropTimer = 0;
    this._lastDropSec = 0;
    this._dropEl?.classList.add('hidden');
    this.ai.clear();
    this.physics.clearProps();

    for (let i = 0; i < MAX_PROJECTILES; i++) {
      const p = this.projectilePool[i];
      if (p.active) this._hideProjectileInstance(p);
      p.active = false;
    }
    this._activeProjCount = 0;
    this._projLight.intensity = 0;
    this._flushProjectileMatrices();

    this._clearPracticeTargets();
    this.powers.clearAll();
    this.mobile?.reset();
  }

  _clearPracticeTargets() {
    for (let i = 0; i < this.practiceTargets.length; i++) {
      const t = this.practiceTargets[i];
      this.scene.remove(t.group);
      this.scene.remove(t.hpBarGroup);
      t.crystalMat.dispose();
      t.ringMat.dispose();
      t.hpFillMat.dispose();
    }
    this.practiceTargets = [];
  }

  _spawnPracticeTargets() {
    this._clearPracticeTargets();
    const layout = [
      { x: 0, z: -18, maxHp: 200 },
      { x: -12, z: -24, maxHp: 200 },
      { x: 12, z: -24, maxHp: 200 },
      { x: -22, z: -12, maxHp: 300 },
      { x: 22, z: -12, maxHp: 300 }
    ];

    for (let i = 0; i < layout.length; i++) {
      const slot = layout[i];
      const safe = this.arena.resolveMovement(slot.x, slot.z, 1.5);
      const group = new THREE.Group();
      group.position.set(safe.x, 0, safe.z);

      const base = new THREE.Mesh(this._targetBaseGeo, this.arena.darkMetalMat);
      base.position.y = 0.22;
      base.receiveShadow = true;

      const crystalMat = new THREE.MeshStandardMaterial({
        color: 0x00f5d4,
        emissive: 0x00bbf9,
        emissiveIntensity: 0.65,
        roughness: 0.18,
        metalness: 0.4
      });
      const crystal = new THREE.Mesh(this._targetCrystalGeo, crystalMat);
      crystal.position.y = 1.65;
      crystal.scale.set(0.85, 1.35, 0.85);
      crystal.castShadow = true;

      const ringMat = new THREE.MeshBasicMaterial({ color: 0x00f5d4, transparent: true, opacity: 0.6 });
      const ring = new THREE.Mesh(this._targetRingGeo, ringMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 1.65;

      group.add(base, crystal, ring);
      this.scene.add(group);

      const hpBarGroup = new THREE.Group();
      const bg = new THREE.Mesh(this._hpBgGeo, this._hpBgMat);
      const hpFillMat = new THREE.MeshBasicMaterial({ color: 0x00f5d4, side: THREE.DoubleSide });
      const hpFillMesh = new THREE.Mesh(this._hpFillGeo, hpFillMat);
      hpFillMesh.position.z = 0.01;
      hpBarGroup.add(bg, hpFillMesh);
      hpBarGroup.position.set(safe.x, 3.2, safe.z);
      this.scene.add(hpBarGroup);

      this.practiceTargets.push({
        group,
        crystal,
        crystalMat,
        ring,
        ringMat,
        hpBarGroup,
        hpFillMesh,
        hpFillMat,
        x: safe.x,
        z: safe.z,
        hp: slot.maxHp,
        maxHp: slot.maxHp,
        regenDelay: 0,
        hitFlash: 0,
        phase: i * 1.1
      });
    }
  }

  _hitPracticeTarget(t, dmg, isCrit = false) {
    t.hp = Math.max(1, t.hp - dmg);
    t.regenDelay = 1.8;
    t.hitFlash = 0.16;
    if (this.player) {
      this.player.damageDealt += dmg;
      this.ui.flashHitMarker();
      sound.hit(isCrit);
      this._spawnWorldDmgNum(t.x, 2.7, t.z, dmg, isCrit ? 'crit' : 'normal');
    }
  }

  _updatePracticeTargets(dt) {
    for (let i = 0; i < this.practiceTargets.length; i++) {
      const t = this.practiceTargets[i];
      t.crystal.position.y = 1.65 + Math.sin(this.elapsed * 2.4 + t.phase) * 0.2;
      t.crystal.rotation.y += dt * 1.3;
      t.ring.rotation.z -= dt * 1.6;

      if (t.hitFlash > 0) {
        t.hitFlash = Math.max(0, t.hitFlash - dt);
        t.crystalMat.emissive.setHex(t.hitFlash > 0 ? 0xffffff : 0x00bbf9);
        t.crystalMat.emissiveIntensity = t.hitFlash > 0 ? 1.8 : 0.65;
      }

      if (t.regenDelay > 0) {
        t.regenDelay -= dt;
      } else if (t.hp < t.maxHp) {
        t.hp = Math.min(t.maxHp, t.hp + t.maxHp * 0.85 * dt);
      }

      t.hpBarGroup.lookAt(this.camera.position);
      const pct = Math.max(0.01, t.hp / t.maxHp);
      t.hpFillMesh.scale.x = pct;
      t.hpFillMesh.position.x = -(1 - pct) * 0.89;
    }
  }

  _toggleAutoFire() {
    this._userToggledAutoFire = true;
    this.autoFire = !this.autoFire;
    this.ui.setAutoFireUI(this.autoFire, false);
    sound.pickup();
    this.ui.showBanner(this.autoFire ? 'AUTO-FIRE: ON' : 'AUTO-FIRE: OFF', 900);
  }

  _findAutoShootDir(player, out) {
    const camFwd = this._getAimDirection(player, _aimVec);
    let bestScore = Infinity;
    let found = false;
    const maxRange = 60;
    const boltSpeed = player.id === 'doom' ? 74 : 70;
    const px = player.x;
    const py = player.y + 1.55;
    const pz = player.z;

    const consider = (tx, ty, tz, tvx = 0, tvz = 0) => {
      const baseDist = Math.hypot(tx - px, ty - py, tz - pz);
      if (baseDist > maxRange || baseDist < 0.5) return;

      // Predict target position based on fireball travel time
      const tFlight = Math.min(0.65, baseDist / boltSpeed);
      const predX = tx + tvx * tFlight;
      const predZ = tz + tvz * tFlight;

      const dx = predX - px;
      const dy = ty - py;
      const dz = predZ - pz;
      const dist = Math.hypot(dx, dy, dz);
      const nx = dx / dist;
      const ny = dy / dist;
      const nz = dz / dist;
      const dot = nx * camFwd.x + ny * camFwd.y + nz * camFwd.z;
      if (dot < 0.25) return; // Generous forward cone for smooth locking
      if (this.arena.lineHitsObstacle(px, py, pz, tx, ty, tz)) return;
      const score = (1.15 - dot) * 38 + baseDist * 0.4;
      if (score < bestScore) {
        bestScore = score;
        out.set(nx, ny, nz);
        found = true;
      }
    };

    for (let i = 0; i < this.fighters.length; i++) {
      const f = this.fighters[i];
      if (!f.alive || f === player || f.teamOwner === player || (f.dimensionTimer || 0) > 0) continue;
      consider(f.x, f.y + 1.35, f.z, (f.moveX || 0) + f.vx, (f.moveZ || 0) + f.vz);
    }
    for (let i = 0; i < this.powers.golems.length; i++) {
      const g = this.powers.golems[i];
      if (g.owner === player || g.owner === player.teamOwner) continue;
      consider(g.x, 1.65, g.z);
    }
    for (let i = 0; i < this.powers.clones.length; i++) {
      const c = this.powers.clones[i];
      if (c.owner === player || c.owner === player.teamOwner) continue;
      consider(c.x, 1.35, c.z);
    }
    for (let i = 0; i < this.practiceTargets.length; i++) {
      const t = this.practiceTargets[i];
      consider(t.x, 1.6, t.z);
    }
    return found;
  }

  _practiceResetCds() {
    const p = this.player;
    if (!p || !p.alive) return;
    p.cds.primary = 0;
    p.cds.heavy = 0;
    p.cds.multi = 0;
    p.cds.shield = 0;
    p.cds.dash = 0;
    p.cds.ult = 0;
    for (const k of Object.keys(p.sigCds)) p.sigCds[k] = 0;
    p.reviveAvailable = p.id === 'empress';
    p.hp = p.maxHp;
    p.shield = p.maxShield;
    p.powerTimer = 10;
    sound.pickup();
    _v1.set(p.x, p.y + 1.0, p.z);
    this.fx.shockwave(_v1, 0xffd166, 5.0, 0.35);
    this.ui.showBanner('COOLDOWNS RESET • OVERCHARGED!', 1100);
  }

  _practiceToggleFastCd() {
    this.practiceFastCd = !this.practiceFastCd;
    this.ui.setFastCdUI(this.practiceFastCd);
    sound.pickup();
  }

  _syncLibraryBadge() {
    const badge = document.getElementById('lib-count-badge');
    if (badge) badge.textContent = `${this.selectedRoster.size}/${CHARACTER_LIBRARY.length}`;
    const summary = document.getElementById('lib-selected-summary');
    if (summary) {
      const hero = LIBRARY_BY_ID[this.selectedChar];
      summary.textContent = `${this.selectedRoster.size} selected • Playing as: ${hero ? hero.name : 'DOCTOR DOOM'}`;
    }
    document.querySelectorAll('.char-card').forEach(b => b.classList.toggle('selected', b.dataset.char === this.selectedChar));
  }

  _renderLibrary() {
    const grid = document.getElementById('lib-grid');
    if (!grid) return;
    grid.innerHTML = '';

    const items = CHARACTER_LIBRARY.filter(c => this.libraryFilter === 'all' || c.category === this.libraryFilter);
    for (let i = 0; i < items.length; i++) {
      const c = items[i];
      const included = this.selectedRoster.has(c.id);
      const isPlayer = this.selectedChar === c.id;

      const card = document.createElement('div');
      card.className = `lib-card${included ? ' included' : ''}${isPlayer ? ' is-player' : ''}`;
      card.style.setProperty('--accent', c.accentHex);

      const hpPct = Math.round((c.maxHp / 170) * 100);
      const shPct = Math.round((c.maxShield / 120) * 100);
      const spPct = Math.round((c.moveSpeed / 15) * 100);

      const portraitUrl = this.charPortraits[c.id] || '';
      card.innerHTML = `
        <div class="lib-card-top">
          <div class="lib-badge">${c.badge}</div>
          <div class="lib-check">${included ? '✓' : ''}</div>
        </div>
        <div class="lib-portrait-wrap">
          ${portraitUrl ? `<img class="lib-portrait" src="${portraitUrl}" alt="${c.name}" />` : `<div class="lib-emblem">${c.emblem}</div>`}
        </div>
        <div class="lib-name">${c.name}</div>
        <div class="lib-desc">${c.desc}</div>
        <div class="lib-stats">
          <div class="lib-stat-row"><span>HP</span><div class="lib-stat-bar"><div class="lib-stat-fill" style="width:${hpPct}%"></div></div><span>${c.maxHp}</span></div>
          <div class="lib-stat-row"><span>SHLD</span><div class="lib-stat-bar"><div class="lib-stat-fill" style="width:${shPct}%"></div></div><span>${c.maxShield}</span></div>
          <div class="lib-stat-row"><span>SPD</span><div class="lib-stat-bar"><div class="lib-stat-fill" style="width:${spPct}%"></div></div><span>${c.moveSpeed.toFixed(0)}</span></div>
        </div>
        <div class="lib-tags">${c.tags.map(t => `<span class="lib-tag">${t}</span>`).join('')}</div>
        <button class="lib-play-as-btn" type="button">${isPlayer ? '★ PLAYING AS' : 'PLAY AS'}</button>
      `;

      // Tap card to multi-select/deselect for Battle Royale / Duel pool
      card.addEventListener('click', () => {
        sound.unlock();
        if (this.selectedRoster.has(c.id)) {
          if (this.selectedRoster.size <= 2) {
            this.ui.showBanner('KEEP AT LEAST 2 CHARACTERS SELECTED', 1100);
            return;
          }
          if (this.selectedChar === c.id) {
            // Reassign playable hero if removing current hero from pool
            const nextHero = Array.from(this.selectedRoster).find(id => id !== c.id);
            if (nextHero) this.selectedChar = nextHero;
          }
          this.selectedRoster.delete(c.id);
        } else {
          this.selectedRoster.add(c.id);
        }
        sound.pickup();
        this._renderLibrary();
        this._syncLibraryBadge();
      });

      // Tap PLAY AS button to play directly as this character (also ensures it's in the pool)
      card.querySelector('.lib-play-as-btn').addEventListener('click', e => {
        e.stopPropagation();
        sound.unlock();
        sound.pickup();
        this.selectedChar = c.id;
        this.selectedRoster.add(c.id);
        this._renderLibrary();
        this._syncLibraryBadge();
      });

      grid.appendChild(card);
    }
    this._syncLibraryBadge();
  }

  _practiceSwapCharacter() {
    if (!this.player) return;
    this._cancelCharge();
    const prev = this.player;
    const pool = Array.from(this.selectedRoster);
    const list = pool.length >= 2 ? pool : CHARACTER_LIBRARY.map(c => c.id);
    const curIdx = list.indexOf(prev.id);
    const nextId = list[(curIdx + 1) % list.length];
    const nextCfg = getCharacterConfig(nextId);

    this.selectedChar = nextId;
    this._syncLibraryBadge();

    const { x, y, z, yaw, damageDealt } = prev;
    this.physics.removeFighter(prev);
    this.scene.remove(prev.inst.root);
    this.chars.disposeInstance(prev.inst);
    this.fighters = [];

    const nextPlayer = this._createFighter(nextId, {
      name: nextCfg.name,
      isPlayer: true,
      x,
      z,
      yaw
    });
    nextPlayer.y = y;
    nextPlayer.damageDealt = damageDealt;
    this.player = nextPlayer;
    this.ui.setCharacterHUD(nextCfg);

    sound.shield();
    _v1.set(x, y + 1.1, z);
    this.fx.shockwave(_v1, nextCfg.accent, 6.0, 0.42);
    this.fx.burst(_v1, nextCfg.accent, 20, 12, 0.45);
    this.ui.showBanner(`SWAPPED TO ${nextCfg.name}`, 1200);
  }

  _triggerSignatureByIndex(idx) {
    if (this.dropTimer > 0) return;
    const p = this.player;
    if (this.state !== 'playing' || !p || !p.alive) return;
    const list = SIGNATURE_POWERS[p.id] || [];
    const def = list[idx];
    if (!def || def.passive) return;
    if ((p.sigCds[def.id] || 0) > 0) return;

    // Fly toggles OFF cleanly without eating full cooldown
    if (def.id === 'fly' && p.flyTimer > 0) {
      p.flyTimer = 0;
      p.sigCds.fly = 1.5;
      this.ui.showBanner('LANDING', 700);
      return;
    }

    this._triggerSignaturePower(p, def, null);
  }

  _triggerSignaturePower(actor, def, aiDir = null) {
    if (!actor || !actor.alive || !def || def.passive) return;
    const isPlayer = actor === this.player;
    const cdScale = isPlayer ? 1.0 : this.ai.getDifficultyConfig().sigCdScale;
    actor.sigCds[def.id] = def.cd * cdScale;
    if (isPlayer) sound.unlock();

    if (actor.id === 'empress') {
      if (def.id === 'dimension') {
        this.effekseer.play('empress_dim', actor.x, actor.y + 1.2, actor.z, 1.4);
        this.chars.playAnim(actor.inst, 'Attack_Ult', { loop: false, fade: 0.1, speed: 1.15, force: true });
        actor.dimensionTimer = 6.0;
        this.powers.activateDimension(actor, 6.0);
        actor.powerTimer = Math.max(actor.powerTimer, 6.0);
        actor.invulnTimer = Math.max(actor.invulnTimer, 6.0); // Immune to ALL attacks while in Mirror Dimension!
        this.fx.shockwave({ x: actor.x, y: 0.4, z: actor.z }, 0xc77dff, 22, 0.65);
        sound.ult(false);
        if (isPlayer) this.screenShake = Math.max(this.screenShake, 0.4);
        this.ui.showBanner(isPlayer ? 'MIRROR DIMENSION — INVISIBLE & UNHITTABLE!' : `${actor.name} VANISHED INTO MIRROR DIMENSION!`, 1650);
        // If activated right inside an active enemy Null-Void dome, Void immediately breaks Mirror Dimension!
        if (this.powers.isInsideEnemyVoid(actor)) {
          this._breakMirrorDimension(actor);
        }
      } else if (def.id === 'fly') {
        actor.flyTimer = isPlayer ? 7.5 : 6.0;
        this.fx.shockwave({ x: actor.x, y: actor.y + 0.3, z: actor.z }, 0xffd166, 6.5, 0.4);
        sound.dash();
        this.ui.showBanner(isPlayer ? 'ROYAL FLIGHT — SPACE/CTRL' : `${actor.name} TAKES FLIGHT!`, 1300);
      } else if (def.id === 'golems') {
        this.effekseer.play('empress_golem', actor.x, actor.y + 0.5, actor.z, 1.2);
        this.chars.playAnim(actor.inst, 'Attack_Heavy', { loop: false, fade: 0.1, speed: 1.05, force: true });
        const activeGolems = this.powers.golems.filter(g => g.owner === actor).length;
        const canSpawn = Math.max(0, QUALITY.maxGolems - activeGolems);
        if (canSpawn > 0) {
          this.powers.spawnStoneMonsters(actor, Math.min(isPlayer ? 2 : 1, canSpawn), this.arena);
        }
        this.fx.shockwave({ x: actor.x, y: 0.3, z: actor.z }, 0xc77dff, 7.5, 0.45);
        this.fx.breakFloor(actor.x, actor.z, 6.2, 10);
        sound.heavy(false);
        this.ui.showBanner(isPlayer ? 'STONE MONSTERS SUMMONED!' : `${actor.name} SUMMONED A GOLEM!`, 1400);
      } else if (def.id === 'fireballs') {
        const dir = aiDir
          ? aiDir.clone()
          : (this._findAutoShootDir(actor, _v4) ? _v4 : this._getAimDirection(actor, _aimVec));
        this._spawnProjectileBatch(actor, 5, dir, 0.52, {
          speed: 58,
          damage: isPlayer ? 34 : 22,
          radius: 0.58,
          splash: 6.2,
          color: 0xffd166,
          life: 2.3,
          heavy: true
        });
        sound.releaseCharged(false, 0.95);
        if (isPlayer) {
          this.screenShake = Math.max(this.screenShake, 0.35);
          this.ui.showBanner('HITTING FIREBALLS ×5!', 1100);
        }
      }
    } else if (actor.id === 'doom') {
      if (def.id === 'void') {
        const voidRadius = 9.5;
        this.effekseer.play('doom_void', actor.x, actor.y + 0.4, actor.z, 1.65);
        this.chars.playAnim(actor.inst, 'Attack_Ult', { loop: false, fade: 0.1, speed: 1.2, force: true });
        this.powers.spawnVoid(actor, actor.x, actor.z, voidRadius, 6.5);
        this.fx.shockwave({ x: actor.x, y: 0.3, z: actor.z }, 0x27f584, voidRadius + 2.2, 0.58);
        this.fx.shockwave({ x: actor.x, y: 0.38, z: actor.z }, 0xa855f7, voidRadius * 0.85, 0.45);
        this.physics.applyExplosionImpulse(actor.x, actor.y + 0.6, actor.z, voidRadius * 1.25, 680, 0.62);
        sound.ult(true);
        if (isPlayer) this.screenShake = Math.max(this.screenShake, 0.42);

        // Opponents in Void range lose -60 power & take strong knockback!
        // Empress in Mirror Dimension takes NO damage/knockback from Void, EXCEPT her Mirror Dimension BREAKS!
        let hitCount = 0;
        let shatteredDim = false;
        for (let i = 0; i < this.fighters.length; i++) {
          const other = this.fighters[i];
          if (!other.alive || other === actor || other.teamOwner === actor || actor.teamOwner === other) continue;
          const dx = other.x - actor.x;
          const dz = other.z - actor.z;
          const dist = Math.hypot(dx, dz);
          if (dist <= voidRadius) {
            if ((other.dimensionTimer || 0) > 0) {
              this._breakMirrorDimension(other);
              shatteredDim = true;
            } else {
              const safeDist = Math.max(0.25, dist);
              const nx = dx / safeDist;
              const nz = dz / safeDist;
              this._applyDamage(other, 60, actor, true, false, { x: nx, y: 0.25, z: nz }, true);
              const kb = 26;
              other.vx += nx * kb;
              other.vz += nz * kb;
              other.vy = Math.max(other.vy, 8.5);
              if (this.physics.ready) {
                this.physics.setFighterVelocity(other, other.curMoveX + other.vx, 8.5, other.curMoveZ + other.vz);
              }
              hitCount++;
            }
          }
        }
        for (let i = 0; i < this.powers.golems.length; i++) {
          const g = this.powers.golems[i];
          if (g.hp <= 0 || g.owner === actor || g.owner === actor.teamOwner) continue;
          const dx = g.x - actor.x;
          const dz = g.z - actor.z;
          const dist = Math.hypot(dx, dz);
          if (dist <= voidRadius) {
            g.hp -= 60;
            const safeDist = Math.max(0.25, dist);
            const pushed = this.arena.resolveMovement(g.x + (dx / safeDist) * 4.5, g.z + (dz / safeDist) * 4.5, 1.0);
            g.x = pushed.x;
            g.z = pushed.z;
          }
        }
        for (let i = 0; i < this.powers.clones.length; i++) {
          const c = this.powers.clones[i];
          if (c.hp <= 0 || c.owner === actor || c.owner === actor.teamOwner) continue;
          const dx = c.x - actor.x;
          const dz = c.z - actor.z;
          const dist = Math.hypot(dx, dz);
          if (dist <= voidRadius) {
            c.hp -= 60;
            const safeDist = Math.max(0.25, dist);
            const pushed = this.arena.resolveMovement(c.x + (dx / safeDist) * 5.0, c.z + (dz / safeDist) * 5.0, 0.95);
            c.x = pushed.x;
            c.z = pushed.z;
          }
        }
        for (let i = 0; i < this.practiceTargets.length; i++) {
          const t = this.practiceTargets[i];
          if (Math.hypot(t.x - actor.x, t.z - actor.z) <= voidRadius) {
            this._hitPracticeTarget(t, 60, true);
          }
        }

        if (!shatteredDim) {
          this.ui.showBanner(
            isPlayer
              ? (hitCount > 0 ? `NULL-VOIDPULSE: -60 POWER & KNOCKBACK!` : 'NULL-VOID SANCTUARY!')
              : `${actor.name}: NULL-VOID PULSE (-60)!`,
            1550
          );
        }
      } else if (def.id === 'swap') {
        // Only allow swapping with VISIBLE LIVING entities (cannot lock onto invisible Empress in Mirror Dimension!)
        let swapFighter = null;
        let swapGolem = null;
        let bestDist = 85;

        for (let i = 0; i < this.fighters.length; i++) {
          const f = this.fighters[i];
          if (!f.alive || f === actor || (f.dimensionTimer || 0) > 0) continue;
          const d = Math.hypot(f.x - actor.x, f.z - actor.z);
          if (d < bestDist) {
            bestDist = d;
            swapFighter = f;
            swapGolem = null;
          }
        }
        // Also allow swapping with instanced Doom Clones & Stone Golems!
        let swapClone = null;
        for (let i = 0; i < this.powers.golems.length; i++) {
          const g = this.powers.golems[i];
          if (g.hp <= 0) continue;
          const d = Math.hypot(g.x - actor.x, g.z - actor.z);
          if (d < bestDist) {
            bestDist = d;
            swapGolem = g;
            swapFighter = null;
            swapClone = null;
          }
        }
        for (let i = 0; i < this.powers.clones.length; i++) {
          const c = this.powers.clones[i];
          if (c.hp <= 0) continue;
          const d = Math.hypot(c.x - actor.x, c.z - actor.z);
          if (d < bestDist) {
            bestDist = d;
            swapClone = c;
            swapGolem = null;
            swapFighter = null;
          }
        }

        if (swapFighter || swapGolem || swapClone) {
          const ax = actor.x, ay = actor.y, az = actor.z;
          const targetObj = swapFighter || swapGolem || swapClone;
          const bx = targetObj.x;
          const by = swapFighter ? swapFighter.y : 0;
          const bz = targetObj.z;

          this.physics.setFighterPosition(actor, bx, by, bz);
          if (swapFighter) {
            this.physics.setFighterPosition(swapFighter, ax, ay, az);
          } else {
            targetObj.x = ax;
            targetObj.z = az;
          }

          const lockYaw = Math.atan2(-(ax - bx), -(az - bz));
          actor.yaw = lockYaw;
          targetObj.yaw = lockYaw + Math.PI;

          // Snap camera ONLY when player Doom casts Swap
          if (isPlayer) {
            this._camFollowReady = false;
            this.camYaw = lockYaw;
            this.camPitch = 0.18;
            const camDist = 8.4;
            const cosP = Math.cos(this.camPitch);
            const sinP = Math.sin(this.camPitch);
            _camTarget.set(actor.x, actor.y + 2.05, actor.z);
            _camRight.set(Math.cos(lockYaw), 0, -Math.sin(lockYaw));
            _camOffset.set(
              Math.sin(lockYaw) * cosP * camDist,
              sinP * camDist + 0.65,
              Math.cos(lockYaw) * cosP * camDist
            ).addScaledVector(_camRight, 0.9);
            this.camera.position.copy(_camTarget).add(_camOffset);
            this.camera.lookAt(ax, ay + 1.45, az);
          }

          this.fx.shockwave({ x: ax, y: 0.4, z: az }, 0x27f584, 6.5, 0.42);
          this.fx.shockwave({ x: bx, y: 0.4, z: bz }, 0x27f584, 6.5, 0.42);
          this.fx.burstAllWays({ x: bx, y: 1.5, z: bz }, 0x27f584, 20, 14, 0.4);
          this.effekseer.play('doom_swap', ax, ay + 1.1, az, 1.15);
          this.effekseer.play('doom_swap', bx, by + 1.1, bz, 1.25);
          sound.dash();
          if (isPlayer) {
            const targetLabel = swapFighter ? swapFighter.name : (swapClone ? swapClone.name : 'STONE GOLEM');
            this.ui.showBanner(`SWAPPED & LOCKED: ${targetLabel}!`, 1300);
          }
        } else {
          actor.sigCds.swap = 1.0;
          if (isPlayer) this.ui.showBanner('NO LIVING TARGET TO SWAP!', 1100);
        }
      } else if (def.id === 'fireballs') {
        const dir = aiDir
          ? aiDir.clone()
          : (this._findAutoShootDir(actor, _v4) ? _v4 : this._getAimDirection(actor, _aimVec));
        this._spawnProjectileBatch(actor, 3, dir, 0.34, {
          speed: 52,
          damage: isPlayer ? 44 : 26,
          radius: 0.78,
          splash: 8.5,
          color: 0x56ff9f,
          life: 2.4,
          heavy: true
        });
        sound.releaseCharged(true, 1.0);
        if (isPlayer) {
          this.screenShake = Math.max(this.screenShake, 0.42);
          this.ui.showBanner('INFERNAL FIREBALLS ×3!', 1100);
        }
      } else if (def.id === 'clone') {
        // 100% GPU-Instanced Doombot Clones — zero SkeletonUtils.clone, NEVER counted as players!
        const existingClones = this.powers.clones.filter(c => c.owner === actor).length;
        const count = Math.min(isPlayer ? 2 : 1, Math.max(0, QUALITY.maxClones - existingClones));
        if (count === 0) {
          actor.sigCds.clone = 1.5;
          if (isPlayer) this.ui.showBanner('MAX CLONES ACTIVE!', 900);
          return;
        }
        const spawned = this.powers.spawnClones(actor, count, this.arena);
        for (let i = 0; i < spawned.length; i++) {
          this.fx.shockwave({ x: spawned[i].x, y: 0.3, z: spawned[i].z }, 0x00ffaa, 4.5, 0.4);
        }
        sound.ult(true);
        this.ui.showBanner(isPlayer ? 'DOOMBOT CLONES DEPLOYED!' : `${actor.name} DEPLOYED A CLONE!`, 1300);
      } else if (def.id === 'infshield') {
        this.effekseer.play('doom_shield', actor.x, actor.y + 1.2, actor.z, 1.25);
        actor.infShieldTimer = isPlayer ? 8.0 : 5.5;
        actor.shield = actor.maxShield;
        actor.inst.shieldDome.visible = true;
        this.fx.shockwave({ x: actor.x, y: 0.5, z: actor.z }, 0xffd166, 8.5, 0.55);
        sound.shield();
        this.ui.showBanner(isPlayer ? 'INFINITE SHIELD ACTIVE!' : `${actor.name}: INFINITE SHIELD!`, 1400);
      }
    } else if (actor.id === 'iron_man') {
      if (def.id === 'unibeam') {
        const dir = aiDir
          ? aiDir.clone()
          : (this._findAutoShootDir(actor, _v4) ? _v4 : this._getAimDirection(actor, _aimVec));
        this._spawnProjectileBatch(actor, 1, dir, 0, {
          speed: 78,
          damage: isPlayer ? 56 : 36,
          radius: 0.78,
          splash: 7.5,
          color: 0x38e8ff,
          life: 2.2,
          heavy: true
        });
        this._triggerAttackAnim(actor, 'unibeam');
        this.chars.playAnim(actor.inst, 'Attack_Heavy', { loop: false, fade: 0.08, speed: 1.15, force: true });
        this.effekseer.play('iron_unibeam', actor.x + dir.x * 1.1, actor.y + 1.62, actor.z + dir.z * 1.1, 1.15, { dir, color: 0x38e8ff });
        this.fx.shockwave({ x: actor.x, y: actor.y + 1.4, z: actor.z }, 0x38e8ff, 7.5, 0.42);
        sound.releaseCharged(true, 1.0);
        if (isPlayer) {
          this.screenShake = Math.max(this.screenShake, 0.44);
          this._fovPunch = Math.max(this._fovPunch || 0, 5.5);
          this.ui.showBanner('ARC UNIBEAM!', 1150);
        }
      } else if (def.id === 'fly') {
        actor.flyTimer = isPlayer ? 8.0 : 6.5;
        this._triggerAttackAnim(actor, 'cast');
        this.effekseer.play('iron_flight', actor.x, actor.y + 0.4, actor.z, 1.15, { color: 0x38e8ff });
        this.fx.shockwave({ x: actor.x, y: actor.y + 0.3, z: actor.z }, 0x38e8ff, 6.2, 0.38);
        this.fx.shockwave({ x: actor.x, y: actor.y + 0.5, z: actor.z }, 0xffc83d, 4.8, 0.32);
        sound.dash();
        this.ui.showBanner(isPlayer ? 'REPULSOR FLIGHT — SPACE/CTRL' : `${actor.name} TAKES FLIGHT!`, 1300);
      } else if (def.id === 'missiles') {
        const dir = aiDir
          ? aiDir.clone()
          : (this._findAutoShootDir(actor, _v4) ? _v4 : this._getAimDirection(actor, _aimVec));
        this._spawnProjectileBatch(actor, 5, dir, 0.44, {
          speed: 64,
          damage: isPlayer ? 28 : 18,
          radius: 0.44,
          splash: 4.8,
          color: 0xffc83d,
          life: 2.1,
          heavy: true
        });
        this._triggerAttackAnim(actor, 'multi');
        this.chars.playAnim(actor.inst, 'Attack_Primary', { loop: false, fade: 0.08, speed: 1.0, force: true });
        this.effekseer.play('iron_missiles', actor.x + dir.x * 1.0, actor.y + 1.85, actor.z + dir.z * 1.0, 1.25, { dir, color: 0xffc83d });
        sound.heavy(true);
        if (isPlayer) {
          this.screenShake = Math.max(this.screenShake, 0.32);
          this._fovPunch = Math.max(this._fovPunch || 0, 3.5);
          this.ui.showBanner('MICRO-MISSILE BARRAGE ×5!', 1100);
        }
      } else if (def.id === 'overdrive') {
        actor.powerTimer = Math.max(actor.powerTimer, 6.5);
        actor.shield = Math.min(actor.maxShield, actor.shield + 45);
        this._triggerAttackAnim(actor, 'cast');
        this.chars.playAnim(actor.inst, 'Attack_Ult', { loop: false, fade: 0.1, speed: 1.2, force: true });
        this.effekseer.play('iron_overdrive', actor.x, actor.y + 1.25, actor.z, 1.25, { color: 0x38e8ff });
        this.fx.shockwave({ x: actor.x, y: actor.y + 0.5, z: actor.z }, 0x38e8ff, 7.0, 0.45);
        this.fx.shockwave({ x: actor.x, y: actor.y + 0.8, z: actor.z }, 0xffc83d, 5.5, 0.38);
        sound.pickup();
        this.ui.showBanner(isPlayer ? 'ARC REACTOR OVERDRIVE!' : `${actor.name}: ARC OVERDRIVE!`, 1400);
      } else if (def.id === 'nanoshield') {
        actor.infShieldTimer = 6.0;
        actor.shield = actor.maxShield;
        actor.inst.shieldDome.visible = true;
        this._triggerAttackAnim(actor, 'cast');
        this.chars.playAnim(actor.inst, 'Attack_Heavy', { loop: false, fade: 0.1, speed: 1.1, force: true });
        this.effekseer.play('iron_shield', actor.x, actor.y + 1.25, actor.z, 1.2, { color: 0x38e8ff });
        this.fx.shockwave({ x: actor.x, y: actor.y + 0.5, z: actor.z }, 0x38e8ff, 8.2, 0.52);
        sound.shield();
        this.ui.showBanner(isPlayer ? 'NANOTECH INFINITE SHIELD!' : `${actor.name}: NANO-SHIELD!`, 1400);
      }
    } else {
      // Bespoke animated Effekseer signature powers for ALL 6 Hybrid Creatures!
      const dir = aiDir
        ? aiDir.clone()
        : (this._findAutoShootDir(actor, _v4) ? _v4 : this._getAimDirection(actor, _aimVec));
      const col = actor.cfg.accent;
      const aoeDmg = (radius, dmg, isCritHit = true, kb = 18) => {
        for (let i = 0; i < this.fighters.length; i++) {
          const other = this.fighters[i];
          if (!other.alive || other === actor || other.teamOwner === actor) continue;
          const dx = other.x - actor.x;
          const dz = other.z - actor.z;
          const d = Math.hypot(dx, dz);
          if (d <= radius) {
            const sd = Math.max(0.2, d);
            const hd = { x: dx / sd, y: 0.25, z: dz / sd };
            this._applyDamage(other, dmg, actor, isCritHit, false, hd, true);
            other.vx += (dx / sd) * kb;
            other.vz += (dz / sd) * kb;
            other.vy = Math.max(other.vy, 6.5);
          }
        }
        for (let i = 0; i < this.practiceTargets.length; i++) {
          const t = this.practiceTargets[i];
          if (Math.hypot(t.x - actor.x, t.z - actor.z) <= radius) {
            this._hitPracticeTarget(t, dmg, isCritHit);
          }
        }
      };

      if (def.id === 'ward' || def.id === 'aegis' || def.id === 'armor') {
        actor.shieldTimer = 5.5;
        actor.shield = actor.maxShield;
        actor.inst.shieldDome.visible = true;
        this._triggerAttackAnim(actor, 'cast');
        this.chars.playAnim(actor.inst, 'Attack_Heavy', { loop: false, fade: 0.1, speed: 1.05, force: true });
        actor.inst.clothRig?.impulse(1.6, 0);
        this.effekseer.play('iron_shield', actor.x, actor.y + 1.25, actor.z, 1.15, { color: col });
        this.fx.shockwave({ x: actor.x, y: actor.y + 0.4, z: actor.z }, col, 6.2, 0.45);
        sound.shield();
        if (isPlayer) this.ui.showBanner(`${actor.name}: ${def.name}!`, 1150);
      } else if (def.id === 'glide') {
        actor.flyTimer = isPlayer ? 6.0 : 4.8;
        this._triggerAttackAnim(actor, 'cast');
        actor.inst.clothRig?.impulse(2.0, 0);
        this.effekseer.play('iron_flight', actor.x, actor.y + 0.4, actor.z, 1.15, { color: col });
        this.fx.shockwave({ x: actor.x, y: actor.y + 0.3, z: actor.z }, col, 5.5, 0.38);
        sound.dash();
        if (isPlayer) this.ui.showBanner('GLIDE FLIGHT — SPACE/CTRL', 1200);
      } else if (def.id === 'venom' || def.id === 'cannon' || def.id === 'sting') {
        this._triggerAttackAnim(actor, 'unibeam');
        this.chars.playAnim(actor.inst, 'Attack_Heavy', { loop: false, fade: 0.08, speed: 1.1, force: true });
        actor.inst.clothRig?.impulse(2.2, 0);
        this._spawnProjectileBatch(actor, 1, dir, 0, {
          speed: 74, damage: isPlayer ? 48 : 30, radius: 0.72, splash: 6.5, color: col, life: 2.1, heavy: true
        });
        this.effekseer.play('beam_lance', actor.x + dir.x * 1.1, actor.y + 1.55, actor.z + dir.z * 1.1, 1.1, { dir, color: col });
        sound.releaseCharged(true, 0.9);
        if (isPlayer) {
          this.screenShake = Math.max(this.screenShake, 0.36);
          this._fovPunch = Math.max(this._fovPunch || 0, 4.5);
          this.ui.showBanner(`${def.name} BEAM!`, 1100);
        }
      } else if (def.id === 'slither' || def.id === 'charge' || def.id === 'blink' || def.id === 'phase' || def.id === 'leap' || def.id === 'pounce') {
        this._triggerAttackAnim(actor, 'pounce');
        this.chars.playAnim(actor.inst, 'Attack_Primary', { loop: false, fade: 0.08, speed: 1.15, force: true });
        actor.inst.clothRig?.impulse(2.8, 0);
        actor.dashTimer = 0.28;
        actor.dashDir.set(dir.x, 0, dir.z).normalize();
        if (def.id === 'leap' || def.id === 'pounce') {
          actor.vy = Math.max(actor.vy, 10.5);
        }
        this.effekseer.play('dash', actor.x, actor.y + 1.0, actor.z, 1.25, { dir, color: col });
        this.fx.shockwave({ x: actor.x, y: actor.y + 0.3, z: actor.z }, col, 4.8, 0.36);
        sound.dash();
        if (isPlayer) {
          this._fovPunch = Math.max(this._fovPunch || 0, 4.8);
          this.ui.showBanner(`${def.name}!`, 900);
        }
      } else if (def.id === 'slam' || def.id === 'erupt' || def.id === 'quake' || def.id === 'coil' || def.id === 'roar' || def.id === 'frost' || def.id === 'flare' || def.id === 'rune') {
        const isSlam = def.id === 'slam' || def.id === 'erupt' || def.id === 'quake' || def.id === 'coil';
        this._triggerAttackAnim(actor, isSlam ? 'slam' : 'ult');
        this.chars.playAnim(actor.inst, isSlam ? 'Attack_Heavy' : 'Attack_Ult', { loop: false, fade: 0.08, speed: 1.05, force: true });
        actor.inst.clothRig?.impulse(3.0, 0);
        const radius = (def.id === 'quake' || def.id === 'erupt' || def.id === 'roar') ? 12.0 : 10.2;
        this.effekseer.play('slam_burst', actor.x, actor.y + 0.4, actor.z, 1.15, { color: col });
        this.fx.shockwave({ x: actor.x, y: actor.y + 0.35, z: actor.z }, col, radius, 0.56);
        this.fx.breakFloor(actor.x, actor.z, radius * 0.72, 8);
        this.physics.applyExplosionImpulse(actor.x, actor.y + 0.6, actor.z, radius * 1.3, 620, 0.55);
        aoeDmg(radius, isPlayer ? 42 : 26, true, 20);
        sound.explosion();
        if (isPlayer) {
          this.screenShake = Math.max(this.screenShake, 0.40);
          this._fovPunch = Math.max(this._fovPunch || 0, 4.5);
          this.ui.showBanner(`${actor.name}: ${def.name}!`, 1250);
        }
      } else if (def.id === 'fang' || def.id === 'slash' || def.id === 'scythe') {
        this._triggerAttackAnim(actor, 'slash');
        this.chars.playAnim(actor.inst, 'Attack_Primary', { loop: false, fade: 0.06, speed: 1.25, force: true });
        actor.inst.clothRig?.impulse(1.8, (Math.random() - 0.5) * 2.4);
        this.effekseer.play('slash_arc', actor.x + dir.x * 0.9, actor.y + 1.45, actor.z + dir.z * 0.9, 1.15, { dir, color: col });
        this._spawnProjectileBatch(actor, 3, dir, 0.34, {
          speed: 62, damage: isPlayer ? 28 : 18, radius: 0.46, splash: 3.6, color: col, life: 1.85, heavy: true
        });
        sound.heavy(false);
        if (isPlayer) {
          this.screenShake = Math.max(this.screenShake, 0.24);
          this.ui.showBanner(`${def.name} SLASH!`, 950);
        }
      } else if (def.id === 'shards' || def.id === 'shard' || def.id === 'meteor') {
        const isMeteor = def.id === 'meteor';
        this._triggerAttackAnim(actor, isMeteor ? 'heavy' : 'multi');
        this.chars.playAnim(actor.inst, isMeteor ? 'Attack_Heavy' : 'Attack_Primary', { loop: false, fade: 0.08, speed: 1.1, force: true });
        actor.inst.clothRig?.impulse(2.1, 0);
        this._spawnProjectileBatch(actor, isMeteor ? 3 : 5, dir, isMeteor ? 0.38 : 0.48, {
          speed: isMeteor ? 52 : 66, damage: isPlayer ? (isMeteor ? 38 : 22) : 18, radius: isMeteor ? 0.72 : 0.42, splash: isMeteor ? 6.5 : 3.2, color: col, life: 2.0, heavy: isMeteor
        });
        this.effekseer.play(isMeteor ? 'slam_burst' : 'iron_missiles', actor.x + dir.x * 1.1, actor.y + 1.6, actor.z + dir.z * 1.1, 1.1, { dir, color: col });
        sound.heavy(isMeteor);
        if (isPlayer) {
          this.screenShake = Math.max(this.screenShake, 0.28);
          this.ui.showBanner(`${def.name} BARRAGE!`, 1050);
        }
      }
    }
  }

  _breakMirrorDimension(f) {
    if (!f || !f.alive || (f.dimensionTimer || 0) <= 0) return;
    f.dimensionTimer = 0;
    f.invulnTimer = 0;
    this._setSpectralCloak(f, false);
    this.powers.breakDimension(f);
    this.effekseer.play('empress_dim_break', f.x, f.y + 1.25, f.z, 1.45);
    this.fx.shockwave({ x: f.x, y: 0.4, z: f.z }, 0xe0aaff, 9.5, 0.52);
    this.fx.burstAllWays({ x: f.x, y: 1.4, z: f.z }, 0xd946ef, 26, 16, 0.5);
    sound.explosion();
    if (f.isPlayer) this.screenShake = Math.max(this.screenShake, 0.45);
    this.ui.showBanner('MIRROR DIMENSION SHATTERED BY VOID!', 1900);
  }

  _setSpectralCloak(f, active) {
    if (!f || f.dimCloaked === active) return;
    f.dimCloaked = active;
    // NEVER toggle m.transparent or m.needsUpdate = true mid-match (causes 26 synchronous shader recompiles!)
    // Use instant emissive astral shimmer instead — zero frame hitch!
    const mats = f.inst.materials;
    for (let i = 0; i < mats.length; i++) {
      const m = mats[i];
      if (!m || !m.emissive) continue;
      if (active) {
        m.emissive.setHex(0xc77dff);
        m.emissiveIntensity = 0.85;
      } else {
        if (m.userData.baseEmissiveHex !== undefined) m.emissive.setHex(m.userData.baseEmissiveHex);
        m.emissiveIntensity = m.userData.baseEmissiveIntensity ?? 0;
      }
    }
  }

  _practiceRerollWfc() {
    this.arena.regenerateWFC();
    this.physics.syncArenaObstacles(this.arena.obstacles);
    this.physics.spawnArenaProps(this.arena, QUALITY.rubbleProps);
    this._updateWfcLabel();
    this.arena.spawnLoot(12);
    this._spawnPracticeTargets();
    if (this.player) {
      const safe = this.arena.resolveMovement(this.player.x, this.player.z, 1.1);
      this.player.x = safe.x;
      this.player.z = safe.z;
    }
    this._minimapAccum = 1;
    sound.pickup();
    this.ui.showBanner(`NEW CITADEL #${this.arena.wfcResult.seed}`, 1200);
  }

  returnToTitle() {
    document.exitPointerLock?.();
    this._clearMatch();
    this.arena.updateShadowFocus(0, 0);
    this.showcaseGroup.visible = true;
    this.state = 'title';
    this.ui.showTitle();
  }

  startMatch() {
    this._clearMatch();
    this.showcaseGroup.visible = false;

    const mode = this.selectedMode;
    const isDuel = mode === 'duel';
    const isPractice = mode === 'practice';
    this.arena.regenerateWFC();
    this.physics.syncArenaObstacles(this.arena.obstacles);
    this.physics.spawnArenaProps(this.arena, isPractice ? Math.min(16, QUALITY.rubbleProps + 4) : (isDuel ? Math.min(10, QUALITY.rubbleProps) : QUALITY.rubbleProps));
    this._updateWfcLabel();
    this.arena.resetStorm(mode);
    this.arena.spawnLoot(isPractice ? 12 : (isDuel ? 8 : 18));

    const playerId = this.selectedChar;
    const playerCfg = getCharacterConfig(playerId);
    const selectedOthers = Array.from(this.selectedRoster).filter(id => id !== playerId);
    const rivalId = selectedOthers[0] || (playerId === 'doom' ? 'empress' : 'doom');
    const rivalCfg = getCharacterConfig(rivalId);

    if (isPractice) {
      const safe = this.arena.resolveMovement(0, 8, 1.2);
      this.player = this._createFighter(playerId, {
        name: playerCfg.name,
        isPlayer: true,
        x: safe.x,
        z: safe.z,
        yaw: 0
      });
      this.camYaw = 0;
      this.practiceFastCd = true;
      this.ui.setFastCdUI(true);
      this._spawnPracticeTargets();
    } else if (isDuel) {
      this.player = this._createFighter(playerId, {
        name: playerCfg.name,
        isPlayer: true,
        x: -16,
        z: 0,
        yaw: -Math.PI / 2
      });
      this._createFighter(rivalId, {
        name: rivalCfg.name,
        isPlayer: false,
        isRivalBoss: true,
        x: 16,
        z: 0,
        yaw: Math.PI / 2
      });
      this.camYaw = -Math.PI / 2;
    } else {
      // Battle Royale uses your multi-selected Character Library pool (min 2)
      const spawnR = 54;
      const roster = [
        { id: playerId, name: playerCfg.name, isPlayer: true, isClone: false, isRivalBoss: false, isCreature: Boolean(HYBRID_BY_ID[playerId]) }
      ];
      selectedOthers.forEach((otherId, idx) => {
        const oc = getCharacterConfig(otherId);
        roster.push({
          id: otherId,
          name: oc.name,
          isPlayer: false,
          isClone: false,
          isRivalBoss: idx === 0,
          isCreature: Boolean(HYBRID_BY_ID[otherId])
        });
      });
      const total = roster.length;

      roster.forEach((slot, i) => {
        const a = (i / total) * Math.PI * 2;
        const x = Math.cos(a) * spawnR;
        const z = Math.sin(a) * spawnR;
        const safe = this.arena.resolveMovement(x, z, 1.2);
        const yaw = Math.atan2(safe.x, safe.z);
        const dropY = slot.isPlayer ? 46 : (40 + Math.random() * 14);
        const f = this._createFighter(slot.id, {
          name: slot.name,
          isPlayer: slot.isPlayer,
          isClone: slot.isClone,
          isRivalBoss: slot.isRivalBoss,
          isCreature: slot.isCreature,
          tint: slot.tint ?? null,
          x: safe.x,
          y: dropY,
          z: safe.z,
          yaw,
          skyDropping: true
        });
        if (slot.isPlayer) {
          this.player = f;
          this.camYaw = yaw;
          this.camPitch = 0.34;
          // Snap chase camera high behind player so the whole Citadel & dropping rivals are visible immediately!
          this.camera.position.set(
            safe.x + Math.sin(yaw) * 9.5,
            dropY + 4.8,
            safe.z + Math.cos(yaw) * 9.5
          );
          this.camera.lookAt(0, 6, 0);
        }
      });
      // Lock all firing & power controls for 5s so the player can survey the arena during the sky drop!
      this.dropTimer = 5.0;
      this._lastDropSec = 5;
      if (this._dropSecEl) this._dropSecEl.textContent = '5';
      this._dropEl?.classList.remove('hidden');
      this.ui.showBanner('SKY DROP — 5 SECONDS TO LOOK AROUND!', 1800);
    }

    this.camPitch = 0.24;
    this.matchTime = 0;
    this._minimapAccum = 1; // draw immediately on frame 1
    this.state = 'playing';
    this.ui.showHUD(playerCfg, mode);
    this.ui.setAutoFireUI(this.autoFire, false);
    this.ui.setLockHint(!this.mobile.isTouchDevice);
    this.ui.showBanner(
      isPractice ? 'PRACTICE SANDBOX — SOLO FREE ROAM' : (isDuel ? 'DUEL BEGINS!' : 'BATTLE ROYALE BEGINS!'),
      2400
    );

    if (!this.mobile.isTouchDevice) {
      try {
        this.canvas.requestPointerLock?.();
      } catch {}
    }
  }

  _createFighter(charId, opts) {
    const hybridCfg = HYBRID_BY_ID[charId];
    const isCreature = Boolean(opts.isCreature || hybridCfg);
    const cfg = getCharacterConfig(charId);
    const inst = this.chars.templates?.[charId]
      ? this.chars.spawnInstance(charId, { isClone: opts.isClone, tint: opts.tint })
      : (isCreature ? spawnHybridCreature(cfg) : this.chars.spawnInstance(charId, { isClone: opts.isClone, tint: opts.tint }));
    inst.root.position.set(opts.x, 0, opts.z);
    inst.root.rotation.y = opts.yaw;
    this.scene.add(inst.root);

    let hpBarGroup = null;
    let hpFillMesh = null;
    let hpFillMat = null;
    if (!opts.isPlayer) {
      hpBarGroup = new THREE.Group();
      const bg = new THREE.Mesh(this._hpBgGeo, this._hpBgMat);
      hpFillMat = new THREE.MeshBasicMaterial({
        color: opts.isRivalBoss ? 0xff4d6d : cfg.accent,
        side: THREE.DoubleSide
      });
      hpFillMesh = new THREE.Mesh(this._hpFillGeo, hpFillMat);
      hpFillMesh.position.z = 0.01;
      hpBarGroup.add(bg, hpFillMesh);
      hpBarGroup.position.set(opts.x, 3.05, opts.z);
      this.scene.add(hpBarGroup);
    }

    const hpScale = opts.isClone ? 0.8 : (opts.isRivalBoss ? 1.15 : 1.0);

    const fighter = {
      id: charId,
      cfg,
      name: opts.name,
      inst,
      isPlayer: Boolean(opts.isPlayer),
      isClone: Boolean(opts.isClone),
      isRivalBoss: Boolean(opts.isRivalBoss),
      teamOwner: opts.teamOwner || null,
      despawnTimer: 0,
      hpBarGroup,
      hpFillMesh,
      hpFillMat,
      x: opts.x,
      y: opts.y || 0,
      z: opts.z,
      skyDropping: Boolean(opts.skyDropping),
      vx: 0,
      vy: 0,
      vz: 0,
      moveX: 0,
      moveZ: 0,
      curMoveX: 0,
      curMoveZ: 0,
      tiltX: 0,
      tiltZ: 0,
      hipSway: 0,
      stepPhase: Math.random() * Math.PI * 2,
      lastStepSign: 1,
      prevYaw: opts.yaw,
      wasAirborne: false,
      landSquash: 0,
      skidCooldown: 0,
      baseScale: inst.model.scale.clone(),
      yaw: opts.yaw,
      alive: true,
      hp: Math.round(cfg.maxHp * hpScale),
      maxHp: Math.round(cfg.maxHp * hpScale),
      shield: Math.round(cfg.maxShield * (opts.isClone ? 0.6 : 1.0)),
      maxShield: Math.round(cfg.maxShield * (opts.isClone ? 0.6 : 1.0)),
      kills: 0,
      damageDealt: 0,
      cds: { primary: 0, heavy: 0, multi: 0, shield: 0, dash: 0, ult: 0 },
      sigCds: {},
      shieldTimer: 0,
      infShieldTimer: 0,
      flyTimer: 0,
      dimensionTimer: 0,
      dimCloaked: false,
      invulnTimer: 0,
      reviveAvailable: charId === 'empress',
      powerTimer: 0,
      dashTimer: 0,
      dashDir: new THREE.Vector3(),
      hitFlash: 0,
      emissiveState: 0, // 0 = base, 1 = power buff, 2 = hit flash
      recoil: 0,
      atkKind: '',
      atkT: 0,
      atkDur: 0.28,
      atkSide: 1,
      hitStagger: 0,
      chargeCoil: 0,
      aiStrafeDir: Math.random() > 0.5 ? 1 : -1,
      aiDecisionTimer: 0.5 + Math.random() * 1.2
    };
    this.fighters.push(fighter);
    this.physics.addFighter(fighter);
    if (fighter.y > 0.01) {
      this.physics.setFighterPosition(fighter, fighter.x, fighter.y, fighter.z);
    }
    if (!fighter.isPlayer) this.ai.register(fighter);
    return fighter;
  }

  _tryJump(f) {
    if (f.y <= 0.08) {
      f.vy = 11.5;
      if (this.physics.ready) {
        this.physics.setFighterVelocity(f, f.moveX + f.vx, 11.5, f.moveZ + f.vz);
      }
    }
  }

  _tryDash(f, customDir = null) {
    if (this.dropTimer > 0) return;
    if (f.cds.dash > 0) return;
    f.cds.dash = f.cfg.dashCooldown;
    f.dashTimer = 0.22;

    if (customDir) {
      f.dashDir.copy(customDir).normalize();
    } else if (f.isPlayer) {
      _v1.set(-Math.sin(this.camYaw), 0, -Math.cos(this.camYaw));
      _v2.set(Math.cos(this.camYaw), 0, -Math.sin(this.camYaw));
      _v3.set(0, 0, 0);
      if (this.keys['KeyW']) _v3.add(_v1);
      if (this.keys['KeyS']) _v3.sub(_v1);
      if (this.keys['KeyD']) _v3.add(_v2);
      if (this.keys['KeyA']) _v3.sub(_v2);
      if (_v3.lengthSq() < 0.01) _v3.copy(_v1);
      f.dashDir.copy(_v3.normalize());
    } else {
      f.dashDir.set(-Math.sin(f.yaw), 0, -Math.cos(f.yaw));
    }

    _v1.set(f.x, f.y + 1.1, f.z);
    this.effekseer.play('dash', f.x, f.y + 1.1, f.z, 1.0, { dir: f.dashDir, color: f.cfg.accent });
    this.fx.burst(_v1, f.cfg.accent, 14, 10, 0.35);
    if (f.isPlayer) {
      sound.dash();
      this._fovPunch = Math.max(this._fovPunch || 0, 4.5);
      this.screenShake = Math.max(this.screenShake, 0.22);
    }
  }

  _getAttackTheme(f) {
    if (f.id === 'doom') {
      return { prefix: 'doom', primaryColor: 0x27f584, heavyColor: 0x56ff9f, multiColor: 0x27f584, ultColor: 0x27f584, shieldColor: 0x27f584, isDoom: true, isIron: false };
    }
    if (f.id === 'iron_man') {
      return { prefix: 'iron', primaryColor: 0x38e8ff, heavyColor: 0x38e8ff, multiColor: 0xffc83d, ultColor: 0xffc83d, shieldColor: 0x38e8ff, isDoom: false, isIron: true };
    }
    if (f.id === 'empress') {
      return { prefix: 'empress', primaryColor: 0xc77dff, heavyColor: 0xffd166, multiColor: 0xc77dff, ultColor: 0xc77dff, shieldColor: 0xffd166, isDoom: false, isIron: false };
    }
    const accent = f.cfg?.accent ?? 0xc77dff;
    const isHeavyStyle = f.id === 'iron_gorgon' || f.id === 'magma_titan';
    return { prefix: isHeavyStyle ? 'doom' : 'empress', primaryColor: accent, heavyColor: accent, multiColor: accent, ultColor: accent, shieldColor: accent, isDoom: false, isIron: false };
  }

  _triggerAttackAnim(f, kind) {
    if (!f) return;
    f.atkKind = kind;
    f.atkT = 0;
    if (kind === 'primary') {
      f.atkSide = -(f.atkSide || 1);
      f.atkDur = 0.26;
    } else if (kind === 'unibeam' || kind === 'slam') {
      f.atkDur = 0.62;
    } else if (kind === 'slash') {
      f.atkDur = 0.36;
    } else if (kind === 'pounce') {
      f.atkDur = 0.44;
    } else if (kind === 'heavy') {
      f.atkDur = 0.52;
    } else if (kind === 'multi') {
      f.atkDur = 0.44;
    } else if (kind === 'ult') {
      f.atkDur = 0.85;
    } else {
      f.atkDur = 0.42;
    }
  }

  _tryShield(f) {
    if (this.dropTimer > 0) return;
    if (f.cds.shield > 0) return;
    f.cds.shield = f.cfg.shieldCd;
    f.shieldTimer = 3.5;
    f.inst.shieldDome.visible = true;
    f.shield = Math.min(f.maxShield, f.shield + 28);
    const theme = this._getAttackTheme(f);
    this._triggerAttackAnim(f, 'cast');
    _v1.set(f.x, f.y + 0.5, f.z);
    this.effekseer.play(`${theme.prefix}_shield`, f.x, f.y + 1.2, f.z, 1.05, { color: theme.shieldColor });
    this.fx.shockwave(_v1, theme.shieldColor, 4.5, 0.38);
    if (f.isPlayer) sound.shield();
  }

  // True 3D Crosshair Raycast + Reticle Enemy Magnetism + Overhead-Camera Horizon Floor Guard:
  // Ensures attacks ALWAYS follow the trigger/crosshair onto enemies, walls, or elevated targets,
  // and NEVER dive into the floor due to overhead third-person camera tilt!
  _getAimDirection(f, out = _aimVec) {
    _aimMuz.set(f.x - Math.sin(f.yaw) * 1.05, f.y + 1.50, f.z - Math.cos(f.yaw) * 1.05);
    if (!f.isPlayer) {
      let bestD = 90;
      let bestE = null;
      for (let i = 0; i < this.fighters.length; i++) {
        const o = this.fighters[i];
        if (!o.alive || o === f || o.teamOwner === f || f.teamOwner === o || (o.dimensionTimer || 0) > 0) continue;
        const d = Math.hypot(o.x - f.x, o.z - f.z);
        if (d < bestD) { bestD = d; bestE = o; }
      }
      if (bestE) {
        const lead = Math.min(0.26, bestD / 78);
        return out.set(
          (bestE.x + (bestE.curMoveX || 0) * lead) - _aimMuz.x,
          (bestE.y + 1.38) - _aimMuz.y,
          (bestE.z + (bestE.curMoveZ || 0) * lead) - _aimMuz.z
        ).normalize();
      }
      return out.set(-Math.sin(f.yaw), 0, -Math.cos(f.yaw)).normalize();
    }

    const camO = this.camera.position;
    this.camera.getWorldDirection(_aimCamFwd).normalize();

    // 1. Reticle Enemy Magnetism around the crosshair ray
    let bestScore = 999;
    let locked = false;
    const autoPad = this.autoFire ? 1.4 : 1.0;

    for (let i = 0; i < this.fighters.length; i++) {
      const o = this.fighters[i];
      if (!o.alive || o === f || o.teamOwner === f || (o.dimensionTimer || 0) > 0) continue;
      const cx = o.x, cy = o.y + 1.38, cz = o.z;
      const tx = cx - camO.x, ty = cy - camO.y, tz = cz - camO.z;
      const along = tx * _aimCamFwd.x + ty * _aimCamFwd.y + tz * _aimCamFwd.z;
      if (along < 1.5 || along > 88) continue;
      const px = tx - _aimCamFwd.x * along;
      const py = ty - _aimCamFwd.y * along;
      const pz = tz - _aimCamFwd.z * along;
      const perp = Math.hypot(px, py, pz);
      const snapR = (1.55 + along * 0.034) * autoPad;
      if (perp <= snapR && !this.arena.lineHitsObstacle(_aimMuz.x, _aimMuz.y, _aimMuz.z, cx, cy, cz)) {
        const sc = perp / snapR + along * 0.004;
        if (sc < bestScore) {
          bestScore = sc;
          const lead = Math.min(0.22, Math.hypot(cx - _aimMuz.x, cz - _aimMuz.z) / 85);
          _aimTarget.set(cx + (o.curMoveX || 0) * lead, cy, cz + (o.curMoveZ || 0) * lead);
          locked = true;
        }
      }
    }

    if (!locked && this.practiceTargets.length > 0) {
      for (let i = 0; i < this.practiceTargets.length; i++) {
        const t = this.practiceTargets[i];
        const cx = t.x, cy = 1.6, cz = t.z;
        const tx = cx - camO.x, ty = cy - camO.y, tz = cz - camO.z;
        const along = tx * _aimCamFwd.x + ty * _aimCamFwd.y + tz * _aimCamFwd.z;
        if (along < 1.5 || along > 85) continue;
        const perp = Math.hypot(tx - _aimCamFwd.x * along, ty - _aimCamFwd.y * along, tz - _aimCamFwd.z * along);
        const snapR = (1.5 + along * 0.032) * autoPad;
        if (perp <= snapR && !this.arena.lineHitsObstacle(_aimMuz.x, _aimMuz.y, _aimMuz.z, cx, cy, cz)) {
          const sc = perp / snapR + along * 0.004;
          if (sc < bestScore) {
            bestScore = sc;
            _aimTarget.set(cx, cy, cz);
            locked = true;
          }
        }
      }
    }

    if (!locked) {
      // 2. Horizon Floor Guard: looking up aims smoothly upward; neutral/overhead third-person angles
      // project level across the arena at chest height instead of diving into the floor!
      let hx = _aimCamFwd.x, hz = _aimCamFwd.z;
      const hLen = Math.hypot(hx, hz);
      if (hLen < 0.001) { hx = -Math.sin(this.camYaw); hz = -Math.cos(this.camYaw); }
      else { hx /= hLen; hz /= hLen; }
      const pitchLift = THREE.MathUtils.clamp((_aimCamFwd.y + 0.14) * 1.15, -0.015, 0.68);
      _aimTarget.set(_aimMuz.x + hx * 56, _aimMuz.y + pitchLift * 56, _aimMuz.z + hz * 56);

      // Converge onto elevated walls/pillars under the crosshair (ignore flat floor strikes)
      for (let d = 6; d <= 72; d += 3) {
        const rx = camO.x + _aimCamFwd.x * d;
        const ry = camO.y + _aimCamFwd.y * d;
        const rz = camO.z + _aimCamFwd.z * d;
        if (ry < f.y + 0.75) break; // reached floor height without hitting an elevated wall
        if (this.arena.lineHitsObstacle(camO.x, camO.y, camO.z, rx, ry, rz)) {
          _aimTarget.set(rx, ry, rz);
          break;
        }
      }
    }

    out.subVectors(_aimTarget, _aimMuz).normalize();
    if (!locked && (f.flyTimer || 0) <= 0 && out.y < -0.02) {
      out.y = -0.02;
      out.normalize();
    }
    return out;
  }

  _hideProjectileInstance(p) {
    const idx = p.idx;
    for (let k = 0; k < this._projInstList.length; k++) {
      this._projInstList[k].setMatrixAt(idx, _pZeroMat);
    }
  }

  _flushProjectileMatrices() {
    for (let k = 0; k < this._projInstList.length; k++) {
      const inst = this._projInstList[k];
      inst.instanceMatrix.needsUpdate = true;
      if (this._projColorDirty && inst.instanceColor) {
        inst.instanceColor.needsUpdate = true;
      }
    }
    this._projColorDirty = false;
  }

  _allocProjectileSlot() {
    let slot = null;
    for (let i = 0; i < MAX_PROJECTILES; i++) {
      const idx = (this._projCursor + i) % MAX_PROJECTILES;
      if (!this.projectilePool[idx].active) {
        slot = this.projectilePool[idx];
        this._projCursor = (idx + 1) % MAX_PROJECTILES;
        break;
      }
    }
    if (!slot) {
      slot = this.projectilePool[this._projCursor];
      this._projCursor = (this._projCursor + 1) % MAX_PROJECTILES;
      this._hideProjectileInstance(slot);
    }
    return slot;
  }

  _configureProjectileSlot(slot, owner, dir, { speed = 52, damage = 18, radius = 0.42, splash = 0, color = 0x27f584, life = 2.0, heavy = false, charId = null }) {
    const cid = charId || owner?.id || 'doom';
    const prof = getPlasmaProfile(cid);
    if (!slot.active) this._activeProjCount++;
    slot.active = true;
    slot.culled = false;
    slot.owner = owner;
    slot.charId = cid;
    slot.boltScale = prof.boltScale;
    slot.ringScale = prof.ringScale;
    slot.pos.set(owner.x, owner.y + 1.52, owner.z).addScaledVector(dir, 1.28);
    slot.rx = slot.ry = slot.rz = slot.rrx = slot.rrz = 0;
    slot.dir.copy(dir);
    slot.vel.copy(dir).multiplyScalar(speed);
    slot.damage = damage * (owner.powerTimer > 0 ? 1.45 : 1.0);
    slot.radius = radius;
    slot.splash = splash;
    slot.color = color;
    slot.life = life;
    slot.heavy = heavy;
    slot.trailAccum = 0;
    slot.trailStep = 0;

    _pColor.setHex(color);
    const i = slot.idx;
    if (heavy) {
      this._projCoreInst.setMatrixAt(i, _pZeroMat);
      this._projHeavyInst.setColorAt(i, _pColor.setHex(prof.coreColor));
      this._projRingInst.setColorAt(i, _pWhite);
    } else {
      this._projHeavyInst.setMatrixAt(i, _pZeroMat);
      this._projCoreInst.setColorAt(i, _pColor.setHex(prof.coreColor));
      this._projRingInst.setColorAt(i, _pColor.setHex(color));
    }
    _pColor.setHex(color);
    this._projHaloInst.setColorAt(i, _pColor);
    this._projGroundGlowInst.setColorAt(i, _pColor);
  }

  _spawnProjectile(owner, dir, opts) {
    const slot = this._allocProjectileSlot();
    this._configureProjectileSlot(slot, owner, dir, opts);
    this._projColorDirty = true;
  }

  // Batched multifire generator: allocates, configures, and marks one single GPU color/matrix dirty flush
  _spawnProjectileBatch(owner, count, baseDir, spreadAngle, opts) {
    const dmgBoost = owner.powerTimer > 0 ? 1.45 : 1.0;
    const isFullRing = spreadAngle >= Math.PI * 1.9;
    const startAngle = isFullRing ? 0 : -spreadAngle * 0.5;
    const step = isFullRing ? (Math.PI * 2) / count : (count > 1 ? spreadAngle / (count - 1) : 0);
    const spec = { ...opts, damage: opts.damage }; // single shared options object

    for (let k = 0; k < count; k++) {
      const slot = this._allocProjectileSlot();
      const angle = startAngle + step * k;
      _batchDir.copy(baseDir).applyAxisAngle(_yAxis, angle).normalize();
      this._configureProjectileSlot(slot, owner, _batchDir, spec);
      // slight stagger along velocity keeps dense fan volleys visually crisp
      slot.pos.addScaledVector(_batchDir, (k % 2) * 0.35);
      slot.damage = opts.damage * dmgBoost;
    }
    this._projColorDirty = true;
  }

  _tryMultifire(f) {
    if (this.dropTimer > 0) return;
    if (f.cds.multi > 0) return;
    f.cds.multi = f.cfg.multiCd;
    f.recoil = 1.4;
    const theme = this._getAttackTheme(f);
    const dir = this._getAimDirection(f, _aimVec);
    this._triggerAttackAnim(f, 'multi');
    // 7-fireball batched fan volley in one GPU update!
    this._spawnProjectileBatch(f, 7, dir, 0.78, {
      speed: theme.isIron ? 60 : (theme.isDoom ? 54 : 50),
      damage: theme.isIron ? 20 : (theme.isDoom ? 19 : 18),
      radius: theme.isIron ? 0.38 : (theme.isDoom ? 0.38 : 0.4),
      splash: theme.isIron ? 4.2 : 3.2,
      color: theme.multiColor,
      life: 2.0,
      heavy: theme.isIron
    });
    _v1.set(f.x + dir.x * 1.1, f.y + 1.5, f.z + dir.z * 1.1);
    this.effekseer.play(`${theme.prefix}_multi`, _v1.x, _v1.y, _v1.z, 1.2, { dir, color: theme.multiColor });
    this.fx.burst(_v1, theme.multiColor, 14, 10, 0.32);
    if (f.isPlayer) {
      sound.releaseCharged(theme.isDoom || theme.isIron, 0.65);
      this.screenShake = Math.max(this.screenShake, 0.24);
      this._fovPunch = Math.max(this._fovPunch || 0, 2.5);
      this.ui.showBanner(theme.isDoom ? 'DOOM VOLLEY ×7!' : (theme.isIron ? 'MICRO-MISSILE SALVO ×7!' : 'ASTRAL BARRAGE ×7!'), 950);
    }
  }

  _tryPrimary(f, targetDir = null) {
    if (this.dropTimer > 0) return;
    if (f.cds.primary > 0) return;
    f.cds.primary = f.cfg.primaryCd;
    f.recoil = 1;
    const dir = targetDir ? _aimVec.copy(targetDir).normalize() : this._getAimDirection(f, _aimVec);
    const prof = getPlasmaProfile(f.id);
    const theme = this._getAttackTheme(f);
    if (f.isPlayer) f.yaw = Math.atan2(-dir.x, -dir.z);
    this._triggerAttackAnim(f, 'primary');

    this._spawnProjectile(f, dir, {
      speed: prof.speed,
      damage: theme.isIron ? 17.5 : (theme.isDoom ? 16.5 : 16),
      radius: theme.isIron ? 0.34 : 0.38,
      color: prof.color,
      life: 1.95,
      charId: f.id
    });
    _v1.set(f.x + dir.x * 1.15, f.y + 1.5, f.z + dir.z * 1.15);
    if (prof.isBeam) {
      this.fx.plasmaBeam(_v1, dir, 16, prof.color, 0.42, 0.18);
    }
    this.effekseer.play(prof.shootEfk, _v1.x, _v1.y, _v1.z, 1.0, { dir, color: prof.color });
    this.chars.playAnim(f.inst, 'Attack_Primary', { loop: false, fade: 0.06, speed: 1.35, force: true });

    if (f.isPlayer) {
      (theme.isDoom || theme.isIron) ? sound.shootDoom() : sound.shootEmpress();
      this.screenShake = Math.max(this.screenShake, 0.06);
    }
  }

  _tryHeavy(f, targetDir = null, charge = 0) {
    if (this.dropTimer > 0) return;
    if (f.cds.heavy > 0) return;
    f.cds.heavy = f.cfg.heavyCd;
    f.recoil = 1.6 + charge * 0.8;
    const dir = targetDir ? _aimVec.copy(targetDir).normalize() : this._getAimDirection(f, _aimVec);
    const prof = getPlasmaProfile(f.id);
    const theme = this._getAttackTheme(f);
    const isMax = charge >= 0.99;
    if (f.isPlayer) f.yaw = Math.atan2(-dir.x, -dir.z);
    this._triggerAttackAnim(f, prof.isBeam ? 'unibeam' : (f.id === 'magma_titan' ? 'slam' : 'heavy'));

    const projColor = isMax ? 0xffffff : prof.color;
    this._spawnProjectile(f, dir, {
      speed: prof.speed * 0.88 * (1 + charge * 0.28),
      damage: (theme.isIron ? 46 : (theme.isDoom ? 40 : 38)) * (1 + charge * 1.15),
      radius: (theme.isIron ? 0.72 : (theme.isDoom ? 0.68 : 0.78)) * (1 + charge * 0.55),
      splash: (theme.isIron ? 7.2 : (theme.isDoom ? 6.8 : 7.5)) * (1 + charge * 0.6),
      color: projColor,
      life: 2.5,
      heavy: true,
      charId: f.id
    });

    _v1.set(f.x + dir.x * 1.15, f.y + 1.56, f.z + dir.z * 1.15);
    if (prof.isBeam || charge >= 0.5) {
      this.fx.plasmaBeam(_v1, dir, 24 + charge * 14, projColor, 0.95 + charge * 0.5, 0.42 + charge * 0.16);
    }
    this.effekseer.play(prof.heavyEfk, _v1.x, _v1.y, _v1.z, 1.0 + charge * 0.6, { dir, color: projColor });
    this.chars.playAnim(f.inst, 'Attack_Heavy', { loop: false, fade: 0.08, speed: 1.15, force: true });
    this.fx.burst(_v1, projColor, Math.round(10 + charge * 18), 7 + charge * 9, 0.35);
    if (f.isPlayer) {
      charge > 0.15 ? sound.releaseCharged(theme.isDoom || theme.isIron, Math.max(0.55, charge)) : sound.heavy(theme.isDoom || theme.isIron);
      this.screenShake = Math.max(this.screenShake, 0.25 + charge * 0.28);
      this._fovPunch = Math.max(this._fovPunch || 0, 3.8 + charge * 3.0);
      if (isMax) this.ui.showBanner(`MAX ${prof.label}!`, 1100);
    }
  }

  _tryUlt(f) {
    if (this.dropTimer > 0) return;
    if (f.cds.ult > 0) return;
    f.cds.ult = f.cfg.ultCd;
    const theme = this._getAttackTheme(f);
    this._triggerAttackAnim(f, 'ult');
    _v1.set(f.x, f.y + 0.5, f.z);
    const radius = theme.isIron ? 17 : (theme.isDoom ? 16 : 18);
    const baseDmg = theme.isIron ? 66 : (theme.isDoom ? 62 : 58);

    this.fx.shockwave(_v1, theme.ultColor, radius, 0.7);
    this.fx.shockwave(_v1, theme.isIron ? 0x38e8ff : 0xffd166, radius * 0.72, 0.55);
    _v2.set(f.x, f.y + 1.4, f.z);
    this.effekseer.play(`${theme.prefix}_ult`, f.x, f.y + 1.0, f.z, 1.6, { color: theme.ultColor });
    this.chars.playAnim(f.inst, 'Attack_Ult', { loop: false, fade: 0.08, speed: 1.05, force: true });
    this.fx.burst(_v2, theme.ultColor, 36, 20, 0.7);

    // Batched 12-fireball radial multifire ring on Ultimate!
    _v3.set(0, 0, -1);
    this._spawnProjectileBatch(f, 12, _v3, Math.PI * 2, {
      speed: theme.isIron ? 48 : (theme.isDoom ? 40 : 38),
      damage: theme.isIron ? 26 : (theme.isDoom ? 24 : 22),
      radius: 0.48,
      splash: 4.5,
      color: theme.ultColor,
      life: 1.7,
      heavy: true
    });

    if (f.isPlayer) {
      sound.ult(theme.isDoom || theme.isIron);
      this.screenShake = Math.max(this.screenShake, 0.65);
      this._fovPunch = Math.max(this._fovPunch || 0, 6.5);
      this.ui.showBanner(theme.isDoom ? 'DOOMSDAY CATACLYSM!' : (theme.isIron ? 'HOUSE PARTY PROTOCOL!' : "EMPRESS REIGN'S DOMINION!"), 1500);
    }

    // Blast all dynamic Jolt rigid-body blocks & devastate surrounding Citadel walls!
    this.physics.applyExplosionImpulse(f.x, f.y + 0.6, f.z, radius * 1.4, 920, 0.72);
    this.arena.applyRadialDevastation(f.x, f.y + 0.5, f.z, radius * 0.85, baseDmg * 1.15, getPlasmaProfile(f.id).archetype, this.physics, this.fx);

    for (let i = 0; i < this.fighters.length; i++) {
      const other = this.fighters[i];
      if (!other.alive || other === f || (other.dimensionTimer || 0) > 0) continue;
      const dist = Math.hypot(other.x - f.x, other.z - f.z);
      if (dist <= radius) {
        const falloff = 1 - (dist / radius) * 0.4;
        const dmg = baseDmg * falloff * (f.powerTimer > 0 ? 1.35 : 1);
        const hd = dist > 0.1 ? { x: (other.x - f.x) / dist, y: 0.25, z: (other.z - f.z) / dist } : null;
        this._applyDamage(other, dmg, f, true, false, hd, true);
        if (dist > 0.1) {
          other.vx += ((other.x - f.x) / dist) * 18;
          other.vz += ((other.z - f.z) / dist) * 18;
          other.vy = Math.max(other.vy, 7);
        }
      }
    }
    for (let i = 0; i < this.practiceTargets.length; i++) {
      const t = this.practiceTargets[i];
      const dist = Math.hypot(t.x - f.x, t.z - f.z);
      if (dist <= radius) {
        const falloff = 1 - (dist / radius) * 0.4;
        const dmg = baseDmg * falloff * (f.powerTimer > 0 ? 1.35 : 1);
        this._hitPracticeTarget(t, dmg, true);
      }
    }
  }

  _applyDamage(victim, amount, attacker, isCrit = false, fromStorm = false, hitDir = null, isHeavy = false) {
    if (!victim.alive) return;
    if (attacker && victim.teamOwner === attacker) return;
    if (attacker && attacker.teamOwner === victim) return;

    // 1. Mirror Dimension / Invulnerability — immune to ALL attacks (including Void, Ult, Fireballs, Storm)!
    if ((victim.dimensionTimer || 0) > 0 || victim.invulnTimer > 0) return;

    const atkColor = attacker?.cfg?.accent ?? 0xffd166;
    // 2. Doom's Null-Void Sanctuary: NO ONE can attack him inside!
    if (this.powers.isProtectedByVoid(victim)) {
      if (attacker && attacker.isPlayer) {
        this._spawnWorldDmgNum(victim.x, victim.y + 2.6, victim.z, 0, 'shield');
      }
      this.effekseer.play('hit_block', victim.x, victim.y + 1.35, victim.z, 1.0, { dir: hitDir, color: 0x27f584 });
      return;
    }

    // 3. Doom's Infinite Shield: 100% absorption, shield stays MAX!
    if (victim.infShieldTimer > 0 && !fromStorm) {
      victim.shield = victim.maxShield;
      victim.hitKind = 'block'; victim.hitT = 0; victim.hitDur = 0.28;
      this.effekseer.play('hit_block', victim.x, victim.y + 1.35, victim.z, 1.05, { dir: hitDir, color: victim.cfg.accent });
      this.fx.burst({ x: victim.x, y: victim.y + 1.4, z: victim.z }, victim.cfg.accent, 6, 9, 0.22);
      return;
    }

    let dmg = amount;
    if (!fromStorm && (victim.affectTimer || 0) > 0 && victim.affectType === 'phase') {
      dmg *= 1.22; // Astral Stalker Phase-Rift vulnerability mark!
    }
    if (victim.shieldTimer > 0 && !fromStorm) {
      dmg *= 0.35;
    }

    let remaining = dmg;
    let hitShield = false;
    if (victim.shield > 0 && !fromStorm) {
      hitShield = true;
      const absorbed = Math.min(victim.shield, remaining);
      victim.shield -= absorbed;
      remaining -= absorbed;
    }
    victim.hp = Math.max(0, victim.hp - remaining);
    if (!fromStorm) {
      victim.hitFlash = 0.18;
      const heavyHit = isHeavy || isCrit || dmg >= 28;
      const blocked = hitShield && remaining <= 0.01;
      victim.hitKind = blocked ? 'block' : (heavyHit ? 'heavy' : 'light');
      victim.hitT = 0;
      victim.hitDur = blocked ? 0.28 : (heavyHit ? 0.46 : 0.24);
      victim.hitStagger = Math.min(1, (victim.hitStagger || 0) + (heavyHit ? 0.95 : 0.50));
      if (blocked) {
        this.effekseer.play('hit_block', victim.x, victim.y + 1.35, victim.z, 0.95, { dir: hitDir, color: victim.cfg.accent });
      } else if (heavyHit) {
        this.effekseer.play('hit_heavy', victim.x, victim.y + 1.35, victim.z, 1.15, { dir: hitDir, color: atkColor });
        if (hitDir) {
          victim.vx += hitDir.x * 11;
          victim.vz += hitDir.z * 11;
          victim.vy = Math.max(victim.vy, 3.8);
        }
      }
    }

    if (attacker && attacker !== victim) {
      attacker.damageDealt += dmg;
      if (attacker.isPlayer) {
        this.ui.flashHitMarker();
        sound.hit(isCrit);
        this._spawnWorldDmgNum(victim.x, victim.y + 2.5, victim.z, dmg, isCrit ? 'crit' : (hitShield && remaining <= 0 ? 'shield' : 'normal'));
      }
    }

    if (victim.isPlayer && !fromStorm) {
      this.ui.flashDamage();
      this.screenShake = Math.max(this.screenShake, Math.min(0.45, dmg * 0.01));
    }
    if (!fromStorm) {
      victim.hitStagger = Math.min(1, (victim.hitStagger || 0) + 0.55);
    }

    if (victim.hp <= 0) {
      // Empress Reign's passive: Revive ONCE per match!
      if (victim.reviveAvailable) {
        victim.reviveAvailable = false;
        this.effekseer.play('empress_revive', victim.x, victim.y + 0.5, victim.z, 1.6);
        victim.hp = victim.maxHp;
        victim.shield = victim.maxShield;
        victim.invulnTimer = 2.4;
        this.fx.eliminationPillar({ x: victim.x, y: 0, z: victim.z }, 0xffd166);
        this.fx.shockwave({ x: victim.x, y: 0.4, z: victim.z }, 0xc77dff, 14, 0.65);
        this.fx.burstAllWays({ x: victim.x, y: 1.5, z: victim.z }, 0xffd166, 36, 18, 0.65);
        sound.victory();
        if (victim.isPlayer) {
          this.ui.showBanner('EMPRESS REBORN — REVIVED!', 2200);
        } else {
          this.ui.addKillFeed('PHOENIX', `${victim.name} REVIVED`, true);
        }
        return;
      }
      this._eliminate(victim, attacker, fromStorm ? 'THE STORM' : (attacker ? attacker.name : 'CITADEL'));
    }
  }

  _spawnWorldDmgNum(x, y, z, amount, kind) {
    this._projVec.set(x, y, z).project(this.camera);
    if (this._projVec.z > 1) return;
    const sx = (this._projVec.x * 0.5 + 0.5) * window.innerWidth;
    const sy = (-this._projVec.y * 0.5 + 0.5) * window.innerHeight;
    this.ui.spawnDamageNumber(sx + (Math.random() - 0.5) * 24, sy, amount, kind);
  }

  _eliminate(victim, killer, killerName) {
    if (!victim.alive) return;
    victim.alive = false;
    this.physics.removeFighter(victim);
    victim.inst.root.visible = false;
    if (victim.hpBarGroup) victim.hpBarGroup.visible = false;

    _v1.set(victim.x, 0, victim.z);
    this.effekseer.play('ko_burst', victim.x, victim.y + 0.6, victim.z, 1.35, { color: victim.cfg.accent });
    this.fx.eliminationPillar(_v1, victim.cfg.accent);
    sound.explosion();

    if (killer && killer !== victim) {
      killer.kills += 1;
      if (killer.isPlayer) {
        sound.elimination();
        this.ui.showBanner(`ELIMINATED ${victim.name}!`, 1700);
      }
    }

    const involved = victim.isPlayer || (killer && killer.isPlayer);
    this.ui.addKillFeed(killerName, victim.name, involved);

    const alive = this.fighters.filter(f => f.alive && !f.teamOwner);
    if (victim.isPlayer) {
      const placement = alive.length + 1;
      this._endMatch(false, placement, `Eliminated by ${killerName}.`);
    } else if (alive.length === 1 && alive[0].isPlayer && !victim.teamOwner) {
      this._endMatch(true, 1, this.selectedMode === 'duel'
        ? `You defeated ${victim.name} in single combat!`
        : 'Last champion standing in the Latverian Citadel!');
    }
  }

  _endMatch(won, placement, reason) {
    this._cancelCharge();
    this.state = 'ended';
    document.exitPointerLock?.();
    won ? sound.victory() : sound.defeat();
    this.ui.showEnd({
      won,
      placement,
      kills: this.player ? this.player.kills : 0,
      damage: this.player ? this.player.damageDealt : 0,
      timeSec: this.matchTime,
      reason
    });
  }

  _updatePlayer(dt) {
    const p = this.player;
    if (!p || !p.alive) return;

    if (this.keys['ArrowLeft']) this.camYaw += dt * 2.1;
    if (this.keys['ArrowRight']) this.camYaw -= dt * 2.1;
    if (this.keys['ArrowUp']) this.camPitch = Math.max(-0.22, this.camPitch - dt * 1.4);
    if (this.keys['ArrowDown']) this.camPitch = Math.min(0.82, this.camPitch + dt * 1.4);

    const cs = this.chargeState;
    let speedMult = 1.0;
    if (cs.active) {
      cs.holdTime += dt;
      const delay = cs.type === 'heavy' ? 0.08 : 0.16;
      const fullTime = cs.type === 'heavy' ? 1.15 : 1.05;
      if (cs.holdTime > delay) {
        const prevLevel = cs.level;
        cs.level = Math.min(1, (cs.holdTime - delay) / fullTime);
        speedMult = 0.85;
        if (prevLevel === 0) sound.startCharge(p.id === 'doom');
        sound.updateCharge(cs.level);
        if (cs.level >= 0.99 && !cs.maxPlayed) {
          cs.maxPlayed = true;
          sound.chargeMaxChime();
          _v1.set(p.x, p.y + 0.5, p.z);
          this.fx.shockwave(_v1, 0xffd166, 4.2, 0.28);
        }

        const dir = this._getAimDirection(p, _aimVec);
        const prof = getPlasmaProfile(p.id);
        this.chargeOrb.visible = true;
        this.chargeOrb.position.set(p.x, p.y + 1.52, p.z).addScaledVector(dir, 1.38);
        const s = 0.45 + cs.level * (cs.type === 'heavy' ? 1.45 : 1.05);
        const pulse = cs.level >= 0.99 ? 1 + Math.sin(this.elapsed * 28) * 0.14 : 1;
        this.chargeOrb.scale.setScalar(s * pulse);
        this.chargeOrbRing.rotation.x += dt * (5 + cs.level * 15);
        this.chargeOrbRing.rotation.y += dt * (3.5 + cs.level * 11);
        if (this.chargeOrbRing2) {
          this.chargeOrbRing2.rotation.y -= dt * (6 + cs.level * 14);
          this.chargeOrbRing2.rotation.z += dt * (4 + cs.level * 9);
        }
        const col = cs.level >= 0.99 ? 0xffd166 : prof.color;
        this.chargeCoreMat.color.setHex(prof.coreColor);
        this.chargeHaloMat.color.setHex(col);
        this.chargeLight.color.setHex(col);
        this.chargeLight.intensity = 6 + cs.level * 22;

        // Stage 1 Effekseer Charge Vortex pulse
        this._chargeEfkAccum = (this._chargeEfkAccum || 0) + dt;
        if (this._chargeEfkAccum >= 0.24) {
          this._chargeEfkAccum = 0;
          this.effekseer.play(prof.chargeEfk, this.chargeOrb.position.x, this.chargeOrb.position.y, this.chargeOrb.position.z, 0.55 + cs.level * 0.55, { dir, color: col });
        }

        if (Math.random() < 0.25 + cs.level * 0.35) {
          this.fx.burst(this.chargeOrb.position, col, 1, 2.8, 0.16);
        }
      }
      this.ui.updateChargeUI(cs.level, cs.type === 'heavy', p.id);
    }

    _v1.set(-Math.sin(this.camYaw), 0, -Math.cos(this.camYaw));
    _v2.set(Math.cos(this.camYaw), 0, -Math.sin(this.camYaw));
    _v3.set(0, 0, 0);
    if (this.keys['KeyW']) _v3.add(_v1);
    if (this.keys['KeyS']) _v3.sub(_v1);
    if (this.keys['KeyD']) _v3.add(_v2);
    if (this.keys['KeyA']) _v3.sub(_v2);
    // Merge left virtual thumbstick vector cleanly
    if (Math.abs(this.mobile.moveY) > 0.08 || Math.abs(this.mobile.moveX) > 0.08) {
      _v3.addScaledVector(_v1, this.mobile.moveY);
      _v3.addScaledVector(_v2, this.mobile.moveX);
    }
    this.mobile.updateFlightVisibility(p.flyTimer > 0);

    p.moveX = 0;
    p.moveZ = 0;
    if (p.dashTimer > 0) {
      p.moveX = p.dashDir.x * p.cfg.dashSpeed;
      p.moveZ = p.dashDir.z * p.cfg.dashSpeed;
    } else if (_v3.lengthSq() > 0.001) {
      _v3.normalize();
      const flyBoost = p.flyTimer > 0 ? 1.25 : 1.0;
      const dimBoost = (p.dimensionTimer || 0) > 0 ? 1.3 : 1.0;
      const affectSlow = this._getAffectSpeedMult(p);
      p.moveX = _v3.x * p.cfg.moveSpeed * speedMult * flyBoost * dimBoost * affectSlow;
      p.moveZ = _v3.z * p.cfg.moveSpeed * speedMult * flyBoost * dimBoost * affectSlow;
    }

    p.yaw = this.camYaw;
    this.arena.updateShadowFocus(p.x, p.z);

    // Smart Auto-Fire: aims cleanly at visible forward targets when weapons are unlocked
    if (this.dropTimer <= 0 && this.autoFire && !this.chargeState.active) {
      const locked = this._findAutoShootDir(p, _v4);
      this.autoLockedTarget = locked;
      this.ui.setAutoFireUI(true, locked);
      if (locked && p.cds.primary <= 0) {
        this._tryPrimary(p, _v4);
      }
    } else {
      this.autoLockedTarget = false;
      this.ui.setAutoFireUI(this.autoFire, false);
    }
  }

  _updateAI(f, dt) {
    if (!f.alive || f.isPlayer) return;

    const diff = this.ai.getDifficultyConfig();
    const distFromZone = Math.hypot(f.x - this.arena.storm.targetCenterX, f.z - this.arena.storm.targetCenterZ);
    const inStorm = this.arena.isInsideStorm(f.x, f.z) || distFromZone > this.arena.storm.radius * 0.88;

    let target = null;
    let bestDist = Infinity;
    for (let i = 0; i < this.fighters.length; i++) {
      const other = this.fighters[i];
      if (!other.alive || other === f || other === f.teamOwner || (f.teamOwner && other.teamOwner === f.teamOwner)) continue;
      // Nobody can see or target Empress Reign while she is inside Mirror Dimension!
      if ((other.dimensionTimer || 0) > 0) continue;
      const d = Math.hypot(other.x - f.x, other.z - f.z);
      if (d < bestDist) {
        bestDist = d;
        target = other;
      }
    }
    // AI can also shoot & destroy enemy Stone Monsters (Golems) & instanced Doom Clones!
    for (let i = 0; i < this.powers.golems.length; i++) {
      const g = this.powers.golems[i];
      if (g.owner === f || g.owner === f.teamOwner) continue;
      const d = Math.hypot(g.x - f.x, g.z - f.z);
      if (d < bestDist) {
        bestDist = d;
        target = g;
      }
    }
    for (let i = 0; i < this.powers.clones.length; i++) {
      const c = this.powers.clones[i];
      if (c.owner === f || c.owner === f.teamOwner) continue;
      const d = Math.hypot(c.x - f.x, c.z - f.z);
      if (d < bestDist) {
        bestDist = d;
        target = c;
      }
    }

    // Detect nearest heal pickup when hurt
    const needRetreat = f.hp < f.maxHp * diff.retreatHpPct;
    let healLoot = null;
    if (needRetreat) {
      let ld = 36;
      for (let i = 0; i < this.arena.loot.length; i++) {
        const l = this.arena.loot[i];
        if (!l.active || l.type !== 'heal') continue;
        const d = Math.hypot(l.x - f.x, l.z - f.z);
        if (d < ld) {
          ld = d;
          healLoot = l;
        }
      }
    }

    // Detect incoming enemy projectile to trigger Yuka evade steering!
    let threatPos = null;
    let threatDist = 11.5;
    for (let i = 0; i < MAX_PROJECTILES; i++) {
      const pr = this.projectilePool[i];
      if (!pr.active || pr.owner === f || pr.owner === f.teamOwner) continue;
      const dx = f.x - pr.pos.x;
      const dz = f.z - pr.pos.z;
      const d = Math.hypot(dx, dz);
      if (d < threatDist) {
        const approach = dx * pr.vel.x + dz * pr.vel.z;
        if (approach > 0) {
          threatDist = d;
          threatPos = pr.pos;
        }
      }
    }
    const incomingThreat = Boolean(threatPos && Math.random() < diff.dodgeChance);

    const dimSlow = this.powers.dimensionTimer > 0 && f.id !== 'empress' ? 0.65 : 1.0;

    // Run Yuka Steering Behaviors + 5-State FSM
    const steer = this.ai.computeSteering(f, dt, {
      target,
      targetDist: target ? bestDist : 999,
      healLoot,
      stormCenter: { x: this.arena.storm.targetCenterX, z: this.arena.storm.targetCenterZ },
      inStorm,
      needRetreat,
      incomingThreat,
      threatPos,
      dimSlow
    });

    f.moveX = 0;
    f.moveZ = 0;
    if (f.dashTimer > 0) {
      f.moveX = f.dashDir.x * f.cfg.dashSpeed * 0.85;
      f.moveZ = f.dashDir.z * f.cfg.dashSpeed * 0.85;
    } else {
      f.moveX = steer.x;
      f.moveZ = steer.z;
    }

    if (target) {
      _v2.set(target.x - f.x, 0, target.z - f.z);
      const dist = _v2.length();
      if (dist > 0.01) {
        _v2.divideScalar(dist);
        _v3.set(-_v2.z, 0, _v2.x);

        const desiredYaw = Math.atan2(-_v2.x, -_v2.z);
        let diffYaw = desiredYaw - f.yaw;
        while (diffYaw > Math.PI) diffYaw -= Math.PI * 2;
        while (diffYaw < -Math.PI) diffYaw += Math.PI * 2;
        f.yaw += diffYaw * Math.min(1, dt * 7.5);

        const spread = (f.isClone ? 1.8 : 1.0) * diff.aimSpread;
        const leadT = Math.min(0.45, dist / 60);
        const aimX = target.x + (target.curMoveX || 0) * leadT;
        const aimZ = target.z + (target.curMoveZ || 0) * leadT;
        _v4.set(
          aimX - f.x + (Math.random() - 0.5) * spread,
          (target.y + 1.3) - (f.y + 1.55),
          aimZ - f.z + (Math.random() - 0.5) * spread
        ).normalize();

        // Standard attacks & superpowers stay locked during the 5s Battle Royale sky drop!
        if (this.dropTimer <= 0) {
        if (dist < 48) {
          if (f.cds.primary <= 0 && Math.random() < (f.isRivalBoss ? diff.primaryChance * 1.15 : diff.primaryChance)) {
            this._tryPrimary(f, _v4);
          }
          if (f.cds.heavy <= 0 && dist < 36 && Math.random() < diff.heavyChance) {
            this._tryHeavy(f, _v4);
          }
        }
        if (dist < 16 && f.cds.ult <= 0 && Math.random() < diff.ultChance) {
          this._tryUlt(f);
        }
        if (needRetreat && f.cds.shield <= 0) {
          this._tryShield(f);
        }
        if (f.cds.dash <= 0 && (steer.state === 'evade' || Math.random() < diff.dashChance)) {
          _v3.multiplyScalar(Math.random() > 0.5 ? 1 : -1);
          this._tryDash(f, _v3);
        }

        // Signature Superpowers for ALL 9 fighters (Champions + all 6 Hybrid Creatures!)
        if (!f.isClone && dist < 44) {
          const sigList = SIGNATURE_POWERS[f.id] || [];
          for (let s = 0; s < sigList.length; s++) {
            const def = sigList[s];
            if (!def || def.passive) continue;
            if ((f.sigCds[def.id] || 0) > 0) continue;

            let trigger = false;
            if (f.id === 'empress') {
              if (def.id === 'dimension' && (needRetreat || steer.state === 'evade') && Math.random() < diff.sigChance * 2.4) trigger = true;
              else if (def.id === 'fly' && f.flyTimer <= 0 && dist > 10 && Math.random() < diff.sigChance * 1.2) trigger = true;
              else if (def.id === 'golems' && this.powers.golems.length < 4 && Math.random() < diff.sigChance * 1.6) trigger = true;
              else if (def.id === 'fireballs' && dist < 38 && Math.random() < diff.sigChance * 1.8) trigger = true;
            } else if (f.id === 'doom') {
              if (def.id === 'void' && needRetreat && Math.random() < diff.sigChance * 2.0) trigger = true;
              else if (def.id === 'infshield' && needRetreat && Math.random() < diff.sigChance * 2.2) trigger = true;
              else if (def.id === 'clone' && Math.random() < diff.sigChance * 1.1) trigger = true;
              else if (def.id === 'fireballs' && dist < 38 && Math.random() < diff.sigChance * 1.7) trigger = true;
              else if (def.id === 'swap' && dist > 18 && Math.random() < diff.sigChance * 0.9) trigger = true;
            } else if (f.id === 'iron_man') {
              if (def.id === 'unibeam' && dist < 40 && Math.random() < diff.sigChance * 1.8) trigger = true;
              else if (def.id === 'fly' && f.flyTimer <= 0 && dist > 11 && Math.random() < diff.sigChance * 1.2) trigger = true;
              else if (def.id === 'missiles' && dist < 36 && Math.random() < diff.sigChance * 1.7) trigger = true;
              else if (def.id === 'overdrive' && (needRetreat || f.shield < f.maxShield * 0.5) && Math.random() < diff.sigChance * 1.8) trigger = true;
              else if (def.id === 'nanoshield' && needRetreat && Math.random() < diff.sigChance * 2.2) trigger = true;
            } else {
              // Hybrid AI signature usage
              if ((def.id === 'ward' || def.id === 'aegis' || def.id === 'armor') && needRetreat && Math.random() < diff.sigChance * 2.1) trigger = true;
              else if ((def.id === 'slam' || def.id === 'erupt' || def.id === 'quake' || def.id === 'coil' || def.id === 'roar' || def.id === 'frost' || def.id === 'flare' || def.id === 'rune') && dist < 14 && Math.random() < diff.sigChance * 2.2) trigger = true;
              else if (Math.random() < diff.sigChance * 1.2) trigger = true;
            }

            if (trigger) {
              this._triggerSignaturePower(f, def, _v4);
              break; // cast at most one superpower per tick
            }
          }
        }
        } // end dropTimer unlock gate
      }
    }
  }

  _updateFighters(dt) {
    let aliveCount = 0;
    for (let i = 0; i < this.fighters.length; i++) {
      const f = this.fighters[i];
      if (!f.alive) continue;
      // Clones / summoned minions are NEVER counted as players in Battle Royale!
      if (!f.isClone && !f.teamOwner) aliveCount++;

      const cdRate = (this.selectedMode === 'practice' && this.practiceFastCd && f.isPlayer) ? dt * 4 : dt;
      f.cds.primary = Math.max(0, f.cds.primary - cdRate);
      f.cds.heavy = Math.max(0, f.cds.heavy - cdRate);
      f.cds.multi = Math.max(0, f.cds.multi - cdRate);
      f.cds.shield = Math.max(0, f.cds.shield - cdRate);
      f.cds.dash = Math.max(0, f.cds.dash - cdRate);
      f.cds.ult = Math.max(0, f.cds.ult - cdRate);

      f.shieldTimer = Math.max(0, f.shieldTimer - dt);
      f.infShieldTimer = Math.max(0, f.infShieldTimer - dt);
      f.flyTimer = Math.max(0, f.flyTimer - dt);
      if (f.dimensionTimer > 0) {
        f.dimensionTimer = Math.max(0, f.dimensionTimer - dt);
        // Entering or standing in an active enemy Void dome immediately breaks Mirror Dimension (with 0 damage)!
        if (f.dimensionTimer > 0 && this.powers.isInsideEnemyVoid(f)) {
          this._breakMirrorDimension(f);
        } else if (f.dimensionTimer <= 0 && f.dimCloaked) {
          this._setSpectralCloak(f, false);
        }
      }
      if (f.isPlayer && (f.dimensionTimer > 0) !== f.dimCloaked) {
        this._setSpectralCloak(f, f.dimensionTimer > 0);
      }
      f.invulnTimer = Math.max(0, f.invulnTimer - dt);
      f.powerTimer = Math.max(0, f.powerTimer - dt);
      f.dashTimer = Math.max(0, f.dashTimer - dt);
      f.hitFlash = Math.max(0, f.hitFlash - dt);
      f.recoil = Math.max(0, f.recoil - dt * 5);

      for (const sk of Object.keys(f.sigCds)) {
        f.sigCds[sk] = Math.max(0, f.sigCds[sk] - cdRate);
      }

      if (f.infShieldTimer > 0) {
        f.shield = f.maxShield;
      }

      if (f.despawnTimer > 0) {
        f.despawnTimer -= dt;
        if (f.despawnTimer <= 0) {
          this.fx.burst({ x: f.x, y: f.y + 1.2, z: f.z }, f.cfg.accent, 14, 10, 0.35);
          f.alive = false;
          this.physics.removeFighter(f);
          f.inst.root.visible = false;
          if (f.hpBarGroup) f.hpBarGroup.visible = false;
          continue;
        }
      }

      const hiddenFromPlayer = !f.isPlayer && f.dimensionTimer > 0;
      f.inst.shieldDome.visible = !hiddenFromPlayer && (f.shieldTimer > 0 || f.infShieldTimer > 0);
      if (f.inst.shieldDome.visible) {
        f.inst.shieldDome.rotation.y += dt * (f.infShieldTimer > 0 ? 1.4 : 0.85);
        const sUni = f.inst.shieldDome.material?.uniforms;
        if (sUni) {
          sUni.uTime.value = this.elapsed;
          sUni.uOvercharge.value = f.infShieldTimer > 0 ? 1.0 : 0.0;
        }
      }

      const damp = Math.pow(0.02, dt);
      f.vx *= damp;
      f.vz *= damp;

      // Ground friction / inertia smoothing (prevents robotic instant start/stop)
      const grounded = f.y <= 0.25 && f.flyTimer <= 0;
      const desiredSpdSq = f.moveX * f.moveX + f.moveZ * f.moveZ;
      const curSpdSq = f.curMoveX * f.curMoveX + f.curMoveZ * f.curMoveZ;
      const isAccelerating = desiredSpdSq > curSpdSq;
      const frictionRate = f.dashTimer > 0
        ? 22.0
        : (grounded ? (isAccelerating ? 12.5 : 8.5) : 4.2);
      const blend = 1 - Math.exp(-frictionRate * dt);

      // Detect sharp reversal / braking skid while running fast on ground
      f.skidCooldown = Math.max(0, f.skidCooldown - dt);
      if (grounded && f.skidCooldown <= 0 && curSpdSq > 42 && desiredSpdSq > 16) {
        const curSpd = Math.sqrt(curSpdSq);
        const desSpd = Math.sqrt(desiredSpdSq);
        const dot = (f.curMoveX * f.moveX + f.curMoveZ * f.moveZ) / (curSpd * desSpd);
        if (dot < -0.45) {
          f.skidCooldown = 0.28;
          this.fx.burst({ x: f.x, y: 0.14, z: f.z }, 0xcbd5e1, 5, 4.5, 0.26);
          if (f.isPlayer) sound.footstep(true);
        }
      }

      f.curMoveX += (f.moveX - f.curMoveX) * blend;
      f.curMoveZ += (f.moveZ - f.curMoveZ) * blend;

      const totalVx = f.curMoveX + f.vx;
      const totalVz = f.curMoveZ + f.vz;

      if (this.physics.ready) {
        let vy = this.physics.getFighterVelocityY(f);
        if (f.skyDropping) {
          vy = -9.6; // Controlled cinematic sky-drop landing right around the 5s unlock!
        } else if (f.flyTimer > 0) {
          // Royal Flight hovering control (Space / Jump = ascend, Ctrl / Down = descend)
          if (f.isPlayer && (this.keys['Space'] || this.mobile.jumpHeld)) vy = 9.5;
          else if (f.isPlayer && (this.keys['ControlLeft'] || this.keys['ControlRight'] || this.mobile.flyDown)) vy = -9.0;
          else vy = (6.2 - f.y) * 3.2;
        }
        this.physics.setFighterVelocity(f, totalVx, vy, totalVz);
      } else {
        f.x += totalVx * dt;
        f.z += totalVz * dt;
        if (f.skyDropping) {
          f.vy = -9.6;
        } else {
          f.vy -= 28 * dt;
        }
        f.y += f.vy * dt;
        if (f.y < 0) {
          f.y = 0;
          f.vy = 0;
        }
        const resolved = this.arena.resolveMovement(f.x, f.z, 0.9);
        f.x = resolved.x;
        f.z = resolved.z;
      }
    }

    // Step Jolt Physics EVERY frame right after setting velocities (eliminates frame-skip judder!)
    this.physics.step(dt);

    // Update camera & view frustum AFTER physics so camera & meshes share THIS frame's exact coordinates!
    this._updateCamera(dt);
    this.camera.updateMatrixWorld();
    _projScreenMatrix.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    _frustum.setFromProjectionMatrix(_projScreenMatrix);

    for (let i = 0; i < this.fighters.length; i++) {
      const f = this.fighters[i];
      if (!f.alive) continue;
      const grounded = f.y <= 0.25 && f.flyTimer <= 0;
      const hiddenFromPlayer = !f.isPlayer && f.dimensionTimer > 0;

      // Dramatic ground impact when a sky-dropping combatant touches down!
      if (f.skyDropping && f.y <= 0.45) {
        f.skyDropping = false;
        f.landSquash = 0.22;
        this.fx.shockwave({ x: f.x, y: 0.25, z: f.z }, f.cfg.accent, 6.2, 0.46);
        this.fx.burst({ x: f.x, y: 0.2, z: f.z }, 0xcbd5e1, 10, 9, 0.36);
        if (f.isPlayer) {
          sound.land();
          this.screenShake = Math.max(this.screenShake, 0.32);
        }
      }

      // Track airborne -> grounded landing impact for squash & dust
      const isAirborne = f.y > 0.35;
      if (f.wasAirborne && !isAirborne && f.flyTimer <= 0) {
        f.landSquash = 0.16;
        this.fx.burst({ x: f.x, y: 0.12, z: f.z }, 0xcbd5e1, 8, 6.2, 0.34);
        if (f.isPlayer) sound.land();
      }
      f.wasAirborne = isAirborne;
      f.landSquash *= Math.exp(-10.5 * dt);

      for (let j = 0; j < this.arena.loot.length; j++) {
        const item = this.arena.loot[j];
        if (!item.active) continue;
        const dx = item.x - f.x;
        const dz = item.z - f.z;
        if (dx * dx + dz * dz < 4.84) {
          item.active = false;
          item.mesh.visible = false;
          item.respawnTimer = 20;
          if (item.type === 'heal') {
            f.hp = Math.min(f.maxHp, f.hp + 50);
            if (f.isPlayer) this._spawnWorldDmgNum(f.x, f.y + 2.4, f.z, 50, 'heal');
          } else if (item.type === 'shield') {
            f.shield = Math.min(f.maxShield, f.shield + 55);
            if (f.isPlayer) this._spawnWorldDmgNum(f.x, f.y + 2.4, f.z, 55, 'shield');
          } else if (item.type === 'power') {
            f.powerTimer = 10;
            f.cds.ult = Math.max(0, f.cds.ult - 5);
          }
          _v1.set(item.x, 1.2, item.z);
          this.fx.burst(_v1, item.type === 'heal' ? 0x27f584 : (item.type === 'shield' ? 0x4cc9f0 : 0xffd166), 12, 8, 0.4);
          if (f.isPlayer) sound.pickup();
        }
      }

      if (this.arena.isInsideStorm(f.x, f.z)) {
        this._applyDamage(f, this.arena.storm.damagePerSec * dt, null, false, true);
        if (!f.alive) {
          if (!f.isClone && !f.teamOwner) aliveCount--;
          continue;
        }
      }

      // Elemental ground hazard pools (Molten Lava heat ticks & Electrified Crater jolts)
      if (f.y < 0.8 && (f.dimensionTimer || 0) <= 0) {
        const gHaz = this.arena.getGroundHazardAt(f.x, f.z);
        if (gHaz === 'lava' && f.id !== 'magma_titan') {
          this._applyDamage(f, 8.5 * dt, null, false, true);
        } else if (gHaz === 'lightning') {
          this._applyDamage(f, 5.5 * dt, null, false, true);
        }
      }

      f.inst.root.position.set(f.x, f.y, f.z);
      f.inst.root.rotation.y = f.yaw;
      this._updateFighterAffect(f, dt);

      // Frustum-cull off-screen enemies AND completely hide opponents inside Mirror Dimension!
      _cullSphere.center.set(f.x, f.y + 1.3, f.z);
      _cullSphere.radius = 2.6;
      const inView = !hiddenFromPlayer && (f.isPlayer || _frustum.intersectsSphere(_cullSphere));
      f.inst.root.visible = inView;
      if (f.hpBarGroup) f.hpBarGroup.visible = inView;

      if (inView) {
        const horizSpeed = Math.hypot(f.curMoveX, f.curMoveZ);
        const speedNorm = Math.min(1.6, horizSpeed / Math.max(1, f.cfg.moveSpeed));

        // Project horizontal velocity into fighter's local forward/right frame
        const sinY = Math.sin(f.yaw);
        const cosY = Math.cos(f.yaw);
        const localFwd = -(f.curMoveX * sinY + f.curMoveZ * cosY);
        const localRight = (f.curMoveX * cosY - f.curMoveZ * sinY);

        // Compute angular turn velocity for natural banking into turns
        let dYaw = f.yaw - f.prevYaw;
        while (dYaw > Math.PI) dYaw -= Math.PI * 2;
        while (dYaw < -Math.PI) dYaw += Math.PI * 2;
        f.prevYaw = f.yaw;
        const yawRate = THREE.MathUtils.clamp(dYaw / Math.max(0.008, dt), -6.5, 6.5);

        // Target lean: forward sprint pitch + lateral strafe/turn bank + recoil kick
        const flyTiltBonus = f.flyTimer > 0 ? 1.55 : 1.0;
        const targetTiltX = THREE.MathUtils.clamp((localFwd / 14) * 0.19 * flyTiltBonus, -0.22, 0.28) - f.recoil * 0.1;
        const targetTiltZ = THREE.MathUtils.clamp((-localRight / 14) * 0.17 * flyTiltBonus + yawRate * 0.026, -0.24, 0.24);
        const tiltBlend = 1 - Math.exp(-10.5 * dt);
        f.tiltX += (targetTiltX - f.tiltX) * tiltBlend;
        f.tiltZ += (targetTiltZ - f.tiltZ) * tiltBlend;

        // Footstep stride phase coupled to actual ground speed
        // Rigged GLB heroes (Doom & Empress Reign) already have baked skeletal stride bob/sway in Walk/Run!
        const hasRiggedClips = Boolean(f.inst.actions && f.inst.mixer);
        let strideBob = 0;
        let hipSwayTarget = 0;
        const isMovingGrounded = grounded && horizSpeed > 1.35;
        if (isMovingGrounded) {
          f.stepPhase += dt * (4.2 + speedNorm * 6.8);
          const s = Math.sin(f.stepPhase);
          if (!hasRiggedClips) {
            strideBob = Math.abs(s) * 0.068 * Math.min(1.1, speedNorm);
            hipSwayTarget = Math.cos(f.stepPhase) * 0.065 * Math.min(1.1, speedNorm);
          }

          // Trigger alternating left/right footstep dust & subtle thud at each footplant
          const sign = s >= 0 ? 1 : -1;
          if (sign !== f.lastStepSign) {
            f.lastStepSign = sign;
            const footSide = sign * 0.34;
            const fx = f.x + cosY * footSide;
            const fz = f.z - sinY * footSide;
            this.fx.burst({ x: fx, y: 0.08, z: fz }, 0xcbd5e1, f.isPlayer ? 4 : 2, 2.6 + speedNorm * 1.4, 0.22);
            if (f.isPlayer) sound.footstep(f.id === 'doom');
            if (!hasRiggedClips) {
              f.landSquash = Math.max(f.landSquash, 0.032 * Math.min(1.0, speedNorm));
            }
          }
        } else if (!hasRiggedClips) {
          strideBob = (Math.sin(this.elapsed * 3.8 + f.x * 0.2) * 0.5 + 0.5) * 0.022;
        }
        f.hipSway += (hipSwayTarget - f.hipSway) * (1 - Math.exp(-12 * dt));

        // Multi-clip Blender Animation State Machine (Idle / Walk / Run / Jump / Fly_Hover / Attack_*)
        if (f.inst.actions && f.inst.mixer) {
          if (f.inst.actionLockTimer > 0) {
            f.inst.actionLockTimer = Math.max(0, f.inst.actionLockTimer - dt);
          } else {
            let targetClip = 'Idle';
            let targetSpd = 1.0;
            if (f.flyTimer > 0 && f.inst.actions.Fly_Hover) {
              targetClip = 'Fly_Hover';
              targetSpd = 1.05;
            } else if (f.y > 0.42 && f.inst.actions.Jump) {
              targetClip = 'Jump';
              targetSpd = 1.0;
            } else if (f.dashTimer > 0 || horizSpeed >= 8.2) {
              targetClip = f.inst.actions.Run ? 'Run' : 'Walk';
              targetSpd = f.dashTimer > 0 ? 1.45 : Math.max(0.85, Math.min(1.42, speedNorm * 1.15));
            } else if (horizSpeed >= 1.15) {
              targetClip = f.inst.actions.Walk ? 'Walk' : 'Idle';
              targetSpd = Math.max(0.75, Math.min(1.35, horizSpeed / 6.2));
            }
            this.chars.playAnim(f.inst, targetClip, { loop: true, fade: 0.16, speed: targetSpd });
          }
          f.inst.mixer.update(dt);
        } else if (f.inst.mixer) {
          f.inst.mixer.update(dt);
        }
        if (f.inst.animate) f.inst.animate(this.elapsed, i * 1.15);
        if (f.inst.clothRig) {
          f.inst.clothRig.update(dt, f.x, f.y, f.z, f.yaw, horizSpeed, f.flyTimer > 0 || f.y > 0.35, this.elapsed);
        }

        // Kinetic multi-phase combat animation offsets (stronger on non-rigged Sculta models!)
        let atkPitch = 0, atkYaw = 0, atkRoll = 0, atkZ = 0, atkY = 0, atkScaleXZ = 0, atkScaleY = 0;
        const animScale = hasRiggedClips ? 0.35 : 1.0;
        if (f.atkKind) {
          f.atkT = (f.atkT || 0) + dt;
          const p = Math.min(1, f.atkT / Math.max(0.05, f.atkDur || 0.28));
          if (p >= 1) {
            f.atkKind = '';
          } else {
            const pulse = Math.sin(p * Math.PI);
            if (f.atkKind === 'primary') {
              const snap = p < 0.25 ? (1 - Math.pow(1 - p / 0.25, 3)) : Math.pow(1 - (p - 0.25) / 0.75, 1.8);
              atkPitch = 0.16 * snap * animScale;
              atkYaw = (f.atkSide || 1) * 0.28 * snap * animScale;
              atkZ = -0.22 * snap * animScale;
            } else if (f.atkKind === 'heavy' || f.atkKind === 'unibeam') {
              if (p < 0.22) {
                const c = Math.sin((p / 0.22) * Math.PI * 0.5);
                atkPitch = -0.24 * c * animScale;
                atkZ = 0.16 * c * animScale;
                atkScaleY = -0.07 * c * animScale;
                atkScaleXZ = 0.05 * c * animScale;
              } else {
                const b = Math.sin(((p - 0.22) / 0.78) * Math.PI);
                atkPitch = (f.atkKind === 'unibeam' ? 0.32 : 0.28) * b * animScale;
                atkZ = -0.40 * b * animScale;
                atkScaleXZ = 0.08 * b * animScale;
                atkScaleY = 0.06 * b * animScale;
              }
            } else if (f.atkKind === 'slam') {
              if (p < 0.36) {
                const l = Math.sin((p / 0.36) * Math.PI * 0.5);
                atkY = 0.62 * l * animScale;
                atkPitch = -0.28 * l * animScale;
                atkScaleXZ = 0.08 * l * animScale;
              } else {
                const d = Math.sin(((p - 0.36) / 0.64) * Math.PI);
                atkY = -0.10 * d * animScale;
                atkPitch = 0.42 * d * animScale;
                atkZ = -0.34 * d * animScale;
                atkScaleXZ = 0.14 * d * animScale;
              }
            } else if (f.atkKind === 'slash') {
              const sw = pulse;
              atkYaw = (f.atkSide || 1) * (0.65 - p * 1.30) * sw * animScale;
              atkZ = -0.36 * sw * animScale;
              atkPitch = 0.24 * sw * animScale;
              atkRoll = (f.atkSide || 1) * 0.20 * sw * animScale;
            } else if (f.atkKind === 'pounce') {
              if (p < 0.22) {
                const c = Math.sin((p / 0.22) * Math.PI * 0.5);
                atkPitch = -0.18 * c * animScale;
                atkZ = 0.20 * c * animScale;
                atkY = -0.08 * c * animScale;
              } else {
                const lg = Math.sin(((p - 0.22) / 0.78) * Math.PI);
                atkPitch = 0.36 * lg * animScale;
                atkZ = -0.52 * lg * animScale;
                atkY = 0.28 * lg * animScale;
              }
            } else if (f.atkKind === 'multi') {
              atkYaw = Math.sin(p * Math.PI * 2) * 0.38 * animScale;
              atkY = pulse * 0.14 * animScale;
              atkPitch = 0.12 * pulse * animScale;
            } else if (f.atkKind === 'ult') {
              atkY = pulse * 0.68 * animScale;
              atkPitch = -0.26 * pulse * animScale;
              atkScaleXZ = 0.12 * pulse * animScale;
              atkScaleY = 0.12 * pulse * animScale;
            } else {
              atkY = pulse * 0.22 * animScale;
              atkScaleXZ = 0.05 * pulse * animScale;
            }
          }
        }
        // Layered directional hit reaction (block brace / light flinch / heavy stagger!)
        f.hitStagger = Math.max(0, (f.hitStagger || 0) - dt * 4.5);
        if (f.hitKind) {
          f.hitT = (f.hitT || 0) + dt;
          const hp = Math.min(1, f.hitT / Math.max(0.05, f.hitDur || 0.26));
          if (hp >= 1) {
            f.hitKind = '';
          } else {
            const hsnap = hp < 0.18 ? (1 - Math.pow(1 - hp / 0.18, 3)) : Math.pow(1 - (hp - 0.18) / 0.82, 1.8);
            if (f.hitKind === 'block') {
              atkPitch -= 0.14 * hsnap * animScale;
              atkZ += 0.12 * hsnap * animScale;
              atkScaleXZ += 0.06 * hsnap * animScale;
            } else if (f.hitKind === 'heavy') {
              atkPitch -= 0.42 * hsnap * animScale;
              atkRoll += Math.sin(this.elapsed * 42) * 0.22 * hsnap * animScale;
              atkZ += 0.34 * hsnap * animScale;
              atkScaleY -= 0.12 * hsnap * animScale;
              atkScaleXZ += 0.10 * hsnap * animScale;
            } else {
              atkPitch -= 0.22 * hsnap * animScale;
              atkRoll += Math.sin(this.elapsed * 34) * 0.12 * hsnap * animScale;
              atkZ += 0.16 * hsnap * animScale;
              atkScaleY -= 0.06 * hsnap * animScale;
            }
          }
        } else if (f.hitStagger > 0.01) {
          atkPitch -= f.hitStagger * 0.22 * animScale;
          atkRoll += Math.sin(this.elapsed * 38) * f.hitStagger * 0.12 * animScale;
        }
        // Charge-up coil squash while player holds LMB/RMB charge
        const isCharging = f.isPlayer && Boolean(this.chargeType);
        f.chargeCoil = THREE.MathUtils.lerp(f.chargeCoil || 0, isCharging ? 1 : 0, Math.min(1, dt * 10));
        if (f.chargeCoil > 0.01) {
          atkPitch -= f.chargeCoil * 0.12 * animScale;
          atkScaleY -= f.chargeCoil * 0.06 * animScale;
          atkScaleXZ += f.chargeCoil * 0.05 * animScale;
        }

        // Iron Man glowing thruster jet cones (Flight, Dash, Sky-Drop, or Ult!)
        if (f.inst.thrusterNodes || f.inst.thrusters) {
          const thrOn = f.flyTimer > 0 || f.dashTimer > 0 || f.skyDropping || (f.atkKind === 'ult' && (f.atkT || 0) < (f.atkDur || 0.85) * 0.7);
          const flick = 0.82 + Math.sin(this.elapsed * 52 + i) * 0.22 + (f.dashTimer > 0 ? 0.55 : 0);
          if (f.inst.thrusterNodes) {
            for (let t = 0; t < f.inst.thrusterNodes.length; t++) {
              const tn = f.inst.thrusterNodes[t];
              tn.visible = thrOn;
              if (thrOn) tn.scale.set(1, flick, 1);
            }
          } else {
            f.inst.thrusters.visible = thrOn;
            if (thrOn) f.inst.thrusters.scale.set(1, flick, 1);
          }
        }

        f.inst.model.position.y = (f.inst.baseY || 0) + strideBob + atkY;
        f.inst.model.position.z = atkZ;
        f.inst.model.rotation.x = -f.tiltX - atkPitch;
        f.inst.model.rotation.z = f.tiltZ + atkRoll;
        f.inst.model.rotation.y = f.hipSway + atkYaw;

        // Subtle landing / footplant / attack squash-and-stretch preserving template scale
        const sy = 1 - f.landSquash + atkScaleY;
        const sxz = 1 + f.landSquash * 0.5 + atkScaleXZ;
        f.inst.model.scale.set(f.baseScale.x * sxz, f.baseScale.y * sy, f.baseScale.z * sxz);
      }

      // State-driven emissive update on flat materials[] (zero per-frame .traverse()!)
      const nextState = f.hitFlash > 0 ? 2 : (f.powerTimer > 0 ? 1 : 0);
      if (nextState !== f.emissiveState) {
        f.emissiveState = nextState;
        const mats = f.inst.materials;
        for (let mIdx = 0; mIdx < mats.length; mIdx++) {
          const m = mats[mIdx];
          if (m.emissiveIntensity === undefined) continue;
          const base = m.userData.baseEmissiveIntensity ?? 0;
          if (nextState === 2) {
            m.emissive.setHex(0xffffff);
            m.emissiveIntensity = Math.max(base, 0.95);
          } else if (nextState === 1) {
            m.emissive.setHex(f.cfg.accent);
            m.emissiveIntensity = Math.max(base, 0.35);
          } else {
            if (m.userData.baseEmissiveHex !== undefined) {
              m.emissive.setHex(m.userData.baseEmissiveHex);
            }
            m.emissiveIntensity = base;
          }
        }
      }

      if (f.hpBarGroup && f.hpBarGroup.visible) {
        f.hpBarGroup.position.set(f.x, f.y + 3.05, f.z);
        f.hpBarGroup.lookAt(this.camera.position);
        const pct = Math.max(0.001, f.hp / f.maxHp);
        f.hpFillMesh.scale.x = pct;
        f.hpFillMesh.position.x = -(1 - pct) * 0.89;
      }
    }
    return aliveCount;
  }

  _updateProjectiles(dt) {
    if (this._activeProjCount === 0) {
      this._projLight.intensity = 0;
      return;
    }

    let bestLightProj = null;
    let matrixDirty = false;

    for (let i = 0; i < MAX_PROJECTILES; i++) {
      const p = this.projectilePool[i];
      if (!p.active) continue;

      p.life -= dt;
      const prevX = p.pos.x;
      const prevY = p.pos.y;
      const prevZ = p.pos.z;

      // Gentle soft-homing on player fireballs so fast strafing reversals don't dodge every shot
      if (p.owner && p.owner.isPlayer && !p.splash) {
        const speed = p.vel.length();
        let bestDist = 30;
        let tx = 0, ty = 0, tz = 0, hasHoming = false;
        for (let j = 0; j < this.fighters.length; j++) {
          const f = this.fighters[j];
          if (!f.alive || f === p.owner || (p.owner && f.teamOwner === p.owner) || (p.owner && p.owner.teamOwner === f)) continue;
          // Projectiles pass cleanly through Empress Reign while in Mirror Dimension!
          if ((f.dimensionTimer || 0) > 0) continue;
          const dx = f.x - p.pos.x;
          const dy = (f.y + 1.35) - p.pos.y;
          const dz = f.z - p.pos.z;
          const d = Math.hypot(dx, dy, dz);
          if (d < bestDist && d > 0.2) {
            const dot = (dx * p.dir.x + dy * p.dir.y + dz * p.dir.z) / d;
            if (dot > 0.68) {
              bestDist = d;
              tx = dx / d; ty = dy / d; tz = dz / d;
              hasHoming = true;
            }
          }
        }
        if (hasHoming) {
          const steer = Math.min(1, dt * 6.5);
          p.dir.x += (tx - p.dir.x) * steer;
          p.dir.y += (ty - p.dir.y) * steer;
          p.dir.z += (tz - p.dir.z) * steer;
          p.dir.normalize();
          p.vel.copy(p.dir).multiplyScalar(speed);
        }
      }

      p.pos.addScaledVector(p.vel, dt);

      // 1. Add Spin (GPU-instanced matrix rotation)
      const spinMult = p.heavy ? 18 : 13;
      p.rx += dt * spinMult;
      p.ry += dt * (spinMult * 1.25);
      p.rz += dt * (spinMult * 0.6);
      p.rrx += dt * 22;
      p.rrz -= dt * 16;

      // Frustum culling test with generous margin for glow halo & spinning ring
      _cullSphere.center.copy(p.pos);
      _cullSphere.radius = p.radius * 3.0 + 0.8;
      const inView = _frustum.intersectsSphere(_cullSphere);

      // 2. Track single best visible dynamic light target (prefers heavy/charged fireball)
      if (inView && (!bestLightProj || (p.heavy && !bestLightProj.heavy))) {
        bestLightProj = p;
      }

      // 3. Stage 3 Trail: Torn plasma wake + throttled character-diverse Effekseer trail!
      if (inView) {
        p.trailAccum += dt;
        const trailInterval = p.heavy ? 0.02 : 0.034;
        if (p.trailAccum >= trailInterval) {
          p.trailAccum = 0;
          p.trailStep = (p.trailStep || 0) + 1;
          this.fx.tornTrail(p.pos, p.dir, p.color, p.radius, p.heavy ? 2 : 1);
          if ((p.trailStep % (p.heavy ? 3 : 5)) === 0) {
            const prof = getPlasmaProfile(p.charId);
            this.effekseer.play(prof.trailEfk, p.pos.x, p.pos.y, p.pos.z, p.heavy ? 0.72 : 0.45, { dir: p.dir, color: p.color });
          }
        }
      }

      let remove = p.life <= 0 || p.pos.y < 0;
      let detonated = false;

      // Block enemy projectiles hitting Doom's Null-Void Dome!
      if (!remove && this.powers.projectileBlockedByVoid(p)) {
        remove = true;
        detonated = true;
        this.fx.whiteFlash(p.pos, 1.8, 0x27f584, 0.08);
        this.fx.burst(p.pos, 0x27f584, 8, 9, 0.25);
      }

      const hitObs = !remove ? this.arena.findHitObstacle(prevX, prevY, prevZ, p.pos.x, p.pos.y, p.pos.z) : null;
      if (hitObs) {
        remove = true;
        detonated = true;
        p.hitObs = hitObs;
        this._detonateProjectile(p);
      }

      if (!remove) {
        const isPlayerShot = p.owner && p.owner.isPlayer;
        const pad = isPlayerShot ? 1.75 : 1.15;
        const hitR2 = (pad + p.radius) * (pad + p.radius);
        const hitY = (isPlayerShot ? 2.25 : 1.85) + p.radius;
        for (let j = 0; j < this.fighters.length; j++) {
          const f = this.fighters[j];
          if (!f.alive || f === p.owner || (p.owner && f.teamOwner === p.owner) || (p.owner && p.owner.teamOwner === f)) continue;
          // Projectiles pass cleanly through Empress Reign while in Mirror Dimension!
          if ((f.dimensionTimer || 0) > 0) continue;
          const dx = f.x - p.pos.x;
          const dz = f.z - p.pos.z;
          const dy = (f.y + 1.35) - p.pos.y;
          if (dx * dx + dz * dz < hitR2 && Math.abs(dy) < hitY) {
            remove = true;
            detonated = true;
            this._applyDamage(f, p.damage, p.owner, p.heavy, false, { x: p.dir.x, y: p.dir.y, z: p.dir.z }, p.heavy);
            this._applyPlasmaAffect(f, getPlasmaProfile(p.charId), p.owner, p.pos);
            this._detonateProjectile(p);
            break;
          }
        }
      }

      // Allow projectiles to hit enemy Stone Monsters (Golems) & instanced Doom Clones!
      if (!remove && this.powers.golems.length > 0) {
        for (let j = 0; j < this.powers.golems.length; j++) {
          const g = this.powers.golems[j];
          if (p.owner === g.owner || (p.owner && p.owner.teamOwner === g.owner)) continue;
          const dx = g.x - p.pos.x;
          const dz = g.z - p.pos.z;
          const dy = 1.65 - p.pos.y;
          if (dx * dx + dz * dz < (1.35 + p.radius) ** 2 && Math.abs(dy) < 2.2 + p.radius) {
            remove = true;
            detonated = true;
            g.hp -= p.damage;
            this._detonateProjectile(p);
            break;
          }
        }
      }
      if (!remove && this.powers.clones.length > 0) {
        for (let j = 0; j < this.powers.clones.length; j++) {
          const c = this.powers.clones[j];
          if (p.owner === c.owner || (p.owner && p.owner.teamOwner === c.owner)) continue;
          const dx = c.x - p.pos.x;
          const dz = c.z - p.pos.z;
          const dy = 1.35 - p.pos.y;
          if (dx * dx + dz * dz < (1.2 + p.radius) ** 2 && Math.abs(dy) < 1.9 + p.radius) {
            remove = true;
            detonated = true;
            c.hp -= p.damage;
            this._detonateProjectile(p);
            break;
          }
        }
      }

      if (!remove && this.practiceTargets.length > 0) {
        const hitR2 = (1.1 + p.radius) * (1.1 + p.radius);
        const hitY = 1.9 + p.radius;
        for (let j = 0; j < this.practiceTargets.length; j++) {
          const t = this.practiceTargets[j];
          const dx = t.x - p.pos.x;
          const dz = t.z - p.pos.z;
          const dy = 1.6 - p.pos.y;
          if (dx * dx + dz * dz < hitR2 && Math.abs(dy) < hitY) {
            remove = true;
            detonated = true;
            this._hitPracticeTarget(t, p.damage, p.heavy);
            this._detonateProjectile(p);
            break;
          }
        }
      }

      if (remove) {
        if (!detonated && p.pos.y < 0.2 && p.life > 0) {
          this._detonateProjectile(p);
        }
        p.active = false;
        p.culled = false;
        this._activeProjCount--;
        this._hideProjectileInstance(p);
        matrixDirty = true;
        continue;
      }

      // Skip GPU matrix writes for frustum-culled off-screen fireballs
      if (!inView) {
        if (!p.culled) {
          p.culled = true;
          this._hideProjectileInstance(p);
          matrixDirty = true;
        }
        continue;
      }
      p.culled = false;
      matrixDirty = true;

      // Orient directional 3D Plasma Bolt / Singularity / Beam Lance along flight vector p.dir!
      _pQuat.setFromUnitVectors(_zFwd, p.dir);
      const bs = p.boltScale || [1, 1, 1.8];
      _pScale.set(p.radius * bs[0], p.radius * bs[1], p.radius * bs[2]);
      _pMat.compose(p.pos, _pQuat, _pScale);
      if (p.heavy) {
        this._projHeavyInst.setMatrixAt(i, _pMat);
      } else {
        this._projCoreInst.setMatrixAt(i, _pMat);
      }

      this._projHaloInst.setMatrixAt(i, _pMat);

      _pEuler.set(p.rrx, p.ry * 0.5, p.rrz);
      _pSpinQuat.setFromEuler(_pEuler);
      _pQuat.multiply(_pSpinQuat);
      _pScale.setScalar(p.radius * (p.ringScale || 1.2));
      _pMat.compose(p.pos, _pQuat, _pScale);
      this._projRingInst.setMatrixAt(i, _pMat);

      // Cheap fake dynamic floor illumination via instanced ground glow disc
      const glowScale = (p.heavy ? 1.55 : 0.95) * Math.max(0.35, 1 - p.pos.y * 0.08);
      _pPos.set(p.pos.x, 0.1, p.pos.z);
      _pScale.setScalar(glowScale);
      _pMat.compose(_pPos, _pFlatQuat, _pScale);
      this._projGroundGlowInst.setMatrixAt(i, _pMat);
    }

    if (QUALITY.enablePointLights && bestLightProj) {
      this._projLight.position.copy(bestLightProj.pos);
      this._projLight.color.setHex(bestLightProj.color);
      this._projLight.intensity = bestLightProj.heavy ? 20 : 10;
    } else {
      this._projLight.intensity = 0;
    }

    if (matrixDirty || this._projColorDirty) {
      this._flushProjectileMatrices();
    }
  }

  _detonateProjectile(p) {
    const prof = getPlasmaProfile(p.charId);
    // Stage 5 Blast: character-diverse Effekseer impact explosion + 3D expanding flash sphere + floor crater!
    _cullSphere.center.copy(p.pos);
    _cullSphere.radius = Math.max(4, p.splash + 2);
    if (_frustum.intersectsSphere(_cullSphere)) {
      this.effekseer.play(p.heavy || p.splash > 0 ? prof.blastEfk : 'hit_flash', p.pos.x, p.pos.y, p.pos.z, p.heavy ? 1.45 : 0.85, { color: p.color });
      this.fx.whiteFlash(p.pos, p.heavy ? 3.8 : 1.9, p.color, p.heavy ? 0.16 : 0.09);
      this.fx.burstAllWays(p.pos, p.color, p.heavy ? 20 : 11, p.heavy ? 18 : 11, p.heavy ? 0.48 : 0.32);
      if (p.heavy || p.splash > 0 || p.pos.y < 0.6) {
        const craterSize = Math.max(3.8, (p.splash || 4.2) * 1.15);
        this.fx.breakFloor(p.pos.x, p.pos.z, craterSize, p.heavy ? 8 : 4);
      }
    }
    if (p.heavy || p.splash > 0 || p.hitObs) {
      this.arena.applyAttackImpact(p.hitObs || null, p.pos, p.dir, p.damage, p.splash || 0, prof.archetype, p.heavy, this.physics, this.fx);
      p.hitObs = null;
    }
    if (p.heavy || p.splash > 0) {
      const blastR = Math.max(6.5, (p.splash || 5) * 1.6);
      this.physics.applyExplosionImpulse(p.pos.x, p.pos.y, p.pos.z, blastR, p.heavy ? 640 : 280, 0.55);
    }
    if (p.splash > 0) {
      this._splashDamage(p, prof);
    }
  }

  _splashDamage(p, prof = null) {
    const pf = prof || getPlasmaProfile(p.charId);
    this.fx.shockwave(p.pos, p.color, p.splash, 0.42);
    sound.explosion();
    for (let i = 0; i < this.fighters.length; i++) {
      const f = this.fighters[i];
      if (!f.alive || f === p.owner) continue;
      const d = Math.hypot(f.x - p.pos.x, f.z - p.pos.z);
      if (d <= p.splash) {
        const sd = Math.max(0.1, d);
        this._applyDamage(f, p.damage * 0.55 * (1 - d / p.splash), p.owner, false, false, { x: (f.x - p.pos.x) / sd, y: 0.2, z: (f.z - p.pos.z) / sd }, p.heavy);
        this._applyPlasmaAffect(f, pf, p.owner, p.pos);
        if (pf.archetype === 'spatial') {
          f.vx -= ((f.x - p.pos.x) / sd) * 12;
          f.vz -= ((f.z - p.pos.z) / sd) * 12;
        }
      }
    }
    for (let i = 0; i < this.powers.golems.length; i++) {
      const g = this.powers.golems[i];
      if (g.owner === p.owner || (p.owner && p.owner.teamOwner === g.owner)) continue;
      const d = Math.hypot(g.x - p.pos.x, g.z - p.pos.z);
      if (d <= p.splash) g.hp -= p.damage * 0.55 * (1 - d / p.splash);
    }
    for (let i = 0; i < this.powers.clones.length; i++) {
      const c = this.powers.clones[i];
      if (c.owner === p.owner || (p.owner && p.owner.teamOwner === c.owner)) continue;
      const d = Math.hypot(c.x - p.pos.x, c.z - p.pos.z);
      if (d <= p.splash) c.hp -= p.damage * 0.55 * (1 - d / p.splash);
    }
    for (let i = 0; i < this.practiceTargets.length; i++) {
      const t = this.practiceTargets[i];
      const d = Math.hypot(t.x - p.pos.x, t.z - p.pos.z);
      if (d <= p.splash) {
        this._hitPracticeTarget(t, p.damage * 0.55 * (1 - d / p.splash), false);
      }
    }
  }

  _getAffectSpeedMult(f) {
    if (!f || (f.affectTimer || 0) <= 0) return 1.0;
    if (f.affectType === 'cryo') return 0.66;
    if (f.affectType === 'siege') return 0.72;
    if (f.affectType === 'lightning') return 0.78;
    if (f.affectType === 'spatial') return 0.84;
    return 1.0;
  }

  // Stage 4 Affect: On-hit elemental status + Effekseer aura + Chain Lightning / Spatial Warp / DoTs!
  _applyPlasmaAffect(victim, prof, attacker, hitPos) {
    if (!victim || !victim.alive || (victim.dimensionTimer || 0) > 0 || (victim.infShieldTimer || 0) > 0) return;
    victim.affectType = prof.archetype;
    victim.affectColor = prof.color;
    victim.affectEfk = prof.affectEfk;
    victim.affectTimer = prof.affectDur || 2.0;
    victim.affectTick = 0;
    victim.affectAttacker = attacker;
    victim.affectOriginX = hitPos.x;
    victim.affectOriginZ = hitPos.z;

    // Empress Reign Lightning Plasma Chain-Arc jump to nearby enemy within 6.2m!
    if (prof.archetype === 'lightning' && attacker) {
      for (let i = 0; i < this.fighters.length; i++) {
        const o = this.fighters[i];
        if (!o.alive || o === victim || o === attacker || o.teamOwner === attacker || (o.dimensionTimer || 0) > 0) continue;
        const d = Math.hypot(o.x - victim.x, o.z - victim.z);
        if (d <= 6.2 && d > 0.2) {
          _v1.set(victim.x, victim.y + 1.35, victim.z);
          _v2.set(o.x - victim.x, (o.y + 1.35) - (victim.y + 1.35), o.z - victim.z).normalize();
          this.fx.plasmaBeam(_v1, _v2, d, prof.color, 0.35, 0.2);
          this.effekseer.play(prof.affectEfk, o.x, o.y + 1.35, o.z, 0.75, { color: prof.color });
          this._applyDamage(o, 7.5, attacker, false, false, _v2, false);
          break;
        }
      }
    }
  }

  _updateFighterAffect(f, dt) {
    if (!f.affectTimer || f.affectTimer <= 0) return;
    if (!f.alive || (f.dimensionTimer || 0) > 0) {
      f.affectTimer = 0;
      return;
    }
    f.affectTimer = Math.max(0, f.affectTimer - dt);

    // Doctor Doom Spatial Rift Gravity Warp inward pull + shield destabilization
    if (f.affectType === 'spatial') {
      const dx = (f.affectOriginX || f.x) - f.x;
      const dz = (f.affectOriginZ || f.z) - f.z;
      const pd = Math.hypot(dx, dz);
      if (pd > 0.3 && pd < 8.5) {
        f.vx += (dx / pd) * 9.5 * dt;
        f.vz += (dz / pd) * 9.5 * dt;
      }
      if (f.shield > 0) f.shield = Math.max(0, f.shield - 4.5 * dt);
    }

    f.affectTick = (f.affectTick || 0) + dt;
    if (f.affectTick >= 0.48) {
      f.affectTick = 0;
      this.effekseer.play(f.affectEfk || 'plasma_affect_pulse', f.x, f.y + 1.25, f.z, 0.72, { color: f.affectColor || 0x27f584 });
      if (f.affectType === 'plasma_beam') this._applyDamage(f, 3.6, f.affectAttacker, false, true);
      else if (f.affectType === 'venom') this._applyDamage(f, 3.4, f.affectAttacker, false, true);
      else if (f.affectType === 'magma') this._applyDamage(f, 4.0, f.affectAttacker, false, true);
      else if (f.affectType === 'lightning') this._applyDamage(f, 2.8, f.affectAttacker, false, true);
    }

    if (f.affectTimer <= 0 && f.affectType === 'rune') {
      this.effekseer.play('slam_burst', f.x, f.y + 1.2, f.z, 0.85, { color: f.affectColor || 0xf43f5e });
      this._applyDamage(f, 9.5, f.affectAttacker, false, false);
    }
  }

  _updateCamera(dt) {
    if (this.state === 'title' || this.state === 'loading') {
      const a = this.elapsed * 0.24;
      const dist = 7.4;
      this.camera.position.set(Math.sin(a) * dist, 2.75 + Math.sin(this.elapsed * 0.5) * 0.25, Math.cos(a) * dist);
      this.camera.lookAt(0, 1.35, 0);
      this.showcaseModels?.forEach((m, idx) => {
        if (m.mixer) m.mixer.update(dt);
        m.model.position.y = (m.baseY || 0) + (Math.sin(this.elapsed * 2.2 + idx * Math.PI) * 0.5 + 0.5) * 0.025;
      });
      return;
    }

    if (!this.player) return;
    const rawY = this.player.y + 2.05;
    if (!this._camFollowReady || this._camFollow.distanceToSquared(_v1.set(this.player.x, rawY, this.player.z)) > 324) {
      this._camFollow.set(this.player.x, rawY, this.player.z);
      this._camFollowReady = true;
    } else {
      const xzBlend = 1 - Math.exp(-28 * dt);
      const yBlend = 1 - Math.exp(-16 * dt);
      this._camFollow.x += (this.player.x - this._camFollow.x) * xzBlend;
      this._camFollow.z += (this.player.z - this._camFollow.z) * xzBlend;
      this._camFollow.y += (rawY - this._camFollow.y) * yBlend;
    }
    _camTarget.copy(this._camFollow);

    const camDist = 8.4;
    const cosP = Math.cos(this.camPitch);
    const sinP = Math.sin(this.camPitch);

    _camRight.set(Math.cos(this.camYaw), 0, -Math.sin(this.camYaw));
    _camOffset.set(
      Math.sin(this.camYaw) * cosP * camDist,
      sinP * camDist + 0.65,
      Math.cos(this.camYaw) * cosP * camDist
    ).addScaledVector(_camRight, 0.9);

    // Compute BOTH camera position and lookAt from the SAME damped _camTarget -> ZERO relative oscillation while running!
    _camDesired.copy(_camTarget).add(_camOffset);
    if (this.screenShake > 0.001) {
      _camDesired.x += (Math.random() - 0.5) * this.screenShake;
      _camDesired.y += (Math.random() - 0.5) * this.screenShake;
      this.screenShake = Math.max(0, this.screenShake - dt * 1.9);
    }

    this.camera.position.copy(_camDesired);
    _camFwd.set(-Math.sin(this.camYaw), -sinP * 0.72 + 0.07, -Math.cos(this.camYaw)).normalize();
    _camLook.copy(_camTarget).addScaledVector(_camFwd, 18).addScaledVector(_camRight, 0.75);
    this.camera.lookAt(_camLook);

    // Dynamic camera FOV punch (Dash, Flight, Unibeam/Heavy/Ult, Charge focus pull!)
    this._fovPunch = Math.max(0, (this._fovPunch || 0) - dt * 16);
    let targetFov = 70 + this._fovPunch;
    if (this.player.dashTimer > 0) targetFov += 6;
    if (this.player.flyTimer > 0) targetFov += 4;
    if (this.chargeType) targetFov -= 4;
    const fovDiff = targetFov - this.camera.fov;
    if (Math.abs(fovDiff) > 0.02) {
      this.camera.fov += fovDiff * Math.min(1, dt * 10);
      this.camera.updateProjectionMatrix();
    }
  }

  _loop() {
    requestAnimationFrame(() => this._loop());
    if (this._paused) return;

    const now = performance.now();
    const dt = Math.min(0.05, (now - this._lastTime) / 1000);
    this._lastTime = now;
    this.elapsed += dt;
    this._frameCounter++;

    const isPlaying = this.state === 'playing';
    if (isPlaying) {
      this.matchTime += dt;
      // 5-second Battle Royale sky-drop weapon & power unlock countdown
      if (this.dropTimer > 0) {
        this.dropTimer = Math.max(0, this.dropTimer - dt);
        const sec = Math.ceil(this.dropTimer);
        if (sec !== this._lastDropSec && sec > 0) {
          this._lastDropSec = sec;
          if (this._dropSecEl) this._dropSecEl.textContent = String(sec);
          sound.hit(false);
        }
        if (this.dropTimer <= 0) {
          this._dropEl?.classList.add('hidden');
          sound.pickup();
          this.ui.showBanner('ARENA LIVE — WEAPONS & POWERS UNLOCKED!', 1600);
        }
      }
      // Adaptive dynamic resolution scaler keeps mobile controls smooth under heavy load
      if (QUALITY.adaptiveScale) {
        this._fpsAccum += dt;
        this._fpsFrames++;
        if (this._fpsAccum >= 1.2) {
          const avgFps = this._fpsFrames / this._fpsAccum;
          this._fpsAccum = 0;
          this._fpsFrames = 0;
          if (avgFps < 28 && this._currentPixelRatio > QUALITY.minPixelRatio + 0.01) {
            this._currentPixelRatio = Math.max(QUALITY.minPixelRatio, +(this._currentPixelRatio - 0.12).toFixed(2));
            this.renderer.setPixelRatio(this._currentPixelRatio);
            this.renderer.setSize(window.innerWidth, window.innerHeight);
          } else if (avgFps > 54 && this._currentPixelRatio < Math.min(window.devicePixelRatio || 1, QUALITY.pixelRatio) - 0.01) {
            this._currentPixelRatio = Math.min(Math.min(window.devicePixelRatio || 1, QUALITY.pixelRatio), +(this._currentPixelRatio + 0.08).toFixed(2));
            this.renderer.setPixelRatio(this._currentPixelRatio);
            this.renderer.setSize(window.innerWidth, window.innerHeight);
          }
        }
      }
    }

    const announcement = this.arena.update(dt, this.elapsed, isPlaying, this.selectedMode);
    if (announcement && isPlaying) this.ui.showBanner(announcement, 2400);

    if (isPlaying) {
      // 1. Player input & staggered Yuka AI compute desired velocities
      this._updatePlayer(dt);
      const aiSkip = QUALITY.aiHz <= 20 ? 3 : (QUALITY.aiHz <= 30 ? 2 : 1);
      const aiDt = dt * aiSkip;
      for (let i = 0; i < this.fighters.length; i++) {
        const f = this.fighters[i];
        if (!f.isPlayer && ((this._frameCounter + i) % aiSkip === 0)) {
          this._updateAI(f, aiDt);
        }
      }
      // 2. Steps Jolt Physics every frame -> updates Camera & Frustum -> syncs Fighter meshes cleanly!
      const aliveCount = this._updateFighters(dt);

      this.powers.update(dt, this.elapsed, this);
      if (this.practiceTargets.length > 0) this._updatePracticeTargets(dt);
      this._updateProjectiles(dt);

      if (this.player) {
        this.ui.updateHUD(this.player, aliveCount, this.arena, this.selectedMode, this.powers);
        this._minimapAccum += dt;
        if (this._minimapAccum >= 0.033) {
          this._minimapAccum = 0;
          this.ui.renderMinimap(
            this.arena,
            this.fighters,
            this.player,
            this.camYaw,
            this.selectedMode === 'practice' ? this.practiceTargets : null
          );
        }
      }
    } else {
      this._updateCamera(dt);
    }

    this.fx.update(dt);
    // Update shadow map every frame on MED/HIGH (no 30 Hz shadow strobing while running!), throttle only on LOW
    if (QUALITY.shadowEnabled && (QUALITY.id !== 'low' || (this._frameCounter % 2 === 0))) {
      this.renderer.shadowMap.needsUpdate = true;
    }
    this.renderer.render(this.scene, this.camera);
    this.effekseer.updateAndDraw(dt, this.camera);
  }
}

new BattleRoyaleGame();
