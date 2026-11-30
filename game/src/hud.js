// SKYFALL KEEP's interface lives here: the cards, the pips, the captions and the two painted
// canvases. index.html carries the layout, this module fills it in, flips the state classes and
// runs the title, pause and end screens.
//
// The frame is kept cheap twice over. Every write goes through a small memo, so a label that has
// not moved does not touch the DOM at all. And the seven isometric block icons — the only expensive
// thing on the bar — are painted once when the bar is built, because their art never changes; only
// the counts over them do.

import { BEACON_EMBERS, HEARTS, BLOCKS, CRUMBLE, HOTBAR, ID, UPGRADES } from './config.js';

/** Looking an id up is allowed to fail: a missing decoration must never break a frame. */
const node = (id) => document.getElementById(id);

/** True when the node exists; used before every optional write. */
const there = (n) => Boolean(n);

/** Zero-padded number for the clock. */
const pad = (n) => String(n).padStart(2, '0');

/** Seconds as m:ss — a run never reaches an hour, so two fields are enough. */
export function formatClock(seconds) {
  const total = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  return `${Math.floor(total / 60)}:${pad(total % 60)}`;
}

/**
 * One block as a little cube seen from the corner: a lozenge on top, a shaded cheek on the left and
 * a lit one on the right. Each cheek carries a squeezed copy of its atlas tile, clipped to the
 * parallelogram. The result is a fresh canvas, safe for the caller to keep.
 */
export function isoBlock(atlas, id, size = 96) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  stampBlock(canvas.getContext('2d'), atlas, id, size);
  return canvas;
}

/**
 * The cube painter, taking a context instead of making a canvas, so the held-item stamp can reuse it
 * whenever the selected slot changes.
 */
function stampBlock(ctx, atlas, id, size) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, size, size);

  const block = BLOCKS[id];
  if (!block || !atlas || !atlas.tiles) return;
  ctx.imageSmoothingEnabled = false;

  const unit = (n) => size * n;
  const mid = unit(0.5);
  const wing = unit(0.39);
  const slant = wing * 0.5; // rise from the near corner of the top face to its far one
  const lip = unit(0.06);
  const drop = unit(0.34);

  // A face is the parallelogram p0 + u·s + v·t over [0,1]², with its tile mapped in by an affine
  // transform and the path clipped to the same shape.
  const cheeks = [
    {
      tile: block.top,
      at: [mid - wing, lip + slant],
      right: [wing, -slant],
      down: [wing, slant],
      tint: 0,
      ink: false,
    },
    {
      tile: block.side,
      at: [mid - wing, lip + slant],
      right: [wing, slant],
      down: [0, drop],
      tint: 0.22,
      ink: true,
    },
    {
      tile: block.side,
      at: [mid, lip + slant * 2],
      right: [wing, -slant],
      down: [0, drop],
      tint: 0.06,
      ink: false,
    },
  ];

  for (const cheek of cheeks) {
    const tile = atlas.tiles[cheek.tile];
    if (!tile) continue;
    const [x, y] = cheek.at;
    const [u, v] = cheek.right;
    const [w, z] = cheek.down;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + u, y + v);
    ctx.lineTo(x + u + w, y + v + z);
    ctx.lineTo(x + w, y + z);
    ctx.closePath();
    ctx.clip();
    ctx.setTransform(u, v, w, z, x, y);
    ctx.drawImage(tile, 0, 0, 32, 32, 0, 0, 1, 1);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = cheek.ink
      ? `rgba(4,10,16,${cheek.tint})`
      : `rgba(255,248,232,${cheek.tint})`;
    ctx.fillRect(0, 0, size, size);
    ctx.restore();
  }

  // Embers and ore get a warm halo; without it, at bar size, an ember reads as a plain amber
  // square next to the turf.
  if (block.glow) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const halo = ctx.createRadialGradient(mid, unit(0.5), unit(0.05), mid, unit(0.5), unit(0.5));
    halo.addColorStop(0, 'rgba(255,190,110,0.34)');
    halo.addColorStop(1, 'rgba(255,140,60,0)');
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, size, size);
    ctx.restore();
  }
}

