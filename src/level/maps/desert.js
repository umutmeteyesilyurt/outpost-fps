// Desert Village: mud-brick houses packed along narrow alleys around a market
// square with a well, under a hard midday sun. Two main streets (8 m wide)
// cross at the square; the alleys between the rows of houses are 2-4 m wide.
// North is -Z. The player comes in through the south gate.

const P = Math.PI;

// x, z (centre), w (along x), d (along z), wall height, door sides, options.
// Houses with a ladder have a walkable roof behind a parapet.
const HOUSES = [
  // ---- north-east
  [13.5, -8, 7, 8, 3.2, 's'],
  [24, -7.5, 8, 7, 6, 's', { ladder: 'w' }],
  [34.5, -8, 7, 8, 3.4, 'w'],
  [8, -19.5, 8, 9, 3.4, 'w'],
  [18.5, -19, 7, 8, 3.1, 'n'],
  [26.25, -19.5, 7.5, 9, 3.8, 's', { tint: 'white' }],
  [8.5, -31.5, 9, 9, 3.3, 'n'],
  [20, -31, 8, 8, 6, 'w', { ladder: 'n' }],
  [37.5, -31, 7, 8, 3.2, 'w'],
  [24, -42.5, 12, 7, 3.5, 'n'],
  // ---- north-west
  [-13.5, -8, 7, 8, 3.3, 's'],
  [-23, -7.5, 8, 7, 3.1, 's', { tint: 'ochre' }],
  [-33.5, -8, 9, 8, 6, 'e', { ladder: 'n' }],
  [-8, -19.5, 8, 9, 3.5, 'e'],
  [-19, -19, 8, 8, 3.2, 'n'],
  [-30, -20, 9, 8, 3.4, 's'],
  [-9, -32, 10, 8, 6, 'n', { ladder: 'e' }],
  [-21.5, -31.5, 8, 9, 3.3, 'e'],
  [-34, -31, 9, 8, 3.2, 'n', { tint: 'white' }],
  [-12, -43, 12, 6, 3.4, 'n'],
  // ---- south-east
  [13.5, 8, 7, 8, 3.3, 'n'],
  [23.5, 7.5, 7, 7, 3.1, 'n', { tint: 'white' }],
  [34, 8, 9, 8, 6, 'w', { ladder: 's' }],
  [8, 19.5, 8, 9, 3.4, 'w'],
  [19, 19, 8, 8, 3.2, 's'],
  [29, 20, 8, 8, 3.6, 'n', { tint: 'ochre' }],
  [9, 31.5, 10, 9, 6, 'w', { ladder: 'n' }],
  [22, 31, 8, 8, 3.2, 'n'],
  [34, 31.5, 9, 9, 3.4, 'w'],
  [17, 42.5, 8, 7, 3.3, 'w'],
  // ---- south-west
  [-13.5, 8, 7, 8, 3.2, 'n'],
  [-22.5, 8.5, 7, 7, 3.4, 'e'],
  [-33, 8, 9, 8, 3.1, 'n', { tint: 'ochre' }],
  [-8, 19.5, 8, 9, 6, 'e', { ladder: 's' }],
  [-19, 19.5, 8, 9, 3.3, 'n'],
  [-30, 19, 8, 8, 3.5, 's', { tint: 'white' }],
  [-9, 31, 10, 8, 3.2, 'e'],
  [-21, 31.5, 8, 9, 3.4, 's'],
  [-33, 31, 9, 8, 6, 'e', { ladder: 'n' }],
  [-30, 43, 10, 6, 3.3, 'n'],
];

