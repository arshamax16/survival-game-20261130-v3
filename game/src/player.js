// The survivor: a low-poly wanderer with a hatchet, a bedroll and a torch
// slot — plus the third-person camera rig that always shows the danger ahead.
import * as THREE from 'three';
import { CONFIG } from './config.js';

export class Player {
  constructor(scene, world) {
    this.world = world;
    this.pos = new THREE.Vector3(4, 0, 6);
    this.pos.y = world.heightAt(this.pos.x, this.pos.z);
    this.yaw = Math.PI * 0.15;      // facing
    this.camYaw = Math.PI * 0.15;   // camera orbit
    this.camPitch = 0.42;
    this.camDist = 10.5;
    this.speed = 0;
    this.moving = false;
    this.running = false;
    this.swing = 0;                 // hatchet swing animation, 0..1
    this.swingTarget = null;        // what the swing is aimed at
    this.torchLit = false;
    this.group = new THREE.Group();
    this.buildMesh();
    this.group.position.copy(this.pos);
    scene.add(this.group);
    this.camera = null;
  }

  buildMesh() {
    const skin = new THREE.MeshStandardMaterial({ color: 0xc98d5f, roughness: 0.9 });
    const cloth = new THREE.MeshStandardMaterial({ color: 0x7a4a26, roughness: 1 });
    const clothDark = new THREE.MeshStandardMaterial({ color: 0x4a3220, roughness: 1 });
    const hair = new THREE.MeshStandardMaterial({ color: 0x2a1a0e, roughness: 1 });
    // Body: tunic, head, hood of hair, legs, arms, bedroll, hatchet.
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.42, 0.75, 4, 10), cloth);
    body.position.y = 1.05;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 10), skin);
    head.position.y = 1.95;
    const hairCap = new THREE.Mesh(new THREE.SphereGeometry(0.34, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), hair);
    hairCap.position.y = 2.0;
    const legL = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.7, 7), clothDark);
    legL.position.set(-0.2, 0.35, 0);
    const legR = legL.clone();
    legR.position.x = 0.2;
    this.legL = legL; this.legR = legR;
    const armR = new THREE.Group();
    armR.position.set(0.5, 1.55, 0);
    const armMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.62, 7), cloth);
    armMesh.position.y = -0.3;
    armR.add(armMesh);
    // Hatchet in the right hand.
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.62, 6),
      new THREE.MeshStandardMaterial({ color: 0x6b4a22, roughness: 1 }));
    handle.position.y = -0.62;
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.2, 0.05),
      new THREE.MeshStandardMaterial({ color: 0xb9c0c8, roughness: 0.35, metalness: 0.7 }));
    blade.position.set(0.14, -0.42, 0);
    armR.add(handle, blade);
    this.armR = armR;
    const armL = new THREE.Group();
    armL.position.set(-0.5, 1.55, 0);
    const armLMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.62, 7), cloth);
    armLMesh.position.y = -0.3;
    armL.add(armLMesh);
    this.armL = armL;
    // Bedroll on the back.
    const bedroll = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 0.5, 4, 8),
      new THREE.MeshStandardMaterial({ color: 0x5a6e46, roughness: 1 }));
    bedroll.rotation.z = Math.PI / 2;
    bedroll.position.set(0, 1.35, -0.42);
    // Torch glow when lit.
    this.torchLight = new THREE.PointLight(0xffb347, 0, 14, 1.8);
    this.torchLight.position.set(0, 2.2, 0);
    this.group.add(body, head, hairCap, legL, legR, armR, armL, bedroll, this.torchLight);
    this.group.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    this.walkPhase = 0;
  }

  setTorch(lit) {
    this.torchLit = lit;
    this.torchLight.intensity = lit ? 12 : 0;
  }

  // keys: {forward, back, left, right, run}; dt seconds.
  update(dt, keys, nowSec) {
    const fwd = (keys.forward ? 1 : 0) - (keys.back ? 1 : 0);
    const strafe = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
    this.moving = fwd !== 0 || strafe !== 0;
    this.running = !!keys.run && fwd > 0;
    const speed = this.running ? CONFIG.playerRunSpeed : CONFIG.playerSpeed;
    if (this.moving) {
      // Movement is relative to where the camera looks.
      const sin = Math.sin(this.camYaw), cos = Math.cos(this.camYaw);
      let dx = -sin * fwd + cos * strafe;
      let dz = -cos * fwd - sin * strafe;
      const len = Math.hypot(dx, dz) || 1;
      dx /= len; dz /= len;
      let nx = this.pos.x + dx * speed * dt;
      let nz = this.pos.z + dz * speed * dt;
      // Stay inside the valley, out of the rim walls.
      const d = Math.hypot(nx, nz);
      if (d > CONFIG.worldRadius) { nx *= CONFIG.worldRadius / d; nz *= CONFIG.worldRadius / d; }
      // Step around trunks and boulders.
      for (const t of this.world.trees) {
        if (!t.alive) continue;
        const ddx = nx - t.pos.x, ddz = nz - t.pos.z;
        const dd = Math.hypot(ddx, ddz);
        if (dd < t.radius + 0.5 && dd > 0.001) { nx = t.pos.x + (ddx / dd) * (t.radius + 0.5); nz = t.pos.z + (ddz / dd) * (t.radius + 0.5); }
      }
      for (const r of this.world.rocks) {
        if (!r.alive) continue;
        const ddx = nx - r.pos.x, ddz = nz - r.pos.z;
        const dd = Math.hypot(ddx, ddz);
        if (dd < r.radius + 0.5 && dd > 0.001) { nx = r.pos.x + (ddx / dd) * (r.radius + 0.5); nz = r.pos.z + (ddz / dd) * (r.radius + 0.5); }
      }
      // Tents and campfires are solid too: nobody walks onto a roof or
      // stands inside the flames. (Sleep still works: the sleep check
      // reaches 3.2 m, outside the tent's 2.2 m wall.)
      const solids = [];
      for (const s of this.world.shelters) solids.push([s.pos, CONFIG.shelterCollisionRadius]);
      for (const f of this.world.campfires) solids.push([f.pos, CONFIG.campfireCollisionRadius]);
      for (const [p, r] of solids) {
        const ddx = nx - p.x, ddz = nz - p.z;
        const dd = Math.hypot(ddx, ddz);
        if (dd < r && dd > 0.001) { nx = p.x + (ddx / dd) * r; nz = p.z + (ddz / dd) * r; }
      }
      this.pos.x = nx; this.pos.z = nz;
      this.pos.y = this.world.heightAt(nx, nz);
      // Face the direction of travel.
      const targetYaw = Math.atan2(dx, dz);
      let diff = targetYaw - this.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.yaw += diff * Math.min(1, dt * 12);
    }
    // Walk cycle + swing.
    if (this.moving) this.walkPhase += dt * (this.running ? 13 : 9);
    const swing = Math.sin(this.walkPhase) * (this.moving ? 0.55 : 0.06);
    this.legL.rotation.x = swing;
    this.legR.rotation.x = -swing;
    this.armL.rotation.x = -swing * 0.7;
    if (this.swing > 0) {
      this.swing = Math.max(0, this.swing - dt * 2.6);
      const s = Math.sin(this.swing * Math.PI);
      this.armR.rotation.x = -2.1 * s;
    } else {
      this.armR.rotation.x = swing * 0.7;
    }
    // Idle breathing.
    this.group.position.copy(this.pos);
    this.group.position.y += this.moving ? Math.abs(Math.sin(this.walkPhase)) * 0.05 : Math.sin(nowSec * 1.6) * 0.02;
    this.group.rotation.y = this.yaw;
    if (this.torchLit) this.torchLight.intensity = 11 + Math.sin(nowSec * 9) * 1.5 + Math.random() * 0.8;
  }

  startSwing() { if (this.swing <= 0) this.swing = 1; }

  // Third-person camera: behind the player, pulled in by terrain, always
  // looking slightly ahead so a wolf shows before it arrives.
  updateCamera(camera, dt) {
    const eye = new THREE.Vector3(
      this.pos.x + Math.sin(this.camYaw) * Math.cos(this.camPitch) * this.camDist,
      this.pos.y + 1.6 + Math.sin(this.camPitch) * this.camDist,
      this.pos.z + Math.cos(this.camYaw) * Math.cos(this.camPitch) * this.camDist,
    );
    const groundY = this.world.heightAt(eye.x, eye.z) + 0.7;
    if (eye.y < groundY) eye.y = groundY;
    camera.position.lerp(eye, Math.min(1, dt * 10));
    const look = new THREE.Vector3(
      this.pos.x - Math.sin(this.camYaw) * 2.2,
      this.pos.y + 1.5,
      this.pos.z - Math.cos(this.camYaw) * 2.2,
    );
    camera.lookAt(look);
  }

  // Snap the camera behind the player (used by screenshot presets).
  snapCamera(camera) {
    const eye = new THREE.Vector3(
      this.pos.x + Math.sin(this.camYaw) * Math.cos(this.camPitch) * this.camDist,
      this.pos.y + 1.6 + Math.sin(this.camPitch) * this.camDist,
      this.pos.z + Math.cos(this.camYaw) * Math.cos(this.camPitch) * this.camDist,
    );
    camera.position.copy(eye);
    camera.lookAt(this.pos.x - Math.sin(this.camYaw) * 2.2, this.pos.y + 1.5, this.pos.z - Math.cos(this.camYaw) * 2.2);
  }
}
