import { Quaternion, Vector3 } from 'three';
import { clamp, damp, lerp, smoothstep } from '../utils/MathUtils.js';
import { GLOW, TAIL } from './VehicleModel.js';

const REST_LENGTH = 0.57; // wheel centre below the hardpoint in the model's neutral pose
const local = new Vector3(), inv = new Quaternion();

/** Drives a VehicleModel from a Shiftcore: wheels, suspension, gait, strikes, flight and damage. */
export class ModelAnimator {
  constructor(model, core) {
    this.model = model;
    this.core = core;
    this.phase = 0;
    this.run = 0;
    this.air = 0;
    this.fly = 0;
    this.lean = 0;
    this.side = 0;
    this.seed = Math.random() * 10;
  }

  update(dt, time) {
    const { model, core } = this, J = model.joints;
    const p = core.transformer.progress;
    const bot = smoothstep(0.8, 1, p), car = 1 - smoothstep(0, 0.12, p);

    // Wheels
    const { wheels, steer } = core.vehicle;
    ['wheelFL', 'wheelFR', 'wheelRL', 'wheelRR'].forEach((name, i) => {
      J[name].shift.y = car * clamp(REST_LENGTH - wheels[i].length, -0.09, 0.12);
      if (i < 2) J[name].flexEuler(0, steer * car, 0);
      J[name].spinner.rotation.x = wheels[i].spin;
    });

    inv.copy(core.rotation).invert();
    local.copy(core.velocity).applyQuaternion(inv);
    const speed = Math.hypot(local.x, local.z);
    const flying = core.mode === 'flight';
    this.run = damp(this.run, core.grounded ? speed : 0, 9, dt);
    this.air = damp(this.air, core.mode === 'robot' && !core.stand.grounded ? 1 : 0, 9, dt);
    this.fly = damp(this.fly, flying ? 1 : 0, 5, dt);
    this.lean = damp(this.lean, clamp(local.z / 40, -0.3, 1), 5, dt);
    this.side = damp(this.side, clamp(local.x / 30, -0.5, 0.5), 5, dt);

    const amp = clamp(this.run / 9, 0, 1), sprint = smoothstep(6, 16, this.run);
    this.phase = core.robot.stride * Math.PI;
    const s = Math.sin(this.phase), c = Math.cos(this.phase);
    const idle = Math.sin(time * 1.6 + this.seed) * (1 - amp);
    const crouch = core.robot.crouch, fly = this.fly, air = this.air * (1 - fly);

    // Punch: wind up, drive through, return
    const a = core.robot.attackTime > 0 ? 1 - core.robot.attackTime / 0.5 : 0;
    const wind = smoothstep(0, 0.35, a) * (1 - smoothstep(0.35, 0.5, a)), hit = smoothstep(0.35, 0.5, a) * (1 - smoothstep(0.65, 1, a));
    const dodge = core.robot.dodgeTime > 0 ? 0.35 : 0;

    J.pelvis.shift.y = bot * (Math.abs(c) * 0.09 * amp - 0.03 * amp - 0.012 * idle - crouch * 0.15);
    J.pelvis.flexEuler(bot * (fly * (0.18 + this.lean * 1.05) + 0.05 * sprint), bot * s * 0.1 * amp, bot * (this.side * -0.5 * fly + dodge));
    J.torso.flexEuler(bot * (0.1 * amp + 0.16 * sprint + crouch * 0.25 + hit * 0.18), bot * (-s * 0.2 * amp + wind * -0.5 + hit * 0.55), 0);
    J.head.flexEuler(bot * (-0.12 * amp - 0.14 * sprint - fly * this.lean * 0.7), bot * (s * 0.1 * amp + Math.sin(time * 0.5 + this.seed) * 0.15 * (1 - amp)), 0);

    for (const [side, k, swing] of [['L', 1, s], ['R', -1, -s]]) {
      const cs = k * c;
      const thigh = lerp(-swing * (0.55 + 0.25 * sprint) * amp, air * (k > 0 ? -0.7 : 0.15) + fly * (0.1 + this.lean * 0.25), Math.max(air, fly)) - crouch * 0.7;
      const knee = lerp((0.25 + 0.95 * Math.max(0, cs)) * amp, air * (k > 0 ? 1.1 : 0.6) + fly * 0.35, Math.max(air, fly)) + crouch * 1.3;
      J[`hip${side}`].flexEuler(bot * thigh, 0, bot * k * 0.03);
      J[`knee${side}`].flexEuler(bot * knee, 0, 0);
      J[`foot${side}`].flexEuler(bot * (-(thigh + knee) * 0.75 * (1 - fly) + fly * 0.9), 0, 0);
      const strike = k < 0 ? 1 : 0;
      const arm = swing * (0.5 + 0.4 * sprint) * amp + fly * 0.5 + strike * (wind * 0.9 - hit * 1.75);
      const bend = -(0.25 + 0.75 * sprint * amp + 0.2 * amp + air * 0.5) * (1 - fly * 0.6) - strike * (wind * 1.5 - hit * 0.15);
      J[`shoulder${side}`].flexEuler(bot * arm, 0, bot * k * (0.1 + idle * 0.02 + air * 0.5 + fly * 0.35));
      J[`elbow${side}`].flexEuler(bot * bend, 0, 0);
      J[`hand${side}`].flexEuler(0, 0, 0);
    }

    // Damage shakes the outer plates loose
    const hurt = clamp((70 - core.health) / 70, 0, 1);
    const rattle = hurt * (0.02 + Math.min(core.speed, 40) * 0.0007) * Math.sin(time * 41);
    J.hood.flexEuler(-hurt * 0.07 * car + rattle, 0, hurt * 0.035);
    J.doorL.flexEuler(0, hurt * 0.09 * car + rattle, 0);
    J.doorR.flexEuler(0, -hurt * 0.05 * car - rattle, hurt * 0.04 * car);
    const { glow, tail, paint } = model.materials;
    const flicker = core.stallTime > 0 ? (Math.sin(time * 30) > 0.6 ? 1 : 0.05) : 1 - hurt * 0.4 * (Math.sin(time * 23) > 0.7 ? 1 : 0);
    glow.emissiveIntensity = (core.nitroActive ? GLOW * 2 : GLOW) * flicker;
    tail.emissiveIntensity = core.mode === 'vehicle' && (core.input.brake > 0 || core.input.handbrake) ? TAIL * 2.5 : TAIL;
    paint.roughness = 0.42 + hurt * 0.4;
    paint.clearcoat = 0.6 * (1 - hurt * 0.8);

    model.setBaked(p === 0 && hurt <= (core.isPlayer ? 0 : 0.5)); // loose panels need the separate parts
    model.setProgress(p);
  }
}
