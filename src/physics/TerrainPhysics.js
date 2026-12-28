/**
 * How each surface behaves under a tyre.
 * grip: friction multiplier, drag: rolling resistance (1/s), rough: bump height in metres.
 */
export const SURFACES = {
  asphalt: { grip: 1.0, drag: 0.012, rough: 0, dust: null },
  concrete: { grip: 0.95, drag: 0.015, rough: 0.004, dust: null },
  metal: { grip: 0.88, drag: 0.01, rough: 0, dust: null },
  dirt: { grip: 0.76, drag: 0.05, rough: 0.03, dust: 0x9a7650 },
  mud: { grip: 0.55, drag: 0.2, rough: 0.05, dust: 0x4a3422 },
  grass: { grip: 0.62, drag: 0.13, rough: 0.05, dust: 0x6f7a48 },
  sand: { grip: 0.6, drag: 0.15, rough: 0.05, dust: 0xc9a06a },
  snow: { grip: 0.48, drag: 0.09, rough: 0.02, dust: 0xe6edf2 },
  rock: { grip: 0.78, drag: 0.09, rough: 0.06, dust: 0x8a8782 },
  water: { grip: 0.5, drag: 0.42, rough: 0.03, dust: 'water' },
};

/** Fixed bump pattern, so the same ground always shakes the suspension the same way. */
export const bumpAt = (x, z, rough) =>
  rough === 0 ? 0 : rough * (Math.sin(x * 1.9 + z * 0.7) * Math.sin(z * 2.3 - x * 0.4) + 0.5 * Math.sin(x * 4.1 + z * 3.7));
