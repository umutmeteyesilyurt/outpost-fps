// Data for every player weapon. Angles are radians, distances metres, times seconds.
//
//   falloff: [fullDamageUntil, minimumFrom, minimumFactor]
//   zoom:    how much aiming down sights magnifies (the ADS field of view follows
//            from the player's base FOV, so the FOV setting keeps the same zoom)
//   pickup:  rounds added to the reserve by one ammo pack (0 = never from packs)
//   recoil.climb:   extra pitch per unit of bloom, so sustained fire walks upward
//   recoil.yawBias: pushes the random horizontal kick to one side (+ = right)
//   projectile:     fires a flying rocket (see rockets.js) instead of a hitscan ray

export const WEAPON_ORDER = ['rifle', 'pistol', 'shotgun', 'sniper', 'ak47', 'rpg'];

export const WEAPONS = {
  rifle: {
    id: 'rifle', name: 'Assault rifle', label: '5.56 Rifle', short: 'AR',
    auto: true, interval: 0.1, pellets: 1,
    damage: 34, headMult: 3, falloff: [60, 160, 0.7], range: 400,
    magSize: 30, reserveStart: 150, reserveMax: 240, pickup: 20,
    reload: { type: 'mag', time: 2.2 },
    spread: { hip: 0.02, ads: 0.0022, move: 0.03, moveAds: 0.006, bloom: 0.012, bloomAds: 0.003, air: 0.04 },
    pelletSpread: 0, pelletSpreadAds: 0,
    bloomPerShot: 0.36, bloomDecay: 4.5,
    recoil: { pitch: 0.017, pitchAds: 0.0105, yaw: 0.014, yawAds: 0.007, kickZ: 0.042, kickZAds: 0.02, kickRot: 0.04, kickRotAds: 0.012 },
    adsTime: 0.16, zoom: 1.65, vmAdsFov: 38, adsMove: 2.9,
    loudness: 1, sound: 'rifle', flash: 1, flashLight: 45,
    switchTime: 0.42, cycle: null, scope: false,
  },

  pistol: {
    id: 'pistol', name: 'Pistol', label: '9 mm Pistol', short: 'PST',
    auto: false, interval: 0.13, pellets: 1,
    damage: 30, headMult: 3.4, falloff: [22, 70, 0.5], range: 220,
    magSize: 15, reserveStart: 60, reserveMax: 120, pickup: 10,
    reload: { type: 'mag', time: 1.45 },
    spread: { hip: 0.013, ads: 0.004, move: 0.02, moveAds: 0.006, bloom: 0.016, bloomAds: 0.006, air: 0.04 },
    pelletSpread: 0, pelletSpreadAds: 0,
    bloomPerShot: 0.5, bloomDecay: 6,
    recoil: { pitch: 0.021, pitchAds: 0.015, yaw: 0.012, yawAds: 0.008, kickZ: 0.03, kickZAds: 0.02, kickRot: 0.09, kickRotAds: 0.05 },
    adsTime: 0.11, zoom: 1.25, vmAdsFov: 48, adsMove: 3.6,
    loudness: 0.75, sound: 'pistol', flash: 0.6, flashLight: 28,
    switchTime: 0.3, cycle: null, scope: false,
  },

  shotgun: {
    id: 'shotgun', name: 'Shotgun', label: '12 G Shotgun', short: 'SG',
    auto: false, interval: 0.85, pellets: 9,
    damage: 15, headMult: 1.5, falloff: [9, 30, 0.2], range: 90,
    magSize: 6, reserveStart: 30, reserveMax: 48, pickup: 4,
    reload: { type: 'shell', start: 0.42, each: 0.5, end: 0.45 },
    spread: { hip: 0.012, ads: 0.008, move: 0.015, moveAds: 0.006, bloom: 0, bloomAds: 0, air: 0.03 },
    pelletSpread: 0.046, pelletSpreadAds: 0.036,
    bloomPerShot: 0, bloomDecay: 4,
    recoil: { pitch: 0.07, pitchAds: 0.055, yaw: 0.03, yawAds: 0.02, kickZ: 0.09, kickZAds: 0.06, kickRot: 0.16, kickRotAds: 0.09 },
    adsTime: 0.2, zoom: 1.3, vmAdsFov: 44, adsMove: 2.9,
    loudness: 1.15, sound: 'shotgun', flash: 1.4, flashLight: 70,
    switchTime: 0.5, cycle: 'pump', scope: false,
  },

  sniper: {
    id: 'sniper', name: 'Sniper rifle', label: '.308 Sniper', short: 'SR',
    auto: false, interval: 1.35, pellets: 1,
    damage: 150, headMult: 2.5, falloff: null, range: 700,
    magSize: 5, reserveStart: 20, reserveMax: 30, pickup: 3,
    reload: { type: 'mag', time: 2.9 },
    spread: { hip: 0.045, ads: 0.0003, move: 0.05, moveAds: 0.012, bloom: 0, bloomAds: 0, air: 0.08 },
    pelletSpread: 0, pelletSpreadAds: 0,
    bloomPerShot: 0, bloomDecay: 4,
    recoil: { pitch: 0.1, pitchAds: 0.05, yaw: 0.03, yawAds: 0.012, kickZ: 0.1, kickZAds: 0.05, kickRot: 0.14, kickRotAds: 0.05 },
    adsTime: 0.26, zoom: 6, vmAdsFov: 30, adsMove: 2.2,
    loudness: 1.4, sound: 'sniper', flash: 1.3, flashLight: 80,
    switchTime: 0.6, cycle: 'bolt', scope: true,
  },

  ak47: {
    id: 'ak47', name: 'AK-47', label: '7.62 AK-47', short: 'AK',
    auto: true, interval: 0.115, pellets: 1,
    damage: 42, headMult: 2.8, falloff: [50, 150, 0.65], range: 380,
    magSize: 30, reserveStart: 120, reserveMax: 210, pickup: 15,
    reload: { type: 'mag', time: 2.5 },
    spread: { hip: 0.026, ads: 0.0032, move: 0.035, moveAds: 0.008, bloom: 0.017, bloomAds: 0.0045, air: 0.045 },
    pelletSpread: 0, pelletSpreadAds: 0,
    bloomPerShot: 0.42, bloomDecay: 3.8,
    recoil: {
      pitch: 0.025, pitchAds: 0.0165, yaw: 0.02, yawAds: 0.011,
      kickZ: 0.055, kickZAds: 0.028, kickRot: 0.06, kickRotAds: 0.02,
      climb: 0.45, yawBias: 0.18,
    },
    adsTime: 0.19, zoom: 1.5, vmAdsFov: 40, adsMove: 2.8,
    loudness: 1.15, sound: 'ak47', flash: 1.2, flashLight: 55,
    switchTime: 0.48, cycle: null, scope: false,
  },

  rpg: {
    id: 'rpg', name: 'RPG', label: 'RPG-7', short: 'RPG',
    auto: false, interval: 0.5, pellets: 1,
    damage: 0, headMult: 1, falloff: null, range: 400,
    magSize: 1, reserveStart: 3, reserveMax: 5, pickup: 0,
    reload: { type: 'mag', time: 3 },
    spread: { hip: 0.012, ads: 0.002, move: 0.02, moveAds: 0.006, bloom: 0, bloomAds: 0, air: 0.05 },
    pelletSpread: 0, pelletSpreadAds: 0,
    bloomPerShot: 0, bloomDecay: 4,
    recoil: { pitch: 0.06, pitchAds: 0.045, yaw: 0.02, yawAds: 0.012, kickZ: 0.12, kickZAds: 0.08, kickRot: 0.1, kickRotAds: 0.05 },
    adsTime: 0.28, zoom: 1.35, vmAdsFov: 44, adsMove: 2.2,
    loudness: 1.5, sound: 'rpg', flash: 1.6, flashLight: 90,
    switchTime: 0.7, cycle: null, scope: false,
    projectile: {
      speed: 48, // m/s at launch
      boost: 30, // extra m/s gained while the motor burns
      burn: 0.6, // motor burn time
      gravity: 2.2, // gentle drop once the motor is out
      life: 5, // self-destructs after this many seconds
      radius: 7, damage: 220, playerDamage: 95, scale: 1, fire: 3,
    },
  },
};

/** Damage multiplier at a given distance. */
export function falloffAt(def, dist) {
  const f = def.falloff;
  if (!f || dist <= f[0]) return 1;
  if (dist >= f[1]) return f[2];
  return 1 + ((dist - f[0]) / (f[1] - f[0])) * (f[2] - 1);
}

export const GRENADE = {
  start: 3, max: 5,
  fuse: 2.6,
  speed: 17, // throw speed (m/s)
  lift: 0.16, // extra upward aim (radians)
  radius: 7.5, damage: 175, playerDamage: 105,
};
