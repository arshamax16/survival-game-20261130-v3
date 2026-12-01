// Emberfall Vale — the game loop: input, day and night, gathering, combat,
// crafting, hunger and cold, and the win/lose arc. Everything is wired here;
// the world, the player, the wolves and the HUD each own their own job.
import * as THREE from 'three';
import { CONFIG } from './config.js';
import { World } from './world.js';
import { Player } from './player.js';
import { WolfPack } from './creatures.js';
import { Inventory } from './inventory.js';
import { Hud } from './hud.js';
import { SoundBank } from './audio.js';
import { parseShotParams, applyShotPreset } from './shots.js';

// Any uncaught error is written into the page, so a headless playtest can
// see it without a console.
window.addEventListener('error', (e) => {
  const el = document.getElementById('errors');
  if (el) el.textContent += `${e.message} @ ${e.filename}:${e.lineno}; `;
});
window.addEventListener('unhandledrejection', (e) => {
  const el = document.getElementById('errors');
  if (el) el.textContent += `rejection: ${e.reason}; `;
});

class Game {
  constructor() {
    const canvas = document.getElementById('game-canvas');
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.18;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.1, 500);

    const params = parseShotParams(window.location.search);
    this.seed = params.seed;
    this.world = new World(this.scene, this.seed);
    this.player = new Player(this.scene, this.world);
    this.wolves = new WolfPack(this.scene, this.world, this.seed);
    this.inventory = new Inventory();
    this.hud = new Hud();
    this.sounds = new SoundBank();

    this.state = {
      day: 1, timeFrac: 0.08, health: 100, hunger: 100, warmth: 100,
      isNight: false, weather: 'clear', weatherTimer: 40, over: false,
    };
    this.started = false;
    this.keys = { forward: false, back: false, left: false, right: false, run: false };
    this.clock = new THREE.Clock();
    this.gatherCd = 0;
    this.interactQueue = [];   // buffered swings: rapid presses queue up, never vanish
    this.raycaster = new THREE.Raycaster();
    this.pointerNdc = new THREE.Vector2(0, 0);
    this.pointerOnScreen = false;
    this.hoverTimer = 0;
    this.lastTooFarToast = 0;
    this.wolvesDrivenOff = 0;
    this.wolvesKilled = 0;
    this.weatherRngState = 0;

    this.bindInput();
    this.bindCraftButtons();
    this.world.setTimeOfDay(this.state.timeFrac);
    this.player.snapCamera(this.camera);
    this.hud.updateInventory(this.inventory);
    this.hud.updateClock(1, this.state.timeFrac, 'clear');
    this.hud.updateVitals(100, 100, 100, false);

