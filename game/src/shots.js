// Screenshot presets: deterministic scene states for the maker's screenshots.
// ?shot=day|dusk|night|storm&seed=7 — each one stages a real frame of the
// running game (started, HUD live, wolves in view) from its own corner of
// the valley, so the four shots never repeat a framing: morning gathering
// with no fire yet, dusk lighting the first fire by the pond, night cooking
// with wolves circling, and a storm fight at the east boulders.
import * as THREE from 'three';
import { CONFIG } from './config.js';

export function parseShotParams(search) {
  const q = new URLSearchParams(search);
  return {
    shot: q.get('shot') || null,
    seed: Number(q.get('seed') || 7),
  };
}

// The pine nearest the valley's north clearing — the one the player chops.
function clearingPine(world) {
  const alive = world.trees.filter((t) => t.alive);
  alive.sort((a, b) => (a.pos.x * a.pos.x + (a.pos.z + 2) * (a.pos.z + 2)) - (b.pos.x * b.pos.x + (b.pos.z + 2) * (b.pos.z + 2)));
  return alive[0];
}

// Stage the game for a screenshot. game exposes: world, player, wolves,
// inventory, state {day, timeFrac, health, hunger, warmth}, hud, renderer,
// scene, camera, setWeather.
export function applyShotPreset(game, shot) {
  const { world, player, wolves, inventory } = game;
  game.started = true;
  game.state.health = 100;
  game.state.hunger = 82;
  game.state.warmth = 100;
  game.state.day = shot === 'night' || shot === 'storm' ? 2 : 1;
  game.hud.hideTitle();
  const hint = document.getElementById('hint');
  if (hint) hint.style.display = 'none';

  // The pack every shot shares: wood, stone, fibre and berries already
  // gathered. Meat and cooked food only show once the fire is lit.
  inventory.add('wood', 12); inventory.add('stone', 8); inventory.add('fibre', 6);
  inventory.add('berry', 5);

  // Face a point from the player's position.
  const face = (tx, tz) => { player.yaw = Math.atan2(tx - player.pos.x, tz - player.pos.z); };
  // Drop the player at a spot, facing a target.
  const place = (x, z, tx, tz) => {
    player.pos.set(x, 0, z);
    face(tx, tz);
  };

  // Each shot stages its own corner of the valley, its own camera side and
  // its own moment — nothing is reused between shots but the pack.
  let toastText = '';
  const done = [];
  if (shot === 'day') {
    // Morning, still gathering: the player picking emberberries in the open
    // meadow, shelter already raised, but no fire yet — the campfire is still
    // to build before dark, so objective 2 stays open.
    const pine = clearingPine(world);
    let bush = null; let bd = 1e9;
    for (const b of world.bushes) {
      const d = (b.pos.x - pine.pos.x) * (b.pos.x - pine.pos.x)
        + (b.pos.z - (pine.pos.z + 6)) * (b.pos.z - (pine.pos.z + 6));
      if (d < bd) { bd = d; bush = b; }
    }
    const bx = bush ? bush.pos.x : pine.pos.x, bz = bush ? bush.pos.z : pine.pos.z + 6;
    place(bx, bz + 1.5, bx, bz);
    player.camYaw = 1.05; player.camPitch = 0.32; player.camDist = 8.5;
    world.addShelter(new THREE.Vector3(player.pos.x - 5, 0, player.pos.z - 1));
    inventory.sheltersBuilt = 1;
    game.state.timeFrac = 0.16;
    game.setWeather('clear');
    wolves.spawn(new THREE.Vector3(player.pos.x + 2, 0, player.pos.z - 5));
    done.push(1);
    toastText = '+1 Emberberry  ·  the bush is heavy with fruit';
  } else if (shot === 'dusk') {
    // Dusk at the pond shore: the first fire just caught, the player tending
    // it with the torch in hand, a wolf watching from the far bank.
    place(-9, 7, -11, 7);
    player.camYaw = 0.2; player.camPitch = 0.30; player.camDist = 8;
    world.addCampfire(new THREE.Vector3(-11, 0, 7));
    world.addShelter(new THREE.Vector3(-5, 0, 4));
    inventory.add('meat', 2); inventory.add('cooked', 1);
    inventory.campfiresBuilt = 1; inventory.sheltersBuilt = 1;
    game.state.timeFrac = 0.49;
    game.setWeather('clear');
    player.setTorch(true);
    inventory.add('torch', 1);
    player.startSwing();
    wolves.spawn(new THREE.Vector3(-13, 0, 6.5));
    done.push(1, 2);
    toastText = 'The fire catches — wolves will not cross its light';
  } else if (shot === 'night') {
    // Deep night in the south meadow: cooking over the fire while two wolves
    // stalk in from the dark, shot from the west so the fire sits between them.
    place(2, 14, 5, 11);
    player.camYaw = -1.2; player.camPitch = 0.25; player.camDist = 8.5;
    world.addCampfire(new THREE.Vector3(5, 0, 11));
    world.addShelter(new THREE.Vector3(6, 0, 8));
    inventory.add('meat', 2); inventory.add('cooked', 1);
    inventory.campfiresBuilt = 1; inventory.sheltersBuilt = 1;
    game.state.timeFrac = 0.68;
    game.setWeather('clear');
    game.state.warmth = 64;
    game.state.hunger = 58;
    player.setTorch(true);
    inventory.add('torch', 1);
    wolves.spawn(new THREE.Vector3(6, 0, 19));
    wolves.spawn(new THREE.Vector3(10, 0, 17));
    done.push(1, 2, 3);
    toastText = 'Cook by the fire — the wolves are closing in';
  } else if (shot === 'storm') {
    // Dusk storm in the south meadow: a wolf lunges out of the rain and the
    // player meets it with the hatchet, the shelter behind them — the fight
    // is away from the fire, so no flame holds this one back.
    place(-6, 17, -9, 13);
    player.camYaw = 1.5; player.camPitch = 0.38; player.camDist = 6;
    world.addShelter(new THREE.Vector3(-11, 0, 19));
    inventory.add('meat', 2); inventory.add('cooked', 1);
    inventory.campfiresBuilt = 1; inventory.sheltersBuilt = 1;
    game.state.timeFrac = 0.52;
    game.setWeather('storm');
    game.state.warmth = 71;
    game.state.hunger = 70;
    player.setTorch(true);
    inventory.add('torch', 1);
    player.startSwing();
    wolves.spawn(new THREE.Vector3(-10.5, 0, 12));
    done.push(1, 2, 3);
    toastText = 'A wolf lunges! 2 hatchet hits drive it off — click or press E';
  }
  player.pos.y = world.heightAt(player.pos.x, player.pos.z);
  player.group.position.copy(player.pos);
  game.state.isNight = game.state.timeFrac >= CONFIG.nightStart && game.state.timeFrac < CONFIG.nightEnd;
  world.setTimeOfDay(game.state.timeFrac);
  game.hud.updateClock(game.state.day, game.state.timeFrac, game.state.weather);
  game.hud.updateVitals(game.state.health, game.state.hunger, game.state.warmth, game.state.isNight);
  game.hud.updateInventory(inventory);
  game.hud.updateCraftButtons(inventory);
  // Only the objectives this moment has actually earned read as done.
  for (const n of done) game.hud.checkObjective(n, true);
  player.snapCamera(game.camera);
  game.renderer.render(game.scene, game.camera);
  // Toast last, pinned on screen (no timer) so it is there when the shot lands.
  game.hud.toast(toastText, 60);
  document.getElementById('toast').textContent = toastText;
  window.__shotReady = true;
}
