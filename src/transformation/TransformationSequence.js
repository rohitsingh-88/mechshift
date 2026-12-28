import { BOT_HEIGHT, CAR_HEIGHT } from '../utils/Constants.js';
import { clamp } from '../utils/MathUtils.js';

/**
 * Stage windows, as fractions of the whole transformation. Every joint names the
 * stage that moves it. Playing progress backwards gives robot-to-vehicle.
 */
export const STAGES = {
  unlock: [0.0, 0.12],
  hood: [0.08, 0.5],
  fenders: [0.1, 0.55],
  arms: [0.16, 0.62],
  doors: [0.22, 0.66],
  chassis: [0.2, 0.74], // torso rotates upright; the legs follow it
  cabin: [0.34, 0.72],
  legs: [0.36, 0.8],
  feet: [0.6, 0.86],
  hands: [0.6, 0.82],
  head: [0.72, 0.94],
  lock: [0.92, 1.0],
};

const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/** Eased 0..1 progress of one stage at overall progress p. */
export const stageAt = (name, p) => {
  const [a, b] = STAGES[name];
  return ease(clamp((p - a) / (b - a), 0, 1));
};

/**
 * Height of the body origin that keeps every part clear of the ground: the tail as the
 * chassis stands up, and before that the hood, which swings down past the nose.
 */
export const rideHeight = (p) => {
  const angle = stageAt('chassis', p) * Math.PI / 2;
  const hop = 0.72 * Math.sin(clamp((p - 0.08) / 0.42, 0, 1) * Math.PI) ** 2;
  return BOT_HEIGHT * Math.sin(angle) + CAR_HEIGHT * Math.cos(angle) + hop;
};
