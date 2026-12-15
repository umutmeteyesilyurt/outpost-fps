# Outpost

A first-person military shooter that runs in the browser, built with Three.js and Vite.
You defend a snowy mountain outpost against waves of enemy soldiers.

Everything is procedural: geometry is built in code, textures are drawn on canvases at
load time, and every sound is synthesized with the Web Audio API. There are no asset files.

## Run it

Requires Node.js 18 or newer.

```bash
npm install
npm run dev
```

Open http://localhost:5173 and click to deploy. For an optimized build:

```bash
npm run build
npm run preview
```

## Controls

| Key | Action |
|---|---|
| W A S D | Move |
| Mouse | Look |
| Left click | Fire (full auto) |
| Right click | Aim down sights |
| R | Reload |
| Shift | Sprint |
| Space | Jump (also jumps off ladders) |
| C | Crouch (toggle); while sprinting: slide (you can shoot while sliding, Space cancels into a jump) |
| Q | Roll towards the held WASD direction (1.2 s cooldown, no shooting mid-roll) |
| Esc | Pause |
| F3 | FPS counter |
| F4 | Graphics quality: Auto, High, Medium, Low, Very low |

## Gameplay

- **Wave 1** is the garrison: soldiers walking patrol routes. They notice you faster when
  you are close, standing and in their field of view, and they hear gunshots.
- Once alerted, a soldier shouts, nearby squad mates join in, and they run to cover
  (sandbags, crates, barriers, containers, tents). Behind low cover they crouch and rise
  to fire; behind high cover they step out from the corner. If they lose sight of you
  for a while, they push towards your last known position.
- Only a few enemies fire at once, so a large squad keeps up pressure without killing
  you instantly. Health regenerates after 5 seconds without taking damage.
- **Later waves** come over the north wall in groups and hunt you down. Each wave is a
  little more accurate and lets more soldiers shoot at the same time.
- **Red barrels explode.** One hit punctures a barrel: it vents fire and cooks off after
  a couple of seconds, and a second hit sets it off at once. Blasts damage everyone
  nearby (you too), set off nearby barrels, and leave a fire burning. Barrels are
  restored at the start of each wave.
- **Weapons (1–6):** 5.56 rifle, 9 mm pistol, 12 G shotgun, .308 sniper, AK-47 (harder
  hitting, slower, kicks up and to the right under sustained fire) and an RPG-7. The RPG
  fires a real flying rocket with a smoke trail that explodes on impact (area damage,
  camera shake, hurts you up close, sets off barrels). It holds one rocket and takes 3 s
  to reload. Rockets don't come from ammo drops: walk up to one of the two rocket crates
  (near the gate, by the watchtower) for +3. An empty crate restocks after 45 s.
- Kills give 100 points (150 for headshots and explosion kills) and drop ammo.
  Clearing a wave gives a bonus and extra ammo.

## Project structure

```
src/
  main.js              Game class: bootstrap, state (menu / playing / paused / dead), main loop
  core/
    renderer.js        WebGL renderer, post-processing (MSAA or FXAA, bloom, ACES tone mapping)
    quality.js         Adaptive quality from measured GPU + CPU frame cost; F4 presets
    input.js           Keyboard, mouse, pointer lock
    physics.js         Box colliders, character movement, raycasts
    audio.js           Web Audio synthesis: shots, reloads, explosions, impacts, footsteps, wind
    noise.js           Value noise / fbm and small math helpers
  level/
    level.js           Base layout, patrol routes, spawn points
    props.js           Watchtower, sandbags, crates, containers, tents, barriers, light poles, barrels, rocket crates
    terrain.js         Ground, snow field, distant mountains, conifers
    sky.js             Baked HDR sky, sun with shadows, ambient light, fog, environment map
    materials.js       PBR materials with procedural canvas textures
  player/
    player.js          First-person controller, health, recoil, camera shake
  weapon/
    weapon.js          Weapon switching, hip fire / ADS, recoil, spread, magazine, reload, hitscan, rocket launch
    weaponDefs.js      Stats for all six weapons and the grenade
    viewmodels.js      Procedural first-person models (incl. AK-47 and RPG)
    rockets.js         RPG rockets in flight, smoke trail, impact blasts, rocket-crate pickups
    grenades.js        Hand grenades: throw arc, bouncing, fuse
  enemies/
    enemy.js           Soldier model, animation and AI state machine
    enemyManager.js    Waves, hit detection, hearing, squad alerts, cover selection, attack tokens
    nav.js             Walkability grid, A* path finding, cover point generation
  effects/
    particles.js       Instanced billboard particles (fire, smoke, sparks, dust, blood, debris)
    explosion.js       Barrels, blasts, lingering fires, scorch marks
    tracers.js         Tracers, bullet-hole decals, impact sparks, muzzle-flash light
  ui/
    hud.js             Crosshair, hit marker, ammo, health, score, kill feed, damage feedback
    compass.js         Compass bar with enemy-fire markers
    screens.js         Start, pause and death screens
    style.css
```

## Performance notes

- One shadow-casting light (the sun). Its 100 m shadow frustum follows the player and
  snaps to shadow-map texels so edges don't shimmer.
- The procedural sky is rendered once into a cube map at load time instead of every frame.
- Repeated props (sandbags, crates, timber, poles) are instanced, and particles use one
  draw call per layer. Effects are pooled and their shaders compiled up front, so the
  first shot or explosion doesn't stutter.
- Bloom runs at half resolution. Its threshold sits above the sky's brightness, so only
  the sun's halo and emissive effects (flashes, fire, lamps) glow.
- **Auto quality** measures real GPU time with a timer query (where the browser supports
  it) and steps down from High (4x MSAA) to Medium (FXAA), Low (80% resolution, smaller
  shadow map) and Very low (65% resolution, no bloom) when frames get too expensive, and
  back up when there is headroom. The current preset is shown next to the FPS counter.

Measured GPU time per frame at 1024x768 on an Intel HD Graphics 4000 (a 2012 laptop GPU):
High 28 ms, Medium 20 ms, Low 17 ms, Very low 14 ms. A current mid-range graphics card is
many times faster, which leaves plenty of room for 60 FPS at High.
