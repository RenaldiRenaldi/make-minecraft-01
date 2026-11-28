// The interface of SKYFALL KEEP: every panel the player reads is assembled here out of DOM nodes,
// with the block icons and the held pickaxe painted from the same procedural atlas the world uses,
// so the overlay always looks like it belongs to that sky.
//
// Two rules keep the loop cheap. First, update() is a diff: it remembers the last value it wrote
// to each field and only touches the DOM when the value actually moved, because most of the HUD is
// still text even at sixty frames a second. Second, the isometric blocks are expensive to paint
// (three clipped tiles per icon) and never change for a given block, so they are memoised.
//
// The panels are laid out once, in index.html; this file fills them, swaps their state classes and
// owns the four screens (title, play, pause, end) the game switches between.

import { BLOCKS, CRUMBLE, HOTBAR } from './config.js';

/** One DOM lookup helper; returns null so a missing node can never throw mid-frame. */
const byId = (id) => document.getElementById(id);

/** True when a node exists; used to keep the optional decorations optional. */
const has = (node) => Boolean(node);

const pad2 = (n) => String(n).padStart(2, '0');

/** Seconds as m:ss. A run never gets near an hour, so two fields are enough. */
export function formatClock(seconds) {
  const total = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  return `${Math.floor(total / 60)}:${pad2(total % 60)}`;
}

/**
 * Paint one block as a small isometric cube: a top diamond, a shadowed left face and a lit right
 * face, each mapped from the atlas tile via an affine transform clipped to the face. Returns a
 * fresh canvas so callers may keep or append it without disturbing anyone else's copy.
 */
export function isoBlock(atlas, id, size = 96) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  paintIsoBlock(ctx, atlas, id, size);
  return canvas;
}

/**
 * The actual painting, shared by the exported block painter and the held-item canvas. Kept apart
 * from isoBlock so the held item can reuse one canvas and redraw into it on a slot change.
 */
function paintIsoBlock(ctx, atlas, id, size) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, size, size);
  const def = BLOCKS[id];
  if (!def || !atlas || !atlas.tiles) return;
  ctx.imageSmoothingEnabled = false;

  const cx = size * 0.5;
  const halfW = size * 0.39;
  const rise = halfW * 0.5; // how far the diamond's far corner sits above the near one
  const top = size * 0.06;
  const wall = size * 0.34;

  // Each face is a parallelogram: p0 is the origin, p1 the first edge, p3 the second edge, and the
  // atlas tile is squeezed into that unit square by setTransform.
  const faces = [
    {
      tile: def.top,
      p0: [cx - halfW, top + rise],
      u: [halfW, -rise],
      v: [halfW, rise],
      shade: 0,
    },
    {
      tile: def.side,
      p0: [cx - halfW, top + rise],
      u: [halfW, rise],
      v: [0, wall],
      shade: 0.22,
      dark: true,
    },
    {
      tile: def.side,
      p0: [cx, top + rise * 2],
      u: [halfW, -rise],
      v: [0, wall],
      shade: 0.06,
      dark: false,
    },
  ];

  for (const face of faces) {
    const img = atlas.tiles[face.tile];
    if (!img) continue;
    const [x0, y0] = face.p0;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x0 + face.u[0], y0 + face.u[1]);
    ctx.lineTo(x0 + face.u[0] + face.v[0], y0 + face.u[1] + face.v[1]);
    ctx.lineTo(x0 + face.v[0], y0 + face.v[1]);
    ctx.closePath();
    ctx.clip();
    ctx.setTransform(face.u[0], face.u[1], face.v[0], face.v[1], x0, y0);
    ctx.drawImage(img, 0, 0, 32, 32, 0, 0, 1, 1);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = face.dark
      ? `rgba(4,10,16,${face.shade})`
      : `rgba(255,248,232,${face.shade})`;
    ctx.fillRect(0, 0, size, size);
    ctx.restore();
  }

  // A warm halo for the two glowing kinds. Without it an ember at hotbar size is just an amber
  // square, and the player cannot tell the collectible from the turf at a glance.
  if (def.glow) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const glow = ctx.createRadialGradient(cx, size * 0.5, size * 0.05, cx, size * 0.5, size * 0.5);
    glow.addColorStop(0, 'rgba(255,190,110,0.34)');
    glow.addColorStop(1, 'rgba(255,140,60,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, size, size);
    ctx.restore();
  }
}

