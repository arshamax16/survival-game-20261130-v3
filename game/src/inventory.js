// The survivor's pack: what is carried, what each craft costs, and whether
// the pack can pay for it. One file, no DOM — hud.js does the drawing.
import { CONFIG } from './config.js';

export const ITEMS = [
  { id: 'wood', name: 'Wood', icon: '\u{1F332}' },
  { id: 'stone', name: 'Stone', icon: '\u{1FAA8}' },
  { id: 'fibre', name: 'Fibre', icon: '\u{1F33E}' },
  { id: 'berry', name: 'Berry', icon: '\u{1F352}' },
  { id: 'meat', name: 'Raw Meat', icon: '\u{1F356}' },
  { id: 'cooked', name: 'Cooked', icon: '\u{1F357}' },
  { id: 'torch', name: 'Torch', icon: '\u{1F525}' },
];

export class Inventory {
  constructor() {
    this.counts = { wood: 0, stone: 0, fibre: 0, berry: 0, meat: 0, cooked: 0, torch: 0 };
    this.campfiresBuilt = 0;
    this.sheltersBuilt = 0;
    this.torchesLit = 0;
  }

  add(id, n = 1) { this.counts[id] = (this.counts[id] || 0) + n; }
  get(id) { return this.counts[id] || 0; }

  canAfford(recipeId) {
    // Eating takes whatever food is on hand: cooked meat first, else a berry.
    if (recipeId === 'eat') return this.get('cooked') >= 1 || this.get('berry') >= 1;
    const recipe = CONFIG.recipes[recipeId];
    if (!recipe) return false;
    return Object.entries(recipe).every(([id, n]) => this.get(id) >= n);
  }

  pay(recipeId) {
    if (!this.canAfford(recipeId)) return false;
    const recipe = CONFIG.recipes[recipeId];
    for (const [id, n] of Object.entries(recipe)) this.counts[id] -= n;
    return true;
  }

  // What the player has gathered in total — the score the game-over screen shows.
  totalGathered() {
    return this.counts.wood + this.counts.stone + this.counts.fibre + this.counts.berry;
  }
}
