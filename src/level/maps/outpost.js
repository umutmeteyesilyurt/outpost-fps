// Mountain Outpost: a walled military base on a frozen plateau, snowy peaks all around.

const P = Math.PI;

const LAYOUT = {
  tower: [30, -30],
  bunker: [36, 30],
  antenna: [43, 24],
  helipad: [-32, 24],
  // x, z, yaw, length
  sandbags: [
    [0, 36, 0, 4.2], [-9, 24, 0.35, 4.2], [10, 20, -0.3, 4.2],
    [0, 4, 0, 4.8], [-2.6, 6.1, P / 2, 3.6], [2.6, 6.1, P / 2, 3.6],
    [16, -10, 0.2, 4.2], [-17, -8, P / 2, 4.2], [-4, -22, 0.05, 4.8],
    [9, -30, P / 2 - 0.2, 4.2], [26, 2, P / 2, 4.2], [-24, 6, 0.25, 4.2],
    [28, -16, -0.1, 4.2], [-16, 34, P / 2 + 0.2, 4.2], [-40, -14, 0.1, 4.2],
    [40, 38, 0.6, 3.6],
  ],
  // x, z, yaw, pattern
  crates: [
    [7, 30, 0.3, 0], [-13, 10, -0.4, 1], [11, -2, 0.9, 2], [-22, -27, 0.2, 0],
    [20, -22, 1.2, 1], [-37, -2, 0.1, 2], [39, -6, -0.6, 3], [-6, -13, 0.5, 3],
    [25, 13, 0.2, 0], [-27, 38, 1.0, 2], [44, 20, 0.3, 3], [-45, 20, 0.8, 1],
    [4, -38, 0.2, 3],
  ],
  // x, z, yaw, colour, base height
  containers: [
    [-33, -20.1, 0.02, 0x4a5a3c, 0], [-33, -17.4, -0.03, 0x8a3b28, 0], [-33, -18.8, 0.1, 0x3f5466, 2.59],
    [17, 12, P / 2 + 0.12, 0x9a8660, 0], [-14, 46, 0.2, 0x4a5a3c, 0], [44, -28, P / 2, 0x8a3b28, 0],
  ],
  tents: [[-22, -45, 0], [-14, -45, 0], [-6, -45, 0]],
  barriers: [
    [-4, 42, 0.1], [4, 39.5, -0.1], [20, 38, P / 2], [14, -36, 0.3],
    [-28, -36, P / 2], [34, 8, 0.2], [-8, -32, -0.2], [-44, 8, P / 2], [20, -1, 1.2],
  ],
  barrels: [
    [-28.9, -19.6], [-28.6, -18.7], [14.4, 16.6], [2.5, -28], [3.2, -28.7],
    [-17, 23], [33, -26], [-41, -31], [38, 14], [-6.5, 0.5],
    [22, -8], [9, 33.5], [-10, -39.5], [26, 26],
  ],
  // x, z, yaw: RPG ammo, one near the gate and one by the watchtower
  rocketCrates: [[-8, 43, 0.3], [33.5, -36, -0.4]],
  // x, z, yaw, lit (a real point light; off in daylight, every light costs on all surfaces)
  poles: [
    [12, 26, P, false], [-20, 14, 0, false], [14, -16, P / 2, false], [-12, -30, -P / 2, false],
    [-8, 51, 0, false], [38, -40, P, false], [-45, -40, 0, false], [47, 46, P, false],
  ],
  snow: [
    [-50, -50, 14], [50, -48, 12], [-51, 10, 9], [52, 12, 10], [-48, 48, 12], [48, 50, 10],
    [0, -52, 12], [20, 52, 8], [-22, -51, 9], [-30, 52, 8], [10, 8, 5], [-12, -16, 5],
    [24, -36, 6], [33, 20, 5], [-38, 10, 6], [2, 28, 4],
  ],
};

export default {
  id: 'outpost',
  name: 'Mountain Outpost',
  description: 'A walled military base on a frozen plateau. Open yards, a watchtower and a bunker.',
  half: 56, // perimeter wall distance from the centre

  theme: 'snow', // terrain and theme materials
  ground: {}, // ground pad colours: the frozen-dirt defaults
  sky: {}, // sun, sky, fog: the cold-afternoon defaults

  spawn: { position: [0, 0, 47], yaw: 0 },

  // Loops the enemies walk while unaware of the player.
  patrolRoutes: [
    [[-10, -5], [-22, -14], [-14, -32], [2, -34], [8, -16]],
    [[20, 6], [32, -8], [23, -27], [12, -20], [6, -6]],
    [[-30, 2], [-42, -8], [-40, -28], [-26, -34], [-24, -10]],
    [[32, 20], [44, 6], [40, -14], [28, 6]],
    [[-6, 14], [6, 14], [16, 4], [0, -8], [-16, 2]],
    [[-20, -38], [2, -38], [20, -40], [10, -34]],
  ],

  // Where reinforcements come in, mostly along the north wall.
  enemySpawns: [
    [-46, -51], [48, -51], [0, -51.5], [-51, -30], [51, -10], [51, -42], [-51, 0], [24, -51],
  ],

  /** Places every prop. The order matters: the builder's random tints are drawn in sequence. */
  build(b) {
    b.perimeter(this.half);
    b.watchtower(...LAYOUT.tower);
    b.bunker(...LAYOUT.bunker);
    b.antenna(...LAYOUT.antenna);
    b.helipad(...LAYOUT.helipad);
    LAYOUT.sandbags.forEach((s) => b.sandbagWall(...s));
    LAYOUT.crates.forEach((c) => b.crates(...c));
    LAYOUT.containers.forEach((c) => b.container(...c));
    LAYOUT.tents.forEach((t) => b.tent(...t));
    LAYOUT.barriers.forEach((r) => b.barrier(...r));
    LAYOUT.poles.forEach((p) => b.lightPole(...p));
    LAYOUT.barrels.forEach((r) => b.explosiveBarrel(...r));
    LAYOUT.rocketCrates.forEach((c) => b.rocketCrate(...c));
    b.snowPatches(LAYOUT.snow);
  },
};
