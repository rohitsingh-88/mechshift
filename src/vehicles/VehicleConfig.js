/**
 * SHIFTCORE roster. `shape` drives the procedural body, the rest drives physics and AI.
 * accel in m/s^2, topSpeed in m/s.
 */
export const CHARACTERS = {
  axiom: {
    name: 'AXIOM', role: 'Balanced pathfinder', cost: 0,
    bio: 'A survey unit that taught itself to race. Predictable grip, no weak side.',
    accel: 13, topSpeed: 64, grip: 1.0, mass: 1300, armor: 1.0, run: 15, power: 1.0,
    colors: { paint: 0xe8590c, accent: 0x16181d, glow: 0x35d6e8 },
    shape: { width: 1.0, nose: 0.02, hood: 0.3, roof: 0.74, tail: 0.38, spoiler: 'lip', visor: 'band', crest: 'fin' },
    ai: { aggression: 0.5, reaction: 0.12, cornering: 0.97, nitro: 0.6, risk: 0.4 },
  },
  vortex: {
    name: 'VORTEX', role: 'Aggressive racer', cost: 0,
    bio: 'Brakes last, apologises never. Quick off the line and light on armour.',
    accel: 14.2, topSpeed: 65, grip: 0.97, mass: 1180, armor: 0.8, run: 16, power: 0.9,
    colors: { paint: 0xb3122a, accent: 0x101114, glow: 0xff6a3d },
    shape: { width: 0.98, nose: -0.05, hood: 0.24, roof: 0.66, tail: 0.4, spoiler: 'wing', visor: 'split', crest: 'horns' },
    ai: { aggression: 0.95, reaction: 0.08, cornering: 0.98, nitro: 0.95, risk: 0.8 },
  },
  titan: {
    name: 'TITAN', role: 'Defensive heavyweight', cost: 1500,
    bio: 'Built to hold bridges up. Slow to start, very hard to move.',
    accel: 11.8, topSpeed: 61, grip: 1.06, mass: 1850, armor: 1.7, run: 13, power: 1.6,
    colors: { paint: 0x3e5a3c, accent: 0x1b1d1a, glow: 0xffb627 },
    shape: { width: 1.06, nose: 0.12, hood: 0.4, roof: 0.86, tail: 0.46, spoiler: 'none', visor: 'slot', crest: 'plate' },
    ai: { aggression: 0.35, reaction: 0.18, cornering: 0.94, nitro: 0.45, risk: 0.2 },
  },
  pulse: {
    name: 'PULSE', role: 'Tactical all-rounder', cost: 2500,
    bio: 'Saves nitro for the one straight where it matters.',
    accel: 13.2, topSpeed: 64, grip: 1.03, mass: 1320, armor: 1.05, run: 15.5, power: 1.05,
    colors: { paint: 0x1f5fd0, accent: 0xd7dce2, glow: 0x7de3ff },
    shape: { width: 1.0, nose: 0.0, hood: 0.28, roof: 0.72, tail: 0.36, spoiler: 'lip', visor: 'band', crest: 'antenna' },
    ai: { aggression: 0.55, reaction: 0.1, cornering: 1.0, nitro: 0.7, risk: 0.45 },
  },
  ghost: {
    name: 'GHOST', role: 'Unpredictable sprinter', cost: 4000,
    bio: 'Nobody has logged the same line from it twice.',
    accel: 13.8, topSpeed: 67, grip: 0.96, mass: 1150, armor: 0.75, run: 17, power: 0.85,
    colors: { paint: 0xdfe4ea, accent: 0x22252c, glow: 0xb9a5ff },
    shape: { width: 0.97, nose: -0.06, hood: 0.22, roof: 0.64, tail: 0.34, spoiler: 'wing', visor: 'split', crest: 'fin' },
    ai: { aggression: 0.7, reaction: 0.1, cornering: 0.99, nitro: 0.85, risk: 0.65, erratic: 1 },
  },
};
export const CHARACTER_IDS = Object.keys(CHARACTERS);

export const UPGRADES = {
  engine: { name: 'Drive core', effect: 'Acceleration and top speed', costs: [400, 900, 1800] },
  tyres: { name: 'Tyre compound', effect: 'Grip on every surface', costs: [350, 800, 1600] },
  nitro: { name: 'Nitro cell', effect: 'Longer nitro', costs: [300, 700, 1400] },
  armor: { name: 'Plating', effect: 'Less damage taken', costs: [250, 600, 1200] },
};

/** Character stats with upgrade levels (0-3) applied. */
export function makeSpec(id, upgrades = {}) {
  const c = CHARACTERS[id];
  const { engine = 0, tyres = 0, nitro = 0, armor = 0 } = upgrades;
  return {
    ...c, id,
    accel: c.accel * (1 + engine * 0.05),
    topSpeed: c.topSpeed * (1 + engine * 0.025),
    grip: c.grip * (1 + tyres * 0.04),
    nitroUse: 26 / (1 + nitro * 0.22),
    armor: c.armor * (1 + armor * 0.2),
  };
}
