/**
 * Dedicated multi-touch mobile controller:
 *  - Left virtual thumbstick (moveVector x/y in -1..1) with independent touchId
 *  - Right/open screen drag-to-look (yaw/pitch delta) with independent touchId
 *  - Hold-to-charge FIRE & BLAST buttons, plus 1-tap VOLLEY, DASH, SHLD, JUMP/FLY, ULT
 */
export class MobileControls {
  constructor(game) {
    this.game = game;
    this.moveX = 0; // -1 (left) .. +1 (right)
    this.moveY = 0; // -1 (back) .. +1 (forward)
    this.flyDown = false;
    this.jumpHeld = false;

    this.joyTouchId = null;
    this.joyOrigin = { x: 0, y: 0 };
    this.joyMaxRadius = 46;

    this.lookTouchId = null;
    this.lookLast = { x: 0, y: 0 };

    this.joyZone = document.getElementById('mobile-joy-zone');
    this.joyBase = document.getElementById('mobile-joy-base');
    this.joyKnob = document.getElementById('mobile-joy-knob');
    this.lookZone = document.getElementById('mobile-look-zone');
    this.flyDownBtn = document.getElementById('mob-down-btn');

    this.isTouchDevice = window.matchMedia?.('(pointer: coarse)').matches || ('ontouchstart' in window);
    this._bindJoystick();
    this._bindLookZone();
    this._bindButtons();
  }

  _bindJoystick() {
    if (!this.joyZone || !this.joyBase || !this.joyKnob) return;

    const updateStick = (clientX, clientY) => {
      const dx = clientX - this.joyOrigin.x;
      const dy = clientY - this.joyOrigin.y;
      const dist = Math.hypot(dx, dy);
      const clamped = Math.min(dist, this.joyMaxRadius);
      const angle = dist > 0.001 ? Math.atan2(dy, dx) : 0;
      const kx = Math.cos(angle) * clamped;
      const ky = Math.sin(angle) * clamped;

      this.joyKnob.style.transform = `translate(${kx}px, ${ky}px)`;
      this.moveX = kx / this.joyMaxRadius;
      this.moveY = -ky / this.joyMaxRadius; // screen up = forward (+1)
    };

    const resetStick = () => {
      this.joyTouchId = null;
      this.moveX = 0;
      this.moveY = 0;
      this.joyKnob.style.transform = 'translate(0px, 0px)';
      this.joyBase.classList.remove('active');
    };

    this.joyZone.addEventListener('touchstart', e => {
      if (this.game.state !== 'playing') return;
      e.preventDefault();
      if (this.joyTouchId !== null) return;
      const t = e.changedTouches[0];
      this.joyTouchId = t.identifier;
      const rect = this.joyBase.getBoundingClientRect();
      this.joyOrigin.x = rect.left + rect.width * 0.5;
      this.joyOrigin.y = rect.top + rect.height * 0.5;
      this.joyBase.classList.add('active');
      updateStick(t.clientX, t.clientY);
    }, { passive: false });

    this.joyZone.addEventListener('touchmove', e => {
      if (this.joyTouchId === null) return;
      e.preventDefault();
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        if (t.identifier === this.joyTouchId) {
          updateStick(t.clientX, t.clientY);
          break;
        }
      }
    }, { passive: false });

