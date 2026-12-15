// Builds a map (see maps/): sky, terrain, props, colliders and the data the
// AI needs (patrol routes, spawn points).

import * as THREE from 'three';
import { createMaterials } from './materials.js';
import { createSky } from './sky.js';
import { createTerrain } from './terrain.js';
import { PropBuilder } from './props.js';

const toVec = ([x, z]) => new THREE.Vector3(x, 0, z);

export class Level {
  constructor(game, map) {
    const { scene, renderer, world } = game;
    this.map = map;
    this.half = map.half;
    this.world = world;
    world.bounds = map.half - 0.7; // inner face of the perimeter wall, minus a little
    this.mats = createMaterials(renderer, { theme: map.theme, ground: map.ground });
    this.sky = createSky(scene, renderer, map.sky);
    createTerrain(scene, this.mats, this.sky.sunDir, map.theme);

    this.group = new THREE.Group();
    scene.add(this.group);

    const b = new PropBuilder(this.group, world, this.mats);
    map.build(b);
    b.finish();

    this.builder = b;
    this.barrels = b.barrels;
    this.rocketCrates = b.rocketCrates;
    this.blinkers = b.blinkers;
    this.barrelSpots = b.barrels.map((r) => [r.position.x, r.position.z]);

    const [sx, sy, sz] = map.spawn.position;
    this.spawn = { position: new THREE.Vector3(sx, sy, sz), yaw: map.spawn.yaw };

    // Loops the enemies walk while unaware of the player.
    this.patrolRoutes = map.patrolRoutes.map((route) => route.map(toVec));
    this.enemySpawns = map.enemySpawns.map(toVec);

    this._focus = new THREE.Vector3();
  }

  update(dt, time, camera) {
    // Centre the shadow map a little ahead of where the player looks.
    camera.getWorldDirection(this._focus);
    this._focus.y = 0;
    this._focus.normalize().multiplyScalar(24).add(camera.position);
    this._focus.y = 0;
    this.sky.updateShadow(this._focus);

    const on = (time % 1.6) < 0.25;
    for (const b of this.blinkers) b.material.emissiveIntensity = on ? 20 : 0.4;
  }
}
