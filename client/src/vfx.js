import { renderCardArt, cardCategory, CARD_PALETTES } from './cardArt.js';

/**
 * Pillar 4 · Screen-Space Tabletop Cinema & Tactile HUD Juice Engine
 * - Curved card-play flight from hand dock to 3D board target + impact sparkle ring
 * - Staggered golden coin arcs flying from 3D tile coordinates into the player's HUD cash badge
 * - Non-blocking bouncy turn announcement ribbon
 * - Soft toy-style screen-edge hit/celebration aura pulse
 */

function getFxLayer() {
  return document.getElementById('fxLayer');
}

/**
 * Spawn a glowing mini clone of the played card flying along a curved quadratic arc
 * from its hand button rect to the projected 3D board screen position.
 */
export function flyCardToBoard(sourceRect, card, targetPt) {
  const layer = getFxLayer();
  if (!layer || !card) return;

  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const sx = sourceRect ? (sourceRect.left + sourceRect.width * 0.5) : vw * 0.5;
  const sy = sourceRect ? (sourceRect.top + sourceRect.height * 0.5) : vh - 90;
  const tx = targetPt ? targetPt.x : vw * 0.5;
  const ty = targetPt ? targetPt.y : vh * 0.45;
  const cx = (sx + tx) * 0.5 + (tx < sx ? -55 : 55);
  const cy = Math.min(sy, ty) - 115;

  const cat = cardCategory(card);
  const pal = CARD_PALETTES[cat] || CARD_PALETTES.skill;

  const ghost = document.createElement('div');
  ghost.className = `fx-card-flight ${card.up ? 'upgraded' : ''}`;
  ghost.style.setProperty('--fc', pal.ring);
  ghost.innerHTML = `<div class="fx-cf-art">${renderCardArt(card)}</div><div class="fx-cf-name">${card.displayName || card.name}</div>`;
  layer.appendChild(ghost);

  const dur = 440;
  const start = performance.now();
  function step(now) {
    const t = Math.min(1, (now - start) / dur);
    const e = 1 - Math.pow(1 - t, 3);
    const inv = 1 - e;
    const x = inv * inv * sx + 2 * inv * e * cx + e * e * tx;
    const y = inv * inv * sy + 2 * inv * e * cy + e * e * ty;
    const rot = (tx >= sx ? 1 : -1) * Math.sin(e * Math.PI) * 18;
    const sc = 1.05 - e * 0.48 + Math.sin(e * Math.PI) * 0.18;
    const op = t > 0.78 ? 1 - (t - 0.78) / 0.22 : 1;
    ghost.style.transform = `translate3d(${x - 46}px, ${y - 54}px, 0) rotate(${rot.toFixed(1)}deg) scale(${sc.toFixed(3)})`;
    ghost.style.opacity = String(Math.max(0, op));

    if (t < 1) {
      requestAnimationFrame(step);
    } else {
      ghost.remove();
      spawnScreenRing(tx, ty, pal.ring);
    }
  }
  requestAnimationFrame(step);
}

/**
 * Expanding glossy impact ring in screen space when a card or coin arrives.
 */
export function spawnScreenRing(x, y, color = '#ffd426') {
  const layer = getFxLayer();
  if (!layer) return;
  const ring = document.createElement('div');
  ring.className = 'fx-impact-ring';
  ring.style.left = `${Math.round(x)}px`;
  ring.style.top = `${Math.round(y)}px`;
  ring.style.setProperty('--rc', color);
  layer.appendChild(ring);
  setTimeout(() => ring.remove(), 520);
}

/**
 * Staggered golden coins arcing from a projected 3D board position into the player's HUD cash pill,
 * making the cash counter pop on arrival!
 */
export function flyCoinsToHUD(fromPt, count = 6, onArrive = null) {
  const layer = getFxLayer();
  const targetEl = document.querySelector('#scoreList .sc.me .sc-cash') || document.querySelector('#scoreList .sc.me');
  if (!layer || !targetEl || !fromPt) return;

  const tr = targetEl.getBoundingClientRect();
  const tx = tr.left + tr.width * 0.5;
  const ty = tr.top + tr.height * 0.5;
  const n = Math.max(3, Math.min(10, count));

  for (let i = 0; i < n; i++) {
    setTimeout(() => {
      const coin = document.createElement('div');
      coin.className = 'fx-coin-fly';
      coin.textContent = '¥';
      layer.appendChild(coin);

      const sx = fromPt.x + (Math.random() - 0.5) * 34;
      const sy = fromPt.y + (Math.random() - 0.5) * 20;
      const cx = (sx + tx) * 0.5 + (Math.random() - 0.5) * 90;
      const cy = Math.min(sy, ty) - (65 + Math.random() * 55);
      const dur = 520 + Math.random() * 140;
      const start = performance.now();

      function tick(now) {
        const t = Math.min(1, (now - start) / dur);
        // Ease in-out cubic so coins accelerate satisfyingly into the cash counter
        const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
        const inv = 1 - e;
        const x = inv * inv * sx + 2 * inv * e * cx + e * e * tx;
        const y = inv * inv * sy + 2 * inv * e * cy + e * e * ty;
        const sc = 0.8 + Math.sin(e * Math.PI) * 0.42;
        coin.style.transform = `translate3d(${x - 12}px, ${y - 12}px, 0) scale(${sc.toFixed(3)}) rotate(${(e * 360).toFixed(0)}deg)`;
        if (t < 1) {
          requestAnimationFrame(tick);
        } else {
          coin.remove();
          if (i === n - 1) {
            pulseCashBadge();
            onArrive?.();
          }
        }
      }
      requestAnimationFrame(tick);
    }, i * 52);
  }
}

export function pulseCashBadge() {
  const el = document.querySelector('#scoreList .sc.me');
  if (!el) return;
  el.classList.remove('cash-pop');
  void el.offsetWidth;
  el.classList.add('cash-pop');
  setTimeout(() => el.classList.remove('cash-pop'), 460);
}

/**
 * Gentle screen-edge aura pulse for dramatic moments ('gain' | 'hit' | 'epic').
 */
export function flashVignette(kind = 'gain') {
  const layer = getFxLayer();
  if (!layer) return;
  const v = document.createElement('div');
  v.className = `fx-vignette ${kind}`;
  layer.appendChild(v);
  setTimeout(() => v.remove(), 560);
}

/**
 * Sleek non-blocking spring turn banner at upper-center.
 */
let _bannerTimer = null;
export function showTurnBanner(name, color = '#ffb703', isMine = false) {
  const layer = getFxLayer();
  if (!layer) return;
  const prev = layer.querySelector('.fx-turn-banner');
  if (prev) prev.remove();
  if (_bannerTimer) clearTimeout(_bannerTimer);

  const el = document.createElement('div');
  el.className = `fx-turn-banner ${isMine ? 'mine' : ''}`;
  el.style.setProperty('--tc', color);
  el.innerHTML = `<span class="fx-tb-dot"></span><span>${isMine ? `轮到你行动 · ${name}` : `${name} 的回合`}</span>`;
  layer.appendChild(el);

  _bannerTimer = setTimeout(() => {
    el.classList.add('out');
    setTimeout(() => el.remove(), 300);
  }, 1050);
}