    const endHandler = e => {
      for (let i = 0; i < e.changedTouches.length; i++) {
        if (e.changedTouches[i].identifier === this.joyTouchId) {
          resetStick();
          break;
        }
      }
    };
    this.joyZone.addEventListener('touchend', endHandler);
    this.joyZone.addEventListener('touchcancel', endHandler);
  }

  _bindLookZone() {
    if (!this.lookZone) return;

    this.lookZone.addEventListener('touchstart', e => {
      if (this.game.state !== 'playing') return;
      if (this.lookTouchId !== null) return;
      const t = e.changedTouches[0];
      this.lookTouchId = t.identifier;
      this.lookLast.x = t.clientX;
      this.lookLast.y = t.clientY;
    }, { passive: true });

    this.lookZone.addEventListener('touchmove', e => {
      if (this.lookTouchId === null || this.game.state !== 'playing') return;
      e.preventDefault();
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        if (t.identifier === this.lookTouchId) {
          const dx = t.clientX - this.lookLast.x;
          const dy = t.clientY - this.lookLast.y;
          this.lookLast.x = t.clientX;
          this.lookLast.y = t.clientY;
          this.game.camYaw -= dx * 0.0058;
          this.game.camPitch = Math.max(-0.22, Math.min(0.82, this.game.camPitch + dy * 0.0044));
          break;
        }
      }
    }, { passive: false });

    const endLook = e => {
      for (let i = 0; i < e.changedTouches.length; i++) {
        if (e.changedTouches[i].identifier === this.lookTouchId) {
          this.lookTouchId = null;
          break;
        }
      }
    };
    this.lookZone.addEventListener('touchend', endLook);
    this.lookZone.addEventListener('touchcancel', endLook);
  }

  _bindAction(id, { onDown, onUp }) {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('touchstart', e => {
      e.preventDefault();
      e.stopPropagation();
      el.classList.add('pressed');
      if (onDown) onDown();
    }, { passive: false });

    const up = e => {
      e.preventDefault();
      e.stopPropagation();
      el.classList.remove('pressed');
      if (onUp) onUp();
    };
    el.addEventListener('touchend', up, { passive: false });
    el.addEventListener('touchcancel', up, { passive: false });

    // Also allow clicking with mouse on narrow responsive previews
    el.addEventListener('mousedown', e => {
      e.stopPropagation();
      if (e.button !== 0) return;
      if (onDown) onDown();
    });
    el.addEventListener('mouseup', e => {
      e.stopPropagation();
      if (onUp) onUp();
    });
  }

  _bindButtons() {
    this._bindAction('mob-fire-btn', {
      onDown: () => {
        if (this.game.state === 'playing' && this.game.player?.alive) {
          this.game._beginCharge('primary');
        }
      },
      onUp: () => {
        if (this.game.state === 'playing' && this.game.chargeState.active && this.game.chargeState.type === 'primary') {
          this.game._releaseCharge();
        }
      }
    });

    this._bindAction('mob-blast-btn', {
      onDown: () => {
        if (this.game.state === 'playing' && this.game.player?.alive) {
          this.game._beginCharge('heavy');
        }
      },
      onUp: () => {
        if (this.game.state === 'playing' && this.game.chargeState.active && this.game.chargeState.type === 'heavy') {
          this.game._releaseCharge();
        }
      }
    });

    this._bindAction('mob-volley-btn', {
      onDown: () => {
        if (this.game.state === 'playing' && this.game.player?.alive) {
          this.game._tryMultifire(this.game.player);
        }
      }
    });

    this._bindAction('mob-dash-btn', {
      onDown: () => {
        if (this.game.state === 'playing' && this.game.player?.alive) {
          this.game._tryDash(this.game.player);
        }
      }
    });

    this._bindAction('mob-shield-btn', {
      onDown: () => {
        if (this.game.state === 'playing' && this.game.player?.alive) {
          this.game._tryShield(this.game.player);
        }
      }
    });

    this._bindAction('mob-jump-btn', {
      onDown: () => {
        this.jumpHeld = true;
        if (this.game.state === 'playing' && this.game.player?.alive) {
          this.game._tryJump(this.game.player);
        }
      },
      onUp: () => { this.jumpHeld = false; }
    });

    this._bindAction('mob-down-btn', {
      onDown: () => { this.flyDown = true; },
      onUp: () => { this.flyDown = false; }
    });

    this._bindAction('mob-ult-btn', {
      onDown: () => {
        if (this.game.state === 'playing' && this.game.player?.alive) {
          this.game._tryUlt(this.game.player);
        }
      }
    });
  }

  updateFlightVisibility(isFlying) {
    if (this.flyDownBtn) {
      this.flyDownBtn.classList.toggle('hidden', !isFlying);
    }
  }

  reset() {
    this.moveX = 0;
    this.moveY = 0;
    this.flyDown = false;
    this.jumpHeld = false;
    this.joyTouchId = null;
    this.lookTouchId = null;
    if (this.joyKnob) this.joyKnob.style.transform = 'translate(0px, 0px)';
    this.joyBase?.classList.remove('active');
  }
}