/** Integrity tiers, in the order the HUD names them. */
function tierOf(pct) {
  if (pct < CRUMBLE.danger) return 'crit';
  if (pct < CRUMBLE.duskAt) return 'warn';
  return 'good';
}

const TIER_LABEL = {
  good: 'Holding',
  warn: 'Failing',
  crit: 'Breaking up',
};

/** Plain-language status the player can act on, shown under the integrity bar. */
const TIER_NOTE = {
  good: 'The keep is holding',
  warn: 'Repair the rim with blocks',
  crit: 'The keep is coming apart',
};

export class Hud {
  constructor(atlas) {
    this.atlas = atlas;
    this.el = {
      // Integrity and the crumble clock.
      panel: byId('integrity'),
      value: byId('integrity-value'),
      fill: byId('integrity-fill'),
      bar: byId('integrity-bar'),
      status: byId('integrity-status'),
      cells: byId('integrity-cells'),
      front: byId('front-count'),
      nextIn: byId('collapse-time'),
      nextFill: byId('collapse-fill'),
      // The goal: embers and the beacon.
      beacon: byId('beacon-count'),
      beaconValue: byId('beacon-count-value'),
      beaconNote: byId('beacon-note'),
      embers: Array.from(document.querySelectorAll('[data-ember]')),
      // Run counters.
      time: byId('stat-time'),
      fallen: byId('stat-fallen'),
      repaired: byId('stat-repaired'),
      gold: byId('gold-count'),
      // Play furniture.
      hotbar: byId('hotbar'),
      hotbarLabel: byId('hotbar-label'),
      hint: byId('hint'),
      prompt: byId('prompt'),
      banner: byId('banner'),
      toasts: byId('toasts'),
      crosshair: byId('crosshair'),
      held: byId('held'),
      // Screen-wide effects and the four screens.
      danger: byId('danger'),
      flash: byId('flash'),
      title: byId('screen-title'),
      pause: byId('screen-pause'),
      end: byId('screen-end'),
      best: byId('best-value'),
      endBest: byId('end-best'),
      endMark: byId('end-mark'),
      endKicker: byId('end-kicker'),
      endTitle: byId('end-title'),
      endText: byId('end-text'),
      endIntegrity: byId('end-integrity'),
      endTime: byId('end-time'),
      endEmbers: byId('end-embers'),
    };

    /** The last value written per field, so update() can skip unchanged DOM work. */
    this.shown = {};
    /** Hotbar slots, in key order, with the count node kept beside its block id. */
    this.slots = [];
    this.bannerTimer = 0;
    this.swingTimer = 0;
    /** Staged shots mute the transient notes so a capture catches no half-faded toast. */
    this.silent = false;
    /** The one canvas the held block is painted into; repainted only on a slot change. */
    this.heldBlock = document.createElement('canvas');
    this.heldBlock.width = 240;
    this.heldBlock.height = 240;

    this.fillHotbar();
    this.paintHeld(HOTBAR[0]);
  }

  /**
   * Seven slots, each a key cap, a block icon and a count. The icon is the expensive part, so it
   * is painted once here and never again: the hotbar contents never change, only their counts.
   */
  fillHotbar() {
    if (!has(this.el.hotbar)) return;
    const frag = document.createDocumentFragment();
    HOTBAR.forEach((id, index) => {
      const slot = document.createElement('div');
      slot.className = 'slot';
      slot.setAttribute('role', 'button');
      slot.setAttribute('aria-label', `${index + 1}: ${BLOCKS[id].name}`);

      const cap = document.createElement('span');
      cap.className = 'slot__key';
      cap.textContent = String(index + 1);

      const icon = isoBlock(this.atlas, id, 80);
      icon.setAttribute('aria-hidden', 'true');

      const count = document.createElement('span');
      count.className = 'slot__count';
      count.textContent = '0';

      slot.append(cap, icon, count);
      frag.append(slot);
      this.slots.push({ id, node: slot, count });
    });
    this.el.hotbar.append(frag);
  }

