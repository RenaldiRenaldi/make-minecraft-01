// Keyboard and mouse, kept boring on purpose: WASD moves, the mouse looks once the pointer is
// locked, left click mines, right click places, space jumps (twice), 1-7 pick a slot, Esc pauses.
// Discrete events are queued so a tap is never lost between frames.

export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.keys = new Set();
    this.buttons = [false, false];
    this.actions = [];
    this.dx = 0;
    this.dy = 0;
    this.wheel = 0;
    this.locked = false;
    this.handlers = {};

    window.addEventListener('keydown', (e) => {
      const tag = e.target && e.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || e.metaKey || e.ctrlKey) return;
      if (e.repeat) return;
      this.keys.add(e.code);
      if (['Space', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyE', 'KeyM', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
        e.preventDefault();
      }
      this.actions.push(e.code);
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });
    window.addEventListener('blur', () => this.release());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.release();
    });

    canvas.addEventListener('mousedown', (e) => {
      if (!this.locked && this.handlers.lockRequest) this.handlers.lockRequest();
      if (e.button === 0) this.buttons[0] = true;
      if (e.button === 2) this.buttons[1] = true;
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.buttons[0] = false;
      if (e.button === 2) this.buttons[1] = false;
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      // A stale pointer delta can arrive just after the lock is taken, sometimes as a few thousand
      // pixels, and snap the camera somewhere else entirely; clamp each event to a human flick.
      const dx = e.movementX || 0;
      const dy = e.movementY || 0;
      this.dx += Math.max(-160, Math.min(160, dx));
      this.dy += Math.max(-160, Math.min(160, dy));
    });
    window.addEventListener('wheel', (e) => {
      if (!this.locked) return;
      this.wheel += Math.sign(e.deltaY);
      e.preventDefault();
    }, { passive: false });

    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === canvas;
      if (!this.locked) {
        this.buttons = [false, false];
        this.keys.clear();
      }
      if (this.handlers.lockChange) this.handlers.lockChange(this.locked);
    });

    document.addEventListener('pointerlockerror', () => {
      if (this.handlers.lockError) this.handlers.lockError();
    });
  }

  /** The browser only allows this from a real gesture: the Play button and the canvas click. */
  requestLock() {
    if (!this.canvas.requestPointerLock) return;
    try {
      const p = this.canvas.requestPointerLock();
      if (p && p.catch) p.catch(() => {});
    } catch {
      // A refused lock is not fatal: the game still runs, it just cannot capture the mouse.
    }
  }

  exitLock() {
    if (document.exitPointerLock) document.exitPointerLock();
  }

  /**
   * Drop every held key, button and queued action, so a lost window never leaves the pickaxe
   * swinging — and a key tapped as focus left cannot fire into the pause card on return.
   */
  release() {
    this.keys.clear();
    this.buttons = [false, false];
    this.actions = [];
    this.dx = 0;
    this.dy = 0;
    this.wheel = 0;
  }

  drainActions() {
    const list = this.actions;
    this.actions = [];
    return list;
  }

  drainLook() {
    const out = { dx: this.dx, dy: this.dy };
    this.dx = 0;
    this.dy = 0;
    return out;
  }

  drainWheel() {
    const w = this.wheel;
    this.wheel = 0;
    return w;
  }
}
