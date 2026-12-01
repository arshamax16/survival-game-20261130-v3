// The threat: gloom wolves. They den on the ridge by day and come down at
// night, circling the player and lunging when close — but a lit campfire
// holds them off, and a torch makes them keep their distance.
import * as THREE from 'three';
import { CONFIG } from './config.js';
import { makeRng, range } from './random.js';

export class WolfPack {
  constructor(scene, world, seed) {
    this.scene = scene;
    this.world = world;
    this.rng = makeRng(seed ^ 0x51ed);
    this.wolves = [];
    this.spawnedTonight = 0;
    this.spawnTimer = 0;
  }

  makeWolfMesh() {
    const g = new THREE.Group();
    const fur = new THREE.MeshStandardMaterial({ color: 0x39415a, roughness: 1 });
    const furDark = new THREE.MeshStandardMaterial({ color: 0x1a1d26, roughness: 1 });
    const eyeMat = new THREE.MeshStandardMaterial({ color: 0xffd23d, emissive: 0xaa7700, emissiveIntensity: 0.9 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.55, 1.25), fur);
    body.position.y = 0.72;
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.46, 0.55), fur);
    head.position.set(0, 0.95, 0.82);
    const snout = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.2, 0.34), furDark);
    snout.position.set(0, 0.86, 1.18);
    const earL = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.26, 4), furDark);
    earL.position.set(-0.16, 1.28, 0.72);
    const earR = earL.clone();
    earR.position.x = 0.16;
    const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 5), eyeMat);
    eyeL.position.set(-0.13, 1.0, 1.1);
    const eyeR = eyeL.clone();
    eyeR.position.x = 0.13;
    const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.13, 0.7, 6), furDark);
    tail.position.set(0, 0.85, -0.78);
    tail.rotation.x = 0.9;
    g.add(body, head, snout, earL, earR, eyeL, eyeR, tail);
    const legs = [];
    for (const [x, z] of [[-0.2, 0.42], [0.2, 0.42], [-0.2, -0.42], [0.2, -0.42]]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 0.5, 6), furDark);
      leg.position.set(x, 0.25, z);
      legs.push(leg);
      g.add(leg);
    }
    g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    return { group: g, legs, head };
  }

  spawn(pos) {
    const { group, legs, head } = this.makeWolfMesh();
    group.position.copy(pos);
    group.position.y = this.world.heightAt(pos.x, pos.z);
    this.scene.add(group);
    const wolf = {
      group, legs, head, pos: group.position, hp: CONFIG.wolfHealth,
      state: 'stalk', attackCd: 0, phase: this.rng() * Math.PI * 2,
      growled: false, warned: false, retreat: 0, lunge: 0,
      speed: CONFIG.wolfSpeed * range(this.rng, 0.9, 1.15),
    };
    this.wolves.push(wolf);
    return wolf;
  }

  spawnAtRidge(count, playerPos) {
    for (let i = 0; i < count; i++) {
      const a = this.rng() * Math.PI * 2;
      const r = range(this.rng, 30, 42);
      const p = new THREE.Vector3(playerPos.x + Math.cos(a) * r, 0, playerPos.z + Math.sin(a) * r);
      const d = Math.hypot(p.x, p.z);
      if (d > CONFIG.worldRadius) { p.x *= CONFIG.worldRadius / d; p.z *= CONFIG.worldRadius / d; }
      p.y = this.world.heightAt(p.x, p.z);
      this.spawn(p);
    }
  }

  nearestWolf(pos, maxDist) {
    let best = null, bestD = maxDist;
    for (const w of this.wolves) {
      const d = Math.hypot(w.pos.x - pos.x, w.pos.z - pos.z);
      if (d < bestD) { bestD = d; best = w; }
    }
    return best;
  }

  remove(wolf) {
    this.scene.remove(wolf.group);
    this.wolves.splice(this.wolves.indexOf(wolf), 1);
  }

  clear() {
    for (const w of [...this.wolves]) this.remove(w);
    this.spawnedTonight = 0;
  }

  // dt seconds; isNight; player: Player; fires: campfire list; torchLit.
  // Returns events: {type:'attack', wolf} | {type:'flee', wolf} | {type:'growl', wolf}
  update(dt, isNight, player, fires, torchLit, nowSec) {
    const events = [];
    // A fresh pack each night, trickling in from the ridge — one at a time,
    // with a long gap, so a second wolf never gangs up mid-fight.
    if (isNight) {
      this.spawnTimer -= dt;
      if (this.spawnedTonight < CONFIG.wolvesPerNight && this.spawnTimer <= 0) {
        this.spawnAtRidge(1, player.pos);
        this.spawnedTonight++;
        this.spawnTimer = range(this.rng, CONFIG.wolfSpawnGapSec, CONFIG.wolfSpawnGapSec + 8);
      }
    } else if (this.wolves.length > 0) {
      // Dawn: the pack melts back to the ridge.
      for (const w of [...this.wolves]) {
        const away = new THREE.Vector3(w.pos.x - player.pos.x, 0, w.pos.z - player.pos.z).normalize();
        w.pos.x += away.x * w.speed * dt * 1.4;
        w.pos.z += away.z * w.speed * dt * 1.4;
        if (Math.hypot(w.pos.x - player.pos.x, w.pos.z - player.pos.z) > 48) this.remove(w);
      }
      return events;
    }
    for (const w of [...this.wolves]) {
      const toPlayer = new THREE.Vector3(player.pos.x - w.pos.x, 0, player.pos.z - w.pos.z);
      const dist = toPlayer.length();
      toPlayer.normalize();
      // Fire and torch keep them at bay.
      let repelled = false;
      for (const f of fires) {
        if (Math.hypot(w.pos.x - f.pos.x, w.pos.z - f.pos.z) < CONFIG.campfireLightRadius - 1.5
          && dist < CONFIG.campfireLightRadius + 2) repelled = true;
      }
      if (torchLit && dist < 4.5) repelled = true;
      // One wolf fights at a time: if another is already on the player, this
      // one holds off at 9 metres and circles instead of piling in.
      const anotherEngaged = this.wolves.some((o) => o !== w
        && Math.hypot(o.pos.x - player.pos.x, o.pos.z - player.pos.z) < CONFIG.wolfAttackRange + 3);
      let move = new THREE.Vector3();
      if (w.retreat > 0) {
        // Just bitten: back away from the player for a breath.
        w.retreat -= dt;
        move.copy(toPlayer).multiplyScalar(-w.speed * 0.9);
        w.state = 'stalk';
      } else if (w.lunge > 0) {
        // Lunging at the camp's edge: a wolf that has committed ignores the
        // firelight, bites once if it reaches the player, then falls back.
        // This is what lets the wolf quest be finished at camp — the fight
        // comes to the fire, the player never has to hike into the dark.
        w.lunge -= dt;
        move.copy(toPlayer).multiplyScalar(w.speed * 1.35);
        w.state = 'lunge';
        if (dist <= CONFIG.wolfAttackRange) {
          w.attackCd -= dt;
          if (w.attackCd <= 0) {
            w.attackCd = CONFIG.wolfAttackCooldownSec;
            w.retreat = 1.4;
            w.lunge = 0;
            events.push({ type: 'attack', wolf: w });
          }
        }
      } else if (repelled) {
        // Circle the firelight, snarling, never closing in — until the
        // player steps to the edge: then this wolf lunges.
        const tangent = new THREE.Vector3(-toPlayer.z, 0, toPlayer.x);
        move.copy(tangent).multiplyScalar(w.speed * 0.55);
        if (dist < CONFIG.campfireLightRadius) move.addScaledVector(toPlayer, -w.speed * 0.5);
        w.state = 'circle';
        if (dist < CONFIG.wolfLungeRange + 2) w.lunge = CONFIG.wolfLungeDuration;
        if (!w.growled) { w.growled = true; events.push({ type: 'growl', wolf: w }); }
        if (!w.warned) { w.warned = true; events.push({ type: 'repelled', wolf: w }); }
      } else if (anotherEngaged && dist > 9) {
        move.copy(toPlayer).multiplyScalar(w.speed * 0.7);
        w.state = 'stalk';
      } else if (anotherEngaged) {
        const tangent = new THREE.Vector3(-toPlayer.z, 0, toPlayer.x);
        move.copy(tangent).multiplyScalar(w.speed * 0.5);
        w.state = 'circle';
      } else if (dist > CONFIG.wolfAttackRange) {
        move.copy(toPlayer).multiplyScalar(w.speed);
        w.state = 'stalk';
        // The growl and the firelight warning fire once per wolf per night:
        // a circling pack must not spam the same toast every pass.
      } else {
        w.state = 'attack';
        w.attackCd -= dt;
        if (w.attackCd <= 0) {
          w.attackCd = CONFIG.wolfAttackCooldownSec;
          w.retreat = 1.4;
          events.push({ type: 'attack', wolf: w });
        }
      }
      w.pos.x += move.x * dt;
      w.pos.z += move.z * dt;
      w.pos.y = this.world.heightAt(w.pos.x, w.pos.z);
      // Face travel, run cycle, snarl bob.
      const face = move.lengthSq() > 0.01 ? Math.atan2(move.x, move.z) : Math.atan2(toPlayer.x, toPlayer.z);
      w.group.rotation.y = face;
      w.phase += dt * (w.state === 'stalk' ? 11 : 5);
      // A circling wolf stands tall and alert, legs planted — it reads as
      // waiting, never as lying down.
      const s = w.state === 'circle' ? 0 : Math.sin(w.phase);
      w.legs[0].rotation.x = s * 0.7;
      w.legs[3].rotation.x = s * 0.7;
      w.legs[1].rotation.x = -s * 0.7;
      w.legs[2].rotation.x = -s * 0.7;
      w.head.position.y = 0.95 + Math.sin(nowSec * 3 + w.phase) * 0.03 + (w.state === 'circle' ? 0.06 : 0);
    }
    return events;
  }
}