  /** Repaint the small held-block stamp; called only when the selected slot changes. */
  paintHeld(id) {
    const ctx = this.heldBlock.getContext('2d');
    paintIsoBlock(ctx, this.atlas, id, this.heldBlock.width);
  }

  /**
   * The first-person hand: a block in the palm at lower left and a pickaxe across the lower right,
   * big enough to read as a tool even at 512px wide. Nothing here is a sprite; it is all shapes, so
   * it stays crisp at any capture size.
   */
  drawHeld(id, mode = 'idle') {
    const canvas = this.el.held;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const size = canvas.width;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, size, size);

    // The block in hand, low and left, so it frames the pickaxe without competing with it.
    ctx.save();
    ctx.globalAlpha = mode === 'mine' ? 0.55 : 0.95;
    ctx.drawImage(this.heldBlock, size * 0.02, size * 0.47, size * 0.46, size * 0.46);
    ctx.restore();

    // The arm, entering from the bottom-right corner under the fist.
    ctx.save();
    ctx.translate(size * 0.775, size * 0.731);
    ctx.rotate(0.88);
    ctx.fillStyle = '#b07b55';
    ctx.beginPath();
    ctx.roundRect(-size * 0.05, -size * 0.1, size * 0.42, size * 0.2, size * 0.03);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,226,196,0.18)';
    ctx.fillRect(-size * 0.04, -size * 0.1, size * 0.4, size * 0.036);
    ctx.fillStyle = 'rgba(84,48,28,0.26)';
    ctx.fillRect(-size * 0.04, size * 0.064, size * 0.4, size * 0.036);
    ctx.restore();

    // Everything from the shaft up is drawn in the pickaxe's own tilted frame.
    ctx.save();
    ctx.translate(size * 0.06, size * 0.06);
    ctx.rotate(-0.2);

    // Shaft: warm wood, a lit edge on the left and a shadowed edge on the right.
    ctx.fillStyle = '#6b4a2b';
    ctx.beginPath();
    ctx.roundRect(size * 0.44, size * 0.2, size * 0.125, size * 0.76, size * 0.032);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,236,205,0.18)';
    ctx.fillRect(size * 0.44, size * 0.2, size * 0.036, size * 0.76);
    ctx.fillStyle = 'rgba(30,16,8,0.26)';
    ctx.fillRect(size * 0.532, size * 0.2, size * 0.033, size * 0.76);

    // Head: a slate crescent with a bright top bevel and a dark underside.
    ctx.fillStyle = '#3f5666';
    ctx.beginPath();
    ctx.moveTo(size * 0.2, size * 0.2);
    ctx.quadraticCurveTo(size * 0.52, 0, size * 0.9, size * 0.15);
    ctx.lineTo(size * 0.83, size * 0.35);
    ctx.quadraticCurveTo(size * 0.52, size * 0.17, size * 0.27, size * 0.37);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(190,220,235,0.35)';
    ctx.beginPath();
    ctx.moveTo(size * 0.225, size * 0.21);
    ctx.quadraticCurveTo(size * 0.52, size * 0.035, size * 0.865, size * 0.16);
    ctx.lineTo(size * 0.83, size * 0.205);
    ctx.quadraticCurveTo(size * 0.52, size * 0.1, size * 0.255, size * 0.26);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(8,18,26,0.45)';
    ctx.lineWidth = size * 0.014;
    ctx.beginPath();
    ctx.moveTo(size * 0.27, size * 0.37);
    ctx.quadraticCurveTo(size * 0.52, size * 0.17, size * 0.83, size * 0.35);
    ctx.stroke();

    // Fist: palm behind the shaft, then four fingers crossing it, then the thumb over the top.
    ctx.fillStyle = '#c08a63';
    ctx.beginPath();
    ctx.roundRect(size * 0.455, size * 0.685, size * 0.22, size * 0.235, size * 0.03);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,226,196,0.2)';
    ctx.beginPath();
    ctx.roundRect(size * 0.455, size * 0.685, size * 0.22, size * 0.058, size * 0.026);
    ctx.fill();
    ctx.fillStyle = 'rgba(84,48,28,0.24)';
    ctx.fillRect(size * 0.643, size * 0.695, size * 0.032, size * 0.21);

    for (let finger = 0; finger < 4; finger += 1) {
      const y = size * (0.69 + finger * 0.052);
      ctx.fillStyle = finger % 2 === 0 ? '#c48f68' : '#bd8760';
      ctx.beginPath();
      ctx.roundRect(size * 0.39, y, size * 0.13, size * 0.045, size * 0.015);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,226,196,0.2)';
      ctx.fillRect(size * 0.39, y, size * 0.13, size * 0.008);
      ctx.fillStyle = 'rgba(84,48,28,0.3)';
      ctx.fillRect(size * 0.39, y + size * 0.037, size * 0.13, size * 0.008);
    }

    ctx.fillStyle = '#cb9871';
    ctx.beginPath();
    ctx.roundRect(size * 0.375, size * 0.628, size * 0.16, size * 0.062, size * 0.022);
    ctx.fill();
    ctx.fillStyle = 'rgba(84,48,28,0.3)';
    ctx.fillRect(size * 0.375, size * 0.681, size * 0.16, size * 0.009);
    ctx.restore();
  }

  /** Kick the held item; the CSS animation does the travel, this resets it so taps repeat. */
  swing(mode = 'mine') {
    const held = this.el.held;
    if (!held) return;
    held.classList.remove('swing', 'place');
    // Reading offsetWidth flushes the class change, so two quick swings both animate.
    void held.offsetWidth;
    held.classList.add(mode === 'place' ? 'place' : 'swing');
    clearTimeout(this.swingTimer);
    this.swingTimer = setTimeout(() => held.classList.remove('swing', 'place'), 150);
  }

  /** Write a field only when it changed. The diff is what keeps the loop free. */
  set(key, node, value) {
    if (!node) return;
    if (this.shown[key] === value) return;
    this.shown[key] = value;
    node.textContent = value;
  }

  update(state) {
    // Integrity: the one number that is the whole twist, so it also drives three state classes.
    const pct = Math.max(0, Math.min(100, Math.round(state.integrity)));
    if (this.shown.pct !== pct) {
      this.shown.pct = pct;
      if (this.el.value) this.el.value.textContent = String(pct);
      if (this.el.fill) this.el.fill.style.width = `${pct}%`;
      if (this.el.bar) this.el.bar.setAttribute('aria-valuenow', String(pct));
      const tier = tierOf(pct);
      if (this.shown.tier !== tier) {
        this.shown.tier = tier;
        if (this.el.panel) {
          this.el.panel.classList.toggle('warn', tier === 'warn');
          this.el.panel.classList.toggle('crit', tier === 'crit');
        }
        if (this.el.status) {
          this.el.status.textContent = TIER_LABEL[tier];
          this.el.status.setAttribute('title', TIER_NOTE[tier]);
        }
      }
    }

    // Cells left are counted exactly, while the percentage is rounded: both are shown, so the
    // exact pair needs its own diff or it would lag behind whenever the rounding holds still.
    this.set('cells', this.el.cells, `${state.cells} / ${state.totalCells}`);

    // How many edge blocks are marked, and how long until the next one is.
    const edgeCount = `${state.front} edge${state.front === 1 ? '' : 's'}`;
    this.set('edges', this.el.front, edgeCount);

    const seconds = `${Math.max(0, state.nextIn).toFixed(1)}s`;
    this.set('nextIn', this.el.nextIn, seconds);

    // The countdown bar drains continuously, not in tenths, so it is measured separately.
    const span = Math.max(0.01, state.gap);
    const drained = Math.round(Math.min(100, Math.max(0, (1 - state.nextIn / span) * 100)));
    if (this.shown.drained !== drained) {
      this.shown.drained = drained;
      if (this.el.nextFill) this.el.nextFill.style.width = `${drained}%`;
    }

    // The goal readout: blocks to the beacon, or LIT once it is behind you.
    const near = state.beaconDistance <= 0;
    const charged = state.embers >= state.maxEmbers;
    const goalKey = `${state.beaconDistance}|${state.embers}`;
    if (this.shown.goal !== goalKey) {
      this.shown.goal = goalKey;
      if (this.el.beaconValue) {
        this.el.beaconValue.textContent = near ? 'LIT' : String(state.beaconDistance);
      }
      if (this.el.beacon) this.el.beacon.classList.toggle('ready', charged && !near);
      if (this.el.beaconNote) {
        this.el.beaconNote.textContent = near
          ? 'The beam is open'
          : charged
            ? 'Press E at the core'
            : 'Mine embers, bridge out';
      }
    }

    if (this.shown.embers !== state.embers) {
      this.shown.embers = state.embers;
      this.el.embers.forEach((pip, index) => {
        pip.classList.toggle('lit', index < state.embers);
      });
    }

    // Selected slot: a class on the slot, a label under the bar, and a fresh held item.
    if (this.shown.slot !== state.slot) {
      this.shown.slot = state.slot;
      this.slots.forEach((slot, index) => slot.node.classList.toggle('active', index === state.slot));
      const id = HOTBAR[state.slot];
      if (this.el.hotbarLabel) {
        this.el.hotbarLabel.textContent = `${BLOCKS[id].name} · slot ${state.slot + 1}/${HOTBAR.length}`;
      }
      this.paintHeld(id);
      this.drawHeld(id, 'idle');
    }

    // Counts: the only part of the hotbar that ever changes.
    for (let index = 0; index < this.slots.length; index += 1) {
      const slot = this.slots[index];
      const amount = state.counts[index] ?? 0;
      if (this.shown[`c${index}`] === amount) continue;
      this.shown[`c${index}`] = amount;
      slot.count.textContent = String(amount);
      slot.node.classList.toggle('empty', amount <= 0);
    }

    this.set('time', this.el.time, formatClock(state.time));
    this.set('fell', this.el.fallen, String(state.fallen));
    this.set('fixed', this.el.repaired, String(state.repaired));

    const gold = state.gold ?? 0;
    if (this.shown.gold !== gold) {
      this.shown.gold = gold;
      if (this.el.gold) {
        this.el.gold.textContent = String(gold);
        const badge = this.el.gold.parentElement;
        if (badge) badge.classList.toggle('has', gold > 0);
      }
    }

    if (this.shown.hint !== state.showHint) {
      this.shown.hint = state.showHint;
      if (this.el.hint) this.el.hint.style.opacity = state.showHint ? '1' : '0';
    }

    // The red vignette only ever beats during play; the end card leaves it off.
    const alarm = Boolean(state.alarm) && state.mode === 'play';
    if (this.shown.alarm !== alarm) {
      this.shown.alarm = alarm;
      if (this.el.danger) this.el.danger.classList.toggle('on', alarm);
    }
  }

  /** A short note on the right: pickups, repairs, refusals. At most four are alive at once. */
  toast(text, kind = '') {
    if (this.silent || !this.el.toasts) return;
    const note = document.createElement('div');
    note.className = kind ? `toast ${kind}` : 'toast';
    note.setAttribute('role', 'status');
    note.textContent = text;
    this.el.toasts.append(note);
    while (this.el.toasts.children.length > 4) {
      this.el.toasts.firstElementChild.remove();
    }
    setTimeout(() => note.remove(), 3100);
  }

  /** The one line across the top, for events the player must not miss. */
  banner(text, crit = false) {
    if (this.silent || !this.el.banner) return;
    this.el.banner.textContent = text;
    this.el.banner.classList.toggle('crit', Boolean(crit));
    this.el.banner.classList.add('on');
    clearTimeout(this.bannerTimer);
    this.bannerTimer = setTimeout(() => {
      if (this.el.banner) this.el.banner.classList.remove('on');
    }, 2400);
  }

  /** The centre prompt: a hint line, or the go-ahead when the beacon can be lit. */
  prompt(html, go = false) {
    const node = this.el.prompt;
    if (!node) return;
    if (!html) {
      node.classList.remove('on', 'go');
      return;
    }
    node.innerHTML = html;
    node.classList.add('on');
    node.classList.toggle('go', Boolean(go));
  }

  setCrosshair(mining) {
    if (!this.el.crosshair) return;
    this.el.crosshair.classList.toggle('mine', Boolean(mining));
  }

  /** Shake a slot that has run out, so a refused placement points at its cause. */
  denySlot(index) {
    const slot = this.slots[index];
    if (!slot) return;
    slot.node.classList.remove('deny');
    void slot.node.offsetWidth;
    slot.node.classList.add('deny');
  }

  /** One red frame when the keep loses ground. */
  flash() {
    const node = this.el.flash;
    if (!node) return;
    node.classList.remove('on');
    void node.offsetWidth;
    node.classList.add('on');
  }

  setBest(value) {
    const text = Number.isFinite(value) ? `${Math.round(value)}%` : '--';
    if (this.el.best) this.el.best.textContent = text;
    if (this.el.endBest) this.el.endBest.textContent = text;
  }

  /** The play HUD is hidden on every screen that is not the run itself. */
  setHudVisible(visible) {
    const hud = byId('hud');
    if (hud) hud.style.opacity = visible ? '1' : '0';
    if (this.el.held) this.el.held.style.opacity = visible ? '1' : '0';
  }

  showTitle(best) {
    this.setHudVisible(false);
    if (this.el.title) this.el.title.classList.remove('hidden');
    if (this.el.pause) this.el.pause.classList.add('hidden');
    if (this.el.end) this.el.end.classList.add('hidden');
    this.prompt(null);
    this.setBest(best);
  }

  showPause(open) {
    if (this.el.pause) this.el.pause.classList.toggle('hidden', !open);
    this.setHudVisible(!open);
  }

  /**
   * The win and the loss share one card. The mark, the kicker, the title and the copy carry the
   * outcome; the three numbers under them carry the run.
   */
  showEnd(result) {
    this.setHudVisible(false);
    if (this.el.end) this.el.end.classList.remove('hidden');
    if (this.el.pause) this.el.pause.classList.add('hidden');
    this.prompt(null);

    const fell = result.reason === 'void';
    if (this.el.endMark) {
      this.el.endMark.textContent = result.win ? '\u2726' : '\u2715';
      this.el.endMark.classList.toggle('bad', !result.win);
    }
    if (this.el.endKicker) {
      this.el.endKicker.textContent = result.win ? 'Beacon lit' : fell ? 'You fell' : 'Keep lost';
    }
    if (this.el.endTitle) {
      this.el.endTitle.textContent = result.win ? 'The sky answers' : 'The keep fell';
    }
    if (this.el.endText) {
      this.el.endText.textContent = result.win
        ? 'The beam bites through the haze and the keep holds. You bought the island another dawn.'
        : fell
          ? 'One step too far past the edge, and the void took you whole. The keep is still falling without you.'
          : 'The last turf slipped away. Nothing is left to stand on, and nothing left to light.';
    }
    if (this.el.endIntegrity) this.el.endIntegrity.textContent = `${Math.round(result.integrity)}%`;
    if (this.el.endTime) this.el.endTime.textContent = formatClock(result.time);
    if (this.el.endEmbers) this.el.endEmbers.textContent = `${result.embers}/3`;
    this.setBest(result.best);
  }
}
