// Every playable map. A map file describes its layout, AI routes, spawns,
// sky / light settings and ground colours; Level turns it into a scene.

import outpost from './outpost.js';
import desert from './desert.js';

export const MAPS = [outpost, desert];

export function getMap(id) {
  return MAPS.find((m) => m.id === id) || MAPS[0];
}
