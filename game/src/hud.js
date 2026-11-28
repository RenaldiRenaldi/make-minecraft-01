// The interface, driven from game state. Everything here is DOM plus a little 2D canvas work:
// the hotbar icons and the held pickaxe are drawn from the same procedural tiles as the world, so
// the HUD belongs to the same place. `update()` is called every frame and only touches the DOM
// when a value actually changed, which keeps the loop cheap.

import { BLOCKS, CRUMBLE, HOTBAR } from './config.js';

const $ = (id) => document.getElementById(id);

/** Draw one isometric block from three atlas tiles, for the hotbar and the held item. */
export function isoBlock(atlas, id, size = 96) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const def = BLOCKS[id];
  if (!def) return canvas;
  ctx.imageSmoothingEnabled = false;

  const cx = size / 2;
  const w = size * 0.78;
  const hy = w * 0.26;
  const top = size * 0.04;
  const bh = size * 0.36;
  const faces = [
    // top: tile on the diamond
    { img: atlas.tiles[def.top], p0: [cx - w / 2, top + hy], p1: [cx, top], p3: [cx, top + hy * 2], shade: 0 },
    // left: side tile, in shadow
    { img: atlas.tiles[def.side], p0: [cx - w / 2, top + hy], p1: [cx, top + hy * 2], p3: [cx - w / 2, top + hy + bh], shade: -0.22 },
    // right: side tile, lit
    { img: atlas.tiles[def.side], p0: [cx, top + hy * 2], p1: [cx + w / 2, top + hy], p3: [cx, top + hy * 2 + bh], shade: 0.08 },
  ];

  for (const face of faces) {
    const [p0, p1, p3] = [face.p0, face.p1, face.p3];
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(p0[0], p0[1]);
    ctx.lineTo(p1[0], p1[1]);
    ctx.lineTo(p0[0] + p1[0] - p0[0] + (p3[0] - p0[0]), p1[1] + (p3[1] - p0[1]));
    ctx.lineTo(p3[0], p3[1]);
    ctx.closePath();
    ctx.clip();
    ctx.setTransform(p1[0] - p0[0], p1[1] - p0[1], p3[0] - p0[0], p3[1] - p0[1], p0[0], p0[1]);
    ctx.drawImage(face.img, 0, 0, 32, 32, 0, 0, 1, 1);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (face.shade !== 0) {
      ctx.fillStyle = face.shade < 0 ? `rgba(4,10,16,${-face.shade})` : `rgba(255,248,232,${face.shade})`;
      ctx.fillRect(0, 0, size, size);
    }
    ctx.restore();
  }

  // A warm rim for the glowing blocks (ember and beacon) so they read at 40px.
  if (def.glow) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createRadialGradient(cx, size * 0.52, 2, cx, size * 0.52, size * 0.48);
    g.addColorStop(0, 'rgba(255,190,110,0.35)');
    g.addColorStop(1, 'rgba(255,140,60,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    ctx.restore();
  }
  return canvas;
}