const LAYOUT = {
  well: [0, 0],
  // x, z, yaw (facing the well), awning colour
  stalls: [
    [6.5, -6.5, -P / 4, 0xb8402c], [-6.5, -6.5, P / 4, 0x2f5f8a],
    [6.5, 6.5, -3 * P / 4, 0xc99a2e], [-6.5, 6.5, 3 * P / 4, 0x6c7a3a],
  ],
  // x, z, yaw, scale
  palms: [
    [8.5, 2.5, 0.4, 1], [-8.5, -2.5, 2.1, 0.9], [44, 20, 1.2, 1.1], [-44, -20, 4.0, 1],
    [-45, 14, 5.1, 0.95], [-44, 36, 0.8, 1.05], [48, -14, 3.0, 0.9], [27, -37.5, 2.4, 0.85],
  ],
  // x, z, yaw, length
  sandbags: [
    [0, 34, 0, 4.2], [-8, 50, 0.2, 4.2], [9, 50, -0.2, 4.2], [0, -13, 0, 4.8],
    [44, -12, 0.3, 4.2], [-46, -6, P / 2, 4.2], [46, 12, P / 2 + 0.2, 3.6], [-24, 50, 0.1, 4.2],
    [32, 50, -0.1, 4.2], [-38, -49, 0.15, 4.2], [38, -49, -0.1, 4.2],
  ],
  // x, z, yaw, pattern
  crates: [
    [46, -10, 0.3, 1], [-46, -22, 0.4, 2], [46, 26, 1.1, 0], [-46, 28.5, 0.2, 3],
    [6, -12.5, 0.2, 3], [-7, 13, -0.5, 0], [12, 37.5, 0.9, 3], [-24, 38, 0.4, 1],
    [30, -48, 0.2, 2], [-22, -48, 1.0, 0], [49, 36, 0.5, 2],
  ],
  // x, z, yaw, colour, base height
  containers: [[47, -31, P / 2, 0x9a8660, 0], [-47, 24, P / 2 + 0.05, 0x8a3b28, 0]],
  barrels: [
    [-4.5, -13.5], [5.2, 13.5], [16, -3.2], [-16, 3.3], [30.5, -13.5], [-26, 13.5],
    [12.5, -25.5], [-15.5, -25.5], [47, -6], [-46, -30], [44, 36], [-6, 37.5], [21, -37.5],
  ],
  // x, z, yaw: RPG ammo, one by the gate and one in the north-east yard
  rocketCrates: [[-7, 44, 0.3], [46, -20, -0.4]],
  jars: [
    [3.5, -9.5, 1], [3.7, -10.2, 0.8], [-9.6, 4.3, 1.1], [12.6, 3.6, 0.9], [-3.6, 15.2, 1],
    [5.4, 24.5, 0.85], [-13, -12.6, 1], [22.6, -11.4, 0.9], [-24.5, 4.4, 1], [35.4, 3.6, 1.1],
  ],
  // drifts of loose sand: x, z, size
  sand: [
    [-50, -50, 14], [50, -48, 12], [-51, 10, 9], [52, 12, 10], [-48, 48, 12], [48, 50, 10],
    [0, -52, 12], [20, 52, 8], [-22, -51, 9], [-30, 52, 8], [0, 22, 6], [-2, -26, 7],
    [24, -1, 5], [-30, -1, 6], [42, -40, 6], [-42, 40, 7],
  ],
};

export default {
  id: 'desert',
  name: 'Desert Village',
  description: 'Mud-brick houses and narrow alleys around a market square. Rooftops for the bold.',
  half: 56,

  theme: 'desert',
  // Ground pad: yellowish packed sand with a faint dusting of lighter, loose sand.
  ground: {
    base: [158, 122, 76],
    blotch: [40, 32, 20],
    grit: [28, 24, 18],
    frost: 0.12,
    frostColor: [212, 178, 122],
  },
  // A strong, high sun in a hazy sky; warm bounce light from the sand.
  sky: {
    elevation: 50,
    azimuth: 125,
    turbidity: 7,
    rayleigh: 1.1,
    mieCoefficient: 0.005,
    mieDirectionalG: 0.86,
    cloudCoverage: 0.02,
    cloudDensity: 0.3,
    cloudElevation: 0.6,
    sunColor: 0xfff1d6,
    sunIntensity: 7,
    hemiSky: 0xd6d8d4,
    hemiGround: 0xc09058,
    hemiIntensity: 0.75,
    environmentIntensity: 0.28,
    fogColor: 0xd8c4a0,
    fogDensity: 0.0011,
    exposure: 0.48,
  },

  spawn: { position: [0, 0, 47], yaw: 0 },

  // Loops the enemies walk while unaware of the player.
  patrolRoutes: [
    // north-east alleys
    [[2, -12], [2, -25.5], [14.5, -25.5], [14.5, -37.5], [32.5, -37.5], [32.5, -13.5], [18.5, -13.5]],
    // north-west alleys
    [[-2, -12], [-2, -37.5], [-16, -37.5], [-27.5, -25.5], [-27.5, -13.5], [-15, -13.5]],
    // east street and the north-east yard
    [[12, 0], [49, 0], [49, -20], [43, -25], [36, -13.5]],
    // west street and the south-west yard
    [[-12, 0], [-49, 0], [-49, 20], [-40, 13.5], [-27, 13.5]],
    // south street towards the gate
    [[3, 13], [3, 40], [-10, 40], [-15.5, 25.5], [-3, 25.5]],
    // south-east alleys
    [[16, 13.5], [36, 13.5], [36, 25.5], [16, 25.5]],
  ],

  // Where reinforcements come in, mostly along the north wall.
  enemySpawns: [
    [-46, -51], [48, -51], [0, -51.5], [-51, -30], [51, -10], [51, -42], [-51, 0], [24, -51],
  ],

  build(b) {
    b.mudWall(this.half);
    HOUSES.forEach(([x, z, w, d, h, doors, opts]) => b.adobeHouse(x, z, w, d, h, doors, opts));
    b.well(...LAYOUT.well);
    LAYOUT.stalls.forEach((s) => b.marketStall(...s));
    LAYOUT.palms.forEach((p) => b.palm(...p));
    LAYOUT.sandbags.forEach((s) => b.sandbagWall(...s));
    LAYOUT.crates.forEach((c) => b.crates(...c));
    LAYOUT.containers.forEach((c) => b.container(...c));
    LAYOUT.barrels.forEach((r) => b.explosiveBarrel(...r));
    LAYOUT.rocketCrates.forEach((c) => b.rocketCrate(...c));
    b.jars(LAYOUT.jars);
    b.groundPatches(LAYOUT.sand, b.mats.sandPatch);
  },
};
