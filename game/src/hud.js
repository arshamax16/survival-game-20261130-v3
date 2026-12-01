// The HUD: vitals, clock, inventory, crafting buttons, toasts and floating
// pickup text — the same hand-painted style as the world, drawn in the DOM
// so it stays crisp at any size.
import { ITEMS } from './inventory.js';

const TIME_NAMES = [
  [0.00, 'Dawn'], [0.08, 'Morning'], [0.20, 'Midday'], [0.38, 'Afternoon'],
  [0.48, 'Dusk'], [0.56, 'Night'], [0.72, 'Deep Night'], [0.88, 'First Light'],
];

export class Hud {
  constructor() {
    this.el = {
      health: document.getElementById('health-fill'),
      hunger: document.getElementById('hunger-fill'),
      warmth: document.getElementById('warmth-fill'),
      warmthRow: document.getElementById('warmth-row'),
      day: document.getElementById('day-label'),
      time: document.getElementById('time-label'),
      weather: document.getElementById('weather-label'),
      inventory: document.getElementById('inventory'),
      message: document.getElementById('message'),
      toast: document.getElementById('toast'),
      title: document.getElementById('title'),
      gameover: document.getElementById('gameover'),
      deathCause: document.getElementById('death-cause'),
      finalStats: document.getElementById('final-stats'),
      objectives: {
        1: document.getElementById('obj-1'),
        2: document.getElementById('obj-2'),
        3: document.getElementById('obj-3'),
        4: document.getElementById('obj-4'),
        5: document.getElementById('obj-5'),
      },
      targetLabel: document.getElementById('target-label'),
    };
    // A quest, once done, stays done: the tick, the strikethrough and the
    // banner fire exactly once, never at random, never before the deed.
    this.objectivesDone = new Set();
    this.objectiveText = {};
    for (const [n, el] of Object.entries(this.el.objectives)) {
      if (el) this.objectiveText[n] = el.textContent.replace(/^[○●✓]\s*/, '');
    }
    this.slotEls = {};
    for (const item of ITEMS) {
      const slot = document.createElement('div');
      slot.className = 'slot';
      slot.innerHTML = `<div class="icon">${item.icon}</div><div class="name">${item.name}</div><div class="count">0</div>`;
      this.el.inventory.appendChild(slot);
      this.slotEls[item.id] = slot;
    }
    // Floating pickup text layer.
    this.floatLayer = document.createElement('div');
    this.floatLayer.style.cssText = 'position:absolute;inset:0;overflow:hidden;pointer-events:none;z-index:6;';
    document.body.appendChild(this.floatLayer);
    this.messageTimer = null;
    this.toastTimer = null;
  }

  timeName(frac) {
    let name = 'Night';
    for (const [at, label] of TIME_NAMES) if (frac >= at) name = label;
    return name;
  }

  updateVitals(health, hunger, warmth, isNight) {
    this.el.health.style.width = `${Math.max(0, Math.round(health))}%`;
    this.el.hunger.style.width = `${Math.max(0, Math.round(hunger))}%`;
    this.el.warmth.style.width = `${Math.max(0, Math.round(warmth))}%`;
    this.el.warmthRow.textContent = isNight ? 'Warmth — night cold bites' : 'Warmth';
    this.el.warmthRow.style.color = isNight ? '#9fd8ff' : '';
  }

  updateClock(day, frac, weather) {
    this.el.day.textContent = `Day ${day}`;
    this.el.time.textContent = this.timeName(frac);
    this.el.weather.textContent =
      weather === 'storm' ? '⛈ Storm — lightning on the ridge' :
      weather === 'rain' ? '🌧 Rain — the vale drinks' :
      frac >= 0.52 && frac < 0.96 ? '🌙 The wolves are out' : '☀ Clear skies';
  }

  updateInventory(inv) {
    for (const item of ITEMS) {
      const slot = this.slotEls[item.id];
      const count = slot.querySelector('.count');
      const n = inv.get(item.id);
      if (count.textContent !== String(n)) {
        count.textContent = n;
        slot.classList.add('hot');
        setTimeout(() => slot.classList.remove('hot'), 260);
      }
    }
  }

  updateCraftButtons(inv) {
    for (const btn of document.querySelectorAll('#craft button')) {
      const recipe = btn.dataset.recipe;
      btn.disabled = !inv.canAfford(recipe);
    }
  }

  checkObjective(n, done) {
    const el = this.el.objectives[n];
    if (!el || !done || this.objectivesDone.has(n)) return;
    this.objectivesDone.add(n);
    el.innerHTML = `&#10003; <s>${this.objectiveText[n]}</s>`;
    el.classList.add('done');
    this.showMessage(`✓ Quest complete: ${this.objectiveText[n]}`, 2.5);
  }

  // The hover/aim label under the crosshair: what the hatchet will hit.
  setTarget(text) {
    if (!this.el.targetLabel) return;
    if (this.el.targetLabel.textContent !== text) this.el.targetLabel.textContent = text;
  }

  clearTarget() {
    if (this.el.targetLabel) this.el.targetLabel.textContent = '';
  }

  showMessage(text, seconds = 2.2) {
    this.el.message.textContent = text;
    this.el.message.style.opacity = '1';
    clearTimeout(this.messageTimer);
    this.messageTimer = setTimeout(() => { this.el.message.style.opacity = '0'; }, seconds * 1000);
  }

  toast(text, seconds = 2.0) {
    this.el.toast.textContent = text;
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => { this.el.toast.textContent = ''; }, seconds * 1000);
  }

  // A pickup label that floats up from the centre of the screen and fades.
  // Simultaneous floats stack downwards so none hides another, and a "big"
  // float (a heal) is larger and lives longer — it must be readable apart
  // from everything else ticking at the same time.
  floatText(text, color = '#ffe9a8', big = false) {
    const div = document.createElement('div');
    const live = this.floatLayer.childElementCount;
    const top0 = 58 - Math.min(live, 4) * 5;
    div.textContent = text;
    div.style.cssText = `position:absolute;left:50%;top:${top0}%;transform:translateX(-50%);font-size:${big ? 26 : 19}px;font-weight:bold;color:${color};text-shadow:0 1px 4px #000;transition:all ${big ? 1.6 : 1}s ease-out;opacity:1;`;
    this.floatLayer.appendChild(div);
    requestAnimationFrame(() => {
      div.style.top = `${top0 - 8}%`;
      div.style.opacity = '0';
    });
    setTimeout(() => div.remove(), big ? 1650 : 1050);
  }

  showTitle() { this.el.title.style.display = 'flex'; }
  hideTitle() { this.el.title.style.display = 'none'; }

  showGameOver(cause, stats) {
    this.el.deathCause.textContent = cause;
    this.el.finalStats.textContent = stats;
    this.el.gameover.style.display = 'flex';
  }
  hideGameOver() { this.el.gameover.style.display = 'none'; }
}