    if (params.shot) {
      // Screenshot mode: stage the scene, then keep rendering so the fire
      // flickers and the rain falls while the shot is taken.
      applyShotPreset(this, params.shot);
      this.shotMode = true;
    }
    window.addEventListener('resize', () => this.onResize());
    this.renderer.setAnimationLoop(() => this.frame());
  }

  setWeather(kind) {
    this.state.weather = kind;
    this.world.setWeather(kind);
    this.sounds.setWindLevel(kind === 'storm' ? 0.22 : kind === 'rain' ? 0.12 : 0.05);
  }

  onResize() {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  }

  // ---- input ---------------------------------------------------------------
  bindInput() {
    const canvas = document.getElementById('game-canvas');
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      switch (e.code) {
        case 'KeyW': case 'ArrowUp': this.keys.forward = true; break;
        case 'KeyS': case 'ArrowDown': this.keys.back = true; break;
        case 'KeyA': case 'ArrowLeft': this.keys.left = true; break;
        case 'KeyD': case 'ArrowRight': this.keys.right = true; break;
        case 'ShiftLeft': case 'ShiftRight': this.keys.run = true; break;
        case 'KeyE': this.tryInteract(); break;
        case 'KeyF': this.tryBuild('campfire'); break;
        case 'Digit1': this.tryBuild('campfire'); break;
        case 'Digit2': this.tryBuild('torch'); break;
        case 'Digit3': this.tryBuild('cooked'); break;
        case 'Digit4': this.tryBuild('shelter'); break;
        case 'Digit5': this.tryBuild('eat'); break;
      }
    });
    window.addEventListener('keyup', (e) => {
      switch (e.code) {
        case 'KeyW': case 'ArrowUp': this.keys.forward = false; break;
        case 'KeyS': case 'ArrowDown': this.keys.back = false; break;
        case 'KeyA': case 'ArrowLeft': this.keys.left = false; break;
        case 'KeyD': case 'ArrowRight': this.keys.right = false; break;
        case 'ShiftLeft': case 'ShiftRight': this.keys.run = false; break;
      }
    });
    // Drag to orbit the camera; click (without drag) swings the hatchet.
    // The pointer position is tracked on every move: hovering shows what the
    // hatchet will hit, and a click aims at the thing under the cursor.
    let dragging = false, moved = 0, lastX = 0, lastY = 0;
    canvas.addEventListener('mousedown', (e) => { dragging = true; moved = 0; lastX = e.clientX; lastY = e.clientY; });
    window.addEventListener('mousemove', (e) => {
      this.pointerNdc.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
      this.pointerOnScreen = true;
      if (!dragging) return;
      const dx = e.clientX - lastX, dy = e.clientY - lastY;
      moved += Math.abs(dx) + Math.abs(dy);
      lastX = e.clientX; lastY = e.clientY;
      this.player.camYaw -= dx * 0.006;
      this.player.camPitch = Math.max(0.12, Math.min(1.1, this.player.camPitch + dy * 0.004));
    });
    window.addEventListener('mouseup', (e) => {
      if (dragging && moved < 6) this.tryInteract(e);
      dragging = false;
    });
    document.getElementById('play-btn').addEventListener('click', () => this.start());
    document.getElementById('retry-btn').addEventListener('click', () => window.location.reload());
    document.getElementById('title').addEventListener('click', (e) => {
      if (e.target.id === 'title') this.start();
    });
  }

  bindCraftButtons() {
    for (const btn of document.querySelectorAll('#craft button')) {
      btn.addEventListener('click', () => this.tryBuild(btn.dataset.recipe));
    }
  }

  start() {
    if (this.started) return;
    this.started = true;
    this.sounds.unlock();
    this.hud.hideTitle();
    this.hud.showMessage('Day 1 — gather before dark', 3);
    // Field notes, one at a time, with the real numbers: a new player should
    // never have to discover the rules by dying to them.
    this.hud.toast('One pine = 5 wood — a campfire needs 4 wood + 3 stone');
    const notes = [
      [5000, 'E gathers the nearest thing · click aims at what you point at'],
      [10000, 'Wolves take 2 hatchet hits — firelight and a lit torch hold them back'],
      [15000, 'Cooked meat heals +25 — cook it inside the firelight ring (3), eat with 5'],
      [20000, 'Raise a shelter (4) and sleep in it to skip the night'],
    ];
    for (const [ms, text] of notes) {
      setTimeout(() => { if (this.started && !this.state.over) this.hud.toast(text, 3); }, ms);
    }
  }

  // ---- gathering & combat ----------------------------------------------------
  tryInteract(clickEvent) {
    if (!this.started || this.state.over) return;
    // A swing pressed during the cooldown queues (up to 2 deep) instead of
    // vanishing: mashing E never loses a press, and a queued press is never
    // silently dropped.
    if (this.gatherCd > 0) {
      if (this.interactQueue.length < 2) this.interactQueue.push(clickEvent || null);
      return;
    }
    // Sleeping in a shelter beats fighting the night.
    const shelter = this.world.nearestShelter(this.player.pos, 3.2);
    if (shelter && this.state.isNight) { this.sleep(); return; }
    // A wolf close by always wins the swing: fighting must never chop the
    // tree standing next to the thing biting you.
    const wolf = this.wolves.nearestWolf(this.player.pos, CONFIG.wolfPriorityRange);
    if (wolf) { this.swingAt(wolf); return; }
    // A click aims at the thing under the cursor; E takes what the player
    // is looking at first — the label under the crosshair and the swing
    // must name the same node. A nearer node at the player's feet used to
    // steal the swing while the label promised the pine. Only when the
    // crosshair finds nothing in reach does E take the nearest.
    let target = null;
    if (clickEvent) {
      const aimed = this.aimAt(clickEvent);
      if (aimed === 'handled' || aimed === 'far') return;
      target = aimed;
    }
    if (!target) target = this.centerNode();
    if (!target) target = this.world.nearestGatherable(this.player.pos, CONFIG.gatherRange + CONFIG.gatherRangeSlack);
    if (target) this.swingAt(target);
    else this.tooFarFeedback();
  }

  // What the crosshair (screen centre) points at, in E reach — the node
  // keyboard E hits. Same meshes and range as a click, but silent: no
  // toast when the looked-at node is out of reach, because the caller
  // falls back to the nearest node instead.
  centerNode() {
    this.raycaster.setFromCamera(new THREE.Vector2(0, 0), this.camera);
    const hits = this.raycaster.intersectObjects(
      [this.world.trunks, this.world.canopies, this.world.rockMesh, this.world.tuftMesh, this.world.bushMesh, this.world.berryMesh], false);
    for (const hit of hits) {
      const node = this.nodeFromHit(hit);
      if (!node || !node.alive) continue;
      if (node.kind === 'bush' && !node.berries.some((b) => !b.taken)) continue;
      const d = Math.hypot(node.pos.x - this.player.pos.x, node.pos.z - this.player.pos.z) - node.radius;
      if (d <= CONFIG.gatherRange + CONFIG.gatherRangeSlack) return node;
    }
    return null;
  }

  // One swing: the cooldown only starts when the hatchet actually swings.
  // A press that finds nothing in reach costs no cooldown and says so.
  swingAt(target) {
    this.gatherCd = 0.25;
    this.player.startSwing();
    if (target.hp !== undefined) this.hitWolf(target);
    else this.gather(target);
  }

  // The wolf behind a raycast hit: the hover label and the click must name
  // the wolf the cursor is actually on, never the nearest one by accident.
  wolfFromHit(hit) {
    let o = hit.object;
    while (o) {
      for (const w of this.wolves.wolves) if (w.group === o) return w;
      o = o.parent;
    }
    return null;
  }

  // What the cursor points at: a living node in reach, a wolf in reach,
  // 'far' when the aimed thing is out of reach, 'handled' when a wolf was hit.
  aimAt(event) {
    this.raycaster.setFromCamera(
      new THREE.Vector2((event.clientX / window.innerWidth) * 2 - 1, -(event.clientY / window.innerHeight) * 2 + 1),
      this.camera);
    const wolfHits = this.raycaster.intersectObjects(this.wolves.wolves.map((w) => w.group), true);
    if (wolfHits.length > 0) {
      const wolf = this.wolfFromHit(wolfHits[0]);
      const d = wolf ? Math.hypot(wolf.pos.x - this.player.pos.x, wolf.pos.z - this.player.pos.z) : Infinity;
      if (wolf && d <= CONFIG.wolfPriorityRange) { this.swingAt(wolf); return 'handled'; }
      this.tooFarFeedback();
      return 'far';
    }
    const hits = this.raycaster.intersectObjects(
      [this.world.trunks, this.world.canopies, this.world.rockMesh, this.world.tuftMesh, this.world.bushMesh, this.world.berryMesh], false);
    for (const hit of hits) {
      const node = this.nodeFromHit(hit);
      if (!node || !node.alive) continue;
      if (node.kind === 'bush' && !node.berries.some((b) => !b.taken)) continue;
      const d = Math.hypot(node.pos.x - this.player.pos.x, node.pos.z - this.player.pos.z) - node.radius;
      if (d <= CONFIG.gatherRange + 0.6) return node;
      this.tooFarFeedback();
      return 'far';
    }
    return null;
  }

  // The gatherable record behind a raycast hit on an instanced mesh.
  nodeFromHit(hit) {
    const mesh = hit.object;
    const id = hit.instanceId;
    if (id === undefined) return null;
    if (mesh === this.world.trunks || mesh === this.world.canopies) return this.world.trees[id];
    if (mesh === this.world.rockMesh) return this.world.rocks[id];
    if (mesh === this.world.tuftMesh) return this.world.tufts[id];
    if (mesh === this.world.bushMesh) return this.world.bushes[id];
    if (mesh === this.world.berryMesh) return this.world.bushes[Math.floor(id / 3)];
    return null;
  }

  // "Too far" says so out loud — and the label under the crosshair says it
  // too, on every press: a silent swing is the old bug. The toast itself
  // stays throttled so it never spams.
  tooFarFeedback() {
    this.hud.setTarget('Too far — move closer to gather or fight');
    this.tooFarUntil = this.clock.elapsedTime + 1.0;
    const now = this.clock.elapsedTime;
    if (now - this.lastTooFarToast < 1.0) return;
    this.lastTooFarToast = now;
    this.hud.toast('Too far — move closer to gather or fight');
  }

  // Hover: the gold ring + the label under the crosshair name the target.
  // A "Too far" label from a failed press stays up for a second — the hover
  // pass never wipes it the same frame it was set.
  updateHover() {
    const now = this.clock.elapsedTime;
    const keepFar = now < (this.tooFarUntil || 0);
    if (!this.started || this.state.over || !this.pointerOnScreen) {
      this.world.hideTargetRing();
      if (!keepFar) this.hud.clearTarget();
      return;
    }
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const wolfHits = this.raycaster.intersectObjects(this.wolves.wolves.map((w) => w.group), true);
    if (wolfHits.length > 0) {
      const wolf = this.wolfFromHit(wolfHits[0]);
      if (wolf) {
        this.world.showTargetRing(wolf.pos, 1.4, true);
        const d = Math.hypot(wolf.pos.x - this.player.pos.x, wolf.pos.z - this.player.pos.z);
        this.hud.setTarget(d <= CONFIG.wolfPriorityRange
          ? `Gloom wolf — ${wolf.hp} hit${wolf.hp === 1 ? '' : 's'} to drive off`
          : 'Gloom wolf — too far to hit');
        return;
      }
    }
    const hits = this.raycaster.intersectObjects(
      [this.world.trunks, this.world.canopies, this.world.rockMesh, this.world.tuftMesh, this.world.bushMesh, this.world.berryMesh], false);
    for (const hit of hits) {
      const node = this.nodeFromHit(hit);
      if (!node || !node.alive) continue;
      if (node.kind === 'bush' && !node.berries.some((b) => !b.taken)) continue;
      this.world.showTargetRing(node.pos, node.radius + 0.9);
      this.hud.setTarget(this.targetLabel(node));
      return;
    }
    this.world.hideTargetRing();
    if (!keepFar) this.hud.clearTarget();
  }

  targetLabel(node) {
    if (node.kind === 'tree') return `Pine — ${CONFIG.woodPerTree} wood, ${CONFIG.gatherHitsTree} chops (${node.hits}/${CONFIG.gatherHitsTree})`;
    if (node.kind === 'rock') return `Boulder — ${CONFIG.stonePerRock} stone, ${CONFIG.gatherHitsRock} cracks (${node.hits}/${CONFIG.gatherHitsRock})`;
    if (node.kind === 'tuft') return `Fibre grass — ${CONFIG.fibrePerTuft} fibre, 1 cut`;
    const left = node.berries.filter((b) => !b.taken).length;
    return `Emberberry bush — ${left} berr${left === 1 ? 'y' : 'ies'} left`;
  }

  gather(target) {
    // Regrow clocks run on the game's own clock, so a node comes back after
    // the same minutes on every machine.
    const nowSec = this.clock.elapsedTime;
    if (target.kind === 'bush') {
      const berry = target.berries.find((b) => !b.taken);
      if (!berry) return;
      berry.taken = true;
      this.world.hideInstance(this.world.berryMesh, berry.index);
      target.regrowAt = nowSec + 45;
      // A picked-clean bush shrinks until its berries grow back.
      if (!target.berries.some((b) => !b.taken)) this.world.setBushPicked(target, true);
      this.inventory.add('berry', 1);
      this.sounds.pickup();
      this.hud.floatText('+1 Emberberry', '#ff8a6a');
      this.hud.toast('Emberberry picked — press 5 to eat one');
      this.hud.checkObjective(3, true);
      this.hud.updateInventory(this.inventory);
      return;
    }
    target.hits++;
    this.sounds.chop();
    if (target.kind === 'tree') {
      // Wood lands on EVERY chop (2, 2, then the last 1), never all at the
      // end: the float always matches the pack, chop by chop.
      const give = Math.min(2, CONFIG.woodPerTree - (target.given || 0));
      target.given = (target.given || 0) + give;
      this.inventory.add('wood', give);
      this.hud.floatText(`+${give} Wood  ·  chop ${target.hits}/${CONFIG.gatherHitsTree}`, '#ffd97a');
      if (target.hits >= CONFIG.gatherHitsTree) {
        this.world.fellTree(target);
        this.sounds.build();
        this.hud.toast(`The pine comes down — ${CONFIG.woodPerTree} wood in all`);
        this.hud.checkObjective(1, true);
      }
    } else if (target.kind === 'rock') {
      // One stone per crack, three cracks to the boulder: the count in the
      // pack moves exactly when the float says it does.
      this.inventory.add('stone', 1);
      this.hud.floatText(`+1 Stone  ·  crack ${target.hits}/${CONFIG.gatherHitsRock}`, '#d8d2c4');
      if (target.hits >= CONFIG.gatherHitsRock) {
        target.alive = false;
        this.world.hideInstance(this.world.rockMesh, target.index);
        this.world.showRubble(target);
        target.regrowAt = nowSec + CONFIG.stumpRegrowSec;
        this.sounds.build();
        this.hud.toast(`The boulder splits — ${CONFIG.stonePerRock} stone in all`);
        this.hud.checkObjective(1, true);
      }
    } else if (target.kind === 'tuft') {
      this.hud.floatText(`Cut ${target.hits}/1`, '#e8d98a');
      target.alive = false;
      this.world.hideInstance(this.world.tuftMesh, target.index);
      this.world.showStub(target);
      target.regrowAt = nowSec + CONFIG.stumpRegrowSec;
      this.inventory.add('fibre', CONFIG.fibrePerTuft);
      this.sounds.pickup();
      this.hud.floatText(`+${CONFIG.fibrePerTuft} Fibre`, '#e8d98a');
    }
    this.hud.updateInventory(this.inventory);
  }

  hitWolf(wolf) {
    wolf.hp--;
    this.sounds.wolfHit();
    // A solid hit knocks the wolf back hard, so the player can breathe —
    // and a wolf that was circling the firelight answers the hit with a
    // lunge instead of melting back into the dark: the fight stays at camp.
    wolf.pos.x += (wolf.pos.x - this.player.pos.x) * 0.8;
    wolf.pos.z += (wolf.pos.z - this.player.pos.z) * 0.8;
    wolf.retreat = 1.2;
    wolf.lunge = CONFIG.wolfLungeDuration;
    if (wolf.hp <= 0) {
      this.wolves.remove(wolf);
      this.wolvesKilled++;
      this.inventory.add('meat', 1);
      this.sounds.wolfDie();
      this.hud.floatText('+1 Raw Meat — the wolf flees!', '#ff9a6a');
      this.hud.toast('Wolf driven off! It dropped raw meat — cook it at a fire (3)');
      this.hud.checkObjective(4, true);
      this.hud.updateInventory(this.inventory);
    } else {
      this.hud.floatText(`Hit! ${wolf.hp} more to drive it off`, '#ffb347');
    }
  }

  // ---- crafting & building ----------------------------------------------------
  tryBuild(recipeId) {
    if (!this.started || this.state.over) return;
    if (recipeId === 'eat') {
      // Cooked meat first (a real meal), berries when there is nothing better.
      // The floats show the REAL amounts healed — beside a fire the regen
      // runs too, and the player must see what the meal itself did.
      const eatMeal = (id, hungerGain, healGain, foodText) => {
        this.inventory.add(id, -1);
        const h0 = this.state.health, u0 = this.state.hunger;
        this.state.hunger = Math.min(100, this.state.hunger + hungerGain);
        this.state.health = Math.min(100, this.state.health + healGain);
        this.sounds.eat();
        const hp = Math.round(this.state.health - h0);
        const hu = Math.round(this.state.hunger - u0);
        this.hud.floatText(hp > 0 ? `+${hp} HP` : 'Health already full', '#7ddc8a', true);
        this.hud.floatText(`+${hu} Hunger`, '#ffb347');
        this.hud.toast(foodText);
      };
      if (this.inventory.get('cooked') >= 1) {
        eatMeal('cooked', CONFIG.cookedHunger, CONFIG.cookedHeal, 'Cooked meat — a proper meal by the fire');
      } else if (this.inventory.get('berry') >= 1) {
        eatMeal('berry', CONFIG.berryHunger, CONFIG.berryHeal, 'Emberberry — sweet, and it mends a little');
      } else {
        this.hud.toast('Nothing to eat — pick emberberries from the red bushes');
        return;
      }
      this.hud.updateInventory(this.inventory);
      return;
    }
    if (recipeId === 'cooked') {
      // Cooking works anywhere inside the firelight ring — the same ground
      // the wolves will not cross — so the ring on the ground is the answer
      // to "where can I cook?".
      const fire = this.world.nearestCampfire(this.player.pos, CONFIG.cookRange);
      if (!fire) { this.hud.toast('Cooking needs a lit campfire nearby — step inside the firelight ring'); return; }
      if (!this.inventory.pay('cooked')) { this.hud.toast('No raw meat to cook'); return; }
      this.inventory.add('cooked', 1);
      this.sounds.craft();
      this.hud.floatText('+1 Cooked Meat', '#ffb347');
      this.hud.toast('Meat sizzles over the fire — eat it with button 5');
      this.hud.updateInventory(this.inventory);
      return;
    }
    if (recipeId === 'campfire') {
      if (!this.inventory.canAfford('campfire')) { this.hud.toast('Campfire needs 4 wood and 3 stone'); return; }
      this.inventory.pay('campfire');
      const ahead = new THREE.Vector3(-Math.sin(this.player.yaw), 0, -Math.cos(this.player.yaw));
      const pos = this.player.pos.clone().addScaledVector(ahead, 2.2);
      this.world.addCampfire(pos);
      this.inventory.campfiresBuilt++;
      this.sounds.build();
      this.hud.floatText('Campfire built!', '#ffb347');
      this.hud.toast('The fire catches — wolves will not cross its light');
      this.hud.checkObjective(2, true);
      this.hud.updateInventory(this.inventory);
      this.hud.updateCraftButtons(this.inventory);
      return;
    }
    if (recipeId === 'torch') {
      if (!this.inventory.canAfford('torch')) { this.hud.toast('Torch needs 2 wood and 1 fibre'); return; }
      this.inventory.pay('torch');
      this.inventory.add('torch', 1);
      this.player.setTorch(true);
      this.inventory.torchesLit++;
      this.sounds.craft();
      this.hud.floatText('Torch lit!', '#ffd97a');
      this.hud.toast('Torch lit — wolves keep their distance');
      this.hud.updateInventory(this.inventory);
      this.hud.updateCraftButtons(this.inventory);
      return;
    }
    if (recipeId === 'shelter') {
      if (!this.inventory.canAfford('shelter')) { this.hud.toast('Shelter needs 6 wood and 3 fibre'); return; }
      this.inventory.pay('shelter');
      const ahead = new THREE.Vector3(-Math.sin(this.player.yaw), 0, -Math.cos(this.player.yaw));
      const pos = this.player.pos.clone().addScaledVector(ahead, 3.2);
      this.world.addShelter(pos);
      this.inventory.sheltersBuilt++;
      this.sounds.build();
      this.hud.floatText('Shelter raised!', '#c9b18a');
      this.hud.toast('Shelter built — press E beside it at night to sleep till dawn');
      this.hud.updateInventory(this.inventory);
      this.hud.updateCraftButtons(this.inventory);
    }
  }

  sleep() {
    this.state.hunger = Math.max(0, this.state.hunger - CONFIG.sleepHungerCost);
    this.state.timeFrac = 0.02;
    this.state.day++;
    this.state.isNight = false;
    this.wolves.clear();
    this.world.setTimeOfDay(this.state.timeFrac);
    this.sounds.dawn();
    this.hud.showMessage(`Day ${this.state.day} — you slept through the night`, 3);
    this.hud.toast(`Sleep cost ${CONFIG.sleepHungerCost} hunger — eat something`);
    this.hud.checkObjective(5, true);
    this.hud.updateClock(this.state.day, this.state.timeFrac, this.state.weather);
    this.state.warmth = 100;
  }

  // ---- day / night / survival --------------------------------------------------
  frame() {
    this.frames = (this.frames || 0) + 1;
    const dt = Math.min(0.05, this.clock.getDelta());
    const nowSec = this.clock.elapsedTime;
    if (this.gatherCd > 0) this.gatherCd -= dt;
    // Queued swings fire one at a time as the cooldown ends.
    if (this.interactQueue.length > 0 && this.gatherCd <= 0) {
      const ev = this.interactQueue.shift();
      this.tryInteract(ev);
    }
    if (this.started && !this.state.over) this.tickSurvival(dt, nowSec);
    this.player.update(dt, this.started && !this.state.over ? this.keys : { forward: false, back: false, left: false, right: false, run: false }, nowSec);
    this.player.updateCamera(this.camera, dt);
    const events = this.wolves.update(dt, this.state.isNight, this.player, this.world.campfires, this.player.torchLit, nowSec);
    for (const e of events) {
      if (e.type === 'attack') {
        this.state.health -= CONFIG.wolfDamage;
        this.sounds.hurt();
        this.hud.floatText(`-${CONFIG.wolfDamage} Health!`, '#ff5c3d');
        this.hud.toast('A wolf lunges! Fight back — click or press E (2 hits drives it off)');
      } else if (e.type === 'growl') {
        this.sounds.growl();
        this.hud.toast('Something growls beyond the firelight…');
      } else if (e.type === 'repelled') {
        this.hud.toast(this.player.torchLit ? 'Your torch holds the wolf back' : 'The firelight holds the wolf back — it will not cross the flames');
      }
    }
    // Hover targeting, throttled: the ring and label follow the cursor.
    this.hoverTimer -= dt;
    if (this.hoverTimer <= 0) {
      this.hoverTimer = 0.15;
      this.updateHover();
    }
    this.world.update(dt, nowSec, this.player.pos);
    if (this.started && !this.state.over) {
      this.hud.updateVitals(this.state.health, this.state.hunger, this.state.warmth, this.state.isNight);
      this.hud.updateClock(this.state.day, this.state.timeFrac, this.state.weather);
      this.hud.updateCraftButtons(this.inventory);
    }
    this.renderer.render(this.scene, this.camera);
  }

  tickSurvival(dt, nowSec) {
    const prevFrac = this.state.timeFrac;
    this.state.timeFrac += dt / CONFIG.dayLengthSec;
    if (this.state.timeFrac >= 1) {
      this.state.timeFrac -= 1;
      this.state.day++;
      this.wolves.spawnedTonight = 0;
      this.hud.showMessage(`Day ${this.state.day}`, 2.5);
      // The header updates in the same breath as the banner — never a lag.
      this.hud.updateClock(this.state.day, this.state.timeFrac, this.state.weather);
      this.sounds.dawn();
    }
    const wasNight = this.state.isNight;
    this.state.isNight = this.state.timeFrac >= CONFIG.nightStart && this.state.timeFrac < CONFIG.nightEnd;
    if (this.state.isNight && !wasNight) {
      this.hud.showMessage('Night falls — the gloom wolves come down', 3);
      this.hud.toast('Stay by the fire, or light your torch');
      this.sounds.growl();
    }
    if (!this.state.isNight && wasNight) {
      this.hud.showMessage('Dawn breaks — you survived the night', 3);
      this.wolvesDrivenOff += this.wolves.wolves.length;
      this.wolves.clear();
    }
    // Hunger always drains; faster at night.
    this.state.hunger -= CONFIG.hungerDrainPerSec * (this.state.isNight ? 1.5 : 1) * dt;
    if (this.state.hunger <= 0) {
      this.state.hunger = 0;
      this.state.health -= CONFIG.starveDamagePerSec * dt;
    }
    // Cold at night, unless a fire or shelter is near.
    const nearFire = this.world.nearestCampfire(this.player.pos, CONFIG.campfireLightRadius);
    const nearShelter = this.world.nearestShelter(this.player.pos, 5);
    if (this.state.isNight) {
      if (nearFire || nearShelter) {
        this.state.warmth = Math.min(100, this.state.warmth + CONFIG.warmthRegenPerSec * dt);
      } else {
        // A lit torch halves the cold: it lights the way and warms the hands.
        const coldRate = this.player.torchLit ? 3.2 * CONFIG.torchWarmthFactor : 3.2;
        this.state.warmth -= coldRate * dt;
        if (this.state.warmth <= 0) {
          this.state.warmth = 0;
          this.state.health -= CONFIG.coldDamagePerSec * dt;
        }
      }
    } else {
      this.state.warmth = Math.min(100, this.state.warmth + 2 * dt);
    }
    // Health slowly returns beside a lit campfire.
    if (nearFire) this.state.health = Math.min(100, this.state.health + CONFIG.fireHealPerSec * dt);
    // Fire crackle level follows the nearest fire.
    this.sounds.setFireLevel(nearFire ? 0.14 : 0);
    // Weather: a storm rolls in now and then, heavier at dusk.
    this.state.weatherTimer -= dt;
    if (this.state.weatherTimer <= 0) {
      this.state.weatherTimer = 45 + Math.random() * 40;
      const roll = Math.random();
      if (this.state.weather === 'clear') {
        if (roll < 0.3) { this.setWeather('rain'); this.hud.toast('Rain sweeps the valley'); }
        else if (roll < 0.42) { this.setWeather('storm'); this.hud.toast('A storm is coming — lightning on the ridge'); this.sounds.thunder(); }
      } else {
        this.setWeather('clear');
        this.hud.toast('The sky clears');
      }
    }
    if (this.state.weather === 'storm' && Math.random() < dt * 0.1) this.sounds.thunder();
    // The world lighting follows the clock.
    if (Math.abs(this.state.timeFrac - prevFrac) > 0.00001) this.world.setTimeOfDay(this.state.timeFrac);
    // Death.
    if (this.state.health <= 0) {
      this.state.health = 0;
      this.state.over = true;
      const cause = this.state.hunger <= 0
        ? `Hunger took you on day ${this.state.day}.`
        : this.state.warmth <= 0 && this.state.isNight
          ? `The cold night took you on day ${this.state.day}.`
          : `A gloom wolf brought you down on day ${this.state.day}.`;
      this.hud.showGameOver(cause,
        `You survived ${this.state.day - 1} day${this.state.day - 1 === 1 ? '' : 's'} · ` +
        `${this.wolvesKilled} ${this.wolvesKilled === 1 ? 'wolf' : 'wolves'} driven off · ` +
        `${this.inventory.campfiresBuilt} campfires · ${this.inventory.sheltersBuilt} shelters built.`);
    }
  }
}

window.__emberfall = new Game();
window.__game = true;
