// One place for keyboard and mouse: held keys, the two mouse buttons, per-frame look deltas, wheel
// notches and a queue of discrete key presses. Taps are queued rather than polled so a quick press
// between two frames is never dropped, and every held input is released when focus disappears.

const PREVENTED_KEYS = [
  'Space', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyE', 'KeyM',
  'KeyZ', 'KeyX', 'KeyC',
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
];

/** Look deltas are clamped per event: a stale pointer-lock jump can otherwise snap the camera. */
const LOOK_LIMIT = 160;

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

    window.addEventListener('keydown', (event) => {
      const tag = event.target && event.target.tagName;
      // Typing in a field, a browser shortcut or a key held down for repeat is not a game action.
      if (tag === 'INPUT' || tag === 'TEXTAREA' || event.metaKey || event.ctrlKey) return;
      if (event.repeat) return;
      this.keys.add(event.code);
      if (PREVENTED_KEYS.includes(event.code)) event.preventDefault();
      this.actions.push(event.code);
    });

    window.addEventListener('keyup', (event) => {
      this.keys.delete(event.code);
    });

    window.addEventListener('blur', () => this.release());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.release();
    });

    canvas.addEventListener('mousedown', (event) => {
      // The click that starts the run is also the gesture that captures the pointer.
      if (!this.locked && this.handlers.lockRequest) this.handlers.lockRequest();
      if (event.button === 0) this.buttons[0] = true;
      if (event.button === 2) this.buttons[1] = true;
    });

    window.addEventListener('mouseup', (event) => {
      if (event.button === 0) this.buttons[0] = false;
      if (event.button === 2) this.buttons[1] = false;
    });

    canvas.addEventListener('contextmenu', (event) => event.preventDefault());

    window.addEventListener('mousemove', (event) => {
      if (!this.locked) return;
      const moveX = event.movementX || 0;
      const moveY = event.movementY || 0;
      this.dx += Math.max(-LOOK_LIMIT, Math.min(LOOK_LIMIT, moveX));
      this.dy += Math.max(-LOOK_LIMIT, Math.min(LOOK_LIMIT, moveY));
    });

    window.addEventListener('wheel', (event) => {
      if (!this.locked) return;
      this.wheel += Math.sign(event.deltaY);
      event.preventDefault();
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

  /** Only callable from a real gesture (the Play button or a click on the view). */
  requestLock() {
    if (!this.canvas.requestPointerLock) return;
    try {
      const request = this.canvas.requestPointerLock();
      if (request && request.catch) request.catch(() => {});
    } catch {
      // A refused lock is harmless: the game plays, it just cannot capture the mouse.
    }
  }

  exitLock() {
    if (document.exitPointerLock) document.exitPointerLock();
  }

  /**
   * Forget every key, button, delta and queued press. Called when focus is lost (so no pickaxe
   * keeps swinging) and when the overlay takes over (so a stray key cannot fire into a card).
   */
  release() {
    this.keys.clear();
    this.buttons = [false, false];
    this.actions = [];
    this.dx = 0;
    this.dy = 0;
    this.wheel = 0;
  }

  /** Take the queued presses and clear the queue. */
  drainActions() {
    const queued = this.actions;
    this.actions = [];
    return queued;
  }

  /** Take the accumulated look distance since the last call. */
  drainLook() {
    const delta = { dx: this.dx, dy: this.dy };
    this.dx = 0;
    this.dy = 0;
    return delta;
  }

  /** Take the accumulated wheel notches since the last call. */
  drainWheel() {
    const notches = this.wheel;
    this.wheel = 0;
    return notches;
  }
}