/** The two tool ids: they fill a hotbar slot but have no block to stamp. */
const toolOf = (id) => (id === ID.SWORD ? 'sword' : id === ID.PICKAXE ? 'pickaxe' : null);

/**
 * A tool slot's icon: the same shapes the hand draws, painted small enough for the bar. Tools are
 * not blocks, so stamping an atlas tile would have shown turf in the sword's slot.
 */
export function toolIcon(weapon, size = 80) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const u = (n) => size * n;

  if (weapon === 'sword') {
    ctx.save();
    ctx.translate(u(0.5), u(0.52));
    ctx.rotate(-0.72);

    // Blade, with a dark spine and a lit edge.
    ctx.fillStyle = '#5fd3e2';
    ctx.fillRect(-u(0.075), -u(0.42), u(0.15), u(0.62));
    ctx.fillStyle = 'rgba(12,60,66,0.42)';
    ctx.fillRect(-u(0.075), -u(0.42), u(0.04), u(0.62));
    ctx.fillStyle = 'rgba(255,255,255,0.42)';
    ctx.fillRect(u(0.03), -u(0.42), u(0.035), u(0.62));

    // Tip.
    ctx.fillStyle = '#5fd3e2';
    ctx.beginPath();
    ctx.moveTo(-u(0.075), -u(0.42));
    ctx.lineTo(u(0.075), -u(0.42));
    ctx.lineTo(0, -u(0.54));
    ctx.closePath();
    ctx.fill();

    // Guard, grip, pommel.
    ctx.fillStyle = '#2f8a7b';
    ctx.fillRect(-u(0.2), u(0.2), u(0.4), u(0.075));
    ctx.fillStyle = '#6b4a2b';
    ctx.fillRect(-u(0.055), u(0.275), u(0.11), u(0.2));
    ctx.fillStyle = '#2f8a7b';
    ctx.beginPath();
    ctx.arc(0, u(0.5), u(0.07), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  } else {
    ctx.save();
    ctx.translate(u(0.5), u(0.52));
    ctx.rotate(-0.45);

    // Shaft.
    ctx.fillStyle = '#6b4a2b';
    ctx.fillRect(-u(0.055), -u(0.2), u(0.11), u(0.66));
    ctx.fillStyle = 'rgba(255,236,205,0.22)';
    ctx.fillRect(-u(0.055), -u(0.2), u(0.035), u(0.66));

    // Head: a slate crescent with a bright bevel.
    ctx.fillStyle = '#3f5666';
    ctx.beginPath();
    ctx.moveTo(-u(0.34), -u(0.14));
    ctx.quadraticCurveTo(0, -u(0.46), u(0.34), -u(0.14));
    ctx.lineTo(u(0.27), u(0.02));
    ctx.quadraticCurveTo(0, -u(0.24), -u(0.27), u(0.02));
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(190,220,235,0.36)';
    ctx.beginPath();
    ctx.moveTo(-u(0.3), -u(0.14));
    ctx.quadraticCurveTo(0, -u(0.42), u(0.3), -u(0.14));
    ctx.lineTo(u(0.27), -u(0.08));
    ctx.quadraticCurveTo(0, -u(0.34), -u(0.27), -u(0.08));
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  return canvas;
}

/** The three integrity bands, split where the sky splits. */
function bandOf(pct) {
  if (pct < CRUMBLE.danger) return 'crit';
  if (pct < CRUMBLE.duskAt) return 'warn';
  return 'good';
}

const BAND_LABEL = { good: 'Holding', warn: 'Failing', crit: 'Breaking up' };
const BAND_NOTE = {
  good: 'The keep is holding',
  warn: 'Repair the rim with blocks',
  crit: 'The keep is coming apart',
};

/** Every node the HUD talks to, by the name this file calls it. */
const NODE_IDS = {
  panel: 'integrity',
  value: 'integrity-value',
  fill: 'integrity-fill',
  bar: 'integrity-bar',
  status: 'integrity-status',
  cells: 'integrity-cells',
  front: 'front-count',
  nextIn: 'collapse-time',
  nextFill: 'collapse-fill',
  beacon: 'beacon-count',
  beaconValue: 'beacon-count-value',
  beaconNote: 'beacon-note',
  time: 'stat-time',
  fallen: 'stat-fallen',
  repaired: 'stat-repaired',
  gold: 'gold-count',
  hotbar: 'hotbar',
  hotbarLabel: 'hotbar-label',
  hint: 'hint',
  prompt: 'prompt',
  banner: 'banner',
  toasts: 'toasts',
  crosshair: 'crosshair',
  held: 'held',
  danger: 'danger',
  flash: 'flash',
  title: 'screen-title',
  pause: 'screen-pause',
  end: 'screen-end',
  best: 'best-value',
  endBest: 'end-best',
  endMark: 'end-mark',
  endKicker: 'end-kicker',
  endTitle: 'end-title',
  endText: 'end-text',
  endIntegrity: 'end-integrity',
  endTime: 'end-time',
  endEmbers: 'end-embers',
  winAwards: 'win-awards',
  earnedTitle: 'earned-title',
  earnedSubtitle: 'earned-subtitle',
  scoreBreakdown: 'score-breakdown',
  totalScore: 'total-score',
  scoreRecord: 'score-record',
  upgradeList: 'upgrade-list',
  hearts: 'hearts',
  heartCount: 'heart-count',
  emberCount: 'ember-count',
};

export class Hud {
  constructor(atlas) {
    this.atlas = atlas;
    this.el = {};
    for (const [name, id] of Object.entries(NODE_IDS)) this.el[name] = node(id);
    this.el.embers = Array.from(document.querySelectorAll('[data-ember]'));
    this.el.heartIcons = Array.from(document.querySelectorAll('[data-heart]'));

    /** Last value written per field, so update() can skip unchanged writes. */
    this.memo = {};
    /** Hotbar buttons, each with the count node it owns. */
    this.cells = [];
    /** Rows for the compact gold-upgrade panel. */
    this.upgradeRows = [];
    this.bannerTimer = 0;
    this.swingTimer = 0;
    /** Staged captures raise this so a fading toast never lands in a screenshot. */
    this.silent = false;
    /** Which tool the hand draws: 'pickaxe' by default, 'sword' in the mine shot. */
    this.heldWeapon = 'pickaxe';
    /** The selected block is painted into this small canvas once per slot change. */
    this.cache = document.createElement('canvas');
    this.cache.width = 240;
    this.cache.height = 240;

    this.buildBar();
    this.buildUpgrades();
    this.paintCache(HOTBAR[0]);
  }

  /** Build the seven slots once: key cap, cube icon, count. Only counts move afterwards. */
  buildBar() {
    if (!there(this.el.hotbar)) return;
    const batch = document.createDocumentFragment();

    HOTBAR.forEach((id, index) => {
      const cell = document.createElement('div');
      cell.className = 'slot';
      cell.setAttribute('role', 'button');
      cell.setAttribute('aria-label', `${index + 1}: ${BLOCKS[id].name}`);

      const cap = document.createElement('span');
      cap.className = 'slot__key';
      cap.textContent = String(index + 1);

      const tool = toolOf(id);
      const icon = tool ? toolIcon(tool, 80) : isoBlock(this.atlas, id, 80);
      icon.setAttribute('aria-hidden', 'true');

      // A tool is never used up, so its slot carries no count at all.
      const count = document.createElement('span');
      count.className = 'slot__count';
      count.textContent = tool ? '' : '0';

      cell.append(cap, icon, count);
      batch.append(cell);
      this.cells.push({ id, node: cell, count });
    });

    this.el.hotbar.append(batch);
  }

  /** Build the three purchase rows once; per-frame updates only touch their status labels. */
  buildUpgrades() {
    if (!there(this.el.upgradeList)) return;
    const batch = document.createDocumentFragment();
    for (const upgrade of UPGRADES) {
      const row = document.createElement('div');
      row.className = 'upgrade-row';
      row.id = `upgrade-${upgrade.id}`;

      const key = document.createElement('kbd');
      key.className = 'upgrade-row__key';
      key.textContent = upgrade.key;

      const copy = document.createElement('span');
      copy.className = 'upgrade-row__copy';
      const title = document.createElement('b');
      title.textContent = upgrade.label;
      const effect = document.createElement('small');
      effect.textContent = upgrade.effect;
      copy.append(title, effect);

      const detail = document.createElement('span');
      detail.className = 'upgrade-row__detail';
      const cost = document.createElement('b');
      cost.className = 'upgrade-row__cost';
      cost.textContent = `${upgrade.cost}g`;
      const status = document.createElement('small');
      status.className = 'upgrade-row__status';
      status.textContent = 'READY';
      detail.append(cost, status);

      row.append(key, copy, detail);
      batch.append(row);
      this.upgradeRows.push({ ...upgrade, node: row, status });
    }
    this.el.upgradeList.append(batch);
  }

  /** Repaint the held-block stamp into its cache canvas; a tool leaves it empty. */
  paintCache(id) {
    const ctx = this.cache.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.cache.width, this.cache.height);
    if (toolOf(id)) return;
    stampBlock(ctx, this.atlas, id, this.cache.width);
  }

  /**
   * The hand: the chosen block low on the left, the pickaxe laid across the lower right. All of it
   * is shapes rather than sprites, so it stays sharp at any capture size.
   */
  drawHeld(id, mode = 'idle') {
    const canvas = this.el.held;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const size = canvas.width;
    const u = (n) => size * n;

    // A rounded slab or band in canvas units. paint is applied just before the fill, matching a
    // plain fillStyle-then-fill pair.
    const slab = (x, y, w, h, r, paint) => {
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, r);
      if (paint !== undefined) ctx.fillStyle = paint;
      ctx.fill();
    };
    const band = (x, y, w, h, paint) => {
      ctx.fillStyle = paint;
      ctx.fillRect(x, y, w, h);
    };

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, size, size);

    // Whichever tool the selected slot is, the hand carries it; otherwise the selected block is in
    // the left hand and the standing tool (the pickaxe) is across the lower right.
    const selectedTool = toolOf(id);
    const weapon = selectedTool ?? this.heldWeapon;

    // The block in hand, low and left: it frames the pickaxe without arguing with it.
    if (!selectedTool) {
      ctx.save();
      ctx.globalAlpha = mode === 'mine' ? 0.55 : 0.95;
      ctx.drawImage(this.cache, u(0.02), u(0.47), u(0.46), u(0.46));
      ctx.restore();
    }

    // The forearm, entering from the bottom-right corner under the fist.
    ctx.save();
    ctx.translate(u(0.775), u(0.731));
    ctx.rotate(0.88);
    slab(-u(0.05), -u(0.1), u(0.42), u(0.2), u(0.03), '#b07b55');
    band(-u(0.04), -u(0.1), u(0.4), u(0.036), 'rgba(255,226,196,0.18)');
    band(-u(0.04), u(0.064), u(0.4), u(0.036), 'rgba(84,48,28,0.26)');
    ctx.restore();

    if (weapon === 'sword') {
      // Sword: a long cyan blade diagonal across the frame, hilt in the fist.
      ctx.save();
      ctx.translate(u(0.74), u(0.78));
      ctx.rotate(-0.95);

      // Blade.
      slab(-u(0.06), -u(0.78), u(0.13), u(0.92), u(0.025), '#5fd3e2');
      band(-u(0.06), -u(0.78), u(0.03), u(0.92), 'rgba(12,60,66,0.38)');
      band(u(0.04), -u(0.78), u(0.03), u(0.92), 'rgba(255,255,255,0.28)');

      // Tip.
      ctx.fillStyle = '#5fd3e2';
      ctx.beginPath();
      ctx.moveTo(-u(0.06), -u(0.78));
      ctx.lineTo(u(0.07), -u(0.78));
      ctx.lineTo(u(0.005), -u(0.9));
      ctx.closePath();
      ctx.fill();

      // Guard.
      slab(-u(0.2), u(0.06), u(0.4), u(0.07), u(0.02), '#2f8a7b');
      // Hilt.
      slab(-u(0.055), u(0.13), u(0.11), u(0.26), u(0.02), '#6b4a2b');
      band(-u(0.055), u(0.13), u(0.03), u(0.26), 'rgba(255,236,205,0.18)');
      // Pommel.
      slab(-u(0.075), u(0.39), u(0.15), u(0.09), u(0.025), '#2f8a7b');

      // Fist wrapping the hilt.
      slab(-u(0.09), u(0.16), u(0.18), u(0.2), u(0.03), '#c08a63');
      slab(-u(0.09), u(0.16), u(0.18), u(0.05), u(0.026), 'rgba(255,226,196,0.2)');
      for (let finger = 0; finger < 4; finger += 1) {
        const y = u(0.18 + finger * 0.048);
        slab(-u(0.16), y, u(0.12), u(0.04), u(0.015), finger % 2 === 0 ? '#c48f68' : '#bd8760');
      }
      ctx.restore();
    } else {
      // From the shaft up, draw in the pickaxe's own tilted frame.
      ctx.save();
      ctx.translate(u(0.06), u(0.06));
      ctx.rotate(-0.2);

      // Shaft: warm wood, lit along its left edge and shadowed along its right.
      slab(u(0.44), u(0.2), u(0.125), u(0.76), u(0.032), '#6b4a2b');
      band(u(0.44), u(0.2), u(0.036), u(0.76), 'rgba(255,236,205,0.18)');
      band(u(0.532), u(0.2), u(0.033), u(0.76), 'rgba(30,16,8,0.26)');

      // Head: a slate crescent, a bright bevel above and a dark stroke below.
      ctx.fillStyle = '#3f5666';
      ctx.beginPath();
      ctx.moveTo(u(0.2), u(0.2));
      ctx.quadraticCurveTo(u(0.52), 0, u(0.9), u(0.15));
      ctx.lineTo(u(0.83), u(0.35));
      ctx.quadraticCurveTo(u(0.52), u(0.17), u(0.27), u(0.37));
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = 'rgba(190,220,235,0.35)';
      ctx.beginPath();
      ctx.moveTo(u(0.225), u(0.21));
      ctx.quadraticCurveTo(u(0.52), u(0.035), u(0.865), u(0.16));
      ctx.lineTo(u(0.83), u(0.205));
      ctx.quadraticCurveTo(u(0.52), u(0.1), u(0.255), u(0.26));
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = 'rgba(8,18,26,0.45)';
      ctx.lineWidth = u(0.014);
      ctx.beginPath();
      ctx.moveTo(u(0.27), u(0.37));
      ctx.quadraticCurveTo(u(0.52), u(0.17), u(0.83), u(0.35));
      ctx.stroke();

      // Fist: palm behind the shaft, four fingers wrapping it, thumb laid on top.
      slab(u(0.455), u(0.685), u(0.22), u(0.235), u(0.03), '#c08a63');
      slab(u(0.455), u(0.685), u(0.22), u(0.058), u(0.026), 'rgba(255,226,196,0.2)');
      band(u(0.643), u(0.695), u(0.032), u(0.21), 'rgba(84,48,28,0.24)');

      for (let finger = 0; finger < 4; finger += 1) {
        const y = u(0.69 + finger * 0.052);
        slab(u(0.39), y, u(0.13), u(0.045), u(0.015), finger % 2 === 0 ? '#c48f68' : '#bd8760');
        band(u(0.39), y, u(0.13), u(0.008), 'rgba(255,226,196,0.2)');
        band(u(0.39), y + u(0.037), u(0.13), u(0.008), 'rgba(84,48,28,0.3)');
      }

      slab(u(0.375), u(0.628), u(0.16), u(0.062), u(0.022), '#cb9871');
      band(u(0.375), u(0.681), u(0.16), u(0.009), 'rgba(84,48,28,0.3)');
      ctx.restore();
    }
  }

  /** Switch the tool the hand draws, repainting the held canvas with the current slot. */
  setHeldWeapon(weapon) {
    this.heldWeapon = weapon === 'sword' ? 'sword' : 'pickaxe';
  }

  /** Kick the held item. The class is cleared first so two quick taps animate twice. */
  swing(mode = 'mine') {
    const held = this.el.held;
    if (!held) return;
    held.classList.remove('swing', 'place');
    // Reading offsetWidth flushes the removal, so back-to-back swings both play.
    void held.offsetWidth;
    held.classList.add(mode === 'place' ? 'place' : 'swing');
    clearTimeout(this.swingTimer);
    this.swingTimer = setTimeout(() => held.classList.remove('swing', 'place'), 150);
  }

  /** Write a node's text only when the value actually changed. */
  set(key, target, value) {
    if (!target) return;
    if (this.memo[key] === value) return;
    this.memo[key] = value;
    target.textContent = value;
  }

  update(state) {
    if (this.memo.hearts !== state.hearts) {
      this.memo.hearts = state.hearts;
      this.el.heartIcons.forEach((heart, index) => {
        const empty = index >= state.hearts;
        heart.classList.toggle('empty', empty);
        heart.textContent = empty ? '♡' : '♥';
      });
      this.set('heartCount', this.el.heartCount, `${state.hearts}/${HEARTS}`);
      this.el.hearts?.setAttribute('aria-label', `${state.hearts} of ${HEARTS} hearts remaining`);
    }
    // Integrity is the twist, so its number drives a width, an ARIA value and three state classes.
    const pct = Math.max(0, Math.min(100, Math.round(state.integrity)));
    if (this.memo.pct !== pct) {
      this.memo.pct = pct;
      if (this.el.value) this.el.value.textContent = String(pct);
      if (this.el.fill) this.el.fill.style.width = `${pct}%`;
      if (this.el.bar) this.el.bar.setAttribute('aria-valuenow', String(pct));

      const band = bandOf(pct);
      if (this.memo.band !== band) {
        this.memo.band = band;
        if (this.el.panel) {
          this.el.panel.classList.toggle('warn', band === 'warn');
          this.el.panel.classList.toggle('crit', band === 'crit');
        }
        if (this.el.status) {
          this.el.status.textContent = BAND_LABEL[band];
          this.el.status.setAttribute('title', BAND_NOTE[band]);
        }
      }
    }

    // Cells are exact while the percentage is rounded, so the pair needs its own memo or it would
    // stop updating whenever the rounding stood still.
    this.set('cells', this.el.cells, `${state.cells} / ${state.totalCells}`);

    // The live front and the countdown to the next mark.
    const edgeText = `${state.front} edge${state.front === 1 ? '' : 's'}`;
    this.set('edges', this.el.front, edgeText);

    const countdown = `${Math.max(0, state.nextIn).toFixed(1)}s`;
    this.set('nextIn', this.el.nextIn, countdown);

    // The countdown track drains continuously, so it is measured rather than keyed to tenths.
    const gap = Math.max(0.01, state.gap);
    const drained = Math.round(Math.min(100, Math.max(0, (1 - state.nextIn / gap) * 100)));
    if (this.memo.drained !== drained) {
      this.memo.drained = drained;
      if (this.el.nextFill) this.el.nextFill.style.width = `${drained}%`;
    }

    // The objective: blocks left to the beacon, or LIT once it is behind you.
    const lit = state.beaconDistance <= 0;
    const charged = state.embers >= state.maxEmbers;
    const goal = `${state.beaconDistance}|${state.embers}`;
    if (this.memo.goal !== goal) {
      this.memo.goal = goal;
      if (this.el.beaconValue) {
        this.el.beaconValue.textContent = lit ? 'LIT' : String(state.beaconDistance);
      }
      if (this.el.beacon) this.el.beacon.classList.toggle('ready', charged && !lit);
      if (this.el.beaconNote) {
        this.el.beaconNote.textContent = lit
          ? 'The beam is open'
          : charged
            ? 'Press E at the core'
            : `Mine ${state.maxEmbers} embers, bridge out`;
      }
    }

    if (this.memo.embers !== state.embers) {
      this.memo.embers = state.embers;
      this.set('emberCount', this.el.emberCount, `Embers ${state.embers}/${state.maxEmbers}`);
      this.el.embers.forEach((pip, index) => {
        pip.classList.toggle('lit', index < state.embers);
      });
    }

    // A new slot means a class on the button, a caption under the bar and a fresh held item.
    if (this.memo.slot !== state.slot) {
      this.memo.slot = state.slot;
      this.cells.forEach((cell, index) => cell.node.classList.toggle('active', index === state.slot));
      const id = HOTBAR[state.slot];
      if (this.el.hotbarLabel) {
        this.el.hotbarLabel.textContent = `${BLOCKS[id].name} · slot ${state.slot + 1}/${HOTBAR.length}`;
      }
      this.paintCache(id);
      this.drawHeld(id, 'idle');
    }

    // Counts are the only part of the bar that ever moves. A tool slot has no count and is never
    // emptied: the pickaxe and the sword are not stock, they are what the hand holds.
    for (let index = 0; index < this.cells.length; index += 1) {
      const cell = this.cells[index];
      const tool = toolOf(HOTBAR[index]);
      const amount = tool ? null : (state.counts[index] ?? 0);
      if (this.memo[`c${index}`] === amount) continue;
      this.memo[`c${index}`] = amount;
      cell.count.textContent = tool ? '' : String(amount);
      cell.node.classList.toggle('empty', !tool && amount <= 0);
    }

    this.set('time', this.el.time, formatClock(state.time));
    this.set('fell', this.el.fallen, String(state.fallen));
    this.set('fixed', this.el.repaired, String(state.repaired));

    const gold = state.gold ?? 0;
    if (this.memo.gold !== gold) {
      this.memo.gold = gold;
      if (this.el.gold) {
        this.el.gold.textContent = String(gold);
        const badge = this.el.gold.parentElement;
        if (badge) badge.classList.toggle('has', gold > 0);
      }
    }

    for (const upgrade of this.upgradeRows) {
      const bought = Boolean(state.upgrades && state.upgrades[upgrade.id]);
      const reinforceFull = upgrade.id === 'reinforce' && pct >= 100;
      const active = upgrade.id === 'swiftPick' && state.swiftPickRemaining > 0;
      const canUse = !bought && !reinforceFull;
      const affordable = canUse && gold >= upgrade.cost;
      upgrade.node.classList.toggle('affordable', affordable);
      upgrade.node.classList.toggle('owned', bought);

      let label;
      if (active) label = `ACTIVE · ${Math.ceil(state.swiftPickRemaining)}s`;
      else if (bought) label = 'USED';
      else if (reinforceFull) label = 'FULL';
      else if (gold >= upgrade.cost) label = 'READY';
      else label = `NEED ${upgrade.cost - gold}`;
      this.set(`upgrade-${upgrade.id}`, upgrade.status, label);
    }

    if (this.memo.hint !== state.showHint) {
      this.memo.hint = state.showHint;
      if (this.el.hint) this.el.hint.style.opacity = state.showHint ? '1' : '0';
    }

    // The red vignette only beats during play; the end card leaves it off.
    const alarm = Boolean(state.alarm) && state.mode === 'play';
    if (this.memo.alarm !== alarm) {
      this.memo.alarm = alarm;
      if (this.el.danger) this.el.danger.classList.toggle('on', alarm);
    }
  }

  /** A brief note at the right for pickups, repairs and refusals. Four alive at most. */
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

  /** One line across the top for events the player must not miss. */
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

  /** The centre prompt: an onboarding nudge, or the go-ahead at the beacon. */
  prompt(html, go = false) {
    const line = this.el.prompt;
    if (!line) return;
    if (!html) {
      line.classList.remove('on', 'go');
      return;
    }
    line.innerHTML = html;
    line.classList.add('on');
    line.classList.toggle('go', Boolean(go));
  }

  setCrosshair(mining) {
    if (!this.el.crosshair) return;
    this.el.crosshair.classList.toggle('mine', Boolean(mining));
  }

  /** Shake an empty slot, so a refused placement points at what ran out. */
  denySlot(index) {
    const cell = this.cells[index];
    if (!cell) return;
    cell.node.classList.remove('deny');
    void cell.node.offsetWidth;
    cell.node.classList.add('deny');
  }

  /** One red frame when the keep loses ground. */
  flash() {
    const flash = this.el.flash;
    if (!flash) return;
    flash.classList.remove('on');
    void flash.offsetWidth;
    flash.classList.add('on');
  }

  setBest(value) {
    const text = Number.isFinite(value) ? `${Math.round(value)}%` : '--';
    if (this.el.best) this.el.best.textContent = text;
    if (this.el.endBest) this.el.endBest.textContent = text;
  }

  /** The play HUD is hidden on every screen that is not the run itself. */
  setHudVisible(visible) {
    const hud = node('hud');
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
   * Win and loss share one card: the mark, kicker, title and copy carry the outcome, the three
   * numbers under them carry the run.
   */
  showEnd(result) {
    this.setHudVisible(false);
    if (this.el.end) this.el.end.classList.toggle('screen--win', result.win);
    if (this.el.end) this.el.end.classList.remove('hidden');
    if (this.el.pause) this.el.pause.classList.add('hidden');
    this.prompt(null);

    const fell = result.reason === 'void';
    const attacked = result.reason === 'zombie';
    if (this.el.endMark) {
      this.el.endMark.textContent = result.win ? '\u2726' : '\u2715';
      this.el.endMark.classList.toggle('bad', !result.win);
    }
    if (this.el.endKicker) {
      this.el.endKicker.textContent = result.win ? 'Beacon lit' : fell ? 'You fell' : attacked ? 'Overrun' : 'Keep lost';
    }
    if (this.el.endTitle) {
      this.el.endTitle.textContent = result.win ? 'Keep saved' : 'The keep fell';
    }
    if (this.el.endText) {
      this.el.endText.textContent = result.win
        ? 'The beam bites through the haze and the keep holds. You bought the island another dawn.'
        : attacked
          ? 'The ashwalkers caught you. Keep your distance, strike with your sword, and rest to recover hearts.'
          : fell
          ? 'One step too far past the edge, and the void took you whole. The keep is still falling without you.'
          : 'The last turf slipped away. Nothing is left to stand on, and nothing left to light.';
    }
    if (this.el.endIntegrity) this.el.endIntegrity.textContent = `${Math.round(result.integrity)}%`;
    if (this.el.endTime) this.el.endTime.textContent = formatClock(result.time);
    if (this.el.endEmbers) this.el.endEmbers.textContent = `${result.embers}/${BEACON_EMBERS}`;
    if (this.el.winAwards) this.el.winAwards.hidden = !result.win;
    if (result.win) {
      if (this.el.earnedTitle) this.el.earnedTitle.textContent = result.title.name;
      if (this.el.earnedSubtitle) this.el.earnedSubtitle.textContent = result.title.subtitle;
      if (this.el.scoreBreakdown) {
        this.el.scoreBreakdown.replaceChildren(...result.score.parts.map((part) => {
          const row = document.createElement('div');
          row.className = 'score-line';
          const label = document.createElement('span');
          label.className = 'score-line__label';
          label.textContent = part.label;
          const detail = document.createElement('span');
          detail.className = 'score-line__detail';
          detail.textContent = part.detail;
          const points = document.createElement('strong');
          points.className = 'score-line__points';
          points.textContent = part.points.toLocaleString('en-US');
          row.append(label, detail, points);
          return row;
        }));
      }
      if (this.el.totalScore) this.el.totalScore.textContent = result.score.total.toLocaleString('en-US');
      if (this.el.scoreRecord) {
        this.el.scoreRecord.textContent = result.newBestScore
          ? `NEW BEST SCORE · ${result.bestScore.toLocaleString('en-US')}`
          : `Best score · ${result.bestScore.toLocaleString('en-US')}`;
        this.el.scoreRecord.classList.toggle('is-new', result.newBestScore);
      }
    } else if (this.el.scoreRecord) {
      this.el.scoreRecord.textContent = '';
      this.el.scoreRecord.classList.remove('is-new');
    }
    this.setBest(result.best);
  }
}
