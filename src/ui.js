import { ARENA_RADIUS } from './arena.js';
import { SIGNATURE_POWERS } from './powers.js';

export class UIController {
  constructor() {
    this.loadingOverlay = document.getElementById('loading-overlay');
    this.loaderBar = document.getElementById('loader-bar-fill');
    this.loaderStatus = document.getElementById('loader-status');

    this.titleScreen = document.getElementById('title-screen');
    this.hud = document.getElementById('hud');
    this.endScreen = document.getElementById('end-screen');

    this.aliveEl = document.getElementById('hud-alive');
    this.killsLabelEl = document.getElementById('hud-kills-label');
    this.killsEl = document.getElementById('hud-kills');
    this.practicePanel = document.getElementById('practice-panel');
    this.pracFastCdBtn = document.getElementById('prac-fastcd-btn');
    this.stormPhaseEl = document.getElementById('storm-phase-label');
    this.stormTimerEl = document.getElementById('storm-timer');
    this.stormStatusEl = document.getElementById('storm-status');

    this.emblemEl = document.getElementById('hud-emblem');
    this.charNameEl = document.getElementById('hud-char-name');
    this.buffEl = document.getElementById('hud-power-buff');
    this.shieldBar = document.getElementById('shield-bar');
    this.shieldText = document.getElementById('shield-text');
    this.hpBar = document.getElementById('hp-bar');
    this.hpText = document.getElementById('hp-text');

    this.hitMarker = document.getElementById('hit-marker');
    this.chargeRing = document.getElementById('charge-ring');
    this.chargeRingFill = document.getElementById('charge-ring-fill');
    this.chargeLabel = document.getElementById('charge-label');
    this.autoFireBtn = document.getElementById('auto-fire-btn');
    this.autoFireLabel = document.getElementById('auto-fire-label');
    this.autoLockTag = document.getElementById('auto-lock-tag');
    this.damageVig = document.getElementById('damage-vignette');
    this.stormVig = document.getElementById('storm-vignette');
    this.dimensionVig = document.getElementById('dimension-vignette');
    this.sigPowersEl = document.getElementById('sig-powers');
    this.sigSlots = [];
    this.hitFlash = document.getElementById('hit-flash');
    this.lockHint = document.getElementById('lock-hint');
    this.killFeed = document.getElementById('kill-feed');
    this.banner = document.getElementById('center-banner');
    this.damageNums = document.getElementById('damage-numbers');

    this.minimap = document.getElementById('minimap');
    this.mmCtx = this.minimap.getContext('2d');

    // Offscreen static minimap layer (arena disc + WFC obstacles cached per WFC seed)
    this._mmStatic = document.createElement('canvas');
    this._mmStatic.width = this.minimap.width;
    this._mmStatic.height = this.minimap.height;
    this._mmStaticCtx = this._mmStatic.getContext('2d');
    this._cachedWfcVersion = -1;

    this.abNames = {
      primary: document.getElementById('ab-primary-name'),
      heavy: document.getElementById('ab-heavy-name'),
      multi: document.getElementById('ab-multi-name'),
      shield: document.getElementById('ab-shield-name'),
      dash: document.getElementById('ab-dash-name'),
      ult: document.getElementById('ab-ult-name')
    };
    this.abCds = {
      primary: document.getElementById('ab-primary-cd'),
      heavy: document.getElementById('ab-heavy-cd'),
      multi: document.getElementById('ab-multi-cd'),
      shield: document.getElementById('ab-shield-cd'),
      dash: document.getElementById('ab-dash-cd'),
      ult: document.getElementById('ab-ult-cd')
    };
    this.abTimes = {
      heavy: document.getElementById('ab-heavy-time'),
      multi: document.getElementById('ab-multi-time'),
      shield: document.getElementById('ab-shield-time'),
      dash: document.getElementById('ab-dash-time'),
      ult: document.getElementById('ab-ult-time')
    };

    this._cache = {};
    this._bannerTimeout = null;
    this._hitTimeout = null;
    this._dmgVigTimeout = null;
  }

  _set(key, val, fn) {
    if (this._cache[key] !== val) {
      this._cache[key] = val;
      fn(val);
    }
  }

