// Emberfall Vale — the world: terrain, flora, stone, water, sky, weather and
// the things the player builds. Everything the player gathers lives here as
// an instanced mesh with a small state record beside it.
import * as THREE from 'three';
import { CONFIG } from './config.js';
import { makeRng, makeFbm, range } from './random.js';

const tmpMatrix = new THREE.Matrix4();
const tmpPos = new THREE.Vector3();
const tmpQuat = new THREE.Quaternion();
const tmpScale = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

export class World {
  constructor(scene, seed) {
    this.scene = scene;
    this.rng = makeRng(seed);
    this.fbm = makeFbm(seed ^ 0x9e3779b9, 4);
    this.trees = [];
    this.rocks = [];
    this.bushes = [];
    this.tufts = [];
    this.campfires = [];
    this.shelters = [];
    this.rainOn = false;
    this.storm = false;
    this.lightning = 0;
    this.timeOfDay = 0.08;
    this.buildTerrain();
    this.buildFlora();
    this.buildSky();
    this.buildRain();
    this.buildPond();
    this.buildTargetRing();
  }

  // ---- terrain -------------------------------------------------------------
  heightAt(x, z) {
    const d = Math.hypot(x, z);
    const rim = Math.max(0, (d - 34) / 12); // the valley walls rise at the rim
    const h = this.fbm(x * 0.045 + 7.3, z * 0.045 + 2.9) * 2.6
      + this.fbm(x * 0.13 + 1.1, z * 0.13 + 8.4) * 0.7
      + rim * rim * 9.0;
    return h - 0.4;
  }

  buildTerrain() {
    const size = 130, seg = 110;
    const geo = new THREE.PlaneGeometry(size, size, seg, seg);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const grass = new THREE.Color(0x5b8f3e), grassDry = new THREE.Color(0x96a854);
    const rock = new THREE.Color(0x8a8378), sand = new THREE.Color(0xa89a6e);
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      const h = this.heightAt(x, z);
      pos.setY(i, h);
      const n = this.fbm(x * 0.09 + 3, z * 0.09 + 5);
      c.copy(grass).lerp(grassDry, Math.max(0, n) * 0.7);
      if (h > 3.2) c.lerp(rock, Math.min(1, (h - 3.2) / 2.5));
      if (h < 0.4) c.lerp(sand, Math.min(1, (0.4 - h) / 0.8 + 0.25));
      colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
    this.terrain = new THREE.Mesh(geo, mat);
    this.terrain.receiveShadow = true;
    this.scene.add(this.terrain);
  }

  scatterPos(minR, maxR) {
    for (let tries = 0; tries < 40; tries++) {
      const a = this.rng() * Math.PI * 2;
      const r = range(this.rng, minR, maxR);
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      const h = this.heightAt(x, z);
      if (h > 0.5 && h < 3.4) return new THREE.Vector3(x, h, z);
    }
    return new THREE.Vector3(8, this.heightAt(8, 0), 0);
  }

  // ---- flora & stone -------------------------------------------------------
  placeInstance(mesh, index, pos, rotY, scale, squashY = 1) {
    tmpQuat.setFromAxisAngle(UP, rotY);
    tmpScale.set(scale, scale * squashY, scale);
    tmpMatrix.compose(pos, tmpQuat, tmpScale);
    mesh.setMatrixAt(index, tmpMatrix);
  }