function fmtTime(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export class Hud {
  constructor(atlas) {
    this.atlas = atlas;
    this.el = {
      integrity: $('integrity'),
      value: $('integrity-value'),
      fill: $('integrity-fill'),
      bar: $('integrity-bar'),
      status: $('integrity-status'),
      cells: $('integrity-cells'),
      front: $('front-count'),
      collapseTime: $('collapse-time'),
      collapseFill: $('collapse-fill'),
      beaconCount: $('beacon-count'),
      beaconValue: $('beacon-count-value'),
      beaconNote: $('beacon-note'),
      embers: [...document.querySelectorAll('[data-ember]')],
      hotbar: $('hotbar'),
      hotbarLabel: $('hotbar-label'),
      hint: $('hint'),
      prompt: $('prompt'),
      banner: $('banner'),
      toasts: $('toasts'),
      crosshair: $('crosshair'),
      held: $('held'),
      statTime: $('stat-time'),
      statFallen: $('stat-fallen'),
      statRepaired: $('stat-repaired'),
      gold: $('gold-count'),
      danger: $('danger'),
      flash: $('flash'),
      title: $('screen-title'),
      pause: $('screen-pause'),
      end: $('screen-end'),
      best: $('best-value'),
      endBest: $('end-best'),
      endMark: $('end-mark'),
      endKicker: $('end-kicker'),
      endTitle: $('end-title'),
      endText: $('end-text'),
      endIntegrity: $('end-integrity'),
      endTime: $('end-time'),
      endEmbers: $('end-embers'),
    };
    this.slots = [];
    this.cache = {};
    this.silent = false;
    this.bannerTimer = 0;
    this.buildHotbar();
    this.drawHeld(HOTBAR[0], 'idle');
  }

  buildHotbar() {
    const frag = document.createDocumentFragment();
    HOTBAR.forEach((id, index) => {
      const slot = document.createElement('div');
      slot.className = 'slot';
      slot.setAttribute('role', 'button');
      slot.setAttribute('aria-label', `${index + 1}: ${BLOCKS[id].name}`);
      const key = document.createElement('span');
      key.className = 'slot__key';
      key.textContent = String(index + 1);
      const icon = isoBlock(this.atlas, id, 80);
      icon.setAttribute('aria-hidden', 'true');
      const count = document.createElement('span');
      count.className = 'slot__count';
      count.textContent = '0';
      slot.append(key, icon, count);
      frag.append(slot);
      this.slots.push({ id, node: slot, count });
    });
    this.el.hotbar.append(frag);
  }

  drawHeld(id, mode = 'idle') {
    const ctx = this.el.held.getContext('2d');
    const size = this.el.held.width;
    ctx.clearRect(0, 0, size, size);

    // Pickaxe: a pale handle under a slate head, angled in from the bottom-right corner. It is
    // drawn big on purpose — at 512px the tool has to read as a tool, not a grey smudge.
    ctx.save();
    ctx.translate(size * 0.06, size * 0.06);
    ctx.rotate(-0.2);
    ctx.fillStyle = '#6b4a2b';
    ctx.beginPath();
    ctx.roundRect(size * 0.44, size * 0.20, size * 0.125, size * 0.76, size * 0.032);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,236,205,0.18)';
    ctx.fillRect(size * 0.44, size * 0.20, size * 0.036, size * 0.76);
    ctx.fillStyle = 'rgba(30,16,8,0.26)';
    ctx.fillRect(size * 0.532, size * 0.20, size * 0.033, size * 0.76);

    ctx.fillStyle = '#3f5666';
    ctx.beginPath();
    ctx.moveTo(size * 0.20, size * 0.20);
    ctx.quadraticCurveTo(size * 0.52, size * 0.0, size * 0.90, size * 0.15);
    ctx.lineTo(size * 0.83, size * 0.35);
    ctx.quadraticCurveTo(size * 0.52, size * 0.17, size * 0.27, size * 0.37);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(190,220,235,0.35)';
    ctx.beginPath();
    ctx.moveTo(size * 0.225, size * 0.21);
    ctx.quadraticCurveTo(size * 0.52, size * 0.035, size * 0.865, size * 0.16);
    ctx.lineTo(size * 0.83, size * 0.205);
    ctx.quadraticCurveTo(size * 0.52, size * 0.10, size * 0.255, size * 0.26);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(8,18,26,0.45)';
    ctx.lineWidth = size * 0.014;
    ctx.beginPath();
    ctx.moveTo(size * 0.27, size * 0.37);
    ctx.quadraticCurveTo(size * 0.52, size * 0.17, size * 0.83, size * 0.35);
    ctx.stroke();
    ctx.restore();

    // The block in hand, small and low-left so the fist and the pickaxe stay the loudest thing.
    const block = isoBlock(this.atlas, id, 240);
    ctx.save();
    ctx.globalAlpha = mode === 'mine' ? 0.5 : 0.96;
    ctx.drawImage(block, size * 0.02, size * 0.47, size * 0.46, size * 0.46);
    ctx.restore();

    // Forearm: a blocky skin-toned bar entering from the bottom-right corner under the fist.
    ctx.save();
    ctx.translate(size * 0.775, size * 0.731);
    ctx.rotate(0.88);
    ctx.fillStyle = '#b07b55';
    ctx.beginPath();
    ctx.roundRect(-size * 0.05, -size * 0.10, size * 0.42, size * 0.20, size * 0.03);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,226,196,0.18)';
    ctx.fillRect(-size * 0.04, -size * 0.10, size * 0.40, size * 0.036);
    ctx.fillStyle = 'rgba(84,48,28,0.26)';
    ctx.fillRect(-size * 0.04, size * 0.064, size * 0.40, size * 0.036);
    ctx.restore();

    // The hand: palm behind the shaft, four fingers wrapping its front, a thumb over the top.
    // Drawn in the pickaxe's own rotated frame so the shaft sits square in the fist.
    ctx.save();
    ctx.translate(size * 0.06, size * 0.06);
    ctx.rotate(-0.2);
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

    for (let i = 0; i < 4; i += 1) {
      const fy = size * (0.69 + i * 0.052);
      ctx.fillStyle = i % 2 === 0 ? '#c48f68' : '#bd8760';
      ctx.beginPath();
      ctx.roundRect(size * 0.39, fy, size * 0.13, size * 0.045, size * 0.015);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,226,196,0.2)';
      ctx.fillRect(size * 0.39, fy, size * 0.13, size * 0.008);
      ctx.fillStyle = 'rgba(84,48,28,0.3)';
      ctx.fillRect(size * 0.39, fy + size * 0.037, size * 0.13, size * 0.008);
    }

    ctx.fillStyle = '#cb9871';
    ctx.beginPath();
    ctx.roundRect(size * 0.375, size * 0.628, size * 0.16, size * 0.062, size * 0.022);
    ctx.fill();
    ctx.fillStyle = 'rgba(84,48,28,0.3)';
    ctx.fillRect(size * 0.375, size * 0.681, size * 0.16, size * 0.009);
    ctx.restore();
  }

  swing(mode = 'mine') {
    const held = this.el.held;
    held.classList.remove('swing', 'place');
    held.classList.add(mode === 'place' ? 'place' : 'swing');
    clearTimeout(this.swingTimer);
    this.swingTimer = setTimeout(() => held.classList.remove('swing', 'place'), 150);
  }

  update(state) {
    const c = this.cache;
    const pct = Math.round(state.integrity);
    if (c.pct !== pct) {
      c.pct = pct;
      this.el.value.textContent = String(pct);
      this.el.fill.style.width = `${Math.max(0, state.integrity)}%`;
      this.el.bar.setAttribute('aria-valuenow', String(pct));
      const tier = pct < CRUMBLE.danger ? 'crit' : pct < CRUMBLE.duskAt ? 'warn' : 'good';
      if (c.tier !== tier) {
        c.tier = tier;
        this.el.integrity.classList.toggle('warn', tier === 'warn');
        this.el.integrity.classList.toggle('crit', tier === 'crit');
        this.el.status.textContent = tier === 'crit' ? 'Breaking up' : tier === 'warn' ? 'Failing' : 'Holding';
      }
    }

    const cells = `${state.cells} / ${state.totalCells}`;
    if (c.cells !== cells) {
      c.cells = cells;
      this.el.cells.textContent = cells;
    }

    const front = `${state.front} edge${state.front === 1 ? '' : 's'}`;
    if (c.front !== front) {
      c.front = front;
      this.el.front.textContent = front;
    }

    const next = `${Math.max(0, state.nextIn).toFixed(1)}s`;
    if (c.next !== next) {
      c.next = next;
      this.el.collapseTime.textContent = next;
    }
    // The bar drains every frame, not only when the tenth-of-a-second label changes.
    const drain = Math.min(100, Math.max(0, (1 - state.nextIn / Math.max(0.01, state.gap)) * 100));
    if (c.drain !== drain) {
      c.drain = drain;
      this.el.collapseFill.style.width = `${drain}%`;
    }

    const dist = state.beaconDistance <= 0 ? 'LIT' : String(state.beaconDistance);
    if (c.dist !== dist) {
      c.dist = dist;
      this.el.beaconValue.textContent = dist;
      this.el.beaconCount.classList.toggle('ready', state.embers >= state.maxEmbers);
      this.el.beaconNote.textContent = state.beaconDistance <= 0
        ? 'The beam is open'
        : state.embers >= state.maxEmbers
          ? 'Press E at the core'
          : 'Mine embers, bridge out';
    }

    if (c.embers !== state.embers) {
      c.embers = state.embers;
      this.el.embers.forEach((pip, i) => pip.classList.toggle('lit', i < state.embers));
    }

    if (c.slot !== state.slot) {
      c.slot = state.slot;
      this.slots.forEach((s, i) => s.node.classList.toggle('active', i === state.slot));
      this.el.hotbarLabel.textContent = `${BLOCKS[HOTBAR[state.slot]].name} · slot ${state.slot + 1}/7`;
      this.drawHeld(HOTBAR[state.slot], 'idle');
    }

    for (let i = 0; i < this.slots.length; i += 1) {
      const n = String(state.counts[i] ?? 0);
      if (this.slots[i].count.textContent !== n) {
        this.slots[i].count.textContent = n;
        this.slots[i].node.classList.toggle('empty', (state.counts[i] ?? 0) <= 0);
      }
    }

    const time = fmtTime(state.time);
    if (c.time !== time) {
      c.time = time;
      this.el.statTime.textContent = time;
    }
    if (c.fallen !== state.fallen) {
      c.fallen = state.fallen;
      this.el.statFallen.textContent = String(state.fallen);
    }
    if (c.repaired !== state.repaired) {
      c.repaired = state.repaired;
      this.el.statRepaired.textContent = String(state.repaired);
    }
    if (c.gold !== state.gold) {
      c.gold = state.gold;
      this.el.gold.textContent = String(state.gold ?? 0);
      this.el.gold.parentElement.classList.toggle('has', (state.gold ?? 0) > 0);
    }

    if (c.hint !== state.showHint) {
      c.hint = state.showHint;
      this.el.hint.style.opacity = state.showHint ? '1' : '0';
    }

    this.el.danger.classList.toggle('on', Boolean(state.alarm));
    if (state.mode !== 'play') this.el.danger.classList.remove('on');
  }

  /** A short right-hand note: repairs, ember pickups, denied actions. */
  toast(text, kind = '') {
    if (this.silent) return;
    const node = document.createElement('div');
    node.className = `toast ${kind}`.trim();
    node.setAttribute('role', 'status');
    node.textContent = text;
    this.el.toasts.append(node);
    while (this.el.toasts.children.length > 4) this.el.toasts.firstElementChild.remove();
    setTimeout(() => node.remove(), 3100);
  }

  /** The single line across the top, for events the player must not miss. */
  banner(text, crit = false) {
    if (this.silent) return;
    this.el.banner.textContent = text;
    this.el.banner.classList.toggle('crit', crit);
    this.el.banner.classList.add('on');
    clearTimeout(this.bannerTimer);
    this.bannerTimer = setTimeout(() => this.el.banner.classList.remove('on'), 2400);
  }

  prompt(html, go = false) {
    if (!html) {
      this.el.prompt.classList.remove('on', 'go');
      return;
    }
    this.el.prompt.innerHTML = html;
    this.el.prompt.classList.add('on');
    this.el.prompt.classList.toggle('go', go);
  }

  setCrosshair(mining) {
    this.el.crosshair.classList.toggle('mine', Boolean(mining));
  }

  denySlot(index) {
    const slot = this.slots[index];
    if (!slot) return;
    slot.node.classList.remove('deny');
    void slot.node.offsetWidth;
    slot.node.classList.add('deny');
  }

  flash() {
    const node = this.el.flash;
    node.classList.remove('on');
    void node.offsetWidth;
    node.classList.add('on');
  }

  setBest(value) {
    const text = Number.isFinite(value) ? `${Math.round(value)}%` : '--';
    this.el.best.textContent = text;
    this.el.endBest.textContent = text;
  }

  setHudVisible(visible) {
    const hud = document.getElementById('hud');
    if (hud) hud.style.opacity = visible ? '1' : '0';
    const held = this.el.held;
    if (held) held.style.opacity = visible ? '1' : '0';
  }

  showTitle(best) {
    this.setHudVisible(false);
    this.el.title.classList.remove('hidden');
    this.el.pause.classList.add('hidden');
    this.el.end.classList.add('hidden');
    this.prompt(null);
    this.setBest(best);
  }

  showPause(open) {
    this.el.pause.classList.toggle('hidden', !open);
    this.setHudVisible(!open);
  }

  /** The win and lose card share one layout; the copy and the mark carry the outcome. */
  showEnd(result) {
    this.setHudVisible(false);
    this.el.end.classList.remove('hidden');
    this.el.pause.classList.add('hidden');
    this.prompt(null);
    this.el.endMark.textContent = result.win ? '\u2726' : '\u2715';
    this.el.endMark.classList.toggle('bad', !result.win);
    this.el.endKicker.textContent = result.win ? 'Beacon lit' : result.reason === 'void' ? 'You fell' : 'Keep lost';
    this.el.endTitle.textContent = result.win ? 'The sky answers' : 'The keep fell';
    this.el.endText.textContent = result.win
      ? 'The beam bites through the haze and the keep holds. You bought the island another dawn.'
      : result.reason === 'void'
        ? 'One step too far past the edge, and the void took you whole. The keep is still falling without you.'
        : 'The last turf slipped away. Nothing is left to stand on, and nothing left to light.';
    this.el.endIntegrity.textContent = `${Math.round(result.integrity)}%`;
    this.el.endTime.textContent = fmtTime(result.time);
    this.el.endEmbers.textContent = `${result.embers}/3`;
    this.setBest(result.best);
  }
}