  setLoading(text, frac) {
    this.loaderStatus.textContent = text;
    this.loaderBar.style.width = `${Math.round(Math.max(5, Math.min(100, frac * 100)))}%`;
  }

  showTitle() {
    this.loadingOverlay.classList.add('hidden');
    this.hud.classList.add('hidden');
    this.endScreen.classList.add('hidden');
    this.titleScreen.classList.remove('hidden');
  }

  showHUD(cfg, mode = 'royale') {
    this._cache = {};
    const isPractice = mode === 'practice';
    this.titleScreen.classList.add('hidden');
    this.endScreen.classList.add('hidden');
    this.hud.classList.remove('hidden');
    this.practicePanel?.classList.toggle('hidden', !isPractice);
    if (this.killsLabelEl) {
      this.killsLabelEl.textContent = isPractice ? 'DAMAGE' : 'ELIMS';
    }
    this.killFeed.innerHTML = '';
    this.damageNums.innerHTML = '';

    this.setCharacterHUD(cfg);
  }

  setCharacterHUD(cfg) {
    this.emblemEl.textContent = cfg.emblem;
    this.emblemEl.className = `hud-emblem ${cfg.id}`;
    this.charNameEl.textContent = cfg.name;
    this.abNames.primary.textContent = cfg.primaryName;
    this.abNames.heavy.textContent = cfg.heavyName;
    if (this.abNames.multi) this.abNames.multi.textContent = cfg.multiName;
    this.abNames.shield.textContent = cfg.shieldName;
    this.abNames.dash.textContent = cfg.dashName;
    this.abNames.ult.textContent = cfg.ultName;

    // Build clickable 1–5 signature powers bar for current character
    if (this.sigPowersEl) {
      const list = SIGNATURE_POWERS[cfg.id] || [];
      this.sigPowersEl.innerHTML = '';
      this.sigSlots = list.map((pw, idx) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `sig-slot ${cfg.id}`;
        btn.dataset.sigIndex = String(idx);
        btn.innerHTML = `
          <span class="sig-key">${pw.passive ? 'PASSIVE' : pw.key}</span>
          <span class="sig-name">${pw.name}</span>
          <span class="sig-cd"></span>
          <span class="sig-time"></span>
        `;
        // Instant zero-delay multi-touch response (never swallowed while moving/aiming)
        btn.addEventListener('pointerdown', e => {
          e.preventDefault();
          e.stopPropagation();
          btn.classList.add('pressed');
          try { navigator.vibrate?.(10); } catch {}
          this.onSignatureClick?.(idx);
        });
        const release = () => btn.classList.remove('pressed');
        btn.addEventListener('pointerup', release);
        btn.addEventListener('pointercancel', release);
        btn.addEventListener('pointerleave', release);
        btn.addEventListener('click', e => e.stopPropagation());
        this.sigPowersEl.appendChild(btn);
        return {
          def: pw,
          btn,
          cdBar: btn.querySelector('.sig-cd'),
          timeEl: btn.querySelector('.sig-time')
        };
      });
    }
  }

  setFastCdUI(enabled) {
    if (!this.pracFastCdBtn) return;
    this.pracFastCdBtn.classList.toggle('active', enabled);
    this.pracFastCdBtn.innerHTML = `<b>C</b> Fast CDs: ${enabled ? 'ON' : 'OFF'}`;
  }

  setAutoFireUI(enabled, locked = false) {
    if (this.autoFireBtn) {
      this._set('afOn', enabled, v => {
        this.autoFireBtn.classList.toggle('active', v);
        if (this.autoFireLabel) this.autoFireLabel.textContent = `AUTO-FIRE: ${v ? 'ON' : 'OFF'}`;
      });
      this._set('afLock', enabled && locked, v => {
        this.autoFireBtn.classList.toggle('locked', v);
        this.autoLockTag?.classList.toggle('hidden', !v);
      });
    }
  }

  showEnd({ won, placement, kills, damage, timeSec, reason }) {
    this.hud.classList.add('hidden');
    this.endScreen.classList.remove('hidden');
    document.getElementById('end-placement').textContent = `#${placement}`;
    const title = document.getElementById('end-title');
    title.textContent = won ? 'VICTORY ROYALE' : 'ELIMINATED';
    title.className = `end-title ${won ? 'win' : 'lose'}`;
    document.getElementById('end-subtitle').textContent = reason;
    document.getElementById('stat-kills').textContent = String(kills);
    document.getElementById('stat-damage').textContent = String(Math.round(damage));
    const m = Math.floor(timeSec / 60);
    const s = Math.floor(timeSec % 60);
    document.getElementById('stat-time').textContent = `${m}:${String(s).padStart(2, '0')}`;
  }

  setLockHint(visible) {
    this.lockHint.classList.toggle('hidden', !visible);
  }

  showBanner(text, duration = 2400) {
    this.banner.textContent = text;
    this.banner.classList.remove('hidden');
    clearTimeout(this._bannerTimeout);
    this._bannerTimeout = setTimeout(() => {
      this.banner.classList.add('hidden');
    }, duration);
  }

  addKillFeed(killer, victim, isPlayerInvolved) {
    const div = document.createElement('div');
    div.className = `kill-item${isPlayerInvolved ? ' player-kill' : ''}`;
    div.textContent = `${killer}  ✕  ${victim}`;
    this.killFeed.prepend(div);
    while (this.killFeed.children.length > 5) {
      this.killFeed.removeChild(this.killFeed.lastChild);
    }
    setTimeout(() => div.remove(), 5500);
  }

  flashHitMarker() {
    this.hitMarker.classList.add('active');
    clearTimeout(this._hitTimeout);
    this._hitTimeout = setTimeout(() => this.hitMarker.classList.remove('active'), 110);
  }

  updateChargeUI(level, isHeavy, charId) {
    const visible = level > 0.02;
    this._set('chgVis', visible, v => this.chargeRing.classList.toggle('visible', v));
    if (!visible) {
      this._set('chgLblVis', false, () => this.chargeLabel.classList.add('hidden'));
      return;
    }
    const circ = 150.8;
    const clamped = Math.max(0, Math.min(1, level));
    const offset = (circ * (1 - clamped)).toFixed(1);
    this._set('chgOff', offset, v => { this.chargeRingFill.style.strokeDashoffset = v; });

    const isMax = clamped >= 0.99;
    const cls = `charge-ring-fill${charId === 'empress' ? ' empress' : ''}${isMax ? ' max' : ''}`;
    this._set('chgCls', cls, v => { this.chargeRingFill.className.baseVal = v; });

    if (isMax) {
      const txt = isHeavy ? 'MAX NOVA' : 'MAX CHARGE';
      this._set('chgTxt', txt, v => { this.chargeLabel.textContent = v; });
      this._set('chgLblVis', true, () => this.chargeLabel.classList.remove('hidden'));
    } else if (clamped >= 0.25) {
      const txt = `${Math.round(clamped * 100)}%`;
      this._set('chgTxt', txt, v => { this.chargeLabel.textContent = v; });
      this._set('chgLblVis', true, () => this.chargeLabel.classList.remove('hidden'));
    } else {
      this._set('chgLblVis', false, () => this.chargeLabel.classList.add('hidden'));
    }
  }

  flashDamage() {
    this.damageVig.style.opacity = '0.85';
    this.hitFlash.style.opacity = '0.6';
    clearTimeout(this._dmgVigTimeout);
    this._dmgVigTimeout = setTimeout(() => {
      this.damageVig.style.opacity = '0';
      this.hitFlash.style.opacity = '0';
    }, 180);
  }

  spawnDamageNumber(screenX, screenY, amount, kind = 'normal') {
    const el = document.createElement('div');
    el.className = `dmg-num${kind !== 'normal' ? ' ' + kind : ''}`;
    el.textContent = kind === 'heal' ? `+${Math.round(amount)}` : `${Math.round(amount)}`;
    el.style.left = `${screenX}px`;
    el.style.top = `${screenY}px`;
    if (kind === 'normal') el.style.color = '#ffffff';
    this.damageNums.appendChild(el);
    setTimeout(() => el.remove(), 800);
  }

  updateHUD(player, aliveCount, arena, mode = 'royale', powers = null) {
    const isPractice = mode === 'practice';
    this._set('alive', aliveCount, v => { this.aliveEl.textContent = String(v); });
    const rightStat = isPractice ? Math.round(player.damageDealt) : player.kills;
    this._set('kills', rightStat, v => { this.killsEl.textContent = String(v); });

    const hpCeil = Math.ceil(player.hp);
    const shCeil = Math.ceil(player.shield);
    const hpPct = Math.max(0, Math.min(100, (player.hp / player.maxHp) * 100)).toFixed(1);
    const shPct = Math.max(0, Math.min(100, (player.shield / player.maxShield) * 100)).toFixed(1);

    this._set('hpW', hpPct, v => { this.hpBar.style.width = `${v}%`; });
    this._set('hpLow', Number(hpPct) < 30, v => this.hpBar.classList.toggle('low', v));
    this._set('hpTxt', hpCeil, v => { this.hpText.textContent = `${v} / ${player.maxHp}`; });

    this._set('shW', shPct, v => { this.shieldBar.style.width = `${v}%`; });
    this._set('shTxt', shCeil, v => { this.shieldText.textContent = String(v); });
    this._set('buff', player.powerTimer > 0, v => this.buffEl.classList.toggle('hidden', !v));

    const s = arena.storm;
    const phaseTxt = isPractice
      ? 'PRACTICE'
      : (s.state === 'shrinking' ? `ZONE ${s.phase} CLOSING` : `ZONE ${s.phase}`);
    this._set('stPhase', phaseTxt, v => { this.stormPhaseEl.textContent = v; });

    const tSec = Math.max(0, Math.floor(s.timer));
    const timerTxt = isPractice
      ? 'FREE ROAM'
      : (s.state === 'shrinking'
          ? 'NOW'
          : `${String(Math.floor(tSec / 60)).padStart(2, '0')}:${String(tSec % 60).padStart(2, '0')}`);
    this._set('stTime', timerTxt, v => { this.stormTimerEl.textContent = v; });

    const inStorm = !isPractice && arena.isInsideStorm(player.x, player.z);
    this._set('inStorm', isPractice ? 'prac' : inStorm, v => {
      this.stormStatusEl.textContent = v === 'prac' ? 'NO STORM' : (v ? 'STORM!' : 'SAFE');
      this.stormStatusEl.className = v === true ? 'storm-danger' : 'storm-safe';
      this.stormVig.style.opacity = v === true ? '0.68' : '0';
    });

    const setCd = (key, cd, maxCd) => {
      const pct = maxCd > 0 ? Math.round(Math.max(0, Math.min(100, (cd / maxCd) * 100))) : 0;
      this._set(`cdH_${key}`, pct, v => { this.abCds[key].style.height = `${v}%`; });
      if (this.abTimes[key]) {
        const txt = cd > 0.05 ? cd.toFixed(1) : '';
        this._set(`cdT_${key}`, txt, v => { this.abTimes[key].textContent = v; });
      }
    };
    setCd('primary', player.cds.primary, player.cfg.primaryCd);
    setCd('heavy', player.cds.heavy, player.cfg.heavyCd);
    if (this.abCds.multi) setCd('multi', player.cds.multi, player.cfg.multiCd);
    setCd('shield', player.cds.shield, player.cfg.shieldCd);
    setCd('dash', player.cds.dash, player.cfg.dashCooldown);
    setCd('ult', player.cds.ult, player.cfg.ultCd);

    // Update dimension screen overlay
    const dimActive = Boolean(powers && powers.dimensionTimer > 0);
    this._set('dimActive', dimActive, v => {
      if (this.dimensionVig) this.dimensionVig.style.opacity = v ? '1' : '0';
    });

    // Update 1–5 signature power bar
    for (let i = 0; i < this.sigSlots.length; i++) {
      const slot = this.sigSlots[i];
      const def = slot.def;
      if (def.passive && def.id === 'revive') {
        const used = !player.reviveAvailable;
        this._set(`sigUsed_${i}`, used, v => slot.btn.classList.toggle('used', v));
        this._set(`sigTxt_${i}`, used ? 'USED' : 'READY', v => {
          slot.timeEl.textContent = v === 'USED' ? 'USED' : '';
          slot.btn.classList.toggle('active-buff', v === 'READY');
        });
        continue;
      }
      const cd = player.sigCds[def.id] || 0;
      const pct = def.cd > 0 ? Math.round(Math.max(0, Math.min(100, (cd / def.cd) * 100))) : 0;
      this._set(`sigH_${i}`, pct, v => { slot.cdBar.style.height = `${v}%`; });
      const txt = cd > 0.05 ? cd.toFixed(1) : '';
      this._set(`sigT_${i}`, txt, v => { slot.timeEl.textContent = v; });

      const activeBuff =
        (def.id === 'fly' && player.flyTimer > 0) ||
        (def.id === 'infshield' && player.infShieldTimer > 0) ||
        (def.id === 'dimension' && dimActive);
      this._set(`sigBuf_${i}`, activeBuff, v => slot.btn.classList.toggle('active-buff', v));
    }
  }

  _bakeStaticMinimap(arena) {
    const ctx = this._mmStaticCtx;
    const w = this._mmStatic.width;
    const h = this._mmStatic.height;
    const cx = w / 2;
    const cy = h / 2;
    const scale = (w * 0.46) / ARENA_RADIUS;

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#0d1522';
    ctx.beginPath();
    ctx.arc(cx, cy, ARENA_RADIUS * scale, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(120, 145, 185, 0.45)';
    for (let i = 0; i < arena.obstacles.length; i++) {
      const o = arena.obstacles[i];
      ctx.beginPath();
      ctx.arc(cx + o.x * scale, cy + o.z * scale, Math.max(1.8, o.radius * scale), 0, Math.PI * 2);
      ctx.fill();
    }
    this._cachedWfcVersion = arena.wfcVersion;
  }

  renderMinimap(arena, fighters, player, camYaw, practiceTargets = null) {
    if (this._cachedWfcVersion !== arena.wfcVersion) {
      this._bakeStaticMinimap(arena);
    }

    const ctx = this.mmCtx;
    const w = this.minimap.width;
    const h = this.minimap.height;
    const cx = w / 2;
    const cy = h / 2;
    const scale = (w * 0.46) / ARENA_RADIUS;

    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(this._mmStatic, 0, 0);

    const s = arena.storm;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.arc(cx + s.centerX * scale, cy + s.centerZ * scale, s.radius * scale, 0, Math.PI * 2, true);
    ctx.fillStyle = 'rgba(168, 50, 255, 0.32)';
    ctx.fill();
    ctx.restore();

    ctx.strokeStyle = '#e07aff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx + s.centerX * scale, cy + s.centerZ * scale, s.radius * scale, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255,255,255,0.65)';
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(cx + s.targetCenterX * scale, cy + s.targetCenterZ * scale, s.targetRadius * scale, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    for (let i = 0; i < arena.loot.length; i++) {
      const l = arena.loot[i];
      if (!l.active) continue;
      ctx.fillStyle = l.type === 'heal' ? '#27f584' : l.type === 'shield' ? '#4cc9f0' : '#ffd166';
      ctx.beginPath();
      ctx.arc(cx + l.x * scale, cy + l.z * scale, 2.1, 0, Math.PI * 2);
      ctx.fill();
    }

    if (practiceTargets) {
      ctx.fillStyle = '#00f5d4';
      for (let i = 0; i < practiceTargets.length; i++) {
        const t = practiceTargets[i];
        ctx.beginPath();
        ctx.arc(cx + t.x * scale, cy + t.z * scale, 3.0, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    for (let i = 0; i < fighters.length; i++) {
      const f = fighters[i];
      if (!f.alive || f === player || (f.dimensionTimer || 0) > 0) continue;
      ctx.fillStyle = f.isRivalBoss ? '#ff4d6d' : '#ff9f1c';
      ctx.beginPath();
      ctx.arc(cx + f.x * scale, cy + f.z * scale, f.isRivalBoss ? 4.4 : 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    if (player && player.alive) {
      const px = cx + player.x * scale;
      const py = cy + player.z * scale;
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(-camYaw);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(0, -6);
      ctx.lineTo(4.2, 5);
      ctx.lineTo(0, 2.6);
      ctx.lineTo(-4.2, 5);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }
}