  buildFlora() {
    const rng = this.rng;
    // Pines: trunk + two stacked cones, all instanced.
    const trunkGeo = new THREE.CylinderGeometry(0.22, 0.34, 2.2, 7);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5d4126, roughness: 1 });
    const coneGeo = new THREE.ConeGeometry(1.7, 3.6, 8);
    const coneMat = new THREE.MeshStandardMaterial({ color: 0x2e5d2a, roughness: 1 });
    const cone2Geo = new THREE.ConeGeometry(1.25, 2.8, 8);
    this.trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, CONFIG.treeCount);
    this.canopies = new THREE.InstancedMesh(coneGeo, coneMat, CONFIG.treeCount);
    this.canopies2 = new THREE.InstancedMesh(cone2Geo, coneMat, CONFIG.treeCount);
    this.trunks.castShadow = this.canopies.castShadow = this.canopies2.castShadow = true;
    for (let i = 0; i < CONFIG.treeCount; i++) {
      // The starter pine stands a few steps from spawn (4, 6): a new player
      // sees it at once, chops it, and holds the campfire's wood in one tree.
      const p = i === 0 ? new THREE.Vector3(9.5, this.heightAt(9.5, 2.5), 2.5) : this.scatterPos(6, 42);
      const s = i === 0 ? 1.15 : range(rng, 0.85, 1.5);
      const rot = rng() * Math.PI * 2;
      this.placeInstance(this.trunks, i, new THREE.Vector3(p.x, p.y + 1.1 * s, p.z), rot, s);
      this.placeInstance(this.canopies, i, new THREE.Vector3(p.x, p.y + 3.4 * s, p.z), rot, s);
      this.placeInstance(this.canopies2, i, new THREE.Vector3(p.x, p.y + 5.2 * s, p.z), rot, s);
      this.trees.push({ kind: 'tree', pos: p, scale: s, rot, hits: 0, alive: true, index: i, radius: 0.6 * s, regrowAt: 0 });
    }
    // Boulders.
    const rockGeo = new THREE.DodecahedronGeometry(1.1, 0);
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x8a8580, roughness: 0.95, flatShading: true });
    this.rockMesh = new THREE.InstancedMesh(rockGeo, rockMat, CONFIG.rockCount);
    this.rockMesh.castShadow = true;
    for (let i = 0; i < CONFIG.rockCount; i++) {
      // The starter boulder sits beside the starter pine: one tree + one
      // boulder is the whole campfire, both inside a short walk from spawn.
      const p = i === 0 ? new THREE.Vector3(0.5, this.heightAt(0.5, 11), 11) : this.scatterPos(5, 42);
      const s = i === 0 ? 1.1 : range(rng, 0.7, 1.5);
      const rot = rng() * Math.PI * 2;
      this.placeInstance(this.rockMesh, i, new THREE.Vector3(p.x, p.y + 0.35 * s, p.z), rot, s, 0.75);
      this.rocks.push({ kind: 'rock', pos: p, scale: s, rot, hits: 0, alive: true, index: i, radius: 1.1 * s, regrowAt: 0 });
    }
    // Emberberry bushes: dark shrub + BIG red berry dots that glow — a bush
    // must read as food from across the meadow, never as a wolf's eyes.
    const bushGeo = new THREE.SphereGeometry(1.0, 8, 6);
    const bushMat = new THREE.MeshStandardMaterial({ color: 0x3a6b2e, roughness: 1 });
    const berryGeo = new THREE.SphereGeometry(0.22, 6, 5);
    const berryMat = new THREE.MeshStandardMaterial({ color: 0xff2a1e, emissive: 0xff2200, emissiveIntensity: 1.0, roughness: 0.5 });
    this.bushMesh = new THREE.InstancedMesh(bushGeo, bushMat, CONFIG.bushCount);
    this.berryMesh = new THREE.InstancedMesh(berryGeo, berryMat, CONFIG.bushCount * 3);
    this.bushMesh.castShadow = true;
    for (let i = 0; i < CONFIG.bushCount; i++) {
      // Three starter berry bushes grow around spawn, not one: the berry
      // quest is findable in the first minutes, not after half an hour.
      const starter = [
        new THREE.Vector3(8.5, this.heightAt(8.5, 11.5), 11.5),
        new THREE.Vector3(13.5, this.heightAt(13.5, 7), 7),
        new THREE.Vector3(5, this.heightAt(5, 14.5), 14.5),
      ];
      const p = i < 3 ? starter[i] : this.scatterPos(4, 40);
      const s = i < 3 ? 1.1 : range(rng, 0.8, 1.3);
      const rot = rng() * Math.PI * 2;
      this.placeInstance(this.bushMesh, i, new THREE.Vector3(p.x, p.y + 0.5 * s, p.z), rot, s, 0.62);
      const berries = [];
      for (let b = 0; b < 3; b++) {
        const bp = new THREE.Vector3(p.x + range(rng, -0.6, 0.6) * s, p.y + range(rng, 0.5, 1.0) * s, p.z + range(rng, -0.6, 0.6) * s);
        this.placeInstance(this.berryMesh, i * 3 + b, bp, 0, 1);
        berries.push({ pos: bp, taken: false, index: i * 3 + b });
      }
      this.bushes.push({ kind: 'bush', pos: p, scale: s, rot, berries, alive: true, index: i, radius: 1.0 * s, regrowAt: 0 });
    }
    // Fibre grass tufts: pale golden cones.
    const tuftGeo = new THREE.ConeGeometry(0.55, 1.5, 5);
    const tuftMat = new THREE.MeshStandardMaterial({ color: 0xb8a24a, roughness: 1 });
    this.tuftMesh = new THREE.InstancedMesh(tuftGeo, tuftMat, CONFIG.tuftCount);
    for (let i = 0; i < CONFIG.tuftCount; i++) {
      // The starter fibre tuft grows at the player's feet, by spawn.
      const p = i === 0 ? new THREE.Vector3(1, this.heightAt(1, 2.5), 2.5) : this.scatterPos(3, 40);
      const s = i === 0 ? 1.1 : range(rng, 0.8, 1.4);
      this.placeInstance(this.tuftMesh, i, new THREE.Vector3(p.x, p.y + 0.6 * s, p.z), rng() * Math.PI * 2, s);
      this.tufts.push({ kind: 'tuft', pos: p, scale: s, hits: 0, alive: true, index: i, radius: 0.7 * s, regrowAt: 0 });
    }
    // Stumps left behind by felled pines.
    const stumpGeo = new THREE.CylinderGeometry(0.3, 0.38, 0.5, 7);
    const stumpMat = new THREE.MeshStandardMaterial({ color: 0x7a5a34, roughness: 1 });
    this.stumpMesh = new THREE.InstancedMesh(stumpGeo, stumpMat, CONFIG.treeCount);
    this.stumpMesh.count = 0;
    this.stumpCount = 0;
    // Rubble left by a cracked boulder, and the cut stub of a fibre tuft:
    // a spent node must LOOK spent, never like a fresh one to harvest again.
    const rubbleGeo = new THREE.DodecahedronGeometry(0.55, 0);
    const rubbleMat = new THREE.MeshStandardMaterial({ color: 0x6e6963, roughness: 1, flatShading: true });
    this.rubbleMesh = new THREE.InstancedMesh(rubbleGeo, rubbleMat, CONFIG.rockCount);
    this.rubbleMesh.count = 0;
    const stubGeo = new THREE.ConeGeometry(0.3, 0.4, 5);
    const stubMat = new THREE.MeshStandardMaterial({ color: 0x8a7434, roughness: 1 });
    this.stubMesh = new THREE.InstancedMesh(stubGeo, stubMat, CONFIG.tuftCount);
    this.stubMesh.count = 0;
    this.scene.add(this.trunks, this.canopies, this.canopies2, this.rockMesh, this.bushMesh, this.berryMesh, this.tuftMesh, this.stumpMesh, this.rubbleMesh, this.stubMesh);
    this.trunks.instanceMatrix.needsUpdate = true;
    this.canopies.instanceMatrix.needsUpdate = true;
    this.canopies2.instanceMatrix.needsUpdate = true;
    this.rockMesh.instanceMatrix.needsUpdate = true;
    this.bushMesh.instanceMatrix.needsUpdate = true;
    this.berryMesh.instanceMatrix.needsUpdate = true;
    this.tuftMesh.instanceMatrix.needsUpdate = true;
  }

  hideInstance(mesh, index) {
    tmpMatrix.makeScale(0, 0, 0);
    mesh.setMatrixAt(index, tmpMatrix);
    mesh.instanceMatrix.needsUpdate = true;
  }

  showInstance(mesh, index, pos, rotY, scale, squashY = 1) {
    this.placeInstance(mesh, index, pos, rotY, scale, squashY);
    mesh.instanceMatrix.needsUpdate = true;
  }

  // ---- spent-node visuals --------------------------------------------------
  // A cracked boulder leaves a low rubble pile in its place. The rubble
  // reuses the rock's own slot, so cracking and regrowing never leaks one.
  showRubble(rock) {
    this.placeInstance(this.rubbleMesh, rock.index, new THREE.Vector3(rock.pos.x, rock.pos.y + 0.18 * rock.scale, rock.pos.z), rock.rot, rock.scale * 0.6, 0.4);
    this.rubbleMesh.count = Math.max(this.rubbleMesh.count, rock.index + 1);
    this.rubbleMesh.instanceMatrix.needsUpdate = true;
  }

  hideRubble(rock) {
    this.hideInstance(this.rubbleMesh, rock.index);
  }

  // A cut fibre tuft leaves a short stub.
  showStub(tuft) {
    this.placeInstance(this.stubMesh, tuft.index, new THREE.Vector3(tuft.pos.x, tuft.pos.y + 0.15, tuft.pos.z), 0, tuft.scale * 0.7);
    this.stubMesh.count = Math.max(this.stubMesh.count, tuft.index + 1);
    this.stubMesh.instanceMatrix.needsUpdate = true;
  }

  hideStub(tuft) {
    this.hideInstance(this.stubMesh, tuft.index);
  }

  // A picked-clean bush shrinks and dulls until its berries grow back.
  setBushPicked(bush, picked) {
    const s = picked ? bush.scale * 0.72 : bush.scale;
    this.placeInstance(this.bushMesh, bush.index, new THREE.Vector3(bush.pos.x, bush.pos.y + 0.5 * s, bush.pos.z), bush.rot, s, 0.62);
    this.bushMesh.instanceMatrix.needsUpdate = true;
  }

  // ---- target ring -----------------------------------------------------------
  // The hover/selection ring: a flat gold ring on the ground under whatever
  // the player is about to gather or fight, so the target is never a guess.
  buildTargetRing() {
    const geo = new THREE.RingGeometry(0.85, 1.05, 32);
    const mat = new THREE.MeshBasicMaterial({ color: 0xffc94d, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false });
    this.targetRing = new THREE.Mesh(geo, mat);
    this.targetRing.rotation.x = -Math.PI / 2;
    this.targetRing.visible = false;
    this.scene.add(this.targetRing);
    const wolfGeo = new THREE.RingGeometry(0.85, 1.05, 32);
    const wolfMat = new THREE.MeshBasicMaterial({ color: 0xff5c3d, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false });
    this.wolfRing = new THREE.Mesh(wolfGeo, wolfMat);
    this.wolfRing.rotation.x = -Math.PI / 2;
    this.wolfRing.visible = false;
    this.scene.add(this.wolfRing);
  }

  showTargetRing(pos, radius, isWolf = false) {
    const ring = isWolf ? this.wolfRing : this.targetRing;
    const other = isWolf ? this.targetRing : this.wolfRing;
    other.visible = false;
    ring.position.set(pos.x, this.heightAt(pos.x, pos.z) + 0.15, pos.z);
    ring.scale.setScalar(Math.max(1, radius));
    ring.visible = true;
  }

  hideTargetRing() {
    this.targetRing.visible = false;
    this.wolfRing.visible = false;
  }

  fellTree(tree) {
    tree.alive = false;
    this.hideInstance(this.trunks, tree.index);
    this.hideInstance(this.canopies, tree.index);
    this.hideInstance(this.canopies2, tree.index);
    const i = this.stumpCount++;
    this.stumpMesh.count = this.stumpCount;
    this.placeInstance(this.stumpMesh, i, new THREE.Vector3(tree.pos.x, tree.pos.y + 0.25, tree.pos.z), tree.index, tree.scale);
    this.stumpMesh.instanceMatrix.needsUpdate = true;
    tree.regrowAt = performance.now() / 1000 + CONFIG.stumpRegrowSec;
  }

  regrow(nowSec) {
    for (const t of this.trees) {
      if (!t.alive && nowSec >= t.regrowAt) {
        t.alive = true; t.hits = 0;
        // A regrown pine comes back young — visibly smaller, so nobody
        // mistakes it for the big tree that was just felled.
        const s = t.scale * 0.75;
        this.showInstance(this.trunks, t.index, new THREE.Vector3(t.pos.x, t.pos.y + 1.1 * s, t.pos.z), t.rot, s);
        this.showInstance(this.canopies, t.index, new THREE.Vector3(t.pos.x, t.pos.y + 3.4 * s, t.pos.z), t.rot, s);
        this.showInstance(this.canopies2, t.index, new THREE.Vector3(t.pos.x, t.pos.y + 5.2 * s, t.pos.z), t.rot, s);
      }
    }
    for (const r of this.rocks) {
      if (!r.alive && nowSec >= r.regrowAt) {
        r.alive = true; r.hits = 0;
        this.hideRubble(r);
        const s = r.scale * 0.75;
        this.showInstance(this.rockMesh, r.index, new THREE.Vector3(r.pos.x, r.pos.y + 0.35 * s, r.pos.z), r.rot, s, 0.75);
      }
    }
    for (const t of this.tufts) {
      if (!t.alive && nowSec >= t.regrowAt) {
        t.alive = true; t.hits = 0;
        this.hideStub(t);
        const s = t.scale * 0.75;
        this.showInstance(this.tuftMesh, t.index, new THREE.Vector3(t.pos.x, t.pos.y + 0.6 * s, t.pos.z), t.index, s);
      }
    }
    for (const b of this.bushes) {
      if (nowSec >= b.regrowAt) {
        let hadTaken = false;
        for (const berry of b.berries) {
          if (berry.taken) {
            berry.taken = false; hadTaken = true;
            this.showInstance(this.berryMesh, berry.index, berry.pos, 0, 1);
          }
        }
        if (hadTaken) this.setBushPicked(b, false);
        b.regrowAt = Infinity;
      }
    }
  }

  // The nearest thing the player can gather from a position, or null.
  nearestGatherable(pos, maxDist) {
    let best = null, bestD = maxDist;
    const consider = (g) => {
      if (!g.alive) return;
      if (g.kind === 'bush' && !g.berries.some((b) => !b.taken)) return;
      const d = Math.hypot(g.pos.x - pos.x, g.pos.z - pos.z) - g.radius;
      if (d < bestD) { bestD = d; best = g; }
    };
    for (const t of this.trees) consider(t);
    for (const r of this.rocks) consider(r);
    for (const b of this.bushes) consider(b);
    for (const t of this.tufts) consider(t);
    return best;
  }

  // ---- sky, sun, moon, stars ----------------------------------------------
  buildSky() {
    this.hemi = new THREE.HemisphereLight(0xbfd9ff, 0x3d5a2e, 0.9);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xffe6b0, 2.2);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    const sc = this.sun.shadow.camera;
    sc.left = -40; sc.right = 40; sc.top = 40; sc.bottom = -40; sc.far = 160;
    this.scene.add(this.sun, this.sun.target);
    this.moonLight = new THREE.DirectionalLight(0x8fa8ff, 0.0);
    this.moonLight.position.set(-30, 40, -20);
    this.scene.add(this.moonLight, this.moonLight.target);
    // Sun disc and moon disc.
    this.sunDisc = new THREE.Mesh(new THREE.CircleGeometry(4.5, 24),
      new THREE.MeshBasicMaterial({ color: 0xffdf8a, fog: false, transparent: true, opacity: 0.95 }));
    this.moonDisc = new THREE.Mesh(new THREE.CircleGeometry(3.2, 24),
      new THREE.MeshBasicMaterial({ color: 0xe8eefc, fog: false, transparent: true, opacity: 0.95 }));
    this.scene.add(this.sunDisc, this.moonDisc);
    // Stars.
    const starCount = 700;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const a = this.rng() * Math.PI * 2;
      const e = range(this.rng, 0.12, 1.45);
      const r = 220;
      starPos[i * 3] = Math.cos(a) * Math.cos(e) * r;
      starPos[i * 3 + 1] = Math.sin(e) * r;
      starPos[i * 3 + 2] = Math.sin(a) * Math.cos(e) * r;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    this.stars = new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xdfe8ff, size: 1.6, sizeAttenuation: false, fog: false, transparent: true, opacity: 0 }));
    this.scene.add(this.stars);
    // Drifting clouds.
    this.clouds = [];
    this.cloudMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, transparent: true, opacity: 0.85, flatShading: true });
    const cloudMat = this.cloudMat;
    for (let i = 0; i < 9; i++) {
      const g = new THREE.Group();
      const puffs = 3 + Math.floor(this.rng() * 3);
      for (let p = 0; p < puffs; p++) {
        const s = new THREE.Mesh(new THREE.SphereGeometry(range(this.rng, 2.5, 5), 7, 6), cloudMat);
        s.position.set(range(this.rng, -6, 6), range(this.rng, -0.6, 0.6), range(this.rng, -2.5, 2.5));
        s.scale.y = 0.45;
        g.add(s);
      }
      g.position.set(range(this.rng, -70, 70), range(this.rng, 26, 40), range(this.rng, -70, 70));
      g.userData.speed = range(this.rng, 0.4, 1.1);
      this.clouds.push(g);
      this.scene.add(g);
    }
    this.scene.fog = new THREE.Fog(0x9db8d4, 55, 150);
    this.scene.background = new THREE.Color(0x9db8d4);
  }

  buildRain() {
    const count = 900;
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = range(this.rng, -45, 45);
      pos[i * 3 + 1] = range(this.rng, 0, 40);
      pos[i * 3 + 2] = range(this.rng, -45, 45);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.rain = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xaac8e8, size: 0.16, transparent: true, opacity: 0.5 }));
    this.rain.visible = false;
    this.scene.add(this.rain);
  }

  buildPond() {
    const geo = new THREE.CircleGeometry(7.5, 28);
    const mat = new THREE.MeshStandardMaterial({ color: 0x3d8ab0, roughness: 0.15, metalness: 0.35, transparent: true, opacity: 0.88 });
    this.pond = new THREE.Mesh(geo, mat);
    this.pond.rotation.x = -Math.PI / 2;
    const px = -16, pz = 13;
    this.pond.position.set(px, this.heightAt(px, pz) + 0.35, pz);
    this.scene.add(this.pond);
  }

  // ---- built structures ------------------------------------------------------
  addCampfire(pos) {
    const g = new THREE.Group();
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0x7d7670, roughness: 1, flatShading: true });
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      const s = new THREE.Mesh(new THREE.DodecahedronGeometry(0.32, 0), stoneMat);
      s.position.set(Math.cos(a) * 0.85, 0.12, Math.sin(a) * 0.85);
      s.castShadow = true;
      g.add(s);
    }
    const logMat = new THREE.MeshStandardMaterial({ color: 0x4a2f16, roughness: 1 });
    for (let i = 0; i < 3; i++) {
      const log = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 1.5, 6), logMat);
      log.rotation.z = Math.PI / 2;
      log.rotation.y = (i / 3) * Math.PI;
      log.position.y = 0.22;
      g.add(log);
    }
    const flameMat = new THREE.MeshBasicMaterial({ color: 0xffa63d, transparent: true, opacity: 0.92 });
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.45, 1.3, 8), flameMat);
    flame.position.y = 0.9;
    g.add(flame);
    const glow = new THREE.PointLight(0xff9a3c, 26, 26, 1.8);
    glow.position.y = 1.4;
    g.add(glow);
    // A faint ring marks the firelight's edge on the ground: cooking works
    // anywhere inside it, and wolves will not cross it while you stand
    // within — the ring is the answer to "where can I cook?".
    const ringGeo = new THREE.RingGeometry(CONFIG.campfireLightRadius - 0.25, CONFIG.campfireLightRadius, 48);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xff9a3c, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.06;
    g.add(ring);
    // Rising embers.
    const eCount = 26;
    const ePos = new Float32Array(eCount * 3);
    for (let i = 0; i < eCount; i++) {
      ePos[i * 3] = range(this.rng, -0.3, 0.3);
      ePos[i * 3 + 1] = range(this.rng, 0.5, 2.6);
      ePos[i * 3 + 2] = range(this.rng, -0.3, 0.3);
    }
    const eGeo = new THREE.BufferGeometry();
    eGeo.setAttribute('position', new THREE.BufferAttribute(ePos, 3));
    const embers = new THREE.Points(eGeo, new THREE.PointsMaterial({ color: 0xffb347, size: 0.14, transparent: true, opacity: 0.9 }));
    g.add(embers);
    g.position.copy(pos);
    g.position.y = this.heightAt(pos.x, pos.z);
    this.scene.add(g);
    const fire = { group: g, flame, glow, embers, pos: g.position.clone(), lit: true };
    this.campfires.push(fire);
    return fire;
  }

  addShelter(pos) {
    const g = new THREE.Group();
    const canvasMat = new THREE.MeshStandardMaterial({ color: 0x8a6f45, roughness: 1, side: THREE.DoubleSide });
    const roof = new THREE.Mesh(new THREE.ConeGeometry(2.6, 2.2, 4), canvasMat);
    roof.position.y = 1.35;
    roof.rotation.y = Math.PI / 4;
    roof.scale.set(1.4, 1, 1);
    roof.castShadow = true;
    g.add(roof);
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x5d4126, roughness: 1 });
    for (const [x, z] of [[-1.5, -0.9], [1.5, -0.9], [-1.5, 0.9], [1.5, 0.9]]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 1.6, 6), poleMat);
      pole.position.set(x, 0.8, z);
      g.add(pole);
    }
    const bed = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.25, 1.1), new THREE.MeshStandardMaterial({ color: 0x5a6e46, roughness: 1 }));
    bed.position.y = 0.15;
    g.add(bed);
    const lamp = new THREE.PointLight(0xffc06a, 5, 8, 2);
    lamp.position.y = 1.6;
    g.add(lamp);
    g.position.copy(pos);
    g.position.y = this.heightAt(pos.x, pos.z);
    this.scene.add(g);
    const shelter = { group: g, pos: g.position.clone() };
    this.shelters.push(shelter);
    return shelter;
  }

  nearestCampfire(pos, maxDist) {
    let best = null, bestD = maxDist;
    for (const f of this.campfires) {
      const d = Math.hypot(f.pos.x - pos.x, f.pos.z - pos.z);
      if (d < bestD) { bestD = d; best = f; }
    }
    return best;
  }

  nearestShelter(pos, maxDist) {
    let best = null, bestD = maxDist;
    for (const s of this.shelters) {
      const d = Math.hypot(s.pos.x - pos.x, s.pos.z - pos.z);
      if (d < bestD) { bestD = d; best = s; }
    }
    return best;
  }

  // ---- day / night / weather -------------------------------------------------
  // frac: 0 dawn, 0.25 noon, 0.5 dusk, 0.75 midnight.
  setTimeOfDay(frac) {
    this.timeOfDay = frac;
    const dayness = Math.max(0, Math.sin(frac * Math.PI * 2)); // 1 at noon, 0 at night
    const duskness = Math.max(0, 1 - Math.abs(Math.sin(frac * Math.PI * 2)) * 2.2);
    const sunAngle = frac * Math.PI * 2; // 0 dawn (east horizon), 0.25 noon (overhead), 0.5 dusk, 0.75 midnight
    const sunDir = new THREE.Vector3(Math.cos(sunAngle), Math.sin(sunAngle), 0.35).normalize();
    this.sun.position.copy(sunDir).multiplyScalar(90);
    this.sun.target.position.set(0, 0, 0);
    this.sun.intensity = 0.4 + dayness * 2.4;
    this.sun.color.setHSL(0.09, 0.75, 0.55 + dayness * 0.12);
    this.moonLight.intensity = (1 - dayness) * 0.55;
    this.hemi.intensity = 0.35 + dayness * 0.85;
    this.stars.material.opacity = Math.max(0, 1 - dayness * 1.6) * 0.95;
    this.sunDisc.position.copy(sunDir).multiplyScalar(200);
    this.sunDisc.visible = sunDir.y > -0.06;
    this.moonDisc.position.set(-sunDir.x * 200, Math.max(18, -sunDir.y * 200), -60);
    this.moonDisc.visible = sunDir.y < 0.1;
    const skyDay = new THREE.Color(0x8fc3e8), skyDusk = new THREE.Color(0xe88a4a), skyNight = new THREE.Color(0x0d1626);
    const sky = new THREE.Color().copy(skyNight).lerp(skyDay, dayness).lerp(skyDusk, duskness * 0.55);
    this.scene.background.copy(sky);
    this.scene.fog.color.copy(sky);
    this.scene.fog.near = 55 - (1 - dayness) * 22;
    this.scene.fog.far = 150 - (1 - dayness) * 55;
    this.cloudMat.opacity = 0.28 + dayness * 0.55;
  }

  setWeather(kind) {
    this.storm = kind === 'storm';
    this.rainOn = kind === 'rain' || kind === 'storm';
    this.rain.visible = this.rainOn;
  }

  update(dt, nowSec, playerPos) {
    // Rain falls around the player.
    if (this.rainOn) {
      const pos = this.rain.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        let y = pos.getY(i) - dt * 26;
        if (y < 0) {
          y = 38;
          pos.setX(i, playerPos.x + range(this.rng, -45, 45));
          pos.setZ(i, playerPos.z + range(this.rng, -45, 45));
        }
        pos.setY(i, y);
      }
      pos.needsUpdate = true;
    }
    // Lightning during storms.
    if (this.storm && this.rng() < dt * 0.12) this.lightning = 1;
    if (this.lightning > 0) {
      this.lightning = Math.max(0, this.lightning - dt * 4);
      this.sun.intensity += this.lightning * 2.4;
    }
    // Campfire flicker + embers.
    for (const f of this.campfires) {
      const flick = 0.86 + Math.sin(nowSec * 11 + f.pos.x) * 0.09 + this.rng() * 0.08;
      f.glow.intensity = 26 * flick;
      f.flame.scale.set(flick, 0.9 + Math.sin(nowSec * 7) * 0.14, flick);
      const pos = f.embers.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        let y = pos.getY(i) + dt * (0.9 + (i % 5) * 0.22);
        if (y > 2.8) y = 0.5;
        pos.setY(i, y);
      }
      pos.needsUpdate = true;
    }
    // Clouds drift.
    for (const c of this.clouds) {
      c.position.x += c.userData.speed * dt;
      if (c.position.x > 85) c.position.x = -85;
    }
    // Pond shimmer.
    this.pond.material.opacity = 0.82 + Math.sin(nowSec * 0.8) * 0.05;
    this.regrow(nowSec);
  }
}
