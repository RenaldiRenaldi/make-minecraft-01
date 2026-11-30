import { HEARTS, ID } from './config.js';
import { raycast } from './world.js';

// A see-through overlay canvas carrying camera-facing health bars and the little navigation map.
export class TacticalHud {
  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.id = 'tactical-hud';
    this.canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:3';
    document.body.append(this.canvas);
    this.ctx = this.canvas.getContext('2d');
  }

  draw(game) {
    const canvas = this.canvas, g = this.ctx, w = innerWidth, h = innerHeight;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    g.clearRect(0, 0, w, h);
    if (game.mode !== 'play' && game.mode !== 'pause') return;
    canvas.dataset.wave = String(game.wave);
    canvas.setAttribute('aria-label', `Wave ${game.wave}; player health ${game.hearts} of ${HEARTS}; map: white player, gold embers, beacon star`);
    const ui = Math.min(1, w / 900);
    g.save();
    g.font = 'bold 13px sans-serif'; g.textAlign = 'center';
    g.fillStyle = '#101c2de8'; g.fillRect(w / 2 - 62 * ui, 20 * ui, 124 * ui, 30 * ui);
    g.fillStyle = '#ffe4a1'; g.font = `bold ${14 * ui}px sans-serif`;
    g.fillText(`WAVE ${game.wave}`, w / 2, 40 * ui);
    const vp = game.renderer.vp;
    const bar = (point, health, max, label, color) => {
      const [x, y, z] = point;
      const cw = vp[3] * x + vp[7] * y + vp[11] * z + vp[15];
      if (cw <= 0.1 || cw > 22) return;
      const eye = game.player.eye(), delta = point.map((v, i) => v - eye[i]);
      const distance = Math.hypot(...delta);
      const wall = raycast(game.world, eye, delta.map(v => v / distance), distance);
      if (wall && wall.distance < distance - 0.5) return;
      const sx = ((vp[0] * x + vp[4] * y + vp[8] * z + vp[12]) / cw * 0.5 + 0.5) * w;
      const sy = (0.5 - (vp[1] * x + vp[5] * y + vp[9] * z + vp[13]) / cw * 0.5) * h;
      if (sx < 25 || sx > w - 25 || sy < 60 || sy > h - 60) return;
      const width = Math.max(40, 62 * ui), height = Math.max(6, 9 * ui);
      g.fillStyle = '#08121eee'; g.fillRect(sx - width / 2 - 3, sy - 3, width + 6, height + 6);
      g.fillStyle = '#58303a'; g.fillRect(sx - width / 2, sy, width, height);
      g.fillStyle = color; g.fillRect(sx - width / 2, sy, width * health / max, height);
      g.font = `bold ${Math.max(9, 11 * ui)}px sans-serif`;
      g.lineWidth = 3; g.strokeStyle = '#08121e'; g.fillStyle = '#fff2d6';
      const text = `${label} ${health}/${max}`;
      g.strokeText(text, sx, sy - 7); g.fillText(text, sx, sy - 7);
    };
    for (const z of game.zombies) if (z.health > 0) {
      bar([z.x, z.y + 1.95, z.z], z.health, z.maxHealth, 'ASHWALKER', '#f49a5b');
    }
    // The burning human shares the player's three-heart meter, exactly as the first-person HUD does.
    bar([game.miner.x, game.miner.y + 2.35, game.miner.z], game.hearts, HEARTS, 'MINER', '#55e0be');
    this.map(game, ui);
    g.restore();
  }

  map(game, ui) {
    const g = this.ctx, size = Math.round(132 * ui), x = Math.round(20 * ui), y = innerHeight - Math.round(300 * ui);
    g.fillStyle = '#101c2deb'; g.fillRect(x, y, size, size + 22 * ui);
    g.strokeStyle = '#8d9a9680'; g.lineWidth = 1; g.strokeRect(x + 0.5, y + 0.5, size, size + 22 * ui);
    const pad = 8 * ui, scale = (size - pad * 2) / 72;
    const px = n => x + pad + (n - 12) * scale, pz = n => y + pad + (n - 12) * scale;
    // The true turf/bridge footprint, cached until the world or the crust count changes.
    if (this.world !== game.world || this.standing !== game.countStanding()) {
      this.world = game.world; this.standing = game.countStanding(); this.land = [];
      for (let z = 12; z < 84; z++) for (let x = 12; x < 84; x++) {
        for (let y = 25; y <= 31; y++) {
          const id = game.world.get(x, y, z);
          if ([ID.GRASS, ID.MOSS, ID.PLANK].includes(id)) { this.land.push([x, z]); break; }
        }
      }
    }
    g.fillStyle = '#598d80';
    for (const [x, z] of this.land) g.fillRect(px(x), pz(z), Math.ceil(scale), Math.ceil(scale));
    for (const site of game.emberSites) if (!site.taken) {
      g.fillStyle = '#ffcc50'; g.beginPath(); g.arc(px(site.x), pz(site.z), Math.max(1.7, 2.5 * ui), 0, Math.PI * 2); g.fill();
    }
    g.font = `bold ${16 * ui}px sans-serif`; g.textAlign = 'center'; g.fillStyle = '#ffe7a0';
    g.fillText('★', px(game.world.beacon.x), pz(game.world.beacon.z) + 5 * ui);
    g.fillStyle = '#ffffff'; g.beginPath(); g.arc(px(game.player.pos[0]), pz(game.player.pos[2]), Math.max(2, 3 * ui), 0, Math.PI * 2); g.fill();
    g.font = `bold ${10 * ui}px sans-serif`; g.fillStyle = '#ffe4a1';
    g.fillText('● EMBERS   ★ BEACON', x + size / 2, y + size + 14 * ui);
  }
}
